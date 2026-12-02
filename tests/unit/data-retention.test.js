import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-data-retention-"));
process.env.DATA_DIR = dataDir;

// Operator authorization is the only behaviour replaced here.
const authorized = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/lib/settings/settingsPatchAuth", () => ({ canModifySecurityCriticalSettings: authorized }));

// Pass-through spies: the real prune functions still run against the disposable
// database, and a rejected request can prove that none of them was called.
const prunes = vi.hoisted(() => []);
const spyOnExport = vi.hoisted(() => async (importOriginal, name) => {
  const actual = await importOriginal();
  const spy = vi.fn(actual[name]);
  prunes.push(spy);
  return { ...actual, [name]: spy };
});
vi.mock("@/lib/db/repos/usageRepo.js", (original) => spyOnExport(original, "pruneUsageOlderThan"));
vi.mock("@/lib/db/repos/requestDetailsRepo.js", (original) => spyOnExport(original, "pruneRequestDetailsOlderThan"));
vi.mock("@/lib/db/repos/proxyTimelineRepo.js", (original) => spyOnExport(original, "pruneTimelineOlderThan"));
vi.mock("@/lib/db/repos/quotaSnapshotsRepo.js", (original) => spyOnExport(original, "pruneProviderQuotaSnapshots"));

const { getAdapter } = await import("../../src/lib/db/driver.js");
const { runDataRetention, runDataRetentionIfEnabled, getDataRetentionLastRun, normalizeRetentionDays } =
  await import("../../src/lib/dataRetention/runner.js");
const { updateSettings } = await import("../../src/lib/db/repos/settingsRepo.js");
const { saveRetentionLastRun } = await import("../../src/lib/db/repos/reportQueriesRepo.js");
const { GET, POST } = await import("../../src/app/api/data-retention/route.js");

afterAll(() => fs.rmSync(dataDir, { recursive: true, force: true }));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-09-08T12:00:00.000Z");

async function seed(now = NOW) {
  const db = await getAdapter();
  db.run("DELETE FROM usageHistory");
  db.run("DELETE FROM requestDetails");
  const rows = [
    ["old", new Date(now - 40 * DAY).toISOString()],
    ["edge", new Date(now - 8 * DAY).toISOString()],
    ["fresh", new Date(now - 2 * DAY).toISOString()],
  ];
  for (const [tag, timestamp] of rows) {
    db.run(
      "INSERT INTO usageHistory(timestamp, provider, model, connectionId, promptTokens, completionTokens, status) VALUES(?, ?, ?, ?, 1, 1, 'success')",
      [timestamp, "codex", `model-${tag}`, "conn-1"],
    );
    db.run(
      "INSERT INTO requestDetails(id, timestamp, provider, model, connectionId, status, data) VALUES(?, ?, ?, ?, ?, ?, ?)",
      [`rd-${tag}`, timestamp, "codex", `model-${tag}`, "conn-1", "success", "{}"],
    );
  }
  return db;
}

describe("data retention", () => {
  it("validates the retention window", () => {
    expect(normalizeRetentionDays(7)).toBe(7);
    expect(normalizeRetentionDays("30")).toBe(30);
    expect(normalizeRetentionDays(0)).toBeNull();
    expect(normalizeRetentionDays(1.5)).toBeNull();
    expect(normalizeRetentionDays(4000)).toBeNull();
    expect(normalizeRetentionDays("abc")).toBeNull();
  });

  it("removes only records older than the window and records the run", async () => {
    const db = await seed();
    const result = await runDataRetention({ days: 7, now: NOW, trigger: "manual" });

    expect(result.days).toBe(7);
    expect(result.deleted.usage).toBe(2);
    expect(result.deleted.requestDetails).toBe(2);
    expect(result.errors).toBeUndefined();

    const usage = db.all("SELECT model FROM usageHistory ORDER BY timestamp").map((row) => row.model);
    const details = db.all("SELECT id FROM requestDetails ORDER BY timestamp").map((row) => row.id);
    expect(usage).toEqual(["model-fresh"]);
    expect(details).toEqual(["rd-fresh"]);

    const lastRun = await getDataRetentionLastRun();
    expect(lastRun.days).toBe(7);
    expect(lastRun.trigger).toBe("manual");
    expect(lastRun.deleted.usage).toBe(2);
  });

  it("rejects an invalid window", async () => {
    await expect(runDataRetention({ days: 0, now: NOW })).rejects.toThrow(/Invalid retention days/);
  });

  it("is a no-op while disabled and follows the saved window when enabled", async () => {
    await seed();
    await updateSettings({ dataRetentionEnabled: false, dataRetentionDays: 7 });
    expect(await runDataRetentionIfEnabled({ now: NOW })).toBeNull();

    await updateSettings({ dataRetentionEnabled: true, dataRetentionDays: 30 });
    const result = await runDataRetentionIfEnabled({ now: NOW });
    expect(result.trigger).toBe("scheduled");
    expect(result.days).toBe(30);
    expect(result.deleted.usage).toBe(1);
  });
});

const SENTINEL_RUN = Object.freeze({ ranAt: "2026-01-01T00:00:00.000Z", trigger: "sentinel", days: 90 });
const ALL_TAGS = ["model-old", "model-edge", "model-fresh"];

const postRequest = (body) =>
  new Request("http://localhost/api/data-retention", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });

async function storedTags() {
  const db = await getAdapter();
  return {
    usage: db.all("SELECT model FROM usageHistory ORDER BY timestamp").map((row) => row.model),
    details: db.all("SELECT model FROM requestDetails ORDER BY timestamp").map((row) => row.model),
  };
}

async function expectNothingPurged() {
  for (const prune of prunes) expect(prune).not.toHaveBeenCalled();
  expect(await storedTags()).toEqual({ usage: ALL_TAGS, details: ALL_TAGS });
  expect(await getDataRetentionLastRun()).toEqual(SENTINEL_RUN);
}

describe("data retention manual purge input", () => {
  // The route uses the real clock, so these rows are dated relative to it.
  beforeEach(async () => {
    await seed(Date.now());
    await updateSettings({ dataRetentionEnabled: false, dataRetentionDays: 7 });
    await saveRetentionLastRun(SENTINEL_RUN);
    authorized.mockReset().mockResolvedValue(true);
    for (const prune of prunes) prune.mockClear();
  });

  it("spies on every store the sweep prunes", () => {
    expect(prunes).toHaveLength(4);
  });

  it.each([
    ["malformed JSON", "{not json"],
    ["truncated JSON", '{"days":30'],
    ["empty body", ""],
    ["null root", "null"],
    ["array root", "[]"],
    ["day-count array root", "[7]"],
    ["number root", "7"],
    ["string root", '"7"'],
    ["boolean root", "true"],
  ])("returns 400 without purging for %s", async (_label, body) => {
    const response = await POST(postRequest(body));
    expect(response.status).toBe(400);
    await expectNothingPurged();
  });

  it.each([
    "true",
    "false",
    '"7"',
    '"30"',
    '""',
    "[7]",
    '["7"]',
    "[]",
    "{}",
    '{"value":7}',
    "null",
    "1.5",
    "0",
    "-1",
    "3651",
    "1e400",
  ])("returns 400 without purging for explicit days %s", async (days) => {
    const response = await POST(postRequest(`{"days":${days}}`));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid days" });
    await expectNothingPurged();
  });

  it.each([[true], [[7]]])("never turns the stored or direct value %j into a purge", async (value) => {
    await updateSettings({ dataRetentionEnabled: true, dataRetentionDays: value });

    expect((await POST(postRequest("{}"))).status).toBe(400);
    expect(await runDataRetentionIfEnabled()).toBeNull();
    await expect(runDataRetention({ days: value })).rejects.toThrow(/Invalid retention days/);
    expect((await (await GET()).json()).days).toBe(30);
    await expectNothingPurged();
  });

  it("does not coerce non-numeric types in the normalizer", () => {
    for (const value of [true, false, [7], ["7"], [], {}, { valueOf: () => 7 }, new Number(7), null, undefined]) {
      expect(normalizeRetentionDays(value)).toBeNull();
    }
    expect(normalizeRetentionDays(1)).toBe(1);
    expect(normalizeRetentionDays(3650)).toBe(3650);
  });

  it("answers 401 before reading the body", async () => {
    authorized.mockResolvedValue(false);
    for (const body of ["{not json", '{"days":true}', '{"days":7}']) {
      const request = postRequest(body);
      expect((await POST(request)).status).toBe(401);
      expect(request.bodyUsed).toBe(false);
    }
    await expectNothingPurged();
  });

  it.each([7, "7"])("falls back to the saved window %j for {} while automatic cleanup is off", async (saved) => {
    await updateSettings({ dataRetentionDays: saved });
    const response = await POST(postRequest("{}"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ days: 7, trigger: "manual", deleted: { usage: 2, requestDetails: 2 } });
    expect(await storedTags()).toEqual({ usage: ["model-fresh"], details: ["model-fresh"] });
    expect((await getDataRetentionLastRun()).trigger).toBe("manual");
  });

  it("runs an explicit integer window instead of the saved one", async () => {
    const response = await POST(postRequest('{"days":30}'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ days: 30, trigger: "manual", deleted: { usage: 1, requestDetails: 1 } });
    expect(await storedTags()).toEqual({ usage: ["model-edge", "model-fresh"], details: ["model-edge", "model-fresh"] });
  });

  it.each([1, 3650])("accepts the boundary window %i", async (days) => {
    const response = await POST(postRequest(JSON.stringify({ days })));
    expect(response.status).toBe(200);
    expect((await response.json()).days).toBe(days);
  });

  it("reports the policy and last run on GET without purging", async () => {
    expect(await (await GET()).json()).toMatchObject({ enabled: false, days: 7, lastRun: SENTINEL_RUN });
    await expectNothingPurged();
  });
});
