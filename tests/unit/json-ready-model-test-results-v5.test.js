// @vitest-environment happy-dom
/**
 * Model test status persistence (POST) and restore (GET) through the real shared JSON client,
 * checked on the module exports and on their consumer, ModelsCard. POST never reads a reply and
 * absorbs every failure; GET sends a bare no-store read, parses OK bodies strictly (204/205 too),
 * never reads an error body and falls back to {}. Fetch is the only fake boundary; the spies on
 * the client call through.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ModelsCard from "@/app/(dashboard)/dashboard/providers/components/ModelsCard.js";
import api from "@/shared/utils/api.js";
import { loadModelTestResults, persistModelTestResults } from "@/shared/utils/modelTestResults.js";

vi.mock("@/shared/constants/models", async (load) => ({ ...await load(), getModelsByProviderId: () => [], getModelKind: (model) => model.type }));
vi.mock("@/shared/constants/providers", async (load) => ({ ...await load(), getProviderAlias: (provider) => provider, getProviderModelsFetcher: () => null }));

const RESULTS = "/api/models/test-results";
const PROBE = "/api/models/test";
const BATCH = "/api/models/test/batch";
const READ = [RESULTS, { cache: "no-store" }];
const write = (results) => [RESULTS, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ results }) }];
const PAYLOAD = { "c1|alias/a": { state: "ok", error: null } };

/** A real Response with a spy on its body reader; `bodyUsed` proves nothing else consumed it. */
const reply = (status, body) => {
  const response = new Response(body, { status });
  vi.spyOn(response, "json");
  return response;
};
const json = (body, status = 200) => reply(status, JSON.stringify(body));
/** A reply whose body would never arrive, so reading it hangs the caller. */
const endless = (status) => {
  const response = reply(status, "");
  response.json.mockImplementation(() => new Promise(() => {}));
  return response;
};
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const unread = (response) => {
  expect(response.json).not.toHaveBeenCalled();
  expect(response.bodyUsed).toBe(false);
};
const abort = () => new DOMException("The operation was aborted.", "AbortError");
const transportFailures = [
  ["a network failure", () => new TypeError("Failed to fetch")],
  ["an abort", abort],
];
const rejections = [
  ["a JSON error", () => json({ error: "no" }, 400)],
  ["a JSON null error", () => json(null, 401)],
  ["a malformed error", () => reply(502, "<html>")],
  ["an empty error", () => reply(500, null)],
  ["a never-ending error", () => endless(503)],
];

let fetchMock;

beforeEach(() => {
  fetchMock = vi.fn(async () => json({}));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(api, "get");
  vi.spyOn(api, "post");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("persistModelTestResults", () => {
  it("starts the POST before returning, with the original request shape", () => {
    expect(persistModelTestResults(PAYLOAD)).toBeUndefined();
    expect(fetchMock.mock.calls).toStrictEqual([write(PAYLOAD)]);
    expect(api.post).toHaveBeenCalledExactlyOnceWith(RESULTS, { results: PAYLOAD }, { skipSuccessBody: true, skipErrorBody: true });
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["a string", "c1|alias/a"],
    ["an array", [PAYLOAD]],
    ["an empty object", {}],
  ])("sends nothing for %s", (_name, results) => {
    expect(persistModelTestResults(results)).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["a JSON success", () => json({ success: true })],
    ["a JSON null success", () => json(null)],
    ["a malformed success", () => reply(200, "<html>")],
    ["a 204", () => reply(204, null)],
    ["a 205", () => reply(205, null)],
    ["a never-ending success", () => endless(200)],
  ])("resolves on %s without reading the body", async (_name, answer) => {
    const response = answer();
    fetchMock.mockResolvedValue(response);
    persistModelTestResults(PAYLOAD);
    await expect(api.post.mock.results[0].value).resolves.toBeNull();
    unread(response);
  });

  it.each(rejections)("absorbs %s without reading the body", async (_name, answer) => {
    const response = answer();
    fetchMock.mockResolvedValue(response);
    expect(persistModelTestResults(PAYLOAD)).toBeUndefined();
    await expect(api.post.mock.results[0].value).rejects.toMatchObject({ status: response.status, body: null });
    await flush();
    unread(response);
  });

  it.each(transportFailures)("absorbs %s", async (_name, make) => {
    const failure = make();
    fetchMock.mockRejectedValue(failure);
    expect(persistModelTestResults(PAYLOAD)).toBeUndefined();
    await expect(api.post.mock.results[0].value).rejects.toBe(failure);
    // An unhandled rejection after this turn would fail the run.
    await flush();
  });

  it("sends overlapping writes immediately, with no queue or cancellation", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    const second = { "c2|alias/b": { state: "error", error: "down" } };
    persistModelTestResults(PAYLOAD);
    persistModelTestResults(second);
    expect(fetchMock.mock.calls).toStrictEqual([write(PAYLOAD), write(second)]);
  });
});

describe("loadModelTestResults", () => {
  const ok = { state: "ok", error: null, testedAt: "2026-01-01T00:00:00.000Z" };
  const failed = { state: "error", error: "down", testedAt: "2026-01-01T00:00:00.000Z" };
  const stored = {
    "c1|alias/a": ok,
    "c1|alias/org/b": failed,
    "c10|alias/ten": ok,
    "c2|alias/a": failed,
    "auto|alias/default": ok,
    "c1|alias/bad-state": { state: "testing" },
    "c1|alias/not-a-record": "ok",
  };

  it("sends a bare no-store read through the shared client", async () => {
    await loadModelTestResults("c1");
    expect(fetchMock.mock.calls).toStrictEqual([READ]);
    expect(api.get).toHaveBeenCalledExactlyOnceWith(RESULTS, {
      cache: "no-store", defaultHeaders: false, strictSuccessJson: true, parseEmptyJson: true, skipErrorBody: true,
    });
  });

  it.each([
    ["c1", { "alias/a": ok, "alias/org/b": failed }],
    [" c1 ", { "alias/a": ok, "alias/org/b": failed }],
    ["c2", { "alias/a": failed }],
    [undefined, { "alias/default": ok }],
    ["", { "alias/default": ok }],
    ["c", {}],
  ])("selects only the rows of connection %j", async (connectionId, expected) => {
    fetchMock.mockResolvedValue(json({ results: stored }));
    await expect(loadModelTestResults(connectionId)).resolves.toStrictEqual(expected);
  });

  it.each(rejections)("returns {} for %s without reading the body", async (_name, answer) => {
    const response = answer();
    fetchMock.mockResolvedValue(response);
    await expect(loadModelTestResults("c1")).resolves.toStrictEqual({});
    unread(response);
  });

  it.each([
    ["a malformed body", () => reply(200, "<html>")],
    ["an empty 200", () => reply(200, "")],
    ["a 204", () => reply(204, null)],
    ["a 205", () => reply(205, null)],
    ["JSON null", () => json(null)],
    ["a JSON array", () => json([])],
    ["a JSON string", () => json("results")],
    ["no results field", () => json({})],
    ["null results", () => json({ results: null })],
  ])("parses once and returns {} for %s", async (_name, answer) => {
    const response = answer();
    fetchMock.mockResolvedValue(response);
    await expect(loadModelTestResults("c1")).resolves.toStrictEqual({});
    expect(response.json).toHaveBeenCalledTimes(1);
  });

  it.each([204, 205])("still asks a %i reply for its JSON", async (status) => {
    const response = reply(status, null);
    response.json.mockResolvedValue({ results: { "c1|alias/a": ok } });
    fetchMock.mockResolvedValue(response);
    await expect(loadModelTestResults("c1")).resolves.toStrictEqual({ "alias/a": ok });
  });

  it.each(transportFailures)("returns {} for %s", async (_name, make) => {
    fetchMock.mockRejectedValue(make());
    await expect(loadModelTestResults("c1")).resolves.toStrictEqual({});
  });

  it("returns {} when the body read is aborted", async () => {
    const response = reply(200, "{}");
    response.json.mockRejectedValue(abort());
    fetchMock.mockResolvedValue(response);
    await expect(loadModelTestResults("c1")).resolves.toStrictEqual({});
  });

  it("stays pending until both the headers and the body arrive", async () => {
    const headers = deferred();
    const body = deferred();
    const response = reply(200, "{}");
    response.json.mockReturnValue(body.promise);
    fetchMock.mockReturnValue(headers.promise);
    const settled = vi.fn();
    const load = loadModelTestResults("c1").then(settled);
    await flush();
    expect(response.json).not.toHaveBeenCalled();
    headers.resolve(response);
    await flush();
    expect(response.json).toHaveBeenCalledTimes(1);
    expect(settled).not.toHaveBeenCalled();
    body.resolve({ results: { "c1|alias/a": ok } });
    await load;
    expect(settled).toHaveBeenCalledExactlyOnceWith({ "alias/a": ok });
  });
});

describe("ModelsCard", () => {
  let host;
  let root;
  let connections;
  /** One-off answers per "METHOD url"; anything unlisted is an error. */
  let routes;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    connections = [{ id: "c1", provider: "p" }, { id: "c2", provider: "p" }];
    const models = ["a", "b"].map((id) => ({ id, providerAlias: "alias", type: "embedding" }));
    routes = {
      "GET /api/models/alias": () => json({ aliases: {} }),
      "GET /api/providers": () => json({ connections }),
      "GET /api/models/custom": () => json({ models }),
      [`GET ${RESULTS}`]: () => json({ results: {} }),
      [`POST ${RESULTS}`]: () => json({ success: true }),
    };
    fetchMock.mockImplementation(async (url, init) => {
      const key = `${init?.method || "GET"} ${url}`;
      if (!routes[key]) throw new Error(`Unexpected fixture request: ${key}`);
      return routes[key](init);
    });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  const settle = () => act(async () => { await flush(); });
  const run = async (step) => {
    await act(async () => step());
    await settle();
  };
  const mount = () => run(() => root.render(React.createElement(ModelsCard, { providerId: "p", providerAliasOverride: "alias", kindFilter: "embedding" })));
  const byLabel = (label) => host.querySelector(`[aria-label="${label}"]`);
  const click = (label) => run(() => byLabel(label).click());
  const button = (text) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(text));
  const status = (id) => byLabel(`Select ${id}`).closest("div.group").querySelector('[role="status"]').textContent;
  const probeError = () => host.querySelector('[role="status"]').textContent;
  const switchAccount = (id) => run(() => {
    const select = byLabel("Probe account");
    select.value = id;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const writes = () => fetchMock.mock.calls.filter(([url, init]) => url === RESULTS && init?.method === "POST");
  const row = (state, error = null) => ({ state, error });

  it("restores only the active account's rows for this alias", async () => {
    routes[`GET ${RESULTS}`] = () => json({ results: {
      "c1|alias/a": row("ok"), "c1|other/b": row("ok"), "c2|alias/b": row("error", "down"),
    } });
    await mount();
    expect([status("a"), status("b")]).toEqual(["Passed", "Not tested"]);
    await switchAccount("c2");
    expect([status("a"), status("b")]).toEqual(["Not tested", "Failed"]);
    expect(writes()).toEqual([]);
  });

  it.each([
    ["an HTTP error", () => json({ results: { "c1|alias/a": row("ok") } }, 500)],
    ["a malformed body", () => reply(200, "<html>")],
    ["JSON null", () => json(null)],
    ["a network failure", () => Promise.reject(new TypeError("offline"))],
  ])("shows every model untested after %s", async (_name, answer) => {
    routes[`GET ${RESULTS}`] = answer;
    await mount();
    expect([status("a"), status("b")]).toEqual(["Not tested", "Not tested"]);
  });

  it("keeps a live probe result over a stored one that arrives later", async () => {
    const read = deferred();
    // The card reads before and after the account resolves; each read needs its own body.
    routes[`GET ${RESULTS}`] = () => read.promise.then(() => json({ results: { "c1|alias/a": row("error", "old"), "c1|alias/b": row("skipped") } }));
    routes[`POST ${PROBE}`] = () => json({ ok: true });
    await mount();
    await click("Test a");
    await run(() => read.resolve());
    expect([status("a"), status("b")]).toEqual(["Passed", "Skipped"]);
  });

  it("drops a stored read that finishes after the account changed", async () => {
    const stale = deferred();
    // Both accounts' rows: only the cancelled flag keeps the old account's read out.
    routes[`GET ${RESULTS}`] = () => stale.promise.then(() => json({ results: { "c1|alias/a": row("ok"), "c2|alias/b": row("ok") } }));
    await mount();
    routes[`GET ${RESULTS}`] = () => json({ results: {} });
    await switchAccount("c2");
    await run(() => stale.resolve());
    expect([status("a"), status("b")]).toEqual(["Not tested", "Not tested"]);
  });

  it.each([
    ["a pending write", () => new Promise(() => {})],
    ["a rejected write", () => json({ error: "disk full" }, 500)],
    ["a failed write", () => Promise.reject(new TypeError("offline"))],
  ])("shows and saves a probe result without waiting on %s", async (_name, answer) => {
    routes[`POST ${RESULTS}`] = answer;
    routes[`POST ${PROBE}`] = () => json({ error: "no route" }, 502);
    await mount();
    await click("Test a");
    expect(status("a")).toBe("Failed");
    expect(probeError()).toContain("no route");
    expect(probeError()).not.toContain("Network error");
    expect(byLabel("Test a").disabled).toBe(false);
    expect(writes()).toStrictEqual([write({ "c1|alias/a": row("error", "no route") })]);
  });

  it("saves nothing when the probe itself never answers readably", async () => {
    routes[`POST ${PROBE}`] = () => reply(200, "<html>");
    await mount();
    await click("Test a");
    expect(probeError()).toContain("Network error");
    expect(writes()).toEqual([]);
  });

  it("saves only the rows a cancelled batch completed", async () => {
    let stream;
    routes[`POST ${BATCH}`] = () => new Response(new ReadableStream({ start(controller) { stream = controller; } }));
    await mount();
    await click("Select a");
    await click("Select b");
    await run(() => button("Test Selected").click());
    await run(() => stream.enqueue(new TextEncoder().encode('data: {"model":"alias/a","ok":true}\n\n')));
    expect(writes()).toEqual([]);
    await run(() => button("Cancel").click());
    expect([status("a"), status("b")]).toEqual(["Passed", "Not tested"]);
    expect(writes()).toStrictEqual([write({ "c1|alias/a": row("ok") })]);
  });
});
