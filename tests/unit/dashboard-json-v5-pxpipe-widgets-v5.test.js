// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import PxpipeWidgets from "@/shared/ui/v5/dashboards/PxpipeWidgets.jsx";

vi.mock("@/shared/ui/v5/motion/MotionIcon.jsx", () => ({ default: () => null }));
vi.mock("recharts", () => {
  const group = ({ children }) => React.createElement("div", null, children);
  const leaf = () => null;
  return {
    AreaChart: ({ children }) => React.createElement("svg", null, children), Area: leaf, XAxis: leaf, YAxis: leaf, CartesianGrid: leaf,
    Tooltip: leaf, ResponsiveContainer: group, Legend: leaf, BarChart: group,
    Bar: leaf, LineChart: group, Line: leaf,
  };
});

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const STATUS_URL = "/api/pxpipe/status";
const STATS_URL = "/api/pxpipe/stats";
const LOGS_URL = "/api/pxpipe/logs?limit=50";
const HEALTH_URL = "/api/pxpipe/health";

/** Minimal same-origin response double: `json` can be overridden to fail. */
const response = (body, { status = 200, json } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "",
  headers: new Headers(),
  json: json ?? (async () => body),
});

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

const windowPayload = (requests) => ({
  timeline: [], recent: [],
  windows: {
    last7d: {
      requests, compressed: 0, bypassed: 0, tokensBeforeEst: 0, tokensAfterEst: 0,
      tokensSavedEst: 0, savedPct: 0, imagesGenerated: 0, avgCompressionMs: 0, errors: 0,
    },
  },
});

/**
 * Transport double for the widget's own requests.
 *
 * Every request parks on a gate so the test decides when a batch lands, the
 * handler is told which batch it answers (the n-th request of a URL belongs to
 * batch n), and an aborted signal rejects with the abort reason the way a
 * real fetch does.
 */
function createTransport(handlers = {}) {
  const calls = [];
  const gates = new Map();
  const fetchMock = vi.fn((url, options = {}) => new Promise((resolve, reject) => {
    const key = String(url);
    calls.push({ url: key, options });
    const batch = gates.get(key)?.length ?? 0;
    const gate = deferred();
    gates.set(key, [...(gates.get(key) ?? []), gate]);
    const signal = options?.signal;
    const onAbort = () => reject(signal?.reason ?? new DOMException("The operation was aborted.", "AbortError"));
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener?.("abort", onAbort, { once: true });
    gate.promise.then(
      (value) => { signal?.removeEventListener?.("abort", onAbort); resolve(value); },
      (error) => { signal?.removeEventListener?.("abort", onAbort); reject(error); },
    );
  }));
  vi.stubGlobal("fetch", fetchMock);
  return {
    fetchMock,
    callsFor: (url) => calls.filter((call) => call.url === url),
    /** Release one request per URL of the given batch and let React settle. */
    async release(batch = 0) {
      for (const [url, list] of gates) {
        const gate = list[batch];
        const handler = handlers[url];
        if (!gate || !handler) continue;
        gate.resolve(await handler(batch));
      }
      await flush();
    },
  };
}

let root;
let container;

async function flush() {
  await act(async () => {
    for (let i = 0; i < 16; i++) await Promise.resolve();
  });
}

async function render(props = {}) {
  if (!root) {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  }
  await act(async () => root.render(React.createElement(PxpipeWidgets, props)));
  await flush();
}

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
});

describe("PXPIPE dashboard JSON flows", () => {
  it("reads the four PXPIPE resources over the shared JSON client and renders the parsed payloads", async () => {
    const transport = createTransport({
      [STATUS_URL]: () => response({ installed: true, running: true, version: "2.1.0", uptimeMs: 15_300 }),
      [STATS_URL]: () => response({
        timeline: [{ date: "2026-12-01", tokensSavedEst: 600 }],
        recent: [{
          id: "ev-1", ts: "2026-12-01T10:00:00.000Z", provider: "openai", model: "gpt-5",
          applied: true, tokensBeforeEst: 900, tokensAfterEst: 300, tokensSavedEst: 600,
          savedPct: 67, durationMs: 12, imageCount: 2,
        }],
        windows: {
          last7d: {
            requests: 4321, compressed: 21, bypassed: 3, tokensBeforeEst: 900,
            tokensAfterEst: 300, tokensSavedEst: 600, savedPct: 67, imagesGenerated: 4,
            avgCompressionMs: 12, errors: 0,
          },
        },
      }),
      [LOGS_URL]: () => response({ events: [{
        id: "ev-1", ts: "2026-12-01T10:00:00.000Z", provider: "openai", model: "gpt-5",
        applied: true, tokensBeforeEst: 900, tokensAfterEst: 300, tokensSavedEst: 600,
        savedPct: 67, durationMs: 12, imageCount: 2,
      }] }),
      [HEALTH_URL]: () => response({ healthy: true, checks: [] }),
    });
    await render();
    expect(container.textContent).toContain("Loading PXPIPE");

    await transport.release(0);

    // The reads keep their original wire shape: no default JSON content type,
    // no body on the probe, and the query string of the event log.
    const stats = transport.callsFor(STATS_URL)[0];
    expect(Object.keys(stats.options).sort()).toEqual(["signal"]);
    expect(stats.options.headers).toBeUndefined();
    const logs = transport.callsFor(LOGS_URL)[0];
    expect(Object.keys(logs.options).sort()).toEqual(["signal"]);
    expect(logs.options.headers).toBeUndefined();
    const health = transport.callsFor(HEALTH_URL)[0];
    expect(Object.keys(health.options).sort()).toEqual(["method", "signal"]);
    expect(health.options.method).toBe("POST");
    expect(health.options.body).toBeUndefined();
    expect(health.options.headers).toBeUndefined();

    expect(container.textContent).not.toContain("Loading PXPIPE");
    expect(container.textContent).not.toContain("could not be refreshed");
    expect(container.textContent).toContain("4,321");
    expect(container.textContent).toContain("Uptime 15s");
    expect(container.textContent).toContain("Healthy");
    expect(container.textContent).toContain("openai/gpt-5");
    expect(container.textContent).toContain("compressed 2 img");
  });

  it("keeps all five windows and a titled refresh action when savings stands alone", async () => {
    const stats = windowPayload(4);
    stats.windows.today = { ...stats.windows.last7d, tokensSavedEst: 312 };
    const transport = createTransport({
      [STATUS_URL]: () => response({ installed: true }),
      [STATS_URL]: () => response(stats),
      [LOGS_URL]: () => response({ events: [] }),
      [HEALTH_URL]: () => response({ healthy: true }),
    });
    await render({ renderSections: (sections) => sections["pxpipe-savings"] });
    await transport.release();
    expect(container.textContent.match(/body size/g)).toHaveLength(1);
    expect(container.textContent).toContain("Usage for billed tokens");
    const refresh = container.querySelector('button[aria-label="Refresh PXPIPE savings"]');
    expect(refresh.title).toBe("Refresh PXPIPE savings");
    const picker = container.querySelector('button[aria-label="Savings time window"]');
    await act(async () => picker.click());
    const options = [...document.querySelectorAll('[role="option"]')];
    expect(options.map((option) => option.firstElementChild.textContent)).toEqual(["Today", "Yesterday", "7 days", "30 days", "All time"]);
    await act(async () => options[0].click());
    expect(container.textContent).toContain("312");
    expect(transport.callsFor(STATS_URL)).toHaveLength(1);
  });

  it("keeps usable rows and partial counts when optional feeds are malformed", async () => {
    const transport = createTransport({
      [STATUS_URL]: () => response({ running: true }),
      [STATS_URL]: () => response({
        windows: { last7d: { requests: 456 } },
        recent: "invalid",
        timeline: [null, { date: 42 }, { date: "2026-12-01", tokensSavedEst: 15 }],
      }),
      [LOGS_URL]: () => response({ events: [null, { ts: "invalid" }, { model: "valid-row" }] }),
      [HEALTH_URL]: () => response({ healthy: true }),
    });
    await render();
    await transport.release();
    expect(container.textContent).toContain("456");
    expect(container.textContent).toContain("No PXPIPE activity yet");
    expect(container.textContent).toContain("2026-12-01: 15 tokens");
    expect(container.querySelector("pre").textContent).toBe("valid-row skipped");
  });

  it("retains history during a refresh and marks stale rows only after failure", async () => {
    const transport = createTransport({
      [STATUS_URL]: () => response({ running: true }),
      [STATS_URL]: (batch) => batch ? response(null, { status: 503 }) : response({ recent: [{ model: "saved-row" }] }),
      [LOGS_URL]: () => response({ events: {} }),
      [HEALTH_URL]: () => response({ healthy: true }),
    });
    await render({ renderSections: (sections) => sections["pxpipe-history"] });
    await transport.release();
    const refresh = container.querySelector('button[aria-label="Refresh PXPIPE history"]');
    await act(async () => refresh.click());
    expect(refresh.disabled).toBe(true);
    expect(container.textContent).toContain("saved-row");
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await transport.release(1);
    expect(container.querySelector('[role="alert"]').textContent).toContain("retained measurements may be stale");
    expect(container.textContent).toContain("saved-row");
  });

  it("keeps one failure label per resource and never renders the rejected payload", async () => {
    const statsJson = vi.fn(async () => ({ error: "pxpipe offline" }));
    const logsJson = vi.fn(async () => ({ error: "pxpipe offline" }));
    const transport = createTransport({
      [STATUS_URL]: () => response({ installed: true, running: true }),
      [STATS_URL]: () => response(null, { status: 503, json: statsJson }),
      [LOGS_URL]: () => response(null, { status: 503, json: logsJson }),
      [HEALTH_URL]: () => response(null, { status: 503 }),
    });
    await render();
    await transport.release(0);

    expect(container.textContent).toContain("PXPIPE stats could not be refreshed.");
    expect(container.textContent).toContain("PXPIPE events could not be refreshed.");
    expect(container.textContent).toContain("PXPIPE health could not be refreshed.");
    expect(container.textContent).not.toContain("pxpipe offline");
    // A failed resource stays unknown instead of claiming an empty result.
    expect(container.textContent).not.toContain("No estimated savings recorded");
    expect(container.textContent).not.toContain("No transform events yet");
    expect(container.textContent).toContain("Running");
    // A failed read is rejected on its status alone, so the body stays unread.
    expect(statsJson).not.toHaveBeenCalled();
    expect(logsJson).not.toHaveBeenCalled();
  });

  it("never reads a failed health probe body, so a stalled error body cannot block the refresh", async () => {
    // The original probe was `response.ok ? response.json() : null`: a 503 is
    // decided by its status alone. A body that never settles must stay unread.
    const healthJson = vi.fn(() => new Promise(() => {}));
    const transport = createTransport({
      [STATUS_URL]: () => response({ installed: true, running: true }),
      [STATS_URL]: () => response(windowPayload(4321)),
      [LOGS_URL]: () => response({ events: [] }),
      [HEALTH_URL]: () => response(null, { status: 503, json: healthJson }),
    });
    await render();
    await transport.release(0);

    expect(healthJson).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("Loading PXPIPE");
    expect(container.textContent).toContain("4,321");
    expect(container.textContent).toContain("PXPIPE health could not be refreshed.");
    expect(container.textContent).not.toContain("PXPIPE stats could not be refreshed.");
  });

  it("treats malformed, null and empty bodies as refresh failures instead of empty successes", async () => {
    const transport = createTransport({
      [STATUS_URL]: () => response({ installed: true, running: true }),
      [STATS_URL]: () => response(null, { json: async () => { throw new SyntaxError("Unexpected token"); } }),
      [LOGS_URL]: () => response(null, { json: async () => null }),
      [HEALTH_URL]: () => response(null, { status: 204, json: async () => null }),
    });
    await render();
    await transport.release(0);

    expect(container.textContent).toContain("PXPIPE stats could not be refreshed.");
    expect(container.textContent).toContain("PXPIPE events could not be refreshed.");
    expect(container.textContent).toContain("PXPIPE health could not be refreshed.");
    expect(container.textContent).not.toContain("No estimated savings recorded");
    expect(container.textContent).not.toContain("No transform events yet");
  });

  it("treats a malformed OK health payload as a failed probe instead of an empty success", async () => {
    // The probe parses an OK payload strictly, so a malformed body rejects and
    // the existing catch resolves the same empty health panel.
    const transport = createTransport({
      [STATUS_URL]: () => response({ installed: true, running: true }),
      [STATS_URL]: () => response(windowPayload(4321)),
      [LOGS_URL]: () => response({ events: [] }),
      [HEALTH_URL]: () => response(null, { json: async () => { throw new SyntaxError("Unexpected token"); } }),
    });
    await render();
    await transport.release(0);

    expect(container.textContent).toContain("PXPIPE health could not be refreshed.");
    expect(container.textContent).not.toContain("Healthy");
    // One broken probe is not an outage: the other resources still render.
    expect(container.textContent).toContain("4,321");
    expect(container.textContent).not.toContain("PXPIPE stats could not be refreshed.");
  });

  it("keeps a literal null health payload null instead of an empty success", async () => {
    const transport = createTransport({
      [STATUS_URL]: () => response({ installed: true, running: true }),
      [STATS_URL]: () => response(windowPayload(4321)),
      [LOGS_URL]: () => response({ events: [] }),
      [HEALTH_URL]: () => response(null, { json: async () => null }),
    });
    await render();
    await transport.release(0);

    // A literal null stays null, so the read counts as failed instead of
    // becoming a truthy empty success.
    expect(container.textContent).toContain("PXPIPE health could not be refreshed.");
    expect(container.textContent).not.toContain("Healthy");
    expect(container.textContent).not.toContain("PXPIPE stats could not be refreshed.");
  });

  it("parses empty 204 and 205 health answers strictly, on the first read and after a refresh", async () => {
    // 204 and 205 are OK answers without a body: the probe still parses them,
    // so an empty body fails exactly like a malformed one.
    const healthJson = vi.fn(async () => { throw new SyntaxError("Unexpected end of JSON input"); });
    const transport = createTransport({
      [STATUS_URL]: () => response({ installed: true, running: true }),
      [STATS_URL]: () => response(windowPayload(4321)),
      [LOGS_URL]: () => response({ events: [] }),
      [HEALTH_URL]: (batch) => response(null, { status: batch === 0 ? 204 : 205, json: healthJson }),
    });
    await render();
    await transport.release(0);

    expect(healthJson).toHaveBeenCalled();
    expect(container.textContent).toContain("PXPIPE health could not be refreshed.");
    expect(container.textContent).not.toContain("Healthy");

    // A refresh repeats the same contract with the other empty status.
    const refresh = container.querySelector('button[aria-label="Refresh PXPIPE status"]');
    expect(refresh).toBeTruthy();
    await act(async () => refresh.click());
    await flush();
    await transport.release(1);

    expect(healthJson).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("PXPIPE health could not be refreshed.");
    expect(container.textContent).not.toContain("Healthy");
  });

  it("recovers a failed resource on retry and clears its failure label", async () => {
    let healthFailing = true;
    const transport = createTransport({
      [STATUS_URL]: () => response({ installed: true, running: true }),
      [STATS_URL]: () => response(windowPayload(10)),
      [LOGS_URL]: () => response({ events: [] }),
      [HEALTH_URL]: () => response({ healthy: true, checks: [] }, { status: healthFailing ? 503 : 200 }),
    });
    await render();
    await transport.release(0);
    expect(container.textContent).toContain("PXPIPE health could not be refreshed.");
    expect(container.textContent).not.toContain("Healthy");

    healthFailing = false;
    const retry = [...container.querySelectorAll("button")]
      .find((button) => button.textContent.includes("Retry PXPIPE status"));
    expect(retry).toBeTruthy();
    await act(async () => retry.click());
    await flush();
    await transport.release(1);

    expect(container.textContent).not.toContain("could not be refreshed");
    expect(container.textContent).toContain("Healthy");
  });

  it("drops a cancelled batch instead of reporting a false outage or stale records", async () => {
    const transport = createTransport({
      [STATUS_URL]: (batch) => response({ installed: true, running: true, version: batch === 0 ? "stale-1" : "fresh-2" }),
      [STATS_URL]: (batch) => response(windowPayload(batch === 0 ? 9999 : 4321)),
      [LOGS_URL]: () => response({ events: [] }),
      [HEALTH_URL]: () => response({ healthy: true, checks: [] }),
    });
    await render();
    const firstSignal = transport.callsFor(STATS_URL)[0].options.signal;
    expect(firstSignal.aborted).toBe(false);
    // The probe carries the exact batch signal, so one abort cancels every read.
    const healthSignal = transport.callsFor(HEALTH_URL)[0].options.signal;
    expect(healthSignal).toBe(firstSignal);
    expect(healthSignal.aborted).toBe(false);

    // Disabling the widget cancels the in-flight batch.
    await render({ enabled: false });
    expect(firstSignal.aborted).toBe(true);
    expect(healthSignal.aborted).toBe(true);
    await transport.release(0);

    // The cancelled batch neither reports an outage nor lands its records.
    await render({ enabled: true });
    expect(container.textContent).toContain("Loading PXPIPE");
    expect(container.textContent).not.toContain("could not be refreshed");

    await transport.release(1);
    expect(container.textContent).toContain("4,321");
    expect(container.textContent).not.toContain("9,999");
    expect(container.textContent).toContain("vfresh-2");
    expect(container.textContent).not.toContain("vstale-1");
  });
});
