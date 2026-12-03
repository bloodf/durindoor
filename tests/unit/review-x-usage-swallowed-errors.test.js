import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

let directory, db;
afterEach(async () => {
  await disposeLoadedRequestDetailsRepo();
  db?.close();
  delete global._dbAdapter;
  vi.restoreAllMocks();
  vi.doUnmock("@/lib/db/repos/connectionsRepo.js");
  vi.unstubAllEnvs();
  if (directory) fs.rmSync(directory, { recursive: true, force: true });
});

it("returns account stats and logs safely when the connection lookup fails", async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "usage-fallback-"));
  vi.stubEnv("DATA_DIR", directory);
  vi.stubEnv("DURINDOOR_DATABASE_ENGINE", "sqlite");
  delete global._dbAdapter;
  vi.resetModules();
  vi.doMock("@/lib/db/repos/connectionsRepo.js", async (importOriginal) => ({
    ...await importOriginal(),
    getProviderConnections: vi.fn().mockRejectedValue(new Error("secret fixture")),
  }));
  db = await (await import("@/lib/db/driver.js")).getAdapter();
  const repo = await import("@/lib/db/repos/usageRepo.js");
  await repo.saveRequestUsage({ timestamp: new Date().toISOString(), provider: "fixture", model: "model", connectionId: "account-123", tokens: { prompt_tokens: 2, completion_tokens: 3 }, status: "ok" });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const stats = await repo.getUsageStats("all");
  expect(stats.totalRequests).toBe(1);
  expect(Object.values(stats.byAccount)).toEqual(expect.arrayContaining([expect.objectContaining({ connectionId: "account-123", requests: 1 })]));
  expect(warn).toHaveBeenCalledWith("[usageRepo] stats connection lookup failed", "Error");
  expect(JSON.stringify(warn.mock.calls)).not.toContain("secret fixture");
});

async function openRepoWithFailingConnections() {
  await import("@/lib/db/repos/usage/runtimeState.js");
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "usage-fallback-"));
  vi.stubEnv("DATA_DIR", directory);
  vi.stubEnv("DURINDOOR_DATABASE_ENGINE", "sqlite");
  delete global._dbAdapter;
  vi.resetModules();
  vi.doMock("@/lib/db/repos/connectionsRepo.js", async (importOriginal) => ({
    ...await importOriginal(),
    getProviderConnections: vi.fn().mockRejectedValue(new Error("secret fixture")),
  }));
  db = await (await import("@/lib/db/driver.js")).getAdapter();
  // Runtime state is process-global; start each fixture with an empty ring.
  global._recentRing.items = [];
  global._recentRing.initialized = false;
  return import("@/lib/db/repos/usageRepo.js");
}

it("keeps safe fallback diagnostics in the extracted logs, live and chart readers", async () => {
  const repo = await openRepoWithFailingConnections();
  await repo.saveRequestUsage({ timestamp: new Date().toISOString(), provider: "fixture", model: "model", connectionId: "account-123456789", tokens: { prompt_tokens: 2, completion_tokens: 3 }, status: "ok" });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  global._connectionMapCache.ts = 0;

  // Each reader degrades to an unlabeled result instead of failing.
  const logs = await repo.getRecentLogs(10);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toContain("| model | FIXTURE | account- | 2 | 3 | ok");
  const live = await repo.getActiveRequests();
  expect(live.recentRequests).toEqual([expect.objectContaining({ model: "model", promptTokens: 2, completionTokens: 3 })]);
  const chart = await repo.getChartData("today", "Not/AZone");
  expect(chart.reduce((sum, bucket) => sum + bucket.tokens, 0)).toBe(5);

  expect(warn).toHaveBeenCalledWith("[usageRepo] recent logs connection lookup failed", "Error");
  expect(warn).toHaveBeenCalledWith("[usageRepo] cached connection lookup failed", "Error");
  expect(warn).toHaveBeenCalledWith("[usageRepo] time zone validation failed", "Error");
  expect(JSON.stringify(warn.mock.calls)).not.toContain("secret fixture");
});

it("does not silently swallow bare catches in either repository", () => {
  for (const file of ["usageRepo.js", "proxyTimelineRepo.js"]) {
    const source = fs.readFileSync(new URL(`../../src/lib/db/repos/${file}`, import.meta.url), "utf8");
    expect(source).not.toMatch(/catch\s*\{/);
    expect(source).not.toMatch(/catch\s*\([^)]*\)\s*\{\s*\}/);
  }
  // The usage facade delegates to concern modules; scan every module it wires.
  const reposDir = new URL("../../src/lib/db/repos/", import.meta.url);
  const facade = fs.readFileSync(new URL("usageRepo.js", reposDir), "utf8");
  const wired = [...facade.matchAll(/from\s+"\.\/(usage\/[^"]+)"/g)].map(([, file]) => file);
  const usageModules = fs.readdirSync(new URL("usage/", reposDir)).filter((file) => file.endsWith(".js")).map((file) => `usage/${file}`);
  expect(wired.length).toBeGreaterThanOrEqual(8);
  for (const file of wired) expect(usageModules).toContain(file);
  for (const file of usageModules) {
    const source = fs.readFileSync(new URL(file, reposDir), "utf8");
    expect(source).not.toMatch(/catch\s*\{/);
    expect(source).not.toMatch(/catch\s*\([^)]*\)\s*\{\s*\}/);
  }
});
