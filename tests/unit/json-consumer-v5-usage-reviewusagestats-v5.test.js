// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn() }) }));
// The provider topology is the observable surface of the optional provider reads.
vi.mock("next/dynamic", () => ({
  default: () => function ProviderTopologyMock({ providers }) {
    return React.createElement("div", { "data-topology": JSON.stringify((providers || []).map((entry) => entry.name || entry.provider)) });
  },
}));
vi.mock("@/app/(dashboard)/dashboard/usage/components/OverviewCards", () => ({
  default: ({ stats }) => React.createElement("output", { "aria-label": "Usage total" }, stats.totalRequests),
}));
vi.mock("@/app/(dashboard)/dashboard/usage/components/UsageTable", () => ({ default: () => null, fmt: String, fmtTime: String }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/RequestsPanel", () => ({ default: () => null }));
vi.mock("@/shared/ui/v5/usage/ReviewUsageChart.jsx", () => ({ default: () => null }));

import ReviewUsageStats from "@/shared/ui/v5/usage/ReviewUsageStats.jsx";

const usageStats = (totalRequests) => ({
  totalRequests,
  totalCost: 0.5,
  byProvider: {},
  byModel: {},
  byAccount: {},
  byApiKey: {},
  byEndpoint: {},
  pending: { byModel: {}, byAccount: {} },
  activeRequests: [],
  activeSessions: [],
  recentRequests: [],
});

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const textResponse = (text, status = 200) => new Response(text, { status });
const emptyResponse = (status = 204) => new Response(null, { status });

let container;
let root;
let routes;
let fetchMock;
let streams;

/** Route table for the mocked transport. Keys are matched as URL prefixes. */
const installRoutes = (overrides = {}) => {
  routes = {
    "/api/providers": () => jsonResponse({ connections: [{ id: "conn-1", provider: "openai", name: "Review account", isActive: true, authType: "apikey" }] }),
    "/api/provider-nodes": () => jsonResponse({ nodes: [] }),
    "/api/settings": () => jsonResponse({ disabledFreeProviders: [] }),
    "/api/usage/stats": () => jsonResponse(usageStats(12)),
    ...overrides,
  };
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  streams = [];
  vi.stubGlobal("EventSource", class {
    constructor(url) { this.url = url; this.close = vi.fn(); streams.push(this); }
  });
  fetchMock = vi.fn(async (url, options) => {
    const key = Object.keys(routes).find((candidate) => String(url).startsWith(candidate));
    if (!key) throw new Error(`Unexpected request: ${url}`);
    const result = await routes[key](String(url), options);
    if (result instanceof Error) throw result;
    return result;
  });
  vi.stubGlobal("fetch", fetchMock);
  installRoutes();
});

afterEach(async () => {
  await act(async () => root.render(null));
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const render = async (props = {}) => {
  await act(async () => { root.render(React.createElement(ReviewUsageStats, { hidePeriodSelector: true, ...props })); });
};
const total = () => container.querySelector('[aria-label="Usage total"]')?.textContent;
const alertText = () => container.querySelector('[role="alert"]')?.textContent ?? "";
const topology = () => JSON.parse(container.querySelector("[data-topology]").dataset.topology);
const callsFor = (prefix) => fetchMock.mock.calls.filter(([url]) => String(url).startsWith(prefix));
const retryButton = () => [...container.querySelectorAll("button")].find((button) => button.textContent === "Retry usage");

describe("review usage statistics JSON reads", () => {
  it("reads statistics, connections and nodes as bare JSON GETs and leaves the stream to EventSource", async () => {
    await render({ period: "7d" });

    expect(total()).toBe("12");
    // The connection leads the catalog; the no-auth free providers follow it.
    expect(topology()[0]).toBe("Review account");

    const stats = callsFor("/api/usage/stats");
    expect(stats).toHaveLength(1);
    expect(stats[0][0]).toBe("/api/usage/stats?period=7d");
    // The reads stay bodyless GETs: the shared client adds no default headers.
    expect(Object.keys(stats[0][1])).toEqual(["signal"]);
    expect(Object.keys(callsFor("/api/providers")[0][1])).toEqual(["signal"]);
    expect(Object.keys(callsFor("/api/provider-nodes")[0][1])).toEqual(["signal"]);

    // The settings read still belongs to the store (shared cache and revision guard).
    const settings = callsFor("/api/settings");
    expect(settings).toHaveLength(1);
    expect(settings[0][1].cache).toBe("no-store");

    // The live stream is not a JSON read and stays on EventSource.
    expect(callsFor("/api/usage/stream")).toHaveLength(0);
    expect(streams[0].url).toBe("/api/usage/stream?period=7d");
  });

  it("keeps the fixed wording and the loaded snapshot when the statistics response is not OK", async () => {
    await render({ period: "7d" });
    expect(total()).toBe("12");

    let failure;
    installRoutes({ "/api/usage/stats": () => { failure = jsonResponse({ error: "private detail" }, 503); return failure; } });
    await render({ period: "30d" });

    expect(alertText()).toBe("Usage statistics could not be refreshed. Last received usage remains visible.Retry usage");
    expect(container.textContent).not.toContain("private detail");
    expect(total()).toBe("12");
    // A failed response body is never parsed.
    expect(failure.bodyUsed).toBe(false);
  });

  it("treats malformed, null, empty and rejected statistics bodies as failures instead of empty results", async () => {
    await render({ period: "7d" });
    expect(total()).toBe("12");

    const failures = [
      () => textResponse("<html>", 200),
      () => jsonResponse(null),
      () => emptyResponse(204),
      () => emptyResponse(205),
      () => new TypeError("Network down"),
    ];
    for (const [index, failure] of failures.entries()) {
      installRoutes({ "/api/usage/stats": failure });
      await render({ period: "30d", resetNonce: index + 1 });
      expect(alertText()).toContain("Usage statistics could not be refreshed.");
      expect(total()).toBe("12");
    }
  });

  it("keeps the connection catalog on an optional read failure and drops it on a malformed body", async () => {
    let failure;
    installRoutes({ "/api/provider-nodes": () => { failure = jsonResponse({ error: "nodes unavailable" }, 503); return failure; } });
    await render({ period: "7d" });

    // An HTTP failure in one optional read leaves the other reads in place.
    expect(topology()[0]).toBe("Review account");
    expect(container.textContent).not.toContain("nodes unavailable");
    expect(failure.bodyUsed).toBe(false);

    // A malformed body is a read failure, not an empty catalog.
    await act(async () => root.render(null));
    installRoutes({ "/api/providers": () => textResponse("<html>", 200) });
    await render({ period: "7d" });
    expect(topology()).toEqual([]);
    expect(total()).toBe("12");
  });

  it("aborts a superseded statistics read and ignores its late response", async () => {
    let resolveStale;
    installRoutes({
      "/api/usage/stats": (url) => (url.includes("period=30d")
        ? jsonResponse(usageStats(30))
        : new Promise((resolve) => { resolveStale = resolve; })),
    });
    await render({ period: "7d" });

    const stale = callsFor("/api/usage/stats")[0];
    await render({ period: "30d" });
    expect(stale[1].signal.aborted).toBe(true);
    expect(total()).toBe("30");

    // A late answer from the cancelled read neither replaces the totals nor reports a failure.
    await act(async () => resolveStale(jsonResponse(usageStats(1))));
    expect(total()).toBe("30");
    expect(alertText()).toBe("");
  });

  it("retries the selected period, clears the failure and stops the loading state", async () => {
    installRoutes({ "/api/usage/stats": () => jsonResponse({ error: "unavailable" }, 503) });
    await render({ period: "7d" });

    expect(alertText()).toContain("Usage statistics could not be refreshed.");
    expect(total()).toBeUndefined();
    expect(container.textContent).toContain("Failed to load usage statistics.");
    expect(container.textContent).not.toContain("Loading usage statistics");

    installRoutes({ "/api/usage/stats": () => jsonResponse(usageStats(21)) });
    await act(async () => retryButton().click());

    expect(callsFor("/api/usage/stats").at(-1)[0]).toBe("/api/usage/stats?period=7d");
    expect(total()).toBe("21");
    expect(alertText()).toBe("");
  });
});
