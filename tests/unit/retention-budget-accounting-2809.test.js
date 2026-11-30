// #2809: analytics retention deletes old usage history, and open day, week, and
// month allowances stay enforced from the compact ledger. The clock is
// America/Los_Angeles. March 2026 is PDT. 1 November 2026 is the fall-back day.
// No provider is called. Each case uses its own disposable database.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

// Vitest runs this integration file in an isolated fork. Pin only that fork's
// local calendar and restore it after the file, independent of the gate TZ.
const originalTimezone = process.env.TZ;
process.env.TZ = "America/Los_Angeles";
afterAll(() => {
  if (originalTimezone === undefined) delete process.env.TZ;
  else process.env.TZ = originalTimezone;
});

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 2, 18, 15, 0, 0, 0);
const originalDataDir = process.env.DATA_DIR;
let tempDir;

if (NOW.getTimezoneOffset() !== 420 || NOW.getDay() !== 3) {
  throw new Error("retention budget tests require TZ=America/Los_Angeles");
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-retention-budget-"));
  process.env.DATA_DIR = tempDir;
  delete global._dbAdapter;
  delete global._apiKeyLimitState;
  vi.resetModules();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await disposeLoadedRequestDetailsRepo();
  try { await global._dbAdapter?.instance?.close?.(); } catch { /* already closed */ }
  delete global._dbAdapter;
  delete global._apiKeyLimitState;
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function localIso(year, month, day, hour, minute = 0) {
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

function windowStarts(now) {
  const daysIntoWeek = (now.getDay() + 6) % 7;
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const week = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysIntoWeek);
  const month = new Date(now.getFullYear(), now.getMonth(), 1);
  return { day: day.toISOString(), week: week.toISOString(), month: month.toISOString() };
}

async function load() {
  const database = await import("@/lib/db/index.js");
  const driver = await import("@/lib/db/driver.js");
  const adapter = await driver.getAdapter();
  const limits = await import("@/lib/apiKeyLimits.js");
  const usage = await import("@/lib/db/repos/usageRepo.js");
  return { database, driver, adapter, limits, usage };
}

async function createKey(database, name, secret, policy = null, dailyLimitTokens = null) {
  const created = await database.createApiKey(name, "fixture-machine", [], dailyLimitTokens, null, { policy });
  if (secret !== created.key) {
    const adapter = await (await import("@/lib/db/driver.js")).getAdapter();
    adapter.run(`UPDATE apiKeys SET key = ? WHERE id = ?`, [secret, created.id]);
  }
  return { ...created, key: secret };
}

function insertRow(adapter, row) {
  adapter.run(
    `INSERT INTO usageHistory(timestamp, provider, model, apiKey, apiKeyId, promptTokens, completionTokens, cost, status, tokens)
     VALUES(?, ?, 'gpt-test', ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.timestamp, row.provider || "openai", row.apiKey ?? null, row.apiKeyId ?? null,
      row.promptTokens ?? 0, row.completionTokens ?? 0,
      Object.hasOwn(row, "cost") ? row.cost : null,
      row.status || "ok", row.tokens ?? null,
    ]
  );
}

async function totalsFor(database, key, now) {
  const windows = windowStarts(now);
  return database.getApiKeyWindowUsageTotals(key.key, windows.day, windows.month, key.id, windows.week);
}

function ledgerRows(adapter, id) {
  return adapter.all(
    `SELECT scopeKey, dateKey, inputTokens, outputTokens, requests, cost, unknownCostRequests, committedTokens, coveredUntil, ledgerVersion
     FROM usageWindowLedger WHERE scopeKey = ? ORDER BY dateKey`,
    [id]
  );
}

const KEY_A_TOTALS = {
  day: { inputTokens: 3, outputTokens: 4, requests: 1, cost: 1, unknownCostRequests: 0 },
  week: { inputTokens: 107, outputTokens: 34, requests: 4, cost: 3, unknownCostRequests: 0 },
  month: { inputTokens: 159, outputTokens: 50, requests: 7, cost: 5, unknownCostRequests: 1 },
};

const ALLOWANCE_POLICY = {
  weeklyTokenLimit: 141,
  weeklyBudget: 3,
  monthlyTokenLimit: 209,
  monthlyRequestLimit: 7,
  monthlyBudget: 5,
};

describe("retention keeps open allowances", () => {
  async function seedAllowance() {
    const loaded = await load();
    const { database, adapter } = loaded;
    const keyA = await createKey(database, "allowance", "sk-retention-secret-a", ALLOWANCE_POLICY);
    const keyB = await createKey(database, "other", "sk-retention-secret-b", { monthlyTokenLimit: 70 });
    const rows = [
      { at: [2026, 3, 2, 10], prompt: 40, completion: 10, cost: 1 },
      { at: [2026, 3, 2, 11], prompt: 7, completion: 1, cost: 1, status: "error" },
      { at: [2026, 3, 2, 12], prompt: 999, completion: 0, cost: 1, status: "error", provider: "mcp-gateway" },
      { at: [2026, 3, 15, 10], prompt: 5, completion: 5, cost: null },
      { at: [2026, 3, 16, 9], prompt: 80, completion: 30, cost: 2 },
      { at: [2026, 3, 17, 10], prompt: 11, completion: 0, cost: 0 },
      { at: [2026, 3, 17, 16], prompt: 13, completion: 0, cost: 0 },
      { at: [2026, 3, 18, 14], prompt: 3, completion: 4, cost: 1 },
    ];
    for (const row of rows) {
      insertRow(adapter, {
        timestamp: localIso(...row.at), apiKeyId: keyA.id, provider: row.provider, status: row.status,
        promptTokens: row.prompt, completionTokens: row.completion, cost: row.cost,
      });
    }
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 2, 10), apiKeyId: keyB.id, apiKey: keyB.key,
      promptTokens: 70, completionTokens: 0, cost: 3,
    });
    return { ...loaded, keyA, keyB };
  }

  async function denial(limits, database, key, policy, now) {
    const record = await database.getApiKeyByKey(key.key);
    const result = await limits.checkApiKeyLimits({ ...record, policy, dailyLimitTokens: null }, now);
    return result?.message ?? null;
  }

  it("keeps week and month limits after 7-day and 1-day retention", async () => {
    const { database, adapter, limits, usage, driver, keyA, keyB } = await seedAllowance();
    expect(await totalsFor(database, keyA, NOW)).toEqual(KEY_A_TOTALS);
    expect(await totalsFor(database, keyB, NOW)).toMatchObject({
      day: { requests: 0 }, week: { requests: 0 }, month: { inputTokens: 70, requests: 1, cost: 3 },
    });

    const weekly = await denial(limits, database, keyA, { weeklyTokenLimit: 141 }, NOW);
    const budget = await denial(limits, database, keyA, { weeklyBudget: 3 }, NOW);
    const monthlyTokens = await denial(limits, database, keyA, { monthlyTokenLimit: 209 }, NOW);
    const monthlyRequests = await denial(limits, database, keyA, { monthlyRequestLimit: 7 }, NOW);
    const monthlyBudget = await denial(limits, database, keyA, { monthlyBudget: 5 }, NOW);
    expect(weekly).toBe("API key weekly tokens limit reached (141/141). Resets at local midnight on Monday.");
    expect(budget).toBe("API key weekly budget limit reached ($3.00/$3.00). Resets at local midnight on Monday.");
    expect(monthlyTokens).toBe("API key monthly tokens limit reached (209/209). Resets on the 1st of next month.");
    expect(monthlyRequests).toBe("API key monthly requests limit reached (7/7). Resets on the 1st of next month.");
    expect(monthlyBudget).toBe("API key monthly budget limit reached ($5.00/$5.00). Resets on the 1st of next month.");

    await usage.pruneUsageOlderThan(NOW.getTime() - 7 * DAY_MS, NOW.getTime());
    expect(await totalsFor(database, keyA, NOW)).toEqual(KEY_A_TOTALS);
    expect(adapter.get(
      `SELECT COUNT(*) AS n FROM usageHistory WHERE apiKeyId = ? AND timestamp < ?`,
      [keyA.id, localIso(2026, 3, 11, 15)]
    ).n).toBe(0);
    expect(adapter.get(
      `SELECT COUNT(*) AS n FROM usageHistory WHERE timestamp = ?`,
      [localIso(2026, 3, 15, 10)]
    ).n).toBe(1);

    await usage.pruneUsageOlderThan(NOW.getTime() - DAY_MS, NOW.getTime());
    expect(await totalsFor(database, keyA, NOW)).toEqual(KEY_A_TOTALS);
    expect(await totalsFor(database, keyB, NOW)).toMatchObject({ month: { inputTokens: 70, requests: 1, cost: 3 } });
    expect(await denial(limits, database, keyA, { weeklyTokenLimit: 141 }, NOW)).toBe(weekly);
    expect(await denial(limits, database, keyA, { weeklyBudget: 3 }, NOW)).toBe(budget);
    expect(await denial(limits, database, keyA, { monthlyTokenLimit: 209 }, NOW)).toBe(monthlyTokens);
    expect(await denial(limits, database, keyA, { monthlyRequestLimit: 7 }, NOW)).toBe(monthlyRequests);
    expect(await denial(limits, database, keyA, { monthlyBudget: 5 }, NOW)).toBe(monthlyBudget);

    const history = adapter.all(`SELECT timestamp, promptTokens FROM usageHistory WHERE apiKeyId = ? ORDER BY timestamp`, [keyA.id]);
    expect(history.map((row) => [row.timestamp, row.promptTokens])).toEqual([
      [localIso(2026, 3, 17, 16), 13],
      [localIso(2026, 3, 18, 14), 3],
    ]);
    const folded = ledgerRows(adapter, keyA.id);
    expect(folded.map((row) => row.dateKey)).toEqual(["2026-03-02", "2026-03-15", "2026-03-16", "2026-03-17"]);
    expect(folded.find((row) => row.dateKey === "2026-03-17")).toMatchObject({
      inputTokens: 11, outputTokens: 0, requests: 1, scopeKey: keyA.id, ledgerVersion: 1,
    });
    expect(folded.find((row) => row.dateKey === "2026-03-02")).toMatchObject({ inputTokens: 47, requests: 2 });
    expect(folded.find((row) => row.dateKey === "2026-03-15").unknownCostRequests).toBe(1);
    expect(JSON.stringify(folded)).not.toContain("sk-retention-secret-a");
    expect(ledgerRows(adapter, keyB.id)).toMatchObject([{ inputTokens: 70, requests: 1 }]);

    const beforeRepeat = JSON.stringify(ledgerRows(adapter, keyA.id));
    await usage.pruneUsageOlderThan(NOW.getTime() - DAY_MS, NOW.getTime());
    expect(JSON.stringify(ledgerRows(adapter, keyA.id))).toBe(beforeRepeat);
    expect(await totalsFor(database, keyA, NOW)).toEqual(KEY_A_TOTALS);

    await adapter.close();
    global._dbAdapter.instance = null;
    global._dbAdapter.initPromise = null;
    const reopened = await driver.getAdapter();
    expect(await totalsFor(database, keyA, NOW)).toEqual(KEY_A_TOTALS);
    expect(ledgerRows(reopened, keyA.id)).toHaveLength(4);

    await database.saveRequestUsage({
      provider: "openai", model: "gpt-test", apiKey: keyA.key, apiKeyId: keyA.id,
      usageEventId: "after-prune", timestamp: localIso(2026, 3, 18, 14, 30),
      tokens: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 },
      cost: 1, costStatus: "known", costSource: "provider", strict: true,
    });
    await database.saveRequestUsage({
      provider: "openai", model: "gpt-test", apiKey: keyA.key, apiKeyId: keyA.id,
      usageEventId: "after-prune", timestamp: localIso(2026, 3, 18, 14, 30),
      tokens: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 },
      cost: 1, costStatus: "known", costSource: "provider", strict: true,
    });
    expect(await totalsFor(database, keyA, NOW)).toEqual({
      day: { inputTokens: 5, outputTokens: 6, requests: 2, cost: 2, unknownCostRequests: 0 },
      week: { inputTokens: 109, outputTokens: 36, requests: 5, cost: 4, unknownCostRequests: 0 },
      month: { inputTokens: 161, outputTokens: 52, requests: 8, cost: 6, unknownCostRequests: 1 },
    });
    expect(await totalsFor(database, keyB, NOW)).toMatchObject({ month: { inputTokens: 70, requests: 1 } });
  });

  it("blocks unknown-cost requests after the history row is gone", async () => {
    const { database, adapter, limits, usage } = await load();
    const key = await createKey(database, "unknown", "sk-retention-unknown", {
      monthlyTokenLimit: 1000, monthlyBudget: 10, monthlyRequestLimit: 2,
    });
    for (const hour of [8, 9]) {
      insertRow(adapter, {
        timestamp: localIso(2026, 3, 3, hour), apiKeyId: key.id,
        promptTokens: 1, completionTokens: 0, cost: null,
      });
    }
    await usage.pruneUsageOlderThan(NOW.getTime() - DAY_MS, NOW.getTime());
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageHistory WHERE apiKeyId = ?`, [key.id]).n).toBe(0);
    const record = await database.getApiKeyByKey(key.key);
    expect((await limits.checkApiKeyLimits(record, NOW)).message).toBe(
      "API key monthly requests limit reached (2/2). Resets on the 1st of next month."
    );
  });

  it.each([false, true])("keeps a legacy row on the key id after the secret rotates (hashed=%s)", async (hashed) => {
    const { database, adapter, limits, usage } = await load();
    const key = await createKey(database, "legacy", "sk-retention-legacy", { weeklyTokenLimit: 100 });
    const other = await createKey(database, "isolated", "sk-retention-isolated", { weeklyTokenLimit: 10 });
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 16, 9), apiKey: hashed ? (await import("@/lib/db/helpers/apiKeyAttribution.js")).usageKeyIdentity(null, key.key) : key.key, apiKeyId: null,
      promptTokens: 90, completionTokens: 10, cost: 1,
    });
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 16, 9), apiKeyId: other.id,
      promptTokens: 1, completionTokens: 0, cost: 0,
    });
    await usage.pruneUsageOlderThan(NOW.getTime() - DAY_MS, NOW.getTime());
    const rotated = await database.rotateApiKey(key.id, "fixture-machine");
    expect(rotated.status).toBe("rotated");
    expect(rotated.key.key).not.toBe(key.key);
    const record = await database.getApiKeyByKey(rotated.key.key);
    expect((await limits.checkApiKeyLimits(record, NOW)).message).toMatch(/weekly tokens limit reached \(100\/100\)/);
    const isolated = await database.getApiKeyByKey(other.key);
    expect(await limits.checkApiKeyLimits(isolated, NOW)).toBeNull();
    expect(await totalsFor(database, { key: other.key, id: other.id }, NOW)).toMatchObject({
      week: { inputTokens: 1, requests: 1 },
    });
    expect(await totalsFor(database, { key: rotated.key.key, id: key.id }, NOW)).toMatchObject({
      week: { inputTokens: 90, outputTokens: 10, requests: 1 },
    });
    expect(JSON.stringify(ledgerRows(adapter, key.id))).not.toContain("sk-retention-legacy");
  });

  it("does not give an unmatched old secret to a key created later", async () => {
    const { database, adapter, usage } = await load();
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 16, 9), apiKey: "sk-retention-unmatched", apiKeyId: null,
      promptTokens: 30, completionTokens: 0, cost: 1,
    });
    await usage.pruneUsageOlderThan(NOW.getTime() - DAY_MS, NOW.getTime());
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageWindowLedger`).n).toBe(0);
    const key = await createKey(database, "later", "sk-retention-unmatched", { weeklyTokenLimit: 1 });
    expect(await totalsFor(database, key, NOW)).toMatchObject({ week: { requests: 0, inputTokens: 0 } });
    expect(await limitsAllow(database, key)).toBe(true);
  });

  it("still enforces spend when the limit is turned on after the sweep", async () => {
    const { database, adapter, limits, usage } = await load();
    const key = await createKey(database, "later-policy", "sk-retention-policy");
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 16, 9), apiKeyId: key.id,
      promptTokens: 60, completionTokens: 0, cost: 1,
    });
    await usage.pruneUsageOlderThan(NOW.getTime() - DAY_MS, NOW.getTime());
    const before = ledgerRows(adapter, key.id);
    expect(before).toHaveLength(1);
    const untouched = await database.getApiKeyByKey(key.key);
    expect(await limits.checkApiKeyLimits(untouched, NOW)).toBeNull();
    await database.updateApiKey(key.id, { policy: { weeklyTokenLimit: 50 } });
    expect(ledgerRows(adapter, key.id)).toEqual(before);
    const limited = await database.getApiKeyByKey(key.key);
    expect((await limits.checkApiKeyLimits(limited, NOW)).message).toMatch(/weekly tokens limit reached \(60\/50\)/);
  });

  it("counts a February week day in the week and not in March", async () => {
    const now = new Date(2026, 2, 1, 12, 0, 0, 0);
    expect(now.getDay()).toBe(0);
    const { database, adapter, usage } = await load();
    const key = await createKey(database, "boundary", "sk-retention-boundary");
    insertRow(adapter, {
      timestamp: localIso(2026, 2, 22, 10), apiKeyId: key.id, promptTokens: 9, completionTokens: 0, cost: 1,
    });
    insertRow(adapter, {
      timestamp: localIso(2026, 2, 24, 10), apiKeyId: key.id, promptTokens: 20, completionTokens: 0, cost: 1,
    });
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 1, 10), apiKeyId: key.id, promptTokens: 4, completionTokens: 0, cost: 1,
    });
    await usage.pruneUsageOlderThan(now.getTime() - DAY_MS, now.getTime());
    expect(await totalsFor(database, key, now)).toEqual({
      day: { inputTokens: 4, outputTokens: 0, requests: 1, cost: 1, unknownCostRequests: 0 },
      week: { inputTokens: 24, outputTokens: 0, requests: 2, cost: 2, unknownCostRequests: 0 },
      month: { inputTokens: 4, outputTokens: 0, requests: 1, cost: 1, unknownCostRequests: 0 },
    });
    expect(ledgerRows(adapter, key.id).map((row) => row.dateKey)).toEqual(["2026-02-24"]);
  });

  it("drops compacted days once the open allowances have rolled past them", async () => {
    const { database, adapter, usage } = await load();
    const key = await createKey(database, "rollover", "sk-retention-rollover", { monthlyTokenLimit: 1 });
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 2, 10), apiKeyId: key.id, promptTokens: 40, completionTokens: 10, cost: 1,
    });
    await usage.pruneUsageOlderThan(NOW.getTime() - DAY_MS, NOW.getTime());
    expect(ledgerRows(adapter, key.id).map((row) => row.dateKey)).toEqual(["2026-03-02"]);
    const april = new Date(2026, 3, 20, 12, 0, 0, 0);
    expect(april.getDay()).toBe(1);
    await usage.pruneUsageOlderThan(april.getTime() - DAY_MS, april.getTime());
    expect(adapter.all(`SELECT dateKey FROM usageWindowLedger`)).toEqual([]);
    expect(await totalsFor(database, key, april)).toEqual({
      day: { inputTokens: 0, outputTokens: 0, requests: 0, cost: 0, unknownCostRequests: 0 },
      week: { inputTokens: 0, outputTokens: 0, requests: 0, cost: 0, unknownCostRequests: 0 },
      month: { inputTokens: 0, outputTokens: 0, requests: 0, cost: 0, unknownCostRequests: 0 },
    });
  });

  it("keeps the daily committed cap on the fall-back day after the row is deleted", async () => {
    const now = new Date(2026, 10, 1, 23, 30, 0, 0);
    const early = new Date(2026, 10, 1, 0, 15, 0, 0);
    expect(early.getTime()).toBeLessThan(now.getTime() - DAY_MS);
    expect(early.getDate()).toBe(now.getDate());
    const { database, adapter, limits, usage } = await load();
    const key = await createKey(database, "dst", "sk-retention-dst", { dailyInputTokenLimit: 1 }, 50);
    insertRow(adapter, {
      timestamp: early.toISOString(), apiKeyId: key.id,
      promptTokens: 1, completionTokens: 1, cost: 0,
      tokens: JSON.stringify({ prompt_tokens: 1, completion_tokens: 1, total_tokens: 80 }),
    });
    expect((await database.getApiKeyUsageLimitStatus(key.key, now, key.id)).usedTokens).toBe(80);
    await usage.pruneUsageOlderThan(now.getTime() - DAY_MS, now.getTime());
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageHistory WHERE apiKeyId = ?`, [key.id]).n).toBe(0);
    expect(await database.getApiKeyUsageLimitStatus(key.key, now, key.id)).toMatchObject({
      enforced: true, exceeded: true, usedTokens: 80, limitTokens: 50,
    });
    const record = await database.getApiKeyByKey(key.key);
    expect((await limits.checkApiKeyLimits(record, now)).message).toMatch(/daily input tokens limit reached \(1\/1\)/);
  });

  it("settles and retracts a pruned accepted job without a second history row", async () => {
    const { database, adapter, usage } = await load();
    const key = await createKey(database, "jobs", "sk-retention-jobs");
    adapter.run(
      `INSERT INTO kv(scope, key, value) VALUES('billing', 'epoch', ?)
       ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value`,
      [JSON.stringify("epoch-1")]
    );
    const accepted = (usageEventId, day, hour) => database.saveRequestUsage({
      provider: "openai", model: "gpt-test", apiKey: key.key, apiKeyId: key.id,
      usageEventId, billingEpoch: "epoch-1", status: "accepted",
      timestamp: localIso(2026, 3, day, hour), tokens: {}, cost: null,
      costStatus: "unknown", costSource: "accepted-job", strict: true,
    });
    await accepted("job-a", 2, 9);
    await accepted("job-c", 4, 11);
    await usage.pruneUsageOlderThan(NOW.getTime() - DAY_MS, NOW.getTime());
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageHistory`).n).toBe(0);

    const settle = (epoch) => database.saveRequestUsage({
      provider: "openai", model: "gpt-test", apiKey: key.key, apiKeyId: key.id,
      usageEventId: "job-a", billingEpoch: epoch, status: "ok",
      timestamp: localIso(2026, 3, 18, 15),
      tokens: { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10 },
      cost: 2, costStatus: "known", costSource: "provider", strict: true,
    });
    await expect(settle("epoch-2")).rejects.toThrow(/Stale or missing billing epoch/);
    expect(ledgerRows(adapter, key.id).find((row) => row.dateKey === "2026-03-02")).toMatchObject({
      requests: 1, unknownCostRequests: 1, inputTokens: 0, cost: 0,
    });

    await settle("epoch-1");
    await settle("epoch-1");
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageHistory`).n).toBe(0);
    expect(ledgerRows(adapter, key.id).find((row) => row.dateKey === "2026-03-02")).toMatchObject({
      requests: 1, unknownCostRequests: 0, inputTokens: 8, outputTokens: 2, cost: 2, committedTokens: 10,
    });
    await usage.retractAcceptedUsage({ usageEventId: "job-c", billingEpoch: "epoch-1" });
    expect(ledgerRows(adapter, key.id).find((row) => row.dateKey === "2026-03-04")).toMatchObject({
      requests: 0, unknownCostRequests: 0,
    });
    expect(await database.getApiKeyUsageTotals(key.id)).toMatchObject({
      totalRequests: 1, totalTokens: 10, totalCost: 2, unknownCostRequests: 0,
    });

    await database.resetUsageHistory("all");
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageWindowLedger`).n).toBe(0);
    await database.saveRequestUsage({
      provider: "openai", model: "gpt-test", apiKey: key.key, apiKeyId: key.id,
      usageEventId: "job-reset", billingEpoch: "epoch-1", status: "accepted",
      timestamp: localIso(2026, 3, 18, 12), tokens: {}, cost: null,
      costStatus: "unknown", costSource: "accepted-job", strict: true,
    });
    await usage.pruneUsageOlderThan(NOW.getTime() - 60 * 60 * 1000, NOW.getTime());
    expect(ledgerRows(adapter, key.id)).toHaveLength(1);
    await database.resetUsageHistory("all");
    await database.saveRequestUsage({
      provider: "openai", model: "gpt-test", apiKey: key.key, apiKeyId: key.id,
      usageEventId: "job-reset", billingEpoch: "epoch-1", status: "ok",
      timestamp: localIso(2026, 3, 18, 15),
      tokens: { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 },
      cost: 1, costStatus: "known", costSource: "provider", strict: true,
    });
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageHistory`).n).toBe(0);
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageWindowLedger`).n).toBe(0);
    expect(await database.getApiKeyUsageTotals(key.id)).toMatchObject({
      totalRequests: 2, totalTokens: 15, totalCost: 3, unknownCostRequests: 0,
    });
  });

  it.each([["settle", "all"], ["retract", "all"], ["settle", "1d"], ["retract", "1d"]])("keeps recreated same-day accounting isolated from an old job %s after reset %s", async (action, period) => {
    const { database, adapter, usage } = await load();
    const key = await createKey(database, "generation", "sk-retention-generation");
    adapter.run(`INSERT INTO kv(scope, key, value) VALUES('billing', 'epoch', ?)`, [JSON.stringify("epoch-1")]);
    await database.saveRequestUsage({
      provider: "openai", model: "gpt-test", apiKey: key.key, apiKeyId: key.id,
      usageEventId: "old-job", billingEpoch: "epoch-1", status: "accepted",
      timestamp: localIso(2026, 3, 18, 10), tokens: {}, cost: null,
      costStatus: "unknown", costSource: "accepted-job", strict: true,
    });
    await usage.pruneUsageOlderThan(NOW.getTime() - 3600000, NOW.getTime());
    expect(ledgerRows(adapter, key.id)).toHaveLength(1);
    vi.spyOn(Date, "now").mockReturnValue(NOW.getTime());
    // A failure after receipt invalidation must restore both its membership
    // and the original bucket, allowing the normal reset to retry safely.
    const receiptsBefore = adapter.all(`SELECT key, value FROM kv WHERE scope = 'usageEventReceipts'`);
    const foldedBefore = ledgerRows(adapter, key.id);
    const originalRun = adapter.run.bind(adapter);
    adapter.run = (sql, params) => {
      if (String(sql).includes("DELETE FROM usageHistory")) throw new Error("forced reset rollback");
      return originalRun(sql, params);
    };
    try {
      await expect(database.resetUsageHistory(period)).rejects.toThrow("forced reset rollback");
    } finally {
      adapter.run = originalRun;
    }
    expect(adapter.all(`SELECT key, value FROM kv WHERE scope = 'usageEventReceipts'`)).toEqual(receiptsBefore);
    expect(ledgerRows(adapter, key.id)).toEqual(foldedBefore);
    await database.resetUsageHistory(period);
    insertRow(adapter, { apiKeyId: key.id, timestamp: localIso(2026, 3, 18, 12), promptTokens: 7, completionTokens: 3, cost: 2 });
    await usage.pruneUsageOlderThan(NOW.getTime() - 3600000, NOW.getTime());
    const fresh = ledgerRows(adapter, key.id);
    expect(fresh).toHaveLength(1);
    const before = await totalsFor(database, key, NOW);
    if (action === "settle") {
      await database.saveRequestUsage({
        provider: "openai", model: "gpt-test", apiKey: key.key, apiKeyId: key.id,
        usageEventId: "old-job", billingEpoch: "epoch-1", status: "ok",
        timestamp: NOW.toISOString(), tokens: { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 },
        cost: 1, costStatus: "known", costSource: "provider", strict: true,
      });
    } else {
      await usage.retractAcceptedUsage({ usageEventId: "old-job", billingEpoch: "epoch-1" });
    }
    expect(ledgerRows(adapter, key.id)).toEqual(fresh);
    expect(await totalsFor(database, key, NOW)).toEqual(before);
    expect(await database.getApiKeyUsageTotals(key.id)).toMatchObject(action === "settle"
      ? { totalRequests: 1, totalTokens: 5, totalCost: 1, unknownCostRequests: 0 }
      : { totalRequests: 0, totalTokens: 0, totalCost: 0, unknownCostRequests: 0 });
  });

  it("clears overlapping allowances on an explicit reset and leaves the cache empty", async () => {
    const { database, adapter, limits, usage } = await load();
    const key = await createKey(database, "reset", "sk-retention-reset", { weeklyTokenLimit: 10 });
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 16, 9), apiKeyId: key.id, promptTokens: 40, completionTokens: 0, cost: 1,
    });
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 18, 14), apiKeyId: key.id, promptTokens: 3, completionTokens: 0, cost: 1,
    });
    await usage.pruneUsageOlderThan(NOW.getTime() - DAY_MS, NOW.getTime());
    const record = await database.getApiKeyByKey(key.key);
    expect((await limits.checkApiKeyLimits(record, NOW)).message).toMatch(/weekly tokens/);

    vi.spyOn(Date, "now").mockReturnValue(NOW.getTime());
    await database.resetUsageHistory("5m");
    expect(await totalsFor(database, key, NOW)).toMatchObject({ week: { inputTokens: 43, requests: 2 } });

    await database.resetUsageHistory("all");
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageWindowLedger`).n).toBe(0);
    expect(await limits.checkApiKeyLimits(record, NOW)).toBeNull();
    expect(await totalsFor(database, key, NOW)).toMatchObject({
      week: { requests: 0, inputTokens: 0 }, month: { requests: 0 },
    });
  });

  it("drops a whole compacted day when a reset cutoff falls inside it", async () => {
    const { database, adapter, usage } = await load();
    const key = await createKey(database, "split", "sk-retention-split");
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 17, 10), apiKeyId: key.id, promptTokens: 40, completionTokens: 0, cost: 1,
    });
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 17, 16), apiKeyId: key.id, promptTokens: 10, completionTokens: 0, cost: 1,
    });
    const cutoff = new Date(2026, 2, 17, 18, 0, 0, 0).getTime();
    await usage.pruneUsageOlderThan(cutoff, NOW.getTime());
    expect(ledgerRows(adapter, key.id)).toMatchObject([{ dateKey: "2026-03-17", inputTokens: 50 }]);
    vi.spyOn(Date, "now").mockReturnValue(NOW.getTime());
    await database.resetUsageHistory("1d");
    expect(ledgerRows(adapter, key.id)).toEqual([]);
    expect(await totalsFor(database, key, NOW)).toMatchObject({ week: { inputTokens: 0 }, month: { inputTokens: 0 } });
  });

  it("leaves the original rows in place when the prune transaction fails", async () => {
    const { database, adapter, usage } = await load();
    const key = await createKey(database, "rollback", "sk-retention-rollback", { monthlyTokenLimit: 10 });
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 2, 10), apiKeyId: key.id, promptTokens: 40, completionTokens: 10, cost: 1,
    });
    const before = await totalsFor(database, key, NOW);
    const original = adapter.run.bind(adapter);
    adapter.run = (sql, params) => {
      if (String(sql).includes("DELETE FROM usageHistory")) throw new Error("forced rollback");
      return original(sql, params);
    };
    try {
      await expect(usage.pruneUsageOlderThan(NOW.getTime() - DAY_MS, NOW.getTime())).rejects.toThrow(/forced rollback/);
    } finally {
      adapter.run = original;
    }
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageHistory`).n).toBe(1);
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageWindowLedger`).n).toBe(0);
    expect(await totalsFor(database, key, NOW)).toEqual(before);
  });

  it("drops the ledger when the key is deleted", async () => {
    const { database, adapter, usage } = await load();
    const key = await createKey(database, "gone", "sk-retention-gone");
    insertRow(adapter, {
      timestamp: localIso(2026, 3, 2, 10), apiKeyId: key.id, promptTokens: 15, completionTokens: 0, cost: 1,
    });
    await usage.pruneUsageOlderThan(NOW.getTime() - DAY_MS, NOW.getTime());
    expect(ledgerRows(adapter, key.id)).toHaveLength(1);
    expect(await database.deleteApiKey(key.id)).toBe(true);
    expect(adapter.get(`SELECT COUNT(*) AS n FROM usageWindowLedger WHERE scopeKey = ?`, [key.id]).n).toBe(0);
    const fresh = await createKey(database, "fresh", "sk-retention-fresh", { monthlyTokenLimit: 1 });
    expect(await totalsFor(database, fresh, NOW)).toMatchObject({ month: { requests: 0, inputTokens: 0 } });
  });
});

async function limitsAllow(database, key) {
  const limits = await import("@/lib/apiKeyLimits.js");
  const record = await database.getApiKeyByKey(key.key);
  return (await limits.checkApiKeyLimits(record, NOW)) === null;
}

describe("usage window ledger schema", () => {
  it("uses one version 41 migration on sqlite and postgres", async () => {
    const { SCHEMA_VERSION, TABLES, buildCreateTableSql } = await import("@/lib/db/schema.js");
    const { translateCreateTable } = await import("@/lib/db/dialects/postgres/translate.js");
    const sqlite = (await import("@/lib/db/migrations/041-usage-window-ledger.js")).default;
    const postgres = (await import("@/lib/db/migrations/postgres/041-usage-window-ledger.js")).default;
    expect(SCHEMA_VERSION).toBe(41);
    expect(sqlite.version).toBe(41);
    expect(postgres.version).toBe(41);
    expect(postgres.name).toBe(sqlite.name);
    expect(postgres.name).toBe("usage-window-ledger");
    expect(postgres.up).toBe(sqlite.up);

    const sqliteSql = buildCreateTableSql("usageWindowLedger", TABLES.usageWindowLedger);
    const postgresSql = translateCreateTable("usageWindowLedger", TABLES.usageWindowLedger).createSql;
    for (const column of ["scopeKey", "dateKey", "inputTokens", "outputTokens", "requests", "unknownCostRequests", "committedTokens", "coveredUntil", "ledgerVersion"]) {
      expect(sqliteSql).toContain(column);
      expect(postgresSql).toContain(`"${column}"`);
    }
    expect(sqliteSql).toContain("committedTokens INTEGER NOT NULL DEFAULT 0");
    expect(postgresSql).toContain('"committedTokens" BIGINT NOT NULL DEFAULT 0');
    expect(postgresSql).toContain('"cost" DOUBLE PRECISION NOT NULL DEFAULT 0');
    expect(sqliteSql).toContain("ON DELETE CASCADE");
    expect(postgresSql).toContain("ON DELETE CASCADE");
  });
});
