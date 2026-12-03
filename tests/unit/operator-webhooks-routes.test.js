// #1118: webhook routes require a dashboard JWT or CLI token; emit points fire.
// #2697: successful operator CRUD writes a private audit record atomically with
// the settings mutation (real private SQLite + real settingsRepo below).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { afterAll, afterEach } from "vitest";

// Isolate DATA_DIR/HOME before any DB module loads: the webhook service now
// resolves the real adapter for audit, even under the in-memory settings mock.
const isolation = await vi.hoisted(async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const saved = { DATA_DIR: process.env.DATA_DIR, HOME: process.env.HOME };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-webhook-audit-"));
  process.env.DATA_DIR = path.join(dir, "data");
  process.env.HOME = path.join(dir, "home");
  fs.mkdirSync(process.env.HOME, { recursive: true });
  return { dir, saved, rm: (p) => fs.rmSync(p, { recursive: true, force: true }) };
});

const mocks = vi.hoisted(() => ({
  canModify: vi.fn(),
  notify: vi.fn(),
  settings: {},
  getProviderConnections: vi.fn(),
  updateProviderConnection: vi.fn(),
}));

vi.mock("@/lib/settings/settingsPatchAuth", async (orig) => ({ ...(await orig()), canModifySecurityCriticalSettings: mocks.canModify }));
vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(async () => structuredClone(mocks.settings)),
  updateSettings: vi.fn(async (u) => { mocks.settings = { ...mocks.settings, ...(typeof u === "function" ? u(structuredClone(mocks.settings)) : u) }; return mocks.settings; }),
  getProviderConnections: mocks.getProviderConnections,
  updateProviderConnection: mocks.updateProviderConnection,
  getProviderConnectionById: vi.fn(async () => null),
  validateApiKey: vi.fn(),
}));
vi.mock("@/shared/services/providerRateLimitEvidence", () => ({
  recordProviderRateLimitEvidence: vi.fn(),
  clearProviderRateLimitEvidence: vi.fn(),
}));

const listRoute = await import("../../src/app/api/settings/webhooks/route.js");
const itemRoute = await import("../../src/app/api/settings/webhooks/[id]/route.js");
const { markAccountUnavailable } = await import("../../src/sse/services/auth.js");
const localDb = await import("@/lib/localDb");
const { getAdapter } = await import("@/lib/db/driver.js");
const { currentDataFile } = await import("@/lib/db/paths.js");
const { getSettings: realGetSettings, updateSettings: realUpdateSettings } = await import("@/lib/db/repos/settingsRepo.js");
const { OPERATOR_WEBHOOK_AUDIT_SCOPE } = await import("../../src/lib/webhooks/operatorAudit.js");
const { MAX_WEBHOOKS, dispatchWebhookEvent } = await import("../../src/lib/webhooks/index.js");

async function closeDriver() {
  const state = global._dbAdapter;
  try { await state?.instance?.close?.(); } catch {}
  if (state) Object.assign(state, { instance: null, initPromise: null, file: null, cacheKey: null });
}

afterAll(async () => {
  await closeDriver();
  for (const [k, v] of Object.entries(isolation.saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  isolation.rm(isolation.dir);
});

const req = (body) => new Request("http://localhost/api/settings/webhooks", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

describe("webhook routes", () => {
  beforeEach(() => {
    mocks.settings = {};
    mocks.canModify.mockReset();
  });

  it("refuse callers without a dashboard session or CLI token", async () => {
    mocks.canModify.mockResolvedValue(false);
    expect((await listRoute.GET(new Request("http://localhost/x"))).status).toBe(403);
    expect((await listRoute.POST(req({ url: "https://hooks.example.com/x", events: ["test.ping"] }))).status).toBe(403);
    expect((await itemRoute.DELETE(new Request("http://localhost/x"), { params: Promise.resolve({ id: "a" }) })).status).toBe(403);
    expect(mocks.settings.operatorWebhooks).toBeUndefined();
  });

  it("create returns the secret once; list never does; validation errors are 400; delete is 204", async () => {
    mocks.canModify.mockResolvedValue(true);
    const created = await listRoute.POST(req({ url: "https://hooks.example.com/x", events: ["test.ping"] }));
    expect(created.status).toBe(201);
    const { webhook, secret } = await created.json();
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    const list = await (await listRoute.GET(new Request("http://localhost/x"))).json();
    expect(JSON.stringify(list)).not.toContain(secret);
    expect(list.webhooks[0]).toMatchObject({ id: webhook.id, hasSecret: true });
    expect((await listRoute.POST(req({ url: "https://10.0.0.1/x", events: ["test.ping"] }))).status).toBe(400);
    const del = await itemRoute.DELETE(new Request("http://localhost/x"), { params: Promise.resolve({ id: webhook.id }) });
    expect(del.status).toBe(204);
    expect(mocks.settings.operatorWebhooks).toEqual([]);
  });
});

describe("emit points", () => {
  it("markAccountUnavailable emits account.cooldown with a truncated connection id", async () => {
    mocks.getProviderConnections.mockResolvedValue([{ id: "conn-abcdef-123", provider: "openai", backoffLevel: 0 }]);
    mocks.updateProviderConnection.mockResolvedValue({});
    // Observe the real dispatch: a configured destination receives the event.
    const fetcher = vi.fn(async () => new Response("", { status: 200 }));
    mocks.settings = { operatorWebhooks: [{ id: "h", url: "https://hooks.example.com/x", secret: "s", events: ["account.cooldown"], enabled: true, history: [] }] };
    const realFetch = globalThis.fetch;
    globalThis.fetch = fetcher;
    try {
      await markAccountUnavailable("conn-abcdef-123", 503, "upstream down", "openai", "gpt-4o");
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
    } finally {
      globalThis.fetch = realFetch;
    }
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body.event).toBe("account.cooldown");
    expect(body.data).toMatchObject({ provider: "openai", connection: "conn-abc", status: 503 });
    expect(JSON.stringify(body)).not.toContain("conn-abcdef-123");
  });
});

describe("operator webhook audit (#2697, real private SQLite)", () => {
  const URL_CANARY = "https://hooks.example.com/audit-url-canary";
  const NAME_CANARY = "name-canary";
  const params = (id) => ({ params: Promise.resolve({ id }) });
  const patchReq = (body) => new Request("http://localhost/x", { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  const auditRows = async () => (await getAdapter()).all(`SELECT key, value FROM kv WHERE scope = ?`, [OPERATOR_WEBHOOK_AUDIT_SCOPE]);
  const auditRecords = async () => (await auditRows()).map((r) => JSON.parse(r.value)).sort((a, b) => a.at.localeCompare(b.at));
  const failAuditInsert = async () => {
    const db = await getAdapter();
    const run = db.run;
    return vi.spyOn(db, "run").mockImplementation((sql, args) => {
      if (/^INSERT INTO kv\b/.test(sql) && args?.[0] === OPERATOR_WEBHOOK_AUDIT_SCOPE) throw new Error(`disk full ${URL_CANARY} secret-canary`);
      return run(sql, args);
    });
  };

  // The in-memory localDb mock delegates to the real settingsRepo in this block only.
  const memoryImpl = { getSettings: localDb.getSettings.getMockImplementation(), updateSettings: localDb.updateSettings.getMockImplementation() };

  beforeEach(async () => {
    localDb.getSettings.mockImplementation(realGetSettings);
    localDb.updateSettings.mockImplementation(realUpdateSettings);
    mocks.canModify.mockReset();
    mocks.canModify.mockResolvedValue(true);
    const db = await getAdapter();
    db.run(`DELETE FROM kv WHERE scope = ?`, [OPERATOR_WEBHOOK_AUDIT_SCOPE]);
    await realUpdateSettings({ operatorWebhooks: [], auditNeighbor: "keep-me" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localDb.getSettings.mockImplementation(memoryImpl.getSettings);
    localDb.updateSettings.mockImplementation(memoryImpl.updateSettings);
  });

  it("records create/update/delete durably with actor and field names only, surviving reopen", async () => {
    const created = await listRoute.POST(req({ url: URL_CANARY, events: ["test.ping"], name: NAME_CANARY }));
    expect(created.status).toBe(201);
    const { webhook, secret } = await created.json();
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    const listed = await (await listRoute.GET(new Request("http://localhost/x"))).json();
    expect(JSON.stringify(listed)).not.toContain(secret);

    const patched = await itemRoute.PATCH(patchReq({ name: "renamed-canary", enabled: false, url: URL_CANARY }), params(webhook.id));
    expect(patched.status).toBe(200);
    expect((await itemRoute.DELETE(new Request("http://localhost/x"), params(webhook.id))).status).toBe(204);

    // Reopen the database file and read the records back from disk.
    await closeDriver();
    expect(global._dbAdapter.instance).toBeNull();
    const records = await auditRecords();
    expect(records.map((r) => r.action)).toEqual(["webhook.create", "webhook.update", "webhook.delete"]);
    for (const r of records) {
      expect(r).toMatchObject({ webhookId: webhook.id, actor: "authenticated-operator" });
      expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(new Date(r.at).toISOString()).toBe(r.at);
    }
    // Unchanged url is not listed; values never are.
    expect(records[1].changedFields).toEqual(["enabled", "name"]);
    expect(Object.keys(records[0]).sort()).toEqual(["action", "actor", "at", "id", "webhookId"]);
    const raw = JSON.stringify(await auditRows());
    for (const leak of [secret, URL_CANARY, "hooks.example.com", NAME_CANARY, "renamed-canary", "test.ping"]) expect(raw).not.toContain(leak);
    expect(currentDataFile()).toContain(isolation.dir);
    expect((await realGetSettings()).auditNeighbor).toBe("keep-me");
  });

  it("writes nothing for unauthorized, invalid, missing, no-op, over-cap or delivery bookkeeping", async () => {
    mocks.canModify.mockResolvedValue(false);
    expect((await listRoute.POST(req({ url: URL_CANARY, events: ["test.ping"] }))).status).toBe(403);
    expect((await itemRoute.PATCH(patchReq({ enabled: false }), params("x"))).status).toBe(403);
    expect((await itemRoute.DELETE(new Request("http://localhost/x"), params("x"))).status).toBe(403);
    mocks.canModify.mockResolvedValue(true);
    expect((await listRoute.POST(req({ url: "https://10.0.0.1/x", events: ["test.ping"] }))).status).toBe(400);
    expect((await itemRoute.PATCH(patchReq({ enabled: false }), params("missing"))).status).toBe(404);
    expect((await itemRoute.DELETE(new Request("http://localhost/x"), params("missing"))).status).toBe(404);

    const hook = { id: "h1", name: "", url: URL_CANARY, secret: "s", events: ["test.ping"], enabled: true, consecutiveFailures: 0, history: [] };
    await realUpdateSettings({ operatorWebhooks: [hook] });
    expect((await itemRoute.PATCH(patchReq({ enabled: true }), params("h1"))).status).toBe(200);
    expect((await itemRoute.PATCH(patchReq({ name: 5 }), params("h1"))).status).toBe(400);

    // Delivery bookkeeping mutates the hook (history) but is not an operator action.
    const fetcher = vi.fn(async () => new Response("", { status: 200 }));
    const results = await dispatchWebhookEvent("test.ping", {}, { fetcher, sleep: async () => {} });
    expect(results).toEqual([expect.objectContaining({ id: "h1", ok: true })]);
    expect((await realGetSettings()).operatorWebhooks[0].history).toHaveLength(1);

    const full = Array.from({ length: MAX_WEBHOOKS }, (_, i) => ({ ...hook, id: `f${i}` }));
    await realUpdateSettings({ operatorWebhooks: full });
    expect((await listRoute.POST(req({ url: URL_CANARY, events: ["test.ping"] }))).status).toBe(400);

    expect(await auditRows()).toEqual([]);
  });

  it("audits a re-enable that only resets the failure streak, once, by field name only", async () => {
    const hook = { id: "h1", name: NAME_CANARY, url: URL_CANARY, secret: "streak-secret-canary", events: ["test.ping"], enabled: true, consecutiveFailures: 2, history: [] };
    await realUpdateSettings({ operatorWebhooks: [hook] });

    expect((await itemRoute.PATCH(patchReq({ enabled: true }), params("h1"))).status).toBe(200);
    expect((await realGetSettings()).operatorWebhooks[0]).toMatchObject({ enabled: true, consecutiveFailures: 0 });

    // Repeating the same request once the streak is already 0 is a true no-op.
    expect((await itemRoute.PATCH(patchReq({ enabled: true }), params("h1"))).status).toBe(200);

    await closeDriver();
    const records = await auditRecords();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ action: "webhook.update", webhookId: "h1", actor: "authenticated-operator", changedFields: ["consecutiveFailures"] });
    expect(Object.keys(records[0]).sort()).toEqual(["action", "actor", "at", "changedFields", "id", "webhookId"]);
    const raw = JSON.stringify(await auditRows());
    for (const leak of ["streak-secret-canary", URL_CANARY, "hooks.example.com", NAME_CANARY, "test.ping"]) expect(raw).not.toContain(leak);
    // The streak counter appears only as a field name, never as a key with a value.
    expect((await auditRows()).map((r) => r.value).join("\n")).not.toMatch(/"consecutiveFailures"\s*:|"enabled"/);
  });

  it("rolls back each mutation when the audit INSERT fails and answers a generic error", async () => {
    const hook = { id: "h1", name: "keep", url: URL_CANARY, secret: "s", events: ["test.ping"], enabled: true, consecutiveFailures: 0, history: [] };
    await realUpdateSettings({ operatorWebhooks: [hook] });
    const before = await realGetSettings();
    const spy = await failAuditInsert();

    const responses = [
      await listRoute.POST(req({ url: "https://hooks.example.com/new", events: ["test.ping"] })),
      await itemRoute.PATCH(patchReq({ name: "changed", enabled: false }), params("h1")),
      await itemRoute.DELETE(new Request("http://localhost/x"), params("h1")),
    ];
    expect(responses.map((r) => r.status)).toEqual([500, 500, 500]);
    for (const res of responses) {
      const text = await res.text();
      expect(text).not.toMatch(/disk full|secret-canary|audit-url-canary|"secret"/);
    }
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();

    const after = await realGetSettings();
    expect(after.operatorWebhooks).toEqual(before.operatorWebhooks);
    expect(after.auditNeighbor).toBe("keep-me");
    expect(await auditRows()).toEqual([]);

    // With the boundary restored the same delete succeeds and is audited once.
    expect((await itemRoute.DELETE(new Request("http://localhost/x"), params("h1"))).status).toBe(204);
    expect((await auditRecords()).map((r) => r.action)).toEqual(["webhook.delete"]);
  });
});
