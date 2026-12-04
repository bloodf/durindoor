import { afterEach, describe, expect, it, vi } from "vitest";
import { del, patch, post, put } from "../../src/shared/utils/api.js";

afterEach(() => vi.unstubAllGlobals());

const parseError = () => new SyntaxError("malformed body");
const rejects = () => async () => { throw parseError(); };
const ok = (json) => ({ ok: true, status: 200, json });
const failure = (status, statusText, json) => ({ ok: false, status, statusText, json });

// Every mutation wrapper with its own arity: [name, send, method, body].
const mutations = [
  ["post", (url, options) => post(url, { value: 1 }, options), "POST", '{"value":1}'],
  ["put", (url, options) => put(url, { value: 1 }, options), "PUT", '{"value":1}'],
  ["patch", (url, options) => patch(url, { value: 1 }, options), "PATCH", '{"value":1}'],
  ["del", (url, options) => del(url, options), "DELETE", undefined],
];

describe("mutation jsonParseFallback opt-in", () => {
  it.each(mutations)("%s returns the fallback for a malformed body and null for a literal null", async (_name, send, method, body) => {
    const fallback = { recovered: true };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(ok(rejects()))
      .mockResolvedValueOnce(ok(async () => null));
    vi.stubGlobal("fetch", fetchMock);

    await expect(send("/mutate", { jsonParseFallback: fallback })).resolves.toBe(fallback);
    await expect(send("/mutate", { jsonParseFallback: fallback })).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init).not.toHaveProperty("jsonParseFallback");
      expect(init.method).toBe(method);
      expect(init.body).toBe(body);
      expect(init.headers).toEqual({ "Content-Type": "application/json" });
    }
  });

  it.each(mutations)("%s keeps the null default when the option is absent", async (_name, send, method, body) => {
    const fetchMock = vi.fn().mockResolvedValue(ok(rejects()));
    vi.stubGlobal("fetch", fetchMock);

    await expect(send("/mutate")).resolves.toBeNull();
    await expect(send("/mutate", {})).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init).not.toHaveProperty("jsonParseFallback");
      expect(init.method).toBe(method);
      expect(init.body).toBe(body);
    }
  });

  it.each(mutations)("%s maps a malformed error body to the fallback and keeps a literal null", async (_name, send) => {
    const fallback = { error: "fallback detail" };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(failure(500, "Server Error", rejects()))
      .mockResolvedValueOnce(failure(400, "Bad Request", async () => null))
      .mockResolvedValueOnce(failure(503, "", rejects()));
    vi.stubGlobal("fetch", fetchMock);

    const malformed = await send("/mutate", { jsonParseFallback: fallback }).catch((thrown) => thrown);
    expect(malformed).toBeInstanceOf(Error);
    expect(malformed.body).toBe(fallback);
    expect(malformed.message).toBe("fallback detail");
    expect(malformed.status).toBe(500);
    expect(malformed.statusText).toBe("Server Error");

    const literalNull = await send("/mutate", { jsonParseFallback: fallback }).catch((thrown) => thrown);
    expect(literalNull).toBeInstanceOf(Error);
    expect(literalNull.body).toBeNull();
    expect(literalNull.message).toBe("Bad Request");
    expect(literalNull.status).toBe(400);

    const emptyFallback = await send("/mutate", { jsonParseFallback: {} }).catch((thrown) => thrown);
    expect(emptyFallback).toBeInstanceOf(Error);
    expect(emptyFallback.body).toEqual({});
    expect(emptyFallback.message).toBe("Request failed (503)");
    expect(emptyFallback.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each(mutations)("%s lets strict parsing reject the original error on OK responses", async (_name, send) => {
    const error = parseError();
    const fetchMock = vi.fn().mockResolvedValue(ok(async () => { throw error; }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(send("/mutate", { strictJson: true, jsonParseFallback: { recovered: true } })).rejects.toBe(error);
    await expect(send("/mutate", { strictSuccessJson: true, jsonParseFallback: { recovered: true } })).rejects.toBe(error);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(mutations)("%s applies the fallback to a non-OK body unless strictJson is set", async (_name, send) => {
    const error = parseError();
    const fallback = { error: "fallback detail" };
    const fetchMock = vi.fn().mockResolvedValue(failure(500, "Server Error", async () => { throw error; }));
    vi.stubGlobal("fetch", fetchMock);

    const tolerant = await send("/mutate", { strictSuccessJson: true, jsonParseFallback: fallback }).catch((thrown) => thrown);
    expect(tolerant).toBeInstanceOf(Error);
    expect(tolerant.body).toBe(fallback);
    expect(tolerant.message).toBe("fallback detail");
    expect(tolerant.status).toBe(500);

    await expect(send("/mutate", { strictJson: true, jsonParseFallback: fallback })).rejects.toBe(error);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(mutations)("%s skips 204/205 bodies unless parseEmptyJson opts in", async (_name, send) => {
    const json = vi.fn(rejects());
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    for (const status of [204, 205]) {
      fetchMock.mockResolvedValue({ ok: true, status, json });
      await expect(send("/mutate", { jsonParseFallback: "fallback" })).resolves.toBeNull();
      expect(json).not.toHaveBeenCalled();
      await expect(send("/mutate", { parseEmptyJson: true, jsonParseFallback: "fallback" })).resolves.toBe("fallback");
      expect(json).toHaveBeenCalledTimes(1);
      json.mockResolvedValueOnce(null);
      await expect(send("/mutate", { parseEmptyJson: true, jsonParseFallback: "fallback" })).resolves.toBeNull();
      expect(json).toHaveBeenCalledTimes(2);
      json.mockClear();
    }
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it("strips jsonParseFallback from the fetch init and forwards every other option", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(async () => ({ saved: true })));
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;

    await expect(put("/mutate", { value: 1 }, {
      jsonParseFallback: { recovered: true }, signal, cache: "no-store", headers: { "X-Test": "yes" },
    })).resolves.toEqual({ saved: true });

    expect(fetchMock).toHaveBeenCalledWith("/mutate", {
      method: "PUT", signal, cache: "no-store",
      headers: { "Content-Type": "application/json", "X-Test": "yes" },
      body: '{"value":1}',
    });
  });

  it("keeps null options working for every mutation wrapper", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(rejects()));
    vi.stubGlobal("fetch", fetchMock);

    await expect(post("/mutate", { value: 1 }, null)).resolves.toBeNull();
    await expect(put("/mutate", { value: 1 }, null)).resolves.toBeNull();
    await expect(patch("/mutate", { value: 1 }, null)).resolves.toBeNull();
    await expect(del("/mutate", null)).resolves.toBeNull();

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(["POST", "PUT", "PATCH", "DELETE"]);
    expect(fetchMock.mock.calls.map(([, init]) => init.body)).toEqual(['{"value":1}', '{"value":1}', '{"value":1}', undefined]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init).not.toHaveProperty("jsonParseFallback");
      expect(init.headers).toEqual({ "Content-Type": "application/json" });
    }
  });
});
