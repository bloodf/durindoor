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
afterEach(async () => { if (root) await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("monitoring widgets", () => {
  it.each([
    ["sqlite", "SQLite"], ["postgres", "PostgreSQL"], [undefined, "—"], ["unsupported", "—"],
  ])("only displays local file metrics for confirmed SQLite (engine %s)", async (dbEngine, label) => {
    const runtime = { ...payload.runtime, dbEngine, dbPath: "/private/data.sqlite", dbSizeLabel: "42 MB" };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...payload, runtime }) }));
    await mount();
    const fields = Object.fromEntries([...host.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling.textContent]));
    expect(fields.Type).toBe(label);
    expect(fields.Storage).toBe(dbEngine === "sqlite" ? "42 MB" : label);
    expect(fields.File).toBe(dbEngine === "sqlite" ? "data.sqlite" : undefined);
    expect(host.textContent).not.toContain("/private");
    expect(host.textContent).not.toContain("unsupported");
  });

  it("keeps one provider row with labeled compact metrics and the full last-used time", async () => {
    const lastUsed = "2026-12-14T12:34:56Z";
    const health = [{ ...payload.health[0], lastUsed }];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...payload, health }) }));
    await mount();
    expect(host.querySelectorAll("table")).toHaveLength(1);
    expect(host.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(host.querySelector('th[scope="row"]').textContent).toBe("OpenAI");
    const cells = [...host.querySelectorAll("tbody td")];
    expect(cells.map((cell) => cell.querySelector('[aria-hidden="true"]').textContent)).toEqual(
      [...host.querySelectorAll('th[scope="col"]')].slice(1).map((header) => header.textContent)
    );
    expect(cells.map((cell) => cell.lastChild.textContent)).toEqual(["321", "2", "99.4%", new Date(lastUsed).toLocaleString()]);
    expect(host.textContent).toContain("12 ms");
    expect(host.querySelector("details").textContent).toContain("Updated");
    expect(host.querySelectorAll("button")).toHaveLength(2);
  });

  it("retains usable list rows and substitutes missing measurements for malformed fields", async () => {
    const runtime = { activeDetail: [null, { provider: {}, model: "model-a", account: [], count: 2 }] };
    const health = [null, { id: "example", name: {}, requests: 0, errors: {}, successRate: [], lastUsed: "bad" }];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...payload, runtime, health }) }));
    await mount();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector("li").textContent).toContain("model-a");
    expect(host.querySelector("tbody th").textContent).toBe("example");
    expect([...host.querySelectorAll("tbody td")].map((cell) => cell.lastChild.textContent)).toEqual(["0", "—", "—", "—"]);
    expect(host.textContent).not.toMatch(/Invalid Date|NaN|object Object/);
  });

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
    expect(fetch).toHaveBeenCalledTimes(2);
    const pausedCalls = fetch.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(fetch).toHaveBeenCalledTimes(pausedCalls);
    await click("Refresh");
    expect(fetch).toHaveBeenCalledTimes(pausedCalls + 1);
    await act(async () => root.unmount()); root = null;
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(fetch).toHaveBeenCalledTimes(pausedCalls + 1);
  });

  it("does not poll while hidden and cancels a slow read before refreshing on return", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const visibility = async (value) => act(async () => {
      hidden.mockReturnValue(value);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    let resolve;
    const fetch = vi.fn()
      .mockImplementationOnce(() => new Promise((done) => { resolve = done; }))
      .mockResolvedValue({ ok: true, json: async () => payload });
    vi.stubGlobal("fetch", fetch);
    await mount();
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(fetch).not.toHaveBeenCalled();
    await visibility(false);
    expect(host.textContent).not.toContain("No active requests");
    expect(host.textContent).not.toContain("No provider activity");
    await click("Refresh");
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(fetch).toHaveBeenCalledTimes(1);
    await visibility(true);
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    await visibility(false);
    expect(fetch).toHaveBeenCalledTimes(2);
    await act(async () => resolve({ ok: true, json: async () => ({ ...payload, health: [] }) }));
    expect(host.textContent).toContain("99.4%");
    await visibility(true);
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(fetch).toHaveBeenCalledTimes(2);
    await visibility(false);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("pauses an in-flight read, permits a manual read and resumes once", async () => {
    let resolve;
    const fetch = vi.fn()
      .mockImplementationOnce(() => new Promise((done) => { resolve = done; }))
      .mockResolvedValue({ ok: true, json: async () => payload });
    vi.stubGlobal("fetch", fetch);
    await mount();
    await click("Live");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    await click("Refresh");
    await act(async () => resolve({ ok: false, status: 503 }));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).toContain("99.4%");
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(fetch).toHaveBeenCalledTimes(2);
    await click("Paused");
    expect(fetch).toHaveBeenCalledTimes(3);
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("only shows empty lists for measured inactivity, including zero requests", async () => {
    const empty = { runtime: { activeDetail: [] }, activity: { today: { requests: 0 } }, health: [] };
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...empty, activity: { today: null } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...empty, health: null }) })
      .mockResolvedValueOnce({ ok: true, json: async () => empty }));
    await mount();
    expect(host.querySelector('[role="alert"]').textContent).toContain("Monitoring activity unavailable");
    expect(host.textContent).not.toContain("No provider activity");
    expect(host.textContent).not.toContain("No active requests");
    await click("Refresh");
    expect(host.querySelector('[role="alert"]').textContent).toContain("Invalid monitoring snapshot");
    await click("Refresh");
    expect(host.textContent).toContain("No provider activity");
    expect(host.textContent).toContain("No active requests");
    expect(host.textContent).toContain("Online");
    const details = host.querySelector("details");
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("No active requests");
    expect(details.textContent).toContain("No provider activity");
    expect(host.querySelector('[aria-label="Recorded provider health"]')).toBeNull();
    fetch.mockResolvedValueOnce({ ok: true, json: async () => payload });
    await click("Refresh");
    expect(details.open).toBe(false);
    expect(host.querySelector('[aria-label="Recorded provider health"] table')).toBeTruthy();
    expect(host.textContent).not.toContain("No active requests");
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
