/**
 * #2305: the suggested-models read on the shared JSON client. The module and the
 * client are real; only fetch is synthetic.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FETCHER = { url: "https://models.example.test/v1/models?a=1&b=x y#f", type: "openai free" };
const ENDPOINT =
  "/api/providers/suggested-models?url=https%3A%2F%2Fmodels.example.test%2Fv1%2Fmodels%3Fa%3D1%26b%3Dx+y%23f&type=openai+free";
const MODELS = [{ id: "a", name: "A", contextLength: 8 }];

let fetchSuggestedModels;
let CACHE_TTL_MS;
let fetchMock;

/** A real Response with a spy on its body reader. */
const reply = (status, text) => {
  const response = new Response(text, { status });
  vi.spyOn(response, "json");
  return response;
};
const json = (body, status = 200) => reply(status, JSON.stringify(body));
const answer = (...responses) => {
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
};
const read = (options) => fetchSuggestedModels(FETCHER, options);
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A failed read resolves [] and leaves nothing cached: the next read goes out again. */
const expectUncachedFailure = async () => {
  expect(await read()).toEqual([]);
  answer(json({ data: MODELS }));
  expect(await read()).toEqual(MODELS);
  expect(fetchMock).toHaveBeenCalledTimes(2);
};

beforeEach(async () => {
  // The cache is module state; each test gets its own copy of the module.
  vi.resetModules();
  ({ fetchSuggestedModels, CACHE_TTL_MS } = await import("../../src/shared/utils/providerModelsFetcher.js"));
  fetchMock = vi.fn(async () => { throw new Error("unexpected fetch"); });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("request", () => {
  it("sends a bare one-argument GET with the exact query", async () => {
    answer(json({ data: MODELS }));
    expect(await read()).toEqual(MODELS);
    expect(fetchMock.mock.calls).toEqual([[ENDPOINT]]);
  });

  it("goes through the shared client", async () => {
    const get = vi.spyOn((await import("../../src/shared/utils/api.js")).default, "get");
    answer(json({ data: MODELS }));
    await read();
    expect(get.mock.calls.map(([url]) => url)).toEqual([ENDPOINT]);
  });

  it.each([undefined, null, {}, { url: FETCHER.url }, { type: FETCHER.type }, { url: "", type: "openai" }])(
    "resolves [] without a request for %o",
    async (fetcher) => {
      expect(await fetchSuggestedModels(fetcher)).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});

describe("successful bodies", () => {
  it.each([[{}], [{ data: null }], [{ error: "Failed to fetch provider models" }], [5], ["text"], [false], [[]]])(
    "normalizes %o to [] and caches it",
    async (body) => {
      answer(json(body));
      expect(await read()).toEqual([]);
      expect(await read()).toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it.each([false, 0, ""])("returns a non-nullish data value %o as is", async (data) => {
    answer(json({ data }));
    expect(await read()).toBe(data);
  });

  it("keeps a data list that arrives with an error field", async () => {
    answer(json({ data: MODELS, error: "partial" }));
    expect(await read()).toEqual(MODELS);
  });

  it("stays pending until the body arrives", async () => {
    const body = deferred();
    answer({ ok: true, status: 200, json: () => body.promise });
    const settled = vi.fn();
    const pending = read().then(settled);
    await tick();
    expect(settled).not.toHaveBeenCalled();
    body.resolve({ data: MODELS });
    await pending;
    expect(settled).toHaveBeenCalledWith(MODELS);
  });

  it.each([204, 205])("still reads the body of a %i", async (status) => {
    const response = { ok: true, status, json: vi.fn(async () => ({ data: MODELS })) };
    answer(response);
    expect(await read()).toEqual(MODELS);
    expect(response.json).toHaveBeenCalledTimes(1);
  });
});

describe("failures", () => {
  it.each([
    ["empty 200", 200, ""],
    ["malformed 200", 200, "{not json"],
    ["HTML 200", 200, "<html></html>"],
    ["empty 204", 204, null],
    ["empty 205", 205, null],
    ["JSON null", 200, "null"],
  ])("resolves [] uncached for %s", async (_label, status, text) => {
    const response = reply(status, text);
    answer(response);
    await expectUncachedFailure();
    expect(response.json).toHaveBeenCalledTimes(1);
  });

  it.each([400, 401, 403, 404, 500, 502])("leaves the body of a %i unread", async (status) => {
    const response = json({ data: MODELS, error: "nope" }, status);
    answer(response);
    await expectUncachedFailure();
    expect(response.json).not.toHaveBeenCalled();
    expect(response.bodyUsed).toBe(false);
  });

  it("does not wait on an error body that never ends", async () => {
    answer({ ok: false, status: 500, json: vi.fn(() => new Promise(() => {})) });
    await expectUncachedFailure();
  });

  it.each([new TypeError("offline"), new DOMException("aborted", "AbortError")])(
    "resolves [] uncached when fetch rejects with %o",
    async (error) => {
      fetchMock.mockRejectedValueOnce(error);
      await expectUncachedFailure();
    },
  );

  it("resolves [] uncached when the body stream fails", async () => {
    answer({ ok: true, status: 200, json: () => Promise.reject(new TypeError("terminated")) });
    await expectUncachedFailure();
  });
});

describe("cache", () => {
  it("expires exactly at the TTL", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    answer(json({ data: MODELS }), json({ data: [] }));
    await read();
    vi.setSystemTime(CACHE_TTL_MS - 1);
    expect(await read()).toEqual(MODELS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(CACHE_TTL_MS);
    expect(await read()).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keys on both type and url", async () => {
    answer(json({ data: ["one"] }), json({ data: ["two"] }), json({ data: ["three"] }));
    const one = { url: "https://a.example.test", type: "image" };
    const two = { ...one, type: "stt" };
    const three = { ...one, url: "https://b.example.test" };
    for (const fetcher of [one, two, three, one, two, three]) await fetchSuggestedModels(fetcher);
    expect(await fetchSuggestedModels(one)).toEqual(["one"]);
    expect(await fetchSuggestedModels(two)).toEqual(["two"]);
    expect(await fetchSuggestedModels(three)).toEqual(["three"]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("force bypasses a fresh entry and replaces it", async () => {
    answer(json({ data: ["old"] }), json({ data: ["new"] }));
    await read();
    expect(await read({ force: true })).toEqual(["new"]);
    expect(await read()).toEqual(["new"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the cached entry when a forced read fails", async () => {
    answer(json({ data: MODELS }), json({ error: "down" }, 500));
    await read();
    expect(await read({ force: true })).toEqual([]);
    expect(await read()).toEqual(MODELS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("lets the read that finishes last win", async () => {
    const first = deferred();
    const second = deferred();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const older = read();
    const newer = read({ force: true });
    second.resolve(json({ data: ["newer"] }));
    expect(await newer).toEqual(["newer"]);
    first.resolve(json({ data: ["older"] }));
    expect(await older).toEqual(["older"]);
    expect(await read()).toEqual(["older"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
