// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ComboUsageReport from "@/app/(dashboard)/dashboard/combos/components/ComboUsageReport.jsx";
import UsageChart from "@/app/(dashboard)/dashboard/usage/components/UsageChart.js";

const mode = vi.hoisted(() => ({ v5: true }));
vi.mock("@/shared/ui/v5/production/uiVersion.js", () => ({ useUiV5: () => mode.v5 }));
vi.mock("@/i18n/runtime", () => ({ translate: (text) => text }));
vi.mock("recharts", () => {
  const Empty = () => null;
  return Object.fromEntries(["AreaChart", "Area", "XAxis", "YAxis", "CartesianGrid", "Tooltip", "ResponsiveContainer"].map((name) => [name, Empty]));
});
let root, host, fetchMock;
const response = (body, status = 200) => ({ ok: status < 400, status, json: vi.fn(async () => body) });
const invalid = () => ({ ok: true, status: 200, json: vi.fn(async () => { throw new SyntaxError("Invalid JSON report"); }) });
const combo = (boundary) => ({ boundary, rows: [], modelBreakdown: [] });
const series = (label) => [{ label, tokens: 123, cost: 0.2 }];
const render = async (Component, props = {}) => act(async () => root.render(React.createElement(Component, props)));
const settle = async (fn) => act(async () => { fn(); });
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  mode.v5 = true;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("mounts combo report with filters, bare headers, strict JSON and status errors, then refreshes", async () => {
  let result = response(combo("First boundary"));
  fetchMock.mockImplementation((url) => Promise.resolve(url === "/api/providers" ? response({ connections: [] }) : result));
  const props = { period: "custom", customRange: { startDate: "2026-01-01", endDate: "2026-01-03" } };
  await render(ComboUsageReport, props);
  expect(host.textContent).toContain("First boundary");
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe("/api/usage/combos?period=custom&startDate=2026-01-01&endDate=2026-01-03");
  expect(Object.keys(options)).toEqual(["signal"]);
  result = response({ error: "Do not display" }, 503);
  await render(ComboUsageReport, { ...props, resetNonce: 1 });
  expect(host.querySelector('[role="alert"]').textContent).toBe("Combo usage request failed: 503");
  expect(result.json).not.toHaveBeenCalled();
  result = invalid(); await render(ComboUsageReport, { ...props, resetNonce: 2 });
  expect(host.querySelector('[role="alert"]').textContent).toBe("Invalid JSON report");
  result = response(combo("Refreshed boundary")); await render(ComboUsageReport, { ...props, resetNonce: 3 });
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.textContent).toContain("Refreshed boundary");
});

it("aborts combo navigation and ignores a late successful response", async () => {
  let resolve;
  fetchMock.mockImplementation((url) => url === "/api/providers" ? Promise.resolve(response({ connections: [] })) : new Promise((done) => { resolve = done; }));
  await render(ComboUsageReport, { period: "7d" });
  const oldResolve = resolve, signal = fetchMock.mock.calls[0][1].signal;
  await render(ComboUsageReport, { period: "30d" });
  expect(signal.aborted).toBe(true);
  await settle(() => resolve(response(combo("Current boundary"))));
  await settle(() => oldResolve(response(combo("Stale boundary"))));
  expect(host.textContent).toContain("Current boundary");
  expect(host.textContent).not.toContain("Stale boundary");
});

it("keeps v5 chart data through HTTP, parse and schema failures and retries", async () => {
  let result = response(series("Initial interval"));
  fetchMock.mockImplementation(() => Promise.resolve(result));
  await render(UsageChart, { period: "a b" });
  expect(fetchMock.mock.calls[0][0]).toContain("period=a%20b&tz=");
  expect(Object.keys(fetchMock.mock.calls[0][1])).toEqual(["signal"]);
  expect(host.textContent).toContain("Initial interval");
  for (const [index, failure] of [response({}, 500), invalid(), response({ invalid: true }), response(null, 204)].entries()) {
    result = failure; await render(UsageChart, { period: "a b", refreshKey: index + 1 });
    expect(host.querySelector('[role="alert"]').textContent).toContain("Showing the last loaded chart data.");
    expect(host.textContent).toContain("Initial interval");
  }
  result = response(series("Retry interval"));
  await act(async () => [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Retry chart")).click());
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.textContent).toContain("Retry interval");
});

it("preserves legacy silent HTTP errors and logs strict parse failures", async () => {
  mode.v5 = false;
  const failure = response({}, 502);
  fetchMock.mockResolvedValue(failure);
  await render(UsageChart);
  expect(failure.json).not.toHaveBeenCalled();
  expect(console.error).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')).toBeNull();
  fetchMock.mockResolvedValue(invalid()); await render(UsageChart, { refreshKey: 1 });
  expect(console.error).toHaveBeenCalledWith("Failed to fetch chart data:", expect.any(SyntaxError));
});

it("aborts chart refresh and protects the latest intent from late results", async () => {
  const pending = [];
  fetchMock.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
  await render(UsageChart, { period: "7d" });
  const signal = fetchMock.mock.calls[0][1].signal;
  await render(UsageChart, { period: "30d", refreshKey: 1 });
  expect(signal.aborted).toBe(true);
  await settle(() => pending[1](response(series("Latest interval"))));
  await settle(() => pending[0](response(series("Obsolete interval"))));
  expect(host.textContent).toContain("Latest interval");
  expect(host.textContent).not.toContain("Obsolete interval");
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it("keeps empty 204/205 report responses as parse failures in specialized callers", async () => {
  const empty = (status) => ({ ok: true, status, json: vi.fn(async () => { throw new SyntaxError("Unexpected end of JSON input"); }) });
  for (const status of [204, 205]) {
    const result = empty(status);
    fetchMock.mockImplementation((url) => Promise.resolve(url === "/api/providers" ? response({ connections: [] }) : result));
    await render(ComboUsageReport, { period: "7d", resetNonce: status });
    expect(host.querySelector('[role="alert"]').textContent).toBe("Unexpected end of JSON input");
    expect(result.json).toHaveBeenCalledOnce();
  }
  mode.v5 = false;
  for (const status of [204, 205]) {
    const result = empty(status);
    fetchMock.mockResolvedValue(result);
    await render(UsageChart, { refreshKey: status });
    expect(result.json).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("No data for this period");
    expect(console.error).toHaveBeenCalledWith("Failed to fetch chart data:", expect.any(SyntaxError));
  }
});

// The cases below use real Response objects so empty bodies and parsing behave as in a browser.
const jsonText = (text, status = 200) => new Response(text, { status });
const emptyResponse = (status) => new Response(null, { status });
const deferredFetch = () => {
  const pending = [];
  fetchMock.mockImplementation((url) => url === "/api/providers"
    ? Promise.resolve(response({ connections: [] }))
    : new Promise((resolve, reject) => pending.push({ resolve, reject })));
  return pending;
};
const comboFetch = (result) => fetchMock.mockImplementation(async (url) => url === "/api/providers" ? response({ connections: [] }) : result());
const reportCalls = () => fetchMock.mock.calls.filter(([url]) => url !== "/api/providers");
const alertText = () => host.querySelector('[role="alert"]')?.textContent;

it("clears the combo report on literal JSON null without raising an error", async () => {
  comboFetch(() => jsonText(JSON.stringify(combo("Loaded boundary"))));
  await render(ComboUsageReport, { period: "7d" });
  expect(host.textContent).toContain("Loaded boundary");
  comboFetch(() => jsonText("null"));
  await render(ComboUsageReport, { period: "7d", resetNonce: 1 });
  expect(host.textContent).not.toContain("Loaded boundary");
  expect(host.textContent).toContain("Loading attribution boundary…");
  expect(host.textContent).toContain("No attributed combo usage in this range");
  expect(alertText()).toBeUndefined();
});

it("keeps the combo report through empty, status and network failures without retrying", async () => {
  comboFetch(() => jsonText(JSON.stringify(combo("Kept boundary"))));
  await render(ComboUsageReport, { period: "7d" });
  const failures = [
    [() => emptyResponse(204), /JSON/],
    [() => emptyResponse(205), /JSON/],
    [() => jsonText("<html>", 404), /^Combo usage request failed: 404$/],
    [() => jsonText('{"error":"private detail"}', 500), /^Combo usage request failed: 500$/],
    [() => { throw new TypeError("Network down"); }, /^Network down$/],
  ];
  for (const [index, [result, message]] of failures.entries()) {
    comboFetch(result);
    await render(ComboUsageReport, { period: "7d", resetNonce: index + 1 });
    expect(alertText()).toMatch(message);
    expect(host.textContent).toContain("Kept boundary");
    expect(reportCalls()).toHaveLength(1 + index + 1);
  }
});

it("ignores late combo failures from aborted requests and after unmount", async () => {
  const pending = deferredFetch();
  await render(ComboUsageReport, { period: "7d" });
  await render(ComboUsageReport, { period: "30d" });
  await render(ComboUsageReport, { period: "24h" });
  await settle(() => pending[2].resolve(response(combo("Latest boundary"))));
  await settle(() => pending[0].resolve(jsonText("{}", 503)));
  await settle(() => pending[1].reject(new DOMException("Aborted", "AbortError")));
  expect(host.textContent).toContain("Latest boundary");
  expect(alertText()).toBeUndefined();
  await render(ComboUsageReport, { period: "all" });
  const signal = reportCalls().at(-1)[1].signal;
  await act(async () => root.render(null));
  expect(signal.aborted).toBe(true);
  await settle(() => pending[3].resolve(response(combo("Unmounted boundary"))));
  expect(console.error).not.toHaveBeenCalled();
});

it("keeps legacy chart data through status and empty responses with a bare single request", async () => {
  mode.v5 = false;
  fetchMock.mockResolvedValue(jsonText(JSON.stringify(series("Legacy interval"))));
  await render(UsageChart, { period: "a b" });
  expect(fetchMock.mock.calls[0][0]).toContain("/api/usage/chart?period=a%20b&tz=");
  expect(Object.keys(fetchMock.mock.calls[0][1])).toEqual(["signal"]);
  expect(host.textContent).toContain("Legacy interval");
  fetchMock.mockResolvedValue(jsonText("<html>", 500));
  await render(UsageChart, { period: "a b", refreshKey: 1 });
  expect(console.error).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Legacy interval");
  expect(host.textContent).not.toContain("Loading…");
  for (const [index, status] of [204, 205].entries()) {
    fetchMock.mockResolvedValue(emptyResponse(status));
    await render(UsageChart, { period: "a b", refreshKey: index + 2 });
    expect(console.error).toHaveBeenLastCalledWith("Failed to fetch chart data:", expect.objectContaining({ name: "SyntaxError" }));
    expect(host.textContent).toContain("Legacy interval");
  }
  const offline = new TypeError("Network down");
  fetchMock.mockRejectedValue(offline);
  await render(UsageChart, { period: "a b", refreshKey: 4 });
  expect(console.error).toHaveBeenLastCalledWith("Failed to fetch chart data:", offline);
  expect(host.textContent).toContain("Legacy interval");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(5);
});

// Pins prior behavior: legacy never validated the shape, so a literal null reaches render.
it("passes literal JSON null into legacy chart state unchanged", async () => {
  mode.v5 = false;
  const caught = vi.fn();
  class Boundary extends React.Component {
    state = { failed: false };
    static getDerivedStateFromError() { return { failed: true }; }
    componentDidCatch(error) { caught(error); }
    render() { return this.state.failed ? "Chart crashed" : this.props.children; }
  }
  fetchMock.mockResolvedValue(jsonText("null"));
  await act(async () => root.render(React.createElement(Boundary, null, React.createElement(UsageChart))));
  expect(host.textContent).toBe("Chart crashed");
  expect(caught).toHaveBeenCalledWith(expect.any(TypeError));
});

it("ignores late legacy chart results and failures from superseded requests", async () => {
  mode.v5 = false;
  const pending = deferredFetch();
  await render(UsageChart, { period: "24h" });
  await render(UsageChart, { period: "7d" });
  await render(UsageChart, { period: "30d" });
  await render(UsageChart, { period: "60d" });
  expect(reportCalls().map(([, options]) => options.signal.aborted)).toEqual([true, true, true, false]);
  await settle(() => pending[3].resolve(response(series("Current interval"))));
  await settle(() => pending[0].resolve(response(series("Superseded interval"))));
  await settle(() => pending[1].resolve(emptyResponse(204)));
  await settle(() => pending[2].reject(new TypeError("Superseded failure")));
  expect(host.textContent).toContain("Current interval");
  expect(host.textContent).not.toContain("Superseded interval");
  expect(console.error).not.toHaveBeenCalled();
});
