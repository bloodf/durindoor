import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { Window } from "happy-dom";
function JSDOM(html) { this.window = new Window(); this.window.document.write(html); }
import LegacyButton from "../../src/shared/components/Button.js";
import UiButton from "../../src/shared/ui/components/Button.jsx";
vi.mock("../../src/shared/ui/v5/production/uiVersion.js", () => ({ useUiV5: () => false }));
describe("shared native Button rendering", () => {
  for (const [name, Button] of [["legacy", LegacyButton], ["ui", UiButton]]) {
    it(`${name} preserves falsy icons, explicit attributes and loading`, () => {
      const html = renderToStaticMarkup(/* @__PURE__ */ React.createElement(Button, { icon: 0, loading: true, "aria-busy": "false", type: "submit" }, "Save"));
      const dom = new JSDOM(html);
      const button = dom.window.document.querySelector("button");
      expect(button.type).toBe("submit");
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
      dom.window.happyDOM.cancelAsync();
    }
  });
});
