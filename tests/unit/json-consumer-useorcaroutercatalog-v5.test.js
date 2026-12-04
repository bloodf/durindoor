// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { useOrcaRouterCatalog } from "@/shared/hooks/useOrcaRouterCatalog.js";
import api from "@/shared/utils/api.js";

const EMPTY = { models: [], source: null, degraded: false, loaded: false, live: false };
const FAILED = { models: [], source: null, degraded: true, loaded: false, live: false };

let root;
let host;
let fetchMock;
let warn;
/** Latest hook result, written by the probe after each commit. */
const latest = { current: null };

function Probe({ isOpen = true, ids = ["a"], capability = "chat", modality = null }) {
  const catalog = useOrcaRouterCatalog(isOpen, ids, capability, modality);
  useEffect(() => {
    latest.current = catalog;
  });
  return null;
}

const render = (props) => act(async () => root.render(React.createElement(Probe, props)));

/** The hook's public state without the refresh callback. */
const state = () => {
  const { refresh, ...rest } = latest.current;
  return rest;
};

/** A reply whose body access is observable, so "never read" can be asserted. */
const reply = (body, status = 200) => {
  const response = new Response(body, { status });
  const json = vi.spyOn(response, "json");
  return { response, json };
};
const ok = (value) => reply(JSON.stringify(value)).response;
const live = (...ids) => ({ source: "live", models: ids.map((id) => ({ id })) });

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

/** Answer each connection id with its own reply factory. */
const answer = (byId) => {
  fetchMock.mockImplementation(async (url) => byId[url.split("/")[3]]());
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("useOrcaRouterCatalog same-origin JSON flow", () => {
  it("reads every connection through the shared client with a bare no-store request", async () => {
    const get = vi.spyOn(api, "get");
    answer({ a: () => ok(live("m1", "m2")), b: () => ok(live("m2", "m3")) });

    await render({ ids: ["a", "b"], modality: "image" });

    expect(get).toHaveBeenCalledTimes(2);
    // No method, headers or signal are added to the request.
    expect(fetchMock.mock.calls).toStrictEqual([
      ["/api/providers/a/models?capability=chat&modality=image", { cache: "no-store" }],
      ["/api/providers/b/models?capability=chat&modality=image", { cache: "no-store" }],
    ]);
    expect(state()).toEqual({
      models: [{ id: "m1" }, { id: "m2" }, { id: "m3" }],
      source: "live",
      degraded: false,
      loaded: true,
      live: true,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("does not request anything while closed or without connections", async () => {
    await render({ isOpen: false });
    await render({ ids: [] });
    await render({ ids: null });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(state()).toEqual(EMPTY);
  });

  it("drops only the connection with an HTTP error and never reads its body", async () => {
    const denied = reply(JSON.stringify(live("leaked")), 401);
    const broken = reply("<html>boom</html>", 500);
    answer({ a: () => denied.response, b: () => ok(live("m1")), c: () => broken.response });

    await render({ ids: ["a", "b", "c"] });

    expect(state()).toMatchObject({ models: [{ id: "m1" }], loaded: true, live: true });
    expect(denied.json).not.toHaveBeenCalled();
    expect(broken.json).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("reports a loaded empty catalog when every connection answers with an HTTP error", async () => {
    answer({ a: () => reply(null, 503).response });

    await render();

    expect(state()).toEqual({ ...EMPTY, loaded: true });
  });

  it("treats a JSON null body as no result rather than a failure", async () => {
    answer({ a: () => ok(null), b: () => ok({ source: "fallback", models: [{ id: "seed" }] }) });

    await render({ ids: ["a", "b"] });

    expect(state()).toEqual({
      models: [{ id: "seed" }],
      source: "fallback",
      degraded: true,
      loaded: true,
      live: false,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed JSON", () => reply("{not json").response],
    ["an empty 200", () => reply("").response],
    ["a 204", () => reply(null, 204).response],
    ["a 205", () => reply(null, 205).response],
  ])("fails the whole load on %s instead of reporting an empty success", async (_label, bad) => {
    answer({ a: bad, b: () => ok(live("m1")) });

    await render({ ids: ["a", "b"] });

    expect(state()).toEqual(FAILED);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][1]).toMatchObject({ name: "SyntaxError" });
  });

  it.each([
    ["a network failure", new TypeError("Failed to fetch")],
    ["an abort", new DOMException("aborted", "AbortError")],
  ])("propagates %s and recovers on refresh", async (_label, failure) => {
    fetchMock.mockRejectedValueOnce(failure).mockImplementation(async () => ok(live("m1")));

    await render();

    expect(state()).toEqual(FAILED);
    expect(warn.mock.calls[0][1]).toBe(failure);

    await act(async () => latest.current.refresh());

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(state()).toMatchObject({ models: [{ id: "m1" }], degraded: false, loaded: true });
  });

  it.each([
    ["success", (pending) => pending.resolve(ok(live("stale")))],
    ["failure", (pending) => pending.reject(new TypeError("late"))],
  ])("ignores a superseded request's late %s", async (_label, settle) => {
    const pending = deferred();
    fetchMock.mockReturnValueOnce(pending.promise).mockImplementation(async () => ok(live("current")));

    await render({ capability: "chat" });
    await render({ capability: "image" });
    await act(async () => settle(pending));

    expect(state()).toMatchObject({ models: [{ id: "current" }], degraded: false, loaded: true });
  });

  it("stays reset when a request resolves after the surface closes", async () => {
    const pending = deferred();
    fetchMock.mockReturnValueOnce(pending.promise);

    await render();
    await render({ isOpen: false });
    await act(async () => pending.resolve(ok(live("stale"))));

    expect(state()).toEqual(EMPTY);
  });
});
