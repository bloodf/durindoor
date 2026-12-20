// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("recharts", () => ({
  AreaChart: ({ children }) => React.createElement("svg", null, children), Area: () => null, XAxis: () => null, YAxis: () => null,
  CartesianGrid: () => null, Tooltip: () => null, ResponsiveContainer: ({ children }) => React.createElement("div", null, children),
}));

import SaverWidgets from "@/shared/ui/v5/dashboards/SaverWidgets.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const STATUS_URL = "/api/headroom/status";
const STREAM_URL = "/api/token-saver/stream?period=30d";
const DIAGNOSTIC = {
  code: "NOT_INSTALLED",
  summary: "Headroom is not installed in the managed venv or on PATH",
  detail: "No headroom binary found in the managed venv or on PATH",
  fixes: [{ label: "Install headroom-ai with the proxy, code, and ml extras", command: "POST /api/headroom/extras" }],
};

let host, root, streams, fetchMock, bodyReads;

class FakeStream {
  constructor(url) { this.url = url; this.close = vi.fn(); streams.push(this); }
}

/** A 2xx status body the client must parse. */
const okBody = (payload) => ({
  ok: true, status: 200, statusText: "OK",
  json: async () => { bodyReads.push("ok"); return payload; },
});
/** A 2xx body that is not JSON at all. */
const malformedBody = () => ({
  ok: true, status: 200, statusText: "OK",
  json: async () => { bodyReads.push("malformed"); throw new SyntaxError("Unexpected end of JSON input"); },
});
/** A 2xx body with no content, as a 204 answer carries. */
const emptyBody = () => ({
  ok: true, status: 204, statusText: "No Content",
  json: async () => { bodyReads.push("empty"); throw new SyntaxError("Unexpected end of JSON input"); },
});
/** A failed answer that still carries a diagnostic payload. */
const failedBody = (status = 500, statusText = "Internal Server Error") => ({
  ok: false, status, statusText,
  json: async () => { bodyReads.push("error-body"); return { ok: false, diagnostic: DIAGNOSTIC, error: DIAGNOSTIC.summary }; },
});

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  streams = []; bodyReads = [];
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  fetchMock = vi.fn(async () => okBody({ ok: false, diagnostic: DIAGNOSTIC }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeStream);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals(); vi.restoreAllMocks();
});

async function render(props = {}) {
  await act(async () => { root.render(React.createElement(SaverWidgets, { enabled: true, ...props })); });
  await act(async () => {});
}
/** The setup diagnostic card is the only alert rendered as a section. */
const card = () => host.querySelector("section[role='alert']");
const button = (label) => [...host.querySelectorAll("button")].find((item) => item.textContent.includes(label));

describe("Token Saver Headroom setup read", () => {
  it("sends the original status request without a method or a JSON content type", async () => {
    await render();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(STATUS_URL);
    expect(init.method).toBeUndefined();
    expect(init.headers).toEqual({ "Cache-Control": "no-store" });
    expect(init.headers["Content-Type"]).toBeUndefined();
    expect(init.signal).toBeTruthy();
    expect(init.signal.aborted).toBe(false);
  });

  it("renders the setup diagnostic a successful status response reports", async () => {
    await render();
    expect(card()).toBeTruthy();
    expect(card().textContent).toContain("Headroom is not installed");
    expect(card().textContent).toContain(DIAGNOSTIC.detail);
  });

  it("shows no diagnostic for a status payload that reports no failure", async () => {
    fetchMock.mockImplementation(async () => okBody({ installed: true, running: true, localUrl: true, diagnostic: null }));
    await render();
    expect(card()).toBeNull();
  });

  it("clears the diagnostic on an HTTP failure and never reads the failed body", async () => {
    await render();
    expect(card()).toBeTruthy();
    await render({ enabled: false });
    fetchMock.mockImplementation(async () => failedBody(500));
    await render({ enabled: true });
    expect(card()).toBeNull();
    expect(bodyReads).not.toContain("error-body");
  });

  it("keeps the diagnostic when the response body is malformed or empty", async () => {
    await render();
    expect(card()).toBeTruthy();
    await render({ enabled: false });
    fetchMock.mockImplementation(async () => malformedBody());
    await render({ enabled: true });
    expect(card()).toBeTruthy();
    await render({ enabled: false });
    fetchMock.mockImplementation(async () => emptyBody());
    await render({ enabled: true });
    expect(card()).toBeTruthy();
  });

  it("keeps the diagnostic when the request fails at the transport level", async () => {
    await render();
    expect(card()).toBeTruthy();
    await render({ enabled: false });
    fetchMock.mockImplementation(async () => { throw new TypeError("Failed to fetch"); });
    await render({ enabled: true });
    expect(card()).toBeTruthy();
  });

  it("cancels a pending read on teardown and ignores its late response", async () => {
    const pending = [];
    fetchMock.mockImplementation((url, init) => new Promise((resolve) => { pending.push({ resolve, init }); }));
    await render();
    expect(pending).toHaveLength(1);
    await render({ enabled: false });
    expect(pending[0].init.signal.aborted).toBe(true);
    pending[0].resolve(okBody({ ok: false, diagnostic: DIAGNOSTIC }));
    await act(async () => {});
    // The late answer is fenced and never reaches the component.
    expect(bodyReads).not.toContain("ok");
    fetchMock.mockImplementation(async () => { throw new TypeError("Failed to fetch"); });
    await render({ enabled: true });
    expect(card()).toBeNull();
  });

  it("keeps the metrics feed on a raw event stream and still retries it", async () => {
    await render();
    expect(streams).toHaveLength(1);
    expect(streams[0].url).toBe(STREAM_URL);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([STATUS_URL]);
    expect(host.textContent).toContain("Loading Token Saver metrics");
    await act(async () => streams[0].onerror());
    expect(host.textContent).toContain("Token Saver stream is unavailable. Retry to reconnect.");
    const retry = button("Retry Token Saver stream");
    expect(retry).toBeTruthy();
    await act(async () => retry.click());
    await act(async () => {});
    expect(streams[0].close).toHaveBeenCalled();
    expect(streams).toHaveLength(2);
  });
});

describe("Token Saver live measurements", () => {
  const snapshot = {
    requestsObserved: 4,
    rtk: { bytesSaved: 2048, requestsWithHits: 2, hits: 3 },
    headroom: { tokensSaved: 30, skipped: 2, skipReasons: { small: 2 } },
    totals: { actualBytesSaved: 3072 },
    pxpipe: { tokensSavedEst: 88, applied: 1, imageCount: 2 },
    dailyPoints: [{ dateKey: "2026-09-01", actualBytesSaved: 3072 }],
  };
  const send = (data, stream = streams.at(-1)) => act(async () => {
    stream.onmessage({ data: JSON.stringify(data) });
  });

  beforeEach(() => {
    fetchMock.mockImplementation(async () => okBody({ ok: true }));
  });

  it("offers retry for a silent stream and accepts a late first snapshot without reconnecting", async () => {
    vi.useFakeTimers();
    await render();
    await act(async () => { vi.advanceTimersByTime(9_999); });
    expect(host.textContent).toContain("Loading Token Saver metrics");
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Token Saver metrics are delayed");
    expect(button("Retry Token Saver stream")).toBeTruthy();
    expect(host.textContent).not.toContain("Loading");
    expect(streams).toHaveLength(1);
    expect(streams[0].close).not.toHaveBeenCalled();
    await send(snapshot);
    expect(host.textContent).toContain("3.0 KB");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retires the first-sample timer on success, period change, retry and teardown", async () => {
    vi.useFakeTimers();
    await render();
    await send(snapshot);
    expect(vi.getTimerCount()).toBe(0);
    await render({ period: "7d" });
    await act(async () => { vi.advanceTimersByTime(5_000); });
    await render({ period: "today" });
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => { vi.advanceTimersByTime(5_000); });
    expect(host.textContent).not.toContain("3.0 KB");
    await act(async () => { vi.advanceTimersByTime(5_000); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Showing previous 30D snapshot.");
    await act(async () => button("Retry Token Saver stream").click());
    expect(streams[2].close).toHaveBeenCalledOnce();
    expect(streams).toHaveLength(4);
    expect(host.textContent).not.toContain("3.0 KB");
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => root.render(null));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shares one selection across the compact picker and the inline period buttons", async () => {
    await render();
    expect(host.textContent.match(/Loading Token Saver metrics/g)).toHaveLength(1);
    const picker = host.querySelector('[role="combobox"][aria-label="Token Saver period"]');
    const inline = host.querySelector('[role="radiogroup"][aria-label="Token Saver period"]');
    expect([...inline.querySelectorAll("button")].map((node) => node.textContent.trim()))
      .toEqual(["Today", "24h", "7D", "30D", "60D", "90D", "180D", "365D", "All"]);
    await act(async () => picker.click());
    const week = [...document.querySelectorAll('[role="option"]')].find((node) => node.textContent.trim() === "7D");
    await act(async () => week.click());
    expect(inline.querySelector('[aria-checked="true"]').textContent).toContain("7D");
    await act(async () => button("Today").click());
    expect(picker.textContent).toContain("Today");
    expect(streams.map((stream) => stream.url.split("=")[1])).toEqual(["30d", "7d", "today"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("labels the fallback only on failure and fences messages and errors from retired streams", async () => {
    const props = { hidePeriodSelector: true };
    await render({ ...props, period: "30d" });
    expect(host.querySelector('[aria-label="Token Saver period"]')).toBeNull();
    await send(snapshot);
    await render({ ...props, period: "7d" });
    expect(streams[0].close).toHaveBeenCalledOnce();
    expect(host.textContent).not.toContain("3.0 KB");
    await act(async () => streams[0].onerror());
    await send(snapshot, streams[0]);
    expect(host.textContent).toContain("Loading Token Saver metrics");
    await act(async () => streams[1].onerror());
    expect(host.querySelector('[role="alert"]').textContent).toContain("Showing previous 30D snapshot.");
    expect(host.textContent).toContain("3.0 KB");
    await send({ requestsObserved: 1, rtk: { bytesSaved: 4096 } });
    expect(host.textContent).toContain("4.0 KB");
    expect(host.textContent).not.toContain("Showing previous");
    expect(host.querySelector(".v5-dashboard-value").textContent).toBe("—");
    expect(host.textContent).toContain("Daily measurements unavailable");
    expect(host.textContent).not.toContain("0 B");
  });

  it("preserves measured bytes and the separate estimate across incomplete events and retry", async () => {
    await render();
    await send(snapshot);
    for (const bad of [
      null, { requestsObserved: 1 }, { ...snapshot, requestsObserved: -1 }, { ...snapshot, period: "7d" },
      { ...snapshot, dailyPoints: {} }, { ...snapshot, dailyPoints: [null] },
      { ...snapshot, dailyPoints: [{ dateKey: "2026-02-30", actualBytesSaved: 42 }] },
      { ...snapshot, headroom: { skipReasons: { small: {} } } }, { ...snapshot, pxpipe: { tokensSavedEst: "88" } },
    ]) {
      await send(bad);
      expect(host.textContent).toContain("invalid metrics snapshot");
      expect(host.textContent).toContain("2026-09-01: 3.0 KB");
      expect(host.textContent).toContain("Estimated image tokens. Separate from actual bytes.");
      expect(host.querySelector(".v5-dashboard-value").textContent).toBe("88");
    }
    await act(async () => streams[0].onerror());
    expect(host.textContent).toContain("Previously received metrics remain visible");
    await act(async () => button("Retry Token Saver stream").click());
    await send({ requestsObserved: 0 }, streams[0]);
    expect(host.textContent).toContain("3.0 KB");
    await send({ requestsObserved: 0 });
    expect(host.textContent.match(/No Token Saver events yet/g)).toHaveLength(1);
    expect(host.textContent).not.toContain("3.0 KB");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});
