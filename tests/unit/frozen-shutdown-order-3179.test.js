import { afterEach, describe, expect, it, vi } from "vitest";

const slot = Symbol.for("durindoor.requestDetailsRepo.shutdown");
let repo;
let release;

afterEach(async () => {
  release?.();
  if (repo) await repo.disposeRequestDetailsRepo();
  repo = undefined;
  release = undefined;
  delete process.env.OBSERVABILITY_ENABLED;
  delete globalThis[slot];
  delete globalThis[Symbol.for("durindoor.shutdown")];
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.doUnmock("@/lib/db/driver.js");
  vi.doUnmock("@/lib/db/repos/settingsRepo.js");
  vi.doUnmock("@/lib/appUpdater");
  vi.doUnmock("next/headers");
  vi.resetModules();
});

async function setup() {
  const events = [];
  let unblock;
  const gate = new Promise((resolve) => { unblock = resolve; });
  release = unblock;
  const db = {
    transaction: (fn) => fn(),
    run: (sql, params) => { if (sql.startsWith("INSERT")) events.push(`write:${params[0]}`); },
    get: () => ({ c: 0 }),
  };
  vi.doMock("@/lib/db/driver.js", () => ({ getAdapter: async () => { events.push("adapter requested"); await gate; return db; } }));
  vi.doMock("@/lib/db/repos/settingsRepo.js", () => ({ getSettings: async () => ({ observabilityBatchSize: 100, observabilityFlushIntervalMs: 60_000 }) }));
  vi.doMock("@/lib/appUpdater", () => ({ stopMitmForUpdate: async () => { events.push("mitm stopped"); } }));
  vi.doMock("next/headers", () => ({ headers: () => ({ get: () => "Bearer test-secret" }) }));
  process.env.OBSERVABILITY_ENABLED = "true";
  vi.stubEnv("SHUTDOWN_SECRET", "test-secret");
  repo = await import("@/lib/db/repos/requestDetailsRepo.js");
  await repo.saveRequestDetail({ id: "pending", model: "m" });
  const { POST } = await import("@/app/api/shutdown/route.js");
  let scheduled;
  vi.spyOn(globalThis, "setTimeout").mockImplementation((fn, delay) => { expect(delay).toBe(500); scheduled = fn; return 0; });
  vi.spyOn(process, "exit").mockImplementation((code) => {
    events.push(`exit:${code}`);
    // Node invokes exit listeners synchronously and does not await their promises.
    globalThis[slot].handler();
    events.push("exit returned");
  });
  const response = await POST();
  expect(response.status).toBe(200);
  const completion = scheduled();
  await Promise.resolve();
  await Promise.resolve();
  return { events, completion };
}

describe("frozen #3179 shutdown ordering", () => {
  it("settles the identical buffered write before requested exit", async () => {
    const { events, completion } = await setup();
    expect(events).not.toContain("exit:0");
    expect(events).toEqual(["mitm stopped", "adapter requested"]);
    release();
    await completion;
    expect(events).toEqual(["mitm stopped", "adapter requested", "write:pending", "exit:0", "exit returned"]);
    await repo.disposeRequestDetailsRepo();
    expect(events).toEqual(["mitm stopped", "adapter requested", "write:pending", "exit:0", "exit returned"]);
    expect(events.filter((event) => event === "write:pending")).toHaveLength(1);
  });

  it("blocks shutdown when MITM cleanup fails", async () => {
    vi.doMock("@/lib/appUpdater", () => ({ stopMitmForUpdate: async () => { throw new Error("cleanup failed"); } }));
    vi.doMock("next/headers", () => ({ headers: () => ({ get: () => "Bearer test-secret" }) }));
    vi.stubEnv("SHUTDOWN_SECRET", "test-secret");
    const exit = vi.spyOn(process, "exit").mockImplementation(() => {});
    const schedule = vi.spyOn(globalThis, "setTimeout");
    const { POST } = await import("@/app/api/shutdown/route.js");
    const response = await POST();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, message: "Shutdown blocked because MITM cleanup failed: cleanup failed" });
    expect(schedule).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
  });
});
