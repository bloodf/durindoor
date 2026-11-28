// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/shared/components", () => ({
  Button: ({ children, ...props }) => React.createElement("button", props, children),
  Card: ({ children, ...props }) => React.createElement("div", props, children),
}));
import useSettingsStore from "../../src/store/settingsStore.js";
import ModelVisibilityControls from "../../src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.jsx";

let host, root, records, defaults, failPatch, settingsFailure, nodes;
let settingsRead, settingsPatch;
// Zustand copies action references into each new state object. Restoring a spy
// on an old object alone leaves that spy in the current state for the next test.
const { fetchSettings, patchSettings } = useSettingsStore.getState();
const ok = (body) => ({ ok: true, json: async () => body });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const render = async () => { await act(async () => { root.render(React.createElement(ModelVisibilityControls, { provider: "openai", models: [{ id: "gpt-a" }, { id: "vendor/gpt-b" }], customModels: [] })); await flush(); }); };
const change = async (element, value) => { await act(async () => { element.value = value; element.dispatchEvent(new Event("change", { bubbles: true })); await flush(); }); };

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  records = { "vendor/gpt-b": { visibilityMode: "hidden" } }; defaults = []; failPatch = false;
  settingsFailure = null; nodes = [];
  useSettingsStore.getState().invalidate();
  useSettingsStore.setState({ settings: null, fetchSettings, patchSettings });
  settingsRead = vi.spyOn(useSettingsStore.getState(), "fetchSettings");
  settingsPatch = vi.spyOn(useSettingsStore.getState(), "patchSettings");
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    if (url === "/api/settings" && settingsFailure === (options.method || "GET")) return { ok: false, status: 409, json: async () => ({ error: "Provider defaults conflict" }) };
    if (url === "/api/settings" && options.method === "PATCH") { defaults = JSON.parse(options.body).combosOnlyProviders; return ok({ combosOnlyProviders: defaults }); }
    if (url === "/api/settings") return ok({ combosOnlyProviders: defaults });
    if (url === "/api/provider-nodes") return ok({ nodes });
    if (options.method === "PATCH") {
      if (failPatch) return { ok: false, status: 500, json: async () => ({ error: "Save failed" }) };
      const body = JSON.parse(options.body); const id = body.modelIds[0];
      records[id] = body.modality ? { ...records[id], visibilityModalities: { ...records[id]?.visibilityModalities, [body.modality]: body.visibilityMode } } : { ...records[id], visibilityMode: body.visibilityMode };
      return ok({});
    }
    return ok({ records: { openai: structuredClone(records) }, providerCombosOnly: defaults.includes("openai") });
  }));
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); useSettingsStore.setState({ fetchSettings, patchSettings }); vi.unstubAllGlobals(); });

it("saves a scoped override and reloads without changing another model", async () => {
  await render();
  await change(host.querySelector('[aria-label="Visibility scope"]'), "chat");
  await change(host.querySelector('[aria-label="Visibility for gpt-a"]'), "combos_only");
  const patch = fetch.mock.calls.find(([, options]) => options?.method === "PATCH");
  expect(JSON.parse(patch[1].body)).toEqual({ modelIds: ["gpt-a"], visibilityMode: "combos_only", modality: "chat" });
  expect(records["vendor/gpt-b"]).toEqual({ visibilityMode: "hidden" });
  expect(host.textContent).toContain("Saved visibility for gpt-a.");
  await act(async () => { root.unmount(); root = createRoot(host); });
  await render();
  await change(host.querySelector('[aria-label="Visibility scope"]'), "chat");
  expect(host.querySelector('[aria-label="Visibility for gpt-a"]').value).toBe("combos_only");
  expect(host.querySelector('[aria-label="Visibility for vendor/gpt-b"]').selectedOptions[0].textContent).toBe("Inherited: Hidden");
});

it("saves the provider default and distinguishes inherited and explicit values", async () => {
  await render();
  await act(async () => { host.querySelector('input[type="checkbox"]').click(); await flush(); });
  expect(defaults).toEqual(["openai"]);
  expect(settingsRead).toHaveBeenCalledWith(expect.objectContaining({ force: true, cache: "no-store" }));
  expect(settingsPatch).toHaveBeenCalledWith({ combosOnlyProviders: ["openai"] }, expect.objectContaining({ onResult: expect.any(Function) }));
  expect(useSettingsStore.getState().settings.combosOnlyProviders).toEqual(["openai"]);
  expect(host.querySelector('input[type="checkbox"]').checked).toBe(true);
  expect(fetch.mock.calls.filter(([url]) => url === "/api/provider-models?provider=openai")).toHaveLength(2);
  expect(host.textContent).toContain("Inherited provider default");
  expect(host.textContent).toContain("Explicit override");
  expect(records).toEqual({ "vendor/gpt-b": { visibilityMode: "hidden" } });
});

it("shows a save error and permits retry without mutating another model", async () => {
  await render(); failPatch = true;
  await change(host.querySelector('[aria-label="Visibility for gpt-a"]'), "hidden");
  expect(host.querySelector('[role="alert"]').textContent).toContain("Save failed");
  expect(records).toEqual({ "vendor/gpt-b": { visibilityMode: "hidden" } });
  failPatch = false;
  await change(host.querySelector('[aria-label="Visibility for gpt-a"]'), "hidden");
  expect(records["gpt-a"].visibilityMode).toBe("hidden");
});

it("shows a load failure and reloads when retry is pressed", async () => {
  const original = fetch.getMockImplementation();
  let first = true;
  fetch.mockImplementation(async (...args) => {
    if (first) { first = false; return { ok: false, status: 503, json: async () => ({ error: "Load failed" }) }; }
    return original(...args);
  });
  await render();
  expect(host.querySelector('[role="alert"]').textContent).toContain("Load failed");
  await act(async () => { host.querySelector('[role="alert"] button').click(); await flush(); });
  expect(host.querySelector('[aria-label="Visibility for gpt-a"]')).toBeTruthy();
});

it("keeps unrelated provider defaults when saving", async () => {
  defaults = ["anthropic"];
  await render();
  await act(async () => { host.querySelector('input[type="checkbox"]').click(); await flush(); });
  expect(defaults).toEqual(["anthropic", "openai"]);
});


it("removes normalized aliases while preserving foreign and node defaults", async () => {
  defaults = ["anthropic", " openai ", "node-prefix", "openai"];
  nodes = [{ id: "node-id", prefix: "node-prefix" }];
  await render();
  await act(async () => { host.querySelector('input[type="checkbox"]').click(); await flush(); });
  expect(defaults).toEqual(["anthropic", "node-prefix"]);
  expect(settingsPatch.mock.calls[0][0]).toEqual({ combosOnlyProviders: ["anthropic", "node-prefix"] });
  expect(host.querySelector('input[type="checkbox"]').checked).toBe(false);
  expect(host.textContent).toContain("Provider default saved.");
});

it.each(["GET", "PATCH"])("preserves %s settings failure details and allows a store-mediated retry", async (method) => {
  defaults = ["anthropic"];
  await render(); settingsFailure = method;
  await act(async () => { host.querySelector('input[type="checkbox"]').click(); await flush(); });
  expect(host.querySelector('[role="alert"]').textContent).toContain("Provider defaults conflict");
  expect(defaults).toEqual(["anthropic"]);
  expect(host.querySelector('input[type="checkbox"]').checked).toBe(false);
  expect(host.querySelector('input[type="checkbox"]').disabled).toBe(false);
  expect(host.textContent).not.toContain("Provider default saved.");
  expect(settingsPatch).toHaveBeenCalledTimes(method === "PATCH" ? 1 : 0);
  settingsFailure = null;
  await act(async () => { host.querySelector('input[type="checkbox"]').click(); await flush(); });
  expect(defaults).toEqual(["anthropic", "openai"]);
  expect(host.querySelector('input[type="checkbox"]').checked).toBe(true);
  expect(host.textContent).toContain("Provider default saved.");
});
