// Firefly web UI profile-storage callback boundary (#2255/#2314). The core
// adapters take `deps.dataDir` by injection; the app factories in
// src/sse/services/fireflyWebAdapters.js supply a lazy DATA_DIR callback.
// The flow is an inert mock (or the real flow stopped before launch): no
// browser is launched and no real profile is created.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeLauncher, syntheticCredentials } from "../fixtures/fireflyWebUi/fakeBrowser.js";

const state = vi.hoisted(() => ({ dataDirLoads: 0, actual: null }));

vi.mock("../../open-sse/services/fireflyWebUi/flow.js", async (importOriginal) => {
  state.actual = await importOriginal();
  return { ...state.actual, runFireflyWebUiGeneration: vi.fn() };
});

vi.mock("../../src/lib/dataDir.js", () => ({
  get DATA_DIR() {
    state.dataDirLoads++;
    return "/synthetic/app-data";
  },
  getDataDir: () => "/synthetic/app-data",
}));

const { runFireflyWebUiGeneration } = await import("../../open-sse/services/fireflyWebUi/flow.js");
const { createAdobeFireflyWebImageAdapter } = await import("../../open-sse/handlers/imageProviders/adobe-firefly-web.js");
const { createAdobeFireflyWebVideoAdapter } = await import("../../open-sse/handlers/videoProviders/adobe-firefly-web.js");
const { appFireflyDataDir, createAppFireflyWebImageAdapter, createAppFireflyWebVideoAdapter } = await import("../../src/sse/services/fireflyWebAdapters.js");

const run = vi.mocked(runFireflyWebUiGeneration);
const call = { model: "synthetic-image", body: { prompt: "p" }, credentials: { connectionId: "conn-a" }, signal: undefined, log: undefined };

beforeEach(() => {
  state.dataDirLoads = 0;
  run.mockReset();
  run.mockResolvedValue({ success: true, response: "ok", accounting: {} });
});

afterEach(() => vi.clearAllMocks());

describe("core adapters: injected storage callback", () => {
  it.each([
    ["image", createAdobeFireflyWebImageAdapter],
    ["video", createAdobeFireflyWebVideoAdapter],
  ])("%s forwards the injected dataDir callback and other deps unchanged", async (kind, create) => {
    const dataDir = vi.fn(async () => "/injected");
    const journal = { record: vi.fn(), update: vi.fn() };
    const launcher = { launchPersistentContext: vi.fn() };
    const adapter = create({ dataDir, journal, launcher, tmpRoot: "/tmp-root" });
    await adapter.generate(call);
    expect(run).toHaveBeenCalledTimes(1);
    const args = run.mock.calls[0][0];
    expect(args.kind).toBe(kind);
    expect(args.deps.dataDir).toBe(dataDir);
    expect(args.deps).toEqual({ dataDir, journal, launcher, tmpRoot: "/tmp-root" });
    // The adapter only forwards: it never resolves storage itself.
    expect(dataDir).not.toHaveBeenCalled();
    expect(launcher.launchPersistentContext).not.toHaveBeenCalled();
  });

  it("has no built-in app data directory default", async () => {
    await createAdobeFireflyWebImageAdapter().generate(call);
    await createAdobeFireflyWebVideoAdapter({ journal: {} }).generate(call);
    expect(run.mock.calls[0][0].deps).toEqual({});
    expect(run.mock.calls[1][0].deps).toEqual({ journal: {} });
    expect(state.dataDirLoads).toBe(0);
  });

  it("propagates an accepted job and its outcome unchanged", async () => {
    const acceptedJob = { costSource: "accepted-job", meta: { jobState: "outcome_unknown", reason: "result timeout", correlationId: "corr-1" } };
    const failed = { success: false, status: 504, outcome: "outcome_unknown", acceptedJob };
    run.mockResolvedValue(failed);
    for (const create of [createAdobeFireflyWebImageAdapter, createAppFireflyWebVideoAdapter]) {
      const result = await create({ dataDir: "/x" }).generate(call);
      expect(result).toBe(failed);
      expect(result.acceptedJob).toBe(acceptedJob);
      expect(result.outcome).toBe("outcome_unknown");
    }
  });
});

describe("app factories: lazy DATA_DIR callback", () => {
  it.each([
    ["image", createAppFireflyWebImageAdapter],
    ["video", createAppFireflyWebVideoAdapter],
  ])("%s supplies the app callback and reads DATA_DIR only when called", async (kind, create) => {
    const adapter = create();
    expect(adapter.async).toBe(true);
    await adapter.generate(call);
    const { deps } = run.mock.calls[0][0];
    expect(run.mock.calls[0][0].kind).toBe(kind);
    expect(deps.dataDir).toBe(appFireflyDataDir);
    expect(state.dataDirLoads).toBe(0);
    expect(await deps.dataDir()).toBe("/synthetic/app-data");
    expect(state.dataDirLoads).toBe(1);
  });

  it("lets a caller override dataDir and keeps the other deps", async () => {
    const journal = { record: vi.fn(), update: vi.fn() };
    const override = vi.fn(async () => "/override");
    await createAppFireflyWebImageAdapter({ dataDir: override, journal }).generate(call);
    await createAppFireflyWebVideoAdapter({ dataDir: "/static" }).generate(call);
    expect(run.mock.calls[0][0].deps).toEqual({ dataDir: override, journal });
    expect(run.mock.calls[1][0].deps).toEqual({ dataDir: "/static" });
    expect(state.dataDirLoads).toBe(0);
  });
});

describe("real flow: storage is resolved only when the profile is needed", () => {
  beforeEach(() => {
    run.mockImplementation((options) => state.actual.runFireflyWebUiGeneration(options));
  });

  it("never calls the storage callback when the connection config is invalid", async () => {
    const dataDir = vi.fn(async () => "/never");
    const launcher = fakeLauncher(() => {});
    const result = await createAppFireflyWebImageAdapter({ dataDir, launcher }).generate({ ...call, credentials: { connectionId: "conn-a" } });
    expect(result.success).not.toBe(true);
    expect(result.outcome).toBe("disabled");
    expect(dataDir).not.toHaveBeenCalled();
    expect(launcher.launches).toEqual([]);
  });

  it("calls the callback once after validation and fails closed on a missing or relative directory", async () => {
    const credentials = syntheticCredentials({ connectionId: "conn-a", profileHandle: "a".repeat(32) });
    for (const dataDir of [vi.fn(async () => "relative/dir"), vi.fn(async () => undefined)]) {
      const launcher = fakeLauncher(() => {});
      const result = await createAdobeFireflyWebImageAdapter({ dataDir, launcher }).generate({ ...call, credentials });
      expect(dataDir).toHaveBeenCalledTimes(1);
      expect(result.success).not.toBe(true);
      expect(result.status).toBe(500);
      expect(result.acceptedJob).toBeUndefined();
      expect(launcher.launches).toEqual([]);
    }
    // A core adapter without any storage seam fails closed the same way.
    const launcher = fakeLauncher(() => {});
    const bare = await createAdobeFireflyWebVideoAdapter({ launcher }).generate({ ...call, model: "synthetic-video", credentials });
    expect(bare.status).toBe(500);
    expect(launcher.launches).toEqual([]);
    expect(state.dataDirLoads).toBe(0);
  });
});
