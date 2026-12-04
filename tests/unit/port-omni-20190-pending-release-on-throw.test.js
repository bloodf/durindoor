import { beforeEach, describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";

const db = vi.hoisted(() => ({
  trackPendingRequest: vi.fn(() => "request-1"),
  finishActiveSession: vi.fn(),
  appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: vi.fn(async () => {}),
}));

vi.mock("@/lib/usageDb.js", () => db);

import { getSettings, updateProviderConnection } from "@/lib/localDb.js";
import { resolveConnectionTimeoutMs } from "@/lib/providers/requestTimeout";
import { formatRequestLine } from "../../src/sse/utils/logger.js";
import { resolveCompressionConfig } from "@/shared/utils/compressionConfig.js";
import { resolveProviderPrefix } from "@/shared/utils/providerPrefix.js";

// chatCore persists, reads settings and formats its request line only through
// the injected runtime; the usageDb members stay the mocked ones.
const runtime = {
  startTimelineTrace: () => null,
  recordTimelineEvent: () => {},
  finishTimelineTrace: () => {},
  trackPendingRequest: db.trackPendingRequest,
  finishActiveSession: db.finishActiveSession,
  appendRequestLog: db.appendRequestLog,
  saveRequestDetail: db.saveRequestDetail,
  saveRequestUsage: db.saveRequestUsage,
  updateProviderConnection,
  getSettings,
  resolveConnectionTimeoutMs,
  formatRequestLine,
  resolveCompressionConfig,
  resolveProviderPrefix,
};

const { handleChatCore } = await import("../../open-sse/handlers/chatCore.js");

const failure = new Error("proxy log sink failed");

// The proxy log line runs after the pending row is registered and before dispatch.
const request = () => ({
  body: { model: "llama3", stream: false, messages: [{ role: "user", content: "hello" }] },
  modelInfo: { provider: "ollama-local", model: "llama3" },
  credentials: { apiKey: "", providerSpecificData: { vercelRelayUrl: "https://relay.example.test" } },
  log: {
    debug: vi.fn(),
    warn: vi.fn(),
    info: vi.fn((tag) => {
      if (tag === "PROXY") throw failure;
    }),
  },
  connectionId: "conn-1",
  clientRawRequest: { endpoint: "/v1/chat/completions", body: {}, headers: {} },
  runtime,
});

describe("OmniRoute #20190 - pending request row after an unexpected throw", () => {
  beforeEach(() => {
    db.trackPendingRequest.mockClear();
    db.finishActiveSession.mockClear();
  });

  it("releases the pending row and rethrows the same error", async () => {
    await expect(handleChatCore(request())).rejects.toBe(failure);

    const states = db.trackPendingRequest.mock.calls.map((call) => call[3]);
    expect(states).toEqual([true, false]);
    expect(db.finishActiveSession).toHaveBeenCalledWith({ requestId: "request-1", status: "error" });
  });

  it("rejects a call without an injected runtime before any side effect", async () => {
    const { runtime: _runtime, ...withoutRuntime } = request();

    await expect(handleChatCore(withoutRuntime)).rejects.toThrow(TypeError);
    expect(db.trackPendingRequest).not.toHaveBeenCalled();
    expect(db.finishActiveSession).not.toHaveBeenCalled();
  });
});
