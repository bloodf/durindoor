import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  trackPendingRequest: vi.fn(),
  finishActiveSession: vi.fn(),
  appendRequestLog: vi.fn(),
  saveRequestDetail: vi.fn(),
  saveRequestUsage: vi.fn(),
  updateProviderConnection: vi.fn(),
  getSettings: vi.fn(),
  resolveConnectionTimeoutMs: vi.fn(),
  formatRequestLine: vi.fn(),
  startTimelineTrace: vi.fn(),
  recordTimelineEvent: vi.fn(),
  finishTimelineTrace: vi.fn(),
  handleChatCore: vi.fn(),
}));

vi.mock("@/lib/db/repos/proxyTimelineRepo.js", () => ({
  startTrace: mocks.startTimelineTrace,
  record: mocks.recordTimelineEvent,
  finishTrace: mocks.finishTimelineTrace,
}));
vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: mocks.trackPendingRequest,
  finishActiveSession: mocks.finishActiveSession,
  appendRequestLog: mocks.appendRequestLog,
  saveRequestDetail: mocks.saveRequestDetail,
  saveRequestUsage: mocks.saveRequestUsage,
}));
vi.mock("@/lib/localDb.js", () => ({
  updateProviderConnection: mocks.updateProviderConnection,
  getSettings: mocks.getSettings,
}));
vi.mock("@/lib/providers/requestTimeout", () => ({
  resolveConnectionTimeoutMs: mocks.resolveConnectionTimeoutMs,
}));
vi.mock("../../src/sse/utils/logger.js", () => ({
  formatRequestLine: mocks.formatRequestLine,
}));
vi.mock("../../open-sse/handlers/chatCore.js", () => ({
  handleChatCore: mocks.handleChatCore,
}));

import {
  CHAT_CORE_RUNTIME_MEMBERS,
  assertChatCoreRuntime,
} from "../../open-sse/handlers/chatCore/runtime.js";
import { chatCoreRuntime, handleAppChatCore } from "../../src/sse/services/chatCoreRuntime.js";

const EXPECTED_MEMBERS = [
  "trackPendingRequest",
  "finishActiveSession",
  "appendRequestLog",
  "saveRequestDetail",
  "saveRequestUsage",
  "updateProviderConnection",
  "getSettings",
  "resolveConnectionTimeoutMs",
  "formatRequestLine",
  "startTimelineTrace",
  "recordTimelineEvent",
  "finishTimelineTrace",
];

const completeRuntime = () => Object.fromEntries(EXPECTED_MEMBERS.map((name) => [name, () => {}]));

const missingError = (names) => new TypeError(`chatCore runtime is missing: ${names.join(", ")}`);

function thrownBy(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected a throw");
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("chat core runtime contract", () => {
  it("declares a frozen member list", () => {
    expect(CHAT_CORE_RUNTIME_MEMBERS).toEqual(EXPECTED_MEMBERS);
    expect(Object.isFrozen(CHAT_CORE_RUNTIME_MEMBERS)).toBe(true);
  });

  it.each([
    ["no runtime", undefined],
    ["a null runtime", null],
    ["an empty runtime", {}],
  ])("lists every member for %s", (_label, runtime) => {
    const error = thrownBy(() => assertChatCoreRuntime(runtime));
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toBe(missingError(EXPECTED_MEMBERS).message);
  });

  it("lists only the absent members of a partial runtime", () => {
    const runtime = completeRuntime();
    delete runtime.finishActiveSession;
    delete runtime.getSettings;
    const error = thrownBy(() => assertChatCoreRuntime(runtime));
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toBe(missingError(["finishActiveSession", "getSettings"]).message);
  });

  it("treats non-function members as missing", () => {
    const runtime = {
      ...completeRuntime(),
      appendRequestLog: "append",
      saveRequestUsage: {},
      formatRequestLine: null,
    };
    const error = thrownBy(() => assertChatCoreRuntime(runtime));
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toBe(
      missingError(["appendRequestLog", "saveRequestUsage", "formatRequestLine"]).message,
    );
  });

  it("returns the same object when complete, including async members", () => {
    const runtime = { ...completeRuntime(), getSettings: async () => ({}) };
    expect(assertChatCoreRuntime(runtime)).toBe(runtime);
  });

  it("requires only the requested subset", () => {
    const runtime = { getSettings: () => {} };
    expect(assertChatCoreRuntime(runtime, ["getSettings"])).toBe(runtime);
    expect(() => assertChatCoreRuntime(runtime, ["getSettings", "saveRequestDetail"]))
      .toThrow(missingError(["saveRequestDetail"]).message);
  });
});

describe("app chat core runtime adapter", () => {
  it("is frozen and has exactly the contract members", () => {
    expect(Object.isFrozen(chatCoreRuntime)).toBe(true);
    expect(Object.keys(chatCoreRuntime).sort()).toEqual([...CHAT_CORE_RUNTIME_MEMBERS].sort());
    expect(assertChatCoreRuntime(chatCoreRuntime)).toBe(chatCoreRuntime);
  });

  it.each(EXPECTED_MEMBERS)("%s forwards arguments and the return value", (name) => {
    const args = [{ first: true }, "second", 3, false, null, { sixth: true }, "seventh"];
    const result = { from: name };
    mocks[name].mockReturnValue(result);

    expect(chatCoreRuntime[name](...args)).toBe(result);
    expect(mocks[name]).toHaveBeenCalledExactlyOnceWith(...args);
  });

  it("binds the runtime in handleAppChatCore without mutating the options", () => {
    const options = { body: { model: "m" }, connectionId: "c1", runtime: { stale: true } };
    const result = Promise.resolve({ success: true });
    mocks.handleChatCore.mockReturnValue(result);

    expect(handleAppChatCore(options)).toBe(result);
    expect(mocks.handleChatCore).toHaveBeenCalledOnce();
    const [passed] = mocks.handleChatCore.mock.calls[0];
    expect(passed.runtime).toBe(chatCoreRuntime);
    expect(passed.body).toBe(options.body);
    expect(passed.connectionId).toBe("c1");
    expect(options.runtime).toEqual({ stale: true });
  });
});
