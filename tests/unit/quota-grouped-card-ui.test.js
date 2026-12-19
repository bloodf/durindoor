// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation, usePathname: () => "/dashboard/quota", useSearchParams: () => new URLSearchParams(navigation.query) }));
vi.mock("@/shared/utils/latestIntentQueue", () => ({ createLatestIntentQueue: () => ({ hydrate: () => {}, enqueue: async () => {} }) }));
vi.mock("@/shared/components", () => ({ EditConnectionModal: () => null }));
// AI_PROVIDERS left empty so connection labels fall back to connection.name and
// the two Codex accounts stay distinguishable in assertions.
vi.mock("@/shared/constants/providers", () => ({ USAGE_SUPPORTED_PROVIDERS: ["codex"], AI_PROVIDERS: {} }));
vi.mock("@/shared/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copied: null, copy: () => {} }) }));
vi.mock("@/shared/utils/codexPlanLabel", () => ({ getCodexPlan: () => null }));
// QuotaTable renders its rows as JSON so merged-aggregation wiring is assertable.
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
vi.mock("@/shared/ui/components/Select.jsx", () => ({ default: ({ options, value, onChange, fullWidth, ...props }) => React.createElement("select", { ...props, value, onChange: (event) => onChange(event.target.value) }, (options || []).map((option) => React.createElement("option", { key: option.value, value: option.value }, option.label))) }));
vi.mock("@/shared/ui/components/Input.jsx", () => ({ default: (props) => React.createElement("input", props) }));
vi.mock("@/shared/ui/components/Pagination.jsx", () => ({ default: () => React.createElement("nav") }));
vi.mock("@/shared/ui/components/ProviderLogo.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/Badge.jsx", () => ({ Badge: ({ children }) => React.createElement("span", null, children) }));
vi.mock("@/shared/ui/components/Toggle.jsx", () => ({ default: ({ checked, onChange, ...props }) => React.createElement("button", { ...props, role: "switch", "aria-checked": String(checked), onClick: () => onChange?.(!checked) }) }));
vi.mock("@/shared/ui/components/Tooltip.jsx", () => ({ default: ({ children }) => children }));
vi.mock("@/shared/ui/components/EmptyState.jsx", () => ({ default: ({ title }) => React.createElement("div", null, title) }));
vi.mock("@/shared/ui/components/Modal.jsx", () => ({ default: ({ open, title, children }) => open ? React.createElement("dialog", { open: true, "aria-label": title }, children) : null }));
vi.mock("@/shared/ui/components/DataTable.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/ConfirmDialog.jsx", () => ({ default: () => null }));

import ConnectionsPager from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/ConnectionsPager.js";
import { useQuotaFilters } from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/useQuotaFilters.js";
import ProviderLimits from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js";

const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

const connections = [
  { id: "codex-1", provider: "codex", name: "Codex One", authType: "oauth", isActive: true },
  { id: "codex-2", provider: "codex", name: "Codex Two", authType: "oauth", isActive: true },
];

describe("ProviderLimits provider grouping and merged view", () => {
  let container;
  let root;

  beforeEach(() => {
    navigation.query = "";
    window.localStorage.clear();
    globalThis.fetch = vi.fn((url, options) => {
      const target = String(url);
      if (target.startsWith("/api/settings")) {
        if (options?.method === "PATCH") return Promise.resolve(response({}));
        return Promise.resolve(response({ quotaTrackerState: {}, quotaVisibility: {}, claudeAutoPing: { connections: {} }, codexAutoPing: { connections: {} } }));
      }
      if (target.startsWith("/api/proxy-pools")) return Promise.resolve(response({ proxyPools: [] }));
      if (target.startsWith("/api/providers/client")) return Promise.resolve(response({
        connections,
        providerOptions: ["codex"],
        providerOrder: ["codex", "claude"],
        pagination: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
        totals: { eligibleConnections: 2, providerFilteredConnections: 2 },
      }));
      if (target.startsWith("/api/usage/codex-1")) return Promise.resolve(response({ quotas: { primary: { used: 300, total: 1000, resetAt: "2026-09-10T00:00:00Z" } } }));
      if (target.startsWith("/api/usage/codex-2")) return Promise.resolve(response({ quotas: { primary: { used: 100, total: 1000, resetAt: "2026-09-12T00:00:00Z" } } }));
      return Promise.resolve(response({}));
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const renderAndSettle = async () => {
    await act(async () => {
      root.render(React.createElement(ProviderLimits));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  const quotaTables = () => Array.from(container.querySelectorAll('[data-testid="quota-table"]'));

  it.each([0, 85.5])("keeps xAI prepaid credit %s visible with the disclaimer", async (balance) => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((url, options) => {
      if (String(url).startsWith("/api/providers/client")) return Promise.resolve(response({ connections: [{ id: "xai-fixture", provider: "xai", authType: "apikey", name: "xAI fixture" }], providerOptions: ["xai"], pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 }, totals: { eligibleConnections: 1, providerFilteredConnections: 1 } }));
      if (String(url).startsWith("/api/usage/xai-fixture")) return Promise.resolve(response({ notice: "Prepaid credit only. Inference readiness remains unknown.", quotas: { "Prepaid credit (USD)": { total: balance, used: 0, isCreditBalance: true, currency: "USD" } } }));
      return originalFetch(url, options);
    });
    await renderAndSettle();
    expect(container.textContent).toContain("Prepaid credit only. Inference readiness remains unknown.");
    expect(quotaTables()).toHaveLength(1);
    const rows = JSON.parse(quotaTables()[0].textContent);
    expect(rows[0]).toMatchObject({ total: balance, isCreditBalance: true, currency: "USD" });
    expect(rows[0].remainingPercentage).toBeUndefined();
  });

  it("keeps custom sizes editable on one page and restores navigation on multiple pages", async () => {
    const renderPager = totalPages => act(async () => {
      root.render(React.createElement(ConnectionsPager, {
        pagination: { page: 1, totalPages, total: totalPages * 7 },
        customPageSizeMode: true, customPageSizeInput: "7", pageSize: 7,
      }));
    });
    await renderPager(1);
    expect(container.querySelector("nav")).toBeNull();
    expect(container.querySelector('[aria-label="Custom accounts per page"]').value).toBe("7");
    await renderPager(2);
    expect(container.querySelector("nav")).not.toBeNull();
    expect(container.querySelector('[aria-label="Custom accounts per page"]').value).toBe("7");
  });

  it("keeps credential failures visible after closing the account actions", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((url, options) => String(url).endsWith("/refresh-token")
      ? Promise.resolve(response({}, 503)) : originalFetch(url, options));
    await renderAndSettle();
    const row = container.querySelector("section");
    const more = row.querySelector('[aria-label="More account actions"]');
    await act(async () => more.click());
    const refresh = Array.from(row.querySelectorAll("button")).find(button => button.textContent === "Refresh credential");
    await act(async () => refresh.click());
    await act(async () => more.click());
    const alert = row.querySelector('[role="alert"]');
    expect(alert.textContent).toContain("Could not refresh the Codex credential.");
    expect(alert.closest("[hidden]")).toBeNull();
  });

  it("renders one grouped provider card with one section per account", async () => {
    await renderAndSettle();

    expect(container.querySelectorAll(".ds-card")).toHaveLength(1);
    expect(container.querySelector('[aria-label="Drag codex to reorder"]')).toBeNull();
    expect(container.querySelector("nav")).toBeNull();
    expect(container.querySelector('[aria-label="Accounts per page"]').value).toBe("20");
    expect(container.textContent).toContain("2 accounts");
    expect(container.textContent).toContain("Codex One");
    expect(container.textContent).toContain("Codex Two");

    // Per-account view by default: one quota table per account, and per-account
    // actions stay available.
    expect(quotaTables()).toHaveLength(2);
    expect(container.querySelectorAll('button[aria-label="Delete connection"]')).toHaveLength(2);
    expect(container.querySelectorAll('button[aria-label="Refresh quota"]')).toHaveLength(2);

    const more = container.querySelectorAll('[aria-label="More account actions"]');
    const remove = container.querySelectorAll('[aria-label="Delete connection"]');
    expect(remove[0].closest("[hidden]")).not.toBeNull();
    expect(container.querySelector('[aria-label="Refresh quota"]').closest("[hidden]")).toBeNull();
    await act(async () => more[0].click());
    expect(more[0].getAttribute("aria-expanded")).toBe("true");
    expect(remove[0].closest("[hidden]")).toBeNull();
    expect(remove[1].closest("[hidden]")).not.toBeNull();

    const mergeToggle = container.querySelector('button[aria-label="Merge codex quotas across accounts"]');
    expect(mergeToggle).not.toBeNull();
    expect(mergeToggle.getAttribute("aria-checked")).toBe("false");
  });

  it("restores the merged view without saving settings or polling twice", async () => {
    window.localStorage.setItem("quotaMergedProviders", JSON.stringify({ codex: true }));
    await renderAndSettle();
    expect(quotaTables()).toHaveLength(1);
    expect(globalThis.fetch.mock.calls.filter(([url]) => url.startsWith("/api/providers/client"))).toHaveLength(1);
    expect(globalThis.fetch.mock.calls.filter(([url]) => url.startsWith("/api/usage/"))).toHaveLength(2);
    expect(globalThis.fetch.mock.calls.some(([, options]) => options?.method === "PATCH")).toBe(false);
  });

  it.each([
    ["cache", "", "inactive"],
    ["URL", "accountStatus=active", "active"],
  ])("hydrates from the %s without saving when quotaTrackerState is null", async (_, query, expected) => {
    navigation.query = query;
    window.localStorage.setItem("quotaTrackerFilterState", JSON.stringify({ accountFilter: "inactive" }));
    globalThis.fetch.mockResolvedValue(response({ quotaTrackerState: null }));
    function FilterProbe() {
      const { hasHydratedSavedState, accountFilter } = useQuotaFilters();
      return hasHydratedSavedState ? accountFilter : null;
    }

    await act(async () => { root.render(React.createElement(FilterProbe)); });
    expect(container.textContent).toBe(expected);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(globalThis.fetch.mock.calls[0][1]?.method ?? "GET").toBe("GET");
  });

  it("keeps the latest filter while settings reads and saves are pending", async () => {
    window.localStorage.setItem("quotaTrackerFilterState", JSON.stringify({ accountFilter: "all" }));
    const read = Promise.withResolvers();
    const write = Promise.withResolvers();
    const originalFetch = globalThis.fetch;
    const saves = [];
    globalThis.fetch = vi.fn((url, options) => {
      if (url !== "/api/settings") return originalFetch(url, options);
      if (options?.method !== "PATCH") return read.promise;
      saves.push(JSON.parse(options.body).quotaTrackerState.accountFilter);
      return saves.length === 1 ? write.promise : Promise.resolve(response({}));
    });
    await renderAndSettle();
    const statusFilter = container.querySelector('[aria-label="Filter accounts by status"]');
    const changeStatus = value => act(async () => {
      statusFilter.value = value;
      statusFilter.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await changeStatus("active");
    await changeStatus("inactive");
    expect(saves).toEqual(["active"]);
    await act(async () => { read.resolve(response({ quotaTrackerState: { accountFilter: "all" } })); });
    expect(statusFilter.value).toBe("inactive");
    await act(async () => { write.resolve(response({})); });
    expect(saves).toEqual(["active", "inactive"]);
    expect(originalFetch.mock.calls.filter(([url]) => url.startsWith("/api/providers/client")).map(([url]) =>
      new URL(url, window.location.origin).searchParams.get("accountStatus"))).toEqual(["inactive"]);
  });

  it("moves a dragged provider once and clears the source on drop", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((url, options) => url.startsWith("/api/providers/client")
      ? Promise.resolve(response({ connections: [connections[0], { id: "second", provider: "claude", name: "Second" }],
        providerOptions: ["codex", "claude"], providerOrder: ["codex", "claude"] }))
      : originalFetch(url, options));
    await renderAndSettle();
    const source = container.querySelector('[aria-label="Drag codex to reorder"]');
    const target = container.querySelector('[aria-label="Drag claude to reorder"]');
    const drag = (node, type) => act(async () => { node.dispatchEvent(new Event(type, { bubbles: true })); });
    await drag(source, "dragstart");
    await drag(target, "drop");
    await drag(target, "drop");
    const moves = globalThis.fetch.mock.calls.filter(([url]) => url === "/api/settings/quota-provider-order");
    expect(moves).toHaveLength(1);
    expect(JSON.parse(moves[0][1].body)).toEqual({ provider: "codex", target: "claude" });
  });

  it("merges identical quotas across accounts when the toggle is enabled and persists the choice", async () => {
    await renderAndSettle();

    const mergeToggle = container.querySelector('button[aria-label="Merge codex quotas across accounts"]');
    await act(async () => {
      mergeToggle.click();
      await Promise.resolve();
    });

    expect(mergeToggle.getAttribute("aria-checked")).toBe("true");
    expect(window.localStorage.getItem("quotaMergedProviders")).toBe(JSON.stringify({ codex: true }));

    const tables = quotaTables();
    expect(tables).toHaveLength(1);
    const mergedRows = JSON.parse(tables[0].textContent);
    expect(mergedRows).toHaveLength(1);
    expect(mergedRows[0].mergeMode).toBe("absolute");
    expect(mergedRows[0].used).toBe(400);
    expect(mergedRows[0].total).toBe(2000);
    expect(mergedRows[0].accountCount).toBe(2);
    // Soonest reset wins across accounts.
    expect(mergedRows[0].resetAt).toBe("2026-09-10T00:00:00.000Z");

    // Toggling back restores per-account sections and clears the preference.
    await act(async () => {
      mergeToggle.click();
      await Promise.resolve();
    });
    expect(quotaTables()).toHaveLength(2);
    expect(window.localStorage.getItem("quotaMergedProviders")).toBe(JSON.stringify({}));
  });
});
