// SEC-B-02: connectionsRepo encryption + exportDb sanitization tests.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";
let tempDir;
const originalDataDir = process.env.DATA_DIR;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "9router-conn-crypto-"));
  process.env.DATA_DIR = tempDir;
  delete global._dbAdapter;
  vi.resetModules();
});

afterEach(async () => {
  await disposeLoadedRequestDetailsRepo();
  try { global._dbAdapter?.instance?.close?.(); } catch {}
  delete global._dbAdapter;
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
});

async function freshDb() {
  const driver = await import("@/lib/db/driver.js");
  return driver.getAdapter();
}

async function freshRepo() {
  return import("@/lib/db/repos/connectionsRepo.js");
}

async function freshLocalDb() {
  return import("@/lib/db/index.js");
}

describe("connectionsRepo encryption (SEC-B-02)", () => {
  it("stores configured sensitive fields as encrypted blobs at rest", async () => {
    const repo = await freshRepo();
    const conn = await repo.createProviderConnection({
      provider: "openai",
      authType: "oauth",
      name: "enc-test",
      accessToken: "AT-secret-1",
      refreshToken: "RT-secret-2",
      apiKey: "sk-secret-3",
      idToken: "ID-secret-4",
      firecrawlHeaders: JSON.stringify({ "x-secret": "header-value" }),
      sessionToken: "STS-secret-5",
      managementApiKey: "management-private-fixture",
      email: "enc@example.com",
    });

    const db = await freshDb();
    const row = db.get(`SELECT data FROM providerConnections WHERE id = ?`, [conn.id]);
    const parsed = JSON.parse(row.data);

    for (const field of repo.SENSITIVE_CONNECTION_FIELDS) {
      const value = parsed[field];
      expect(typeof value).toBe("object");
      expect(value).toHaveProperty("v", 2);
      expect(value).toHaveProperty("iv");
      expect(value).toHaveProperty("ct");
    }

    // Plaintext never appears in the JSON column.
    expect(row.data).not.toContain("AT-secret-1");
    expect(row.data).not.toContain("RT-secret-2");
    expect(row.data).not.toContain("sk-secret-3");
    expect(row.data).not.toContain("ID-secret-4");
    expect(row.data).not.toContain("x-secret");
    expect(row.data).not.toContain("header-value");
    expect(row.data).not.toContain("STS-secret-5");
    expect(row.data).not.toContain("management-private-fixture");
    expect((await repo.getProviderConnectionById(conn.id)).managementApiKey).toBe("management-private-fixture");
  });

  it("never persists a plaintext nested management credential", async () => {
    const repo = await freshRepo();
    const conn = await repo.createProviderConnection({ provider: "xai", authType: "apikey", name: "nested-fixture", apiKey: "inference-fixture", managementApiKey: "management-fixture", providerSpecificData: { teamId: "team-fixture", managementApiKey: "nested-unsafe-fixture" } });
    const db = await freshDb();
    const row = db.get(`SELECT data FROM providerConnections WHERE id = ?`, [conn.id]);
    expect(row.data).not.toContain("nested-unsafe-fixture");
    expect(row.data).not.toContain("management-fixture");
    expect((await repo.getProviderConnectionById(conn.id)).managementApiKey).toBe("management-fixture");
    await repo.updateProviderConnection(conn.id, { managementApiKey: "management-updated-fixture" });
    expect((await repo.getProviderConnectionById(conn.id)).managementApiKey).toBe("management-updated-fixture");
    const exported = await (await freshLocalDb()).exportDb();
    expect(JSON.stringify(exported)).not.toContain("management-updated-fixture");
  });

  it("decrypts on read so callers see plaintext", async () => {
    const repo = await freshRepo();
    const conn = await repo.createProviderConnection({
      provider: "openai",
      authType: "oauth",
      name: "roundtrip",
      accessToken: "AT-roundtrip",
      refreshToken: "RT-roundtrip",
      email: "rt@example.com",
    });
    const read = await repo.getProviderConnectionById(conn.id);
    expect(read.accessToken).toBe("AT-roundtrip");
    expect(read.refreshToken).toBe("RT-roundtrip");
  });

  it("update preserves ciphertext and only rewrites on new plaintext", async () => {
    const repo = await freshRepo();
    const conn = await repo.createProviderConnection({
      provider: "openai",
      authType: "oauth",
      name: "update-me",
      accessToken: "AT-before",
      refreshToken: "RT-before",
      email: "up@example.com",
    });
    await repo.updateProviderConnection(conn.id, { name: "updated" });
    const read = await repo.getProviderConnectionById(conn.id);
    // Plaintext survives the update cycle even though the ciphertext has
    // been re-encrypted under a fresh IV.
    expect(read.accessToken).toBe("AT-before");
    expect(read.refreshToken).toBe("RT-before");
    expect(read.name).toBe("updated");
    const db = await freshDb();
    const row = db.get(`SELECT data FROM providerConnections WHERE id = ?`, [conn.id]);
    expect(row.data).not.toContain("AT-before");
    expect(row.data).not.toContain("RT-before");
  });

  it("binds ciphertext to the row id (AAD) — swapping rows fails decryption", async () => {
    const repo = await freshRepo();
    const a = await repo.createProviderConnection({
      provider: "openai",
      authType: "oauth",
      name: "A",
      accessToken: "AT-A",
      email: "a@example.com",
    });
    const b = await repo.createProviderConnection({
      provider: "anthropic",
      authType: "oauth",
      name: "B",
      accessToken: "AT-B",
      email: "b@example.com",
    });
    const db = await freshDb();
    const rowA = db.get(`SELECT data FROM providerConnections WHERE id = ?`, [a.id]);
    const parsedA = JSON.parse(rowA.data);
    // Rewrite row B's data column with row A's blob — same ciphertext, wrong AAD.
    db.run(
      `UPDATE providerConnections SET data = ? WHERE id = ?`,
      [JSON.stringify(parsedA), b.id],
    );
    const unreadable = await repo.getProviderConnectionById(b.id);
    expect(unreadable.accessToken).toBeNull();
    expect(unreadable.testStatus).toBe("error");
    expect((await repo.getProviderConnectionById(a.id)).accessToken).toBe("AT-A");
  });

  it("reads legacy plaintext rows (pre-migration compat)", async () => {
    const db = await freshDb();
    const id = "legacy-conn-id";
    db.run(
      `INSERT INTO providerConnections(id, provider, authType, name, email, priority, isActive, data, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        "openai",
        "oauth",
        "legacy",
        "legacy@example.com",
        1,
        1,
        JSON.stringify({ accessToken: "AT-legacy", refreshToken: "RT-legacy" }),
        new Date().toISOString(),
        new Date().toISOString(),
      ],
    );
    const repo = await freshRepo();
    const read = await repo.getProviderConnectionById(id);
    expect(read.accessToken).toBe("AT-legacy");
    expect(read.refreshToken).toBe("RT-legacy");
  });

  it("migration 009 encrypts legacy plaintext in place and is idempotent", async () => {
    // Seed a legacy row with plaintext credentials directly via the runtime
    // adapter, then invoke migration 009's `up()` twice and assert the data
    // column ends up as an encrypted blob (and stays stable across reruns).
    const db = await freshDb();
    db.run(
      `INSERT INTO providerConnections(id, provider, authType, name, data, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        "m1",
        "openai",
        "oauth",
        "mig",
        JSON.stringify({ accessToken: "AT-mig", refreshToken: "RT-mig" }),
        "now",
        "now",
      ],
    );

    const migration = (await import("@/lib/db/migrations/009-encrypt-credentials.js")).default;
    migration.up(db);
    const row = db.get(`SELECT data FROM providerConnections WHERE id = 'm1'`);
    const parsed = JSON.parse(row.data);
    expect(typeof parsed.accessToken).toBe("object");
    expect(parsed.accessToken).toHaveProperty("v", 2);
    expect(parsed.accessToken).toHaveProperty("iv");
    expect(parsed.accessToken).toHaveProperty("ct");

    // Idempotent: re-running must not double-encrypt.
    migration.up(db);
    const row2 = db.get(`SELECT data FROM providerConnections WHERE id = 'm1'`);
    expect(row2.data).toBe(row.data);

    // And the repo decrypts the migrated row.
    const repo = await freshRepo();
    const read = await repo.getProviderConnectionById("m1");
    expect(read.accessToken).toBe("AT-mig");
    expect(read.refreshToken).toBe("RT-mig");
  });
});

describe("exportDb sanitization (SEC-B-02)", () => {
  it("scrubs credential fields by default", async () => {
    const repo = await freshRepo();
    await repo.createProviderConnection({
      provider: "openai",
      authType: "oauth",
      name: "scrub-me",
      accessToken: "AT-scrub",
      refreshToken: "RT-scrub",
      email: "scrub@example.com",
    });
    const localDb = await freshLocalDb();
    const exported = await localDb.exportDb();
    expect(exported.providerConnections).toHaveLength(1);
    const row = exported.providerConnections[0];
    expect(row.accessToken).toBeUndefined();
    expect(row.refreshToken).toBeUndefined();
    expect(row.apiKey).toBeUndefined();
    expect(row.idToken).toBeUndefined();
    expect(row.email).toBe("scrub@example.com");
    expect(row.name).toBe("scrub-me");
  });

  it("includeSecrets=true decrypts to portable plaintext", async () => {
    const repo = await freshRepo();
    await repo.createProviderConnection({
      provider: "openai",
      authType: "oauth",
      name: "full-backup",
      accessToken: "AT-portable",
      refreshToken: "RT-portable",
      email: "portable@example.com",
    });
    const localDb = await freshLocalDb();
    const exported = await localDb.exportDb({ includeSecrets: true });
    expect(exported.providerConnections).toHaveLength(1);
    const row = exported.providerConnections[0];
    expect(row.accessToken).toBe("AT-portable");
    expect(row.refreshToken).toBe("RT-portable");
  });
});

// Concern extraction contract: connectionsRepo.js is a facade over
// repos/connections/*. These checks pin the public surface, the module graph
// and the storage/health invariants each concern module owns.
const FACADE_EXPORTS = {
  "rowCodec.js": ["SENSITIVE_CONNECTION_FIELDS"],
  "claims.js": [
    "readPrivateChatGptPlanAccount", "compareAndSwapPrivateChatGptPlanAccount", "compareAndSwapChatGptPlanSelection",
    "claimCodexRefreshAttempt", "claimProviderConnectionPing", "compareAndSwapProviderSpecificData",
  ],
  "crud.js": [
    "getProviderConnections", "getProviderConnectionById", "createProviderConnection",
    "applyProviderConnectionPatchInTx", "updateProviderConnection", "setProviderConnectionAutoPing",
    "reorderProviderConnections", "reorderProviderConnectionsByIds", "cleanupProviderConnections",
  ],
  "fallbackState.js": ["recordProviderConnectionFallbackState", "clearProviderConnectionFallbackState"],
  "deletion.js": ["deleteProviderConnection", "deleteProviderConnectionsByProviderInTx", "deleteProviderConnectionsByProvider"],
};
const connectionsDir = new URL("../../src/lib/db/repos/connections/", import.meta.url);

describe("connectionsRepo concern facade", () => {
  it("keeps exactly the public named exports, each the single concern-module instance", async () => {
    const repo = await freshRepo();
    const expected = Object.values(FACADE_EXPORTS).flat().sort();
    expect(Object.keys(repo).sort()).toEqual(expected);
    expect(expected).toHaveLength(21);
    for (const [file, names] of Object.entries(FACADE_EXPORTS)) {
      const mod = await import(`@/lib/db/repos/connections/${file}`);
      for (const name of names) {
        expect(repo[name], `${file}:${name}`).toBeDefined();
        expect(repo[name]).toBe(mod[name]);
      }
    }
    const storage = await import("@/lib/db/repos/connections/storage.js");
    const codec = await import("@/lib/db/repos/connections/rowCodec.js");
    expect(storage.rowToConn).toBe(codec.rowToConn);
    expect(storage.connToRow).toBe(codec.connToRow);
    expect(repo.SENSITIVE_CONNECTION_FIELDS).toEqual(expect.arrayContaining(["accessToken", "refreshToken", "apiKey", "idToken", "managementApiKey"]));
  });

  it("has an acyclic module graph with storage, codec and health below every concern", () => {
    const files = fs.readdirSync(connectionsDir).filter((file) => file.endsWith(".js")).sort();
    expect(files).toEqual(["claims.js", "crud.js", "deletion.js", "fallbackState.js", "health.js", "rowCodec.js", "storage.js"]);
    const edges = Object.fromEntries(files.map((file) => {
      const source = fs.readFileSync(new URL(file, connectionsDir), "utf8");
      expect(source, `${file} must not import the facade`).not.toMatch(/connectionsRepo/);
      expect(source, `${file} documents its concern boundary`).toMatch(/^\/\*\*[\s\S]*?(Invariants|Concern boundary)/);
      return [file, [...source.matchAll(/from\s+"\.\/([^"]+)"/g)].map(([, dep]) => dep)];
    }));
    expect(edges["rowCodec.js"]).toEqual([]);
    expect(edges["health.js"]).toEqual([]);
    expect(edges["storage.js"]).toEqual(["rowCodec.js"]);
    const visit = (file, stack) => {
      expect(stack, `cycle through ${file}`).not.toContain(file);
      for (const dep of edges[file]) visit(dep, [...stack, file]);
    };
    for (const file of files) visit(file, []);
    // Transaction callbacks stay synchronous in every concern module.
    for (const file of files) {
      const source = fs.readFileSync(new URL(file, connectionsDir), "utf8");
      expect(source).not.toMatch(/transaction\(\s*async/);
    }
  });

  it("codec passes stored ciphertext through byte-identically and binds it to the row id", async () => {
    const { connToRow, rowToConn } = await import("@/lib/db/repos/connections/rowCodec.js");
    const base = { id: "codec-1", provider: "openai", authType: "oauth", name: "c", isActive: true, createdAt: "t", updatedAt: "t" };
    const first = connToRow({ ...base, accessToken: "AT-codec", providerSpecificData: { managementApiKey: "nested-fixture", keep: 1 } });
    expect(first.data).not.toContain("AT-codec");
    expect(first.data).not.toContain("nested-fixture");
    const stored = JSON.parse(first.data).accessToken;
    const rewritten = connToRow({ ...base, accessToken: stored });
    expect(JSON.parse(rewritten.data).accessToken).toEqual(stored);
    const read = rowToConn(first);
    expect(read.accessToken).toBe("AT-codec");
    expect(read.providerSpecificData).toEqual({ keep: 1 });
    expect(read.isActive).toBe(true);
    expect(rowToConn({ ...first, isActive: 0 }).isActive).toBe(false);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const moved = rowToConn({ ...first, id: "codec-2" });
    expect(moved.accessToken).toBeNull();
    expect(moved.testStatus).toBe("error");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("AT-codec");
    warn.mockRestore();
    expect(rowToConn(null)).toBeNull();
  });

  it("keeps applyProviderConnectionPatchInTx synchronous and fences stale revisions without touching stored bytes", async () => {
    const repo = await freshRepo();
    const conn = await repo.createProviderConnection({ provider: "openai", authType: "oauth", name: "fence", accessToken: "AT-fence", refreshToken: "RT-fence", email: "f@example.com" });
    const db = await freshDb();
    const before = db.get(`SELECT data, updatedAt FROM providerConnections WHERE id = ?`, [conn.id]);
    const applied = repo.applyProviderConnectionPatchInTx(db, conn.id, { accessToken: "AT-next" }, { returnCommitResult: true, expectedUpdatedAt: conn.updatedAt });
    expect(applied).not.toBeInstanceOf(Promise);
    expect(applied.applied).toBe(true);
    expect(applied.connection.accessToken).toBe("AT-next");
    const afterApply = db.get(`SELECT data FROM providerConnections WHERE id = ?`, [conn.id]);
    expect(afterApply.data).not.toBe(before.data);
    expect(afterApply.data).not.toContain("AT-next");
    let error;
    try { repo.applyProviderConnectionPatchInTx(db, conn.id, { accessToken: "AT-stale" }, { expectedUpdatedAt: "1999-01-01T00:00:00.000Z" }); } catch (e) { error = e; }
    expect(error?.code).toBe("PROVIDER_CONNECTION_REVISION_CONFLICT");
    expect(db.get(`SELECT data FROM providerConnections WHERE id = ?`, [conn.id]).data).toBe(afterApply.data);
    expect(() => repo.applyProviderConnectionPatchInTx(db, conn.id, { provider: "anthropic" })).toThrow(expect.objectContaining({ code: "PROVIDER_IDENTITY_IMMUTABLE" }));
    expect(repo.applyProviderConnectionPatchInTx(db, "missing-id", { name: "x" })).toBeNull();
    expect((await repo.getProviderConnectionById(conn.id)).accessToken).toBe("AT-next");
  });

  it("keeps durable reauth pinned through fallback writes and request success", async () => {
    const repo = await freshRepo();
    const conn = await repo.createProviderConnection({ provider: "openai", authType: "oauth", name: "reauth", accessToken: "AT-r", email: "r@example.com" });
    await repo.updateProviderConnection(conn.id, { testStatus: "reauth_required", lastError: "refresh token revoked" });
    const now = Date.now();
    const refused = repo.updateProviderConnection(conn.id, { testStatus: "unavailable" }, { refuseIfReauth: true, returnCommitResult: true });
    expect(await refused).toMatchObject({ applied: false });
    const failure = await repo.recordProviderConnectionFallbackState(conn.id, { status: 429, reasonCode: "rate_limited", cooldownMs: 60_000, observedAt: now - 10 }, { now });
    expect(failure.applied).toBe(false);
    const success = await repo.clearProviderConnectionFallbackState(conn.id, { observedAt: now }, { now });
    expect(success.applied).toBe(true);
    const stored = await repo.getProviderConnectionById(conn.id);
    expect(stored.testStatus).toBe("reauth_required");
    expect(stored.lastError).toBe("refresh token revoked");
    // Only an explicit active credential write clears it.
    await repo.updateProviderConnection(conn.id, { accessToken: "AT-new", testStatus: "active" }, { replacesCredential: true });
    expect((await repo.getProviderConnectionById(conn.id))).toMatchObject({ testStatus: "active", lastError: null, needsReauth: false });
  });

  it("orders model-lock events by watermark and never shortens a cooldown", async () => {
    const repo = await freshRepo();
    const conn = await repo.createProviderConnection({ provider: "openai", authType: "oauth", name: "locks", accessToken: "AT-l", email: "l@example.com" });
    const now = Date.now();
    const first = await repo.recordProviderConnectionFallbackState(conn.id, { model: "gpt-4o", status: 429, reasonCode: "rate_limited", cooldownMs: 120_000, observedAt: now - 1000 }, { now });
    expect(first.applied).toBe(true);
    const lockKey = Object.keys(first.connection).find((key) => key.startsWith("modelLock_"));
    expect(lockKey).toBeTruthy();
    const longExpiry = first.connection[lockKey];
    expect(first.connection).toMatchObject({ testStatus: "unavailable", lastError: "Rate limited", errorCode: 429 });
    expect(first.connection.updatedAt).toBe(conn.updatedAt);
    // A newer, shorter failure keeps the longer accepted cooldown.
    const second = await repo.recordProviderConnectionFallbackState(conn.id, { model: "gpt-4o", status: 429, reasonCode: "rate_limited", cooldownMs: 1_000, observedAt: now - 500 }, { now });
    expect(second.connection[lockKey]).toBe(longExpiry);
    // A late success stamped at the watermark cannot clear it; a newer one can.
    const late = await repo.clearProviderConnectionFallbackState(conn.id, { model: "gpt-4o", observedAt: now - 500 }, { now });
    expect(late.applied).toBe(false);
    expect((await repo.getProviderConnectionById(conn.id))[lockKey]).toBe(longExpiry);
    const fresh = await repo.clearProviderConnectionFallbackState(conn.id, { model: "gpt-4o", observedAt: now }, { now });
    expect(fresh.applied).toBe(true);
    const cleared = await repo.getProviderConnectionById(conn.id);
    expect(cleared[lockKey]).toBeNull();
    expect(cleared.testStatus).toBe("active");
    expect(cleared.updatedAt).toBe(conn.updatedAt);
    await expect(repo.recordProviderConnectionFallbackState(conn.id, { status: 500, cooldownMs: -1, observedAt: now }, { now })).rejects.toThrow(/cooldown is invalid/);
    await expect(repo.recordProviderConnectionFallbackState(conn.id, { status: 500, cooldownMs: 1, observedAt: now + 365 * 864e5 }, { now })).rejects.toThrow(/timestamp is invalid/);
  });

  it("lets exactly one compare-and-swap claim win and keeps claimed secrets encrypted", async () => {
    const repo = await freshRepo();
    const conn = await repo.createProviderConnection({ provider: "codex", authType: "oauth", name: "claims", accessToken: "AT-c", refreshToken: "RT-claim", email: "c@example.com", providerSpecificData: { rotating: "v1" } });
    expect(await repo.claimProviderConnectionPing(conn.id, { lastPingAt: null }, { lastPingAt: "2026-01-01T00:00:00.000Z" })).toBe(true);
    expect(await repo.claimProviderConnectionPing(conn.id, { lastPingAt: null }, { lastPingAt: "2026-01-02T00:00:00.000Z" })).toBe(false);
    expect((await repo.getProviderConnectionById(conn.id)).lastPingAt).toBe("2026-01-01T00:00:00.000Z");
    expect(await repo.claimProviderConnectionPing("missing-id", {}, { lastPingAt: "x" })).toBe(false);

    const swap = await repo.compareAndSwapProviderSpecificData(conn.id, { rotating: "v1" }, { rotating: "v2" });
    expect(swap.applied).toBe(true);
    expect((await repo.compareAndSwapProviderSpecificData(conn.id, { rotating: "v1" }, { rotating: "v3" })).applied).toBe(false);
    expect((await repo.getProviderConnectionById(conn.id)).providerSpecificData.rotating).toBe("v2");

    expect(await repo.claimCodexRefreshAttempt(conn.id, "RT-claim", "fp-1")).toBe(true);
    expect(await repo.claimCodexRefreshAttempt(conn.id, "RT-claim", "fp-1")).toBe(false);
    expect(await repo.claimCodexRefreshAttempt(conn.id, "RT-other", "fp-2")).toBe(false);
    const db = await freshDb();
    const row = db.get(`SELECT data FROM providerConnections WHERE id = ?`, [conn.id]);
    expect(row.data).not.toContain("RT-claim");
    expect(row.data).not.toContain("AT-c\"");
    expect((await repo.getProviderConnectionById(conn.id)).refreshToken).toBe("RT-claim");
  });
});
