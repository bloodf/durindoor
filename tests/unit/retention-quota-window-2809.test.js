import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, afterAll, describe, expect, it, vi } from "vitest";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "retention-quota-2809-"));
fs.chmodSync(dataDir, 0o700);
process.env.DATA_DIR = dataDir;
const { getAdapter } = await import("../../src/lib/db/driver.js");
const { pruneUsageOlderThan, getApiKeyWindowUsageTotals, statsEmitter } = await import("../../src/lib/db/repos/usageRepo.js");
const { checkApiKeyLimits, enforceApiKeyLimits } = await import("../../src/lib/apiKeyLimits.js");
const { getApiKeyUsageLimitStatus } = await import("../../src/lib/db/repos/apiKeysRepo.js");
const { periodBounds } = await import("../../src/lib/db/helpers/retentionQuotaWindow.js");
const { usageKeyIdentity } = await import("../../src/lib/db/helpers/apiKeyAttribution.js");
const { runDataRetention } = await import("../../src/lib/dataRetention/runner.js");
const DAY = 86400000;
const now = new Date(2026, 8, 24, 12); // Thursday; both windows contain old rows.
let db;
let seq = 0;
let record;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  db = await getAdapter();
  db.run("DELETE FROM usageHistory");
  db.run("DELETE FROM apiKeys");
  record = { id: `key-${++seq}`, key: `private-secret-${seq}`, policy: {} };
});
afterEach(() => vi.useRealTimers());
// The disposable DATA_DIR is this file's own fixture; remove it once done.
afterAll(() => fs.rmSync(dataDir, { recursive: true, force: true }));
// Leave disposable evidence intact; never touch operator data.
function key(policy) {
  record.policy = policy;
  db.run("INSERT INTO apiKeys(id, key, name, policy, createdAt) VALUES(?, ?, 'retention-test', ?, ?)",
    [record.id, record.key, JSON.stringify(policy), now.toISOString()]);
}
function usage(timestamp, { id = record.id, secret = "rotated-secret", input = 11, output = 7, cost = 2, provider = "test", status = "success" } = {}) {
  db.run("INSERT INTO usageHistory(timestamp, apiKeyId, apiKey, promptTokens, completionTokens, cost, provider, status) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
    [new Date(timestamp).toISOString(), id, secret, input, output, cost, provider, status]);
}
async function totals() {
  const b = periodBounds(now);
  return getApiKeyWindowUsageTotals(record.key, b.day.toISOString(), b.month.toISOString(), record.id, b.week.toISOString());
}
const fields = ["weeklyTokenLimit", "weeklyInputTokenLimit", "weeklyOutputTokenLimit", "weeklyBudget", "monthlyTokenLimit", "monthlyInputTokenLimit", "monthlyOutputTokenLimit", "monthlyRequestLimit", "monthlyBudget"];
describe("retention preserves enforced quota windows (SQLite)", () => {
  it.each(fields)("refuses pruning counted %s without changing totals or enforcement", async (field) => {
    key({ [field]: 1 });
    const days = field.startsWith("weekly") ? 1 : 7;
    usage(now.getTime() - (days + 1) * DAY);
    const before = await totals();
    expect(before.month).toEqual({ inputTokens: 11, outputTokens: 7, requests: 1, cost: 2, unknownCostRequests: 0 });
    if (days === 1) expect(before.week).toEqual(before.month);
    const denied = await checkApiKeyLimits(record, now);
    expect(denied).not.toBeNull();
    const result = await runDataRetention({ days, now: now.getTime() });
    expect(result.errors.usage).toMatch(/refused.*open API-key quota window/);
    expect(result.errors.usage).not.toContain(record.key);
    expect(result.deleted).not.toHaveProperty("usage");
    expect(result.deleted).toHaveProperty("requestDetails");
    expect(result.deleted).toHaveProperty("timeline");
    expect(result.deleted).toHaveProperty("quotaSnapshots");
    expect(db.get("SELECT COUNT(*) AS n FROM usageHistory").n).toBe(1);
    expect(await totals()).toEqual(before);
    statsEmitter.emit("apiKeyUsage", record.key, 0, record.id);
    expect(await checkApiKeyLimits(record, now)).toEqual(denied);
  });
  it("protects legacy-secret association and refuses atomically before closed rows are deleted", async () => {
    key({ monthlyRequestLimit: 1 });
    usage(now.getTime() - 40 * DAY);
    usage(now.getTime() - 8 * DAY, { id: null, secret: record.key });
    await expect(pruneUsageOlderThan(now.getTime() - 7 * DAY)).rejects.toThrow(/refused/);
    expect(db.get("SELECT COUNT(*) AS n FROM usageHistory").n).toBe(2);
    expect((await totals()).month.requests).toBe(1);
  });
  it("uses inclusive local Monday boundary and exclusive prune cutoff", async () => {
    key({ weeklyTokenLimit: 1 });
    const start = periodBounds(now).week.getTime();
    usage(start - 1);
    usage(start);
    expect(await pruneUsageOlderThan(start)).toBe(1);
    await expect(pruneUsageOlderThan(start + 1)).rejects.toThrow(/refused/);
    expect((await totals()).week.inputTokens).toBe(11);
  });
  it("protects local day and month boundaries", async () => {
    key({ dailyBudget: 1, monthlyRequestLimit: 1 });
    const b = periodBounds(now);
    usage(b.month);
    await expect(pruneUsageOlderThan(b.month.getTime() + 1)).rejects.toThrow(/refused/);
    db.run("DELETE FROM usageHistory");
    usage(b.day);
    await expect(pruneUsageOlderThan(b.day.getTime() + 1)).rejects.toThrow(/refused/);
  });
  it("prunes closed windows, unassociated rows and exempt MCP errors", async () => {
    key({ weeklyTokenLimit: 1, monthlyRequestLimit: 1 });
    usage(periodBounds(now).month.getTime() - 1);
    usage(now.getTime() - 8 * DAY, { id: "other-id", secret: record.key });
    usage(now.getTime() - 8 * DAY, { provider: "mcp-gateway", status: "error" });
    expect(await pruneUsageOlderThan(now.getTime() - 7 * DAY)).toBe(3);
    expect((await totals()).month.requests).toBe(0);
  });
  it.each([{}, { monthlyTokenLimit: 0 }, { monthlyTokenLimit: "1" }, { monthlyTokenLimit: 1 }])("allows safe pruning with policy %j", async (policy) => {
    key(policy);
    usage(now.getTime() - 8 * DAY, { input: 0, output: 0, cost: 0 });
    expect(await pruneUsageOlderThan(now.getTime() - 7 * DAY)).toBe(1);
  });
  it("protects hashed legacy identity without attributing another stable id", async () => {
    key({ monthlyRequestLimit: 1 });
    usage(now.getTime() - 8 * DAY, { id: null, secret: usageKeyIdentity(null, record.key) });
    expect((await totals()).month.requests).toBe(1);
    await expect(pruneUsageOlderThan(now.getTime() - 7 * DAY)).rejects.toThrow(/refused/);
  });
  it("prunes nonzero consumption when no history limit is enforced", async () => {
    key({});
    usage(now.getTime() - 8 * DAY);
    expect(await pruneUsageOlderThan(now.getTime() - 7 * DAY)).toBe(1);
  });
  it("protects unknown budget consumption", async () => {
    key({ monthlyBudget: 1 });
    usage(now.getTime() - 8 * DAY, { cost: null });
    await expect(pruneUsageOlderThan(now.getTime() - 7 * DAY)).rejects.toThrow(/refused/);
  });
});

describe("retention preserves the enforced dailyLimitTokens window (SQLite)", () => {
  function dailyKey(limit, { isActive = 1, expiresAt = null } = {}) {
    record = { ...record, dailyLimitTokens: limit, isActive: !!isActive, expiresAt };
    db.run("INSERT INTO apiKeys(id, key, name, isActive, dailyLimitTokens, expiresAt, createdAt) VALUES(?, ?, 'retention-test', ?, ?, ?, ?)",
      [record.id, record.key, isActive, limit, expiresAt, now.toISOString()]);
  }
  function tokenRow(timestamp, { tokens = null, input = 0, output = 0, id = record.id, secret = "rotated-secret", provider = "test", status = "success" } = {}) {
    db.run("INSERT INTO usageHistory(timestamp, apiKeyId, apiKey, promptTokens, completionTokens, tokens, cost, provider, status) VALUES(?, ?, ?, ?, ?, ?, 0, ?, ?)",
      [new Date(timestamp).toISOString(), id, secret, input, output, tokens == null ? null : JSON.stringify(tokens), provider, status]);
  }
  const count = () => db.get("SELECT COUNT(*) AS n FROM usageHistory").n;
  async function admission() {
    const status = await getApiKeyUsageLimitStatus(record.key, new Date(), record.id);
    const response = await enforceApiKeyLimits(null, record);
    return { usedTokens: status.usedTokens, exceeded: status.exceeded, http: response?.status ?? null };
  }
  it.each([
    ["JSON total_tokens", { tokens: { total_tokens: 500 } }],
    ["JSON totalTokenCount", { tokens: { totalTokenCount: 500 } }],
    ["canonical column fallback", { input: 300, output: 200 }],
    ["MCP gateway error (no daily exemption)", { input: 300, output: 200, provider: "mcp-gateway", status: "error" }],
  ])("refuses an in-day cutoff over committed %s without deletion or allowance change", async (_label, row) => {
    dailyKey(500);
    const dayStart = periodBounds(now).day.getTime();
    tokenRow(dayStart + 60_000, row);
    tokenRow(dayStart - 60_000, { input: 9, output: 9 }); // closed day, would otherwise be pruned
    const before = await admission();
    expect(before).toEqual({ usedTokens: 500, exceeded: true, http: 429 });
    await expect(pruneUsageOlderThan(dayStart + 120_000)).rejects.toThrow(/refused.*open API-key quota window/);
    expect(count()).toBe(2);
    expect(await admission()).toEqual(before);
  });
  it("protects legacy-secret rows and stays atomic", async () => {
    dailyKey(1000);
    const dayStart = periodBounds(now).day.getTime();
    tokenRow(dayStart + 60_000, { id: null, secret: record.key, tokens: { total_tokens: 400 } });
    tokenRow(dayStart - 2 * DAY, { input: 1, output: 1 });
    expect((await admission()).usedTokens).toBe(400);
    await expect(pruneUsageOlderThan(dayStart + 120_000)).rejects.toThrow(/refused/);
    expect(count()).toBe(2);
    expect(await admission()).toEqual({ usedTokens: 400, exceeded: false, http: null });
  });
  it("prunes in-day rows that commit no tokens, other stable ids and closed days", async () => {
    dailyKey(500);
    const dayStart = periodBounds(now).day.getTime();
    tokenRow(dayStart + 60_000, { tokens: { total_tokens: 0 } });
    tokenRow(dayStart + 60_000, { id: "other-id", secret: record.key, input: 300, output: 200 });
    tokenRow(dayStart - 60_000, { input: 300, output: 200 });
    tokenRow(dayStart + 180_000, { input: 300, output: 200 }); // after cutoff, kept
    expect(await pruneUsageOlderThan(dayStart + 120_000)).toBe(3);
    expect(await admission()).toEqual({ usedTokens: 500, exceeded: true, http: 429 });
  });
  it.each([
    ["inactive", { isActive: 0 }],
    ["expired", { expiresAt: new Date(now.getTime() - 1000).toISOString() }],
  ])("does not protect an %s key, matching admission eligibility", async (_label, opts) => {
    dailyKey(500, opts);
    const dayStart = periodBounds(now).day.getTime();
    tokenRow(dayStart + 60_000, { input: 300, output: 200 });
    expect((await getApiKeyUsageLimitStatus(record.key, new Date(), record.id)).enforced).toBe(false);
    expect(await pruneUsageOlderThan(dayStart + 120_000)).toBe(1);
  });
  it("uses the admission clock, not the caller's cutoff reference", async () => {
    dailyKey(500);
    const dayStart = periodBounds(now).day.getTime();
    tokenRow(dayStart - 60_000, { input: 300, output: 200 });
    // A cutoff before today's local midnight cannot reduce today's committed sum.
    expect(await pruneUsageOlderThan(dayStart)).toBe(1);
    expect((await admission()).usedTokens).toBe(0);
  });
  it("refuses the 24h scheduled cutoff on a 25-hour DST fall-back day", async () => {
    const previousTz = process.env.TZ;
    try {
      process.env.TZ = "America/New_York";
      // 2026-11-01T23:30-05:00; minus 24h is 00:30-04:00, after local midnight.
      const fallBack = new Date("2026-11-02T04:30:00.000Z");
      vi.setSystemTime(fallBack);
      const dayStart = periodBounds(fallBack).day;
      expect(dayStart.toISOString()).toBe("2026-11-01T04:00:00.000Z");
      dailyKey(500);
      tokenRow("2026-11-01T04:10:00.000Z", { tokens: { total_tokens: 500 } });
      const before = await admission();
      expect(before).toEqual({ usedTokens: 500, exceeded: true, http: 429 });
      const result = await runDataRetention({ days: 1, now: fallBack.getTime() });
      expect(result.errors.usage).toMatch(/refused.*open API-key quota window/);
      expect(result.deleted).not.toHaveProperty("usage");
      expect(count()).toBe(1);
      expect(await admission()).toEqual(before);
    } finally {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
      vi.setSystemTime(now);
    }
  });
});
