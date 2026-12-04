/**
 * Focused real-core regression for the two app policy ports added to
 * `ChatCoreRuntime` (#2255): `resolveCompressionConfig(settings)` and
 * `resolveProviderPrefix(input)`.
 *
 * Both are REQUIRED members of the explicit per-call runtime, so the shared
 * chat core reaches the app's settings schema and provider-registry policy only
 * through the injected callbacks. The real policy stays authoritative in the app
 * modules: each injected member here delegates to the real app helper and only
 * records the call, so a passing run proves the core consumed the injection
 * rather than a retyped default.
 *
 * Transport is closed: the executor and the request logger are mocked, no
 * upstream, listener or browser is involved.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "../translator/registerAll.js";

const { executeMock, trackPendingRequest, finishActiveSession, appendRequestLog, saveRequestDetail, saveRequestUsage } =
  vi.hoisted(() => ({
    executeMock: vi.fn(),
    trackPendingRequest: vi.fn(() => "request-1"),
    finishActiveSession: vi.fn(),
    appendRequestLog: vi.fn(async () => {}),
    saveRequestDetail: vi.fn(async () => {}),
    saveRequestUsage: vi.fn(async () => true),
  }));

vi.mock("../../open-sse/executors/index.js", async () => {
  const context = await import("../../open-sse/services/providerAttemptContext.js");
  return {
    getExecutor: () => ({
      noAuth: true,
      execute: (options) => context.runQuotaBearingProviderRequest(
        () => context.runProviderAttemptDispatch(() => executeMock(options)),
      ),
    }),
  };
});

vi.mock("../../open-sse/utils/requestLogger.js", () => ({
  createRequestLogger: async () => ({
    logClientRawRequest: vi.fn(), logRawRequest: vi.fn(), logTargetRequest: vi.fn(),
    logProviderResponse: vi.fn(), logConvertedResponse: vi.fn(), logError: vi.fn(),
  }),
}));

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest,
  finishActiveSession,
  appendRequestLog,
  saveRequestDetail,
  saveRequestUsage,
}));

import { getSettings, updateProviderConnection } from "@/lib/localDb.js";
import { resolveConnectionTimeoutMs } from "@/lib/providers/requestTimeout";
import { formatRequestLine as realFormatRequestLine } from "../../src/sse/utils/logger.js";
import { resolveCompressionConfig as realResolveCompressionConfig } from "@/shared/utils/compressionConfig.js";
import { resolveProviderPrefix as realResolveProviderPrefix } from "@/shared/utils/providerPrefix.js";

const { handleChatCore } = await import("../../open-sse/handlers/chatCore.js");

// ── injected policy ports ───────────────────────────────────────────────────
// Each records its argument and delegates to the REAL app helper, so behavior is
// unchanged while the call itself proves the core went through the runtime.
const compressionCalls = [];
const prefixCalls = [];
const formatCalls = [];

const compressionSpy = vi.fn((settings) => {
  compressionCalls.push(settings);
  return realResolveCompressionConfig(settings);
});
const prefixSpy = vi.fn((input) => {
  prefixCalls.push(input);
  return realResolveProviderPrefix(input);
});
const formatSpy = vi.fn((request) => {
  formatCalls.push(request);
  return realFormatRequestLine(request);
});

const runtime = {
  startTimelineTrace: () => null,
  recordTimelineEvent: () => {},
  finishTimelineTrace: () => {},
  trackPendingRequest,
  finishActiveSession,
  appendRequestLog,
  saveRequestDetail,
  saveRequestUsage,
  updateProviderConnection,
  getSettings,
  resolveConnectionTimeoutMs,
  formatRequestLine: formatSpy,
  resolveCompressionConfig: compressionSpy,
  resolveProviderPrefix: prefixSpy,
};

// Every field the core destructures out of the compression config it is handed.
const DESTRUCTURED_COMPRESSION_FIELDS = [
  "rtkEnabled", "headroomEnabled", "headroomUrl", "headroomCompressUserMessages",
  "headroomTimeoutMs", "cavemanEnabled", "cavemanLevel", "pxpipeEnabled", "pxpipeMinChars",
  "pxpipeTimeoutMs", "pxpipeAllowedModels", "compressionEnabled", "compressionEngines",
  "compressionFidelityGate", "compressionAdaptive",
];

const CUSTOM_NODE_ID = "openai-compatible-chat-330c58ab-a28a-46ed-9baa-0e1c8510562c";
const CUSTOM_PREFIX = "mirai";

function args(overrides = {}) {
  return {
    body: { model: "gpt-4o", stream: false, messages: [{ role: "user", content: "hello" }] },
    modelInfo: { provider: "openai", model: "gpt-4o" },
    credentials: { apiKey: "k", providerSpecificData: {} },
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), line: vi.fn() },
    connectionId: "conn-1",
    billingEpoch: "epoch-7",
    rtkEnabled: false,
    headroomEnabled: false,
    cavemanEnabled: false,
    ponytailEnabled: false,
    clientRawRequest: { endpoint: "/v1/chat/completions", body: {}, headers: { accept: "application/json" } },
    runtime,
    ...overrides,
  };
}

function openaiSuccess() {
  return {
    response: new Response(JSON.stringify({
      id: "chatcmpl-1",
      object: "chat.completion",
      created: 1,
      model: "gpt-4o",
      choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
    }), { status: 200, headers: { "content-type": "application/json" } }),
    url: "https://api.openai.test/v1/chat/completions",
    headers: {},
    transformedBody: null,
    terminalProvenance: "upstream",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  compressionCalls.length = 0;
  prefixCalls.length = 0;
  formatCalls.length = 0;
  executeMock.mockResolvedValue(openaiSuccess());
});

describe("injected compression policy port", () => {
  it("is consumed with the caller's flat settings and returns the real app config", async () => {
    const result = await handleChatCore(args({
      rtkEnabled: false,
      compressionEnabled: true,
      compressionEngines: { rtk: { enabled: true } },
    }));

    expect(result.success).toBe(true);
    expect(compressionSpy).toHaveBeenCalledOnce();
    expect(compressionCalls[0]).toEqual({
      rtkEnabled: false,
      headroomEnabled: false,
      headroomUrl: undefined,
      headroomCompressUserMessages: undefined,
      headroomTimeoutMs: undefined,
      cavemanEnabled: false,
      cavemanLevel: undefined,
      pxpipeEnabled: undefined,
      pxpipeMinChars: undefined,
      pxpipeTimeoutMs: undefined,
      pxpipeAllowedModels: undefined,
      compressionEnabled: true,
      compressionEngines: { rtk: { enabled: true } },
      compressionFidelityGate: false,
      compressionAdaptive: null,
    });
    // The real app resolver, not a retyped default, decides the stack toggles.
    expect(compressionCalls[0].compressionEngines).toEqual({ rtk: { enabled: true } });
  });

  it("destructures every compression field from the injected callback's return", async () => {
    const base = realResolveCompressionConfig({});
    const read = [];
    const instrumented = {};
    for (const key of Object.keys(base)) {
      Object.defineProperty(instrumented, key, {
        enumerable: true,
        configurable: true,
        get() {
          read.push(key);
          return base[key];
        },
      });
    }
    const returningSpy = vi.fn(() => instrumented);

    const result = await handleChatCore(args({
      runtime: { ...runtime, resolveCompressionConfig: returningSpy },
    }));

    expect(result.success).toBe(true);
    expect(returningSpy).toHaveBeenCalledOnce();
    for (const field of DESTRUCTURED_COMPRESSION_FIELDS) {
      expect(read).toContain(field);
    }
  });
});

describe("injected provider-prefix policy port", () => {
  it("labels a built-in provider with its own id", async () => {
    const result = await handleChatCore(args());

    expect(result.success).toBe(true);
    expect(prefixSpy).toHaveBeenCalledOnce();
    expect(prefixCalls[0]).toEqual({ providerId: "openai", providerSpecificData: {} });
    expect(formatCalls[0].routedModel).toBe("openai/gpt-4o");
  });

  it("labels a custom provider node with its configured prefix", async () => {
    await handleChatCore(args({
      modelInfo: { provider: CUSTOM_NODE_ID, model: "gpt-4o" },
      credentials: { apiKey: "k", providerSpecificData: { prefix: CUSTOM_PREFIX } },
    }));

    expect(prefixSpy).toHaveBeenCalledOnce();
    expect(prefixCalls[0]).toEqual({
      providerId: CUSTOM_NODE_ID,
      providerSpecificData: { prefix: CUSTOM_PREFIX },
    });
    expect(formatCalls[0].routedModel).toBe(`${CUSTOM_PREFIX}/gpt-4o`);
  });

  it("keeps a custom node without a configured prefix on its node id", async () => {
    await handleChatCore(args({
      modelInfo: { provider: CUSTOM_NODE_ID, model: "gpt-4o" },
      credentials: { apiKey: "k", providerSpecificData: {} },
    }));

    expect(prefixCalls[0]).toEqual({ providerId: CUSTOM_NODE_ID, providerSpecificData: {} });
    expect(formatCalls[0].routedModel).toBe(`${CUSTOM_NODE_ID}/gpt-4o`);
  });
});

describe("preserved request behavior", () => {
  it("keeps admission, billing attribution and a single dispatch", async () => {
    const result = await handleChatCore(args());

    expect(result.success).toBe(true);
    // Successful bytes still reach the client; the framing is the core's choice.
    expect(await result.response.text()).toContain("chatcmpl-1");

    // Admission: the pending row is opened then closed exactly once.
    const states = trackPendingRequest.mock.calls.map((call) => call[3]);
    expect(states).toEqual([true, false]);
    expect(finishActiveSession).toHaveBeenCalledWith({ requestId: "request-1", status: "done" });

    // Billing: one usage row, still carrying the epoch and admitted request id.
    expect(saveRequestUsage).toHaveBeenCalledOnce();
    expect(saveRequestUsage.mock.calls[0][0]).toMatchObject({
      provider: "openai",
      model: "gpt-4o",
      modality: "chat",
      connectionId: "conn-1",
      billingEpoch: "epoch-7",
      usageEventId: "request-1",
    });

    // No replay: a coherent success dispatches upstream exactly once.
    expect(executeMock).toHaveBeenCalledOnce();
  });
});

describe("core and runtime stay free of direct app imports", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(here, "../..");
  const SOURCES = [
    "open-sse/handlers/chatCore.js",
    "open-sse/handlers/chatCore/runtime.js",
  ];

  it.each(SOURCES)("%s imports nothing from src/ or @/", (relative) => {
    const source = fs.readFileSync(path.join(repoRoot, relative), "utf8");
    const specifiers = [
      ...source.matchAll(/from\s+"([^"]+)"/g),
      ...source.matchAll(/import\s*\(\s*"([^"]+)"\s*\)/g),
      ...source.matchAll(/import\s+"([^"]+)"/g),
    ].map((match) => match[1]);

    const appImports = specifiers.filter(
      (specifier) => specifier.startsWith("@/") || specifier.includes("src/"),
    );
    expect(appImports).toEqual([]);
  });
});
