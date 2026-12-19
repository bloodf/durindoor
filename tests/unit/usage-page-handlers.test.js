// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { USAGE_PERIOD_OPTIONS } from "@/lib/usagePeriods.js";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push, replace: vi.fn() }),
}));
// The topology is browser-only; totals, date controls and the reset dialog are real.
vi.mock("next/dynamic", () => ({ default: () => () => null }));
import UsagePage from "@/app/(dashboard)/dashboard/usage/page.js";

const stats = (totalRequests, totalPromptTokens) => ({
  totalRequests, totalPromptTokens, totalCompletionTokens: 0, totalCachedTokens: 0, totalCost: 0,
  byModel: {}, byProvider: {}, byAccount: {}, byApiKey: {}, byEndpoint: {},
  pending: { byModel: {}, byAccount: {}, byKey: {} },
  activeRequests: [], activeSessions: [], recentRequests: [],
});
const response = (body) => ({ ok: true, json: async () => body });
let root;
let host;
const click = async (element) => act(async () => { element.click(); });
const button = (scope, label) => [...scope.querySelectorAll("button")].find((node) => node.textContent.trim().endsWith(label));
const setDate = async (input, value) => act(async () => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
const displayedNumber = (value) => [...host.querySelectorAll("span")].some((node) =>
  node.childElementCount === 0 && node.textContent.trim() === new Intl.NumberFormat().format(value)
);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("EventSource", class { close() {} });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("usage setup", () => {
  it("shows a setup path only on a confirmed empty first visit, then restores reports on traffic", async () => {
    let stream;
    vi.stubGlobal("EventSource", class {
      constructor() { stream = this; }
      close() {}
    });
    const bodies = {
      "/api/usage/stats": stats(0, 0),
      "/api/providers": { connections: [] },
      "/api/provider-nodes": { nodes: [] },
      "/api/settings": { disabledFreeProviders: [] },
      "/api/usage/chart": [],
      "/api/usage/combos": { rows: [], modelBreakdown: [], unattributed: { requests: 0 } },
      "/api/keys": { keys: [] },
      "/api/keys/usage": { usage: {} },
      "/api/monitoring": { runtime: {}, activity: {}, health: [] },
    };
    const fetch = vi.fn(async (path) => response(bodies[path.split("?")[0]]));
    vi.stubGlobal("fetch", fetch);
    await act(async () => root.render(React.createElement(UsagePage)));
    expect(host.querySelector('a[href="/dashboard/providers"]').textContent).toContain("Connect a provider");
    expect(host.querySelector('a[href="/dashboard/playground"]')).toBeTruthy();
    expect(host.querySelector('[data-widget-id="breakdown"]').hidden).toBe(true);
    expect(host.textContent).not.toContain("No attributed combo usage");
    expect(fetch.mock.calls.filter(([path]) => path === "/api/providers")).toHaveLength(1);
    expect(fetch.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
    await act(async () => stream.onmessage({ data: JSON.stringify(stats(1, 22)) }));
    expect(host.querySelector('a[href="/dashboard/providers"]')).toBeNull();
    expect(host.querySelector('[data-widget-id="breakdown"]').hidden).toBe(false);
  });
});

describe("usage reset", () => {
  it("refetches and renders real totals after reset while preserving a selected custom range", async () => {
    let reset = false;
    let resolveRefreshed;
    const statsRequests = [];
    const fetch = vi.fn((input, options = {}) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/usage/stats") {
        statsRequests.push(url);
        if (reset) return new Promise((resolve) => { resolveRefreshed = resolve; });
        return Promise.resolve(response(stats(137, 983)));
      }
      if (url.pathname === "/api/usage/reset" && options.method === "POST") {
        reset = true;
        return Promise.resolve(response({ success: true }));
      }
      const bodies = {
        "/api/providers": { connections: [] },
        "/api/provider-nodes": { nodes: [] },
        "/api/settings": { disabledFreeProviders: [] },
        "/api/usage/chart": [],
        "/api/usage/combos": { rows: [], modelBreakdown: [] },
        "/api/keys": { keys: [] },
        "/api/keys/usage": { usage: {} },
        "/api/monitoring": { runtime: {}, activity: {}, health: [] },
      };
      if (!Object.hasOwn(bodies, url.pathname)) throw new Error(`Unexpected request: ${url.pathname}`);
      return Promise.resolve(response(bodies[url.pathname]));
    });
    vi.stubGlobal("fetch", fetch);
    await act(async () => root.render(React.createElement(UsagePage)));
    expect(displayedNumber(137)).toBe(true);
    expect(displayedNumber(983)).toBe(true);

    const range = host.querySelector('[role="group"][aria-label="Date range"]');
    expect(statsRequests[0].search).toBe("?period=today");
    expect(button(host, "Overview")).toBeTruthy();
    await click(button(host, "Logs"));
    expect(push).toHaveBeenCalledWith("/dashboard/usage?tab=logs", { scroll: false });
    await click(button(range, "24h"));
    expect(statsRequests.at(-1).search).toBe("?period=24h");
    const calendarButton = range.querySelector('button[aria-haspopup="dialog"]');
    await click(calendarButton);
    const preview = [...range.parentElement.querySelectorAll('input[type="date"]')].map((input) => input.value);
    expect(preview[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(preview[0] < preview[1]).toBe(true);
    await click(button(range.parentElement.querySelector('[role="dialog"]'), "Apply"));
    expect(Object.fromEntries(statsRequests.at(-1).searchParams)).toEqual({ period: "24h", startDate: preview[0], endDate: preview[1] });
    expect(calendarButton.getAttribute("aria-pressed")).toBe("true");
    await click(button(range, USAGE_PERIOD_OPTIONS.find((option) => option.value === "7d").label));
    expect(statsRequests.at(-1).search).toBe("?period=7d");
    const custom = range.querySelector('button[aria-haspopup="dialog"]');
    await click(custom);
    const [from, to] = range.parentElement.querySelectorAll('input[type="date"]');
    await setDate(from, "2026-02-03");
    await setDate(to, "2026-02-09");
    await click(button(range.parentElement.querySelector('[role="dialog"]'), "Apply"));
    expect(custom.getAttribute("aria-pressed")).toBe("true");
    const selectedQuery = statsRequests.at(-1).search;
    expect(Object.fromEntries(statsRequests.at(-1).searchParams)).toEqual({
      period: "7d", startDate: "2026-02-03", endDate: "2026-02-09",
    });
    const beforeReset = statsRequests.length;

    await click(button(host, "Reset"));
    const dialog = document.body.querySelector("dialog");
    expect(dialog).not.toBeNull();
    expect(dialog.open).toBe(true);
    await click(button(dialog, "Reset"));
    expect(fetch).toHaveBeenCalledWith("/api/usage/reset", expect.objectContaining({ method: "POST", body: JSON.stringify({ period: "all" }) }));
    expect(fetch.mock.calls.find(([url]) => url === "/api/usage/reset")[1].headers).toEqual({ "Content-Type": "application/json" });
    expect(statsRequests).toHaveLength(beforeReset + 1);
    expect(statsRequests.at(-1).search).toBe(selectedQuery);
    expect(document.body.querySelector("dialog")).toBeNull();
    expect(displayedNumber(137)).toBe(true);

    await act(async () => resolveRefreshed(response(stats(41, 127))));
    expect(displayedNumber(41)).toBe(true);
    expect(displayedNumber(127)).toBe(true);
    expect(displayedNumber(137)).toBe(false);
    expect(displayedNumber(983)).toBe(false);
    expect(custom.getAttribute("aria-pressed")).toBe("true");
    await click(custom);
    expect([...range.parentElement.querySelectorAll('input[type="date"]')].map((input) => input.value))
      .toEqual(["2026-02-03", "2026-02-09"]);
  });
});


describe("usage reset failure feedback", () => {
  it.each(["http", "network"])("retains usage after %s failure and allows a successful retry", async (failure) => {
    let settleReset;
    let resetCount = 0;
    let statsCount = 0;
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn((input) => {
      const path = new URL(String(input), "http://localhost").pathname;
      if (path === "/api/usage/reset") {
        resetCount++;
        return new Promise((resolve, reject) => {
          settleReset = (ok) => ok ? resolve(response({ success: true }))
            : failure === "http" ? resolve({ ok: false }) : reject(new Error("Offline"));
        });
      }
      if (path === "/api/usage/stats") {
        statsCount++;
        return Promise.resolve(response(stats(137, 983)));
      }
      const bodies = {
        "/api/providers": { connections: [] }, "/api/provider-nodes": { nodes: [] },
        "/api/settings": { disabledFreeProviders: [] }, "/api/usage/chart": [],
        "/api/monitoring": { runtime: {}, activity: {}, health: [] },
      };
      if (!Object.hasOwn(bodies, path)) throw new Error(`Unexpected request: ${path}`);
      return Promise.resolve(response(bodies[path]));
    }));
    try {
      await act(async () => root.render(React.createElement(UsagePage)));
      await click(button(host, "Reset"));
      const dialog = document.body.querySelector("dialog");
      const beforeReset = statsCount;
      const confirm = button(dialog, "Reset");
      await act(async () => { confirm.click(); confirm.click(); });
      expect(resetCount).toBe(1);
      expect(dialog.querySelector('[role="status"]').textContent).toBe("Resetting usage data…");
      expect(button(dialog, "Cancel").disabled).toBe(true);
      await act(async () => settleReset(false));
      expect(dialog.open).toBe(true);
      expect(dialog.querySelector('[role="alert"]').textContent)
        .toBe("Reset failed. Your displayed usage is unchanged. Try again.");
      expect(statsCount).toBe(beforeReset);
      expect(displayedNumber(137)).toBe(true);
      expect(displayedNumber(983)).toBe(true);
      expect(button(dialog, "Reset").disabled).toBe(false);
      await click(button(dialog, "Reset"));
      expect(dialog.querySelector('[role="alert"]')).toBeNull();
      expect(resetCount).toBe(2);
      await act(async () => settleReset(true));
      expect(document.body.querySelector("dialog")).toBeNull();
      expect(statsCount).toBe(beforeReset + 1);
    } finally {
      consoleError.mockRestore();
    }
  });
});
