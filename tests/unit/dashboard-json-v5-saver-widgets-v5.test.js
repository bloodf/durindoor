// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("recharts", () => ({
  AreaChart: ({ children }) => React.createElement("div", null, children), Area: () => null, XAxis: () => null, YAxis: () => null,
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
