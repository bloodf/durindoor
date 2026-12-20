// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useWindowedTraces } from "@/app/(dashboard)/dashboard/timeline/useWindowedTraces.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const NOW = Date.parse("2026-09-05T12:15:00Z");

/** Synthetic HTTP response whose json() runs the real parser over `text`. */
const raw = (text, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Synthetic",
  json: vi.fn(async () => JSON.parse(text)),
});
const reply = (body, status) => raw(JSON.stringify(body), status);
const parseMessage = (text) => {
  try {
    JSON.parse(text);
  } catch (error) {
    return error.message;
  }
  throw new Error("expected a parse failure");
};
const nullReadMessage = (key) => {
  try {
    return JSON.parse("null")[key];
  } catch (error) {
    return error.message;
  }
};
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const trace = (id, status = "running") => ({ id, status, started_at: new Date(NOW - 60_000).toISOString() });

describe("useWindowedTraces timeline JSON reads", () => {
  let container, root, state, onList, onMeta;
  const calls = (prefix) => fetch.mock.calls.filter(([url]) => url.startsWith(prefix));
  function Harness(props) {
    state = useWindowedTraces({ enabled: true, live: true, filterQuery: "", windowMs: 900_000, ...props });
    return null;
  }
  const mount = (props = {}) => act(async () => root.render(React.createElement(Harness, props)));
  const notify = (id) => act(() => state.liveRefresh.schedule({ data: JSON.stringify({ id }) }));
  const flush = () => act(async () => vi.advanceTimersByTimeAsync(500));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    onList = async () => reply({ traces: [trace("kept")] });
    onMeta = async (id) => reply({ trace: trace(id, "ok") });
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      if (url === "/api/settings") return reply({ enableProxyTimeline: true });
      if (url.startsWith("/api/timeline?")) return onList(url, init);
      return onMeta(decodeURIComponent(url.slice("/api/timeline/".length, -"/meta".length)), init);
    }));
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("sends bare no-store signalled reads and publishes the parsed rows", async () => {
    await mount();
    expect(state.traces).toEqual([trace("kept")]);
    expect(state).toMatchObject({ loading: false, error: "", captureOn: true });
    notify("a/b");
    await flush();
    expect(state.traces.map((row) => row.id)).toEqual(["kept", "a/b"]);

    const [[listUrl, listInit]] = calls("/api/timeline?");
    expect(Object.fromEntries(new URL(listUrl, "http://localhost").searchParams)).toEqual({
      startDate: new Date(NOW - 900_000).toISOString(),
      endDate: new Date(NOW).toISOString(),
      page: "1",
      pageSize: "100",
    });
    const [[metaUrl, metaInit]] = calls("/api/timeline/");
    expect(metaUrl).toBe("/api/timeline/a%2Fb/meta");
    for (const init of [listInit, metaInit]) {
      expect(Object.keys(init).sort()).toEqual(["cache", "signal"]);
      expect(init.cache).toBe("no-store");
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("ignores broken frames and reconciles missed completions after a stream reconnect", async () => {
    await mount();
    for (const data of ["", "{", "null", '{"id":{}}']) state.liveRefresh.schedule({ data });
    await flush();
    expect(calls("/api/timeline/")).toHaveLength(0);
    state.liveRefresh.resume();
    await flush();
    expect(state.traces).toEqual([trace("kept", "ok")]);
    expect(calls("/api/timeline?")).toHaveLength(2);
  });

  it("treats a parsed body without traces as an empty window", async () => {
    onList = async () => reply({});
    await mount();
    expect(state).toMatchObject({ traces: [], error: "", loading: false });
  });

  it.each([401, 500])("shows the fixed list label on HTTP %i without reading the body, then retries", async (status) => {
    const rejected = reply({ error: "synthetic server detail" }, status);
    onList = async () => rejected;
    await mount();
    expect(state).toMatchObject({ traces: [], error: "Failed to load timeline", loading: false });
    expect(rejected.json).not.toHaveBeenCalled();

    onList = async () => reply({ traces: [trace("recovered")] });
    await mount({ retry: 1 });
    expect(state).toMatchObject({ error: "", loading: false });
    expect(state.traces).toEqual([trace("recovered")]);
  });

  it.each([
    ["malformed 200", "<html>", 200],
    ["empty 200", "", 200],
    ["empty 204", "", 204],
    ["empty 205", "", 205],
  ])("surfaces the parser error for a %s list body", async (_name, text, status) => {
    onList = async () => raw(text, status);
    await mount();
    expect(state).toMatchObject({ traces: [], error: parseMessage(text), loading: false });
  });

  it("does not mask a null list body as an empty window", async () => {
    onList = async () => raw("null");
    await mount();
    expect(state).toMatchObject({ traces: [], error: nullReadMessage("traces"), loading: false });
  });

  it.each([
    ["synthetic network failure", "synthetic network failure"],
    ["", "Failed to load timeline"],
  ])("keeps the network error message %j", async (message, shown) => {
    onList = async () => { throw new TypeError(message); };
    await mount();
    expect(state).toMatchObject({ error: shown, loading: false });
  });

  it("removes a 404 trace without reading its body", async () => {
    await mount();
    const missing = reply({ error: "Trace not found" }, 404);
    onMeta = async () => missing;
    notify("kept");
    await flush();
    expect(state).toMatchObject({ traces: [], error: "" });
    expect(missing.json).not.toHaveBeenCalled();
  });

  it.each([
    ["HTTP 500", () => reply({ error: "synthetic server detail" }, 500), "Failed to load trace update"],
    ["missing trace", () => reply({}), "Incomplete trace update"],
    ["different id", () => reply({ trace: trace("other") }), "Incomplete trace update"],
    ["missing timestamp", () => reply({ trace: { id: "kept" } }), "Incomplete trace update"],
    ["malformed body", () => raw("{"), parseMessage("{")],
    ["empty 204", () => raw("", 204), parseMessage("")],
    ["null body", () => raw("null"), nullReadMessage("trace")],
  ])("keeps rows on a metadata %s and recovers on the next notification", async (_name, failure, shown) => {
    await mount();
    onMeta = async () => failure();
    notify("kept");
    await flush();
    expect(state.traces).toEqual([trace("kept")]);
    expect(state.error).toBe(shown);

    onMeta = async () => reply({ trace: trace("kept", "ok") });
    notify("kept");
    await flush();
    expect(state.traces).toEqual([trace("kept", "ok")]);
    expect(state.error).toBe("");
  });

  it("retains the current rows through a retry while hiding rows from a different filter", async () => {
    await mount();
    const refresh = deferred();
    onList = () => refresh.promise;
    await mount({ retry: 1 });
    expect(state).toMatchObject({ traces: [trace("kept")], loading: true });
    await act(async () => refresh.resolve(reply({}, 500)));
    expect(state).toMatchObject({ traces: [trace("kept")], loading: false, error: "Failed to load timeline" });
    const filtered = deferred();
    onList = () => filtered.promise;
    await mount({ filterQuery: "status=ok" });
    expect(state).toMatchObject({ traces: [], loading: true, error: "" });
    await act(async () => filtered.resolve(reply({ traces: [trace("new", "ok")] })));
    expect(state).toMatchObject({ traces: [trace("new", "ok")], loading: false, error: "" });
  });

  it("aborts a superseded list read and never parses or publishes it", async () => {
    const stale = deferred();
    onList = () => stale.promise;
    await mount();
    expect(state.loading).toBe(true);
    const [, { signal }] = calls("/api/timeline?")[0];

    onList = async () => reply({ traces: [trace("current")] });
    await mount({ filterQuery: "status=running" });
    expect(signal.aborted).toBe(true);
    const late = reply({ traces: [trace("stale")] });
    await act(async () => stale.resolve(late));
    expect(late.json).not.toHaveBeenCalled();
    expect(state).toMatchObject({ error: "", loading: false });
    expect(state.traces).toEqual([trace("current")]);
  });

  it("does not report an aborted metadata read as an error", async () => {
    await mount();
    onMeta = (_id, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    });
    notify("kept");
    await flush();
    const [, { signal }] = calls("/api/timeline/")[0];

    await mount({ filterQuery: "status=running" });
    expect(signal.aborted).toBe(true);
    expect(state).toMatchObject({ error: "", loading: false });
  });
});
