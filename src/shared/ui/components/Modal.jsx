import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { isFunction, isObject, isString } from "@/shared/utils/typeChecks";

const SIZES = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  full: "max-w-[95vw]",
};

const FOCUSABLE_SELECTOR =
  "button:not([disabled]), input:not([disabled]):not([type='hidden']), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])";
const RADIO_SELECTOR = "input[type='radio']";

function isElementFocusable(element, requireTabStop = true) {
  if (!(element instanceof HTMLElement)) return false;
  // Skip elements that are hidden, inert, disabled, or out of view.
  if (isFunction(element.checkVisibility) && !element.checkVisibility({ checkOpacity: false })) return false;
  if (element.hidden || element.matches(":disabled") || element.closest("[hidden]") || element.closest("[inert]")) return false;
  if (requireTabStop && element.tabIndex < 0) return false;
  const style = window.getComputedStyle(element);
  if (style.visibility === "hidden" || style.display === "none") return false;
  // display:none / visibility:hidden ancestors can still leave the element
  // with checkVisibility=true in some engines; walk parents to catch the rest.
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor instanceof HTMLElement) {
      const ancestorStyle = window.getComputedStyle(ancestor);
      if (ancestorStyle.display === "none" || ancestorStyle.visibility === "hidden") return false;
    }
  }
  return true;
}

function getFocusableElements(container) {
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((element) => isElementFocusable(element));
}

function isRadioInput(element) {
  return element.tagName === "INPUT" && String(element.getAttribute("type") || "").toLowerCase() === "radio";
}

/**
 * Radio groups inside the dialog, keyed the way the browser keys them: the
 * radios that share a name and a form owner are one group. A radio without a
 * name is its own group.
 */
function collectRadioGroups(container) {
  const groups = new Map();
  for (const radio of Array.from(container.querySelectorAll(RADIO_SELECTOR))) {
    const name = radio.getAttribute("name");
    if (!name) continue;
    const form = radio.form ?? null;
    let byName = groups.get(form);
    if (!byName) {
      byName = new Map();
      groups.set(form, byName);
    }
    let group = byName.get(name);
    if (!group) {
      group = { members: [] };
      byName.set(name, group);
    }
    group.members.push(radio);
  }
  return groups;
}

function radioGroupOf(groups, radio) {
  const name = radio.getAttribute("name");
  if (!name) return null;
  const byName = groups.get(radio.form ?? null);
  return byName ? byName.get(name) ?? null : null;
}

/**
 * The tab stop a radio group offers.
 *
 * A group with a checked member is entered on that member. An unchecked group
 * is entered on its first member going forward and on its last member going
 * backward, which is how the browsers walk a group that has no selection yet.
 * Hidden and disabled radios are never stops, and the group keeps the checked
 * state it already has: reading it never checks a radio for the operator.
 */
function radioGroupStop(group) {
  const members = group.members.filter((member) => isElementFocusable(member));
  if (!members.length) return null;
  const checked = members.find((member) => member.checked);
  if (checked) return { members, forward: checked, backward: checked };
  return { members, forward: members[0], backward: members[members.length - 1] };
}

/**
 * The dialog's sequential tab stops, in the order the browser walks them.
 *
 * Every visible, enabled control is a stop, except that a radio group counts
 * once: the group owns the stop at its entry radio and its other members are
 * not stops of their own.
 */
function getSequentialTabStops(container) {
  const focusable = getFocusableElements(container);
  const groups = collectRadioGroups(container);
  const stops = [];
  const stopByGroup = new Map();
  for (const element of focusable) {
    const group = isRadioInput(element) ? radioGroupOf(groups, element) : null;
    if (!group) {
      stops.push({ members: [element], forward: element, backward: element });
      continue;
    }
    let stop = stopByGroup.get(group);
    if (stop === undefined) {
      stop = radioGroupStop(group);
      stopByGroup.set(group, stop);
    }
    if (!stop || stop.forward !== element) continue;
    stops.push(stop);
  }
  return { focusable, stops };
}

// React synthetic keydown events bubble from inner DOM up to every dialog
// instance whose `<dialog>` root contains the source. The most recently
// opened dialog wins so nested dialogs and portal-rendered controls (Select
// listbox) inside an outer dialog still fall under the outer's trap.
const openDialogStack = [];
function pushDialog(dialog) { if (dialog) openDialogStack.push(dialog); }
function popDialog(dialog) {
  const index = openDialogStack.lastIndexOf(dialog);
  if (index >= 0) openDialogStack.splice(index, 1);
}
function topmostDialog() {
  return openDialogStack.length > 0 ? openDialogStack[openDialogStack.length - 1] : null;
}

let scrollLocks = 0;
let savedOverflow = "";

function lockScroll() {
  if (scrollLocks++ === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
}

function unlockScroll() {
  if (scrollLocks > 0 && --scrollLocks === 0) document.body.style.overflow = savedOverflow;
}
/**
 * Native top-layer dialog with controlled open state.
 *
 * `closeOnOverlay`, `closeOnEscape`, and `pending` default to legacy dismissible
 * behavior. `initialFocus` accepts a ref or selector. Closed content unmounts.
 *
 * Focus trap: native `showModal()` already inerts the rest of the document, so
 * the only escape left is Tab leaving the dialog through its first or last
 * control. We wrap forward and backward Tab at those visible-enabled
 * boundaries and bail to the dialog when no descendants are focusable. Nested
 * dialogs and portal-rendered listboxes (e.g. Select) inside an outer dialog
 * still fall under the outer's trap because the dialog instance is the
 * topmost entry on the module-level stack.
 *
 * The boundaries follow the browser's own sequential order, where a radio
 * group is a single stop: a group with a checked member is entered on that
 * member, and a group without one is entered on its first member going
 * forward and on its last member going backward. Because the group is one
 * stop, the backward boundary is the stop itself and every member of the
 * first stop's group wraps to the last stop. Groups are resolved inside
 * the dialog and keyed by name and form owner, so a radio without a name is a
 * stop of its own and same-named radios in different forms stay independent.
 * Hidden and disabled radios are never stops, and the trap only reads the
 * checked state - it never checks a radio for the operator.
 */
export default function Modal({
  open,
  onClose,
  title,
  subtitle,
  size = "md",
  footer,
  children,
  className = "",
  surfaceClassName = "",
  closeOnOverlay = true,
  closeOnEscape = true,
  pending = false,
  showClose = true,
  initialFocus,
  layout = "modal",
  width,
}) {
  const dialogRef = useRef(null);
  const openerRef = useRef(null);
  const backdropPointerRef = useRef(false);
  const titleId = useId();
  const descriptionId = useId();
  const dismissible = !pending;
  const drawer = layout === "drawer";

  useEffect(() => {
    if (!open) return undefined;
    const dialog = dialogRef.current;
    let locked = false;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    try {
      if (!dialog.open) dialog.showModal();
      pushDialog(dialog);
      lockScroll();
      locked = true;
      let requestedTarget = null;
      if (isObject(initialFocus) && initialFocus && "current" in initialFocus) {
        requestedTarget = initialFocus.current;
      } else if (isString(initialFocus)) {
        try { requestedTarget = dialog.querySelector(initialFocus); } catch { requestedTarget = null; }
      }
      const autofocus = dialog.querySelector("[autofocus]");
      const target = requestedTarget instanceof HTMLElement && requestedTarget.isConnected && dialog.contains(requestedTarget) && isElementFocusable(requestedTarget, false)
        ? requestedTarget
        : autofocus instanceof HTMLElement && isElementFocusable(autofocus)
          ? autofocus
          : getFocusableElements(dialog)[0] ?? dialog;
      target.focus();
    } catch (error) {
      if (locked) unlockScroll();
      popDialog(dialog);
      if (dialog.open) dialog.close();
      throw error;
    }
    return () => {
      if (locked) unlockScroll();
      popDialog(dialog);
      if (dialog.open) dialog.close();
      if (openerRef.current?.isConnected) openerRef.current.focus();
    };
  }, [open, initialFocus]);

  const handleKeyDown = (event) => {
    const dialog = dialogRef.current;
    if (event.key !== "Tab" || topmostDialog() !== dialog) return;
    const sourceDialog = event.target.closest("dialog");
    if (sourceDialog && sourceDialog !== dialog) return;
    const { focusable, stops } = getSequentialTabStops(dialog);
    if (stops.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = stops[0];
    const last = stops[stops.length - 1];
    const active = document.activeElement;
    const inside = dialog.contains(active);
    const activeStop = stops.find((stop) => stop.members.includes(active));
    if (event.shiftKey) {
      // Shift+Tab on the first stop leaves the dialog, so wrap to the last
      // stop. A radio group counts as one stop, so every member of the first
      // stop already sits on that stop's backward boundary - comparing the
      // focused element with the group's entry radio would let an unchecked
      // group's backward entry walk out of the dialog.
      if (!inside || !focusable.includes(active) || activeStop === first) {
        event.preventDefault();
        last.backward.focus();
      }
    } else if (!inside || !focusable.includes(active) || activeStop === last) {
      // Tab on the last stop leaves the dialog, so wrap to the first stop. A
      // radio group is entered on its first member going forward.
      event.preventDefault();
      first.forward.focus();
    }
  };
  if (!open) return null;

  const requestClose = () => {
    if (dismissible) onClose?.();
  };
  const handleCancel = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (topmostDialog() !== dialogRef.current) return;
    if (closeOnEscape) requestClose();
  };
  const handlePointerDown = (event) => {
    backdropPointerRef.current = event.target === event.currentTarget;
  };
  const handlePointerUp = (event) => {
    if (backdropPointerRef.current && event.target === event.currentTarget && closeOnOverlay) requestClose();
    backdropPointerRef.current = false;
  };
  // The modal surface carries no entry animation. `fade-in` and `slide-in-top`
  // both start at `opacity: 0`, so the whole dialog body is fully transparent
  // until the animation runs, and WebKit can leave a top-layer dialog's
  // animation pending long past the mount frame: measured on the f1e3f9af
  // WebKit dark desktop run, the panel still computed `opacity: 0` more than a
  // second after the dialog opened and only started animating when a later
  // frame was forced. Content that is invisible until an animation happens to
  // tick is not a state the dialog may be in, so the modal surface paints
  // opaque from the first frame and keeps only the reduced-motion guard.
  const surfaceClass = drawer
    ? "slide-in-right flex h-full min-w-0 max-w-full flex-col border-s border-dd-border bg-dd-surface shadow-dd-elevated motion-reduce:animate-none"
    : `flex max-h-[85vh] min-w-0 w-full flex-col overflow-hidden rounded-dd-lg border border-dd-border bg-dd-surface shadow-dd-elevated motion-reduce:animate-none ${SIZES[size] ?? SIZES.md}`;
  const dialogClass = drawer
    ? "fixed inset-0 m-0 flex h-full w-full max-w-none items-stretch justify-end overflow-hidden border-0 bg-transparent p-0 backdrop:bg-dd-backdrop backdrop:backdrop-blur-sm rtl:justify-start [&:not([open])]:hidden"
    : "fixed inset-0 m-0 flex h-full w-full max-w-none items-center justify-center overflow-hidden border-0 bg-transparent p-4 backdrop:bg-dd-backdrop backdrop:backdrop-blur-sm [&:not([open])]:hidden";

  return createPortal(
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      aria-labelledby={title ? titleId : undefined}
      aria-describedby={subtitle ? descriptionId : undefined}
      className={`${dialogClass} ${className}`}
      onCancel={handleCancel}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <section
        role="document"
        style={drawer ? { width } : undefined}
        className={`${surfaceClass} ${surfaceClassName}`}
      >
        {/* Modal content uses 16px padding on narrow screens and the canonical 20px from sm upward. */}
        <header className="flex min-w-0 flex-wrap items-start justify-between gap-3 border-b border-dd-border-subtle px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5 break-words">
            {title ? <h2 id={titleId} className="text-base font-semibold text-dd-text break-words">{title}</h2> : null}
            {subtitle ? <p id={descriptionId} className="text-xs text-dd-muted break-words">{subtitle}</p> : null}
          </div>
          {showClose ? (
          <button
            type="button"
            aria-label="Close"
            disabled={!dismissible}
            onClick={requestClose}
            className="-me-2 -my-1.5 flex size-dd-control shrink-0 items-center justify-center rounded-dd text-dd-muted outline-none transition-colors hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[20px] leading-none">close</span>
          </button>
          ) : null}
        </header>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-4 text-[13px] leading-relaxed text-dd-text sm:px-5">{children}</div>
        {footer ? <footer className="flex min-w-0 flex-wrap items-center justify-end gap-2 border-t border-dd-border-subtle px-4 py-3 sm:px-5 [&>*]:max-w-full [&>*]:min-w-0 [&>*]:whitespace-normal [&>*]:break-words [&>a]:min-h-11 [&>button]:min-h-11">{footer}</footer> : null}
      </section>
    </dialog>,
    document.body,
  );
}
