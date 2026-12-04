// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import UsageStats from "@/shared/components/UsageStats.js";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn() }),
}));
// The only dynamic import is the topology; expose the provider list it receives.
vi.mock("next/dynamic", () => ({
  default: () => ({ providers }) => React.createElement("div", { "data-providers": JSON.stringify(providers) }),
}));
vi.mock("@/app/(dashboard)/dashboard/usage/components/OverviewCards", () => ({
  default: ({ stats }) => React.createElement("div", { "data-total": stats.totalRequests }),
}));
vi.mock("@/app/(dashboard)/dashboard/usage/components/UsageTable", () => ({ default: () => null, fmt: String, fmtTime: String }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/UsageChart", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/RequestsPanel", () => ({ default: () => null }));

class FakeEventSource {
  close() {}
}

const INITIAL_FAILURE = "Failed to load usage statistics.";
const REFRESH_FAILURE = "Usage statistics could not be refreshed. Last received usage remains visible.";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const malformed = () => new Response("<html>not json", { status: 200 });
const empty = (status) => new Response(null, { status });
/** A rejected status whose body must never be read. */
const httpError = (status = 500) => ({ ok: false, status, statusText: "Server Error", json: vi.fn(async () => ({ error: "server-secret" })) });
const usage = (totalRequests) => ({
  totalRequests, totalCost: 0,
  byProvider: {}, byModel: {}, byAccount: {}, byApiKey: {}, byEndpoint: {},
  pending: { byModel: {}, byAccount: {} }, activeRequests: [], activeSessions: [], recentRequests: [],
});

let host, root, routes, fetchMock;

const pathOf = (url) => String(url).split("?")[0];
const callsTo = (path) => fetchMock.mock.calls.filter(([url]) => pathOf(url) === path);
const render = (props = {}) => act(async () => root.render(React.createElement(UsageStats, { period: "7d", hidePeriodSelector: true, ...props })));
const mount = async (props) => {
  root = createRoot(host);
  await render(props);
};
const unmount = () => act(async () => {
  root?.unmount();
  root = null;
});
const total = () => host.querySelector("[data-total]")?.getAttribute("data-total");
const alertText = () => host.querySelector('[role="alert"] p')?.textContent;
const providers = () => JSON.parse(host.querySelector("[data-providers]").getAttribute("data-providers"));
const providerIds = () => providers().map((entry) => entry.provider);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  routes = {
    "/api/providers": () => json({ connections: [{ provider: "openai-compatible-test", isActive: true }] }),
    "/api/provider-nodes": () => json({ nodes: [{ id: "openai-compatible-test", name: "Test node" }] }),
    "/api/settings": () => json({ disabledFreeProviders: [] }),
    "/api/usage/stats": () => json(usage(7)),
  };
  fetchMock = vi.fn(async (url) => routes[pathOf(url)]());
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.spyOn(console, "error").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
});

afterEach(async () => {
  await unmount();
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("UsageStats JSON reads", () => {
  it("sends bare GETs and combines provider, node, settings and usage JSON", async () => {
    await mount();

    for (const path of ["/api/providers", "/api/provider-nodes", "/api/usage/stats"]) {
      expect(callsTo(path)).toHaveLength(1);
      const [, options] = callsTo(path)[0];
      expect(Object.keys(options)).toEqual(["signal"]);
      expect(options.signal).toBeInstanceOf(AbortSignal);
    }
    expect(callsTo("/api/usage/stats")[0][0]).toBe("/api/usage/stats?period=7d");
    expect(total()).toBe("7");
    expect(providers()[0]).toMatchObject({ provider: "openai-compatible-test", nodeName: "Test node" });
    expect(providerIds()).toContain("opencode");
  });

  it("still applies the settings store result to the provider list", async () => {
    routes["/api/settings"] = () => json({ disabledFreeProviders: ["opencode"] });
    await mount();

    expect(providerIds()).toContain("openai-compatible-test");
    expect(providerIds()).not.toContain("opencode");
  });

  it("blanks only the source that failed over HTTP, without reading its body", async () => {
    const failedProviders = httpError(403);
    routes["/api/providers"] = () => failedProviders;
    await mount();
    expect(providerIds()).toContain("opencode");
    expect(providerIds()).not.toContain("openai-compatible-test");
    expect(failedProviders.json).not.toHaveBeenCalled();
    await unmount();

    const failedNodes = httpError(500);
    routes["/api/providers"] = () => json({ connections: [{ provider: "openai-compatible-test" }] });
    routes["/api/provider-nodes"] = () => failedNodes;
    await mount();
    expect(providers()[0]).toMatchObject({ provider: "openai-compatible-test", nodeName: null });
    expect(failedNodes.json).not.toHaveBeenCalled();
  });

  it("accepts a successful JSON null provider payload as no connections", async () => {
    routes["/api/providers"] = () => json(null);
    await mount();

    expect(providerIds()).toContain("opencode");
    expect(providerIds()).not.toContain("openai-compatible-test");
  });

  it.each([
    ["malformed JSON", () => malformed()],
    ["an empty 204", () => empty(204)],
    ["an empty 205", () => empty(205)],
    ["a network failure", () => { throw new TypeError("offline"); }],
  ])("publishes no partial provider list after %s", async (_label, failure) => {
    for (const path of ["/api/providers", "/api/provider-nodes"]) {
      const original = routes[path];
      routes[path] = failure;
      await mount();
      expect(total()).toBe("7");
      expect(providers()).toEqual([]);
      await unmount();
      routes[path] = original;
    }
  });

  it.each([
    ["an HTTP error", () => httpError(500)],
    ["malformed JSON", () => malformed()],
    ["JSON null", () => json(null)],
    ["an empty 204", () => empty(204)],
    ["an empty 205", () => empty(205)],
    ["a network failure", () => { throw new TypeError("offline"); }],
  ])("shows the fixed error for %s, then recovers on retry", async (_label, failure) => {
    let response;
    routes["/api/usage/stats"] = () => (response = failure());
    await mount();

    expect(alertText()).toBe(INITIAL_FAILURE);
    expect(total()).toBeUndefined();
    expect(host.textContent).not.toContain("Loading usage statistics");
    expect(host.textContent).not.toContain("server-secret");
    if (response && !response.ok) expect(response.json).not.toHaveBeenCalled();

    routes["/api/usage/stats"] = () => json(usage(11));
    await act(async () => host.querySelector('[role="alert"] button').click());
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(total()).toBe("11");
  });

  it("keeps the last usage visible when a later refresh is rejected or malformed", async () => {
    await mount();
    for (const [index, failure] of [() => httpError(502), () => malformed()].entries()) {
      routes["/api/usage/stats"] = failure;
      await render({ resetNonce: index + 1 });
      expect(alertText()).toBe(REFRESH_FAILURE);
      expect(total()).toBe("7");
    }
  });

  it("aborts a superseded usage read and never parses its late response", async () => {
    let resolveStale;
    routes["/api/usage/stats"] = () => new Promise((resolve) => { resolveStale = resolve; });
    await mount();
    expect(host.textContent).toContain("Loading usage statistics");
    const staleSignal = callsTo("/api/usage/stats")[0][1].signal;

    routes["/api/usage/stats"] = () => json(usage(30));
    await render({ period: "30d" });
    expect(staleSignal.aborted).toBe(true);
    expect(total()).toBe("30");

    const late = { ok: true, status: 200, json: vi.fn(async () => usage(1)) };
    await act(async () => resolveStale(late));
    expect(late.json).not.toHaveBeenCalled();
    expect(total()).toBe("30");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("aborts every pending read on unmount without parsing or logging", async () => {
    const pending = [];
    const hold = () => new Promise((resolve) => pending.push(resolve));
    for (const path of ["/api/providers", "/api/provider-nodes", "/api/usage/stats"]) routes[path] = hold;
    await mount();
    const signals = fetchMock.mock.calls.filter(([url]) => pathOf(url) !== "/api/settings").map(([, options]) => options.signal);
    expect(signals).toHaveLength(3);

    await unmount();
    expect(signals.every((signal) => signal.aborted)).toBe(true);

    const late = pending.map(() => ({ ok: true, status: 200, json: vi.fn(async () => ({})) }));
    await act(async () => pending.forEach((resolve, index) => resolve(late[index])));
    for (const response of late) expect(response.json).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });
});
