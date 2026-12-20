// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot } from "react-dom/client";
import { act } from "react";
function JSDOM(html) { this.window = window; document.body.innerHTML = html; }
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import LegacyButton from "../../src/shared/components/Button.js";
import UiButton from "../../src/shared/ui/components/Button.jsx";
describe("shared native Button rendering", () => {
  it("legacy preserves falsy icons, explicit attributes and loading", () => {
    const html = renderToStaticMarkup(/* @__PURE__ */ React.createElement(LegacyButton, { icon: 0, loading: true, "aria-busy": "false", type: "reset" }, "Save"));
    const dom = new JSDOM(html);
    const button = dom.window.document.querySelector("button");
    expect(button.getAttribute("type")).toBe("reset");
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.textContent).toBe("progress_activitySave");
    expect(button.querySelector("span").getAttribute("aria-hidden")).toBe("true");
    expect(renderToStaticMarkup(/* @__PURE__ */ React.createElement(LegacyButton, { icon: false }, "Save"))).not.toContain("<span");
  });
  it("ui renders AnimateButton and MotionIcon for loading and attributes", () => {
    const html = renderToStaticMarkup(/* @__PURE__ */ React.createElement(UiButton, { icon: 0, loading: true, "aria-busy": "false", type: "reset" }, "Save"));
    const dom = new JSDOM(html);
    const button = dom.window.document.querySelector("button");
    expect(button.getAttribute("type")).toBe("reset");
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.textContent).toBe("Save");
    const icon = button.querySelector('[data-icon-name="progress_activity"]');
    expect(icon).toBeTruthy();
    expect(icon.getAttribute("aria-hidden")).toBe("true");
  });
  it("preserves distinct trailing-icon loading policies", () => {
    expect(renderToStaticMarkup(/* @__PURE__ */ React.createElement(LegacyButton, { loading: true, iconRight: "close" }, "Save"))).not.toContain(">close<");
    const uiHtml = renderToStaticMarkup(/* @__PURE__ */ React.createElement(UiButton, { loading: true, iconTrailing: "close" }, "Save"));
    expect(uiHtml).toContain('data-icon-name="progress_activity"');
    expect(uiHtml).toContain('data-icon-name="close"');
  });
  it("forwards UI refs and native click events", async () => {
    const dom = new JSDOM("<div id='root'></div>");
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const ref = React.createRef();
    const click = vi.fn();
    const root = createRoot(document.getElementById("root"));
    try {
      await act(async () => root.render(/* @__PURE__ */ React.createElement(UiButton, { ref, onClick: click }, "Save")));
      expect(ref.current.tagName).toBe("BUTTON");
      await act(async () => ref.current.click());
      expect(click).toHaveBeenCalledTimes(1);
      await act(async () => root.render(/* @__PURE__ */ React.createElement(UiButton, { ref, loading: true, onClick: click }, "Save")));
      ref.current.click();
      expect(click).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();

    }
  });
});

it("preserves unloaded falsy icon text", () => {
  const legacyZero = renderToStaticMarkup(React.createElement(LegacyButton, { icon: 0 }, "Save"));
  const legacyFalse = renderToStaticMarkup(React.createElement(LegacyButton, { icon: false }, "Save"));
  expect(legacyZero).not.toContain("<span");
  expect(legacyFalse).not.toContain("<span");
  expect(legacyZero).toContain("Save</button>");
  expect(legacyFalse).toContain("Save</button>");

  const uiZeroDefault = renderToStaticMarkup(React.createElement(UiButton, { icon: 0 }, "Default"));
  const uiFalseDefault = renderToStaticMarkup(React.createElement(UiButton, { icon: false }, "Default"));
  expect(uiZeroDefault).not.toContain("<span");
  expect(uiFalseDefault).not.toContain("<span");
  expect(uiZeroDefault).toContain("Default</button>");
  expect(uiFalseDefault).toContain("Default</button>");

  const uiInferred = renderToStaticMarkup(React.createElement(UiButton, { icon: 0 }, "Save"));
  expect(uiInferred).toContain('data-icon-name="save"');
  expect(uiInferred).not.toContain(">0<");
});

it("pins each adapter's default class string", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: Legacy } = await import("../../src/shared/components/Button.js");
  const { default: Ui } = await import("../../src/shared/ui/components/Button.jsx");
  const expected = [
    [Legacy, "inline-flex items-center justify-center max-w-full gap-1.5 font-medium [overflow-wrap:anywhere] transition-colors duration-150 ease-out cursor-pointer outline-none focus-visible:shadow-dd-focus disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none enabled:active:brightness-95 bg-dd-accent text-dd-on-accent hover:bg-dd-accent-hover min-h-11 min-w-11 px-3 text-[13px] rounded-dd"],
    [Ui, "inline-flex items-center justify-center max-w-full gap-1.5 rounded-dd [overflow-wrap:anywhere] outline-none transition-colors focus-visible:shadow-dd-focus disabled:opacity-50 bg-dd-surface-2 border border-dd-border text-dd-text hover:bg-dd-surface-3 min-h-11 min-w-11 px-3 text-[13px] font-medium"],
  ];
  for (const [Adapter, classes] of expected) {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(createElement(Adapter, null, "Save"));
    expect(host.querySelector("button").className).toBe(classes);
  }
});
