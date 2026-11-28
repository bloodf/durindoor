import { afterEach, describe, expect, it, vi } from "vitest";

const boundary = vi.hoisted(() => ({ initialize: vi.fn(), settings: vi.fn() }));
vi.mock("@/shared/services/initializeApp.js", () => ({ initializeApp: boundary.initialize }));
vi.mock("@/lib/db/repos/settingsRepo.js", () => ({ getSettings: boundary.settings }));
vi.mock("../../open-sse/services/operationalMetrics.js", () => ({ startOperationalMetricsRuntime: vi.fn() }));
vi.mock("@/lib/startup/nonLoopbackApiKeyGuard.js", () => ({ warnIfInferenceServerExposed: vi.fn() }));
vi.mock("../../open-sse/utils/kimchiUserAgent.js", () => ({ startKimchiUserAgentUpdater: vi.fn() }));
vi.mock("@/lib/dataRetention/scheduler.js", () => ({ startDataRetentionScheduler: vi.fn() }));
vi.mock("@/lib/modelAutoSync/scheduler.js", () => ({ startModelAutoSyncScheduler: vi.fn() }));

const originalEnv = { ...process.env };
afterEach(() => {
  process.env = { ...originalEnv };
  delete globalThis.__appBootstrapPromise;
  boundary.initialize.mockReset();
  boundary.settings.mockReset();
  vi.resetModules();
});

describe("instrumentation startup contract", () => {
  it("initializes once through register across module reloads without importing layout", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    delete process.env.NEXT_PHASE;
    delete process.env.DURINDOOR_BUILD;
    delete process.env.npm_lifecycle_event;
    boundary.initialize.mockResolvedValue();
    boundary.settings.mockResolvedValue({});
    const first = await import("../../src/instrumentation.js");
    first.register();
    await vi.waitFor(() => expect(boundary.initialize).toHaveBeenCalledTimes(1));
    vi.resetModules();
    const reloaded = await import("../../src/instrumentation.js");
    reloaded.register();
    await vi.waitFor(() => expect(boundary.settings).toHaveBeenCalledTimes(2));
    expect(boundary.initialize).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["edge", { NEXT_RUNTIME: "edge" }],
    ["production build", { NEXT_RUNTIME: "nodejs", NEXT_PHASE: "phase-production-build" }],
    ["export", { NEXT_RUNTIME: "nodejs", NEXT_PHASE: "phase-export" }],
    ["static", { NEXT_RUNTIME: "nodejs", NEXT_PHASE: "phase-static" }],
    ["DurinDoor build", { NEXT_RUNTIME: "nodejs", DURINDOOR_BUILD: "1" }],
    ["npm build", { NEXT_RUNTIME: "nodejs", npm_lifecycle_event: "build" }],
  ])("skips startup through register in %s", async (_name, env) => {
    delete process.env.NEXT_PHASE;
    delete process.env.DURINDOOR_BUILD;
    delete process.env.npm_lifecycle_event;
    Object.assign(process.env, env);
    const { register } = await import("../../src/instrumentation.js");
    register();
    await vi.dynamicImportSettled();
    expect(boundary.initialize).not.toHaveBeenCalled();
    expect(boundary.settings).not.toHaveBeenCalled();
  });
});
