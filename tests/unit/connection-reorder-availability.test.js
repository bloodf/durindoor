// Port decolua/9router#2558: reorder-by-availability sort + atomic bulk persist.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import { sortConnectionsByAvailability } from "@/shared/utils/connectionReorder";

import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";
let tempDir;
const originalDataDir = process.env.DATA_DIR;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "9router-reorder-"));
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
  const { getAdapter } = await import("@/lib/db/driver.js");
  return getAdapter();
}

async function freshRepo() {
  return import("@/lib/db/repos/connectionsRepo.js");
}

async function seedProviderWithPriorities(db, provider, ids) {
  for (const [i, id] of ids.entries()) {
    db.run(
      `INSERT INTO providerConnections (id, provider, name, priority, isActive, authType, data, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, 1, 'api_key', '{}', ?, ?)`,
      [id, provider, id, i + 1, new Date().toISOString(), new Date().toISOString()],
    );
  }
}

async function prioritiesOf(db, provider) {
  return db
    .all(`SELECT id, priority FROM providerConnections WHERE provider = ? ORDER BY priority`, [provider])
    .map((r) => r.id);
}

describe("sortConnectionsByAvailability (port 9router#2558)", () => {
  it("partitions available-first, stable within groups", () => {
    const now = Date.now();
    const conns = [
      { id: "a", testStatus: "error" },
      { id: "b", testStatus: "active" },
      { id: "c", testStatus: "unavailable", modelLock_gpt: new Date(now - 1000).toISOString() }, // expired cooldown
      { id: "d", testStatus: "success" },
      { id: "e", testStatus: "unavailable", modelLock_gpt: new Date(now + 60000).toISOString() }, // live cooldown
      { id: "f", testStatus: "active", isActive: false }, // disabled → demoted
    ];
    expect(sortConnectionsByAvailability(conns).map((c) => c.id)).toEqual(["b", "c", "d", "a", "e", "f"]);
  });

  it("keeps input order when all share availability", () => {
    const conns = [{ id: "x", testStatus: "active" }, { id: "y", testStatus: "success" }];
    expect(sortConnectionsByAvailability(conns).map((c) => c.id)).toEqual(["x", "y"]);
  });

  it("handles empty and single-connection input", () => {
    expect(sortConnectionsByAvailability([])).toEqual([]);
    expect(sortConnectionsByAvailability([{ id: "only", testStatus: "error" }]).map((c) => c.id)).toEqual(["only"]);
  });
});

describe("reorderProviderConnectionsByIds (atomic persist for port 9router#2558)", () => {
  it("applies the full order in one transaction with priorities 1..N", async () => {
    const repo = await freshRepo();
    const db = await freshDb();
    await seedProviderWithPriorities(db, "p1", ["a", "b", "c"]);

    await repo.reorderProviderConnectionsByIds("p1", ["c", "a", "b"]);

    expect(await prioritiesOf(db, "p1")).toEqual(["c", "a", "b"]);
  });

  it("rolls back entirely on duplicate ids", async () => {
    const repo = await freshRepo();
    const db = await freshDb();
    await seedProviderWithPriorities(db, "p1", ["a", "b", "c"]);

    await expect(repo.reorderProviderConnectionsByIds("p1", ["c", "c", "a"])).rejects.toThrow(/duplicate/i);

    expect(await prioritiesOf(db, "p1")).toEqual(["a", "b", "c"]); // unchanged
  });

  it("rolls back entirely on missing/extra ids", async () => {
    const repo = await freshRepo();
    const db = await freshDb();
    await seedProviderWithPriorities(db, "p1", ["a", "b", "c"]);

    await expect(repo.reorderProviderConnectionsByIds("p1", ["a", "b"])).rejects.toThrow(/exactly/i);
    await expect(repo.reorderProviderConnectionsByIds("p1", ["a", "b", "zzz"])).rejects.toThrow(/exactly/i);

    expect(await prioritiesOf(db, "p1")).toEqual(["a", "b", "c"]); // unchanged
  });
});

describe("deletion guards and reorder primitives (connections/deletion.js, connections/storage.js)", () => {
  function seedScopedKey(db, keyId, connectionIds) {
    db.run(`INSERT INTO apiKeys(id, key, createdAt) VALUES (?, ?, ?)`, [keyId, `secret-${keyId}`, new Date().toISOString()]);
    for (const id of connectionIds) {
      db.run(`INSERT INTO apiKeyProviderConnections(apiKeyId, connectionId) VALUES (?, ?)`, [keyId, id]);
    }
  }

  it("renumbers the remaining priorities 1..N after a delete", async () => {
    const repo = await freshRepo();
    const db = await freshDb();
    await seedProviderWithPriorities(db, "p1", ["a", "b", "c"]);

    expect(await repo.deleteProviderConnection("b")).toBe(true);
    expect(await repo.deleteProviderConnection("b")).toBe(false);

    expect(db.all(`SELECT id, priority FROM providerConnections WHERE provider = ? ORDER BY priority`, ["p1"]))
      .toEqual([{ id: "a", priority: 1 }, { id: "c", priority: 2 }]);
  });

  it("refuses to delete the last scoped account of an API key and persists nothing", async () => {
    const repo = await freshRepo();
    const db = await freshDb();
    await seedProviderWithPriorities(db, "p1", ["a", "b"]);
    seedScopedKey(db, "key-1", ["a"]);

    await expect(repo.deleteProviderConnection("a")).rejects.toMatchObject({ code: "API_KEY_SCOPE_WOULD_BROADEN" });
    expect(await prioritiesOf(db, "p1")).toEqual(["a", "b"]);
    expect(db.all(`SELECT connectionId FROM apiKeyProviderConnections WHERE apiKeyId = ?`, ["key-1"])).toEqual([{ connectionId: "a" }]);

    // A key that keeps another scoped account may lose one of them.
    seedScopedKey(db, "key-2", ["a", "b"]);
    await expect(repo.deleteProviderConnection("b")).resolves.toBe(true);
    expect(await prioritiesOf(db, "p1")).toEqual(["a"]);
  });

  it("guards provider-wide deletion and keeps the InTx variant synchronous", async () => {
    const repo = await freshRepo();
    const db = await freshDb();
    await seedProviderWithPriorities(db, "p1", ["a", "b"]);
    await seedProviderWithPriorities(db, "p2", ["z"]);
    seedScopedKey(db, "key-1", ["a", "b"]);

    await expect(repo.deleteProviderConnectionsByProvider("p1")).rejects.toMatchObject({ code: "API_KEY_SCOPE_WOULD_BROADEN" });
    expect(await prioritiesOf(db, "p1")).toEqual(["a", "b"]);

    let count;
    db.transaction(() => {
      count = repo.deleteProviderConnectionsByProviderInTx(db, "p2");
      expect(count).not.toBeInstanceOf(Promise);
    });
    expect(count).toBe(1);
    expect(await prioritiesOf(db, "p2")).toEqual([]);
    expect(await repo.deleteProviderConnectionsByProvider("missing")).toBe(0);
  });

  it("removes a deleted connection's auto-ping opt-in and rejects ineligible auto-ping", async () => {
    const repo = await freshRepo();
    const db = await freshDb();
    const conn = await repo.createProviderConnection({ provider: "claude", authType: "oauth", name: "ping", accessToken: "AT-ping", email: "p@example.com" });
    const enabled = await repo.setProviderConnectionAutoPing(conn.id, true);
    expect(enabled).toMatchObject({ connectionId: conn.id, provider: "claude", enabled: true, settingsKey: "claudeAutoPing" });
    const settings = () => JSON.parse(db.get(`SELECT data FROM settings WHERE id = 1`).data);
    expect(settings().claudeAutoPing.connections[conn.id]).toBe(true);

    await seedProviderWithPriorities(db, "p1", ["a"]);
    await expect(repo.setProviderConnectionAutoPing("a", true)).rejects.toMatchObject({ code: "AUTO_PING_INELIGIBLE" });
    await expect(repo.setProviderConnectionAutoPing(conn.id, "yes")).rejects.toThrow(TypeError);

    expect(await repo.deleteProviderConnection(conn.id)).toBe(true);
    expect(settings().claudeAutoPing.connections[conn.id]).toBeUndefined();
  });

  it("reorders by priority then most recent update, and createProviderConnection appends at the end", async () => {
    const repo = await freshRepo();
    const db = await freshDb();
    db.run(
      `INSERT INTO providerConnections (id, provider, name, priority, isActive, authType, data, createdAt, updatedAt)
       VALUES ('old', 'p3', 'old', 1, 1, 'apikey', '{}', '2026-01-01', '2026-01-01'),
              ('new', 'p3', 'new', 1, 1, 'apikey', '{}', '2026-01-01', '2026-02-01'),
              ('last', 'p3', 'last', 5, 1, 'apikey', '{}', '2026-01-01', '2026-03-01')`,
    );
    await repo.reorderProviderConnections("p3");
    expect(db.all(`SELECT id, priority FROM providerConnections WHERE provider = 'p3' ORDER BY priority`))
      .toEqual([{ id: "new", priority: 1 }, { id: "old", priority: 2 }, { id: "last", priority: 3 }]);

    const created = await repo.createProviderConnection({ provider: "p3", authType: "apikey", name: "added", apiKey: "sk-added" });
    expect(created.priority).toBe(4);
    expect((await repo.getProviderConnections({ provider: "p3" })).map((c) => c.id)).toEqual(["new", "old", "last", created.id]);
    await expect(repo.createProviderConnection({ provider: "p3", authType: "apikey", name: "added", apiKey: "sk-other" }, { createOnly: true }))
      .rejects.toMatchObject({ code: "PROVIDER_CONNECTION_ALREADY_EXISTS" });
    expect((await repo.getProviderConnectionById(created.id)).apiKey).toBe("sk-added");
  });
});
