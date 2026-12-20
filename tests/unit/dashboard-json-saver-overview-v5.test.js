// @vitest-environment happy-dom
/** Token Saver overview Headroom status read: the mounted component over a mocked fetch and the real api client. */
import React, { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import TokenSaverOverview from "../../src/app/(dashboard)/dashboard/token-saver/components/TokenSaverOverview.js";

const URL_STATUS = "/api/headroom/status";
const STATUS_CALL = [URL_STATUS, { headers: { "Cache-Control": "no-store" } }];
const SUMMARY = "Headroom setup needed";
const failing = { ok: false, diagnostic: { code: "NOT_INSTALLED", summary: SUMMARY, fixes: [] } };

let host;
let root;
let streams;

class FakeEventSource {
  constructor(url) {
    this.url = url;
    this.closed = false;
    streams.push(this);
  }

  close() { this.closed = true; }
}

const reply = (body, status = 200) => new Response(body, { status });
const json = (value, status = 200) => reply(JSON.stringify(value), status);
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const card = () => host.querySelector('section[role="alert"]');

async function mount(fetchImpl, { strict = false } = {}) {
  const fetchMock = vi.fn(fetchImpl);
  vi.stubGlobal("fetch", fetchMock);
  const element = React.createElement(TokenSaverOverview);
  await act(async () => { root.render(strict ? React.createElement(StrictMode, null, element) : element); });
  await flush();
  return fetchMock;
}

/** The stats stream stays a raw EventSource and must keep ending the loading state. */
async function finishStream() {
  const stream = streams.at(-1);
  await act(async () => { stream.onmessage({ data: JSON.stringify({ requestsObserved: 0 }) }); });
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  streams = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Token Saver overview Headroom status read", () => {
  it("sends one GET with only the no-store header and renders the diagnostic beside the raw stream", async () => {
    const fetchMock = await mount(async () => json(failing));

    expect(fetchMock.mock.calls).toEqual([STATUS_CALL]);
    expect(card().textContent).toContain(SUMMARY);
    expect(streams.map((stream) => stream.url)).toEqual(["/api/token-saver/stream?period=30d"]);
    expect(host.textContent).toContain("Loading Token Saver metrics");

    await finishStream();
    expect(host.textContent).toContain("No Token Saver events yet");
    expect(card().textContent).toContain(SUMMARY);
  });

  it.each([403, 500, 503])("renders the diagnostic carried by a %i body without exposing other error fields", async (status) => {
    await mount(async () => json({ ...failing, error: "secret upstream detail" }, status));

    expect(card().textContent).toContain(SUMMARY);
    expect(host.textContent).not.toContain("secret upstream detail");
  });

  it.each([
    ["a healthy payload", () => json({ installed: true, running: true })],
    ["ok:false without a diagnostic", () => json({ ok: false })],
    ["a diagnostic without ok:false", () => json({ diagnostic: failing.diagnostic })],
    ["JSON null", () => json(null)],
    ["non-OK JSON null", () => json(null, 500)],
    ["a non-OK body without a diagnostic", () => json({ error: "secret upstream detail" }, 401)],
    ["malformed JSON", () => reply("{not json")],
    ["a non-OK HTML page", () => reply("<html>secret upstream detail</html>", 502)],
    ["an empty body", () => reply("")],
    ["204", () => reply(null, 204)],
    ["a network failure", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["an aborted request", () => Promise.reject(new DOMException("aborted", "AbortError"))],
  ])("shows no diagnostic for %s and leaves the stream view working", async (_label, answer) => {
    const fetchMock = await mount(async () => answer());
    await finishStream();

    expect(fetchMock.mock.calls).toEqual([STATUS_CALL]);
    expect(card()).toBeNull();
    expect(host.textContent).not.toContain("secret upstream detail");
    expect(host.textContent).toContain("No Token Saver events yet");
  });

  it.each([200, 500])("ignores a stale %i diagnostic from a cleaned-up effect", async (staleStatus) => {
    const pending = [];
    await mount(() => new Promise((resolve) => { pending.push(resolve); }), { strict: true });
    expect(pending).toHaveLength(2);

    await act(async () => { pending[1](json({ installed: true })); });
    await flush();
    await act(async () => { pending[0](json(failing, staleStatus)); });
    await flush();

    expect(card()).toBeNull();
  });

  it("does not re-read the status when the stream period changes", async () => {
    const fetchMock = await mount(async () => json(failing));
    const sevenDays = [...host.querySelectorAll('[role="radio"]')].find((node) => node.textContent.trim() === "7D");
    await act(async () => { sevenDays.click(); });
    await flush();

    expect(streams.map((stream) => [stream.url, stream.closed])).toEqual([
      ["/api/token-saver/stream?period=30d", true],
      ["/api/token-saver/stream?period=7d", false],
    ]);
    expect(fetchMock.mock.calls).toEqual([STATUS_CALL]);
    expect(card().textContent).toContain(SUMMARY);
  });
});

describe("Token Saver live metrics", () => {
  beforeEach(() => {
    // happy-dom has no layout engine. Give the responsive chart a measurable container.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 480, 160));
  });

  const snapshot = {
    requestsObserved: 4,
    rtk: { bytesSaved: 2048 },
    totals: { actualBytesSaved: 3072 },
    headroom: { skipped: 3, phantomSavings: 1, skipReasons: { small: 1, disabled: 2 } },
    pxpipe: { tokensSavedEst: 45 },
    dailyPoints: [{ dateKey: "2026-09-01", actualBytesSaved: 3072 }],
  };

  const send = (data, stream = streams.at(-1)) => act(async () => {
    stream.onmessage({ data: JSON.stringify(data) });
  });

  it("keeps savings and warnings visible with secondary details available", async () => {
    await mount(() => json(failing));
    await send(snapshot);
    expect(host.querySelector("h1")).toBeNull();
    expect(host.textContent).toContain("No provider billing estimate.");
    expect(host.textContent).toContain("2.0 KB");
    expect(host.textContent).toContain("3.0 KB");
    expect(host.textContent).toContain("1 sub-5% body shrink");
    expect(host.querySelector('[aria-label="Actual bytes saved per day"]')).toBeTruthy();
    const details = [...host.querySelectorAll("details")];
    expect(details.map((item) => item.querySelector("summary").textContent.trim()))
      .toEqual(["pxpipe image estimate", "Headroom skip reasons"]);
    expect(details[0].textContent).toContain("45");
    expect(details[1].querySelector("li").textContent).toContain("disabled");
    expect(card().textContent).toContain(SUMMARY);
  });

  it("switches via Select, clears prior metrics and ignores queued events after cleanup", async () => {
    const fetchMock = await mount(() => json(failing));
    const old = streams[0];
    await send(snapshot);
    const select = host.querySelector('[role="combobox"][aria-label="Usage period"]');
    await act(async () => select.click());
    const option = [...document.querySelectorAll('[role="option"]')].find((node) => node.textContent.trim() === "7D");
    await act(async () => option.click());
    expect(old.closed).toBe(true);
    expect(streams[1].url).toBe("/api/token-saver/stream?period=7d");
    expect(host.textContent).not.toContain("2.0 KB");
    await send(snapshot, old);
    await act(async () => old.onerror());
    expect(host.textContent).toContain("Loading Token Saver metrics");
    await finishStream();
    await send(snapshot, old);
    expect(host.textContent).toContain("No Token Saver events yet");
    expect(host.textContent).not.toContain("2.0 KB");
    expect(fetchMock.mock.calls).toEqual([STATUS_CALL]);
    await act(async () => root.render(null));
    expect(streams[1].closed).toBe(true);
  });

  it("retains valid data through malformed updates and recovers on the same stream", async () => {
    await mount(() => json({ ok: true }));
    await act(async () => streams[0].onmessage({ data: "{" }));
    expect(host.textContent).toContain("invalid metrics snapshot");
    expect(host.textContent).not.toContain("No Token Saver events yet");
    await send(snapshot);
    for (const bad of [null, {}, { requestsObserved: -1 }, { requestsObserved: "4" },
      { requestsObserved: 1, dailyPoints: {} }, { requestsObserved: 1, dailyPoints: [null] },
      { requestsObserved: 1, headroom: { skipReasons: { bad: {} } } }]) {
      await send(bad);
      expect(host.textContent).toContain("invalid metrics snapshot");
      expect(host.textContent).toContain("2.0 KB");
    }
    await finishStream();
    expect(host.textContent).not.toContain("invalid metrics snapshot");
    expect(streams).toHaveLength(1);
  });

  it("allows native recovery and replaces the stream only on explicit retry", async () => {
    await mount(() => json({ ok: true }));
    await act(async () => streams[0].onerror());
    expect(host.textContent).toContain("stream disconnected");
    expect(host.textContent).not.toContain("No Token Saver events yet");
    await send(snapshot);
    expect(host.textContent).not.toContain("stream disconnected");
    expect(streams).toHaveLength(1);
    await act(async () => streams[0].onerror());
    expect(host.textContent).toContain("Showing the last available metrics");
    await act(async () => host.querySelector('[role="status"] button').click());
    expect(streams.map((stream) => stream.closed)).toEqual([true, false]);
    expect(host.textContent).toContain("Loading Token Saver metrics");
    await send({ requestsObserved: false });
    expect(host.textContent).toContain("No Token Saver events yet");
    expect(host.textContent).not.toContain("stream disconnected");
  });
});
