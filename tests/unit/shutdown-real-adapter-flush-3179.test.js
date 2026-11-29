import fs from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";

it("awaits disposal before closing and reopens the persisted request detail", async () => {
  const parent = process.env.DATA_DIR;
  expect(parent).toBeTruthy();
  const dir = fs.mkdtempSync(path.join(parent, "shutdown-3179-"));
  const original = { ...process.env };
  let repo;
  let adapter;
  let reopened;
  const events = [];
  try {
    process.env.DATA_DIR = dir;
    process.env.DURINDOOR_DATABASE_ENGINE = "sqlite";
    process.env.OBSERVABILITY_ENABLED = "true";
    process.env.OBSERVABILITY_BATCH_SIZE = "100";
    process.env.OBSERVABILITY_FLUSH_INTERVAL_MS = "60000";
    vi.resetModules();
    const driver = await import("@/lib/db/driver.js");
    repo = await import("@/lib/db/repos/requestDetailsRepo.js");
    adapter = await driver.getAdapter();
    expect(["node:sqlite", "better-sqlite3"]).toContain(adapter.driver);
    const file = path.join(dir, "db", "data.sqlite");
    expect(fs.existsSync(file)).toBe(true);
    await repo.saveRequestDetail({ id: "pending-3179", timestamp: "2026-01-02T03:04:05.000Z", provider: "fixture-provider", model: "fixture-model", status: "success" });
    expect(await repo.getRequestDetailById("pending-3179")).toBeNull();
    events.push("buffered");
    await repo.disposeRequestDetailsRepo();
    events.push("dispose completed");
    expect(await repo.getRequestDetailById("pending-3179")).toMatchObject({ id: "pending-3179", model: "fixture-model" });
    await adapter.flush();
    events.push("adapter flush completed");
    await adapter.close();
    events.push("adapter close completed");
    expect(adapter.driver === "node:sqlite" ? adapter.raw.isOpen : adapter.raw.open).toBe(false);
    reopened = await driver.openSqliteAdapter(file);
    driver.setActiveAdapter(reopened);
    const detail = await repo.getRequestDetailById("pending-3179");
    events.push("reopened read completed");
    expect(detail).toMatchObject({ id: "pending-3179", timestamp: "2026-01-02T03:04:05.000Z", provider: "fixture-provider", model: "fixture-model", status: "success" });
    expect(events).toEqual(["buffered", "dispose completed", "adapter flush completed", "adapter close completed", "reopened read completed"]);
    console.log(`[3179] adapter=${adapter.driver} node=${process.version} data=${file}`);
  } finally {
    await repo?.disposeRequestDetailsRepo();
    await reopened?.close();
    await adapter?.close();
    for (const key of ["DATA_DIR", "DURINDOOR_DATABASE_ENGINE", "OBSERVABILITY_ENABLED", "OBSERVABILITY_BATCH_SIZE", "OBSERVABILITY_FLUSH_INTERVAL_MS"]) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
