// #2817: Codex reset-credit and Claude reset-grant redemptions are serialized
// per connection, claimed durably before spend, and an ambiguous provider
// outcome stays "unknown" (no resend) across module reload and DB reopen.
// Real routes, real helper, real consume functions and a private SQLite DB;
// only the physical provider transport (proxyAwareFetch) is mocked.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  proxyAwareFetch: vi.fn(),
  refreshAndUpdateCredentials: vi.fn(),
  resolveConnectionProxyConfig: vi.fn(),
}));

vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: mocks.proxyAwareFetch }));
vi.mock("open-sse/index.js", () => ({}));
vi.mock("open-sse/services/usage.js", async () => {
  const codex = await import("../../open-sse/services/usage/codex.js");
  const claude = await import("../../open-sse/services/usage/claude.js");
  return {
    consumeCodexRateLimitResetCredit: codex.consumeCodexRateLimitResetCredit,
    getCodexRateLimitResetCredits: codex.getCodexRateLimitResetCredits,
    consumeClaudeResetGrant: claude.consumeClaudeResetGrant,
  };
});
vi.mock("@/shared/services/providerCredentials", () => ({
  refreshAndUpdateCredentials: mocks.refreshAndUpdateCredentials,
}));
vi.mock("@/lib/network/connectionProxy", () => ({
  resolveConnectionProxyConfig: mocks.resolveConnectionProxyConfig,
}));
vi.mock("@/dashboardGuard", () => ({ isNonAdminApiKeyCaller: vi.fn().mockResolvedValue(false) }));

const LOCAL_KEY = Symbol.for("durindoor.limitResetRedemption.inFlight");
const STRICT_PROXY = { connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.invalid:8080", strictProxy: true };

let dir;
let oldHome;
let oldDataDir;

function closeDb() {
  try { global._dbAdapter?.instance?.close?.(); } catch {}
  delete global._dbAdapter;
}

beforeEach(() => {
  oldHome = process.env.HOME;
  oldDataDir = process.env.DATA_DIR;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-reset-2817-"));
  process.env.HOME = dir;
  process.env.DATA_DIR = path.join(dir, "data");
  closeDb();
  delete globalThis[LOCAL_KEY];
  vi.resetModules();
  vi.clearAllMocks();
  mocks.resolveConnectionProxyConfig.mockResolvedValue(STRICT_PROXY);
  mocks.refreshAndUpdateCredentials.mockImplementation(async (connection) => ({ connection }));
});

afterEach(() => {
  closeDb();
  delete globalThis[LOCAL_KEY];
  if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  if (oldDataDir === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = oldDataDir;
  fs.rmSync(dir, { recursive: true, force: true });
});

const db = () => import("@/lib/db/index.js");
const codexRoute = () => import("../../src/app/api/usage/[connectionId]/codex-reset-credits/route.js");
const claudeRoute = () => import("../../src/app/api/usage/[connectionId]/claude-reset/route.js");
const helper = () => import("../../src/lib/auth/limitResetRedemption.js");

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ctx = (connectionId) => ({ params: Promise.resolve({ connectionId }) });
const codexPost = async (id) => (await codexRoute()).POST(new Request(`http://localhost/api/usage/${id}/codex-reset-credits`, { method: "POST" }), ctx(id));
const claudePost = async (id, grantId = "grant_1") => (await claudeRoute()).POST(new Request(`http://localhost/api/usage/${id}/claude-reset`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(grantId ? { grantId } : {}),
}), ctx(id));

const isCodexConsume = ([url, init]) => init?.method === "POST" && String(url).includes("reset-credits");
const isClaudeReset = ([url, init]) => init?.method === "POST" && init?.body?.includes?.("cedar_ember");
const codexConsumeCalls = () => mocks.proxyAwareFetch.mock.calls.filter(isCodexConsume);
const claudeResetCalls = () => mocks.proxyAwareFetch.mock.calls.filter(isClaudeReset);

async function codexConnection(extra = {}) {
  return (await db()).createProviderConnection({
    provider: "codex", authType: "access_token", name: "codex", accessToken: "codex-tok",
    providerSpecificData: { workspaceId: "acct_1" }, ...extra,
  });
}

async function claudeConnection() {
  return (await db()).createProviderConnection({ provider: "claude", authType: "oauth", name: "claude", accessToken: "claude-tok", refreshToken: "r" });
}

async function storedState(id) {
  const connection = await (await db()).getProviderConnectionById(id);
  return (await helper()).readLimitResetRedemption(connection);
}

// Claude: profile GET succeeds; the reset POST is delegated to `reset`.
function claudeProvider(reset) {
  mocks.proxyAwareFetch.mockImplementation(async (url, init) => {
    if (init?.method === "GET") return json({ organization: { uuid: "org_1" } });
    return reset(url, init);
  });
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

describe("#2817 Codex reset-credit redemption", () => {
  it("overlapping POSTs spend once; the second is refused with 409 before any provider call", async () => {
    const conn = await codexConnection();
    const gate = deferred();
    mocks.proxyAwareFetch.mockImplementation(async () => { await gate.promise; return json({ code: "reset", windows_reset: 2 }); });

    const first = codexPost(conn.id);
    await vi.waitFor(() => expect(codexConsumeCalls()).toHaveLength(1));
    const second = await codexPost(conn.id);
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ code: "limit_reset_in_progress", reset: false });

    gate.resolve();
    const ok = await first;
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ code: "reset", reset: true, windows_reset: 2 });
    expect(codexConsumeCalls()).toHaveLength(1);
    // Proxy binding reaches the physical call.
    expect(codexConsumeCalls()[0][2]).toMatchObject({ connectionProxyEnabled: true, strictProxy: true, connectionProxyUrl: STRICT_PROXY.connectionProxyUrl });
    // The provider idempotency key is server-generated, not client controlled.
    expect(JSON.parse(codexConsumeCalls()[0][1].body).redeem_request_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await storedState(conn.id)).toBeNull();

    // A later legitimate redemption runs again after a definite success.
    mocks.proxyAwareFetch.mockResolvedValue(json({ code: "reset", windows_reset: 1 }));
    expect((await codexPost(conn.id)).status).toBe(200);
    expect(codexConsumeCalls()).toHaveLength(2);
  });

  it("a lost response stays unknown, survives module reload and DB reopen, and retries send nothing", async () => {
    const conn = await codexConnection();
    mocks.proxyAwareFetch.mockRejectedValue(new Error("socket hang up (timeout)"));

    const lost = await codexPost(conn.id);
    expect(lost.status).toBe(409);
    expect(await lost.json()).toMatchObject({ code: "limit_reset_outcome_unknown", outcome: "unknown", reset: false });
    expect(codexConsumeCalls()).toHaveLength(1);
    const record = await storedState(conn.id);
    expect(record).toMatchObject({ state: "unknown", kind: "codex" });

    mocks.proxyAwareFetch.mockResolvedValue(json({ code: "reset", windows_reset: 1 }));
    const retry = await codexPost(conn.id);
    expect(retry.status).toBe(409);
    expect(await retry.json()).toMatchObject({ code: "limit_reset_outcome_unknown", attemptId: record.attemptId });
    expect(codexConsumeCalls()).toHaveLength(1);

    // Simulated restart: forget the module graph, process-local state and DB handle.
    closeDb();
    delete globalThis[LOCAL_KEY];
    vi.resetModules();
    const afterRestart = await codexPost(conn.id);
    expect(afterRestart.status).toBe(409);
    expect((await afterRestart.json()).code).toBe("limit_reset_outcome_unknown");
    expect(codexConsumeCalls()).toHaveLength(1);
    const stored = await (await db()).getProviderConnectionById(conn.id);
    expect(JSON.stringify(stored.providerSpecificData)).not.toContain("codex-tok");

    // Only the explicit operator recovery with the exact attempt id clears it.
    const { clearLimitResetRedemption } = await helper();
    expect(await clearLimitResetRedemption(conn.id, "wrong-id")).toBe(false);
    expect(await clearLimitResetRedemption(conn.id, record.attemptId)).toBe(true);
    expect((await codexPost(conn.id)).status).toBe(200);
    expect(codexConsumeCalls()).toHaveLength(2);
  });

  it("5xx and unrecognized 2xx outcomes are unknown, never an ordinary 500", async () => {
    const a = await codexConnection({ name: "a" });
    const b = await codexConnection({ name: "b" });
    mocks.proxyAwareFetch.mockResolvedValueOnce(json({ error: "upstream" }, 503));
    const r1 = await codexPost(a.id);
    expect(r1.status).toBe(409);
    expect((await r1.json()).outcome).toBe("unknown");

    mocks.proxyAwareFetch.mockResolvedValueOnce(json({ code: "something_new" }));
    const r2 = await codexPost(b.id);
    expect(r2.status).toBe(409);
    expect((await r2.json()).outcome).toBe("unknown");
    expect((await storedState(a.id)).state).toBe("unknown");
    expect((await storedState(b.id)).state).toBe("unknown");
  });

  it("connections are independent: an unknown or in-flight one does not block another", async () => {
    const a = await codexConnection({ name: "a" });
    const b = await codexConnection({ name: "b" });
    mocks.proxyAwareFetch.mockRejectedValueOnce(new Error("ETIMEDOUT"));
    expect((await codexPost(a.id)).status).toBe(409);

    const gate = deferred();
    mocks.proxyAwareFetch.mockImplementation(async () => { await gate.promise; return json({ code: "reset", windows_reset: 1 }); });
    const pendingB = codexPost(b.id);
    const c = await codexConnection({ name: "c" });
    const pendingC = codexPost(c.id);
    await vi.waitFor(() => expect(codexConsumeCalls()).toHaveLength(3));
    gate.resolve();
    expect((await pendingB).status).toBe(200);
    expect((await pendingC).status).toBe(200);
    expect((await storedState(a.id)).state).toBe("unknown");
  });

  it("known definite outcomes keep their mapping and release the claim", async () => {
    const conn = await codexConnection();
    mocks.proxyAwareFetch.mockResolvedValueOnce(json({ code: "no_credit", windows_reset: 0 }));
    const noCredit = await codexPost(conn.id);
    expect(noCredit.status).toBe(409);
    expect((await noCredit.json()).code).toBe("no_credit");
    expect(await storedState(conn.id)).toBeNull();

    mocks.proxyAwareFetch.mockResolvedValueOnce(json({ code: "invalid_request", message: "bad" }, 400));
    const rejected = await codexPost(conn.id);
    expect(rejected.status).toBe(400);
    expect(await storedState(conn.id)).toBeNull();
    expect(codexConsumeCalls()).toHaveLength(2);
  });

  it("OAuth auth-expired retry reuses the same redeem id inside one claim", async () => {
    const conn = await codexConnection({ authType: "oauth", refreshToken: "r" });
    mocks.proxyAwareFetch
      .mockResolvedValueOnce(json({ code: "unauthorized", message: "token expired" }, 401))
      .mockResolvedValueOnce(json({ code: "reset", windows_reset: 1 }));
    const response = await codexPost(conn.id);
    expect(response.status).toBe(200);
    const ids = codexConsumeCalls().map(([, init]) => JSON.parse(init.body).redeem_request_id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(await storedState(conn.id)).toBeNull();
  });

  it("refused requests (not found, wrong provider/auth, refresh failure) never claim or call the provider", async () => {
    const claude = await claudeConnection();
    const apiKey = await codexConnection({ authType: "apikey", apiKey: "k", accessToken: undefined });
    const oauth = await codexConnection({ authType: "oauth", refreshToken: "r" });
    mocks.refreshAndUpdateCredentials.mockRejectedValue(new Error("invalid_grant"));

    expect((await codexPost("missing")).status).toBe(404);
    expect((await codexPost(claude.id)).status).toBe(400);
    expect((await codexPost(apiKey.id)).status).toBe(400);
    expect((await codexPost(oauth.id)).status).toBe(401);
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
    for (const id of [claude.id, apiKey.id, oauth.id]) expect(await storedState(id)).toBeNull();
  });
});

describe("#2817 Claude reset-grant redemption", () => {
  it("overlapping POSTs spend once and a later legitimate consume still works", async () => {
    const conn = await claudeConnection();
    const gate = deferred();
    claudeProvider(async () => { await gate.promise; return json({ result: "reset", resets_left: 1 }); });

    const first = claudePost(conn.id);
    await vi.waitFor(() => expect(claudeResetCalls()).toHaveLength(1));
    const second = await claudePost(conn.id, "grant_2");
    expect(second.status).toBe(409);
    expect((await second.json()).code).toBe("limit_reset_in_progress");

    gate.resolve();
    const ok = await first;
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, result: "reset", resetsLeft: 1 });
    expect(claudeResetCalls()).toHaveLength(1);
    expect(claudeResetCalls()[0][2]).toMatchObject({ strictProxy: true });

    claudeProvider(async () => json({ result: "reset", resets_left: 0 }));
    expect((await claudePost(conn.id, "grant_2")).status).toBe(200);
    expect(claudeResetCalls()).toHaveLength(2);
  });

  it("a lost reset response stays unknown across reload and the retry sends zero redemptions", async () => {
    const conn = await claudeConnection();
    claudeProvider(async () => { throw new Error("fetch failed: other side closed"); });
    const lost = await claudePost(conn.id);
    expect(lost.status).toBe(409);
    expect((await lost.json()).outcome).toBe("unknown");
    expect(claudeResetCalls()).toHaveLength(1);

    closeDb();
    delete globalThis[LOCAL_KEY];
    vi.resetModules();
    mocks.proxyAwareFetch.mockClear();
    claudeProvider(async () => json({ result: "reset" }));
    const retry = await claudePost(conn.id);
    expect(retry.status).toBe(409);
    expect((await retry.json()).code).toBe("limit_reset_outcome_unknown");
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
    expect(await storedState(conn.id)).toMatchObject({ state: "unknown", kind: "claude" });
  });

  it.each(["pending", "unexpected", { status: "pending" }])(
    "unrecognized 2xx result %j persists unknown and a second call sends no redemption",
    async (result) => {
      const conn = await claudeConnection();
      claudeProvider(async () => json({ result }));

      const first = await claudePost(conn.id);
      expect(first.status).toBe(409);
      expect(await first.json()).toMatchObject({ code: "limit_reset_outcome_unknown", outcome: "unknown" });
      expect(claudeResetCalls()).toHaveLength(1);
      const record = await storedState(conn.id);
      expect(record).toMatchObject({ state: "unknown", kind: "claude" });

      // Reopen SQLite and forget process-local state: the durable claim fences retries.
      closeDb();
      delete globalThis[LOCAL_KEY];
      vi.resetModules();
      mocks.proxyAwareFetch.mockClear();
      claudeProvider(async () => json({ result: "reset" }));
      const second = await claudePost(conn.id, "grant_2");
      expect(second.status).toBe(409);
      expect(await second.json()).toMatchObject({
        code: "limit_reset_outcome_unknown", outcome: "unknown", attemptId: record.attemptId,
      });
      expect(claudeResetCalls()).toHaveLength(0);
      expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
      expect(await storedState(conn.id)).toEqual(record);
    },
  );

  it("known rejections stay definite; 5xx is unknown; pre-dispatch failures release the claim", async () => {
    const conn = await claudeConnection();
    claudeProvider(async () => json({ result: "no_grant", reason: "no_grant" }, 409));
    const rejected = await claudePost(conn.id);
    expect(rejected.status).toBe(409);
    expect(await rejected.json()).toMatchObject({ ok: false, result: "no_grant" });
    expect(await storedState(conn.id)).toBeNull();

    claudeProvider(async () => json({ result: "not_eligible", reason: "window" }, 409));
    expect((await claudePost(conn.id)).status).toBe(409);
    expect(await storedState(conn.id)).toBeNull();

    // Profile lookup rejected before the reset POST: nothing was spent.
    mocks.proxyAwareFetch.mockImplementation(async () => json({}, 403));
    expect((await claudePost(conn.id)).status).toBe(500);
    expect(await storedState(conn.id)).toBeNull();

    claudeProvider(async () => json({ error: { message: "overloaded" } }, 529));
    const unknown = await claudePost(conn.id);
    expect(unknown.status).toBe(409);
    expect((await unknown.json()).outcome).toBe("unknown");
    expect(claudeResetCalls()).toHaveLength(3);
  });

  it("refused requests (not found, wrong provider, missing grant) never claim or call the provider", async () => {
    const codex = await codexConnection();
    const claude = await claudeConnection();
    expect((await claudePost("missing")).status).toBe(404);
    expect((await claudePost(codex.id)).status).toBe(400);
    expect((await claudePost(claude.id, null)).status).toBe(400);
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
    expect(await storedState(codex.id)).toBeNull();
    expect(await storedState(claude.id)).toBeNull();
  });
});
