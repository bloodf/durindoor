/**
 * Focused-geometry measurement for the Storybook control gate.
 *
 * The order of operations is the contract this module owns:
 *
 *   1. focus the node the gate intends to judge,
 *   2. let the layout that focus produced settle,
 *   3. scroll the target a user actually operates into view,
 *   4. measure that target's rect, clips and hit-test,
 *   5. read the focus state at the moment the sample is recorded.
 *
 * Measuring before focusing records the *unfocused* box beside a
 * `focused: true` flag. A control whose focus state moves it - the v5 skip
 * link rests at `top: -80px` and `.v5-skip:focus` moves it to `top: 12px` -
 * then reports a rectangle belonging to neither state, and the gate fails a
 * control for geometry no user ever sees. Focusing first also means the
 * scroll in step 3 centres the box that will actually be painted, instead of
 * centring a resting box that focus is about to move.
 *
 * Focus is never assumed: it is read from `document.activeElement` when the
 * record is built, so a control that cannot take focus, or whose focus was
 * stolen while the layout settled, is reported as `focused: false` and fails.
 * Nothing is dropped for failing to focus or for being unmeasurable.
 *
 * The first focus attempt is also part of the contract. Its result is read in
 * the same task as the `focus()` call, and the record requires *both* that
 * result and the focus state at measurement time. A later re-assert exists only
 * for layout movement that happens after focus was genuinely taken; it can
 * never convert a control that refused focus on the first attempt into a
 * passing one.
 *
 * Every stage is exported so
 * tests/unit/storybook-focused-geometry.test.js can drive both this order and
 * the superseded scroll-then-focus order through the same code. The module is
 * injected into the page as source by tests/e2e/storybook.spec.js, because
 * `page.evaluate` cannot import a module, so it must not import anything and
 * must not touch a global at load time.
 */

/** Minimum pointer target the gate enforces, in CSS pixels. */
export const TARGET_SIZE_PX = 44;

/**
 * Frames awaited after `focus()` before anything is measured. One frame
 * commits the style/layout the focus state produced; the second guarantees the
 * measurement runs in a frame after that commit rather than inside it.
 */
export const FOCUS_SETTLE_FRAMES = 2;

/** Frames awaited after an instant scroll, unchanged by the ordering fix. */
export const SCROLL_SETTLE_FRAMES = 1;

const SCROLLPORT_OVERFLOW = /^(auto|scroll|hidden|clip)$/;

/** The surface the gate measures: the top-most modal dialog, else the story root. */
export function resolveMeasurementRoot(document) {
  return [...document.querySelectorAll("dialog:modal")].at(-1) ?? document.querySelector("#storybook-root");
}

/**
 * The node a user actually points at, and the focus host that stands in for it.
 *
 * Checkboxes/radios are operated through their label; a code editor is
 * operated through its focusable wrapper, not the element the editor parks at
 * the caret to receive keystrokes and IME composition. Monaco uses either a
 * hidden textarea or, with the newer EditContext path, a `.native-edit-context`
 * div; both are positioned at the caret and cannot be resized without breaking
 * caret math, so the wrapper is the honest target.
 *
 * @param {Element} node candidate control
 * @returns {{ target: Element, editorHost: Element | null }}
 */
export function resolveMeasurementTarget(node) {
  const editorHost = node.matches("textarea.inputarea, .native-edit-context")
    ? node.closest(".dd-monaco-surface[tabindex]")
    : null;
  const target = editorHost
    ?? (node.matches("input[type=checkbox],input[type=radio]") && node.labels?.length ? node.labels[0] : node);
  return { target, editorHost };
}

/**
 * Whether this candidate is on the interaction surface at all.
 *
 * Closed native disclosures remove their content from the interaction surface
 * even when cached layout rectangles remain nonzero. Their first summary stays
 * actionable; open disclosures and all modal controls remain measured.
 *
 * @param {Element} node candidate control
 * @param {{ getComputedStyle: (element: Element) => CSSStyleDeclaration }} env
 */
export function isActionableControl(node, env) {
  if (!node.isConnected || node.tabIndex < 0 || node.matches(":disabled") || node.closest("[inert]")) return false;
  let hiddenDisclosure = false;
  for (let ancestor = node.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.matches("details:not([open])") && !ancestor.querySelector(":scope > summary")?.contains(node)) {
      hiddenDisclosure = true;
      break;
    }
  }
  if (hiddenDisclosure) return false;
  const style = env.getComputedStyle(node);
  if (style.visibility !== "visible" || style.display === "none" || !node.getClientRects().length) return false;
  return true;
}

/** Focus the intended node without letting the browser scroll for us. */
export function focusControl(node) {
  node.focus({ preventScroll: true });
}

/**
 * Center through native nested-scrollport traversal instead of leaving a
 * fitting control on a fractional clip edge. Instant scrolling completes
 * preparation before measurement; oversized targets still use strict clips.
 */
export function scrollTargetIntoView(target) {
  target.scrollIntoView({ behavior: "instant", block: "center", inline: "center" });
}

/** Wait `frames` animation frames so a style/layout change is committed. */
export async function settleLayout(env, frames = 1) {
  for (let frame = 0; frame < frames; frame += 1) {
    await new Promise((resolve) => env.requestAnimationFrame(resolve));
  }
}

/**
 * Whether the intended node holds focus right now. An editor proxy counts
 * through the wrapper that is its honest target.
 *
 * @param {Element} node candidate control
 * @param {Element | null} editorHost focus host standing in for the node
 * @param {{ document: Document }} env
 */
export function holdsFocus(node, editorHost, env) {
  const active = env.document.activeElement;
  return active === node || (!!editorHost && !!active && editorHost.contains(active));
}

/**
 * Measure the target as painted: its rect, the visible intersection after
 * clipping, the point a pointer would land on, and whether that point reaches
 * the target at 44px or more.
 *
 * @param {Element} node candidate control (decides the inline-link exemption)
 * @param {Element} target surface the user operates
 * @param {{ document: Document, getComputedStyle: (element: Element) => CSSStyleDeclaration }} env
 */
export function measureTarget(node, target, env) {
  const { document, getComputedStyle } = env;
  const rect = target.getBoundingClientRect();
  // A tall keyboard region can extend beyond a modal's scrollport. Hit-test
  // its actually visible intersection, not a center outside the painted area.
  // Clipping reduces the effective target too; it never relaxes the 44px floor.
  let left = Math.max(0, rect.left);
  let top = Math.max(0, rect.top);
  let right = Math.min(document.documentElement.clientWidth, rect.right);
  let bottom = Math.min(document.documentElement.clientHeight, rect.bottom);
  // Top-layer boxes escape clips imposed by their DOM ancestors. Apply clips
  // inside/on the boundary, but never overflow-hidden body above it. A
  // role=dialog or merely open dialog is not a top-layer boundary.
  const topLayer = (element) => element.matches(":modal, :popover-open")
    || element === document.fullscreenElement;
  for (let ancestor = topLayer(target) ? null : target.parentElement; ancestor; ancestor = ancestor.parentElement) {
    const ancestorStyle = getComputedStyle(ancestor);
    const clip = ancestor.getBoundingClientRect();
    if (SCROLLPORT_OVERFLOW.test(ancestorStyle.overflowX)) {
      left = Math.max(left, clip.left + ancestor.clientLeft);
      right = Math.min(right, clip.left + ancestor.clientLeft + ancestor.clientWidth);
    }
    if (SCROLLPORT_OVERFLOW.test(ancestorStyle.overflowY)) {
      top = Math.max(top, clip.top + ancestor.clientTop);
      bottom = Math.min(bottom, clip.top + ancestor.clientTop + ancestor.clientHeight);
    }
    if (topLayer(ancestor)) break;
  }
  const visibleRect = { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  const hitPoint = { x: left + visibleRect.width / 2, y: top + visibleRect.height / 2 };
  const center = visibleRect.width > 0 && visibleRect.height > 0 ? document.elementFromPoint(hitPoint.x, hitPoint.y) : null;
  const hitTest = center === target || (center !== null && target.contains(center));
  const inlineLink = node.tagName === "A" && getComputedStyle(node).display === "inline" && node.parentElement?.closest("p,li");
  const targetSize = !!inlineLink || (visibleRect.width >= TARGET_SIZE_PX && visibleRect.height >= TARGET_SIZE_PX);
  return {
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    visibleRect,
    hitPoint,
    hitTest,
    targetSize,
  };
}

/**
 * Build the evidence record. `focused` is whatever the page reported at
 * measurement time; it is never defaulted to true.
 *
 * @param {Element} node candidate control
 * @param {ReturnType<typeof measureTarget>} measured
 * @param {boolean} focused
 */
export function controlRecord(node, measured, focused) {
  return {
    name: node.getAttribute("aria-label") || node.textContent.trim(),
    ...measured,
    focused,
    status: measured.hitTest && measured.targetSize && focused ? "pass" : "fail",
  };
}

/**
 * Measure one control in the correct order: focus, settle, scroll, measure,
 * then read focus.
 *
 * The result of the first `focus()` call is captured before any frame runs and
 * is required, together with the focus state at measurement time, for the
 * record to report `focused: true`. That makes the first attempt mandatory: a
 * control whose own focus handler redirects focus away synchronously, or that
 * silently declines the first call, fails even though a later re-assert would
 * succeed. The single re-assert still covers a focus stolen *after* focus was
 * taken - a layout effect that moves focus on the next frame - so a sample is
 * not built from a node that lost focus while the layout settled; it cannot
 * retroactively repair the first attempt.
 *
 * @param {Element} node candidate control
 * @param {{ document: Document, getComputedStyle: (element: Element) => CSSStyleDeclaration, requestAnimationFrame: (callback: FrameRequestCallback) => number }} env
 */
export async function measureFocusedControl(node, env) {
  const { target, editorHost } = resolveMeasurementTarget(node);
  focusControl(node);
  // Same task as the call above: nothing that runs later can rewrite it.
  const firstAttemptFocused = holdsFocus(node, editorHost, env);
  await settleLayout(env, FOCUS_SETTLE_FRAMES);
  if (!holdsFocus(node, editorHost, env)) {
    focusControl(node);
    await settleLayout(env, FOCUS_SETTLE_FRAMES);
  }
  scrollTargetIntoView(target);
  await settleLayout(env, SCROLL_SETTLE_FRAMES);
  const measured = measureTarget(node, target, env);
  return controlRecord(node, measured, firstAttemptFocused && holdsFocus(node, editorHost, env));
}

/**
 * Measure every actionable control under `root`, then hand focus back to
 * whatever held it when the sweep started.
 *
 * @param {Element} root surface to sweep
 * @param {{ document: Document, getComputedStyle: (element: Element) => CSSStyleDeclaration, requestAnimationFrame: (callback: FrameRequestCallback) => number }} env
 */
export async function measureFocusedControls(root, env) {
  const controls = [];
  const opener = env.document.activeElement;
  for (const node of root.querySelectorAll("button, a[href], input, select, textarea, summary, [tabindex]")) {
    if (!isActionableControl(node, env)) continue;
    controls.push(await measureFocusedControl(node, env));
  }
  if (opener?.isConnected) opener.focus({ preventScroll: true });
  return controls;
}
