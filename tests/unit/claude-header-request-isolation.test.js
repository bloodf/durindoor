/**
 * Claude identity header overlay must be scoped to the current request.
 *
 * Regression for process-global contamination: the chat entry point used to
 * store the last Claude Code client's identity headers (user agent, session id,
 * anthropic-beta, Stainless fingerprint) in a module singleton, and every later
 * `claudeOverlay` build — for any principal, connection or provider — replayed
 * them. Only the current `requestContext.clientHeaders` may supply overlay
 * values; with no usable current identity the static registry defaults apply.
 *
 * The real DefaultExecutor.buildHeaders() is exercised. No network, listeners,
 * provider calls or live auth: header building is a pure function of its inputs.
 * `ingress()` mirrors the chat entry point: on unfixed code it feeds the legacy
 * singleton exactly as src/sse/handlers/chat.js did before admission; once the
 * singleton is gone it is a no-op, which is the point of the fix.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect, vi, beforeEach } from "vitest";

const CHAT_HANDLER = fileURLToPath(new URL("../../src/sse/handlers/chat.js", import.meta.url));

const A_HEADERS = Object.freeze({
  "user-agent": "claude-cli/9.9.1 (external, cli) principal-a",
  "anthropic-beta": "claude-code-20250219,a-private-beta-2099-01-01,fast-mode-2026-02-01",
  "x-app": "cli",
  "x-claude-code-session-id": "session-principal-a",
  "x-stainless-os": "A-OS",
  "x-stainless-package-version": "0.999.0-a",
});

const B_DISTINCT_HEADERS = Object.freeze({
  "user-agent": "claude-cli/9.9.2 (external, cli) principal-b",
  "anthropic-beta": "claude-code-20250219,b-private-beta-2099-02-02",
  "x-app": "cli",
  "x-claude-code-session-id": "session-principal-b",
  "x-stainless-os": "B-OS",
});

const A_MARKERS = ["principal-a", "session-principal-a", "a-private-beta-2099-01-01", "A-OS", "0.999.0-a"];

const betaFlags = (headers) =>
  (headers["anthropic-beta"] ?? headers["Anthropic-Beta"] ?? "").split(",").map((f) => f.trim()).filter(Boolean);

const serialize = (headers) => JSON.stringify(headers);

async function loadFresh() {
  vi.resetModules();
  const cache = await import("open-sse/utils/claudeHeaderCache.js");
  const { DefaultExecutor } = await import("open-sse/executors/default.js");
  return {
    cache,
    DefaultExecutor,
    // Mirrors the chat entry point (legacy pre-admission capture when present).
    ingress: (headers) => cache.cacheClaudeHeaders?.(headers),
  };
}

function build(DefaultExecutor, provider, credentials, clientHeaders, { stream = true, model = "", body = null } = {}) {
  const requestContext = clientHeaders === undefined ? {} : { clientHeaders };
  return new DefaultExecutor(provider).buildHeaders(credentials, stream, requestContext, model, body);
}

const API_KEY = Object.freeze({ apiKey: "sk-ant-api-isolation-test" });
const OAUTH = Object.freeze({ accessToken: "oauth-isolation-test" });

describe("Claude header overlay — request isolation", () => {
  let env;
  let coldApiKey;
  let coldOAuth;

  beforeEach(async () => {
    const cold = await loadFresh();
    coldApiKey = build(cold.DefaultExecutor, "claude", API_KEY, undefined);
    coldOAuth = build(cold.DefaultExecutor, "claude", OAUTH, undefined);
    env = await loadFresh();
  });

  it("request A carries its own identity headers", () => {
    env.ingress(A_HEADERS);
    const headers = build(env.DefaultExecutor, "claude", API_KEY, A_HEADERS);
    expect(headers["user-agent"]).toBe(A_HEADERS["user-agent"]);
    expect(headers["x-claude-code-session-id"]).toBe("session-principal-a");
    expect(betaFlags(headers)).toContain("a-private-beta-2099-01-01");
    expect(headers["x-api-key"]).toBe(API_KEY.apiKey);
  });

  it("a later request with absent client headers does not inherit request A identity (API key)", () => {
    env.ingress(A_HEADERS);
    build(env.DefaultExecutor, "claude", API_KEY, A_HEADERS);
    env.ingress({});
    const headers = build(env.DefaultExecutor, "claude", API_KEY, {});
    for (const marker of A_MARKERS) expect(serialize(headers)).not.toContain(marker);
    expect(headers).toEqual(coldApiKey);
  });

  it("a later request with no requestContext does not inherit request A identity (OAuth)", () => {
    env.ingress(A_HEADERS);
    build(env.DefaultExecutor, "claude", OAUTH, A_HEADERS);
    const headers = build(env.DefaultExecutor, "claude", OAUTH, undefined);
    for (const marker of A_MARKERS) expect(serialize(headers)).not.toContain(marker);
    expect(betaFlags(headers)).not.toContain("fast-mode-2026-02-01");
    expect(headers).toEqual(coldOAuth);
  });

  it("a non-Claude client B after A gets static defaults, not A", () => {
    env.ingress(A_HEADERS);
    build(env.DefaultExecutor, "claude", API_KEY, A_HEADERS);
    const postman = Object.freeze({ "user-agent": "PostmanRuntime/7.43.0", "anthropic-version": "2023-06-01" });
    env.ingress(postman);
    const headers = build(env.DefaultExecutor, "claude", API_KEY, postman);
    for (const marker of A_MARKERS) expect(serialize(headers)).not.toContain(marker);
    expect(headers).toEqual(coldApiKey);
  });

  it("a distinct Claude client B gets only its own identity", () => {
    env.ingress(A_HEADERS);
    build(env.DefaultExecutor, "claude", API_KEY, A_HEADERS);
    env.ingress(B_DISTINCT_HEADERS);
    const headers = build(env.DefaultExecutor, "claude", { apiKey: "sk-ant-api-other-connection" }, B_DISTINCT_HEADERS);
    for (const marker of A_MARKERS) expect(serialize(headers)).not.toContain(marker);
    expect(headers["user-agent"]).toBe(B_DISTINCT_HEADERS["user-agent"]);
    expect(headers["x-claude-code-session-id"]).toBe("session-principal-b");
    expect(betaFlags(headers)).toContain("b-private-beta-2099-02-02");
    // B did not send a package version: the static default applies, not A's.
    expect(headers["X-Stainless-Package-Version"] ?? headers["x-stainless-package-version"]).toBe(coldApiKey["X-Stainless-Package-Version"]);
  });

  it("denied and malformed entries cannot poison a later request", () => {
    const hostile = Object.freeze({
      "user-agent": "claude-code/9.9.9",
      authorization: "Bearer stolen",
      cookie: "session=stolen",
      "x-api-key": "sk-ant-client-key",
      "x-9r-capture-consent": "1",
      "x-forwarded-for": "10.0.0.1",
      "x-stainless-os": "OS\r\nInjected: yes",
      "x-stainless-arch": ["arm64"],
      "x-stainless-lang": 42,
    });
    env.ingress(hostile);
    const same = build(env.DefaultExecutor, "claude", API_KEY, hostile);
    expect(same["x-api-key"]).toBe(API_KEY.apiKey);
    expect(same.authorization).toBeUndefined();
    expect(same.Authorization).toBeUndefined();
    expect(same.cookie).toBeUndefined();
    expect(same["x-forwarded-for"]).toBeUndefined();
    expect(serialize(same)).not.toContain("Injected");
    expect(serialize(same)).not.toContain("stolen");

    const malformedIdentity = Object.freeze({ "user-agent": ["claude-code/1"], "x-app": 7, "x-stainless-os": "M-OS" });
    env.ingress(malformedIdentity);
    expect(() => build(env.DefaultExecutor, "claude", API_KEY, malformedIdentity)).not.toThrow();
    expect(build(env.DefaultExecutor, "claude", API_KEY, malformedIdentity)).toEqual(coldApiKey);

    const later = build(env.DefaultExecutor, "claude", API_KEY, {});
    expect(later).toEqual(coldApiKey);
  });

  it("beta union is pure: a first-party build does not leak betas into a later third-party build", () => {
    const ctx = Object.freeze({ "user-agent": "claude-code/9.9.3", "anthropic-beta": "a-private-beta-2099-01-01" });
    const coldAgentRouter = build(env.DefaultExecutor, "agentrouter", { apiKey: "ar-key" }, Object.freeze({ "user-agent": "claude-code/9.9.3" }));
    env.ingress(ctx);
    build(env.DefaultExecutor, "claude", API_KEY, ctx);
    const first = build(env.DefaultExecutor, "agentrouter", { apiKey: "ar-key" }, ctx);
    const again = build(env.DefaultExecutor, "agentrouter", { apiKey: "ar-key" }, ctx);
    expect(betaFlags(first)).toEqual([...betaFlags(coldAgentRouter), "a-private-beta-2099-01-01"]);
    expect(betaFlags(first)).not.toContain("prompt-caching-scope-2026-01-05");
    expect(again).toEqual(first);
  });

  it("repeated and concurrently admitted contexts each keep their own identity", async () => {
    const contexts = Array.from({ length: 8 }, (_, i) => Object.freeze({
      "user-agent": `claude-cli/9.9.${i} (external, cli) principal-${i}`,
      "x-claude-code-session-id": `session-${i}`,
      "anthropic-beta": `p${i}-beta-2099-01-01`,
    }));
    // All requests pass admission before any reaches upstream header building.
    for (const ctx of contexts) env.ingress(ctx);
    const results = await Promise.all(contexts.map(async (ctx, i) => {
      await new Promise((resolve) => setTimeout(resolve, (i * 7) % 5));
      return build(env.DefaultExecutor, "claude", i % 2 ? OAUTH : API_KEY, ctx);
    }));
    results.forEach((headers, i) => {
      expect(headers["x-claude-code-session-id"]).toBe(`session-${i}`);
      expect(headers["user-agent"]).toBe(contexts[i]["user-agent"]);
      const flags = betaFlags(headers);
      expect(flags).toContain(`p${i}-beta-2099-01-01`);
      for (let j = 0; j < contexts.length; j++) if (j !== i) expect(flags).not.toContain(`p${j}-beta-2099-01-01`);
    });
    for (const ctx of contexts) {
      expect(build(env.DefaultExecutor, "claude", API_KEY, ctx)).toEqual(build(env.DefaultExecutor, "claude", API_KEY, ctx));
    }
  });

  it("never mutates the caller's client header object", () => {
    const ctx = { "user-agent": "claude-code/9.9.4", "anthropic-beta": "a-private-beta-2099-01-01", "x-app": "cli" };
    const snapshot = { ...ctx };
    build(env.DefaultExecutor, "claude", API_KEY, ctx);
    build(env.DefaultExecutor, "claude", OAUTH, ctx);
    build(env.DefaultExecutor, "agentrouter", { apiKey: "ar-key" }, ctx);
    expect(ctx).toEqual(snapshot);
  });

  it("cold start without any client headers uses static registry defaults", () => {
    const headers = build(env.DefaultExecutor, "claude", API_KEY, undefined);
    expect(headers["User-Agent"]).toMatch(/^claude-cli\//);
    expect(headers["Anthropic-Version"] ?? headers["anthropic-version"]).toBe("2023-06-01");
    expect(headers["x-claude-code-session-id"]).toBeUndefined();
    expect(headers).toEqual(coldApiKey);
  });

  it("keeps no process-global identity state or legacy cache exports", () => {
    expect(env.cache.cacheClaudeHeaders).toBeUndefined();
    expect(env.cache.getCachedClaudeHeaders).toBeUndefined();
    expect(readFileSync(CHAT_HANDLER, "utf8")).not.toMatch(/claudeHeaderCache|cacheClaudeHeaders/);
  });

  it("selector returns a fresh whitelisted object per call, or null", () => {
    const select = env.cache.selectClaudeIdentityHeaders;
    expect(typeof select).toBe("function");
    const first = select(A_HEADERS);
    const second = select(A_HEADERS);
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    first["user-agent"] = "tampered";
    expect(select(A_HEADERS)["user-agent"]).toBe(A_HEADERS["user-agent"]);
    for (const bad of [null, undefined, "claude-code", 1, [], {}, { "user-agent": "curl/8" }, { "user-agent": ["claude-code/1"] }]) {
      expect(select(bad)).toBeNull();
    }
  });
});
