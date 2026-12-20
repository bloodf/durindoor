// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const navigation = vi.hoisted(() => ({ replace: vi.fn(), query: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation, usePathname: () => "/dashboard/quota", useSearchParams: () => new URLSearchParams(navigation.query) }));
vi.mock("@/shared/utils/latestIntentQueue", () => ({ createLatestIntentQueue: () => ({ hydrate: () => {}, enqueue: async () => {} }) }));
vi.mock("@/shared/components", () => ({ EditConnectionModal: () => null }));
vi.mock("@/shared/constants/providers", () => ({ USAGE_SUPPORTED_PROVIDERS: ["codex"], AI_PROVIDERS: {} }));
vi.mock("@/shared/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copied: null, copy: () => {} }) }));
vi.mock("@/shared/utils/codexPlanLabel", () => ({ getCodexPlan: () => null }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaTable", () => ({
  default: ({ quotas }) => React.createElement("div", { "data-testid": "quota-table" }, JSON.stringify(quotas)),
}));
vi.mock("@/shared/ui/components/Card.jsx", () => ({
  Card: ({ children, ...props }) => React.createElement("div", { ...props, className: "ds-card" }, children),
  CardHeader: ({ title, subtitle, actions }) => React.createElement("header", null, title, subtitle, actions),
  CardContent: ({ children }) => React.createElement("div", null, children),
}));
vi.mock("@/shared/ui/components/Button.jsx", () => ({ default: ({ children, ...props }) => React.createElement("button", props, children) }));
vi.mock("@/shared/ui/components/IconButton.jsx", () => ({ default: ({ label, ...props }) => React.createElement("button", { ...props, "aria-label": label }, label) }));
vi.mock("@/shared/ui/components/Select.jsx", () => ({
  default: ({ options, value, onChange, fullWidth, ...props }) => React.createElement(
    "select",
    { ...props, value, onChange: (event) => onChange(event.target.value) },
    (options || []).map((option) => React.createElement("option", { key: option.value, value: option.value }, option.label)),
  ),
}));
vi.mock("@/shared/ui/components/Input.jsx", () => ({ default: (props) => React.createElement("input", props) }));
vi.mock("@/shared/ui/components/Pagination.jsx", () => ({ default: () => React.createElement("nav") }));
vi.mock("@/shared/ui/components/ProviderLogo.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/Badge.jsx", () => ({ Badge: ({ children }) => React.createElement("span", null, children) }));
vi.mock("@/shared/ui/components/Toggle.jsx", () => ({
  default: ({ checked, onChange, ...props }) => React.createElement("button", {
    ...props, role: "switch", "aria-checked": String(checked), onClick: () => onChange?.(!checked),
  }),
}));
vi.mock("@/shared/ui/components/Tooltip.jsx", () => ({ default: ({ children }) => children }));
vi.mock("@/shared/ui/components/EmptyState.jsx", () => ({ default: ({ title }) => React.createElement("div", null, title) }));
vi.mock("@/shared/ui/components/Modal.jsx", () => ({
  default: ({ open, title, children, footer }) => open
    ? React.createElement("dialog", { open: true, "aria-label": title }, children, footer)
    : null,
}));
vi.mock("@/shared/ui/components/DataTable.jsx", () => ({ default: () => null }));

import ProviderLimits from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js";
import { useConnectionActions } from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/useConnectionActions.js";

const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const connections = [{ id: "codex-1", provider: "codex", name: "Codex One", authType: "oauth", isActive: true }];
let container;
let root;
let patches;

function stubFetch(settings) {
  patches = [];
  globalThis.fetch = vi.fn((url, options) => {
    const target = String(url);
    if (target.startsWith("/api/settings")) {
      if (options?.method === "PATCH") { patches.push(JSON.parse(options.body).quotaTrackerState); return Promise.resolve(response({})); }
      return Promise.resolve(response(settings));
    }
    if (target.startsWith("/api/proxy-pools")) return Promise.resolve(response({ proxyPools: [] }));
    if (target.startsWith("/api/providers/client")) return Promise.resolve(response({
      connections,
      providerOptions: ["codex"],
      providerOrder: ["codex"],
      pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
      totals: { eligibleConnections: 1, providerFilteredConnections: 1 },
    }));
    if (target.startsWith("/api/usage/codex-1")) return Promise.resolve(response({ quotas: {} }));
    return Promise.resolve(response({}));
  });
}

async function renderAndSettle() {
  await act(async () => {
    root.render(React.createElement(ProviderLimits));
    for (let index = 0; index < 6; index += 1) await Promise.resolve();
  });
}

const sourceLabel = () => container.querySelector("[data-filter-source]")?.textContent || "";
const resetButton = () => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === "Reset filters");

describe("quota filter snapshot source", () => {
  beforeEach(() => {
    navigation.query = "";
    navigation.replace.mockClear();
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    window.localStorage.clear();
  });

  it.each([
    ["url", { quotaTrackerState: { accountFilter: "all" } }, "", "Filters from the opened link"],
    ["browser", { quotaTrackerState: null }, '{"accountFilter":"inactive"}', "Filters from this browser's saved filters"],
    ["server", { quotaTrackerState: { accountFilter: "active" } }, "", "Filters from your saved preference"],
    ["default", { quotaTrackerState: null }, "", "Filters from the default view"],
  ])("names the %s origin without revealing a saved value", async (source, settings, stored, expected) => {
    if (source === "url") navigation.query = "accountStatus=active";
    if (stored) window.localStorage.setItem("quotaTrackerFilterState", stored);
    stubFetch(settings);
    await renderAndSettle();
    expect(container.querySelector("[data-filter-source]")?.getAttribute("data-filter-source")).toBe(source);
    expect(sourceLabel()).toBe(expected);
    expect(sourceLabel()).not.toMatch(/active|inactive|codex/);
    expect(patches).toEqual([]);
  });

  it("clears the origin label on a manual edit and shows an explicit reset", async () => {
    stubFetch({ quotaTrackerState: { accountFilter: "active" } });
    await renderAndSettle();
    expect(sourceLabel()).toBe("Filters from your saved preference");
    expect(patches).toEqual([]);
    expect(resetButton()).toBeTruthy();

    const statusFilter = container.querySelector('[aria-label="Filter accounts by status"]');
    await act(async () => {
      statusFilter.value = "inactive";
      statusFilter.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(sourceLabel()).toBe("");
    expect(patches).toEqual([expect.objectContaining({ accountFilter: "inactive" })]);

    await act(async () => resetButton().click());
    expect(patches).toHaveLength(2);
    expect(patches[1]).toEqual({ providerFilter: "all", accountFilter: "all", quotaSortMode: "default", expiringFirst: false, pageSize: 20, page: 1 });
    expect(resetButton()).toBeUndefined();
  });

  it("issues no preference write when the view is already at the default filters", async () => {
    stubFetch({ quotaTrackerState: null });
    await renderAndSettle();
    expect(resetButton()).toBeUndefined();
    expect(patches).toEqual([]);
  });
});

describe("account action dispatch guard", () => {
  function DoubleClick() {
    const { handleDeleteConnection, handleResetLimit } = useConnectionActions({
      fetchConnections: async () => [],
      fetchQuota: async () => {},
      refreshProvider: async () => {},
      page: 1,
      setQuotaData: () => {},
      setLoading: () => {},
      setErrors: () => {},
      setLastUpdated: () => {},
      setConnectionsError: () => {},
      setAccountActionError: () => {},
    });
    return React.createElement("div", null,
      React.createElement("button", { id: "delete", onClick: () => { handleDeleteConnection("codex-1"); handleDeleteConnection("codex-1"); } }, "delete"),
      React.createElement("button", { id: "reset", onClick: () => { handleResetLimit("codex-1", "codex"); handleResetLimit("codex-1", "codex"); } }, "reset"));
  }

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    globalThis.fetch = vi.fn((url) => Promise.resolve(response({ ok: true })));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it.each([
    ["#delete", "DELETE /api/providers/codex-1"],
    ["#reset", "POST /api/usage/codex-1/codex-reset-credits"],
  ])("sends one %s request when the control is activated twice before a repaint", async (selector, expected) => {
    await act(async () => { root.render(React.createElement(DoubleClick)); });
    await act(async () => { const control = container.querySelector(selector); control.click(); control.click(); });
    const calls = globalThis.fetch.mock.calls.map(([url, options]) => `${options?.method || "GET"} ${url}`);
    expect(calls.filter((entry) => entry === expected)).toHaveLength(1);
  });
});
