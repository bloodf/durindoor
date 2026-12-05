// @vitest-environment happy-dom
/**
 * Mounted production MitmToolCard saving model aliases through the real shared JSON client.
 * Only fetch is synthetic; the api.put spy calls through, so each settlement is the client's own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import MitmToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/MitmToolCard.js";
import api from "@/shared/utils/api";

vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null }));
vi.mock("next/image", () => ({ default: () => null }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ALIAS_URL = "/api/cli-tools/antigravity-mitm/alias";
const OPTIONS = { skipSuccessBody: true, skipErrorBody: true };
const kiro = { id: "kiro", name: "Kiro", image: "/kiro.png", defaultModels: [{ alias: "auto", name: "Auto" }] };
const cursor = { ...kiro, id: "cursor", name: "Cursor" };

const write = (tool, model) => [ALIAS_URL, {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ tool, mappings: model ? { auto: { model } } : {} }),
}];
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

/** A reply whose every body accessor is recorded; `body` supplies what json() would produce. */
function reply(status, body = () => new Promise(() => {})) {
  const reads = [];
  const read = (name, result) => () => { reads.push(name); return result(); };
  return {
    reads,
    response: {
      ok: status >= 200 && status < 300,
      status,
      statusText: "",
      json: read("json", body),
      text: read("text", body),
      arrayBuffer: read("arrayBuffer", body),
      blob: read("blob", body),
      formData: read("formData", body),
      clone: read("clone", body),
      get body() { reads.push("body"); return null; },
    },
  };
}
const malformed = async () => { throw new SyntaxError("bad JSON"); };

let root, container, fetchMock, put, props, consoleSpies, onWrite;

const render = (next = {}) => {
  props = { ...props, ...next };
  return act(async () => root.render(React.createElement(MitmToolCard, props)));
};
const input = () => container.querySelector("#mitm-model-auto");
const type = (value) => act(async () => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input(), value);
  input().dispatchEvent(new window.Event("input", { bubbles: true }));
});
const commit = async (value) => {
  await act(async () => { input().focus(); });
  await type(value);
  await act(async () => { input().blur(); });
};
const writes = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PUT");
/** Settled state of the nth shared-client save, without waiting on one that is still pending. */
const settlement = async (index = 0) => {
  const pending = Symbol("pending");
  return Promise.race([
    put.mock.results[index].value.then((value) => ({ value }), (error) => ({ error })),
    new Promise((done) => setTimeout(() => done(pending), 0)),
  ]).then((result) => (result === pending ? "pending" : result));
};

beforeEach(() => {
  props = {
    tool: kiro,
    isExpanded: true,
    onToggle: vi.fn(),
    serverRunning: true,
    dnsActive: true,
    hasCachedPassword: false,
    needsSudoPassword: false,
    isWin: false,
    apiKeys: [],
    activeProviders: [],
    hasActiveProviders: true,
    onDnsChange: vi.fn(),
  };
  onWrite = async () => reply(200).response;
  fetchMock = vi.fn((url, init) => init?.method === "PUT"
    ? onWrite(url, init)
    : Promise.resolve({ ok: true, status: 200, json: async () => ({ aliases: {} }) }));
  vi.stubGlobal("fetch", fetchMock);
  put = vi.spyOn(api, "put");
  consoleSpies = ["log", "info", "warn", "error"].map((level) => vi.spyOn(console, level));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  // Saves are silent on every path and never drive the DNS or disclosure callbacks.
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  expect(props.onDnsChange).not.toHaveBeenCalled();
  expect(props.onToggle).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("MitmToolCard alias save through the shared client", () => {
  it("sends the unchanged PUT once per committed edit, with no signal or extra options", async () => {
    await render();
    await type("p/draft");
    expect(writes()).toEqual([]);

    await commit("  p/typed  ");
    await act(async () => { container.querySelector('[aria-label="Clear model mapping for Auto"]').click(); });

    expect(writes()).toStrictEqual([write("kiro", "p/typed"), write("kiro")]);
    expect(put.mock.calls).toStrictEqual([
      [ALIAS_URL, { tool: "kiro", mappings: { auto: { model: "p/typed" } } }, OPTIONS],
      [ALIAS_URL, { tool: "kiro", mappings: {} }, OPTIONS],
    ]);
  });

  it("saves under the identity of the tool currently shown", async () => {
    await render();
    await commit("p/one");
    await render({ tool: cursor });
    await commit("p/two");
    expect(writes()).toStrictEqual([write("kiro", "p/one"), write("cursor", "p/two")]);
  });

  it.each([
    ["200 with a body that never completes", 200, undefined],
    ["200 with JSON null", 200, async () => null],
    ["200 with a malformed body", 200, malformed],
    ["empty 204", 204, malformed],
    ["empty 205", 205, malformed],
  ])("resolves at the headers of a %s without reading it", async (_name, status, body) => {
    const { response, reads } = reply(status, body);
    onWrite = async () => response;
    await render();
    await commit("p/first");
    expect(await settlement()).toEqual({ value: null });
    expect(reads).toEqual([]);
    expect(input().value).toBe("p/first");
  });

  it.each([
    ["pending", 403, undefined],
    ["null", 500, async () => null],
    ["malformed", 502, malformed],
  ])("swallows an HTTP rejection with a %s body without reading it", async (_name, status, body) => {
    const { response, reads } = reply(status, body);
    onWrite = async () => response;
    await render();
    await commit("p/first");
    expect((await settlement()).error).toMatchObject({ status, body: null });
    expect(reads).toEqual([]);
    expect(input().value).toBe("p/first");
    await commit("p/second");
    expect(writes()).toStrictEqual([write("kiro", "p/first"), write("kiro", "p/second")]);
  });

  it.each([
    ["transport failure", () => Promise.reject(new TypeError("offline"))],
    ["abort", () => Promise.reject(new DOMException("aborted", "AbortError"))],
    ["synchronous fetch throw", () => { throw new TypeError("bad init"); }],
  ])("swallows a %s, keeps the edit and sends the next one", async (_name, failure) => {
    onWrite = failure;
    await render();
    await commit("p/first");
    expect((await settlement()).error).toBeInstanceOf(Error);
    expect(input().value).toBe("p/first");
    await commit("p/second");
    expect(writes()).toStrictEqual([write("kiro", "p/first"), write("kiro", "p/second")]);
    expect(input().value).toBe("p/second");
  });

  it("shows each edit before its write settles and does not queue or roll back on late failures", async () => {
    const first = deferred();
    const second = deferred();
    const replies = [first, second];
    onWrite = () => replies.shift().promise;
    await render();

    await commit("p/first");
    expect(input().value).toBe("p/first");
    expect(await settlement(0)).toBe("pending");
    await commit("p/second");
    expect(writes()).toStrictEqual([write("kiro", "p/first"), write("kiro", "p/second")]);
    expect(input().value).toBe("p/second");

    // Out of order: the newer write succeeds, then the older one is rejected.
    await act(async () => { second.resolve(reply(200).response); });
    expect(await settlement(0)).toBe("pending");
    await act(async () => { first.reject(new TypeError("offline")); });
    expect((await settlement(0)).error).toBeInstanceOf(TypeError);
    expect(await settlement(1)).toEqual({ value: null });
    expect(input().value).toBe("p/second");
  });

  it("leaves an in-flight write running across unmount and stays quiet when it then fails", async () => {
    const late = deferred();
    onWrite = () => late.promise;
    await render();
    await commit("p/first");
    await act(async () => root.unmount());
    expect(writes()[0][1].signal).toBeUndefined();
    expect(await settlement()).toBe("pending");
    const { response, reads } = reply(500);
    await act(async () => { late.resolve(response); });
    expect((await settlement()).error).toMatchObject({ status: 500, body: null });
    expect(reads).toEqual([]);
    root = createRoot(container);
  });
});
