// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  FOCUS_SETTLE_FRAMES,
  SCROLL_SETTLE_FRAMES,
  TARGET_SIZE_PX,
  controlRecord,
  focusControl,
  holdsFocus,
  measureFocusedControl,
  measureFocusedControls,
  measureTarget,
  resolveMeasurementTarget,
  scrollTargetIntoView,
  settleLayout,
} from "../e2e/helpers/focused-geometry.js";

const VIEWPORT = { width: 1280, height: 720 };

// src/shared/ui/v5/v5.css: `.v5-skip { position: fixed; top: -80px }` and
// `.v5-skip:focus { top: 12px }`. The runtime artifact reported the skip link
// at y=-80 with focused=true, which is the resting box beside a focused flag.
const SKIP_RESTING = [16, -80, 180, 44];
const SKIP_FOCUSED = [16, 12, 180, 44];

const SKIP_STYLES = `
.v5-skip { position: fixed; left: 16px; top: -80px; padding: 12px; display: block; }
.v5-skip:focus { top: 12px; }
`;

/**
 * happy-dom has no layout engine and does not apply `:focus` rules, so the
 * boxes a real browser paints are supplied here from the authored source.
 * `focusBoxes` is the focus-induced geometry of a control; everything else
 * keeps its resting box. `scrollIntoView` is recorded and otherwise inert, so
 * the only variable between the two measurement orders is when focus happens.
 *
 * Four focus failures are modelled, because the gate must survive all of them:
 * `unfocusable` never takes focus; `silentFirstFocus` ignores the first
 * `focus()` call and honours later ones; `redirects` moves focus to another
 * node inside the call itself; `frameSteals` moves focus to another node on a
 * later animation frame, i.e. asynchronously, after `focus()` already returned.
 *
 * @param {{ html: string, styles?: string, boxes: Record<string, number[]>, focusBoxes?: Record<string, number[]>,
 *   unfocusable?: string[], silentFirstFocus?: string[], redirects?: Record<string, { to: string, times: number }>,
 *   frameSteals?: { frame: number, to: string }[], topLayer?: string[] }} options
 */
function mount({
  html,
  styles = "",
  boxes,
  focusBoxes = {},
  unfocusable = [],
  silentFirstFocus = [],
  redirects = {},
  frameSteals = [],
  topLayer = [],
}) {
  document.head.innerHTML = `<style>${styles}</style>`;
  document.body.innerHTML = html;
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: VIEWPORT.width });
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: VIEWPORT.height });
  const calls = [];
  const boxFor = (element) => {
    const modelled = (document.activeElement === element ? focusBoxes[element.id] : undefined) ?? boxes[element.id];
    const [x, y, width, height] = modelled ?? [0, 0, 0, 0];
    return { x, y, width, height, top: y, left: x, right: x + width, bottom: y + height };
  };
  for (const element of document.querySelectorAll("*")) {
    const nativeFocus = element.focus.bind(element);
    const nativeMatches = element.matches.bind(element);
    const redirect = redirects[element.id];
    let focusCalls = 0;
    // The document element supplies the viewport the measurement clips against;
    // every other element's client box is the modelled paint area.
    const clientBox = element === document.documentElement
      ? {}
      : {
        clientLeft: { configurable: true, value: 0 },
        clientTop: { configurable: true, value: 0 },
        clientWidth: { configurable: true, get: () => boxFor(element).width },
        clientHeight: { configurable: true, get: () => boxFor(element).height },
      };
    Object.defineProperties(element, {
      getBoundingClientRect: { configurable: true, value: () => boxFor(element) },
      getClientRects: {
        configurable: true,
        value: () => {
          const rect = boxFor(element);
          return rect.width > 0 && rect.height > 0 ? [rect] : [];
        },
      },
      ...clientBox,
      scrollIntoView: { configurable: true, value: () => { calls.push(`scroll:${element.id}`); } },
      focus: {
        configurable: true,
        value: (options) => {
          calls.push(`focus:${element.id}`);
          focusCalls += 1;
          if (unfocusable.includes(element.id)) return;
          if (silentFirstFocus.includes(element.id) && focusCalls === 1) return;
          if (redirect && redirect.times > 0) {
            redirect.times -= 1;
            document.getElementById(redirect.to).focus(options);
            return;
          }
          nativeFocus(options);
        },
      },
      // happy-dom implements neither `:modal` nor `:popover-open`; a browser
      // reports the top-layer state of an open modal dialog through them.
      matches: {
        configurable: true,
        value: (selector) => (topLayer.includes(element.id) && selector === ":modal, :popover-open") || nativeMatches(selector),
      },
    });
  }
  // Paint order is document order here: the last element whose box contains
  // the point is the one a pointer would reach.
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: (x, y) => {
      if (x < 0 || y < 0 || x > VIEWPORT.width || y > VIEWPORT.height) return null;
      let hit = null;
      for (const element of document.querySelectorAll("*")) {
        const rect = boxFor(element);
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) hit = element;
      }
      return hit;
    },
  });
  let frames = 0;
  return {
    calls,
    env: {
      document,
      getComputedStyle: computeStyle,
      requestAnimationFrame: (callback) => window.requestAnimationFrame(() => {
        frames += 1;
        // A layout or focus effect that runs on a later frame, long after
        // `focus()` returned - the asynchronous counterpart of `redirects`.
        for (const steal of frameSteals) {
          if (steal.frame === frames) document.getElementById(steal.to).focus({ preventScroll: true });
        }
        callback();
      }),
    },
  };
}

/**
 * happy-dom computes only what a stylesheet declares, so the four properties
 * the measurement reads are filled with their CSS initial values when the
 * cascade produced nothing.
 */
function computeStyle(element) {
  const style = window.getComputedStyle(element);
  return {
    visibility: style.visibility || "visible",
    display: style.display || "block",
    overflowX: style.overflowX || "visible",
    overflowY: style.overflowY || "visible",
  };
}

/**
 * The superseded order, composed from the same exported stages this module
 * ships: scroll, measure, then focus. Nothing here is a re-implementation -
 * only the sequence differs from measureFocusedControl.
 */
async function measureScrollThenFocus(node, env) {
  const { target, editorHost } = resolveMeasurementTarget(node);
  scrollTargetIntoView(target);
  await settleLayout(env, SCROLL_SETTLE_FRAMES);
  const measured = measureTarget(node, target, env);
  focusControl(node);
  return controlRecord(node, measured, holdsFocus(node, editorHost, env));
}

const skipLink = (overrides = {}) => mount({
  html: `<div id="storybook-root"><a class="v5-skip" id="skip" href="#v5-main">Skip to workspace</a><button id="action">Save</button></div>`,
  styles: SKIP_STYLES,
  boxes: { "storybook-root": [0, 0, 1280, 720], skip: SKIP_RESTING, action: [16, 120, 120, 44] },
  focusBoxes: { skip: SKIP_FOCUSED },
  ...overrides,
});

describe("measurement order", () => {
  it("records the resting box beside focused: true when it scrolls and measures before focusing", async () => {
    const { env } = skipLink();
    const record = await measureScrollThenFocus(document.getElementById("skip"), env);
    // Exactly the runtime evidence: y=-80 with focused=true, a rectangle that
    // belongs to neither the resting nor the focused state.
    expect(record.rect.y).toBe(-80);
    expect(record.focused).toBe(true);
    expect(record.visibleRect.height).toBe(0);
    expect(record.hitTest).toBe(false);
    expect(record.targetSize).toBe(false);
    expect(record.status).toBe("fail");
  });

  it("measures the focused box and passes when it focuses, settles, then scrolls and measures", async () => {
    const { env } = skipLink();
    const record = await measureFocusedControl(document.getElementById("skip"), env);
    expect(record.rect.y).toBe(12);
    expect(record.visibleRect).toEqual({ x: 16, y: 12, width: 180, height: 44 });
    expect(record.hitTest).toBe(true);
    expect(record.targetSize).toBe(true);
    expect(record.focused).toBe(true);
    expect(record.status).toBe("pass");
  });

  it("focuses before it scrolls the target into view", async () => {
    const superseded = skipLink();
    await measureScrollThenFocus(document.getElementById("skip"), superseded.env);
    expect(superseded.calls).toEqual(["scroll:skip", "focus:skip"]);

    const corrected = skipLink();
    await measureFocusedControl(document.getElementById("skip"), corrected.env);
    expect(corrected.calls).toEqual(["focus:skip", "scroll:skip"]);
  });

  it("keeps the authored settle frames and target floor", () => {
    expect(TARGET_SIZE_PX).toBe(44);
    expect(FOCUS_SETTLE_FRAMES).toBeGreaterThanOrEqual(2);
    expect(SCROLL_SETTLE_FRAMES).toBeGreaterThanOrEqual(1);
  });
});

describe("failures the corrected order still reports", () => {
  it("fails a focused target that stays clipped by its scrollport", async () => {
    const { env } = mount({
      html: `<div id="storybook-root"><div id="scroller"><button id="tall">Keyboard region</button></div></div>`,
      styles: "#scroller { overflow-y: auto; }",
      boxes: { "storybook-root": [0, 0, 1280, 720], scroller: [0, 100, 400, 100], tall: [0, 160, 200, 80] },
    });
    const record = await measureFocusedControl(document.getElementById("tall"), env);
    expect(record.focused).toBe(true);
    expect(record.hitTest).toBe(true);
    expect(record.visibleRect.height).toBe(40);
    expect(record.targetSize).toBe(false);
    expect(record.status).toBe("fail");
  });

  it("fails a focused target that stays under the 44px floor", async () => {
    const { env } = mount({
      html: `<div id="storybook-root"><button id="small">Go</button></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], small: [10, 10, 32, 32] },
    });
    const record = await measureFocusedControl(document.getElementById("small"), env);
    expect(record.focused).toBe(true);
    expect(record.visibleRect).toEqual({ x: 10, y: 10, width: 32, height: 32 });
    expect(record.targetSize).toBe(false);
    expect(record.status).toBe("fail");
  });

  it("fails a focused target another element covers at the hit point", async () => {
    const { env } = mount({
      html: `<div id="storybook-root"><button id="target">Save</button><div id="overlay"></div></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], target: [10, 10, 100, 44], overlay: [10, 10, 100, 44] },
    });
    const record = await measureFocusedControl(document.getElementById("target"), env);
    expect(record.focused).toBe(true);
    expect(record.targetSize).toBe(true);
    expect(record.hitTest).toBe(false);
    expect(record.status).toBe("fail");
  });

  it("records an unfocusable control instead of skipping it", async () => {
    const { env, calls } = mount({
      html: `<div id="storybook-root"><button id="dead">Save</button></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], dead: [10, 10, 120, 44] },
      unfocusable: ["dead"],
    });
    const controls = await measureFocusedControls(document.getElementById("storybook-root"), env);
    expect(controls).toHaveLength(1);
    expect(controls[0].focused).toBe(false);
    expect(controls[0].targetSize).toBe(true);
    expect(controls[0].status).toBe("fail");
    // The single re-assert is bounded: focus is attempted, then attempted once more.
    expect(calls.filter((call) => call === "focus:dead")).toHaveLength(2);
  });

  it("fails when focus is stolen again after the single re-assert", async () => {
    const { env } = mount({
      html: `<div id="storybook-root"><button id="target">Save</button><button id="decoy">Other</button></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], target: [10, 10, 120, 44], decoy: [10, 80, 120, 44] },
      redirects: { target: { to: "decoy", times: 2 } },
    });
    const record = await measureFocusedControl(document.getElementById("target"), env);
    expect(record.focused).toBe(false);
    expect(record.status).toBe("fail");
  });

  it("fails when the first focus attempt is redirected away, even though the single re-assert would hold", async () => {
    const { env, calls } = mount({
      html: `<div id="storybook-root"><button id="target">Save</button><button id="decoy">Other</button></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], target: [10, 10, 120, 44], decoy: [10, 80, 120, 44] },
      redirects: { target: { to: "decoy", times: 1 } },
    });
    const record = await measureFocusedControl(document.getElementById("target"), env);
    // The re-assert ran and did take focus, so the sample below is the focused
    // geometry of a perfectly reachable control. The record still reports the
    // first attempt's failure: a control whose own focus handler turns focus
    // away on the first call is not one a user can reach by tabbing to it.
    expect(calls.filter((call) => call === "focus:target")).toHaveLength(2);
    expect(record.hitTest).toBe(true);
    expect(record.targetSize).toBe(true);
    expect(record.focused).toBe(false);
    expect(record.status).toBe("fail");
  });
});

describe("first focus attempt is mandatory", () => {
  it("fails a control that silently declines the first focus call even though the re-assert takes", async () => {
    const { env, calls } = mount({
      html: `<div id="storybook-root"><button id="target">Save</button></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], target: [10, 10, 120, 44] },
      silentFirstFocus: ["target"],
    });
    const record = await measureFocusedControl(document.getElementById("target"), env);
    // No decoy, no redirect: focus simply never arrived on the first call.
    // Nothing but the captured first-attempt result can catch this.
    expect(calls).toEqual(["focus:target", "focus:target", "scroll:target"]);
    expect(record.hitTest).toBe(true);
    expect(record.targetSize).toBe(true);
    expect(record.focused).toBe(false);
    expect(record.status).toBe("fail");
  });

  it("keeps a control whose focus is stolen asynchronously while the layout settles", async () => {
    const { env, calls } = mount({
      html: `<div id="storybook-root"><button id="target">Save</button><button id="decoy">Other</button></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], target: [10, 10, 120, 44], decoy: [10, 80, 120, 44] },
      frameSteals: [{ frame: 1, to: "decoy" }],
    });
    const record = await measureFocusedControl(document.getElementById("target"), env);
    // The first attempt genuinely took focus; the steal is a later layout
    // effect, which is exactly what the single re-assert exists for. This is
    // the recovery the redirect case above must not be allowed to borrow.
    expect(calls).toEqual(["focus:target", "focus:decoy", "focus:target", "scroll:target"]);
    expect(record.hitTest).toBe(true);
    expect(record.targetSize).toBe(true);
    expect(record.focused).toBe(true);
    expect(record.status).toBe("pass");
  });

  it("fails when focus is stolen asynchronously again after the re-assert", async () => {
    const { env } = mount({
      html: `<div id="storybook-root"><button id="target">Save</button><button id="decoy">Other</button></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], target: [10, 10, 120, 44], decoy: [10, 80, 120, 44] },
      frameSteals: [{ frame: 1, to: "decoy" }, { frame: 3, to: "decoy" }],
    });
    const record = await measureFocusedControl(document.getElementById("target"), env);
    // The first attempt held, so requiring it is not what fails this control:
    // the focus state read at measurement time is false, and that half of the
    // conjunction is what the record reports.
    expect(record.focused).toBe(false);
    expect(record.status).toBe("fail");
  });

  it("fails when focus is stolen asynchronously while the scroll settles", async () => {
    const { env } = mount({
      html: `<div id="storybook-root"><button id="target">Save</button><button id="decoy">Other</button></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], target: [10, 10, 120, 44], decoy: [10, 80, 120, 44] },
      frameSteals: [{ frame: 3, to: "decoy" }],
    });
    const record = await measureFocusedControl(document.getElementById("target"), env);
    // No re-assert is triggered at all here: focus survived both settle frames
    // and was lost on the scroll frame, after the re-assert window closed.
    expect(record.focused).toBe(false);
    expect(record.status).toBe("fail");
  });

  it("measures the focused skip box when focus is stolen asynchronously and re-asserted", async () => {
    const { env } = skipLink({ frameSteals: [{ frame: 1, to: "action" }] });
    const record = await measureFocusedControl(document.getElementById("skip"), env);
    // The focused geometry this whole fix exists to measure is preserved
    // through the re-assert path: y=12, never the resting y=-80.
    expect(record.rect.y).toBe(12);
    expect(record.visibleRect).toEqual({ x: 16, y: 12, width: 180, height: 44 });
    expect(record.hitTest).toBe(true);
    expect(record.targetSize).toBe(true);
    expect(record.focused).toBe(true);
    expect(record.status).toBe("pass");
  });

  it("fails the skip link when the first focus attempt is redirected away, though the focused box is measured", async () => {
    const { env } = skipLink({ redirects: { skip: { to: "action", times: 1 } } });
    const record = await measureFocusedControl(document.getElementById("skip"), env);
    // Geometry is the focused box and the target is reachable, so every other
    // check passes - and the record still fails, because the first attempt did
    // not land. The strengthened assertion cannot be satisfied by geometry.
    expect(record.rect.y).toBe(12);
    expect(record.visibleRect).toEqual({ x: 16, y: 12, width: 180, height: 44 });
    expect(record.hitTest).toBe(true);
    expect(record.targetSize).toBe(true);
    expect(record.focused).toBe(false);
    expect(record.status).toBe("fail");
  });
});

describe("preserved target mapping", () => {
  it("leaves closed disclosure content out and keeps its summary measured", async () => {
    const { env } = mount({
      // happy-dom does not implement the UA focusability of <summary>, which a
      // browser reports as tabIndex 0; the fixture declares it.
      html: `<div id="storybook-root"><details id="panel"><summary id="summary" tabindex="0">More</summary><button id="inside">Hidden action</button></details></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], panel: [0, 0, 200, 100], summary: [0, 0, 200, 44], inside: [0, 50, 200, 44] },
    });
    const controls = await measureFocusedControls(document.getElementById("storybook-root"), env);
    expect(controls.map((control) => control.name)).toEqual(["More"]);
    expect(controls[0].status).toBe("pass");
  });

  it("measures a checkbox through its label", async () => {
    const { env } = mount({
      html: `<div id="storybook-root"><input type="checkbox" id="check"><label for="check" id="check-label">Enable</label></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], check: [0, 0, 20, 20], "check-label": [0, 0, 200, 44] },
    });
    const node = document.getElementById("check");
    expect(resolveMeasurementTarget(node).target).toBe(document.getElementById("check-label"));
    const record = await measureFocusedControl(node, env);
    expect(record.rect).toEqual({ x: 0, y: 0, width: 200, height: 44 });
    expect(record.targetSize).toBe(true);
    expect(record.status).toBe("pass");
  });

  it("measures an editor input proxy through its focusable wrapper", async () => {
    const { env } = mount({
      html: `<div id="storybook-root"><div class="dd-monaco-surface" id="editor" tabindex="0"><textarea class="inputarea" id="proxy"></textarea></div></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], editor: [0, 0, 600, 300], proxy: [10, 10, 1, 1] },
    });
    const node = document.getElementById("proxy");
    expect(resolveMeasurementTarget(node).editorHost).toBe(document.getElementById("editor"));
    const record = await measureFocusedControl(node, env);
    expect(record.rect).toEqual({ x: 0, y: 0, width: 600, height: 300 });
    expect(record.focused).toBe(true);
    expect(record.status).toBe("pass");
  });

  it("keeps the inline-link exemption for a small link inside a paragraph", async () => {
    const { env } = mount({
      html: `<div id="storybook-root"><p id="para"><a href="/docs" id="inline">read the docs</a></p></div>`,
      styles: "p a { display: inline; }",
      boxes: { "storybook-root": [0, 0, 1280, 720], para: [0, 0, 400, 40], inline: [0, 0, 80, 18] },
    });
    const record = await measureFocusedControl(document.getElementById("inline"), env);
    expect(record.visibleRect.height).toBe(18);
    expect(record.targetSize).toBe(true);
    expect(record.status).toBe("pass");
  });

  it("lets a top-layer dialog escape clips imposed by its DOM ancestors", async () => {
    const { env } = mount({
      html: `<div id="storybook-root"><div id="clip"><dialog id="modal" open><button id="inside">Confirm</button></dialog></div></div>`,
      styles: "#clip { overflow: hidden; }",
      boxes: { "storybook-root": [0, 0, 1280, 720], clip: [0, 0, 300, 50], modal: [0, 0, 300, 400], inside: [0, 60, 200, 44] },
      topLayer: ["modal"],
    });
    const record = await measureFocusedControl(document.getElementById("inside"), env);
    // With the top-layer rule broken, #clip would reduce the visible height
    // to 0 and the control would fail.
    expect(record.visibleRect).toEqual({ x: 0, y: 60, width: 200, height: 44 });
    expect(record.targetSize).toBe(true);
    expect(record.status).toBe("pass");
  });
});

describe("sweep", () => {
  it("hands focus back to the opener", async () => {
    const { env } = mount({
      html: `<div id="storybook-root"><button id="opener">Open</button><button id="action">Save</button></div>`,
      boxes: { "storybook-root": [0, 0, 1280, 720], opener: [10, 10, 120, 44], action: [10, 80, 120, 44] },
    });
    document.getElementById("opener").focus({ preventScroll: true });
    const controls = await measureFocusedControls(document.getElementById("storybook-root"), env);
    expect(controls.map((control) => control.status)).toEqual(["pass", "pass"]);
    expect(document.activeElement.id).toBe("opener");
  });

  it("runs from injected source, the way storybook.spec.js loads it", async () => {
    // The happy-dom environment exposes its own URL, which rejects file: URLs,
    // so the helper path is built with node:url instead of `new URL`.
    const helper = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../e2e/helpers/focused-geometry.js");
    const source = readFileSync(helper, "utf8").replace(/\bexport /g, "");
    expect(source).not.toMatch(/^\s*import\s/m);
    const { measureFocusedControls: injected, resolveMeasurementRoot } = new Function(`${source}; return { measureFocusedControls, resolveMeasurementRoot };`)();
    skipLink();
    // The environment shape storybook.spec.js hands the page: globals wrapped
    // in arrows, because getComputedStyle/requestAnimationFrame reject any
    // receiver other than the window.
    const controls = await injected(resolveMeasurementRoot(document), {
      document,
      getComputedStyle: (element) => computeStyle(element),
      requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
    });
    expect(controls.map((control) => control.name)).toEqual(["Skip to workspace", "Save"]);
    expect(controls.map((control) => control.status)).toEqual(["pass", "pass"]);
  });
});
