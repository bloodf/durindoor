import { describe, it, expect, vi } from "vitest";
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: (...args) => globalThis.fetch(...args), evictResponseDispatcher: vi.fn() }));
vi.mock("../../open-sse/services/opencodeTlsClient.js", () => ({ getOpencodeTlsFetch: async () => null }));
import { OpenCodeExecutor, OPENCODE_SESSION_RE, OPENCODE_UA } from "../../open-sse/executors/opencode.js";
import { BaseExecutor } from "../../open-sse/executors/base.js";
import { extractClientSessionId } from "../../open-sse/utils/sessionManager.js";

const native = "ses_0123456789abghijklmnopqrst";
const hints = { "X-Opencode-Session": native, "X-Opencode-Project": "a".repeat(40),
  "X-Opencode-Request": "req_spoof", "X-Session-Id": "spoof", "X-9r-Real-Ip": "8.8.8.8" };
const args = (extra = {}) => ({ credentials: { connectionId: "account-a", rawHeaders: hints },
  apiKeyId: "principal-a", clientTool: "claude", body: { session_id: "session-a", input: "hello" }, ...extra });
const executor = new OpenCodeExecutor();
const prepared = (input) => executor.prepareRequestCredentials(input);
const headers = (input) => executor.buildHeaders(prepared(input));

describe("Decision38 OpenCode identity", () => {
  it("namespaces even canonical session and 40-hex project hints", () => {
    const first = headers(args());
    expect(first["x-opencode-session"]).toMatch(OPENCODE_SESSION_RE);
    expect(first["x-opencode-session"]).not.toBe(native);
    expect(first["x-opencode-project"]).toMatch(/^[a-f0-9]{40}$/);
    expect(first["x-opencode-project"]).not.toBe(hints["X-Opencode-Project"]);
    for (const input of [args({ apiKeyId: "principal-b" }), args({ credentials: { connectionId: "account-b", rawHeaders: hints } })]) {
      const next = headers(input);
      expect(next["x-opencode-session"]).not.toBe(first["x-opencode-session"]);
      expect(next["x-opencode-project"]).not.toBe(first["x-opencode-project"]);
    }
    expect(first["User-Agent"]).toBe(OPENCODE_UA);
    expect(first["x-request-id"]).toMatch(/^req_[a-f0-9]{24}$/);
    expect(headers(args())["x-request-id"]).not.toBe(first["x-request-id"]);
  });
  it("keeps turns stable and separates sessions, agents and anonymous public peers", () => {
    const input = args({ credentials: { connectionId: "account-a" } });
    const first = headers(input);
    expect(headers({ ...input, credentials: { ...input.credentials, rawHeaders: { "x-client-request-id": "turn-two" } } })["x-opencode-session"]).toBe(first["x-opencode-session"]);
    expect(headers({ ...input, body: { session_id: "session-b" } })["x-opencode-session"]).not.toBe(first["x-opencode-session"]);
    expect(headers({ ...input, body: { ...input.body, metadata: { agent_id: "worker" } } })["x-opencode-session"]).not.toBe(first["x-opencode-session"]);
    expect(headers({ ...input, clientTool: "codex" })["x-opencode-session"]).not.toBe(first["x-opencode-session"]);
    const anon = (ip) => args({ apiKeyId: null, credentials: { connectionId: "noauth", rawHeaders: { ...hints, "X-9r-Real-Ip": ip } } });
    expect(headers(anon("8.8.8.8"))["x-opencode-session"]).not.toBe(headers(anon("1.1.1.1"))["x-opencode-session"]);
    expect(extractClientSessionId({ "x-client-request-id": "turn" }, {}, "opencode")).toBeNull();
    expect(extractClientSessionId({ "x-client-request-id": "turn" }, {}, "other")).toBe("turn");
  });
  it("prioritizes bounded hints and aligns Responses cache without mutating shared inputs", async () => {
    const input = args();
    const snapshot = structuredClone(input);
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("ok"));
    try {
      for (let turn = 0; turn < 2; turn++) {
        await executor.execute({ ...input, model: "muse-spark", stream: true });
      }
      expect(input).toEqual(snapshot);
      const attempts = fetch.mock.calls.map(([, init]) => ({ headers: new Headers(init.headers), body: JSON.parse(init.body) }));
      expect(attempts).toHaveLength(2);
      for (const attempt of attempts) expect(attempt.body.prompt_cache_key).toBe(attempt.headers.get("x-opencode-session"));
      expect(attempts[0].headers.get("x-opencode-session")).toBe(attempts[1].headers.get("x-opencode-session"));
      expect(attempts[0].headers.get("x-request-id")).not.toBe(attempts[1].headers.get("x-request-id"));
    } finally { fetch.mockRestore(); }
    const base = args({ credentials: { connectionId: "a", rawHeaders: { "x-session-id": "header" } } });
    expect(prepared(base)._opencodeSession).toBe(prepared({ ...base, providerSessionId: "lower" })._opencodeSession);
    expect(prepared({ ...base, body: { session_id: "bad\nvalue" } })._opencodeSession).toBe(prepared({ ...base, body: {} })._opencodeSession);
  });
  it("isolates the real dispatch matrix and refreshes request IDs on overload retries", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("ok"));
    const sessions = new Set();
    const projects = new Map();
    try {
      for (const account of ["account-a", "account-b"]) {
        for (const principal of ["principal-a", "principal-b"]) {
          for (const session of ["session-a", "session-b"]) {
            const input = args({ credentials: { connectionId: account, rawHeaders: { ...hints, "X-Opencode-Session": undefined } },
              apiKeyId: principal, body: { prompt_cache_key: session, input: "hello" } });
            delete input.credentials.rawHeaders["X-Opencode-Session"];
            const before = structuredClone(input);
            const local = prepared(input);
            for (let turn = 0; turn < 2; turn++) await executor.execute({ ...input, model: "muse-spark", stream: true });
            const calls = fetch.mock.calls.slice(-2).map(([, init]) => init);
            const first = calls[0].headers;
            expect(first["x-opencode-session"]).toBe(local._opencodeSession);
            expect(calls[1].headers["x-opencode-session"]).toBe(first["x-opencode-session"]);
            expect(calls[1].headers["x-opencode-project"]).toBe(first["x-opencode-project"]);
            for (const call of calls) expect(JSON.parse(call.body).prompt_cache_key).toBe(call.headers["x-opencode-session"]);
            const projectKey = `${account}/${principal}`;
            if (projects.has(projectKey)) expect(first["x-opencode-project"]).toBe(projects.get(projectKey));
            projects.set(projectKey, first["x-opencode-project"]);
            sessions.add(first["x-opencode-session"]);
            expect(input).toEqual(before);
          }
        }
      }
      expect(sessions.size).toBe(8);
      expect(new Set(projects.values()).size).toBe(4);
      fetch.mockClear();
      fetch.mockResolvedValueOnce(new Response("the inference service is overloaded", { status: 429 }));
      const delay = vi.spyOn(executor, "computeRetryDelay").mockResolvedValue(0);
      try {
        await executor.execute({ ...args(), model: "muse-spark", stream: true });
        expect(fetch).toHaveBeenCalledTimes(2);
        const [a, b] = fetch.mock.calls.map(([, init]) => init.headers);
        expect(a["x-opencode-session"]).toBe(b["x-opencode-session"]);
        expect(a["x-opencode-project"]).toBe(b["x-opencode-project"]);
        expect(a["x-request-id"]).not.toBe(b["x-request-id"]);
      } finally { delay.mockRestore(); }
    } finally { fetch.mockRestore(); }
  });

  it("orders hints, bounds controls and keeps project independent of the session", () => {
    const input = args({ credentials: { connectionId: "priority", rawHeaders: {
      "X-Session-Id": "header", "X-Opencode-Project": "workspace" } },
      body: { prompt_cache_key: "cache", session_id: "session", conversation_id: "conversation" },
      providerSessionId: "forwarded", requestContext: { sessionId: "context" } });
    const session = (value) => prepared(value)._opencodeSession;
    expect(session(input)).toBe(session({ ...input, body: { prompt_cache_key: "cache" } }));
    expect(session({ ...input, body: { session_id: "session", conversation_id: "conversation" } }))
      .toBe(session({ ...input, body: { session_id: "session" } }));
    expect(session({ ...input, body: {} })).toBe(session({ ...input, body: {}, providerSessionId: "ignored" }));
    const noHeaders = { ...input, body: {}, credentials: { connectionId: "priority" } };
    expect(session(noHeaders)).not.toBe(session({ ...noHeaders, providerSessionId: null }));
    for (const invalid of ["x".repeat(257), "bad\nvalue", "bad\u007fvalue"]) {
      expect(session({ ...input, body: { prompt_cache_key: invalid } })).toBe(session({ ...input, body: {} }));
    }
    const a = headers(input), b = headers({ ...input, body: { session_id: "other" } });
    expect(a["x-opencode-project"]).toBe(b["x-opencode-project"]);
    expect(a["x-opencode-session"]).not.toBe(b["x-opencode-session"]);
    const units = 0xffffffffffffn - BigInt("0x" + a["x-opencode-session"].slice(4, 16));
    expect(Math.abs(Number((units - ((BigInt(Date.now()) * 4096n) & 0xffffffffffffn)) / 4096n))).toBeLessThan(60000);
  });

  it("separates anonymous public peers during execute with identical native spoof hints", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("ok"));
    try {
      for (const ip of ["8.8.8.8", "1.1.1.1"]) {
        for (let turn = 0; turn < 2; turn++) {
          await executor.execute({ ...args({ apiKeyId: null, credentials: { id: "noauth", connectionId: "noauth",
            rawHeaders: { ...hints, "X-9r-Real-Ip": ip, "X-Request-ID": "req_spoof" } } }),
            model: "muse-spark", stream: true });
        }
      }
      const calls = fetch.mock.calls.map(([, init]) => init);
      expect(calls).toHaveLength(4);
      for (const [a, b] of [[calls[0], calls[1]], [calls[2], calls[3]]]) {
        expect(a.headers["x-opencode-session"]).toBe(b.headers["x-opencode-session"]);
        expect(a.headers["x-opencode-project"]).toBe(b.headers["x-opencode-project"]);
      }
      expect(calls[0].headers["x-opencode-session"]).not.toBe(calls[2].headers["x-opencode-session"]);
      expect(calls[0].headers["x-opencode-project"]).not.toBe(calls[2].headers["x-opencode-project"]);
      expect(new Set(calls.map((call) => call.headers["x-request-id"])).size).toBe(4);
      for (const call of calls) {
        expect(JSON.parse(call.body).prompt_cache_key).toBe(call.headers["x-opencode-session"]);
        expect(call.headers["x-request-id"]).not.toBe("req_spoof");
        expect(call.headers).not.toHaveProperty("x-opencode-request");
      }
    } finally { fetch.mockRestore(); }
  });

  it("filters mixed-case provider identity overrides without changing auth or proxy routing", async () => {
    const input = { ...args(), model: "muse-spark", stream: true,
      proxyOptions: { proxyUrl: "http://proxy.invalid:8080", strictProxy: true },
      providerOverrides: { headers: { Authorization: "Bearer test", "X-Other": "keep",
        "X-Opencode-Session": native, "X-SESSION-ID": "spoof", "X-Session-Affinity": "spoof",
        "X-Opencode-Session-ID": "spoof", "X-Opencode-Project": "a".repeat(40),
        "X-Opencode-Request": "spoof", "X-REQUEST-ID": "spoof", "X-Opencode-Client": "spoof" } } };
    const before = structuredClone(input);
    const base = vi.spyOn(BaseExecutor.prototype, "execute").mockResolvedValue({ ok: true });
    try {
      await executor.execute(input);
      const dispatched = base.mock.calls[0][0];
      expect(dispatched.providerOverrides.headers).toEqual({ Authorization: "Bearer test", "X-Other": "keep" });
      expect(dispatched.proxyOptions).toBe(input.proxyOptions);
      expect(dispatched.credentials).not.toBe(input.credentials);
      expect(dispatched.body).not.toBe(input.body);
      expect(input).toEqual(before);
    } finally { base.mockRestore(); }
  });

  it("retains standalone cache compatibility and never derives principal identity from untrusted fields", () => {
    expect(executor.transformRequest("muse-spark", { input: [], prompt_cache_key: "caller-key" }, true,
      { _opencodeSession: "other" }).prompt_cache_key).toBe("caller-key");
    const input = args({ apiKeyId: null });
    const first = prepared(input);
    const spoof = prepared({ ...input, credentials: { ...input.credentials, apiKey: "raw-key", _cachePrincipalId: "spoof" },
      body: { ...input.body, principalId: "spoof", tenantId: "spoof" },
      requestContext: { principalId: "spoof", tenantId: "spoof" } });
    expect(spoof._opencodeSession).toBe(first._opencodeSession);
    expect(spoof._opencodeProject).toBe(first._opencodeProject);
  });

});
