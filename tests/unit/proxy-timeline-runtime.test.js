import { beforeEach, describe, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({ startTrace: vi.fn(), record: vi.fn(), finishTrace: vi.fn() }));
vi.mock("@/lib/db/repos/proxyTimelineRepo.js", () => repo);
vi.mock("../../open-sse/handlers/chatCore.js", () => ({ handleChatCore: vi.fn() }));
vi.mock("../../open-sse/services/otelTracing.js", () => ({
  isOtelEnabled: () => false,
  isOtelOnlySpan: () => false,
  otelEvent: vi.fn(), otelFinish: vi.fn(), otelFirstByte: vi.fn(), otelStart: vi.fn(),
}));

import { startTrace, record, finishTrace, attachClientFrameTap } from "../../open-sse/handlers/chatCore/proxyTimeline.js";
import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";

beforeEach(() => vi.clearAllMocks());

describe("proxy timeline runtime injection", () => {
  it("forwards persistence arguments and the trace id through the injected members", () => {
    const runtime = {
      startTimelineTrace: vi.fn(() => "trace-1"),
      recordTimelineEvent: vi.fn(),
      finishTimelineTrace: vi.fn(),
    };
    const fields = { provider: "openai" };
    const event = { type: "route" };
    const finish = { status: "ok" };
    expect(startTrace(fields, { requestId: "request-1" }, runtime)).toBe("trace-1");
    record("trace-1", event, runtime);
    finishTrace("trace-1", finish, runtime);
    expect(runtime.startTimelineTrace).toHaveBeenCalledExactlyOnceWith(fields);
    expect(runtime.recordTimelineEvent).toHaveBeenCalledExactlyOnceWith("trace-1", event);
    expect(runtime.finishTimelineTrace).toHaveBeenCalledExactlyOnceWith("trace-1", finish);
    expect(repo.startTrace).not.toHaveBeenCalled();
    expect(repo.record).not.toHaveBeenCalled();
    expect(repo.finishTrace).not.toHaveBeenCalled();
  });

  it("records client frames through the injected runtime", () => {
    const runtime = { recordTimelineEvent: vi.fn() };
    const tap = attachClientFrameTap("trace-1", "ndjson", runtime);
    tap.onClientBytes(Buffer.from('{"ok":true}\n'));
    expect(runtime.recordTimelineEvent).toHaveBeenCalledExactlyOnceWith("trace-1", {
      type: "sse_chunk", direction: "out", payload: '{"ok":true}',
    });
  });

  it.each([
    ["startTimelineTrace", (runtime) => startTrace({}, {}, runtime)],
    ["recordTimelineEvent", (runtime) => record("trace-1", {}, runtime)],
    ["finishTimelineTrace", (runtime) => finishTrace("trace-1", {}, runtime)],
    ["recordTimelineEvent", (runtime) => attachClientFrameTap("trace-1", "ndjson", runtime)],
  ])("throws a TypeError naming missing %s", (member, call) => {
    expect(() => call({})).toThrow(TypeError);
    expect(() => call({})).toThrow(`chatCore runtime is missing: ${member}`);
    expect(() => call(undefined)).toThrow(`chatCore runtime is missing: ${member}`);
  });

  it.each([
    ["startTimelineTrace", "startTrace"],
    ["recordTimelineEvent", "record"],
    ["finishTimelineTrace", "finishTrace"],
  ])("adapter %s forwards arguments and return values to %s", (member, target) => {
    const args = [{ provider: "openai" }, { status: "ok" }];
    const result = { persisted: true };
    repo[target].mockReturnValue(result);
    expect(chatCoreRuntime[member](...args)).toBe(result);
    expect(repo[target]).toHaveBeenCalledExactlyOnceWith(...args);
  });
});
