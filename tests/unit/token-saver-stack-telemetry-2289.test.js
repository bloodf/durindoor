// #2289 stack telemetry: the token-saver event must report the compression
// stack's savings (which steps ran, what each of them saved).
//
// The event stays additive: every pre-existing field (requestsObserved, rtk,
// headroom, compression, pxpipe, totals, stages) keeps its value, and the new
// `stack` key carries the stack report. Without a stack step the report is
// absent (null), never a fake saving.
import "../translator/registerAll.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runCompressionSeam } from "../../open-sse/handlers/chatCore/compressionHook.js";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(), headroom: vi.fn(), rtk: vi.fn(), pxpipe: vi.fn(), settings: {}, row: {},
  canModify: vi.fn(async () => true),
}));
vi.mock("../../open-sse/executors/index.js", () => ({ getExecutor: () => ({ noAuth: true, execute: mocks.execute }) }));
vi.mock("../../open-sse/rtk/headroom.js", async (original) => ({ ...(await original()), compressWithHeadroom: mocks.headroom }));
vi.mock("../../open-sse/rtk/pxpipe.js", async (original) => ({ ...(await original()), compressWithPxpipe: mocks.pxpipe }));
vi.mock("../../open-sse/rtk/index.js", async (original) => ({ ...(await original()), compressMessages: mocks.rtk }));
vi.mock("../../open-sse/utils/requestLogger.js", () => ({ createRequestLogger: async () => ({
  logClientRawRequest: vi.fn(), logRawRequest: vi.fn(), logTargetRequest: vi.fn(),
  logProviderResponse: vi.fn(), logConvertedResponse: vi.fn(), logError: vi.fn(),
}) }));
vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(), finishActiveSession: vi.fn(), appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}), saveRequestUsage: vi.fn(async () => {}),
}));
vi.mock("../../open-sse/handlers/chatCore/proxyTimeline.js", () => ({ startTrace: () => null, record: vi.fn(), finishTrace: vi.fn() }));
// Repository writes use an isolated in-memory row, never the real data directory.
vi.mock("@/lib/db/driver.js", () => ({ getAdapter: async () => ({
  get: () => ({ data: JSON.stringify(mocks.row) }),
  transaction: (fn) => fn(),
  run: (_sql, params) => { mocks.row = JSON.parse(params[0]); },
}) }));
vi.mock("@/lib/localDb", () => ({
  getSettings: async () => mocks.settings, updateSettings: vi.fn(),
  updateSettingsWithPasswordEpoch: vi.fn(), PasswordEpochMismatchError: class extends Error {},
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: vi.fn() }) }));
vi.mock("@/lib/network/outboundProxy", () => ({ applyOutboundProxyEnv: vi.fn() }));
vi.mock("@/dashboardGuard", () => ({ hasValidCliToken: async () => false, isOperatorRequest: async () => true }));
vi.mock("@/lib/settings/settingsPatchAuth", async (original) => ({ ...(await original()), canModifySecurityCriticalSettings: mocks.canModify }));

const { handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");

const body = () => ({ model: "gpt-4o", stream: false, messages: [{ role: "user", content: "Please help me understand all of the repeated words repeated words. ".repeat(12) }] });
const STACK_FLAGS = { compressionEnabled: true, compressionEngines: { caveman: { enabled: true } }, cavemanEnabled: true, cavemanLevel: "full" };

async function run(flags = {}) {
  const events = [];
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), line: vi.fn() };
  const result = await handleChatCore({
    body: body(), modelInfo: { provider: "openai", model: "gpt-4o" },
    credentials: {}, log, connectionId: "private-test", rtkEnabled: false,
    headroomEnabled: false, pxpipeEnabled: false, cavemanEnabled: false,
    clientRawRequest: { endpoint: "/v1/chat/completions", headers: {} },
    onTokenSaverEvent: (event) => events.push(event), ...flags,
  });
  expect(result.response.status).toBe(200);
  return { result, events, log };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.row = {};
  mocks.settings = { password: "private-test-hash", headroomEnabled: false };
  mocks.headroom.mockResolvedValue(null);
  mocks.rtk.mockReturnValue(null);
  mocks.pxpipe.mockResolvedValue(null);
  mocks.canModify.mockResolvedValue(true);
  mocks.execute.mockImplementation(async () => ({
    response: Response.json({ id: "private-test", object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] }),
    url: "https://provider.invalid", headers: {}, transformedBody: null,
  }));
});

describe("#2289 token-saver stack telemetry", () => {
  it("reports the stack savings and the per-step breakdown in the event", async () => {
    const { events } = await run(STACK_FLAGS);
    expect(events).toHaveLength(1);
    const event = events[0];

    // The stack report: credited steps, per-step savings and the overall delta.
    expect(event.stack).not.toBeNull();
    expect(event.stack.engines).toEqual(["caveman"]);
    expect(event.stack.steps).toHaveLength(1);
    expect(event.stack.steps[0]).toMatchObject({ engine: "caveman" });
    expect(event.stack.steps[0].tokensBefore).toBeGreaterThan(0);
    expect(event.stack.steps[0].tokensSaved).toBeGreaterThan(0);
    expect(event.stack.tokensSaved).toBeGreaterThan(0);
    expect(event.stack.savingsPercent).toBeGreaterThan(0);

    // The stack report agrees with the aggregate the event already carried.
    expect(event.stack.tokensSaved).toBe(event.compression.tokensSaved);
    expect(event.stack.engines.every((id) => event.stages.includes(id))).toBe(true);
  });

  it("keeps every pre-existing event field unchanged", async () => {
    const { events } = await run(STACK_FLAGS);
    const { stack, ...preExisting } = events[0];

    // `stack` is the only addition: the pre-existing field set is untouched.
    expect(Object.keys(preExisting).sort()).toEqual([
      "compression", "headroom", "pxpipe", "requestsObserved", "rtk", "stages", "totals",
    ]);
    expect(preExisting).toEqual({
      requestsObserved: 1,
      rtk: { requestsWithHits: 0, hits: 0, bytesBefore: 0, bytesAfter: 0, bytesSaved: 0 },
      headroom: {
        state: "disabled", tokensBefore: 0, tokensAfter: 0, tokensSaved: 0,
        bodyBytesBefore: 0, bodyBytesAfter: 0, phantomSavings: 0, diagnostic: null,
      },
      pxpipe: { applied: 0, tokensBeforeEst: 0, tokensAfterEst: 0, tokensSavedEst: 0, imageCount: 0 },
      compression: { tokensBefore: expect.any(Number), tokensAfter: expect.any(Number), tokensSaved: expect.any(Number) },
      totals: { actualBytesSaved: 0 },
      stages: expect.arrayContaining(["caveman", "caveman-prompt"]),
    });
    expect(preExisting.compression.tokensSaved).toBeGreaterThan(0);
    expect(stack).toBeTruthy();
  });

  it("reports no stack savings when no stack step ran", async () => {
    const { events } = await run({ compressionEnabled: false });
    expect(events).toHaveLength(1);
    expect(events[0].stack ?? null).toBeNull();
    expect(events[0].compression).toEqual({ tokensBefore: 0, tokensAfter: 0, tokensSaved: 0 });
    expect(events[0].stages).not.toContain("caveman");
  });

  it("keeps the seam's per-step stats and reports them for every credited step", async () => {
    const input = { messages: [{ role: "user", content: "a long message to compress ".repeat(20) }] };
    const result = await runCompressionSeam(input, {
      deriveDefaultPlan: () => ({}), resolveAdaptivePlan: () => ({}), planToEngineIds: () => ["lite"],
      isEngineAvailable: () => true,
      getEngine: () => ({
        apply: async (working) => ({
          body: { ...working, messages: [{ role: "user", content: "short" }] },
          compressed: true,
          stats: { originalTokens: 100, compressedTokens: 40, savingsPercent: 60 },
        })
      }),
    }, { enabled: true });

    // The seam still returns the same body + header value, plus its step stats.
    expect(result.body.messages[0].content).toBe("short");
    expect(result.headerValue).toMatch(/^lite\|/);
    expect(result.stackStats.engines).toEqual(["lite"]);
    expect(result.stackStats.steps).toEqual([
      { engine: "lite", tokensBefore: 100, tokensAfter: 40, tokensSaved: 60, savingsPercent: 60 },
    ]);
    expect(result.stackStats.tokensSaved).toBeGreaterThan(0);
    expect(result.stackStats.savingsPercent).toBeGreaterThan(0);
  });

  it("reports no step stats when the seam credited no engine", async () => {
    const input = { messages: [{ role: "user", content: "unchanged" }] };
    const result = await runCompressionSeam(input, {
      deriveDefaultPlan: () => ({}), resolveAdaptivePlan: () => ({}), planToEngineIds: () => ["lite"],
      isEngineAvailable: () => true,
      getEngine: () => ({ apply: async (working) => ({ body: working, compressed: false, stats: null }) }),
    }, { enabled: true });

    expect(result.headerValue).toBeNull();
    expect(result.stackStats).toBeNull();
  });
});
