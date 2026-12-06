// Cache-read completeness in the recent ten-minute buckets (OmniRoute PR 21108).
//
// `usageHistory.cachedTokens` is `REAL NOT NULL DEFAULT 0` and the write path
// coalesces a missing cache read to 0, so the numeric column cannot tell a
// reported zero from an absent count. The recorded flag
// (`cachedTokensComplete`) is the only completeness evidence, so a recent
// bucket must carry its cache-read total together with that evidence: a
// bucket that holds an unknown cache read is never presented as a known zero.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const originalDataDir = process.env.DATA_DIR;
let tempDir;
let db;
let adapter;
// The timestamp every row of one case shares, so the rows of a case always
// land in one minute bucket whatever the wall clock does between two writes.
let at = "";

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-cache-read-bucket-"));
  process.env.DATA_DIR = tempDir;
  db = await import("@/lib/db/index.js");
  await db.initDb();
  const { getAdapter } = await import("@/lib/db/driver.js");
  adapter = await getAdapter();
});

afterAll(async () => {
  global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  fs.rmSync(tempDir, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
});

beforeEach(() => {
  // Every case starts from an empty history, so the bucket under test is the
  // only bucket that holds rows and every other bucket is an empty one.
  adapter.run("DELETE FROM usageHistory");
  at = new Date().toISOString();
});

async function save(tokens, extra = {}) {
  const saved = await db.saveRequestUsage({
    timestamp: at,
    provider: "openai",
    model: "gpt-cache-read",
    connectionId: "conn-1",
    endpoint: "/v1/chat/completions",
    status: "ok",
    cost: 0,
    tokens,
    ...extra,
  });
  expect(saved).toBe(true);
}

/* A row written before the flag existed: it keeps the coalesced numeric
 * column and retains no token data, so its cache read stays unknown. */
function saveLegacyRow() {
  adapter.run(
    `INSERT INTO usageHistory (timestamp, provider, model, connectionId, endpoint, status, tokens,
      promptTokens, completionTokens, cachedTokens, cachedTokensComplete, cost)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [at, "openai", "gpt-cache-read", "conn-1", "/v1/chat/completions", "ok", null, 10, 5, 0, null, 0]
  );
}

async function buckets() {
  return (await db.getUsageStats("today")).last10Minutes;
}

/* The one bucket that holds the rows of the case. */
function filled(bucketList) {
  const withRows = bucketList.filter((bucket) => bucket.requests > 0);
  expect(withRows).toHaveLength(1);
  return withRows[0];
}

describe("recent bucket cache-read completeness", () => {
  it("reports the cache-read total of a bucket whose rows are all known", async () => {
    await save({ prompt_tokens: 100, completion_tokens: 10, cached_tokens: 40 });
    await save({ prompt_tokens: 100, completion_tokens: 10, cached_tokens: 100 });
    const bucket = filled(await buckets());
    expect(bucket.cachedInputTokens).toBe(140);
    expect(bucket.cachedInputTokensComplete).toBe(true);
  });

  it("keeps the existing bucket fields and their values unchanged", async () => {
    await save({ prompt_tokens: 100, completion_tokens: 10, cached_tokens: 40 });
    await save({ prompt_tokens: 100, completion_tokens: 10, cached_tokens: 100 });
    const bucket = filled(await buckets());
    expect(bucket).toMatchObject({
      requests: 2, promptTokens: 200, completionTokens: 20, cost: 0, unknownCostRequests: 0,
    });
    // The new pair is additive: the old fields keep their names, so a consumer
    // that ignores the cache-read fields keeps working unchanged.
    expect(Object.keys(bucket)).toEqual(expect.arrayContaining([
      "requests", "promptTokens", "completionTokens", "cost", "unknownCostRequests",
      "cachedInputTokens", "cachedInputTokensComplete",
    ]));
  });

  it("marks a bucket with one unknown row incomplete instead of summing it", async () => {
    await save({ prompt_tokens: 100, completion_tokens: 10, cached_tokens: 40 });
    await save({ prompt_tokens: 100, completion_tokens: 10 });
    const bucket = filled(await buckets());
    expect(bucket.cachedInputTokensComplete).toBe(false);
    // The unknown row never becomes a known zero: the bucket keeps the sum of
    // its known rows and says the total is not complete.
    expect(bucket.cachedInputTokens).toBe(40);
  });

  it("reports a bucket whose rows are all unknown as unknown, not as a known zero", async () => {
    await save({ prompt_tokens: 100, completion_tokens: 10 });
    await save({ prompt_tokens: 100, completion_tokens: 10 });
    const bucket = filled(await buckets());
    expect(bucket.cachedInputTokens).toBeNull();
    expect(bucket.cachedInputTokensComplete).toBe(false);
  });

  it("reports a bucket of known zeros as a known zero", async () => {
    await save({ prompt_tokens: 100, completion_tokens: 10, cached_tokens: 0 });
    await save({ prompt_tokens: 100, completion_tokens: 10, cached_tokens: 0 });
    const bucket = filled(await buckets());
    expect(bucket.cachedInputTokens).toBe(0);
    expect(bucket.cachedInputTokensComplete).toBe(true);
  });

  it("keeps a legacy row that retained no token data unknown", async () => {
    saveLegacyRow();
    const bucket = filled(await buckets());
    expect(bucket.cachedInputTokens).toBeNull();
    expect(bucket.cachedInputTokensComplete).toBe(false);
  });

  it("reports an empty bucket as a known zero and keeps the bucket window", async () => {
    const bucketList = await buckets();
    expect(bucketList).toHaveLength(10);
    for (const bucket of bucketList) {
      expect(bucket.requests).toBe(0);
      expect(bucket.cachedInputTokens).toBe(0);
      expect(bucket.cachedInputTokensComplete).toBe(true);
    }
  });
});
