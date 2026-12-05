// Context-limit preflight stage extracted from runChatCore.
//
// Drives the real prepare/check functions with a synthetic executor and
// runtime. Only the token counter is wrapped so a test can defer or reject it;
// every other dependency (limit resolution, live-limit cache) is real.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ countInputTokens: vi.fn() }));

vi.mock("../../open-sse/handlers/countTokensCore.js", async (importOriginal) => ({
  ...(await importOriginal()),
  countInputTokens: mocks.countInputTokens,
}));

const { prepareContextPreflight, checkContextPreflight } = await import("../../open-sse/handlers/chatCore/contextPreflight.js");

const PROVIDER = "ollama-local";
const MODEL = "stage-test-model";

function prepare(modelCapabilities) {
  return prepareContextPreflight({
    provider: PROVIDER,
    cleanModel: MODEL,
    credentials: null,
    connectionId: "conn-1",
    // Supplying the catalog entry keeps the real resolver off the network.
    ollamaCatalogModel: { capabilities: null },
    requestContext: Object.freeze({ catalogModel: MODEL, modelCapabilities }),
    effectiveModelCapabilities: { vision: true },
    sourceFormat: "openai",
    finalFormat: "openai",
    targetFormat: "openai",
    passthrough: false,
  });
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function harness(prepared, events = []) {
  const executor = {
    resolveEffectiveOutputReservation: vi.fn(function () {
      events.push("reserve");
      return 100;
    }),
  };
  const translatedBody = { messages: [{ role: "user", content: "hi" }] };
  const abortSignal = new AbortController().signal;
  const input = {
    ...prepared,
    translatedBody,
    executor,
    provider: PROVIDER,
    cleanModel: MODEL,
    credentials: null,
    abortSignal,
    log: { warn: vi.fn(() => events.push("warn")) },
    runtime: { appendRequestLog: vi.fn(() => { events.push("requestLog"); return Promise.resolve(); }) },
    connectionId: "conn-1",
    settleQuota: vi.fn(async () => { events.push("settle"); }),
    finishTimeline: vi.fn(() => events.push("timeline")),
    createErrorResult: vi.fn((status, message) => { events.push("error"); return { success: false, status, error: message }; }),
  };
  return { input, executor, translatedBody, abortSignal, events };
}

describe("context preflight stage", () => {
  beforeEach(() => {
    mocks.countInputTokens.mockReset();
  });

  it("skips counting and reservation when the limit is unknown", async () => {
    const prepared = prepare(undefined);
    expect(prepared.preflightLimits.known).toBe(false);
    expect(prepared.preflightCaps.contextWindow).toBeUndefined();
    const { input, executor } = harness(prepared);

    await expect(checkContextPreflight(input)).resolves.toBeNull();
    expect(executor.resolveEffectiveOutputReservation).not.toHaveBeenCalled();
    expect(mocks.countInputTokens).not.toHaveBeenCalled();
    expect(input.settleQuota).not.toHaveBeenCalled();
  });

  it("reserves against the frozen prepared context on the executor receiver", async () => {
    const prepared = prepare({ contextWindow: 1000 });
    expect(Object.isFrozen(prepared.requestContext)).toBe(true);
    expect(prepared.requestContext.modelCapabilities).toBe(prepared.preflightCaps);
    expect(prepared.requestContext.upstreamBodyFormat).toBe("openai");
    expect(prepared.preflightCaps.contextWindow).toBe(1000);
    expect(Object.keys(prepared.preflightCaps)).not.toContain("customKeys");
    expect([...prepared.preflightCaps.customKeys]).toEqual(["contextWindow"]);
    mocks.countInputTokens.mockResolvedValue({ tokens: 10 });
    const { input, executor, translatedBody } = harness(prepared);

    await expect(checkContextPreflight(input)).resolves.toBeNull();
    const reserve = executor.resolveEffectiveOutputReservation;
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(reserve.mock.contexts[0]).toBe(executor);
    expect(reserve.mock.calls[0][0]).toBe(translatedBody);
    expect(reserve.mock.calls[0][1]).toBe(prepared.requestContext);
  });

  it("settles quota before logging and rejecting a deferred over-limit count", async () => {
    const prepared = prepare({ contextWindow: 1000 });
    const count = deferred();
    const settle = deferred();
    mocks.countInputTokens.mockReturnValue(count.promise);
    const { input, events } = harness(prepared);
    input.settleQuota = vi.fn(() => { events.push("settle"); return settle.promise; });

    const pending = checkContextPreflight(input);
    await Promise.resolve();
    // Reservation precedes counting; nothing else runs while the count is open.
    expect(events).toEqual(["reserve"]);
    count.resolve({ tokens: 950 });
    await vi.waitFor(() => expect(input.settleQuota).toHaveBeenCalledWith(false, "context_limit"));
    expect(events).toEqual(["reserve", "warn", "settle"]);
    expect(input.runtime.appendRequestLog).not.toHaveBeenCalled();
    expect(input.finishTimeline).not.toHaveBeenCalled();
    expect(input.createErrorResult).not.toHaveBeenCalled();

    settle.resolve();
    const result = await pending;
    expect(events).toEqual(["reserve", "warn", "settle", "requestLog", "timeline", "error"]);
    expect(result).toEqual({
      success: false,
      status: 400,
      error: `input is too long: 1050 tokens required (950 input + 100 output reservation) exceeds the 1000-token context length of ${PROVIDER}/${MODEL}`,
    });
    expect(input.runtime.appendRequestLog).toHaveBeenCalledWith({
      model: MODEL, provider: PROVIDER, connectionId: "conn-1", status: "REJECTED (context limit)",
    });
    expect(input.finishTimeline).toHaveBeenCalledWith("error", "error", "input exceeds context window");
  });

  it("propagates a count rejection without settling or logging", async () => {
    const prepared = prepare({ contextWindow: 1000 });
    const failure = new Error("count failed");
    mocks.countInputTokens.mockRejectedValue(failure);
    const { input } = harness(prepared);

    await expect(checkContextPreflight(input)).rejects.toBe(failure);
    expect(input.settleQuota).not.toHaveBeenCalled();
    expect(input.runtime.appendRequestLog).not.toHaveBeenCalled();
    expect(input.finishTimeline).not.toHaveBeenCalled();
    expect(input.createErrorResult).not.toHaveBeenCalled();
  });

  it("forwards the exact abort signal and body to the token counter", async () => {
    const prepared = prepare({ contextWindow: 1000 });
    mocks.countInputTokens.mockResolvedValue({ tokens: 1 });
    const { input, abortSignal, translatedBody } = harness(prepared);

    await checkContextPreflight(input);
    const args = mocks.countInputTokens.mock.calls[0][0];
    expect(args.signal).toBe(abortSignal);
    expect(args.body).toBe(translatedBody);
    expect(args.modelInfo).toEqual({ provider: PROVIDER, model: MODEL });
    expect(args.log).toBe(input.log);
  });
});
