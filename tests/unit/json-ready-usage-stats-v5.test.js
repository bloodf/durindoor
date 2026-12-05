// @vitest-environment happy-dom
// ReviewUsageStats reads /api/usage/stats through the real shared client; only
// fetch (the transport), the live stream and presentation children are synthetic.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/OverviewCards", () => ({ default: ({ stats }) => React.createElement("output", { "aria-label": "Usage stats" }, JSON.stringify(stats)) }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/UsageTable", () => ({ default: () => null, fmt: String, fmtTime: String }));
vi.mock("../../src/shared/ui/v5/usage/ReviewUsageChart.jsx", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/RequestsPanel", () => ({ default: () => null }));
import ReviewUsageStats from "../../src/shared/ui/v5/usage/ReviewUsageStats.jsx";

const LABEL = "Usage statistics could not be refreshed.";
const RANGE = { customRange: { startDate: "2026-09-01T00:00:00+02:00", endDate: "2026-09-30 23:59&x=1" }, isCustomRange: true };

let container, root, streams, statsCalls, respond;

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** A real Response whose json() is observable. */
function reply(body, init = {}) {
  const response = new Response(body, { status: 200, ...init });
  vi.spyOn(response, "json");
  return response;
}
const stats = (totalRequests, extra = {}) => reply(JSON.stringify({ totalRequests, ...extra }));

/** An OK response whose body stays under the test's control. */
function pendingBody() {
  const body = deferred();
  return { body, response: { ok: true, status: 200, json: vi.fn(() => body.promise) } };
}

const render = async (props = {}) => {
  await act(async () => root.render(React.createElement(ReviewUsageStats, { period: "today", hidePeriodSelector: true, ...props })));
};
const settle = async (callback = () => {}) => {
  await act(async () => { await callback(); await new Promise((resolve) => setTimeout(resolve, 0)); });
};
const shown = () => {
  const node = container.querySelector('[aria-label="Usage stats"]');
  return node ? JSON.parse(node.textContent) : null;
};
const alertText = () => container.querySelector('[role="alert"] p')?.textContent ?? null;
const emit = (stream, data) => settle(() => stream.onmessage({ data: JSON.stringify(data) }));
const retry = () => settle(() => [...container.querySelectorAll("button")].find((button) => button.textContent === "Retry usage").click());

beforeEach(() => {
  streams = [];
  statsCalls = [];
  respond = () => stats(1);
  vi.stubGlobal("EventSource", class {
    constructor(url) { this.url = url; this.close = vi.fn(); streams.push(this); }
  });
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (!String(url).startsWith("/api/usage/stats")) return reply(JSON.stringify({ connections: [], nodes: [], disabledFreeProviders: [] }));
    statsCalls.push({ url, init });
    return respond();
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("usage stats through the shared client", () => {
  it("sends a bare signal-only read and renders the parsed body", async () => {
    const response = stats(12, { byModel: {} });
    respond = () => response;
    await render();
    await settle();

    expect(statsCalls).toHaveLength(1);
    expect(statsCalls[0].url).toBe("/api/usage/stats?period=today");
    expect(Object.keys(statsCalls[0].init)).toEqual(["signal"]);
    expect(statsCalls[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(statsCalls[0].init.signal.aborted).toBe(false);
    expect(response.json).toHaveBeenCalledOnce();
    expect(shown()).toEqual({ totalRequests: 12, byModel: {} });
    expect(alertText()).toBeNull();
  });

  it("encodes the period and both custom range bounds", async () => {
    await render({ period: "7d&y=2", ...RANGE });

    expect(statsCalls[0].url).toBe("/api/usage/stats?period=7d%26y%3D2&startDate=2026-09-01T00%3A00%3A00%2B02%3A00&endDate=2026-09-30%2023%3A59%26x%3D1");
  });

  it("sends no range parameters when only one bound is set", async () => {
    await render({ period: "7d", customRange: { startDate: "2026-09-01", endDate: "" } });

    expect(statsCalls[0].url).toBe("/api/usage/stats?period=7d");
  });

  it("keeps the loading state while the body is pending, then commits it", async () => {
    const { body, response } = pendingBody();
    respond = () => response;
    await render();
    await settle();

    expect(response.json).toHaveBeenCalledOnce();
    expect(shown()).toBeNull();
    expect(container.textContent).toContain("Loading usage statistics");
    expect(alertText()).toBeNull();

    await settle(() => body.resolve({ totalRequests: 5 }));
    expect(shown()).toEqual({ totalRequests: 5 });
    expect(container.textContent).not.toContain("Loading usage statistics");
  });

  it.each([401, 404, 500, 503])("labels HTTP %i generically without reading its body", async (status) => {
    await render();
    const response = reply(JSON.stringify({ error: "server detail", totalRequests: 99 }), { status, statusText: "Upstream Text" });
    respond = () => response;
    await render({ period: "7d" });
    await settle();

    expect(response.json).not.toHaveBeenCalled();
    expect(response.bodyUsed).toBe(false);
    expect(alertText()).toBe(`${LABEL} Last received usage remains visible.`);
    expect(container.textContent).not.toContain("server detail");
    expect(container.textContent).not.toContain("Upstream Text");
    expect(container.textContent).not.toContain("Updating");
    expect(shown()).toEqual({ totalRequests: 1 });
  });

  it("does not wait for a body that never ends on a rejected response", async () => {
    const json = vi.fn(() => new Promise(() => {}));
    respond = () => ({ ok: false, status: 502, json });
    await render();
    await settle();

    expect(json).not.toHaveBeenCalled();
    expect(alertText()).toBe(LABEL);
    expect(container.textContent).toContain("Failed to load usage statistics.");
  });

  it.each([
    ["malformed JSON", "{broken", 200],
    ["a non-JSON page", "<html></html>", 200],
    ["an empty 200", "", 200],
    ["JSON null", "null", 200],
    ["JSON false", "false", 200],
    ["JSON zero", "0", 200],
    ["a 204", null, 204],
    ["a 205", null, 205],
  ])("treats %s as a failed refresh and keeps the last snapshot", async (_name, body, status) => {
    await render();
    const response = reply(body, { status });
    respond = () => response;
    await render({ period: "7d" });
    await settle();

    expect(response.json).toHaveBeenCalledOnce();
    expect(alertText()).toBe(`${LABEL} Last received usage remains visible.`);
    expect(shown()).toEqual({ totalRequests: 1 });
    expect(container.textContent).toContain("Showing previous Today usage.");
    expect(container.textContent).not.toContain("Updating");
  });

  it("labels a transport failure and recovers on retry with the same request", async () => {
    respond = () => { throw new TypeError("offline"); };
    await render();
    await settle();
    expect(alertText()).toBe(LABEL);
    expect(container.textContent).not.toContain("offline");

    respond = () => stats(3);
    await retry();
    expect(statsCalls.map((call) => call.url)).toEqual(["/api/usage/stats?period=today", "/api/usage/stats?period=today"]);
    expect(Object.keys(statsCalls[1].init)).toEqual(["signal"]);
    expect(shown()).toEqual({ totalRequests: 3 });
    expect(alertText()).toBeNull();
  });

  it.each(["fetch", "body"])("stays silent when the %s rejects with AbortError on a live signal", async (stage) => {
    const abort = () => Promise.reject(new DOMException("stopped", "AbortError"));
    respond = stage === "fetch" ? abort : () => ({ ok: true, status: 200, json: abort });
    await render();
    await settle();

    expect(statsCalls[0].init.signal.aborted).toBe(false);
    expect(alertText()).toBeNull();
    expect(container.textContent).not.toContain("Loading usage statistics");
  });

  it("aborts a superseded request and ignores its late headers while the next one is pending", async () => {
    const first = deferred();
    const second = deferred();
    respond = () => first.promise;
    await render();
    respond = () => second.promise;
    await render({ period: "7d" });

    expect(statsCalls[0].init.signal.aborted).toBe(true);
    expect(statsCalls[1].init.signal.aborted).toBe(false);

    const late = stats(99);
    await settle(() => first.resolve(late));
    expect(late.json).not.toHaveBeenCalled();
    expect(shown()).toBeNull();
    expect(alertText()).toBeNull();

    await settle(() => second.resolve(stats(7)));
    expect(shown()).toEqual({ totalRequests: 7 });
  });

  it.each(["resolves", "rejects"])("ignores a superseded body that %s late", async (outcome) => {
    const { body, response } = pendingBody();
    respond = () => response;
    await render();
    await settle();
    const next = deferred();
    respond = () => next.promise;
    await render({ period: "7d" });

    await settle(() => outcome === "resolves" ? body.resolve({ totalRequests: 99 }) : body.reject(new SyntaxError("late")));
    expect(shown()).toBeNull();
    expect(alertText()).toBeNull();

    await settle(() => next.resolve(stats(7)));
    expect(shown()).toEqual({ totalRequests: 7 });
    expect(alertText()).toBeNull();
  });

  it("aborts the pending request on unmount", async () => {
    respond = () => new Promise(() => {});
    await render();
    await act(async () => root.render(null));

    expect(statsCalls[0].init.signal.aborted).toBe(true);
  });

  it("sends no stats request while disabled", async () => {
    await render({ enabled: false });
    await settle();

    expect(fetch).not.toHaveBeenCalled();
  });

  it("lets a preset live snapshot supersede the pending read", async () => {
    const pending = deferred();
    respond = () => pending.promise;
    await render();
    await emit(streams[0], { totalRequests: 40 });

    expect(statsCalls[0].init.signal.aborted).toBe(true);
    await settle(() => pending.resolve(stats(2)));
    expect(shown()).toEqual({ totalRequests: 40 });
    expect(alertText()).toBeNull();
  });

  it("merges earlier live fields over custom-range REST totals", async () => {
    const pending = deferred();
    respond = () => pending.promise;
    await render({ period: "7d", ...RANGE });
    await emit(streams[0], { totalRequests: 999, activeRequests: [{ id: "live" }], errorProvider: "live-provider" });

    expect(statsCalls[0].init.signal.aborted).toBe(false);
    expect(shown()).toBeNull();

    await settle(() => pending.resolve(stats(12, { activeRequests: [], errorProvider: "rest-provider" })));
    expect(shown()).toEqual({ totalRequests: 12, activeRequests: [{ id: "live" }], errorProvider: "live-provider" });
  });
});
