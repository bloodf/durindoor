// @vitest-environment happy-dom
/**
 * #2305: the PXPIPE dashboard's stats, logs and health reads go through the
 * shared JSON client (`@/shared/utils/api`). The real component and the real
 * client run here; only the transport (`fetch`) is scripted, so every case
 * pins the wire request, which responses get parsed, and what the user sees
 * for each rejected shape.
 *
 * The status probe is a residual raw read owned by the neighboring
 * `pxpipeStatus.js` module; its wire shape is pinned here so the remaining
 * call stays visible.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PxpipeClient from "@/app/(dashboard)/dashboard/pxpipe/PxpipeClient.js";

vi.mock("recharts", () => {
  const Empty = () => null;
  return Object.fromEntries(["AreaChart", "Area", "XAxis", "YAxis", "CartesianGrid", "Tooltip", "ResponsiveContainer"]
    .map((name) => [name, Empty]));
});

const STATUS = "/api/pxpipe/status";
const STATS = "/api/pxpipe/stats";
const LOGS = "/api/pxpipe/logs?limit=50";
const HEALTH = "/api/pxpipe/health";

/** A response whose `json` is observable, so a test can tell whether a body was read. */
const reply = (status, json) => ({ ok: status >= 200 && status < 300, status, statusText: "", json: vi.fn(json) });
/** A body that is not JSON at all. */
const broken = (status) => () => reply(status, async () => { throw new SyntaxError("Unexpected token <"); });
/** 204/205 carry no body, so a real `json()` rejects. */
const empty = (status) => () => reply(status, async () => { throw new SyntaxError("Unexpected end of JSON input"); });
const serve = (status, value) => () => reply(status, async () => value);
/** A transport failure: the request never produced a response. */
const fails = (error) => () => { throw error; };
/** A request that stays pending until the test resolves it. */
const pending = (controls) => () => new Promise((resolve) => { controls.push(resolve); });

const event = () => ({
  ts: Date.parse("2026-12-04T10:00:00.000Z"),
  provider: "anthropic",
  model: "claude-sonnet-4",
  applied: true,
  reason: "applied",
  tokensBeforeEst: 1000,
  tokensAfterEst: 250,
  tokensSavedEst: 750,
  savedPct: 75,
  imageCount: 2,
  durationMs: 12,
});

const totals = () => ({
  requests: 12,
  compressed: 8,
  bypassed: 4,
  errors: 0,
  tokensBeforeEst: 1000,
  tokensAfterEst: 250,
  tokensSavedEst: 750,
  savedPct: 75,
  imagesGenerated: 2,
  compressionTimeMs: 96,
  avgCompressionMs: 12,
});

const statsPayload = () => ({
  windows: {
    all: totals(),
    today: totals(),
    yesterday: totals(),
    last7d: totals(),
    last30d: totals(),
  },
  timeline: [{ date: "2026-12-04", tokensSavedEst: 750, compressed: 8, requests: 12 }],
  recent: [event()],
});

const statusPayload = () => ({
  installed: true,
  running: true,
  enabled: true,
  version: "1.2.3",
  uptimeMs: 3_600_000,
});

let host, root, script, calls;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  script = {};
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (...args) => {
    const url = String(args[0]);
    calls.push(args);
    const queue = script[url];
    if (!queue || !queue.length) throw new Error(`unexpected fetch ${url}`);
    return queue.shift()();
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  host.remove();
  document.documentElement.removeAttribute("data-ui");
  root = null;
  host = null;
  vi.unstubAllGlobals();
});

const mount = () => act(async () => { root.render(React.createElement(PxpipeClient)); });
const buttonWith = (text) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(text));
const refreshButton = () => buttonWith("Refresh");
const eventsText = () => host.querySelector('pre[aria-label="PXPIPE transform events"]')?.textContent ?? null;
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;
/** The metric value of a summary card, addressed by its label. */
const statValue = (label) => {
  const node = [...host.querySelectorAll("span")].find((item) => item.textContent === label);
  return node?.parentElement?.nextElementSibling?.textContent ?? null;
};
/** The savings row value, addressed by its caption. */
const savingsValue = (label) => {
  const node = [...host.querySelectorAll("p")].find((item) => item.textContent === label);
  return node?.nextElementSibling?.textContent ?? null;
};

describe("PXPIPE dashboard JSON flows", () => {
  it("shows elapsed seconds during the first minute", async () => {
    script[STATUS] = [serve(200, { ...statusPayload(), uptimeMs: 59_999 })];
    script[STATS] = [serve(200, statsPayload())];
    script[LOGS] = [serve(200, { events: [] })];
    script[HEALTH] = [serve(200, { healthy: true, checks: [] })];
    await mount();
    expect(statValue("Uptime")).toBe("59s");
  });

  it("keeps the compact period picker, desktop control and summary in sync", async () => {
    const payload = statsPayload();
    payload.windows.all.requests = 555;
    script[STATUS] = [serve(200, statusPayload())];
    script[STATS] = [serve(200, payload)];
    script[LOGS] = [serve(200, { events: [] })];
    script[HEALTH] = [serve(200, { healthy: true, checks: [] })];
    await mount();
    const picker = host.querySelector('[role="combobox"][aria-label="Savings time window"]');
    expect(picker.textContent).toContain("7 days");
    await act(async () => picker.click());
    const options = [...document.querySelectorAll('[role="listbox"][aria-label="Savings time window"] [role="option"]')];
    expect(options.map((option) => option.firstElementChild.textContent)).toEqual([
      "Today", "Yesterday", "7 days", "30 days", "All time",
    ]);
    await act(async () => options[4].click());
    expect(statValue("Requests")).toBe("555");
    expect(host.querySelector('[role="radio"][aria-checked="true"]').textContent).toBe("All time");
  });

  it("pins the wire requests and renders the loaded payload", async () => {
    script[STATUS] = [serve(200, statusPayload())];
    script[STATS] = [serve(200, statsPayload())];
    script[LOGS] = [serve(200, { events: [event()] })];
    script[HEALTH] = [serve(200, { healthy: true, checks: [] })];
    await mount();

    expect(calls.map(([url]) => url)).toEqual([STATUS, STATS, LOGS, HEALTH]);
    // Residual raw read: the status probe keeps its own transport.
    expect(calls[0]).toEqual([STATUS, { headers: { "Cache-Control": "no-store" } }]);
    // Both panel reads stay a bare single-argument fetch, with no JSON Content-Type.
    expect(calls[1]).toEqual([STATS]);
    expect(calls[2]).toEqual([LOGS]);
    // The health probe stays a bodyless, header-free POST.
    expect(calls[3]).toEqual([HEALTH, { method: "POST" }]);

    // The healthy probe wins over the status label.
    expect(host.textContent).toContain("Healthy");
    expect(statValue("Version")).toBe("v1.2.3");
    expect(statValue("Uptime")).toBe("1h00m");
    expect(statValue("Requests")).toBe("12");
    expect(savingsValue("Original tokens")).toBe("1.0K");
    expect(savingsValue("After PXPIPE")).toBe("250");
    expect(savingsValue("Saved")).toBe("750");
    expect(savingsValue("Reduction")).toBe("75%");
    // The transform events are rendered from the parsed log payload.
    expect(eventsText()).toContain("[2026-12-04T10:00:00.000Z] anthropic/claude-sonnet-4 compressed 2 img, ~750 tokens saved in 12ms");
    expect(alertText()).toBeNull();
  });

  it("keeps a rejected read empty, never reads its error body and shows the fixed label", async () => {
    const statsError = reply(500, async () => ({ error: "stats unavailable" }));
    const logsError = reply(503, async () => ({ error: "logs unavailable" }));
    const healthError = reply(500, async () => ({ error: "health unavailable" }));
    script[STATUS] = [serve(200, statusPayload())];
    script[STATS] = [() => statsError];
    script[LOGS] = [() => logsError];
    script[HEALTH] = [() => healthError];
    await mount();

    // A non-OK read is decided by its status alone: the body is never read.
    expect(statsError.json).not.toHaveBeenCalled();
    expect(logsError.json).not.toHaveBeenCalled();
    expect(healthError.json).not.toHaveBeenCalled();
    // The fixed label is the only feedback a failed panel gives.
    expect(alertText()).toContain("Transform events could not be loaded.");
    expect(eventsText()).toBeNull();
    // The stats panel stays empty instead of showing a zeroed window.
    expect(statValue("Requests")).toBe("—");
    expect(alertText()).toContain("PXPIPE statistics could not be loaded.");
    expect(host.textContent).not.toContain("No savings recorded");
    // The health probe failed, so the status card falls back to the status label.
    expect(host.textContent).not.toContain("Healthy");
    expect(host.textContent).toContain("Running");
  });

  it("never reads a failed health probe body, so a stalled error body cannot block the refresh", async () => {
    // The original probe was `response.ok ? response.json() : null`: a 503 is
    // decided by its status alone. A body that never settles must stay unread.
    const healthError = reply(503, () => new Promise(() => {}));
    script[STATUS] = [serve(200, statusPayload())];
    script[STATS] = [serve(200, statsPayload())];
    script[LOGS] = [serve(200, { events: [event()] })];
    script[HEALTH] = [() => healthError];
    await mount();

    expect(healthError.json).not.toHaveBeenCalled();
    // The allSettled batch completes: the other panels render their payloads.
    expect(statValue("Requests")).toBe("12");
    expect(eventsText()).toContain("anthropic/claude-sonnet-4");
    expect(host.textContent).not.toContain("Healthy");
    expect(host.textContent).toContain("Running");
  });

  it("treats a malformed, empty or null body as an empty panel", async () => {
    script[STATUS] = [serve(200, statusPayload())];
    script[STATS] = [broken(200)];
    script[LOGS] = [empty(204)];
    script[HEALTH] = [serve(200, null)];
    await mount();

    // An unparsable body is not a payload: the panels stay empty.
    expect(statValue("Requests")).toBe("—");
    expect(alertText()).toContain("PXPIPE statistics could not be loaded.");
    expect(host.textContent).not.toContain("No savings recorded");
    // A 204 carries no body, so the log panel stays empty and asks for a retry.
    expect(eventsText()).toBeNull();
    expect(alertText()).toContain("Transform events could not be loaded.");
    // A literal null body is not masked into a default payload.
    expect(host.textContent).not.toContain("Healthy");
    expect(host.textContent).toContain("Running");
  });

  it("parses the health payload strictly, so a malformed body, a 204 and a 205 all resolve the same empty panel", async () => {
    const malformed = reply(200, async () => { throw new SyntaxError("Unexpected token <"); });
    const noContent = reply(204, async () => { throw new SyntaxError("Unexpected end of JSON input"); });
    const resetContent = reply(205, async () => { throw new SyntaxError("Unexpected end of JSON input"); });
    script[STATUS] = [serve(200, statusPayload()), serve(200, statusPayload()), serve(200, statusPayload())];
    script[STATS] = [serve(200, statsPayload()), serve(200, statsPayload()), serve(200, statsPayload())];
    script[LOGS] = [serve(200, { events: [event()] }), serve(200, { events: [event()] }), serve(200, { events: [event()] })];
    script[HEALTH] = [() => malformed, () => noContent, () => resetContent];
    await mount();

    // The OK body is read and parsed strictly, so an unparsable payload is a
    // parse error that the panel absorbs as an empty result.
    expect(malformed.json).toHaveBeenCalled();
    expect(host.textContent).not.toContain("Healthy");
    expect(host.textContent).toContain("Running");

    await act(async () => { refreshButton().click(); });

    // A 204 carries no body, so the probe resolves the same empty panel.
    expect(noContent.json).toHaveBeenCalled();
    expect(host.textContent).not.toContain("Healthy");
    expect(host.textContent).toContain("Running");

    await act(async () => { refreshButton().click(); });

    // A 205 carries no body either, and it resolves the same empty panel.
    expect(resetContent.json).toHaveBeenCalled();
    expect(host.textContent).not.toContain("Healthy");
    expect(host.textContent).toContain("Running");
    expect(calls).toHaveLength(12);
  });

  it("clears a loaded panel when a later refresh fails", async () => {
    script[STATUS] = [serve(200, statusPayload()), serve(200, statusPayload())];
    script[STATS] = [serve(200, statsPayload()), serve(200, statsPayload())];
    script[LOGS] = [serve(200, { events: [event()] }), serve(503, { error: "logs unavailable" })];
    script[HEALTH] = [serve(200, { healthy: true, checks: [] }), serve(200, { healthy: true, checks: [] })];
    await mount();
    expect(eventsText()).toContain("compressed 2 img");
    expect(alertText()).toBeNull();

    await act(async () => { refreshButton().click(); });

    // The failed refresh empties the panel instead of keeping the stale events.
    expect(eventsText()).toBeNull();
    expect(alertText()).toContain("Transform events could not be loaded.");
    expect(host.textContent).not.toContain("compressed 2 img");
    expect(calls).toHaveLength(8);
  });

  it("clears the health payload when a later refresh fails", async () => {
    const healthError = reply(503, async () => ({ error: "health unavailable" }));
    script[STATUS] = [serve(200, statusPayload()), serve(200, statusPayload())];
    script[STATS] = [serve(200, statsPayload()), serve(200, statsPayload())];
    script[LOGS] = [serve(200, { events: [event()] }), serve(200, { events: [event()] })];
    script[HEALTH] = [serve(200, { healthy: true, checks: [] }), () => healthError];
    await mount();
    expect(host.textContent).toContain("Healthy");

    await act(async () => { refreshButton().click(); });

    // The failed probe empties the health panel instead of keeping the stale
    // state, and its error body stays unread.
    expect(healthError.json).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Healthy");
    expect(host.textContent).toContain("Running");
    expect(calls).toHaveLength(8);
  });

  it("releases Refresh with available data and ignores a timed-out log read after recovery", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const controls = [];
    script[STATUS] = [serve(200, statusPayload()), serve(200, statusPayload())];
    script[STATS] = [serve(200, statsPayload()), serve(200, statsPayload())];
    script[LOGS] = [pending(controls), serve(200, { events: [event()] })];
    script[HEALTH] = [serve(200, { healthy: true }), serve(200, { healthy: true })];
    await mount();
    expect(refreshButton().disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(refreshButton().disabled).toBe(false);
    expect(statValue("Requests")).toBe("12");
    expect(statValue("Version")).toBe("v1.2.3");
    expect(host.textContent).toContain("Healthy");
    expect(alertText()).toContain("Transform events could not be loaded.");
    expect(calls).toHaveLength(4);

    await act(async () => refreshButton().click());
    expect(eventsText()).toContain("compressed 2 img");
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => controls[0](serve(200, { events: [] })()));
    expect(eventsText()).toContain("compressed 2 img");
    expect(alertText()).toBeNull();
    expect(calls).toHaveLength(8);
  });

  it("clears the refresh deadline on unmount while a successful body is pending", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    script[STATUS] = [serve(200, statusPayload())];
    script[STATS] = [serve(200, statsPayload())];
    script[LOGS] = [serve(200, { events: [] })];
    script[HEALTH] = [() => reply(200, () => new Promise(() => {}))];
    await mount();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await act(async () => root.render(null));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears loading after a rejected read and allows a retry", async () => {
    const controls = [];
    script[STATUS] = [serve(200, statusPayload()), serve(200, statusPayload())];
    script[STATS] = [serve(200, statsPayload()), serve(200, statsPayload())];
    script[LOGS] = [pending(controls), serve(200, { events: [event()] })];
    script[HEALTH] = [serve(200, { healthy: true, checks: [] }), serve(200, { healthy: true, checks: [] })];
    await mount();

    // The pending read keeps the refresh button in its loading state.
    expect(refreshButton().disabled).toBe(true);
    expect(refreshButton().getAttribute("aria-busy")).toBe("true");

    await act(async () => { controls[0](reply(503, async () => ({ error: "logs unavailable" }))); });

    // The rejected read clears the loading state and empties the panel.
    expect(refreshButton().disabled).toBe(false);
    expect(refreshButton().getAttribute("aria-busy")).toBeNull();
    expect(alertText()).toContain("Transform events could not be loaded.");

    // The panel's own retry re-runs the read.
    await act(async () => { buttonWith("Retry").click(); });
    expect(eventsText()).toContain("compressed 2 img");
    expect(alertText()).toBeNull();
  });

  it("ignores a stale panel after a second mount effect has loaded fresh data", async () => {
    const controls = [];
    script[STATUS] = [serve(200, statusPayload()), serve(200, statusPayload())];
    script[STATS] = [serve(200, statsPayload()), serve(200, statsPayload())];
    script[LOGS] = [pending(controls), serve(200, { events: [event()] })];
    script[HEALTH] = [serve(200, { healthy: true }), serve(200, { healthy: true })];
    await act(async () => {
      root.render(React.createElement(React.StrictMode, null, React.createElement(PxpipeClient)));
    });
    expect(eventsText()).toContain("compressed 2 img");
    await act(async () => { controls[0](reply(503, async () => ({ error: "older snapshot" }))); });
    expect(eventsText()).toContain("compressed 2 img");
    expect(alertText()).toBeNull();
  });

  it("keeps the loaded panel when a read is aborted", async () => {
    script[STATUS] = [serve(200, statusPayload()), serve(200, statusPayload())];
    script[STATS] = [serve(200, statsPayload()), serve(200, statsPayload())];
    script[LOGS] = [serve(200, { events: [event()] }), fails(new DOMException("The operation was aborted.", "AbortError"))];
    script[HEALTH] = [serve(200, { healthy: true, checks: [] }), serve(200, { healthy: true, checks: [] })];
    await mount();
    expect(eventsText()).toContain("compressed 2 img");

    await act(async () => { refreshButton().click(); });

    // An aborted read is not a panel failure: the last good payload stays and
    // no empty result is fabricated.
    expect(eventsText()).toContain("compressed 2 img");
    expect(alertText()).toBeNull();
    expect(refreshButton().disabled).toBe(false);
  });

  it("keeps the loaded health payload when the probe is aborted", async () => {
    script[STATUS] = [serve(200, statusPayload()), serve(200, statusPayload())];
    script[STATS] = [serve(200, statsPayload()), serve(200, statsPayload())];
    script[LOGS] = [serve(200, { events: [event()] }), serve(200, { events: [event()] })];
    script[HEALTH] = [serve(200, { healthy: true, checks: [] }), fails(new DOMException("The operation was aborted.", "AbortError"))];
    await mount();
    expect(host.textContent).toContain("Healthy");

    await act(async () => { refreshButton().click(); });

    // An aborted probe is not a panel failure either: the last good health
    // payload stays and no empty result is fabricated.
    expect(host.textContent).toContain("Healthy");
    expect(refreshButton().disabled).toBe(false);
    expect(calls).toHaveLength(8);
  });

  it("keeps the status probe on its own transport and shows its error", async () => {
    script[STATUS] = [serve(500, { error: "pxpipe is not installed" })];
    script[STATS] = [serve(200, statsPayload())];
    script[LOGS] = [serve(200, { events: [event()] })];
    script[HEALTH] = [serve(200, { healthy: true, checks: [] })];
    await mount();

    // The residual raw read keeps its own transport and no-store probe.
    expect(calls[0]).toEqual([STATUS, { headers: { "Cache-Control": "no-store" } }]);
    expect(host.textContent).toContain("Unavailable");
    expect(host.textContent).toContain("pxpipe is not installed");

    // A status body that is not an object keeps the status card unavailable.
    script[STATUS] = [broken(200)];
    script[STATS] = [serve(200, statsPayload())];
    script[LOGS] = [serve(200, { events: [event()] })];
    script[HEALTH] = [serve(200, { healthy: true, checks: [] })];
    await act(async () => { refreshButton().click(); });
    expect(host.textContent).toContain("PXPIPE status returned invalid JSON");
  });
});

it("keeps incomplete counts unknown, preserves measured zeroes and folds raw events", async () => {
  script[STATUS] = [serve(200, statusPayload())];
  script[STATS] = [serve(200, { windows: { last7d: { compressed: 0, tokensSavedEst: 0 } }, timeline: {}, recent: {} })];
  script[LOGS] = [serve(200, { events: [event()] })];
  script[HEALTH] = [serve(200, { healthy: true })];
  await mount();
  expect(statValue("Requests")).toBe("—");
  expect(statValue("Compressed")).toBe("0");
  expect(savingsValue("Saved")).toBe("0");
  expect(savingsValue("Reduction")).toBe("—");
  expect(host.textContent).not.toContain("undefined");
  expect(host.querySelector("details#logs").open).toBe(false);
  expect(eventsText()).toContain("compressed 2 img");
});
