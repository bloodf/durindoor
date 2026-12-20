import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createIsolatedBuildEnvironment } from "../../scripts/build-environment.mjs";

const originalBuildFlag = process.env.DURINDOOR_BUILD;
const originalLifecycle = process.env.npm_lifecycle_event;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("@/lib/localDb");
  vi.doUnmock("@/lib/network/outboundProxy");
  if (originalBuildFlag === undefined) delete process.env.DURINDOOR_BUILD;
  else process.env.DURINDOOR_BUILD = originalBuildFlag;
  if (originalLifecycle === undefined) delete process.env.npm_lifecycle_event;
  else process.env.npm_lifecycle_event = originalLifecycle;
  delete global.__appBootstrapped;
  vi.resetModules();
  vi.clearAllMocks();
});

describe("production build isolation", () => {
  async function loadLayoutInitializer() {
    const getSettings = vi.fn().mockResolvedValue({});
    const applyOutboundProxyEnv = vi.fn();
    vi.doMock("@/lib/localDb", () => ({ getSettings }));
    vi.doMock("@/lib/network/outboundProxy", () => ({ applyOutboundProxyEnv }));
    const { ensureOutboundProxyInitialized } = await import("../../src/lib/network/initOutboundProxy.js");
    await new Promise((resolve) => setImmediate(resolve));
    return { getSettings, applyOutboundProxyEnv, ensureOutboundProxyInitialized };
  }

  it.each([
    ["DURINDOOR_BUILD", "1"],
    ["NEXT_PHASE", "phase-production-build"],
    ["NEXT_PHASE", "phase-export"],
    ["NEXT_PHASE", "phase-static"],
    ["npm_lifecycle_event", "build"],
  ])("does not read settings from an imported layout during %s=%s", async (name, value) => {
    vi.stubEnv(name, value);
    const { getSettings, applyOutboundProxyEnv } = await loadLayoutInitializer();
    expect(getSettings).not.toHaveBeenCalled();
    expect(applyOutboundProxyEnv).not.toHaveBeenCalled();
  });

  it("still applies runtime settings once after a normal server import", async () => {
    vi.stubEnv("DURINDOOR_BUILD", undefined);
    vi.stubEnv("NEXT_PHASE", "phase-production-server");
    vi.stubEnv("npm_lifecycle_event", "start");
    const { getSettings, applyOutboundProxyEnv, ensureOutboundProxyInitialized } = await loadLayoutInitializer();
    expect(getSettings).toHaveBeenCalledTimes(1);
    expect(applyOutboundProxyEnv).toHaveBeenCalledWith({});
    expect(await ensureOutboundProxyInitialized()).toBe(true);
    expect(getSettings).toHaveBeenCalledTimes(1);
  });

  it("redirects HOME and DATA_DIR away from caller-owned paths", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-build-env-"));
    try {
      const env = createIsolatedBuildEnvironment({ HOME: "/real/home", DATA_DIR: "/real/data" }, root);
      expect(env.DURINDOOR_BUILD).toBe("1");
      expect(env.HOME).toBe(path.join(root, "home"));
      expect(env.DATA_DIR).toBe(path.join(root, "data"));
      expect(env.HOME).not.toBe("/real/home");
      expect(env.DATA_DIR).not.toBe("/real/data");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("does not import or run initializeApp during a build", async () => {
    const initializeApp = vi.fn();
    vi.doMock("../../src/shared/services/initializeApp.js", () => ({ default: initializeApp }));
    process.env.DURINDOOR_BUILD = "1";
    process.env.npm_lifecycle_event = "build";

    await import("../../src/shared/services/bootstrap.js");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(initializeApp).not.toHaveBeenCalled();
    expect(global.__appBootstrapped).toBeUndefined();
  });
});
