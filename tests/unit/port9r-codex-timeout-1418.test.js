// OmniRoute chat core request fixes, part A (#20372, #19890, #20547), offline fixtures only.
// #20372 is not applicable: DurinDoor has no plugin onRequest hook path (pinned below).
import fs from "node:fs";
import path from "node:path";
import "../translator/registerAll.js";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Importing the app chat core resolves DATA_DIR at module scope
// (src/lib/dataDir.js) and creates it when it is unset, which falls back to
// the real ~/.9router. Claim a private HOME/DATA_DIR before any import runs,
// so this fixture owns every path it can reach.
const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-codex-timeout-private-"));
  const home = path.join(root, "home");
  const dataDir = path.join(root, "data");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  const hadHome = Object.hasOwn(process.env, "HOME");
  const hadDataDir = Object.hasOwn(process.env, "DATA_DIR");
  const previous = { HOME: process.env.HOME, DATA_DIR: process.env.DATA_DIR };
  process.env.HOME = home;
  process.env.DATA_DIR = dataDir;
  return { root, home, dataDir, hadHome, hadDataDir, previous };
});

// Restore the inherited environment exactly and remove only this file's own
// mkdtemp root. The inherited HOME/DATA_DIR/TMPDIR are never deleted.
afterAll(() => {
  if (isolated.hadHome) process.env.HOME = isolated.previous.HOME;
  else delete process.env.HOME;
  if (isolated.hadDataDir) process.env.DATA_DIR = isolated.previous.DATA_DIR;
  else delete process.env.DATA_DIR;
  fs.rmSync(isolated.root, { recursive: true, force: true });
});

const mocks = vi.hoisted(() => ({ execute: vi.fn(), refreshWithRetry: vi.fn() }));

vi.mock("../../open-sse/executors/index.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getExecutor: vi.fn(() => ({
    noAuth: true,
    execute: mocks.execute,
    refreshCredentials: vi.fn().mockResolvedValue(null),
    parseRetryFromErrorMessage: vi.fn(),
  })),
}));

// The request-logger module is mocked partially. The core's upstream-failure
// stage (open-sse/handlers/chatCore/upstreamFailure.js) imports the real
// credential-masking validator `maskSensitiveUrl` from this module, so the
// earlier closed factory mock severed that binding. Keep the real export shape
// and stub only the logger factory, which is the log/DB-write boundary this
// suite keeps offline.
vi.mock("../../open-sse/utils/requestLogger.js", async (importOriginal) => ({
  ...(await importOriginal()),
  createRequestLogger: vi.fn(async () => ({
    logClientRawRequest: vi.fn(),
    logRawRequest: vi.fn(),
    logTargetRequest: vi.fn(),
    logProviderResponse: vi.fn(),
    logConvertedResponse: vi.fn(),
    logError: vi.fn(),
  })),
}));

vi.mock("../../open-sse/utils/clientDetector.js", () => ({
  detectClientTool: vi.fn(() => null),
  isNativePassthrough: vi.fn(() => false),
  isCodexOriginatedHeaders: vi.fn(() => false),
}));

vi.mock("../../open-sse/utils/bypassHandler.js", () => ({ handleBypassRequest: vi.fn(() => null) }));

// The core refresh module is mocked partially. The app adapter
// (src/sse/services/tokenRefresh.js) binds the core refresh exports — including
// TOKEN_EXPIRY_BUFFER_MS and the refreshRuntime callback contract — at import
// time, and the app chat-core runtime binding (src/sse/services/
// chatCoreRuntime.js) pulls that adapter in. The earlier closed factory mock
// left those bindings undefined, so the suite failed during collection, before
// any assertion ran (`No "TOKEN_EXPIRY_BUFFER_MS" export is defined on the
// ... mock`). Keep the real export shape — the buffer constant, the refresh
// lead and the provider refresh helpers stay authoritative — and override only
// the retry wrapper, which stays a test double so no real network refresh runs.
vi.mock("../../open-sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  refreshWithRetry: mocks.refreshWithRetry,
}));

vi.mock("../../open-sse/providers/capabilities.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getCapabilitiesForModel: vi.fn(() => ({})),
  resolveModelLimits: vi.fn(() => ({ contextWindow: 0, maxOutput: 0, known: false, source: "default" })),
}));

vi.mock("@/lib/usageDb.js", async (importOriginal) => ({
  ...(await importOriginal()),
  finishActiveSession: vi.fn(),
  trackPendingRequest: vi.fn(),
  appendRequestLog: vi.fn(() => Promise.resolve()),
  saveRequestDetail: vi.fn(() => Promise.resolve()),
}));

const { handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");
const { CodexExecutor } = await import("../../open-sse/executors/codex.js");
function executor() {
  const instance = new CodexExecutor();
  instance.buildUrl = () => "https://example.test/v1";
  instance.buildHeaders = () => ({});
  instance.transformRequest = () => ({});
  return instance;
}
const args = { model: "test", body: { input: [] }, credentials: {}, stream: true };
describe("Codex initial response deadline", () => {
  it("classifies stalled headers and respects the retry budget", async () => {
    let sends = 0;
    const directFetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      sends++;
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    const error = await executor().execute({ ...args, directFetch, requestPolicy: { headerTimeoutMs: 5, maxTransportAttempts: 2, skipRules: [{ provider: "codex", match: { kind: "connect_timeout" }, action: "retry" }] } }).catch(e => e);
    expect(error.errorKind).toBe("connect_timeout");
    expect(sends).toBe(2);
  });
  it("preserves caller cancellation", async () => {
    const controller = new AbortController();
    const reason = new DOMException("caller left", "AbortError");
    const directFetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      controller.abort(reason);
    });
    const error = await executor().execute({ ...args, directFetch, signal: controller.signal }).catch(e => e);
    expect(error).toBe(reason);
    expect(error.errorKind).toBe("aborted");
  });
  it("leaves a returned stream alive after the header deadline", async () => {
    let upstreamSignal;
    const result = await executor().execute({ ...args, requestPolicy: { headerTimeoutMs: 5 }, directFetch: async (_url, { signal }) => {
      upstreamSignal = signal;
      return new Response("event: response.completed\ndata: {}\n\n", { headers: { "content-type": "text/event-stream" } });
    } });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(upstreamSignal.aborted).toBe(false);
    expect(await result.response.text()).toContain("response.completed");
  });
  it("reports a Codex connection timeout as 504 for account fallback", async () => {
    const error = Object.assign(new Error("connection timeout"), { name: "TimeoutError", errorKind: "connect_timeout" });
    mocks.execute.mockRejectedValue(error);
    const body = { model: "codex/test", stream: false, messages: [{ role: "user", content: "hi" }] };
    const result = await handleChatCore({ body, modelInfo: { provider: "codex", model: "test" }, credentials: { accessToken: "tok", providerSpecificData: {} }, clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: {} }, connectionId: "test", log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), errorLine: vi.fn() } });
    expect(result.status).toBe(504);
    expect(result.transportFailure).toBe("connect_timeout");
  });

  // Regression for the closed-mock collection failure: the app adapter binds
  // the core refresh exports at import time, so a factory mock that dropped
  // them broke collection before any assertion ran. The seam must keep the
  // real export shape and stay offline.
  it("keeps the real refresh and logger export shape behind the mocked seam", async () => {
    const coreRefresh = await import("../../open-sse/services/tokenRefresh.js");
    const appRefresh = await import("../../src/sse/services/tokenRefresh.js");
    const coreLogger = await import("../../open-sse/utils/requestLogger.js");

    // The app adapter re-exports the core buffer constant. The mocked seam must
    // not sever that binding, and the value must be the real one.
    expect(coreRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);
    expect(appRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);
    // The refresh lead and the provider refresh helpers stay authoritative.
    expect(vi.isMockFunction(coreRefresh.getRefreshLeadMs)).toBe(false);
    expect(coreRefresh.getRefreshLeadMs("unknown-provider")).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);
    // The retry wrapper stays the test double: no real network refresh runs.
    expect(coreRefresh.refreshWithRetry).toBe(mocks.refreshWithRetry);
    expect(mocks.refreshWithRetry).not.toHaveBeenCalled();

    // The logger keeps the real credential-masking validator the core's
    // upstream-failure stage imports, while the logger factory stays stubbed so
    // the request log never reaches the DB.
    expect(vi.isMockFunction(coreLogger.maskSensitiveUrl)).toBe(false);
    expect(vi.isMockFunction(coreLogger.createRequestLogger)).toBe(true);
  });

  // The fixture owns the data directory: the app modules resolve DATA_DIR at
  // import time, so the private HOME/DATA_DIR has to be claimed before the
  // first import. Pin it so a later import-order change cannot silently fall
  // back to the real ~/.9router.
  it("resolves the data directory inside this fixture's own private root", async () => {
    const { DATA_DIR } = await import("../../src/lib/dataDir.js");

    expect(DATA_DIR.startsWith(isolated.root + path.sep)).toBe(true);
    expect(process.env.HOME).toBe(isolated.home);
    expect(process.env.DATA_DIR).toBe(isolated.dataDir);
  });
});
