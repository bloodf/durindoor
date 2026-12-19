// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({ card: null, modal: null }));
const fetchMock = vi.fn();
const refreshNow = vi.fn();
let schedulerOnCountdown;
const schedulerStart = vi.fn();

const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
  usePathname: () => "/dashboard/usage",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/shared/utils/latestIntentQueue", () => ({
  createLatestIntentQueue: () => ({ enqueue: (value) => value, reset: () => {} }),
}));

vi.mock("@/shared/components/ProviderIcon", () => ({
  default: function ProviderIcon() {
    return React.createElement("span", { "data-icon": "provider" });
  },
}));

vi.mock("@/shared/components/Badge", () => ({
  default: function Badge({ children }) {
    return React.createElement("span", { className: "badge" }, children);
  },
}));

vi.mock("@/shared/components/Toggle", () => ({
  default: function Toggle({ checked, onChange }) {
    return React.createElement("input", {
      type: "checkbox",
      checked,
      onChange: (event) => onChange?.(event.target.checked),
    });
  },
}));

vi.mock("@/shared/components/Tooltip", () => ({
  default: function Tooltip({ children }) {
    return children;
  },
}));

vi.mock("@/shared/components/Card", () => ({
  default: function Card({ children }) {
    return React.createElement("div", { className: "card" }, children);
  },
}));

vi.mock("@/shared/components", () => ({
  ConfirmModal: () => null,
  EditConnectionModal: (props) => { fixture.modal = props; return React.createElement("div", { "data-pools": JSON.stringify(props.proxyPools) }); },
}));

vi.mock("@/shared/hooks/useCopyToClipboard", () => ({
  useCopyToClipboard: () => [null, () => {}],
}));

vi.mock("@/shared/constants/providers", () => ({
  USAGE_SUPPORTED_PROVIDERS: ["claude", "openai"],
  AI_PROVIDERS: {
    claude: { name: "Claude" },
    openai: { name: "OpenAI" },
  },
}));

vi.mock("@/shared/utils/codexPlanLabel", () => ({
  getCodexPlan: () => null,
}));

vi.mock("@/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaTable.js", () => ({
  default: function QuotaTable() {
    return React.createElement("div", { "data-quota-table": "stub" });
  },
}));

vi.mock("@/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js", () => ({
  QUOTA_CACHE_KEY: "quotaCacheData",
  REFRESH_INTERVAL_MS: 300000,
  CLAUDE_REFRESH_INTERVAL_MS: 600000,
  DEPLETED_QUOTA_THRESHOLD: 5,
  AUTO_REFRESH_STORAGE_KEY: "quotaAutoRefresh",
  CONNECTIONS_PAGE_SIZE: 20,
  ACCOUNT_PAGE_SIZE_OPTIONS: [10, 20, 50, 100],
  ACCOUNT_PAGE_SIZE_MAX: 500,
  ACCOUNT_FILTER_OPTIONS: [],
  QUOTA_SORT_OPTIONS: [],
  parseQuotaData: (_provider, data) => data.quotas || [],
  withCachedQuotaFallback: (_id, quotas) => ({ quotas }),
  filterQuotasByVisibility: () => [],
  calculatePercentage: () => 0,
  getHiddenQuotaRows: () => [],
  getQuotaVisibilityKey: () => "",
  updateQuotaVisibility: () => {},
  getConnectionLabel: (connection) => connection?.name ?? null,
  getConnectionQuotaRemaining: () => Number.POSITIVE_INFINITY,
  getEarliestQuotaResetTime: () => Number.POSITIVE_INFINITY,
  getQuotaAvailability: () => "depleted",
  sortVisibleConnections: (connections) => connections,
  buildLoadingState: () => ({}),
  getRefreshConnections: (connections) => connections,
  filterQuotaStateByConnections: () => ({}),
  getConnectionsEmptyMessage: () => "",
  getPageSizeLabel: () => "",
  getConnectionsPaginationSummary: () => "",
  getSafePagination: (value) => value ?? { page: 1, pageSize: 20, total: 0, totalPages: 0 },
  getSafeTotals: (value) => value ?? { eligibleConnections: 0, providerFilteredConnections: 0 },
  getPaginationPageValue: () => 1,
  getProviderOptions: (options) => options || [],
  reconcileConnectionsPage: (fetchConnections, page) => fetchConnections(page),
  getQuotaCache: () => ({}),
  setQuotaCache: () => {},
  createAutoRefreshScheduler: ({ onRefresh, onCountdown }) => ({
    refreshNow: () => refreshNow(onRefresh(true)),
    start: () => {
      schedulerStart(onRefresh);
      schedulerOnCountdown = onCountdown;
    },
    stop: () => {},
  }),
  refreshProviderQuotas: async (connections, force, fetchQuota) => {
    for (const connection of connections) {
      await fetchQuota(connection.id, connection.provider, { force });
    }
  },
}));

const jsonResponse = (data) => ({
  ok: true,
  status: 200,
  json: async () => data,
  text: async () => JSON.stringify(data),
});

vi.mock("@/shared/ui/components/Select.jsx", () => ({
  default: ({ options }) => React.createElement("div", null, options.map((option) => React.createElement("span", { key: option.value }, option.label))),
}));
vi.mock("@/app/(dashboard)/dashboard/usage/components/ProviderLimits/ProviderGroupCard", () => ({ default: (props) => { fixture.card = props; return null; } }));

import ProviderLimits from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js";

describe("ProviderLimits JSON transport", () => {
  let host, root;
  const id = "openai-compatible-custom";
  beforeEach(() => {
    host = document.createElement("div"); document.body.append(host); root = createRoot(host);
    schedulerStart.mockClear();
    fetchMock.mockReset(); globalThis.fetch = fetchMock;
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const quotaResponse = (availableCount = 1) => jsonResponse({ quotas: [], resetCredits: { availableCount } });
  async function mount(nodes, pools, connections = [], settings = jsonResponse({ quotaTrackerState: {} })) {
    fetchMock.mockImplementation((url) => {
      if (url.startsWith("/api/providers/client")) return Promise.resolve(jsonResponse({ connections, providerOptions: [id] }));
      if (url === "/api/settings") return Promise.resolve(settings);
      if (url.startsWith("/api/usage/")) return Promise.resolve(quotaResponse());
      if (url === "/api/provider-nodes") return Promise.resolve(nodes);
      if (url.startsWith("/api/proxy-pools")) return Promise.resolve(pools);
      throw new Error(`Unexpected request: ${url}`);
    });
    await act(async () => { root.render(React.createElement(ProviderLimits)); });
    await act(async () => {});
  }
  it("loads optional node labels and keeps no-store proxy pools on an error status", async () => {
    await mount(jsonResponse({ nodes: [{ id, name: "Custom node" }] }), {
      ok: false, status: 503, statusText: "Unavailable", json: async () => ({ proxyPools: [{ id: "pool" }] }),
    });
    expect(host.textContent).toContain("Custom node");
    expect(host.querySelector("[data-pools]").getAttribute("data-pools")).toBe('[{"id":"pool"}]');
    expect(fetchMock.mock.calls.find(([url]) => url === "/api/provider-nodes")).toEqual(["/api/provider-nodes"]);
    expect(fetchMock.mock.calls.find(([url]) => url.startsWith("/api/proxy-pools"))).toEqual(["/api/proxy-pools?isActive=true", { cache: "no-store" }]);
  });
  it("does not overwrite settings when initial quota preferences fail to load", async () => {
    await mount(jsonResponse({ nodes: [] }), jsonResponse({ proxyPools: [] }), [], { ok: false, status: 503 });
    const settings = fetchMock.mock.calls.filter(([url]) => url === "/api/settings");
    expect(settings.length).toBeGreaterThan(0);
    expect(settings.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
  });
  it("falls back to the provider id on a node failure without reading its body", async () => {
    const json = vi.fn(() => { throw new Error("must not read"); });
    await mount({ ok: false, status: 500, json }, jsonResponse({ proxyPools: [] }));
    expect(host.textContent).toContain(id);
    expect(json).not.toHaveBeenCalled();
  });
  it("preserves order and edit error labels and sends the original payloads", async () => {
    await mount(jsonResponse({ nodes: [] }), jsonResponse({ proxyPools: [] }), [{ id: "one", provider: id }]);
    fetchMock.mockImplementation((url) => {
      if (url === "/api/settings/quota-provider-order" || url === "/api/providers/one") return Promise.resolve({ ok: false, status: 500, json: async () => ({ error: "server detail" }) });
      if (url.startsWith("/api/providers/client")) return Promise.resolve(jsonResponse({ connections: [{ id: "one", provider: id }], providerOptions: [id] }));
      throw new Error(`Unexpected request: ${url}`);
    });
    await act(async () => { await fixture.card.moveProvider(id, "other"); });
    expect(host.textContent).toContain("Could not save provider order. Try again.");
    expect(fetchMock).toHaveBeenCalledWith("/api/settings/quota-provider-order", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: id, target: "other" }) });
    await act(async () => { fixture.card.setSelectedConnection({ id: "one", provider: id }); fixture.card.setShowEditModal(true); });
    await expect(fixture.modal.onSave({ name: "draft" })).rejects.toThrow("Failed to save connection");
    expect(fixture.modal.isOpen).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith("/api/providers/one", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "draft" }) });
  });
  it("reconciles after a bulk HTTP failure but not a network failure", async () => {
    await mount(jsonResponse({ nodes: [] }), jsonResponse({ proxyPools: [] }), [{ id: "one", provider: id, isActive: true }]);
    fetchMock.mockClear();
    fetchMock.mockImplementation((url) => url === "/api/providers/one" ? Promise.resolve({ ok: false, status: 500, json: async () => ({}) }) : Promise.resolve(jsonResponse({ connections: [{ id: "one", provider: id, isActive: true }], providerOptions: [id] })));
    const button = Array.from(host.querySelectorAll("button")).find((el) => el.textContent.includes("Disable empty"));
    const dialogAction = label => act(async () => [...document.querySelectorAll('dialog footer button')].find(node => node.textContent === label).click());
    await act(async () => { button.click(); });
    await dialogAction("Cancel");
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => { button.click(); });
    expect(fetchMock).not.toHaveBeenCalled();
    await dialogAction("Confirm disable");
    expect(host.textContent).toContain("Could not confirm 1 of 1 account changes");
    expect(fetchMock).toHaveBeenCalledWith("/api/providers/one", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: false }) });
    expect(fetchMock.mock.calls.some(([url]) => url.startsWith("/api/providers/client"))).toBe(true);
    fetchMock.mockClear();
    fetchMock.mockRejectedValue(new Error("offline"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await act(async () => { button.click(); });
    expect(fetchMock).not.toHaveBeenCalled();
    await dialogAction("Confirm disable");
    expect(host.textContent).toContain("Could not confirm 1 of 1 account changes");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  const listResponse = { current: null };
  const listCalls = () => fetchMock.mock.calls.filter(([url]) => url.startsWith("/api/providers/client"));
  const loaded = (name) => jsonResponse({ connections: [{ id: name, provider: id }], providerOptions: [id] });
  async function mountList(response) {
    listResponse.current = response;
    fetchMock.mockImplementation((url) => {
      if (url.startsWith("/api/providers/client")) return Promise.resolve(listResponse.current);
      if (url === "/api/settings") return Promise.resolve(jsonResponse({ quotaTrackerState: {} }));
      if (url.startsWith("/api/usage/")) return Promise.resolve(quotaResponse());
      if (url === "/api/provider-nodes") return Promise.resolve(jsonResponse({ nodes: [] }));
      if (url.startsWith("/api/proxy-pools")) return Promise.resolve(jsonResponse({ proxyPools: [] }));
      throw new Error(`Unexpected request: ${url}`);
    });
    await act(async () => { root.render(React.createElement(ProviderLimits)); });
    await act(async () => {});
  }
  const alertText = () => host.querySelector('[role="alert"]')?.textContent;

  const reviewed = { id: "first", name: "First account", provider: "codex", isActive: true };
  const other = { id: "second", name: "Other account", provider: "codex", isActive: true };
  const dialogButton = (text) => Array.from(document.querySelectorAll("dialog footer button"))
    .find(node => node.textContent === text);
  const mutations = () => fetchMock.mock.calls.filter(([, options]) =>
    ["POST", "DELETE", "PUT"].includes(options?.method));

  async function reviewRow(action) {
    await mount(jsonResponse({ nodes: [] }), jsonResponse({ proxyPools: [] }), [reviewed, other]);
    await act(async () => {
      if (action === "Reset limit") fixture.card.setResetConfirmState({ connection: reviewed, resetCreditCount: 1 });
      else fixture.card.setDeleteConfirmState(reviewed);
    });
    expect(dialogButton(action)).toBeDefined();
    expect(document.querySelector("dialog").textContent).toContain(reviewed.name);
    fetchMock.mockClear();
  }

  async function pollRows(connections, credits = 1) {
    fetchMock.mockImplementation(async (url, options) => {
      if (url.startsWith("/api/providers/client")) return connections
        ? jsonResponse({ connections, providerOptions: ["codex"] })
        : { status: 503, ok: false };
      if (options?.method === "DELETE" || options?.method === "POST") return { ...jsonResponse({}), ok: false, status: 403 };
      return quotaResponse(credits);
    });
    await act(async () => { await schedulerStart.mock.calls[0][0](false); });
  }

  it.each(["Delete connection", "Reset limit"])("invalidates %s when its account leaves the page during a poll", async (action) => {
    await reviewRow(action);
    await pollRows([other]);
    expect(fixture.card.group.connections.map(c => c.id)).toEqual([other.id]);
    await act(async () => { dialogButton(action)?.click(); });
    expect(mutations()).toEqual([]);
    expect(dialogButton(action)).toBeUndefined();
    expect(alertText()).toMatch(/account list changed/i);
    await pollRows([reviewed, other]);
    expect(dialogButton(action)).toBeUndefined();
    expect(mutations()).toEqual([]);
  });

  it.each(["Delete connection", "Reset limit"])("keeps %s bound to the reviewed account after a reorder", async (action) => {
    await reviewRow(action);
    await pollRows([other, { ...reviewed }]);
    expect(fixture.card.group.connections[0].id).toBe(other.id);
    await act(async () => { dialogButton(action).click(); });
    expect(mutations()).toEqual(action === "Delete connection"
      ? [["/api/providers/first", { method: "DELETE" }]]
      : [["/api/usage/first/codex-reset-credits", { method: "POST" }]]);
    if (action === "Delete connection") expect(alertText()).toContain("Could not delete the account.");
  });

  it("requires a new review when a provider changes or a poll fails with the old rows still visible", async () => {
    await reviewRow("Reset limit");
    await pollRows([{ ...reviewed, provider: "claude" }, other]);
    expect(dialogButton("Reset limit")).toBeUndefined();
    await act(async () => { fixture.card.setDeleteConfirmState(other); });
    expect(dialogButton("Delete connection")).toBeDefined();
    await pollRows(null);
    expect(dialogButton("Delete connection")).toBeUndefined();
    expect(host.textContent).toContain("Last received accounts remain visible");
    expect(fixture.card.accountsStale).toBe(true);
    await pollRows([other]);
    expect(fixture.card.accountsStale).toBe(false);
    expect(dialogButton("Delete connection")).toBeUndefined();
    expect(mutations()).toEqual([]);
  });

  it("does not spend a reset credit after a poll changes the reviewed balance", async () => {
    await reviewRow("Reset limit");
    await pollRows([reviewed, other], 0);
    await act(async () => { dialogButton("Reset limit")?.click(); });
    expect(mutations()).toEqual([]);
    expect(dialogButton("Reset limit")).toBeUndefined();
    expect(alertText()).toMatch(/reset credits changed/i);
  });

  it("requires a new review if the Claude grant changes without changing the balance", async () => {
    const claude = { ...reviewed, provider: "claude" };
    await mount(jsonResponse({ nodes: [] }), jsonResponse({ proxyPools: [] }), [claude]);
    await act(async () => {
      fixture.card.setResetConfirmState({ connection: claude, resetCreditCount: 1, grantId: "reviewed" });
    });
    expect(dialogButton("Reset limit")).toBeDefined();
    fetchMock.mockImplementation(async url => url.startsWith("/api/providers/client")
      ? jsonResponse({ connections: [claude], providerOptions: ["claude"] })
      : jsonResponse({ quotas: [], resetCredits: { availableCount: 1, nextGrantId: "new" } }));
    await act(async () => { await schedulerStart.mock.calls[0][0](false); });
    await act(async () => { dialogButton("Reset limit").click(); });
    expect(mutations()).toEqual([]);
    expect(alertText()).toMatch(/reset credits changed/i);
  });

  it("does not flag a confirmed delete as a disappeared account when its own reload completes", async () => {
    await reviewRow("Delete connection");
    const pending = Promise.withResolvers();
    fetchMock.mockImplementation(async (url, options) => {
      if (url.startsWith("/api/providers/client")) return jsonResponse({ connections: [other], providerOptions: ["codex"] });
      if (options?.method === "DELETE") return pending.promise;
      throw new Error(`Unexpected request: ${url}`);
    });
    await act(async () => { dialogButton("Delete connection").click(); });
    expect(dialogButton("Deleting…").disabled).toBe(true);
    expect(dialogButton("Cancel").disabled).toBe(true);
    await act(async () => { pending.resolve(jsonResponse({})); });
    expect(mutations()).toEqual([["/api/providers/first", { method: "DELETE" }]]);
    expect(fixture.card.group.connections).toEqual([other]);
    expect(alertText()).toBeUndefined();
    expect(dialogButton("Deleting…")).toBeUndefined();
  });

  it("rejects ambiguous or malformed account rows without replacing the known list", async () => {
    await reviewRow("Delete connection");
    for (const invalid of [[other, null], [other, { id: "missing-provider" }], [other, { ...other }], [{ ...other, name: {} }]]) {
      await pollRows(invalid);
      expect(alertText()).toContain("Invalid connection list response.");
      expect(fixture.card.group.connections).toEqual([reviewed, other]);
    }
    expect(mutations()).toEqual([]);
  });

  it("keeps one scheduler and skips ticks during initialization and overlapping refreshes", async () => {
    const initial = Promise.withResolvers();
    await mountList(initial.promise);
    expect(schedulerStart).toHaveBeenCalledTimes(1);
    const tick = schedulerStart.mock.calls[0][0];
    await act(async () => { await tick(false); });
    expect(listCalls()).toHaveLength(1);
    await act(async () => { initial.resolve(loaded("one")); });

    const pending = Promise.withResolvers();
    listResponse.current = pending.promise;
    let first;
    await act(async () => {
      first = tick(false);
      await tick(true);
    });
    expect(listCalls()).toHaveLength(2);
    listResponse.current = loaded("two");
    await act(async () => { await fixture.card.fetchConnections(); });
    const usageCalls = () => fetchMock.mock.calls.filter(([url]) => url.startsWith("/api/usage/"));
    const before = usageCalls().length;
    await act(async () => {
      pending.resolve(loaded("stale"));
      await first;
    });
    expect(usageCalls()).toHaveLength(before);
    expect(fixture.card.group.connections[0].id).toBe("two");
    await act(async () => { await tick(false); });
    expect(listCalls()).toHaveLength(4);
    expect(schedulerStart).toHaveBeenCalledTimes(1);
  });

  it.each([204, 205])("retains the list parse error and bare filtered pagination request on %i", async (status) => {
    const json = vi.fn(async () => { throw new SyntaxError("empty JSON"); });
    await mountList({ ok: true, status, json });
    expect(json).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("empty JSON");
    expect(host.textContent).not.toContain("Loading provider limits...");
    const listCall = fetchMock.mock.calls.find(([url]) => url.startsWith("/api/providers/client"));
    expect(listCall).toHaveLength(1);
    const params = new URL(listCall[0], "http://localhost").searchParams;
    expect(Object.fromEntries(params)).toEqual({ page: "1", pageSize: "20", accountStatus: "all", sort: "priority" });
  });

  it("surfaces the original parse error for a malformed 200 list without retrying", async () => {
    await mountList({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected token <"); } });
    expect(alertText()).toContain("Provider connections could not be loaded. Unexpected token <");
    expect(alertText()).toContain("Retry to load your connections.");
    expect(listCalls()).toHaveLength(1);
  });

  it("does not turn a JSON null list into an empty list", async () => {
    await mountList(jsonResponse(null));
    expect(alertText()).toContain("Invalid connection list response.");
    expect(alertText()).toContain("Retry to load your connections.");
    expect(host.textContent).not.toContain("Loading provider limits...");
  });

  it.each([401, 503])("uses the fixed label for HTTP %i without reading the body", async (status) => {
    const json = vi.fn(async () => ({ error: "server detail" }));
    await mountList({ ok: false, status, statusText: "Status text", json });
    expect(alertText()).toContain("Provider connections could not be loaded. Failed to fetch connections");
    expect(host.textContent).not.toContain("server detail");
    expect(host.textContent).not.toContain("Status text");
    expect(host.textContent).not.toContain("Loading provider limits...");
    expect(json).not.toHaveBeenCalled();
    expect(listCalls()).toHaveLength(1);
    expect(listCalls()[0]).toHaveLength(1);
  });

  it("keeps the last accounts through a failed refresh and clears the error on recovery", async () => {
    await mountList(loaded("one"));
    const snapshot = [{ id: "one", provider: id }];
    listResponse.current = { ok: false, status: 500, json: vi.fn() };
    let result;
    await act(async () => { result = await fixture.card.fetchConnections(); });
    expect(result).toEqual(snapshot);
    expect(alertText()).toContain("Failed to fetch connections Last received accounts remain visible and may be stale.");
    expect(fixture.card.group.connections).toEqual(snapshot);
    listResponse.current = loaded("two");
    await act(async () => { await fixture.card.fetchConnections(); });
    expect(alertText()).toBeUndefined();
    expect(fixture.card.group.connections).toEqual([{ id: "two", provider: id }]);
  });

  it("ignores an older HTTP failure that settles after a newer list", async () => {
    await mountList(loaded("one"));
    const olderResponse = Promise.withResolvers();
    listResponse.current = olderResponse.promise;
    let older;
    await act(async () => { older = fixture.card.fetchConnections(); });
    listResponse.current = loaded("two");
    await act(async () => { await fixture.card.fetchConnections(); });
    let result;
    await act(async () => {
      olderResponse.resolve({ ok: false, status: 500, json: vi.fn() });
      result = await older;
    });
    expect(result).toEqual([{ id: "two", provider: id }]);
    expect(alertText()).toBeUndefined();
    expect(fixture.card.group.connections).toEqual([{ id: "two", provider: id }]);
  });

});
