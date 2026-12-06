import crypto from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
}));

// Keep every other export of the module real. The chat-core dispatch stage
// pulls in `executors/base.js`, which imports `evictResponseDispatcher` from
// here; a factory mock that returned only `proxyAwareFetch` would leave that
// import dangling for the stage under test.
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  proxyAwareFetch: fetchMock,
}));

import { DefaultExecutor } from "../../open-sse/executors/default.js";
import { getExecutor } from "../../open-sse/executors/index.js";
import { resolveSessionId } from "../../open-sse/utils/sessionManager.js";
import { dispatchProviderRequest } from "../../open-sse/handlers/chatCore/providerDispatch.js";

const body = { messages: [{ role: "user", content: "hello" }] };
const transport = {
  format: "openai-responses",
  baseUrl: "https://opencode.ai/inference/go/openai/v1/responses",
};

const TRANSPORTS = [
  { format: "openai", baseUrl: "https://opencode.ai/inference/go/openai/v1/chat/completions", auth: { combined: true, header: "Authorization", scheme: "bearer" } },
  { format: "claude", baseUrl: "https://opencode.ai/inference/go/anthropic/v1/messages", auth: { combined: true, header: "x-api-key", scheme: "raw", anthropicVersion: true } },
  { format: "openai-responses", baseUrl: "https://opencode.ai/inference/go/openai/v1/responses", auth: { combined: true, header: "Authorization", scheme: "bearer" } },
  { format: "gemini", baseUrl: "https://opencode.ai/inference/go/v1/models", auth: { combined: true, header: "x-goog-api-key", scheme: "raw" } },
];

function request(rawHeaders) {
  const credentials = {
    apiKey: "test-key",
    connectionId: "connection-a",
    rawHeaders,
    runtimeTransport: transport,
  };
  const executor = new DefaultExecutor("opencode-go");
  executor.transformRequest("muse-spark-1.3-contributor", structuredClone(body), true, credentials);
  return executor.buildHeaders(credentials, true)["x-opencode-session"];
}

function expectedSession(rawHeaders) {
  const sessionId = resolveSessionId({
    headers: rawHeaders,
    body,
    connectionId: "connection-a",
    scope: "opencode-go",
  });
  return `ses_${crypto.createHash("sha256").update(sessionId).digest("hex").slice(0, 32)}`;
}

function makeCredentials(overrides = {}) {
  return {
    apiKey: "test-key",
    connectionId: "connection-a",
    rawHeaders: {},
    runtimeTransport: TRANSPORTS[0],
    ...overrides,
  };
}

function prepare(executor, overrides = {}) {
  const credentials = overrides.credentials || makeCredentials();
  const prepared = executor.prepareRequestCredentials({
    body: overrides.body || { messages: [{ role: "user", content: "hello" }] },
    credentials,
    providerSessionId: overrides.providerSessionId ?? "conversation-a",
    clientTool: overrides.clientTool ?? "claude",
  });
  return { credentials, prepared };
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response("{}", {
    status: 200,
    headers: { "content-type": "application/json" },
  }));
});

describe("OpenCode Go session header (DefaultExecutor derivation)", () => {
  it("derives a stable opaque header from the resolved conversation", () => {
    const headers = { "x-session-id": "conversation-a" };

    expect(request(headers)).toBe(expectedSession(headers));
    expect(request(headers)).toBe(request(headers));
    expect(request({ "x-session-id": "conversation-b" })).not.toBe(request(headers));
  });

  it("does not let inbound x-opencode-session alter the provider header", () => {
    const trustedHeaders = { "x-session-id": "conversation-a" };
    const hostileHeaders = {
      ...trustedHeaders,
      "x-opencode-session": "caller-controlled-session",
      "X-OpenCode-Session": "case-insensitive-attacker-value",
    };

    expect(request(hostileHeaders)).toBe(request(trustedHeaders));
    expect(request(hostileHeaders)).toBe(expectedSession(trustedHeaders));
  });
});

describe("OpenCode Go x-opencode-session (dedicated executor, upstream #3800)", () => {
  it("uses a dedicated executor with request-local session credentials", () => {
    const executor = getExecutor("opencode-go");
    const { credentials, prepared } = prepare(executor);

    expect(executor.constructor.name).toBe("OpenCodeGoExecutor");
    expect(prepared).not.toBe(credentials);
    expect(prepared._openCodeGoAgentSession).toMatch(/^ses_[0-9a-f]{32}$/);
    expect(credentials).not.toHaveProperty("_openCodeGoAgentSession");
    expect(executor).not.toHaveProperty("_currentSessionId");
    expect(executor).not.toHaveProperty("_openCodeGoAgentSession");
  });

  // Fork policy (port #3780) deliberately deviates from upstream #3800 here:
  // upstream preserves a valid caller-provided native session header; the fork
  // NEVER honors inbound x-opencode-session and always translates from
  // fork-resolved session identity.
  it("never honors a caller-supplied native session header", () => {
    const executor = getExecutor("opencode-go");
    const { prepared } = prepare(executor, {
      credentials: makeCredentials({ rawHeaders: { "X-OpenCode-Session": " native-session-a " } }),
    });

    expect(prepared._openCodeGoAgentSession).not.toBe("native-session-a");
    expect(prepared._openCodeGoAgentSession).toMatch(/^ses_[0-9a-f]{32}$/);
  });

  it("ignores an oversized native session and uses the translated identity", () => {
    const executor = getExecutor("opencode-go");
    const { prepared } = prepare(executor, {
      credentials: makeCredentials({ rawHeaders: { "x-opencode-session": "x".repeat(257) } }),
    });

    expect(prepared._openCodeGoAgentSession).toMatch(/^ses_[0-9a-f]{32}$/);
  });

  it("keeps the same translated conversation stable across all transports", () => {
    const executor = getExecutor("opencode-go");
    const values = TRANSPORTS.map((runtimeTransport) => {
      const { prepared } = prepare(executor, {
        credentials: makeCredentials({ runtimeTransport }),
      });
      return executor.buildHeaders(prepared, true)["x-opencode-session"];
    });

    expect(new Set(values).size).toBe(1);
    expect(values[0]).toMatch(/^ses_[0-9a-f]{32}$/);
    expect(values[0]).not.toContain("conversation-a");
  });

  it("isolates different conversations", () => {
    const executor = getExecutor("opencode-go");
    const a = prepare(executor, { providerSessionId: "conversation-a" }).prepared._openCodeGoAgentSession;
    const b = prepare(executor, { providerSessionId: "conversation-b" }).prepared._openCodeGoAgentSession;

    expect(a).not.toBe(b);
  });

  it("isolates different downstream agents that reuse the same raw id", () => {
    const executor = getExecutor("opencode-go");
    const claude = prepare(executor, { clientTool: "claude" }).prepared._openCodeGoAgentSession;
    const codex = prepare(executor, { clientTool: "codex" }).prepared._openCodeGoAgentSession;

    expect(claude).not.toBe(codex);
  });

  it("uses a stable opaque connection fallback when no session is supplied", () => {
    const executor = getExecutor("opencode-go");
    const options = {
      credentials: makeCredentials({ connectionId: "fallback-connection" }),
      providerSessionId: null,
      clientTool: null,
      body: { messages: [{ role: "user", content: "headerless" }] },
    };
    const first = prepare(executor, options).prepared._openCodeGoAgentSession;
    const second = prepare(executor, options).prepared._openCodeGoAgentSession;

    expect(first).toBe(second);
    expect(first).toMatch(/^ses_[0-9a-f]{32}$/);
    expect(first).not.toContain("fallback-connection");
  });

  it("adds the prepared session to the actual fetch headers", async () => {
    const executor = getExecutor("opencode-go");
    const credentials = makeCredentials();
    const result = await executor.execute({
      model: "glm-5.2",
      body: { messages: [{ role: "user", content: "hello" }] },
      stream: false,
      credentials,
      providerSessionId: "conversation-fetch",
      clientTool: "codex",
    });

    expect(result.headers["x-opencode-session"]).toMatch(/^ses_[0-9a-f]{32}$/);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][1].headers["x-opencode-session"]).toBe(result.headers["x-opencode-session"]);
    expect(credentials).not.toHaveProperty("_openCodeGoAgentSession");
  });

  it("does not add the header to unrelated default executors", () => {
    const headers = new DefaultExecutor("openai").buildHeaders({ apiKey: "test-key" }, false);
    expect(headers["x-opencode-session"]).toBeUndefined();
  });
});

describe("chatCore provider session forwarding", () => {
  const CHAT_CORE_FILE = fileURLToPath(new URL("../../open-sse/handlers/chatCore.js", import.meta.url));
  const CHAT_CORE_DIR = fileURLToPath(new URL("../../open-sse/handlers/chatCore/", import.meta.url));

  // The chat-core stage owns its provider dispatch in `open-sse/handlers/chatCore/`
  // (the `chatCore.js` entry point plus the stage modules it delegates to).
  // The forwarding contract lives wherever that stage currently keeps it, so
  // the seam is the whole stage rather than one file inside it.
  function chatCoreStageSources() {
    const files = [
      CHAT_CORE_FILE,
      ...readdirSync(CHAT_CORE_DIR, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".js"))
        .map((entry) => join(CHAT_CORE_DIR, entry.name)),
    ];
    return files.map((file) => ({ file, source: readFileSync(file, "utf8") }));
  }

  // The fork routes initial, token-refresh, and error retries through a
  // single executeProvider() wrapper, so one call site covers every attempt
  // (upstream has two inline executor.execute call sites instead).
  function chatCoreExecuteCallSites() {
    const sites = [];
    for (const { file, source } of chatCoreStageSources()) {
      for (const match of source.matchAll(/executor\.execute\(\{([\s\S]*?)\}\)/g)) {
        sites.push({ file, body: match[1] });
      }
    }
    return sites;
  }

  function dispatchContext({ executor, credentials, clientTool, sessionSeed, translatedBody }) {
    const noop = () => {};
    return {
      runtime: {
        appendRequestLog: async () => {},
        saveRequestDetail: async () => {},
        saveRequestUsage: async () => true,
      },
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      reqTag: "[test]",
      routingPolicy: null,
      body: { model: "glm-5.2", messages: [{ role: "user", content: "hello" }] },
      stream: false,
      finalFormat: "openai",
      targetFormat: "openai",
      translatedBody,
      provider: "opencode-go",
      connectionId: credentials.connectionId,
      cleanModel: "glm-5.2",
      cleanUpstreamModel: "glm-5.2",
      requestedModel: "glm-5.2",
      credentials,
      apiKey: null,
      apiKeyId: null,
      billingEpoch: 1,
      comboId: null,
      comboName: null,
      comboNoLog: false,
      clientRawRequest: { headers: {} },
      clientTool,
      passthrough: false,
      claudeCacheTtl: undefined,
      sessionSeed,
      executor,
      proxyOptions: null,
      requestContext: {},
      requestStartTime: Date.now(),
      accountFailoverAvailable: false,
      onProviderAttempt: undefined,
      onCredentialsRefreshed: undefined,
      refreshCredentials: undefined,
      quotaReservation: null,
      quotaReservationActive: false,
      globalConcurrentRequests: 0,
      concurrencyLimit: 0,
      pendingRequest: { setReleaseConcurrencySlots: noop, isProviderRequestFinished: () => false },
      activeSessionRequestId: "request-a",
      providerSignal: null,
      streamController: { handleError: noop },
      reqLogger: { logTargetRequest: noop },
      pxpipeSummary: null,
      cookieUnknownProvider: false,
      selectedCookieOutcome: false,
      finishProviderRequest: noop,
      finishActiveDashboardSession: noop,
      finishTimeline: noop,
      settleQuota: async () => {},
      createErrorResult: (status, error) => ({ success: false, status, error }),
      quotaUnavailable: (reason) => ({ success: false, status: 503, error: reason }),
      recordCookieUnknown: async () => {},
      requestAbortError: (reason) => reason,
      cancelResponseBody: async () => {},
      getToolNameMap: () => undefined,
      setToolNameMap: noop,
      getCookieAccepted: () => false,
      setCookieAccepted: noop,
      setSelectedAccepted: noop,
      bindRecordMinimaxUnknown: noop,
    };
  }

  const FORWARDED_BODY = { model: "glm-5.2", messages: [{ role: "user", content: "hello" }] };

  function recordingExecutor() {
    const calls = [];
    const executor = {
      execute: vi.fn(async (args) => {
        calls.push(args);
        return {
          response: new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
          url: "https://upstream.invalid",
          headers: {},
          transformedBody: {},
        };
      }),
    };
    return { executor, calls };
  }

  it("keeps one executor.execute call site in the chat-core stage and forwards the provider session there", () => {
    const sites = chatCoreExecuteCallSites();

    expect(sites).toHaveLength(1);
    for (const site of sites) {
      expect(site.body).toMatch(/providerSessionId:\s*sessionSeed/);
      expect(site.body).toMatch(/\bclientTool\b/);
    }
  });

  it("passes the original provider session and client tool to executor.execute", async () => {
    const { executor, calls } = recordingExecutor();
    const credentials = makeCredentials();
    const sessionSeed = "conversation-forwarded";

    const dispatch = await dispatchProviderRequest(dispatchContext({
      executor,
      credentials,
      clientTool: "claude",
      sessionSeed,
      translatedBody: FORWARDED_BODY,
    }));

    expect(dispatch.returned).toBe(false);
    expect(executor.execute).toHaveBeenCalledOnce();
    expect(calls).toHaveLength(1);
    expect(calls[0].providerSessionId).toBe(sessionSeed);
    expect(calls[0].clientTool).toBe("claude");
    // The credentials, provider model and translated body travel unchanged.
    expect(calls[0].credentials).toBe(credentials);
    expect(calls[0].model).toBe("glm-5.2");
    expect(calls[0].body).toBe(FORWARDED_BODY);
  });

  it("re-forwards the provider session and client tool on the retry attempt", async () => {
    const { executor, calls } = recordingExecutor();
    const credentials = makeCredentials();
    const sessionSeed = "conversation-retried";

    const dispatch = await dispatchProviderRequest(dispatchContext({
      executor,
      credentials,
      clientTool: "codex",
      sessionSeed,
      translatedBody: FORWARDED_BODY,
    }));

    expect(dispatch.returned).toBe(false);
    await dispatch.executeProvider();

    expect(executor.execute).toHaveBeenCalledTimes(2);
    expect(calls[1].providerSessionId).toBe(sessionSeed);
    expect(calls[1].clientTool).toBe("codex");
    expect(calls[1].credentials).toBe(credentials);
  });

  it("sends the forwarded provider session and client tool as the OpenCode Go session header", async () => {
    const executor = getExecutor("opencode-go");
    const credentials = makeCredentials();
    const sessionSeed = "conversation-opencode";

    await dispatchProviderRequest(dispatchContext({
      executor,
      credentials,
      clientTool: "codex",
      sessionSeed,
      translatedBody: FORWARDED_BODY,
    }));

    expect(fetchMock).toHaveBeenCalledOnce();
    const digest = crypto
      .createHash("sha256")
      .update(`opencode-go\0codex\0${sessionSeed}`)
      .digest("hex")
      .slice(0, 32);
    expect(fetchMock.mock.calls[0][1].headers["x-opencode-session"]).toBe(`ses_${digest}`);
    // The shared credential object is never mutated: the derived session lives
    // on the request-local copy only.
    expect(credentials).not.toHaveProperty("_openCodeGoAgentSession");
  });
});
