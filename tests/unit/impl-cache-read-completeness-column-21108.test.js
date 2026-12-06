// Cache-read completeness (OmniRoute PR 21108, ledger rows C022/C077).
// The numeric `cachedTokens` column stays `REAL NOT NULL DEFAULT 0`, so the flag
// beside it must record — before the write-time coalescing to 0 — whether the
// upstream reported a cache-read count at all.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createBetterSqliteAdapter } from "@/lib/db/adapters/betterSqliteAdapter.js";
import migration042 from "@/lib/db/migrations/042-usage-cache-read-completeness.js";
import {
  retainedCacheReadCompleteness,
  usageCacheReadCompleteness,
} from "@/lib/db/migrations/usage-token-columns.js";

import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const originalDataDir = process.env.DATA_DIR;
let tempDir;
let db;

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-cache-read-completeness-"));
  process.env.DATA_DIR = tempDir;
  vi.resetModules();
  db = await import("@/lib/db/index.js");
  await db.initDb();
});

afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  fs.rmSync(tempDir, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
});

let sequence = 0;

async function save(tokens, extra = {}) {
  // One distinct event per call: identical payloads are not distinct events here.
  sequence += 1;
  const saved = await db.saveRequestUsage({
    timestamp: new Date(Date.UTC(2026, 10, 27, 10, 0, sequence)).toISOString(),
    provider: "openai",
    model: "gpt-cache-read",
    connectionId: "conn-1",
    endpoint: "/v1/chat/completions",
    status: "ok",
    tokens,
    ...extra,
  });
  expect(saved).toBe(true);
}

async function rows() {
  const { getAdapter } = await import("@/lib/db/driver.js");
  return (await getAdapter()).all(
    `SELECT id, cachedTokens, cachedTokensComplete, tokens FROM usageHistory ORDER BY id`
  );
}

describe("cache-read completeness at write time", () => {
  it("keeps the numeric column and its default unchanged", async () => {
    const { getAdapter } = await import("@/lib/db/driver.js");
    const columns = (await getAdapter()).all(`PRAGMA table_info(usageHistory)`);
    const cached = columns.find((column) => column.name === "cachedTokens");
    expect(cached.type).toBe("REAL");
    expect(Number(cached.notnull)).toBe(1);
    expect(cached.dflt_value).toBe("0");
    // The flag is nullable with no default: unknown is NULL, never a fake 0.
    const flag = columns.find((column) => column.name === "cachedTokensComplete");
    expect(Number(flag.notnull)).toBe(0);
    expect(flag.dflt_value).toBeNull();
  });

  it("records a known positive count, a known explicit zero and an absent count", async () => {
    await save({ prompt_tokens: 100, completion_tokens: 10, cached_tokens: 40 });
    await save({ prompt_tokens: 100, completion_tokens: 10, cached_tokens: 0 });
    await save({ prompt_tokens: 100, completion_tokens: 10 });
    // A raw alias the ledger folds into cached_tokens is reported evidence too.
    await save({ prompt_tokens: 100, completion_tokens: 10, cache_read_input_tokens: 0 });

    const written = await rows();
    expect(written.map((row) => [row.cachedTokens, row.cachedTokensComplete])).toEqual([
      [40, 1],
      [0, 1],
      [0, null],
      [0, 1],
    ]);
  });

  it("honours an explicit cacheReadKnown from a caller that already canonicalized", async () => {
    await save(
      { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110, cached_tokens: 0 },
      { cacheReadKnown: false }
    );
    await save(
      { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110, cached_tokens: 0 },
      { cacheReadKnown: true }
    );
    const written = (await rows()).slice(-2);
    expect(written.map((row) => row.cachedTokensComplete)).toEqual([null, 1]);
  });

  it("reads completeness from the raw usage object", () => {
    expect(usageCacheReadCompleteness({ cached_tokens: 40 })).toBe(1);
    expect(usageCacheReadCompleteness({ cached_tokens: 0 })).toBe(1);
    expect(usageCacheReadCompleteness({ cache_read_input_tokens: 0 })).toBe(1);
    expect(usageCacheReadCompleteness({ prompt_tokens_details: { cached_tokens: 0 } })).toBe(1);
    expect(usageCacheReadCompleteness({ prompt_tokens: 1, completion_tokens: 1 })).toBeNull();
    expect(usageCacheReadCompleteness({})).toBeNull();
    expect(usageCacheReadCompleteness(undefined)).toBeNull();
    // Non-numeric and negative values are not a reported count.
    expect(usageCacheReadCompleteness({ cached_tokens: "40" })).toBeNull();
    expect(usageCacheReadCompleteness({ cached_tokens: -1 })).toBeNull();
  });
});

describe("migration 042 on rows written before the flag existed", () => {
  function legacyFixture() {
    const legacy = createBetterSqliteAdapter(":memory:");
    legacy.exec(`CREATE TABLE "usageHistory" (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tokens TEXT,
      cachedTokens REAL NOT NULL DEFAULT 0
    )`);
    const insert = (tokens, cachedTokens) =>
      legacy.run(`INSERT INTO "usageHistory"(tokens, cachedTokens) VALUES(?, ?)`, [tokens, cachedTokens]);
    // Retained data proves the count: a positive cached_tokens cannot be synthesized.
    insert(JSON.stringify({ prompt_tokens: 10, cached_tokens: 40 }), 40);
    // A raw alias the normalizer never emits proves even an explicit zero.
    insert(JSON.stringify({ prompt_tokens: 10, cache_read_input_tokens: 0 }), 0);
    // Normalization writes cached_tokens: 0 for an absent count: proves nothing.
    insert(JSON.stringify({ prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cached_tokens: 0 }), 0);
    // No cache field at all.
    insert(JSON.stringify({ prompt_tokens: 10, completion_tokens: 5 }), 0);
    // Nothing retained.
    insert(null, 0);
    insert("not json", 0);
    return legacy;
  }

  it("marks only provable rows and leaves the rest unknown", () => {
    const legacy = legacyFixture();
    try {
      migration042.up(legacy);
      expect(legacy.all(`SELECT id, cachedTokens, cachedTokensComplete FROM "usageHistory" ORDER BY id`)).toEqual([
        { id: 1, cachedTokens: 40, cachedTokensComplete: 1 },
        { id: 2, cachedTokens: 0, cachedTokensComplete: 1 },
        { id: 3, cachedTokens: 0, cachedTokensComplete: null },
        { id: 4, cachedTokens: 0, cachedTokensComplete: null },
        { id: 5, cachedTokens: 0, cachedTokensComplete: null },
        { id: 6, cachedTokens: 0, cachedTokensComplete: null },
      ]);
      // Re-running is a no-op and never overwrites a recorded flag.
      legacy.run(`UPDATE "usageHistory" SET "cachedTokensComplete" = NULL WHERE id = 1`);
      migration042.up(legacy);
      expect(legacy.get(`SELECT "cachedTokensComplete" AS flag FROM "usageHistory" WHERE id = 1`).flag).toBe(1);
      // The numeric column keeps its type, NOT NULL and default.
      const cached = legacy.all(`PRAGMA table_info("usageHistory")`).find((column) => column.name === "cachedTokens");
      expect([cached.type, Number(cached.notnull), cached.dflt_value]).toEqual(["REAL", 1, "0"]);
    } finally {
      legacy.close();
    }
  });

  it("proves completeness from retained data only", () => {
    expect(retainedCacheReadCompleteness({ cached_tokens: 40 })).toBe(1);
    expect(retainedCacheReadCompleteness({ cache_read_input_tokens: 0 })).toBe(1);
    expect(retainedCacheReadCompleteness({ cached_tokens: 0 })).toBeNull();
    expect(retainedCacheReadCompleteness({ prompt_tokens_details: { cached_tokens: 40 } })).toBeNull();
    expect(retainedCacheReadCompleteness(null)).toBeNull();
    expect(retainedCacheReadCompleteness("not json")).toBeNull();
  });

  it("is registered on both engines at the schema head", async () => {
    // Imported together so module identity is comparable after resetModules().
    const { MIGRATIONS, latestVersion } = await import("@/lib/db/migrations/index.js");
    const { PG_MIGRATIONS, pgLatestVersion } = await import("@/lib/db/migrations/postgres/index.js");
    const { SCHEMA_VERSION } = await import("@/lib/db/schema.js");
    const registered = (await import("@/lib/db/migrations/042-usage-cache-read-completeness.js")).default;
    expect(registered.name).toBe("usage-cache-read-completeness");
    expect(MIGRATIONS.find((migration) => migration.version === 42)).toBe(registered);
    expect(PG_MIGRATIONS.find((migration) => migration.version === 42)).toBe(registered);
    expect(latestVersion()).toBe(42);
    expect(pgLatestVersion()).toBe(42);
    expect(SCHEMA_VERSION).toBe(42);
  });
});
