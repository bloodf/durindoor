import { afterEach, beforeEach, expect, it, vi } from "vitest";

const wire = vi.hoisted(() => vi.fn());
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: wire }));
import { BaseExecutor } from "../../open-sse/executors/base.js";
import { createRequestSender } from "../../open-sse/executors/sendRequest.js";

const executor = () => new BaseExecutor("abort-fixture", {
  baseUrl: "https://fixture.invalid/request", timeoutMs: 1000, retry: {},
});
const run = (signal, extra = {}) => executor().execute({
  model: "fixture", body: {}, stream: false, credentials: { apiKey: "fixture-secret" }, signal, ...extra,
});
const abortingWire = (_url, { signal }) => new Promise((resolve, reject) => {
  const onAbort = () => reject(signal.reason);
  if (signal.aborted) onAbort();
  else signal.addEventListener("abort", onAbort, { once: true });
});
const thrown = async (promise) => {
  try { await promise; throw new Error("expected rejection"); } catch (error) { return error; }
};
const shape = (error) => ({ name: error.name, code: error.code, cause: error.cause, errorKind: error.errorKind, status: error.status });

beforeEach(() => { wire.mockReset(); wire.mockImplementation(abortingWire); });
afterEach(() => vi.restoreAllMocks());

it("pre-aborted caller does not dispatch", async () => {
  const controller = new AbortController();
  const reason = new DOMException("caller", "AbortError");
  controller.abort(reason);
  const error = await thrown(run(controller.signal));
  expect(error).toBe(reason);
  expect(shape(error)).toEqual({ name: "AbortError", code: 20, cause: undefined, errorKind: undefined, status: undefined });
  expect(wire).not.toHaveBeenCalled();
});

it("pre-aborted typed deadline keeps its reason and does not dispatch", async () => {
  const controller = new AbortController();
  const reason = Object.assign(new Error("body deadline"), { name: "BodyTimeoutError", code: "UND_ERR_BODY_TIMEOUT" });
  controller.abort(reason);
  const error = await thrown(run(controller.signal));
  expect(error).toBe(reason);
  expect(shape(error)).toEqual({ name: "BodyTimeoutError", code: "UND_ERR_BODY_TIMEOUT", cause: undefined, errorKind: undefined, status: undefined });
  expect(wire).not.toHaveBeenCalled();
});

it("caller AbortError during fetch retains the reason and stops dispatch", async () => {
  const controller = new AbortController();
  const reason = new DOMException("caller", "AbortError");
  const pending = run(controller.signal);
  controller.abort(reason);
  const error = await thrown(pending);
  expect(error).toBe(reason);
  expect(shape(error)).toEqual({ name: "AbortError", code: 20, cause: undefined, errorKind: "aborted", status: undefined });
  expect(wire).toHaveBeenCalledTimes(1);
  expect(wire.mock.calls[0][1].redirect).toBe("error");
});

it("caller arbitrary Error becomes a generic abort without leaking its message", async () => {
  const controller = new AbortController();
  const pending = run(controller.signal);
  controller.abort(new Error("fixture-secret"));
  const error = await thrown(pending);
  expect(shape(error)).toEqual({ name: "AbortError", code: 20, cause: undefined, errorKind: "aborted", status: undefined });
  expect(error.message).toBe("Provider request aborted");
  expect(wire).toHaveBeenCalledTimes(1);
});

// A deadline the caller composed into its own signal stays a deadline at the
// executor boundary: the reason keeps its name and code, and it is never
// relabeled with the generic "aborted" kind.
it("preserves a composed AbortSignal.timeout reason at the executor boundary", async () => {
  const signal = AbortSignal.any([new AbortController().signal, AbortSignal.timeout(10)]);
  const error = await thrown(run(signal));
  expect(shape(error)).toEqual({ name: "TimeoutError", code: 23, cause: undefined, errorKind: undefined, status: undefined });
  expect(error).toBe(signal.reason);
  expect(wire).toHaveBeenCalledTimes(1);
});

it("preserves a body deadline reason at the executor boundary", async () => {
  const controller = new AbortController();
  const reason = Object.assign(new Error("body deadline"), { name: "BodyTimeoutError", code: "UND_ERR_BODY_TIMEOUT" });
  const pending = run(controller.signal);
  controller.abort(reason);
  const error = await thrown(pending);
  expect(shape(error)).toEqual({ name: "BodyTimeoutError", code: "UND_ERR_BODY_TIMEOUT", cause: undefined, errorKind: undefined, status: undefined });
  expect(error).toBe(reason);
  expect(wire).toHaveBeenCalledTimes(1);
});

it("classifies its own header deadline as connect_timeout", async () => {
  const error = await thrown(run(undefined, { requestPolicy: { headerTimeoutMs: 10 } }));
  expect(shape(error)).toEqual({ name: "TimeoutError", code: 23, cause: undefined, errorKind: "connect_timeout", status: undefined });
  expect(wire).toHaveBeenCalledTimes(1);
});

it("clears the owned header timer after successful headers", async () => {
  wire.mockResolvedValue(new Response("ok", { status: 200 }));
  const clear = vi.spyOn(globalThis, "clearTimeout");
  const result = await run(undefined);
  expect(result.response.status).toBe(200);
  expect(clear).toHaveBeenCalled();
  expect(wire).toHaveBeenCalledTimes(1);
});

// BaseExecutor does not pass sendRequest's transport option. Exercise that
// boundary separately; this does not establish an executor transport result.
it("selected transport normalizes a body deadline and clears its abort listener", async () => {
  const controller = new AbortController();
  let transportSignal;
  let rejectTransport;
  const transport = vi.fn(({ signal }) => {
    transportSignal = signal;
    return new Promise((_resolve, reject) => { rejectTransport = reject; });
  });
  const sender = createRequestSender({ headerTimeoutMs: 1000 });
  const pending = sender.sendRequest("https://fixture.invalid/request", { signal: controller.signal }, null, { transport });
  expect(transport).toHaveBeenCalledTimes(1);
  const remove = vi.spyOn(transportSignal, "removeEventListener");
  controller.abort(Object.assign(new Error("body deadline"), { name: "BodyTimeoutError", code: "UND_ERR_BODY_TIMEOUT" }));
  const error = await thrown(pending);
  expect(shape(error)).toEqual({ name: "AbortError", code: 20, cause: undefined, errorKind: undefined, status: undefined });
  rejectTransport(new Error("transport closed"));
  await Promise.resolve();
  await Promise.resolve();
  expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  expect(wire).not.toHaveBeenCalled();
});
