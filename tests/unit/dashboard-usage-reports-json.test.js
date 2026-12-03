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
