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
vi.mock("../../src/shared/ui/v5/production/uiVersion.js", () => ({ useUiV5: () => false }));
describe("shared native Button rendering", () => {
  for (const [name, Button] of [["legacy", LegacyButton], ["ui", UiButton]]) {
    it(`${name} preserves falsy icons, explicit attributes and loading`, () => {
      const html = renderToStaticMarkup(/* @__PURE__ */ React.createElement(Button, { icon: 0, loading: true, "aria-busy": "false", type: "reset" }, "Save"));
      const dom = new JSDOM(html);
      const button = dom.window.document.querySelector("button");
      expect(button.getAttribute("type")).toBe("reset");
      expect(button.disabled).toBe(true);
      expect(button.getAttribute("aria-busy")).toBe("true");
      expect(button.textContent).toBe("progress_activitySave");
      expect(button.querySelector("span").getAttribute("aria-hidden")).toBe("true");
      expect(renderToStaticMarkup(/* @__PURE__ */ React.createElement(Button, { icon: false }, "Save"))).not.toContain("<span");
    });
  }
  it("preserves distinct trailing-icon loading policies", () => {
    expect(renderToStaticMarkup(/* @__PURE__ */ React.createElement(LegacyButton, { loading: true, iconRight: "close" }, "Save"))).not.toContain(">close<");
    expect(renderToStaticMarkup(/* @__PURE__ */ React.createElement(UiButton, { loading: true, iconTrailing: "close" }, "Save"))).toContain(">close<");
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
  for (const Button of [LegacyButton, UiButton]) {
    const zero = renderToStaticMarkup(React.createElement(Button, { icon: 0 }, "Save"));
    const falsy = renderToStaticMarkup(React.createElement(Button, { icon: false }, "Save"));
    expect(zero).not.toContain("<span");
    expect(falsy).not.toContain("<span");
    expect(zero).toContain("Save</button>");
    expect(falsy).toContain("Save</button>");
  }
});

it("preserves the two Storybook native-action boundaries", async () => {
  const { readFile } = await import("node:fs/promises");
  const { dirname, resolve } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { reviewNativeButtons } = await import("../../.storybook/review-button-boundary.mjs");
  // Resolve through Node's own path helpers. Vite rewrites a literal
  // new URL('...', import.meta.url) into a dev-server URL, which readFile
  // rejects because it is not a file: URL, and a relative path would depend
  // on the working directory the suite is invoked from.
  const shared = resolve(dirname(fileURLToPath(import.meta.url)), "../../src/shared/components");
  const legacy = await readFile(resolve(shared, "Button.js"), "utf8");
  const renderer = await readFile(resolve(shared, "ButtonRenderer.jsx"), "utf8");
  expect(reviewNativeButtons(legacy, "/review-native-button")).toContain("V5ReviewNativeButton");
  expect(reviewNativeButtons(renderer, "/review-native-button")).toBe(renderer);
});

it("pins each adapter's default class string", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: Legacy } = await import("../../src/shared/components/Button.js");
  const { default: Ui } = await import("../../src/shared/ui/components/Button.jsx");
  const expected = [
    [Legacy, "inline-flex items-center justify-center gap-2 font-semibold transition-colors duration-150 ease-out cursor-pointer outline-none focus-visible:shadow-dd-focus disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none active:scale-[0.97] motion-reduce:active:scale-100 bg-dd-accent text-dd-on-accent hover:bg-dd-accent-hover min-h-11 min-w-11 px-4 text-sm rounded-dd"],
    [Ui, "inline-flex items-center justify-center gap-1.5 rounded-dd outline-none transition-colors focus-visible:shadow-dd-focus disabled:pointer-events-none disabled:opacity-50 bg-dd-surface-2 border border-dd-border text-dd-text hover:bg-dd-surface-3 min-h-11 min-w-11 px-3.5 text-[13px] font-medium"],
  ];
  for (const [Adapter, classes] of expected) {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(createElement(Adapter, null, "Save"));
    expect(host.querySelector("button").className).toBe(classes);
  }
});
