import { afterEach, describe, expect, it, vi } from "vitest";
import { del, patch, post, put } from "../../src/shared/utils/api.js";

afterEach(() => vi.unstubAllGlobals());

// Every mutation wrapper with its own arity: [name, send, method, body].
const mutations = [
  ["post", (options) => post("/mutate", { value: 1 }, options), "POST", '{"value":1}'],
  ["put", (options) => put("/mutate", { value: 1 }, options), "PUT", '{"value":1}'],
  ["patch", (options) => patch("/mutate", { value: 1 }, options), "PATCH", '{"value":1}'],
  ["del", (options) => del("/mutate", options), "DELETE", undefined],
];

const strictAndEmpty = { strictJson: true, strictSuccessJson: true, parseEmptyJson: true, jsonParseFallback: { error: "fallback" } };

const stubFetch = (response) => {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

/** Headers have arrived, every body member records the access and any read stalls forever. */
function stalled(status, statusText = "") {
  const touched = [];
  const response = { ok: status >= 200 && status < 300, status, statusText };
  for (const member of ["body", "bodyUsed", "json", "text", "arrayBuffer", "blob", "bytes", "formData", "clone"]) {
    Object.defineProperty(response, member, {
      get() {
        touched.push(member);
        return () => new Promise(() => {});
      },
    });
  }
  return { response, touched };
}

const answered = (status, statusText, json) => ({ ok: status >= 200 && status < 300, status, statusText, json });

const rejection = (promise) => promise.then(
  (value) => { throw new Error(`expected a rejection, resolved with ${JSON.stringify(value)}`); },
  (error) => error,
);

describe.each(mutations)("%s body skip opt-ins", (_name, send, method, body) => {
  it.each([200, 201, 204, 205])("skipSuccessBody resolves null on %i without touching the body", async (status) => {
    const { response, touched } = stalled(status);
    stubFetch(response);

    await expect(send({ skipSuccessBody: true })).resolves.toBeNull();
    await expect(send({ skipSuccessBody: true, ...strictAndEmpty })).resolves.toBeNull();
    expect(touched).toEqual([]);
  });

  it("skipErrorBody throws the HTTP error with a null body without touching it", async () => {
    for (const [status, statusText, message] of [
      [503, "Service Unavailable", "Service Unavailable"],
      [500, "", "Request failed (500)"],
      [0, "", "Request failed"],
    ]) {
      const { response, touched } = stalled(status, statusText);
      stubFetch(response);

      for (const options of [{ skipErrorBody: true }, { skipErrorBody: true, ...strictAndEmpty }]) {
        const error = await rejection(send(options));
        expect(error).toBeInstanceOf(Error);
        expect(error).toMatchObject({ message, status, statusText, body: null });
      }
      expect(touched).toEqual([]);
    }
  });

  it("settles from headers while a real response stream never ends", async () => {
    const success = new Response(new ReadableStream({}), { status: 200 });
    stubFetch(success);
    await expect(send({ skipSuccessBody: true })).resolves.toBeNull();
    expect(success.bodyUsed).toBe(false);
    expect(success.body.locked).toBe(false);

    const failure = new Response(new ReadableStream({}), { status: 502, statusText: "Bad Gateway" });
    stubFetch(failure);
    await expect(send({ skipErrorBody: true })).rejects.toMatchObject({ message: "Bad Gateway", status: 502, body: null });
    expect(failure.bodyUsed).toBe(false);
    expect(failure.body.locked).toBe(false);
  });

  it("applies each skip only to its own status class", async () => {
    stubFetch(answered(422, "Unprocessable", async () => ({ error: "Denied" })));
    await expect(send({ skipSuccessBody: true })).rejects.toMatchObject({ message: "Denied", status: 422, body: { error: "Denied" } });

    stubFetch(answered(200, "OK", async () => ({ saved: true })));
    await expect(send({ skipErrorBody: true })).resolves.toEqual({ saved: true });

    const parseError = new SyntaxError("malformed body");
    const malformed = async () => { throw parseError; };
    stubFetch(answered(200, "OK", malformed));
    await expect(send({ skipErrorBody: true, strictSuccessJson: true })).rejects.toBe(parseError);
    stubFetch(answered(500, "Server Error", malformed));
    await expect(send({ skipSuccessBody: true, strictJson: true })).rejects.toBe(parseError);
  });

  it.each([
    ["absent", {}],
    ["false", { skipSuccessBody: false, skipErrorBody: false }],
    ["null options", null],
  ])("keeps reading both bodies when the skips are %s", async (_label, options) => {
    const successJson = vi.fn(async () => ({ saved: true }));
    stubFetch(answered(200, "OK", successJson));
    await expect(send(options)).resolves.toEqual({ saved: true });
    expect(successJson).toHaveBeenCalledTimes(1);

    const errorJson = vi.fn(async () => ({ error: "Denied" }));
    stubFetch(answered(403, "Forbidden", errorJson));
    await expect(send(options)).rejects.toMatchObject({ message: "Denied", status: 403, body: { error: "Denied" } });
    expect(errorJson).toHaveBeenCalledTimes(1);
  });

  it.each([200, 503])("lets abort win over the %i body skip before and after fetch", async (status) => {
    const options = { skipSuccessBody: true, skipErrorBody: true };
    const reason = new Error("cancelled");

    const early = stalled(status);
    const unused = stubFetch(early.response);
    const aborted = new AbortController();
    aborted.abort(reason);
    await expect(send({ ...options, signal: aborted.signal })).rejects.toBe(reason);
    expect(unused).not.toHaveBeenCalled();

    const late = stalled(status);
    const controller = new AbortController();
    const fetchMock = vi.fn(async () => {
      controller.abort(reason);
      return late.response;
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(send({ ...options, signal: controller.signal })).rejects.toBe(reason);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(late.touched).toEqual([]);
  });

  it("keeps the post-parse abort guard for the body that is not skipped", async () => {
    for (const [status, options] of [[200, { skipErrorBody: true }], [500, { skipSuccessBody: true }]]) {
      const controller = new AbortController();
      const reason = new Error("cancelled while parsing");
      stubFetch(answered(status, "", async () => {
        controller.abort(reason);
        return { error: "late" };
      }));
      await expect(send({ ...options, signal: controller.signal })).rejects.toBe(reason);
    }
  });

  it("strips both skips and preserves headers, serialization, signal and other options", async () => {
    const signal = new AbortController().signal;
    const options = { skipSuccessBody: true, skipErrorBody: true, signal, cache: "no-store" };

    for (const headers of [
      { "content-type": "text/plain", "x-test": "yes" },
      [["content-type", "text/plain"], ["x-test", "yes"]],
      new Headers({ "content-type": "text/plain", "x-test": "yes" }),
    ]) {
      const fetchMock = stubFetch(stalled(200).response);
      await send({ ...options, headers });
      expect(fetchMock).toHaveBeenCalledWith("/mutate", {
        method, signal, cache: "no-store", body, headers: { "content-type": "text/plain", "x-test": "yes" },
      });
      const [, init] = fetchMock.mock.calls[0];
      expect(init).not.toHaveProperty("skipSuccessBody");
      expect(init).not.toHaveProperty("skipErrorBody");
      expect(init.signal).toBe(signal);
    }

    const defaulted = stubFetch(stalled(200).response);
    await send({ skipSuccessBody: true });
    expect(defaulted.mock.calls[0][1].headers).toEqual({ "Content-Type": "application/json" });

    const bare = stubFetch(stalled(200).response);
    await send({ skipErrorBody: false, skipSuccessBody: true, defaultHeaders: false });
    expect(bare.mock.calls[0][1]).not.toHaveProperty("headers");
    expect(bare.mock.calls[0][1]).not.toHaveProperty("skipErrorBody");
    expect(bare.mock.calls[0][1].body).toBe(body);
  });
});
