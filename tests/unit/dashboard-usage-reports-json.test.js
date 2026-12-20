// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ComboUsageReport from "@/app/(dashboard)/dashboard/combos/components/ComboUsageReport.jsx";
import UsageChart from "@/app/(dashboard)/dashboard/usage/components/UsageChart.js";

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
  document.documentElement.dataset.ui = "v5";
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); delete document.documentElement.dataset.ui; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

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
  for (const [index, failure] of [response({}, 500), invalid(), response({ invalid: true }), response(null, 204), response(series({ invalid: true }))].entries()) {
    result = failure; await render(UsageChart, { period: "a b", refreshKey: index + 1 });
    expect(host.querySelector('[role="alert"]').textContent).toContain("Showing the last loaded chart data.");
    expect(host.textContent).toContain("Initial interval");
  }
  result = response(series("Retry interval"));
  await act(async () => [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Retry chart")).click());
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.textContent).toContain("Retry interval");
});

it("only omits empty overview reports and keeps direct requests and load failures visible", async () => {
  const props = { period: "today", hideWhenEmpty: true, connections: [] };
  fetchMock.mockResolvedValueOnce(response({ rows: [], unattributed: { requests: 0 } }));
  await render(ComboUsageReport, props);
  expect(host.textContent).toBe("");
  fetchMock.mockResolvedValueOnce(response({ rows: [], unattributed: { requests: 1, cost: 0.002 } }));
  await render(ComboUsageReport, { ...props, resetNonce: 1 });
  expect(host.textContent).toContain("Not attributed to a combo");
  expect(host.textContent).toContain("$0.0020");
  for (const [index, invalid] of [{ rows: [null] }, { rows: [], modelBreakdown: [null] }, { rows: [{ comboName: {} }] }].entries()) {
    fetchMock.mockResolvedValueOnce(response(invalid));
    await render(ComboUsageReport, { ...props, resetNonce: index + 2 });
    expect(host.querySelector('[role="alert"]').textContent).toBe("Invalid combo usage report.");
    expect(host.textContent).toContain("$0.0020");
  }
  expect(fetchMock.mock.calls.some(([path]) => path === "/api/providers")).toBe(false);
});

it("keeps model attribution distinct when a combo was renamed or a connection was absent", async () => {
  const first = { comboId: "1:2", comboName: "Initial", connectionId: "3" };
  const renamed = { ...first, comboName: "Today" };
  const missing = { comboId: "1:2", comboName: "Today" };
  const unknown = { ...missing, connectionId: null };
  const rows = [first, renamed, missing, unknown];
  fetchMock.mockResolvedValue(response({
    rows,
    modelBreakdown: rows.map((row, index) => ({ ...row, model: `model-${index}`, provider: "test" })),
  }));
  await render(ComboUsageReport, { period: "all", connections: [] });
  const rendered = [...host.querySelectorAll("tbody tr")];
  expect(rendered).toHaveLength(4);
  rendered.forEach((row, index) => expect(row.textContent.match(/model-\d/g)).toEqual([`model-${index}`]));
});

it("does not present an earlier period as the new chart while loading or after failure", async () => {
  let resolve;
  fetchMock.mockResolvedValueOnce(response(series("Yesterday")))
    .mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  await render(UsageChart, { period: "24h" });
  expect(host.textContent).toContain("Yesterday");
  await render(UsageChart, { period: "7d" });
  expect(host.textContent).not.toContain("Yesterday");
  await settle(() => resolve(response({}, 503)));
  expect(host.querySelector('[role="alert"]').textContent).toContain("Unable to load usage chart.");
  expect(host.textContent).not.toContain("Yesterday");
  expect(host.textContent).not.toContain("Showing the last loaded chart data.");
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
  expect(host.textContent).not.toContain("Loading attribution boundary…");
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

it("retains a valid report through malformed rows and retries the selected period", async () => {
  comboFetch(() => response(combo("Loaded boundary")));
  await render(ComboUsageReport, { period: "7d" });
  comboFetch(() => response({ rows: { unexpected: true } }));
  await render(ComboUsageReport, { period: "30d" });
  expect(alertText()).toBe("Invalid combo usage report.");
  expect(host.textContent).toContain("Loaded boundary");
  comboFetch(() => response(combo("Latest boundary")));
  await settle(() => [...host.querySelectorAll("button")].find((button) => button.textContent.includes("Retry report")).click());
  expect(alertText()).toBeUndefined();
  expect(host.textContent).toContain("Latest boundary");
  expect(reportCalls().at(-1)[0]).toBe("/api/usage/combos?period=30d");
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

it("ignores late chart results and failures from superseded requests", async () => {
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
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(console.error).not.toHaveBeenCalled();
});
