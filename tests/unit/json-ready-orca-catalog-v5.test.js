// @vitest-environment happy-dom
/**
 * OrcaRouter catalog hook: per-account reads go through the real shared JSON
 * client over a synthetic fetch. Pins the request shape, what each kind of
 * answer does to the panel state, and that stale runs never publish.
 */
import React, { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "../../src/shared/utils/api.js";
import { useOrcaRouterCatalog } from "../../src/shared/hooks/useOrcaRouterCatalog.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const url = (id, query = "capability=chat") => `/api/providers/${id}/models?${query}`;
const WARNING = "Unable to load OrcaRouter catalog for selector:";
const EMPTY = { models: [], source: null, degraded: false, loaded: false, live: false };
const FAILED = { models: [], source: null, degraded: true, loaded: false, live: false };
const live = (...ids) => ({ source: "live", models: ids.map((id) => ({ id })) });
const fallback = (...ids) => ({ source: "fallback", degraded: true, models: ids.map((id) => ({ id })) });
const loaded = (...ids) => ({ models: ids.map((id) => ({ id })), source: "live", degraded: false, loaded: true, live: true });

/** A real Response with a spy on its body reader. */
const reply = (status, text) => {
  const response = new Response(text, { status });
  vi.spyOn(response, "json");
  return response;
};
const json = (body, status = 200) => reply(status, JSON.stringify(body));
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const hang = () => new Promise(() => {});

let root;
let reads;
let fetchMock;
let warn;
let history;

beforeEach(() => {
  reads = {};
  history = [];
  fetchMock = vi.fn(async (requested) => (reads[requested] ?? hang)());
  vi.stubGlobal("fetch", fetchMock);
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  root = createRoot(document.createElement("div"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Probe({ open = true, ids = ["a"], capability = "chat", modality = null }) {
  history.push(useOrcaRouterCatalog(open, ids, capability, modality));
  return null;
}

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const render = async (props = {}) => {
  await act(async () => root.render(createElement(Probe, props)));
  await settle();
};
const run = async (step) => {
  await act(async () => step());
  await settle();
};
/** The hook's published state without the refresh callback. */
const state = () => {
  const { refresh, ...rest } = history.at(-1);
  return rest;
};

describe("requests", () => {
  it("reads each account through the shared client as a bare no-store fetch", async () => {
    const get = vi.spyOn(api, "get");
    await render({ ids: ["a", "b"] });
    expect(fetchMock.mock.calls).toStrictEqual([
      [url("a"), { cache: "no-store" }],
      [url("b"), { cache: "no-store" }],
    ]);
    expect(get.mock.calls.map(([requested]) => requested)).toEqual([url("a"), url("b")]);
  });

  it("adds the modality to the query only when one is asked for", async () => {
    await render({ capability: "chat", modality: "image" });
    expect(fetchMock.mock.calls).toStrictEqual([[url("a", "capability=chat&modality=image"), { cache: "no-store" }]]);
  });

  it.each([
    ["the surface is closed", { open: false }],
    ["there is no account", { ids: [] }],
    ["the account list is missing", { ids: null }],
  ])("reads nothing when %s", async (_case, props) => {
    await render(props);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state()).toEqual(EMPTY);
  });
});

describe("answers", () => {
  it("merges live accounts without repeats and drops the fallback seed", async () => {
    reads[url("a")] = () => json(live("one", "two"));
    reads[url("b")] = () => json(fallback("seed"));
    reads[url("c")] = () => json(live("two", "three"));
    await render({ ids: ["a", "b", "c"] });
    expect(state()).toEqual(loaded("one", "two", "three"));
    expect(warn).not.toHaveBeenCalled();
  });

  it("labels a fallback-only catalog as degraded", async () => {
    reads[url("a")] = () => json(fallback("seed"));
    await render();
    expect(state()).toEqual({ models: [{ id: "seed" }], source: "fallback", degraded: true, loaded: true, live: false });
  });

  it.each([401, 404, 500])("skips an account answering %i without reading its body", async (status) => {
    const rejected = json(live("hidden"), status);
    reads[url("a")] = () => rejected;
    reads[url("b")] = () => json(live("one"));
    await render({ ids: ["a", "b"] });
    expect(state()).toEqual(loaded("one"));
    expect(rejected.json).not.toHaveBeenCalled();
    expect(rejected.bodyUsed).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it("settles a rejected account whose body would never arrive", async () => {
    const rejected = reply(503, "");
    rejected.json.mockImplementation(hang);
    reads[url("a")] = () => rejected;
    await render();
    expect(state()).toEqual({ models: [], source: null, degraded: false, loaded: true, live: false });
    expect(rejected.json).not.toHaveBeenCalled();
  });

  it("treats a JSON null body as an account with nothing to add", async () => {
    reads[url("a")] = () => json(null);
    reads[url("b")] = () => json(live("one"));
    await render({ ids: ["a", "b"] });
    expect(state()).toEqual(loaded("one"));
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed JSON", () => reply(200, "<html>")],
    ["an empty 200", () => reply(200, "")],
    ["a 204", () => reply(204, null)],
    ["a 205", () => reply(205, null)],
  ])("fails the whole load on %s, even beside a good account", async (_case, answer) => {
    const broken = answer();
    reads[url("a")] = () => broken;
    reads[url("b")] = () => json(live("one"));
    await render({ ids: ["a", "b"] });
    expect(broken.json).toHaveBeenCalledTimes(1);
    expect(state()).toEqual(FAILED);
    expect(warn.mock.calls).toEqual([[WARNING, expect.objectContaining({ name: "SyntaxError" })]]);
  });

  it.each([
    ["a transport failure", () => new TypeError("fetch failed")],
    ["an aborted request", () => new DOMException("The operation was aborted.", "AbortError")],
  ])("fails the whole load on %s and logs the original error", async (_case, make) => {
    const failure = make();
    reads[url("a")] = () => Promise.reject(failure);
    reads[url("b")] = () => json(live("one"));
    await render({ ids: ["a", "b"] });
    expect(state()).toEqual(FAILED);
    expect(warn.mock.calls).toHaveLength(1);
    expect(warn.mock.calls[0][0]).toBe(WARNING);
    expect(warn.mock.calls[0][1]).toBe(failure);
  });

  it("fails the whole load when an OK body is aborted mid-read", async () => {
    const failure = new DOMException("The operation was aborted.", "AbortError");
    const broken = reply(200, "{}");
    broken.json.mockRejectedValue(failure);
    reads[url("a")] = () => broken;
    await render();
    expect(state()).toEqual(FAILED);
    expect(warn.mock.calls[0][1]).toBe(failure);
  });

  it("fails fast while another account is still pending", async () => {
    reads[url("b")] = () => reply(200, "not json");
    await render({ ids: ["a", "b"] });
    expect(state()).toEqual(FAILED);
  });

  it("publishes nothing until every OK body has been read", async () => {
    const body = deferred();
    const slow = reply(200, "{}");
    slow.json.mockReturnValue(body.promise);
    reads[url("a")] = () => slow;
    reads[url("b")] = () => json(live("two"));
    await render({ ids: ["a", "b"] });
    expect(state()).toEqual(EMPTY);
    await run(() => body.resolve(live("one")));
    expect(state()).toEqual(loaded("one", "two"));
  });
});

describe("cancellation and refresh", () => {
  const next = url("a", "capability=image");

  it("keeps the newer catalog when an older read finishes last", async () => {
    const older = deferred();
    reads[url("a")] = () => older.promise;
    reads[next] = () => json(live("newer"));
    await render();
    await render({ capability: "image" });
    await run(() => older.resolve(json(live("older"))));
    expect(state()).toEqual(loaded("newer"));
    expect(history.some((entry) => entry.models.some(({ id }) => id === "older"))).toBe(false);
  });

  it("logs a stale failure without replacing the newer catalog", async () => {
    const older = deferred();
    const failure = new TypeError("late");
    reads[url("a")] = () => older.promise;
    reads[next] = () => json(live("newer"));
    await render();
    await render({ capability: "image" });
    await run(() => older.reject(failure));
    expect(state()).toEqual(loaded("newer"));
    expect(warn.mock.calls).toEqual([[WARNING, failure]]);
  });

  it("resets on close and ignores the answer that arrives afterwards", async () => {
    reads[url("a")] = () => json(live("one"));
    await render();
    const late = deferred();
    reads[url("a")] = () => late.promise;
    await run(() => history.at(-1).refresh());
    await render({ open: false });
    expect(state()).toEqual(EMPTY);
    await run(() => late.resolve(json(live("late"))));
    expect(state()).toEqual(EMPTY);
  });

  it("keeps the shown catalog while a refresh is pending, then replaces it", async () => {
    reads[url("a")] = () => json(live("one"));
    await render();
    const body = deferred();
    reads[url("a")] = () => body.promise;
    await run(() => history.at(-1).refresh());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(state()).toEqual(loaded("one"));
    await run(() => body.resolve(json(live("two"))));
    expect(state()).toEqual(loaded("two"));
  });
});
