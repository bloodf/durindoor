// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import MonitoringWidgets from "@/app/(dashboard)/dashboard/usage/components/MonitoringWidgets.jsx";

vi.mock("@/i18n/runtime", () => ({ translate: (value) => value }));
let root;
let host;
const payload = { version: "4.11.0", latencyMs: 12, runtime: { activeDetail: [{ provider: "openai", model: "gpt-5", account: "Primary", count: 2 }] }, activity: { today: { requests: 321 } }, health: [{ id: "openai", name: "OpenAI", requests: 321, errors: 2, successRate: 99.4 }] };
const mount = async () => act(async () => root.render(React.createElement(MonitoringWidgets)));
const click = async (label) => act(async () => [...host.querySelectorAll("button")].find((node) => node.textContent.trim().endsWith(label)).click());
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { if (root) await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("monitoring widgets", () => {
  it("shows in-flight requests and recorded health, refreshes every 15 seconds and stops when paused", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => payload }); vi.stubGlobal("fetch", fetch);
    await mount();
    expect(fetch).toHaveBeenCalledWith("/api/monitoring", { cache: "no-store", signal: expect.any(AbortSignal) });
    expect(host.textContent).toContain("openai · gpt-5 · Primary");
    expect(host.textContent).toContain("99.4%");
    expect(host.textContent).toContain("321");
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(fetch).toHaveBeenCalledTimes(2);
    await click("Live");
    const pausedCalls = fetch.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(fetch).toHaveBeenCalledTimes(pausedCalls);
    await click("Refresh");
    expect(fetch).toHaveBeenCalledTimes(pausedCalls + 1);
    await act(async () => root.unmount()); root = null;
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(fetch).toHaveBeenCalledTimes(pausedCalls + 1);
  });

  it("reports a failed request and recovers on manual refresh", async () => {
    const json = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: false, status: 503, json }).mockResolvedValue({ ok: true, json: async () => payload }));
    await mount();
    expect(host.querySelector('[role="alert"]').textContent).toContain("HTTP 503");
    expect(json).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Online");
    await click("Refresh");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).toContain("Online");
  });

  it("reports malformed JSON and invalid snapshots", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => { throw new SyntaxError("Bad JSON"); } })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ runtime: {} }) }));
    await mount();
    expect(host.querySelector('[role="alert"]').textContent).toContain("Bad JSON");
    await click("Refresh");
    expect(host.querySelector('[role="alert"]').textContent).toContain("Invalid monitoring snapshot");
  });

  it.each([204, 205])("surfaces the original JSON parser error for an empty %i response", async (status) => {
    const parseError = new SyntaxError(`Unexpected end of JSON input (${status})`);
    const json = vi.fn(async () => { throw parseError; });
    const fetch = vi.fn().mockResolvedValueOnce({ ok: true, status, statusText: "", json }).mockResolvedValue({ ok: true, status: 200, json: async () => payload });
    vi.stubGlobal("fetch", fetch);
    await mount();
    expect(json).toHaveBeenCalledTimes(1);
    const alert = host.querySelector('[role="alert"]').textContent;
    expect(alert).toContain(parseError.message);
    expect(alert).not.toContain("Invalid monitoring snapshot");
    expect(alert).not.toContain("HTTP");
    expect(host.textContent).not.toContain("Online");
    await click("Refresh");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).toContain("Online");
  });

  it("treats a JSON null body as an invalid snapshot", async () => {
    const json = vi.fn(async () => null);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json }));
    await mount();
    expect(json).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="alert"]').textContent).toContain("Invalid monitoring snapshot");
    expect(host.textContent).toContain("No measurements received.");
  });

  it("keeps the HTTP status, last snapshot and bare request options across refreshes", async () => {
    const errorJson = vi.fn();
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => payload })
      .mockResolvedValueOnce({ ok: false, status: 500, statusText: "Server Error", json: errorJson });
    vi.stubGlobal("fetch", fetch);
    await mount();
    await click("Refresh");
    const alert = host.querySelector('[role="alert"]').textContent;
    expect(alert).toContain("HTTP 500");
    expect(alert).not.toContain("Server Error");
    expect(alert).toContain("Last received measurements remain visible and may be stale.");
    expect(host.textContent).toContain("openai · gpt-5 · Primary");
    expect(errorJson).not.toHaveBeenCalled();
    const [first, second] = fetch.mock.calls;
    expect(second).toEqual(["/api/monitoring", { cache: "no-store", signal: expect.any(AbortSignal) }]);
    expect(Object.keys(second[1]).sort()).toEqual(["cache", "signal"]);
    expect(first[1].signal.aborted).toBe(true);
    expect(second[1].signal).not.toBe(first[1].signal);
    expect(second[1].signal.aborted).toBe(false);
  });

  it("does not surface an error when an empty response's parse is aborted by unmount", async () => {
    let rejectJson;
    const json = vi.fn(() => new Promise((_, reject) => { rejectJson = reject; }));
    const fetch = vi.fn().mockResolvedValue({ ok: true, status: 204, json });
    vi.stubGlobal("fetch", fetch);
    await mount();
    expect(json).toHaveBeenCalledTimes(1);
    const { signal } = fetch.mock.calls[0][1];
    await act(async () => root.unmount()); root = null;
    expect(signal.aborted).toBe(true);
    await act(async () => rejectJson(new SyntaxError("Unexpected end of JSON input")));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(host.textContent).toBe("");
  });

  it("ignores a late response after navigation", async () => {
    let resolve;
    const pending = new Promise((done) => { resolve = done; });
    const fetch = vi.fn(() => pending); vi.stubGlobal("fetch", fetch);
    await mount();
    const signal = fetch.mock.calls[0][1].signal;
    await act(async () => root.unmount()); root = null;
    expect(signal.aborted).toBe(true);
    await act(async () => resolve({ ok: true, json: async () => payload }));
    expect(host.textContent).toBe("");
  });
});
