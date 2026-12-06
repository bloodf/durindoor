// @vitest-environment happy-dom
/**
 * Issue #2305 — the legacy Input module and the V5 Input component are one
 * implementation.
 *
 * `src/shared/components/Input.js` used to carry a second copy of the Input
 * widget, so every fix had to be applied twice. The legacy path now re-exports
 * the V5 component (`src/shared/ui/components/Input.jsx`), which is the copy
 * the dashboard actually uses.
 *
 * This file pins the single source: both import paths resolve to the same
 * component, every prop the legacy module owned still applies, and the legacy
 * module no longer contains an implementation of its own.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import LegacyInput from "../../src/shared/components/Input.js";
import UiInput from "../../src/shared/ui/components/Input.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// The happy-dom environment replaces the global URL class, so resolve the
// source files through node:url instead of `new URL(..., import.meta.url)`.
const here = dirname(fileURLToPath(import.meta.url));
const legacySource = readFileSync(resolve(here, "../../src/shared/components/Input.js"), "utf8");
const uiSource = readFileSync(resolve(here, "../../src/shared/ui/components/Input.jsx"), "utf8");

function markup(Component, props) {
  return renderToStaticMarkup(React.createElement(Component, props));
}

function inputTag(html) {
  return html.match(/<input[^>]*>/)?.[0] ?? "";
}

function mount(element) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => { root.render(element); });
  return { host, root };
}

describe("issue 2305 — one Input implementation", () => {
  it("resolves both import paths to the same component", () => {
    expect(LegacyInput).toBe(UiInput);
  });

  it("renders identical markup through both paths", () => {
    const props = {
      id: "email",
      label: "Email",
      type: "email",
      placeholder: "you@example.test",
      value: "a@b.c",
      onChange: () => {},
      error: "Invalid",
      hint: "Hidden hint",
      icon: "mail",
      required: true,
      disabled: true,
      className: "w-96",
      inputClassName: "font-mono",
      name: "email",
      autoComplete: "email",
      spellCheck: false,
      readOnly: true,
      "aria-describedby": "caller",
      "data-probe": "kept",
    };
    expect(markup(LegacyInput, props)).toBe(markup(UiInput, props));
  });

  it("keeps every prop the legacy module owned applying", () => {
    const html = markup(LegacyInput, {
      id: "email",
      label: "Email",
      type: "email",
      placeholder: "you@example.test",
      value: "a@b.c",
      onChange: () => {},
      error: "Invalid",
      hint: "Hidden hint",
      icon: "mail",
      required: true,
      disabled: true,
      className: "w-96",
      inputClassName: "font-mono",
      name: "email",
      autoComplete: "email",
      spellCheck: false,
      readOnly: true,
      "aria-describedby": "caller",
      "data-probe": "kept",
    });

    // label + id
    expect(html).toContain('for="email"');
    expect(html).toContain('id="email"');
    // type, placeholder, value
    expect(inputTag(html)).toContain('type="email"');
    expect(inputTag(html)).toContain('placeholder="you@example.test"');
    expect(inputTag(html)).toContain('value="a@b.c"');
    // required, disabled
    expect(inputTag(html)).toContain('required=""');
    expect(inputTag(html)).toContain('disabled=""');
    // className + the legacy-only inputClassName escape hatch
    expect(inputTag(html)).toContain("w-96");
    expect(inputTag(html)).toContain("font-mono");
    // remaining props reach the native input
    expect(inputTag(html)).toContain('name="email"');
    expect(inputTag(html).toLowerCase()).toContain('autocomplete="email"');
    expect(inputTag(html).toLowerCase()).toContain('spellcheck="false"');
    expect(inputTag(html).toLowerCase()).toContain('readonly=""');
    expect(inputTag(html)).toContain('data-probe="kept"');
    // error wins over hint and is announced
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="email-error caller"');
    expect(html).toContain('id="email-error" role="alert"');
    expect(html).toContain(">Invalid</p>");
    expect(html).not.toContain("Hidden hint");
    // icon
    expect(html).toContain(">mail</span>");
  });

  it("keeps the legacy defaults (text type, optional, enabled)", () => {
    const html = markup(LegacyInput, { id: "plain" });
    expect(inputTag(html)).toContain('type="text"');
    expect(inputTag(html)).not.toContain("disabled=");
    expect(inputTag(html)).not.toContain("required=");
    expect(html).not.toContain("role=\"alert\"");
  });

  it("keeps the legacy hint path working", () => {
    const html = markup(LegacyInput, { id: "key", hint: "Help" });
    expect(html).toContain('aria-describedby="key-hint"');
    expect(html).toContain('id="key-hint" class="text-xs text-dd-subtle">Help</p>');
  });

  it("keeps the legacy-only inputClassName off the DOM as an attribute", () => {
    const html = markup(LegacyInput, { id: "email", inputClassName: "font-mono" });
    expect(html).not.toMatch(/inputclassname/i);
  });

  it("still calls the legacy onChange handler", () => {
    const onChange = vi.fn();
    const { host, root } = mount(React.createElement(LegacyInput, { id: "email", onChange }));
    const input = host.querySelector("input");
    // React tracks the DOM value; assign through the native setter so the
    // change is observed, then fire the event React listens to.
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    act(() => {
      nativeSetter.call(input, "next@example.test");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalled();
    act(() => root.unmount());
    host.remove();
  });

  it("keeps the V5 lane (size, icon padding) intact in the shared component", () => {
    const { host, root } = mount(React.createElement(UiInput, { id: "x", icon: "mail", size: "sm" }));
    expect(host.querySelector("span[aria-hidden='true']")?.className).toBe(
      "pointer-events-none absolute inset-y-0 left-0 flex items-center pl-2.5",
    );
    expect(host.querySelector("input")?.className).toContain("pl-8");
    act(() => root.unmount());
    host.remove();
  });

  it("leaves no second implementation behind", () => {
    // The legacy module re-exports the V5 component and renders nothing itself.
    expect(legacySource).toMatch(/export\s*\{\s*default\s*\}\s*from\s*"\.\.\/ui\/components\/Input\.jsx"/);
    expect(legacySource).not.toMatch(/useId|forwardRef|createElement|\buseState\b/);
    expect(legacySource).not.toMatch(/<[A-Za-z]/);
    expect(legacySource).not.toMatch(/function\s+Input|const\s+Input\s*=/);
    expect(legacySource).not.toMatch(/from\s*"react"/);
    // The shared component owns the implementation.
    expect(uiSource).toMatch(/forwardRef/);
    expect(uiSource).toMatch(/InputControl/);
  });
});
