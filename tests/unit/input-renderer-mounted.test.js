// @vitest-environment happy-dom
/**
 * Mounted proof for the shared Input native renderer.
 *
 * `input-renderer-consolidation.test.js` pins the rendered markup of both
 * Input adapters. Static markup cannot show the runtime wiring, so this file
 * mounts the adapters and asserts the identities that matter: the ref target,
 * the generated id, the DOM node the Field's cloned ARIA props land on and the
 * icon padding contract. Both adapters must keep the behaviour they had before
 * the shared `InputControl` extraction.
 */
import React, { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Legacy from "../../src/shared/components/Input.js";
import Input from "../../src/shared/ui/components/Input.jsx";
import Field from "../../src/shared/ui/components/Field.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function mount(element) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => { root.render(element); });
  return { host, root };
}

describe("Input mounted wiring", () => {
  it("forwards a caller ref to the native input in both adapters", () => {
    for (const Component of [Legacy, Input]) {
      const ref = createRef();
      const { host, root } = mount(React.createElement(Component, { id: "x", ref }));
      expect(ref.current).toBe(host.querySelector("input"));
      expect(ref.current?.tagName).toBe("INPUT");
      act(() => root.unmount());
    }
  });

  it("keeps the forwarded ref on the native input inside a Field", () => {
    const ref = createRef();
    const own = mount(React.createElement(Input, { id: "x", label: "L", ref }));
    expect(ref.current).toBe(own.host.querySelector("input"));
    act(() => own.root.unmount());

    const outerRef = createRef();
    const outer = mount(React.createElement(Field, { label: "Outer" },
      React.createElement(Input, { id: "x", ref: outerRef })));
    expect(outerRef.current).toBe(outer.host.querySelector("input"));
    act(() => outer.root.unmount());
  });

  it("generates a usable id and links label, hint and describedby", () => {
    const { host, root } = mount(React.createElement(Input, { label: "L", hint: "H" }));
    const input = host.querySelector("input");
    const generated = input.getAttribute("id");
    expect(generated).toBeTruthy();
    expect(host.querySelector("label")?.getAttribute("for")).toBe(generated);
    expect(input.getAttribute("aria-describedby")).toBe(`${generated}-hint`);
    expect(host.querySelector(`[id="${generated}-hint"]`)?.textContent).toBe("H");
    act(() => root.unmount());
  });

  it("delivers an external Field error to the native input", () => {
    const { host, root } = mount(React.createElement(Field, {
      label: "Outer", error: "Bad", errorId: "outer-error",
    }, React.createElement(Input, { id: "outer" })));
    const input = host.querySelector("input");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe("outer-error");
    act(() => root.unmount());
  });

  it("keeps the Field-cloned ARIA props on the control wrapper", () => {
    const { host, root } = mount(React.createElement(Input, { id: "x", label: "L", error: "E" }));
    const wrapper = host.querySelector("div.relative");
    expect(wrapper?.getAttribute("aria-invalid")).toBe("true");
    expect(wrapper?.getAttribute("aria-describedby")).toBe("x-error");
    act(() => root.unmount());
  });

  it("keeps icon padding, empty icon and size semantics", () => {
    const sm = mount(React.createElement(Input, { id: "x", icon: "mail", size: "sm" }));
    expect(sm.host.querySelector("span[aria-hidden='true']")?.className).toBe(
      "pointer-events-none absolute inset-y-0 left-0 flex items-center pl-2.5",
    );
    expect(sm.host.querySelector("input")?.className).toContain("pl-8");
    act(() => sm.root.unmount());

    const empty = mount(React.createElement(Input, { id: "x", icon: "" }));
    expect(empty.host.querySelector("span[aria-hidden='true']")).toBeNull();
    expect(empty.host.querySelector("input")?.className).not.toContain("pl-8");
    act(() => empty.root.unmount());

    const legacy = mount(React.createElement(Legacy, { id: "x", icon: "mail" }));
    expect(legacy.host.querySelector("span[aria-hidden='true']")?.className).toBe(
      "pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3",
    );
    expect(legacy.host.querySelector("input")?.className).toContain("pl-9");
    act(() => legacy.root.unmount());
  });
});
