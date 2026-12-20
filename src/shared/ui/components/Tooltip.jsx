import { allowsIconTooltip } from "@/shared/ui/v5/motion/ReviewNativeButton.jsx";
import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
} from "react";
import { isBrowser, isFunction, isUndefined } from "../../utils/typeChecks.js";

const GAP = 8;
const HIDE_DELAY = 120;
const TOUCH_DELAY = 2500;

function hasPresence(state) {
  return state.hovered || state.focused || state.popup || state.touch || false;
}

function dismiss(state) {
  // Hiding a popover does not guarantee a final pointerleave.
  const next = { ...state, popup: false, open: false };
  return { ...next, dismissed: hasPresence(next) };
}

// Try the requested side, its opposite, then the other axis. In a cramped
// viewport keep as much of the original trigger uncovered as possible.
function tooltipPosition(trigger, popup, width, height, side) {
  const clampX = (x) => Math.max(GAP, Math.min(x, width - popup.width - GAP));
  const clampY = (y) => Math.max(GAP, Math.min(y, height - popup.height - GAP));
  const centerX = clampX((trigger.left + trigger.right - popup.width) / 2);
  const centerY = clampY((trigger.top + trigger.bottom - popup.height) / 2);
  const vertical = [[centerX, trigger.top - popup.height - GAP], [centerX, trigger.bottom + GAP]];
  const horizontal = [[trigger.left - popup.width - GAP, centerY], [trigger.right + GAP, centerY]];
  const [primary, other] = side === "left" || side === "right"
    ? [horizontal, vertical] : [vertical, horizontal];
  if (side === "bottom" || side === "right") primary.reverse();

  let best;
  let leastOverlap = Infinity;
  for (const [x, y] of [...primary, ...other]) {
    const left = clampX(x);
    const top = clampY(y);
    if (left === x && top === y) return { left, top };
    const overlap = Math.max(0, Math.min(trigger.right, left + popup.width) - Math.max(trigger.left, left))
      * Math.max(0, Math.min(trigger.bottom, top + popup.height) - Math.max(trigger.top, top));
    if (overlap < leastOverlap) {
      leastOverlap = overlap;
      best = { left, top };
    }
  }
  return best;
}

/**
 * Durin DS — Tooltip.
 *
 * Describes one existing, focusable trigger. Where the Popover API is
 * available the bubble is a native `popover="manual"` element shown/hidden
 * imperatively via `showPopover()`/`hidePopover()`, so it renders in the
 * browser top layer — clipped only by the viewport, never by sidebar or
 * scroll-container overflow. Older browsers fall back to plain fixed
 * positioning (still viewport-clamped, just outside the top layer).
 * `aria-describedby` stays on the trigger; the popover is referenced by id.
 * Pointer hover, keyboard focus, popup hover, and touch keep independent
 * presence state so one input leaving cannot hide another input's tooltip.
 * Escape dismisses until every trigger/popup presence ends.
 * Tooltips are gated by `allowsIconTooltip` and open on icon hover/touch or
 * focus on icon-bearing triggers.
 *
 * @param {object} props
 * @param {React.ReactNode} props.content Short descriptive text.
 * @param {"top"|"bottom"|"left"|"right"} [props.side] Preferred bubble side.
 * @param {React.ReactElement} props.children Existing focusable trigger; its props/handlers are preserved.
 */
export default function Tooltip({ content, side = "top", children }) {
  const child = isValidElement(children) ? Children.only(children) : null;
  if (!content || !child) return children;
  if (!allowsIconTooltip(children)) return cloneElement(child, { title: undefined });
  return <IconTooltip child={child} content={content} side={side} />;
}

function IconTooltip({ child, content, side }) {
  const id = useId();
  const triggerRef = useRef(null);
  const popupRef = useRef(null);
  const hideTimer = useRef(null);
  const touchTimer = useRef(null);
  const expectedPopoverState = useRef(null);
  const [state, setState] = useState({ open: false, dismissed: false });
  const { open } = state;
  const present = hasPresence(state);
  const hasDom = isBrowser();

  // Only a real change in presence starts the short gap between the trigger
  // and bubble. Idle controls need no timers or follow-up render at mount.
  function updatePresence(change) {
    setState((previous) => {
      const next = { ...previous, ...change };
      const active = hasPresence(next);
      next.dismissed = active && previous.dismissed && !change.touch;
      next.open = !next.dismissed && (active || previous.open);
      return next;
    });
  }

  const supportsPopover =
    hasDom && !isUndefined(globalThis.HTMLElement) &&
    isFunction(globalThis.HTMLElement.prototype.showPopover) &&
    isFunction(globalThis.HTMLElement.prototype.hidePopover);

  useEffect(
    () => () => {
      clearTimeout(hideTimer.current);
      clearTimeout(touchTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!open || present) return undefined;
    hideTimer.current = setTimeout(() => {
      setState((current) => hasPresence(current) ? current : { ...current, open: false });
    }, HIDE_DELAY);
    return () => clearTimeout(hideTimer.current);
  }, [open, present]);

  // Reflect `open` onto the native popover; native dismissals keep tooltip
  // dismissed until every input-presence source ends.
  useLayoutEffect(() => {
    if (!hasDom || !supportsPopover || !popupRef.current) return undefined;
    const el = popupRef.current;
    const onToggle = (event) => {
      const nowOpen = event.newState ? event.newState === "open" : el.matches(":popover-open");
      const expected = expectedPopoverState.current;
      expectedPopoverState.current = null;
      if (expected === nowOpen) return;
      setState((current) => nowOpen ? { ...current, open: true, dismissed: false } : dismiss(current));
    };
    el.addEventListener("toggle", onToggle);

    if (el.isConnected) {
      const isShown = el.matches(":popover-open");
      if (open && !isShown) {
        expectedPopoverState.current = true;
        el.showPopover();
      } else if (!open && isShown) {
        expectedPopoverState.current = false;
        el.hidePopover();
      }
    }

    return () => el.removeEventListener("toggle", onToggle);
  }, [hasDom, open, supportsPopover]);

  useEffect(() => {
    if (!open || !hasDom) return undefined;
    const dismissOnEscape = (event) => {
      if (event.key === "Escape") {
        clearTimeout(hideTimer.current);
        setState(dismiss);
      }
    };
    globalThis.document.addEventListener("keydown", dismissOnEscape);
    return () => globalThis.document.removeEventListener("keydown", dismissOnEscape);
  }, [hasDom, open]);

  useLayoutEffect(() => {
    if (!open || !hasDom) return undefined;

    const anchor = triggerRef.current;
    const popup = popupRef.current;
    if (!anchor || !popup) return undefined;
    const place = () => {
      const { left, top } = tooltipPosition(
        anchor.getBoundingClientRect(), popup.getBoundingClientRect(),
        window.innerWidth, window.innerHeight, side,
      );
      popup.style.left = `${left}px`;
      popup.style.top = `${top}px`;
    };

    place();
    // Labels may wrap after a translation or font loads, with no window resize.
    const observer = isFunction(globalThis.ResizeObserver) ? new ResizeObserver(place) : null;
    observer?.observe(anchor);
    observer?.observe(popup);
    window.addEventListener("resize", place);
    globalThis.document.addEventListener("scroll", place, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
      globalThis.document.removeEventListener("scroll", place, true);
    };
  }, [hasDom, open, side, content]);

  const iconSelector = ".material-symbols-outlined, .v5-motion-icon, svg, img";

  const describedBy = [child.props["aria-describedby"], id].filter(Boolean).join(" ");
  const trigger = cloneElement(child, {
    "aria-describedby": describedBy,
    onMouseOver: (event) => {
      updatePresence({ hovered: !!event.target.closest?.(iconSelector) });
      child.props.onMouseOver?.(event);
    },
    onMouseLeave: (event) => {
      updatePresence({ hovered: false });
      child.props.onMouseLeave?.(event);
    },
    onFocus: (event) => {
      if (event.currentTarget.matches(iconSelector) || event.currentTarget.querySelector(iconSelector)) updatePresence({ focused: true });
      child.props.onFocus?.(event);
    },
    onBlur: (event) => {
      updatePresence({ focused: false });
      child.props.onBlur?.(event);
    },
  });

  return (
    <>
      <span
        ref={triggerRef}
        className="inline-flex"
        onPointerDown={(event) => {
          if (event.pointerType !== "touch" || !event.target.closest?.(iconSelector)) return;
          updatePresence({ touch: true });
          clearTimeout(touchTimer.current);
          touchTimer.current = setTimeout(() => updatePresence({ touch: false }), TOUCH_DELAY);
        }}
      >
        {trigger}
      </span>
      <span
        ref={popupRef}
        id={id}
        role="tooltip"
        {...(supportsPopover ? { popover: "manual" } : {})}
        onMouseEnter={() => updatePresence({ popup: true })}
        onMouseLeave={() => updatePresence({ popup: false })}
        className={`fixed z-[60] w-max max-w-[min(20rem,calc(100vw-16px))] max-h-[calc(100dvh-16px)] overflow-auto [overflow-wrap:anywhere] rounded-dd border border-dd-border bg-dd-surface-3 px-2 py-1 text-xs text-dd-text shadow-dd-elevated transition-opacity duration-150 motion-reduce:transition-none ${
          open ? "opacity-100" : "pointer-events-none invisible opacity-0"
        }`}
        style={{ inset: "auto", margin: 0 }}
      >
        {content}
      </span>
    </>
  );
}
