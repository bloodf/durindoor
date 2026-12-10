// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeApiKeyPolicy, mergeApiKeyPolicy } from "../../src/lib/db/helpers/apiKeyPolicy.js";
import { resolveKeyTokenSaverFlags } from "../../src/lib/tokenSaver/keyPolicy.js";
import { apiKeyPolicyPatchFromDraft, apiKeyPolicyToDraft, isEditableApiKeyPolicy } from "../../src/app/(dashboard)/dashboard/endpoint/apiKeyPolicy.js";

const state = vi.hoisted(() => ({ rows: [], writes: [], fail: false }));
vi.mock("@/store/settingsStore", () => {
  const store = (selector) => selector({ settings: { requireApiKey: true } });
  store.getState = () => ({ fetchSettings: async () => ({ requireApiKey: true }) });
  return { default: store };
});
vi.mock("@/dashboardGuard", () => ({ canManageAccessConfig: async () => true, isOperatorRequest: async () => true }));
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: async () => "private-test" }));
vi.mock("next/server", () => ({ NextResponse: { json: (body, init = {}) => new Response(JSON.stringify(body), { status: init.status || 200 }) } }));
vi.mock("@/lib/localDb", () => ({
  getApiKeys: async () => structuredClone(state.rows),
  getAllApiKeyUsageTotals: async () => [],
  getApiKeyUsageTotals: async () => ({ totalTokens: 0, totalCost: 0, totalRequests: 0 }),
  getProviderConnections: async () => [], getProviderNodes: async () => [],
  getComboByName: async () => null, getApiKeyGroups: async () => [],
  getGroupIdsByApiKey: async () => ({}), getGroupIdsForApiKey: async () => [],
  getApiKeyProviderConnectionIds: async () => [],
  getApiKeyById: async (id) => structuredClone(state.rows.find((row) => row.id === id)),
  createApiKey: async (name, machineId, allowedCombos, dailyLimitTokens, expiresAt, options) => {
    const row = { id: `key-${state.rows.length + 1}`, key: `sk-private-${state.rows.length + 1}`, name, machineId, allowedCombos, dailyLimitTokens, expiresAt, isActive: true, createdAt: "2026-11-28T00:00:00Z", policy: normalizeApiKeyPolicy(options.policy) };
    state.rows.push(row);
    return structuredClone(row);
  },
  updateApiKey: async (id, update) => {
    const row = state.rows.find((item) => item.id === id);
    const { policyPatch, ...rest } = update;
    Object.assign(row, rest);
    if (policyPatch) row.policy = mergeApiKeyPolicy(row.policy, policyPatch);
    return structuredClone(row);
  },
  deleteApiKey: async () => true,
}));
import ApiKeyModelAccessModal from "../../src/app/(dashboard)/dashboard/endpoint/ApiKeyModelAccessModal.js";
import KeysPageClient from "../../src/app/(dashboard)/dashboard/keys/KeysPageClient.jsx";
import { GET, POST } from "../../src/app/api/keys/route.js";
import { PUT } from "../../src/app/api/keys/[id]/route.js";

let root, container;
const allOff = { rtkEnabled: false, headroomEnabled: false, cavemanEnabled: false, ponytailEnabled: false };
const allOn = { rtkEnabled: true, headroomEnabled: true, cavemanEnabled: true, ponytailEnabled: true };
const custom = { overrideEnabled: true, enabled: true, ...allOn, rtkEnabled: false };
const ui = () => within(document.body);
const click = async (element) => { await act(async () => { fireEvent.click(element); }); };
const change = async (element, value) => { await act(async () => { fireEvent.change(element, { target: { value } }); }); };
const checkbox = (name) => ui().getByRole("checkbox", { name });
const override = () => checkbox("Use custom token savers for this key");

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  state.rows = []; state.writes = []; state.fail = false;
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    const method = options.method || "GET";
    if (method !== "GET") {
      state.writes.push(JSON.parse(options.body));
      if (state.fail) return new Response(JSON.stringify({ error: "Save failed. Retry." }), { status: 503 });
      const request = new Request(`https://private.test${url}`, options);
      return method === "POST" ? POST(request) : PUT(request, { params: Promise.resolve({ id: String(url).split("/").pop() }) });
    }
    if (url === "/api/keys") return GET();
    if (url === "/api/combos") return new Response(JSON.stringify({ combos: [] }));
    if (url === "/api/keys/policy-catalog") return new Response(JSON.stringify({ models: [] }));
    if (url === "/api/keys/usage") return new Response(JSON.stringify({ usage: [] }));
    throw new Error(`Unexpected HTTP boundary: ${url}`);
  }));
  container = document.createElement("div"); document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); document.documentElement.removeAttribute("data-ui"); vi.unstubAllGlobals();
});
async function render() { await act(async () => root.render(React.createElement(KeysPageClient))); }
async function create(name) {
  await click(ui().getByRole("button", { name: "Create Key" }));
  await change(ui().getByRole("textbox", { name: /Key Name/i }), name);
}
async function edit(index = 0) { await click(ui().getAllByRole("button", { name: /Edit/ })[index]); }
async function closeSecret() { await click(ui().getByRole("button", { name: /Done/ })); }

describe("real key editor saver interactions through API adapters", () => {
  it("creates, saves and reopens an override with global-off/key-on and module-off behavior", async () => {
    await render(); await create("One");
    expect(override().checked).toBe(false);
    expect(checkbox("RTK").disabled).toBe(true);
    await click(override()); await click(checkbox("RTK"));
    await click(ui().getByRole("button", { name: "Create", exact: true }));
    expect(state.rows[0].policy.tokenSaver).toEqual(custom);
    expect(resolveKeyTokenSaverFlags(allOff, state.rows[0])).toEqual({ ...allOn, rtkEnabled: false });
    await closeSecret(); await edit();
    expect(override().checked).toBe(true); expect(checkbox("RTK").checked).toBe(false);
    await click(checkbox("Enable token savers for this key"));
    expect(checkbox("Headroom").checked).toBe(true); expect(checkbox("Headroom").disabled).toBe(true);
    await click(ui().getByRole("button", { name: "Save", exact: true }));
    expect(resolveKeyTokenSaverFlags(allOn, state.rows[0])).toEqual(allOff);
    await edit(); await click(checkbox("Enable token savers for this key"));
    expect(checkbox("RTK").checked).toBe(false); expect(checkbox("Headroom").checked).toBe(true);
    await click(override()); await click(ui().getByRole("button", { name: "Save", exact: true }));
    expect(state.rows[0].policy.tokenSaver).toBeUndefined();
    expect(resolveKeyTokenSaverFlags(allOn, state.rows[0])).toEqual(allOn);
    await edit(); expect(override().checked).toBe(false);
  });

  it("preserves saver and unrelated state on other edits, retries failure and isolates two keys", async () => {
    const outer = { futureFlag: { keep: true }, modelAccess: { mode: "deny", patterns: ["bad/*"] }, rpmLimit: 9, tokenSaver: custom };
    state.rows = [1, 2].map((id) => ({ id: `key-${id}`, name: `Key ${id}`, key: `sk-private-${id}`, isActive: false, expiresAt: null, allowedCombos: [], dailyLimitTokens: 10, createdAt: "2026-11-28T00:00:00Z", policy: structuredClone(outer) }));
    const second = structuredClone(state.rows[1]);
    await render(); await edit();
    await change(ui().getByRole("spinbutton", { name: "Lifetime token limit" }), "42");
    state.fail = true;
    await click(ui().getByRole("button", { name: "Save", exact: true }));
    expect(ui().getByText("Save failed. Retry.")).toBeTruthy();
    expect(checkbox("RTK").checked).toBe(false);
    expect(state.writes.at(-1)).not.toHaveProperty("tokenSaver");
    state.fail = false;
    await click(ui().getByRole("button", { name: "Save", exact: true }));
    expect(state.rows[0].policy).toEqual({ ...outer, allowedModels: [], maxTokens: 42, maxCostUsd: null });
    expect(state.rows[0].key).toBe("sk-private-1"); expect(state.rows[0].isActive).toBe(false);
    expect(state.rows[0].dailyLimitTokens).toBe(10); expect(state.rows[1]).toEqual(second);
    await edit(); expect(checkbox("RTK").checked).toBe(false);
  });

  it("guards pending saves, keeps choices on malformed failure and retries the real access editor", async () => {
    state.rows = [{ id: "key-1", name: "One", key: "sk-private", policy: { tokenSaver: custom, future: 7 }, isActive: true }];
    const saved = vi.fn(); const closed = vi.fn();
    await act(async () => root.render(React.createElement(ApiKeyModelAccessModal, { apiKey: structuredClone(state.rows[0]), onSave: saved, onClose: closed })));
    await click(checkbox("Caveman"));
    const boundary = globalThis.fetch;
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    vi.stubGlobal("fetch", vi.fn(async (...args) => { await pending; return boundary(...args); }));
    const save = ui().getByRole("button", { name: "Save", exact: true });
    await click(save);
    expect(save.disabled).toBe(true); expect(checkbox("Caveman").disabled).toBe(true);
    await click(save); expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    state.fail = true;
    await act(async () => release());
    expect(ui().getByRole("alert").textContent).toBe("Save failed. Retry.");
    expect(checkbox("Caveman").checked).toBe(false); expect(closed).not.toHaveBeenCalled();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not json", { status: 502 })));
    await click(ui().getByRole("button", { name: "Save", exact: true }));
    expect(ui().getByRole("alert").textContent).toBe("Failed to save model access rules.");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not json", { status: 200 })));
    await click(ui().getByRole("button", { name: "Save", exact: true }));
    expect(ui().getByRole("alert").textContent).toBe("The saved key response was incomplete. Retry.");
    expect(closed).not.toHaveBeenCalled();
    state.fail = false; vi.stubGlobal("fetch", boundary);
    await click(ui().getByRole("button", { name: "Save", exact: true }));
    expect(saved).toHaveBeenCalledTimes(1); expect(closed).toHaveBeenCalledTimes(1);
    expect(state.rows[0].policy).toEqual({ tokenSaver: { ...custom, cavemanEnabled: false }, future: 7, modelAccess: { mode: "all", patterns: [] } });
    expect(state.rows[0].key).toBe("sk-private");
  });

  it("creates an inherited key and reopens it with global flags", async () => {
    await render(); await create("Inherited");
    await click(ui().getByRole("button", { name: "Create", exact: true }));
    expect(state.rows[0].policy.tokenSaver).toBeUndefined();
    expect(resolveKeyTokenSaverFlags({ ...allOn, headroomEnabled: false }, state.rows[0])).toEqual({ ...allOn, headroomEnabled: false });
    await closeSecret(); await edit(); expect(override().checked).toBe(false);
  });

  it.each([undefined, null, {}, { tokenSaver: null }, { tokenSaver: { ...custom, overrideEnabled: false } }])("opens legacy policy %j as inherited", async (policy) => {
    state.rows = [{ id: "key-1", name: "Legacy", key: "sk-private", policy, createdAt: "2026-11-28T00:00:00Z" }];
    await render(); await edit(); expect(override().checked).toBe(false);
    expect(apiKeyPolicyPatchFromDraft(apiKeyPolicyToDraft(policy), false)).toBeUndefined();
  });

  it("keeps malformed saved policy blocked rather than silently inheriting", async () => {
    const policy = { tokenSaver: { enabled: true } };
    expect(isEditableApiKeyPolicy(policy)).toBe(false);
    state.rows = [{ id: "key-1", name: "Broken", key: "sk-private", policy, createdAt: "2026-11-28T00:00:00Z" }];
    await render(); await edit();
    expect(ui().queryByRole("checkbox", { name: "Use custom token savers for this key" })).toBeNull();
    expect(ui().getByText(/This key has malformed stored policy/)).toBeTruthy();
    expect(() => resolveKeyTokenSaverFlags(allOn, state.rows[0])).toThrow();
  });
});
