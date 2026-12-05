// Refresh runtime ports (#2255/#2314): open-sse refresh code reaches app
// persistence and app OAuth services only through injected options.runtime
// callbacks. Missing callbacks fail closed and never run an unfenced exchange.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  proxyAwareFetch: vi.fn(),
  refreshCursorToken: vi.fn(),
  exchangeAntigravityRefresh: vi.fn(),
  claimCodexRefreshAttempt: vi.fn(),
  xaiRefresh: vi.fn(),
  xaiConstructed: 0,
}));

vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: mocks.proxyAwareFetch }));
vi.mock("../../open-sse/services/tokenRefresh/cursor.js", () => ({ refreshCursorToken: mocks.refreshCursorToken }));
vi.mock("../../src/lib/antigravity/refreshProtocol.js", async (importOriginal) => ({
  ...(await importOriginal()),
  exchangeAntigravityRefresh: mocks.exchangeAntigravityRefresh,
}));
vi.mock("../../src/lib/db/repos/connectionsRepo.js", async (importOriginal) => ({
  ...(await importOriginal()),
  claimCodexRefreshAttempt: mocks.claimCodexRefreshAttempt,
}));
vi.mock("../../src/lib/oauth/services/xai.js", async (importOriginal) => ({
  ...(await importOriginal()),
  XaiService: class {
    constructor() { mocks.xaiConstructed += 1; }
    refreshAccessToken(...args) { return mocks.xaiRefresh(...args); }
  },
}));

const core = () => import("../../open-sse/services/tokenRefresh.js");
const providers = () => import("../../open-sse/services/tokenRefresh/providers.js");
const app = () => import("../../src/sse/services/tokenRefresh.js");
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

let tokenSeq = 0;
const freshToken = (label) => `${label}-${++tokenSeq}`;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  for (const fn of [mocks.proxyAwareFetch, mocks.refreshCursorToken, mocks.exchangeAntigravityRefresh,
    mocks.claimCodexRefreshAttempt, mocks.xaiRefresh, ...Object.values(log)]) fn.mockReset();
});

afterEach(() => vi.useRealTimers());

describe("core refresh code has no upward app imports", () => {
  it("imports nothing from src/ in the refresh modules", () => {
    for (const file of ["open-sse/services/tokenRefresh.js", "open-sse/services/tokenRefresh/providers.js"]) {
      const source = fs.readFileSync(path.join(root, file), "utf8");
      expect(source, file).not.toMatch(/(?:from\s*|import\(\s*)["'][^"']*\bsrc\//);
      expect(source, file).not.toContain("providerParity/codex");
    }
  });
});

describe("Kimi refresh gate without the app parity config", () => {
  it("accepts only the Kimi Coding provider ids and sends the core device identity", async () => {
    mocks.proxyAwareFetch.mockImplementation(async () => jsonResponse({ access_token: "K", refresh_token: "KR", expires_in: 60 }));
    const { refreshKimiToken } = await providers();
    expect(await refreshKimiToken("kimi", { refreshToken: freshToken("k") }, log)).toBeNull();
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
    const result = await refreshKimiToken("kimi-ai", { refreshToken: freshToken("k"), providerSpecificData: { deviceId: "dev-1" } }, log);
    expect(result).toMatchObject({ accessToken: "K", refreshToken: "KR" });
    expect(mocks.proxyAwareFetch.mock.calls[0][1].headers["X-Msh-Device-Id"]).toBe("dev-1");
  });
});

describe("Codex claim callback", () => {
  it("claims with the exact fingerprint before the exchange and forwards the immutable proxy", async () => {
    const order = [];
    const runtime = {
      claimCodexRefreshAttempt: vi.fn(async (...args) => { order.push(["claim", ...args]); return true; }),
    };
    mocks.proxyAwareFetch.mockImplementation(async (_url, init, proxy) => {
      order.push(["fetch", init.noTransportReplay, proxy]);
      return jsonResponse({ access_token: "A2", refresh_token: "R2", expires_in: 3600 });
    });
    const { refreshTokenByProvider } = await core();
    const { digestMemoryKey } = await import("../../open-sse/utils/memoryKey.js");
    const { PROVIDERS } = await import("../../open-sse/config/providers.js");
    const proxy = Object.freeze({ proxyMode: "direct" });
    const refreshToken = freshToken("codex");

    const result = await refreshTokenByProvider("codex", { id: "conn-c", refreshToken }, log, proxy, { runtime });

    expect(result).toMatchObject({ accessToken: "A2", refreshToken: "R2", expiresIn: 3600 });
    expect(order).toEqual([
      ["claim", "conn-c", refreshToken, digestMemoryKey("codex-refresh-attempt", PROVIDERS.codex.clientId, refreshToken)],
      ["fetch", true, proxy],
    ]);
  });

  it("refused claim, throwing claim and missing runtime all return null without any exchange", async () => {
    const { refreshTokenByProvider, refreshCodexToken } = await core();
    const refused = { claimCodexRefreshAttempt: vi.fn(async () => false) };
    const throwing = { claimCodexRefreshAttempt: vi.fn(async () => { throw new Error("db down"); }) };

    expect(await refreshTokenByProvider("codex", { id: "c1", refreshToken: freshToken("c") }, log, null, { runtime: refused })).toBeNull();
    expect(await refreshTokenByProvider("codex", { id: "c2", refreshToken: freshToken("c") }, log, null, { runtime: throwing })).toBeNull();
    expect(await refreshTokenByProvider("codex", { id: "c3", refreshToken: freshToken("c") }, log, null)).toBeNull();
    expect(await refreshCodexToken(freshToken("c"), log, null, "c4", null)).toBeNull();
    expect(await refreshCodexToken(freshToken("c"), log, null, "c5", null, { runtime: { claimCodexRefreshAttempt: "nope" } })).toBeNull();
    expect(refused.claimCodexRefreshAttempt).toHaveBeenCalledTimes(1);
    expect(throwing.claimCodexRefreshAttempt).toHaveBeenCalledTimes(1);
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
  });

  it("keeps the workspace check after a claimed exchange", async () => {
    const runtime = { claimCodexRefreshAttempt: vi.fn(async () => true) };
    const idToken = `x.${Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "ws-other" } })).toString("base64url")}.y`;
    mocks.proxyAwareFetch.mockResolvedValue(jsonResponse({ access_token: "A", refresh_token: "R-new", expires_in: 60, id_token: idToken }));
    const { refreshCodexToken } = await core();
    const result = await refreshCodexToken(freshToken("ws"), log, null, "conn-ws", "ws-bound", { runtime });
    expect(result).toEqual({ error: "unrecoverable_refresh_error", code: "workspace_mismatch" });
    expect(runtime.claimCodexRefreshAttempt).toHaveBeenCalledTimes(1);
  });

  it("an unpersisted grant needs no claim and refreshAccessToken forwards options", async () => {
    mocks.proxyAwareFetch.mockImplementation(async () => jsonResponse({ access_token: "A", refresh_token: "R", expires_in: 60 }));
    const { refreshAccessToken } = await core();
    const runtime = { claimCodexRefreshAttempt: vi.fn(async () => true) };
    expect(await refreshAccessToken("codex", freshToken("u"), {}, log, null)).toMatchObject({ accessToken: "A" });
    expect(await refreshAccessToken("codex", freshToken("p"), { id: "conn-p" }, log, null, { runtime })).toMatchObject({ accessToken: "A" });
    expect(runtime.claimCodexRefreshAttempt).toHaveBeenCalledWith("conn-p", expect.any(String), expect.any(String));
  });
});

describe("xAI exchange callback", () => {
  it("passes token and proxy through and maps the raw token fields", async () => {
    const proxy = { proxyMode: "direct" };
    const runtime = { refreshXaiAccessToken: vi.fn(async () => ({ access_token: "XA", refresh_token: "XR", expires_in: 900, id_token: "XI", extra: 1 })) };
    const { refreshTokenByProvider, getAccessToken } = await core();
    const token = freshToken("xai");
    expect(await refreshTokenByProvider("grok-cli", { refreshToken: token }, log, proxy, { runtime }))
      .toEqual({ accessToken: "XA", refreshToken: "XR", expiresIn: 900, idToken: "XI" });
    expect(runtime.refreshXaiAccessToken).toHaveBeenCalledWith(token, proxy);

    runtime.refreshXaiAccessToken.mockResolvedValueOnce({ access_token: "XB", expires_in: 1 });
    const kept = freshToken("xai");
    expect(await getAccessToken("xai", { refreshToken: kept }, log, null, { runtime }))
      .toEqual({ accessToken: "XB", refreshToken: kept, expiresIn: 1, idToken: undefined });
  });

  it("maps invalid_grant, treats other failures as null, and refuses without a runtime", async () => {
    const { refreshXaiToken } = await providers();
    const runtime = { refreshXaiAccessToken: vi.fn() };
    runtime.refreshXaiAccessToken.mockRejectedValueOnce(new Error("xAI token refresh failed (HTTP 400): invalid_grant"));
    expect(await refreshXaiToken(freshToken("x"), log, null, { runtime })).toEqual({ error: "invalid_grant" });
    runtime.refreshXaiAccessToken.mockRejectedValueOnce(new Error("xAI token refresh failed (HTTP 502)"));
    expect(await refreshXaiToken(freshToken("x"), log, null, { runtime })).toBeNull();
    expect(await refreshXaiToken(freshToken("x"), log)).toBeNull();
    expect(await refreshXaiToken(freshToken("x"), log, null, { runtime: {} })).toBeNull();
    expect(runtime.refreshXaiAccessToken).toHaveBeenCalledTimes(2);
  });

  it("deduplicates concurrent same-token refreshes into one callback", async () => {
    let release;
    const runtime = { refreshXaiAccessToken: vi.fn(() => new Promise((resolve) => { release = resolve; })) };
    const { refreshXaiToken } = await providers();
    const token = freshToken("dedup");
    const a = refreshXaiToken(token, log, null, { runtime });
    const b = refreshXaiToken(token, log, null, { runtime });
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    release({ access_token: "D", refresh_token: "DR", expires_in: 5 });
    expect(await a).toEqual(await b);
    expect(runtime.refreshXaiAccessToken).toHaveBeenCalledTimes(1);
  });
});

describe("Antigravity lease callback", () => {
  it("passes connection, bound credentials and a dispatch that performs the Google exchange", async () => {
    const leaseResult = { accessToken: "G" };
    const runtime = {
      exchangeAntigravityRefresh: vi.fn(async (args) => {
        expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
        const detailed = await args.dispatch();
        expect(detailed).toMatchObject({ ok: true });
        return leaseResult;
      }),
    };
    mocks.proxyAwareFetch.mockResolvedValue(jsonResponse({ access_token: "G", expires_in: 3600 }));
    const { refreshTokenByProvider } = await core();
    const credentials = { connectionId: "ag-1", refreshToken: freshToken("ag") };
    const result = await refreshTokenByProvider("agy", credentials, log, null, { runtime });
    expect(result).toBe(leaseResult);
    const [args] = runtime.exchangeAntigravityRefresh.mock.calls[0];
    expect(Object.keys(args).sort()).toEqual(["connectionId", "credentials", "dispatch"]);
    expect(args.connectionId).toBe("ag-1");
    expect(args.credentials).toEqual({ ...credentials, provider: "agy", id: "ag-1" });
    expect(mocks.proxyAwareFetch).toHaveBeenCalledTimes(1);
  });

  it("keeps missing-ID and client-binding short circuits and blocks without a runtime", async () => {
    const { refreshTokenByProvider, refreshAccessToken } = await core();
    const runtime = { exchangeAntigravityRefresh: vi.fn() };
    expect(await refreshTokenByProvider("antigravity", { refreshToken: freshToken("ag") }, log, null, { runtime })).toBeNull();
    const mismatched = { connectionId: "ag-2", refreshToken: freshToken("ag"), providerSpecificData: { oauthClientBinding: "v1:deadbeef" } };
    expect(await refreshTokenByProvider("antigravity", mismatched, log, null, { runtime })).toEqual({ blocked: true, category: "reauth_required" });
    expect(await refreshTokenByProvider("antigravity", { connectionId: "ag-3", refreshToken: freshToken("ag") }, log, null))
      .toEqual({ blocked: true, category: "pre_dispatch_failure" });
    expect(await refreshAccessToken("antigravity", freshToken("ag"), { id: "ag-4" }, log, null, { runtime })).toBeNull();
    expect(runtime.exchangeAntigravityRefresh).not.toHaveBeenCalled();
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
  });
});

describe("Cursor options pass through unchanged", () => {
  it("hands Cursor the caller's exact options object", async () => {
    mocks.refreshCursorToken.mockResolvedValue({ accessToken: "cur" });
    const { refreshTokenByProvider } = await core();
    const options = { signal: new AbortController().signal, runtime: {} };
    const proxy = { proxyMode: "direct" };
    await refreshTokenByProvider("cursor", { refreshToken: "cur-r" }, log, proxy, options);
    expect(mocks.refreshCursorToken).toHaveBeenCalledWith("cur-r", log, proxy, options);
    expect(mocks.refreshCursorToken.mock.calls[0][3]).toBe(options);
  });
});

describe("app adapter injects the app-owned runtime", () => {
  it("wires xAI through one lazily created XaiService and returns raw fields to core", async () => {
    mocks.xaiRefresh.mockResolvedValue({ access_token: "AX", refresh_token: "AR", expires_in: 10 });
    const { refreshTokenByProvider, getAccessToken } = await app();
    const proxy = { proxyMode: "direct" };
    const token = freshToken("app-x");
    expect(await refreshTokenByProvider("xai", { refreshToken: token }, proxy))
      .toEqual({ accessToken: "AX", refreshToken: "AR", expiresIn: 10, idToken: undefined });
    expect(await getAccessToken("grok-cli", { refreshToken: freshToken("app-x") })).toMatchObject({ accessToken: "AX" });
    expect(mocks.xaiRefresh).toHaveBeenNthCalledWith(1, token, proxy);
    expect(mocks.xaiConstructed).toBe(1);
  });

  it("wires the transactional Codex claim and Antigravity lease implementations", async () => {
    mocks.claimCodexRefreshAttempt.mockResolvedValue(false);
    mocks.exchangeAntigravityRefresh.mockResolvedValue({ blocked: true, category: "busy" });
    const { refreshTokenByProvider, refreshAccessToken } = await app();
    const token = freshToken("app-c");
    expect(await refreshTokenByProvider("codex", { id: "app-conn", refreshToken: token })).toBeNull();
    expect(mocks.claimCodexRefreshAttempt).toHaveBeenCalledWith("app-conn", token, expect.any(String));
    expect(await refreshAccessToken("codex", freshToken("app-c"), { id: "app-conn-2" })).toBeNull();
    expect(mocks.claimCodexRefreshAttempt).toHaveBeenCalledTimes(2);
    expect(await refreshTokenByProvider("antigravity", { connectionId: "app-ag", refreshToken: freshToken("app-ag") }))
      .toEqual({ blocked: true, category: "busy" });
    expect(mocks.exchangeAntigravityRefresh).toHaveBeenCalledWith(expect.objectContaining({ connectionId: "app-ag", dispatch: expect.any(Function) }));
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
  });

  it("keeps the app export namespace", async () => {
    const mod = await app();
    for (const name of ["refreshAccessToken", "refreshCodexToken", "getAccessToken", "refreshTokenByProvider",
      "checkAndRefreshToken", "updateProviderCredentials", "refreshGitHubAndCopilotTokens", "TOKEN_EXPIRY_BUFFER_MS"]) {
      expect(mod, name).toHaveProperty(name);
    }
    // Server-side composition: the app adapter intentionally exports its frozen
    // refresh runtime so every app caller of the core entrypoints passes the same
    // authoritative callbacks. This is a server module binding, not a client/wire
    // surface; the runtime carries exactly the three core callback ports.
    expect(Object.keys(mod.refreshRuntime).sort()).toEqual([
      "claimCodexRefreshAttempt", "exchangeAntigravityRefresh", "refreshXaiAccessToken"
    ]);
    for (const fn of Object.values(mod.refreshRuntime)) expect(typeof fn).toBe("function");
    expect(Object.isFrozen(mod.refreshRuntime)).toBe(true);
    expect(Object.keys(mod.runtimeOptions)).toEqual(["runtime"]);
    expect(mod.runtimeOptions.runtime).toBe(mod.refreshRuntime);
    expect(Object.isFrozen(mod.runtimeOptions)).toBe(true);
  });
});
