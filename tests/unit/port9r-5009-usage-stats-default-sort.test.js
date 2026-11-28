// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const navigation = vi.hoisted(() => ({
  params: new URLSearchParams(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => navigation.params,
  useRouter: () => ({ replace: navigation.replace }),
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/shared/ui/components/Badge.jsx", () => ({
  Badge: ({ children }) => React.createElement("span", null, children),
}));
vi.mock("@/shared/ui/components/Select.jsx", () => ({
  default: ({ value, onChange, options, ...props }) => React.createElement(
    "select",
    { ...props, value, onChange: (event) => onChange(event.target.value) },
    options.map((option) => React.createElement("option", { key: option.value, value: option.value }, option.label)),
  ),
}));
vi.mock("@/app/(dashboard)/dashboard/usage/components/OverviewCards", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/UsageChart", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/RequestsPanel", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/UsageTable", () => ({
  fmt: String,
  fmtTime: String,
  default: ({ tableType, groupedData, sortBy, sortOrder, onToggleSort }) => React.createElement(
    "table",
    { "data-sort-by": sortBy, "data-sort-order": sortOrder },
    React.createElement("thead", null, React.createElement("tr", null,
      React.createElement("th", null, React.createElement("button", { type: "button", "data-sort-field": "lastUsed", onClick: () => onToggleSort(tableType, "lastUsed") }, "Last Used")),
      React.createElement("th", null, React.createElement("button", { type: "button", "data-sort-field": "rawModel", onClick: () => onToggleSort(tableType, "rawModel") }, "Model")),
    )),
    React.createElement("tbody", null, groupedData.map((group) => React.createElement(
      "tr",
      { key: group.groupKey, "data-group": group.groupKey },
      React.createElement("td", null, group.groupKey),
    ))),
  ),
}));

import UsageStats from "@/shared/components/UsageStats.js";

const item = (overrides) => ({
  requests: 1,
  promptTokens: 1,
  completionTokens: 1,
  cost: 0,
  provider: "provider",
  ...overrides,
});

const stats = {
  totalRequests: 5,
  byModel: {
    alpha: item({ rawModel: "alpha", lastUsed: "2026-01-01T00:00:00.000Z" }),
    mid: item({ rawModel: "mid", lastUsed: "2026-03-01T00:00:00.000Z" }),
    newest: item({ rawModel: "newest", lastUsed: "2026-06-01T00:00:00.000Z" }),
    missing: item({ rawModel: "missing", lastUsed: null }),
    absent: item({ rawModel: "absent", lastUsed: undefined }),
  },
  byAccount: {},
  byApiKey: {},
  byEndpoint: {},
  byProvider: {},
  pending: { byModel: {}, byAccount: {} },
  activeRequests: [],
  activeSessions: [],
  recentRequests: [],
};

const response = (data) => ({ ok: true, json: async () => data });
const groupOrder = (container) => [...container.querySelectorAll("[data-group]")].map((row) => row.getAttribute("data-group"));

describe("UsageStats default sort", () => {
  let container;
  let root;

  beforeEach(() => {
    navigation.params = new URLSearchParams();
    navigation.replace.mockClear();
    globalThis.EventSource = class { close() {} };
    globalThis.fetch = vi.fn((url) => Promise.resolve(response(String(url).startsWith("/api/usage/stats") ? stats : {})));
  });

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
  });

  async function renderStats() {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(React.createElement(UsageStats, { period: "7d", hidePeriodSelector: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it("defaults to lastUsed descending and places missing timestamps last", async () => {
    await renderStats();
    const table = container.querySelector("table");
    expect(table.dataset.sortBy).toBe("lastUsed");
    expect(table.dataset.sortOrder).toBe("desc");
    expect(groupOrder(container)).toEqual(["newest", "mid", "alpha", "missing", "absent"]);
  });

  it("lets explicit sort URL params override the default", async () => {
    navigation.params = new URLSearchParams("sortBy=rawModel&sortOrder=asc");
    await renderStats();
    const table = container.querySelector("table");
    expect(table.dataset.sortBy).toBe("rawModel");
    expect(table.dataset.sortOrder).toBe("asc");
    expect(groupOrder(container)).toEqual(["absent", "alpha", "mid", "missing", "newest"]);
  });

  it("writes URL params when a header is toggled from the default sort", async () => {
    await renderStats();
    await act(async () => {
      container.querySelector('[data-sort-field="lastUsed"]').click();
    });
    expect(navigation.replace).toHaveBeenCalledWith("?sortBy=lastUsed&sortOrder=asc", { scroll: false });

    navigation.replace.mockClear();
    await act(async () => {
      container.querySelector('[data-sort-field="rawModel"]').click();
    });
    expect(navigation.replace).toHaveBeenCalledWith("?sortBy=rawModel&sortOrder=asc", { scroll: false });
  });
});
