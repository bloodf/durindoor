import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "retention-quota-2809-"));
fs.chmodSync(dataDir, 0o700);
process.env.DATA_DIR = dataDir;
const { getAdapter } = await import("../../src/lib/db/driver.js");
const { pruneUsageOlderThan, getApiKeyWindowUsageTotals, statsEmitter } = await import("../../src/lib/db/repos/usageRepo.js");
const { checkApiKeyLimits } = await import("../../src/lib/apiKeyLimits.js");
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
