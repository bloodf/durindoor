import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createBetterSqliteAdapter } from "../../../src/lib/db/adapters/betterSqliteAdapter.js";
import { TABLES, buildCreateTableSql } from "../../../src/lib/db/schema.js";
import {
  backfillApiKeyUsageTotals,
  collectUnknownCostCountsFromMeta,
  pgUnknownCostMetaPredicate,
} from "../../../src/lib/db/helpers/apiKeyUsageTotals.js";
import { ensureAndBackfillApiKeyUsageTotals } from "../../../src/lib/db/migrations/apiKeyUsageTotalsBackfill.js";
import migration026 from "../../../src/lib/db/migrations/026-usage-unknown-cost.js";
import migration028 from "../../../src/lib/db/migrations/028-usage-unknown-cost-repair.js";
import migration035 from "../../../src/lib/db/migrations/035-usage-daily-key-identity.js";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const openDbs = [];

afterEach(() => {
  while (openDbs.length) {
    try { openDbs.pop().close(); } catch { /* already closed */ }
  }
});

function createSqliteFixture() {
  const db = createBetterSqliteAdapter(":memory:");
  openDbs.push(db);
  for (const name of ["apiKeys", "usageHistory", "apiKeyUsageTotals"]) {
    db.exec(buildCreateTableSql(name, TABLES[name]));
  }
  return db;
}

describe("PostgreSQL 32 MiB transport bounds in usage migrations and backfill helpers", () => {
  it("preserves the 32 MiB transport limit in pgAdapter.js", () => {
    const source = readFileSync(path.join(repoRoot, "src/lib/db/adapters/pgAdapter.js"), "utf8");
    expect(source).toMatch(/const MAX_RESULT_BYTES = 32 \* 1024 \* 1024;/);
  });

  it("paginates across > 500 SQLite usageHistory rows in 026, 028, legacy backfill, and current backfill", () => {
    const db = createSqliteFixture();
    const keySecret = "sk-paged-fixture-secret";
    db.run(
      `INSERT INTO apiKeys(id, key, name, isActive, allowedCombos, createdAt)
       VALUES('k-paged', ?, 'Paged Key', 1, '[]', '2026-01-01T00:00:00.000Z')`,
      [keySecret],
    );
    db.run(
      `INSERT INTO apiKeyUsageTotals(apiKeyId, totalTokens, totalCost, totalRequests, unknownCostRequests, updatedAt)
       VALUES('k-paged', 1000, 12.5, 50, 0, '2026-01-01T00:00:00.000Z')`,
    );

    // Seed 1,100 rows (> 2 full 500-row pages):
    // - 10 rows with NULL cost (unknown)
    // - 15 rows with numeric cost + meta.costStatus="unknown" (unknown)
    // - 5 rows with mcp-gateway + error (exempt even with unknown cost)
    // - 10 rows with malformed JSON meta (priced)
    // - 1,060 priced rows with normal meta
    const totalRows = 1100;
    db.transaction(() => {
      for (let i = 0; i < totalRows; i += 1) {
        let cost = 0.01;
        let provider = "openai";
        let status = "ok";
        let meta = '{"costStatus":"known"}';
        if (i < 10) {
          cost = null;
          meta = "{}";
        } else if (i < 25) {
          cost = 0;
          meta = '{"costStatus":"unknown"}';
        } else if (i < 30) {
          cost = null;
          provider = "mcp-gateway";
          status = "error";
          meta = '{"costStatus":"unknown"}';
        } else if (i < 40) {
          cost = 0.02;
          meta = "{malformed";
        }
        db.run(
          `INSERT INTO usageHistory(timestamp, provider, model, apiKey, promptTokens, completionTokens, cost, status, tokens, meta)
           VALUES(?, ?, 'gpt-5', ?, 10, 5, ?, ?, '{"prompt_tokens":10,"completion_tokens":5}', ?)`,
          [`2026-01-02T00:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}.000Z`, provider, keySecret, cost, status, meta],
        );
      }
    });

    const historyBefore = db.get("SELECT COUNT(*) AS n FROM usageHistory").n;
    expect(historyBefore).toBe(totalRows);

    // Migration 026 should count 25 unknown-cost rows and preserve existing durable totals.
    migration026.up(db);
    expect(db.get("SELECT * FROM apiKeyUsageTotals WHERE apiKeyId = 'k-paged'")).toMatchObject({
      totalTokens: 1000,
      totalCost: 12.5,
      totalRequests: 50,
      unknownCostRequests: 25,
    });
    expect(db.get("SELECT COUNT(*) AS n FROM usageHistory").n).toBe(historyBefore);

    // Reset unknownCostRequests to 0 and verify migration 028 restores 25 across all 3 pages.
    db.run("UPDATE apiKeyUsageTotals SET unknownCostRequests = 0 WHERE apiKeyId = 'k-paged'");
    migration028.up(db);
    expect(db.get("SELECT * FROM apiKeyUsageTotals WHERE apiKeyId = 'k-paged'")).toMatchObject({
      totalTokens: 1000,
      totalCost: 12.5,
      totalRequests: 50,
      unknownCostRequests: 25,
    });

    // Legacy backfill helper rebuilds all 1,095 non-exempt rows across pages.
    db.run("UPDATE apiKeyUsageTotals SET unknownCostRequests = 0 WHERE apiKeyId = 'k-paged'");
    ensureAndBackfillApiKeyUsageTotals(db);
    expect(db.get("SELECT totalTokens, totalRequests, unknownCostRequests FROM apiKeyUsageTotals WHERE apiKeyId = 'k-paged'")).toEqual({
      totalTokens: 1095 * 15,
      totalRequests: 1095,
      unknownCostRequests: 25,
    });

    // Current backfill helper rebuilds all 1,095 non-exempt rows across pages without losing durable unknownCostRequests.
    db.run("UPDATE apiKeyUsageTotals SET unknownCostRequests = 30 WHERE apiKeyId = 'k-paged'");
    backfillApiKeyUsageTotals(db, { overwrite: true });
    expect(db.get("SELECT totalTokens, totalRequests, unknownCostRequests FROM apiKeyUsageTotals WHERE apiKeyId = 'k-paged'")).toEqual({
      totalTokens: 1095 * 15,
      totalRequests: 1095,
      unknownCostRequests: 30,
    });
    expect(db.get("SELECT COUNT(*) AS n FROM usageHistory").n).toBe(historyBefore);
  });

  it("never selects raw usageHistory.meta over the PostgreSQL driver in 026, 028, legacy backfill, or current backfill", () => {
    const queries = [];
    const schemaCols = {
      apiKeys: ["id", "key"],
      apiKeyUsageTotals: ["apiKeyId", "totalTokens", "totalCost", "totalRequests", "unknownCostRequests", "updatedAt"],
      usageHistory: ["id", "timestamp", "provider", "status", "apiKey", "apiKeyId", "promptTokens", "completionTokens", "tokens", "cost", "meta"],
    };

    const fakePg = {
      driver: "pg",
      exec: () => {},
      transaction: (fn) => fn(),
      get: (sql) => {
        queries.push(sql);
        if (/SHOW transaction_isolation/i.test(sql)) return { transaction_isolation: "read committed" };
        return null;
      },
      all: (sql, params = []) => {
        queries.push(sql);
        if (/information_schema\.columns/i.test(sql)) {
          return (schemaCols[params[0]] || []).map((name) => ({ name }));
        }
        if (/SELECT id, key FROM apiKeys/i.test(sql)) {
          return [{ id: "k1", key: "secret-1" }];
        }
        return [];
      },
      run: () => ({ changes: 0 }),
    };

    migration026.up(fakePg);
    migration028.up(fakePg);
    ensureAndBackfillApiKeyUsageTotals(fakePg);
    backfillApiKeyUsageTotals(fakePg, { overwrite: true });

    const counts = new Map();
    collectUnknownCostCountsFromMeta(fakePg, counts, {
      join: 'h."apiKey" = k.key',
      eligibility: "",
      historyColumns: new Set(schemaCols.usageHistory),
    });

    const selectQueries = queries.filter((sql) => /^\s*SELECT\b/i.test(sql));
    expect(selectQueries.length).toBeGreaterThan(0);
    for (const sql of selectQueries) {
      const selectClause = sql.split(/\bFROM\b/i)[0].replace(/^\s*SELECT\s+/i, "");
      expect(selectClause).not.toMatch(/(?:^|,)\s*(?:h\.|usageHistory\.)?"?meta"?\s*(?:,|$)/i);
    }
    expect(selectQueries.some((sql) => sql.includes("pg_input_is_valid"))).toBe(true);
    expect(pgUnknownCostMetaPredicate("h.meta")).toContain("pg_input_is_valid(h.meta, 'jsonb')");
  });

  it("reads usageDaily.data in bounded SUBSTR slices on PostgreSQL during migration 035", () => {
    const queries = [];
    const payload = JSON.stringify({ byApiKey: {} });
    const fakePg = {
      driver: "pg",
      exec: () => {},
      all: (sql, params = []) => {
        queries.push(sql);
        if (/information_schema\.columns/i.test(sql)) {
          if (params[0] === "usageDaily") return [{ name: "dateKey" }, { name: "data" }];
          if (params[0] === "usageHistory") return [{ name: "apiKeyId" }];
          if (params[0] === "apiKeys") return [{ name: "key" }];
        }
        return [];
      },
      get: (sql, params = []) => {
        queries.push(sql);
        if (/SELECT dateKey FROM usageDaily/i.test(sql)) {
          return params.length === 0 ? { dateKey: "2026-01-01" } : null;
        }
        if (/SELECT LENGTH\(data\) AS length FROM usageDaily/i.test(sql)) {
          return { length: payload.length };
        }
        if (/SELECT SUBSTR\(data, \?, \?\) AS chunk FROM usageDaily/i.test(sql)) {
          const [start, size] = params;
          return { chunk: payload.slice(start - 1, start - 1 + size) };
        }
        return null;
      },
      run: () => ({ changes: 0 }),
    };

    migration035.up(fakePg);

    expect(queries.some((sql) => /SELECT LENGTH\(data\) AS length FROM usageDaily/i.test(sql))).toBe(true);
    expect(queries.some((sql) => /SELECT SUBSTR\(data, \?, \?\) AS chunk FROM usageDaily/i.test(sql))).toBe(true);
    expect(queries.some((sql) => /SELECT dateKey, data FROM usageDaily/i.test(sql))).toBe(false);
  });
});
