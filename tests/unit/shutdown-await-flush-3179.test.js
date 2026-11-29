import { afterEach, expect, it, vi } from "vitest";

const stateSlot = Symbol.for("durindoor.shutdown");
let release;
let repo;
afterEach(async () => {
  release?.();
  await repo?.disposeRequestDetailsRepo();
  repo = undefined;
  release = undefined;
  delete globalThis[stateSlot];
  delete globalThis[Symbol.for("durindoor.requestDetailsRepo.shutdown")];
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const name of ["child_process", "@/mitm/manager", "../../cli/src/lib/processScan.js", "@/lib/db/driver.js", "@/lib/db/repos/settingsRepo.js"]) vi.doUnmock(name);
  vi.resetModules();
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  release = resolve;
  return { promise, resolve };
}

it("settles priority groups, isolates sync/async failures and sanitizes errors", async () => {
  const { registerShutdownFlusher, runShutdownFlushers } = await import("@/lib/shutdown.js");
  const gate = deferred();
  const events = [];
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  registerShutdownFlusher(() => { events.push("late"); }, 100);
  registerShutdownFlusher(() => { events.push("sync failure"); throw new Error("secret-token"); }, -100);
  registerShutdownFlusher(async () => { events.push("pending"); await gate.promise; events.push("settled"); }, -100);
  registerShutdownFlusher(async () => { throw new Error("private payload"); });
  registerShutdownFlusher(() => { events.push("peer"); });
  const completion = runShutdownFlushers();
  await Promise.resolve();
  await Promise.resolve();
  expect(events).toEqual(["sync failure", "pending"]);
  gate.resolve();
  await completion;
  expect(events).toEqual(["sync failure", "pending", "settled", "peer", "late"]);
  expect(log.mock.calls).toEqual([["[Shutdown] flusher failed"], ["[Shutdown] flusher failed"]]);
});

it("converges concurrent and repeated exits, also across module reloads", async () => {
  const first = await import("@/lib/shutdown.js");
  const gate = deferred();
  const flush = vi.fn(() => gate.promise);
  first.registerShutdownFlusher(flush);
  const exit = vi.spyOn(process, "exit").mockImplementation(() => {});
  const one = first.shutdownProcess(75);
  vi.resetModules();
  const second = await import("@/lib/shutdown.js");
  expect(second.shutdownProcess(0)).toBe(one);
  await Promise.resolve();
  await Promise.resolve();
  expect(exit).not.toHaveBeenCalled();
  gate.resolve();
  await one;
  await second.shutdownProcess(1);
  expect(flush).toHaveBeenCalledTimes(1);
  expect(exit.mock.calls).toEqual([[75]]);
});

it("deregisters callbacks without removing other work", async () => {
  const { registerShutdownFlusher, runShutdownFlushers } = await import("@/lib/shutdown.js");
  const removed = vi.fn();
  const kept = vi.fn();
  const unregister = registerShutdownFlusher(removed);
  registerShutdownFlusher(kept);
  unregister();
  unregister();
  await runShutdownFlushers();
  expect(removed).not.toHaveBeenCalled();
  expect(kept).toHaveBeenCalledTimes(1);
});

it("awaits repository disposal already draining a write without duplicating it", async () => {
  const gate = deferred();
  const ids = [];
  vi.doMock("@/lib/db/driver.js", () => ({ getAdapter: async () => {
    await gate.promise;
    return { transaction: (fn) => fn(), run: (sql, params) => { if (sql.startsWith("INSERT")) ids.push(params[0]); }, get: () => ({ c: 0 }) };
  } }));
  vi.doMock("@/lib/db/repos/settingsRepo.js", () => ({ getSettings: async () => ({ observabilityBatchSize: 100, observabilityFlushIntervalMs: 60_000 }) }));
  vi.stubEnv("OBSERVABILITY_ENABLED", "true");
  repo = await import("@/lib/db/repos/requestDetailsRepo.js");
  await repo.saveRequestDetail({ id: "disposing", model: "m" });
  const disposal = repo.disposeRequestDetailsRepo();
  const { shutdownProcess } = await import("@/lib/shutdown.js");
  const exit = vi.spyOn(process, "exit").mockImplementation(() => { expect(ids).toEqual(["disposing"]); });
  const shutdown = shutdownProcess();
  await Promise.resolve();
  expect(exit).not.toHaveBeenCalled();
  gate.resolve();
  await Promise.all([disposal, shutdown]);
  expect(ids).toEqual(["disposing"]);
  expect(exit).toHaveBeenCalledExactlyOnceWith(0);
});

async function updaterSetup() {
  const stops = vi.fn();
  const kill = vi.fn();
  const spawn = vi.fn(() => ({ unref: vi.fn() }));
  vi.doMock("child_process", () => ({ spawn }));
  vi.doMock("@/mitm/manager", () => ({ loadEncryptedPassword: async () => {}, getCachedPassword: () => "test", stopServer: stops }));
  vi.doMock("../../cli/src/lib/processScan.js", () => ({ default: { collectAppPids: () => [], killAppPids: kill } }));
  const fs = await import("fs");
  vi.spyOn(fs.default, "existsSync").mockReturnValue(false);
  const updater = await import("@/lib/appUpdater.js");
  const gate = deferred();
  const { registerShutdownFlusher } = await import("@/lib/shutdown.js");
  registerShutdownFlusher(() => gate.promise);
  let scheduled;
  let delay;
  vi.spyOn(globalThis, "setTimeout").mockImplementation((fn, ms) => { scheduled = fn; delay = ms; return 0; });
  const exit = vi.spyOn(process, "exit").mockImplementation(() => {});
  return { updater, gate, exit, stops, kill, spawn, invoke: () => scheduled(), delay: () => delay };
}

it("keeps version shutdown response, MITM cleanup and handoff delay while awaiting flush", async () => {
  const ctx = await updaterSetup();
  const { POST } = await import("@/app/api/version/shutdown/route.js");
  const response = await POST();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ success: true, message: "Shutting down for manual update..." });
  expect(ctx.stops).toHaveBeenCalledWith("test", { preserveDesiredState: true });
  expect(ctx.kill).toHaveBeenCalledTimes(1);
  expect(ctx.delay()).toBe(500);
  const completion = ctx.invoke();
  expect(ctx.exit).not.toHaveBeenCalled();
  ctx.gate.resolve();
  await completion;
  expect(ctx.exit.mock.calls).toEqual([[75]]);
});

it("keeps version MITM failure blocking scheduling and exit", async () => {
  const ctx = await updaterSetup();
  ctx.stops.mockRejectedValue(new Error("cleanup failed"));
  const { POST } = await import("@/app/api/version/shutdown/route.js");
  const response = await POST();
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ success: false, message: "Shutdown blocked because safe process cleanup failed: cleanup failed" });
  expect(ctx.delay()).toBeUndefined();
  expect(ctx.kill).not.toHaveBeenCalled();
  expect(ctx.exit).not.toHaveBeenCalled();
});

it("spawns updater once and awaits flush before its delayed handoff exit", async () => {
  const ctx = await updaterSetup();
  const { UPDATER_CONFIG } = await import("@/shared/constants/config");
  ctx.updater.spawnUpdaterAndExit();
  expect(ctx.spawn).toHaveBeenCalledTimes(1);
  expect(ctx.delay()).toBe(UPDATER_CONFIG.exitDelayMs);
  const completion = ctx.invoke();
  expect(ctx.exit).not.toHaveBeenCalled();
  ctx.gate.resolve();
  await completion;
  expect(ctx.exit.mock.calls).toEqual([[75]]);
});
