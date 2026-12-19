// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ApiKeySelect from "@/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect.js";

vi.mock("next/link", () => ({ default: "a" }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/CliOptionSelect.js", () => ({
  default: ({ options, onChange, value }) => React.createElement("select", {
    value, onChange: (event) => onChange(event.target.value),
  }, options.map((option) => React.createElement("option", { key: option.value, value: option.value }, option.label))),
}));
vi.mock("@/shared/ui/components/PromptDialog.jsx", () => ({
  default: ({ open, onSubmit }) => open && React.createElement("button", { id: "save", onClick: () => onSubmit("Work") }, "Save"),
}));
vi.mock("@/shared/ui/components/ConfirmDialog.jsx", () => ({
  default: ({ open, onConfirm }) => open && React.createElement("button", { id: "confirm", onClick: onConfirm }, "Delete"),
}));

const storageKey = "durindoor.cliToolApiKeyPresets";
const preset = { name: "Work", key: "sk-synthetic-123456" };
let host, root, onChange;
const render = (value, props) => act(async () => root.render(React.createElement(ApiKeySelect, { value, onChange, ...props })));
const click = (selector) => act(async () => host.querySelector(selector).click());
const select = (value) => act(async () => {
  const field = host.querySelector("select");
  field.value = value;
  field.dispatchEvent(new Event("change", { bubbles: true }));
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  root = createRoot(host);
  onChange = vi.fn();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  window.localStorage.removeItem(storageKey);
  vi.unstubAllGlobals();
});

it("hides a standalone Custom choice and keeps the accessible required field", async () => {
  await render(" ", { label: "", keyRequired: true, apiKeys: [null, { name: {} }, { id: "bad", maskedKey: [] }] });
  expect(host.querySelector("select")).toBeNull();
  expect(host.querySelector('input[type="password"][aria-label="API key"]')).toBeTruthy();
  expect(host.textContent).toContain("API key required");
  expect(host.textContent).not.toContain("Managed keys");
});

it("requires explicit consent and preserves the typed value on blocked save", async () => {
  const typed = " " + preset.key + " ";
  await render(typed);
  await select("__save_key__");
  expect(window.localStorage.getItem(storageKey)).toBeNull();
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  await click("#save");
  expect(host.querySelector('[role="alert"]').textContent).toContain("Could not save");
  expect(host.querySelector("input").value).toBe(typed);
  expect(onChange).not.toHaveBeenCalled();
  write.mockRestore();
  await select("__save_key__");
  await click("#save");
  expect(onChange).toHaveBeenCalledWith(preset.key);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(JSON.parse(window.localStorage.getItem(storageKey))).toEqual([preset]);
});

it("keeps masked saved choices selectable and selected after a failed delete", async () => {
  const raw = JSON.stringify([preset, { name: "Broken", key: {} }]);
  window.localStorage.setItem(storageKey, raw);
  await render("");
  expect(host.textContent).toContain("Work (sk-synth…3456)");
  expect(host.innerHTML).not.toContain(preset.key);
  expect(host.textContent).not.toContain("Broken");
  await select("saved:Work");
  expect(onChange).toHaveBeenCalledWith(preset.key);
  await render(preset.key);
  await click('[aria-label="Delete saved key"]');
  await click("#confirm");
  expect(host.querySelector('[role="alert"]').textContent).toContain("Could not delete");
  expect(host.querySelector("select").value).toBe("saved:Work");
  expect(window.localStorage.getItem(storageKey)).toBe(raw);
  expect(onChange).toHaveBeenCalledTimes(1);
});
