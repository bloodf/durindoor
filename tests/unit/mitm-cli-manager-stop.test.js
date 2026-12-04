import { describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { installLifecycleHarness } from "./mitm-manager-harness.js";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { stopMitmViaManagerSync } = require("../../cli/src/cli/mitmManagerStop.js");
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("CLI MITM manager shutdown", () => {
  it("keeps the stop alias fail-closed when cached credentials cannot be purged", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mitm-stop-adapter-"));
    const restorers = [];
    const managerPath = require.resolve("../../src/mitm/manager.js");
    const previousPassword = globalThis.__mitmSudoPassword;
    const previousStateDir = process.env.MITM_GLOBAL_STATE_DIR;
    process.env.MITM_GLOBAL_STATE_DIR = path.join(tmpDir, "global-state");
    try {
      delete require.cache[managerPath];
      const harness = installLifecycleHarness({ tmpDir, restorers, existingRootCA: true });
      const manager = require(managerPath);
      const purgeError = new Error("purge denied");
      manager.setCachedPassword("fixture-cache");
      expect(globalThis.__mitmSudoPassword).toBe("fixture-cache");
      manager.initDbHooks(async () => ({ mitmSudoEncrypted: "legacy" }), async (patch) => {
        if (!Object.hasOwn(patch, "mitmEnabled")) throw purgeError;
      });
      expect(manager.stopMitm).toBe(manager.stopServer);
      await expect(manager.stopMitm()).rejects.toBe(purgeError);
      expect(harness.helperCalls.settingsAdapter.getInMemoryPassword).toHaveBeenCalled();
      expect(harness.commands).toEqual([]);
      expect(harness.uninstallCert).not.toHaveBeenCalled();
      expect(manager.getCachedPassword()).toBe("fixture-cache");
      manager.initDbHooks(async () => ({}), async () => {});
      await manager.stopMitm();
      expect(manager.getCachedPassword()).toBeNull();
    } finally {
      delete require.cache[managerPath];
      for (const restore of restorers.reverse()) restore();
      globalThis.__mitmSudoPassword = previousPassword;
      if (previousStateDir === undefined) delete process.env.MITM_GLOBAL_STATE_DIR;
      else process.env.MITM_GLOBAL_STATE_DIR = previousStateDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("requests manager-owned cleanup without putting credentials in argv", () => {
    const execFile = vi.fn();
    expect(stopMitmViaManagerSync(20128, {
      execFile,
      nodePath: "/trusted/node",
      cliToken: "fixture-cli-token",
    })).toBe(true);
    expect(execFile).toHaveBeenCalledTimes(1);
    expect(execFile.mock.calls[0][0]).toBe("/trusted/node");
    expect(execFile.mock.calls[0][1].join(" ")).not.toContain("20128");
    expect(execFile.mock.calls[0][1].join(" ")).not.toContain("fixture-cli-token");
    expect(JSON.parse(execFile.mock.calls[0][2].input)).toEqual({
      port: 20128,
      token: "fixture-cli-token",
      preserveDesiredState: true,
    });
    expect(execFile.mock.calls[0][2].timeout).toBe(370000);
    const managerScript = execFile.mock.calls[0][1][1];
    expect(managerScript).toContain("req.setTimeout(360000");
  });

  it("fails closed when manager cleanup cannot be confirmed", () => {
    const execFile = vi.fn(() => { throw new Error("manager unavailable"); });
    expect(stopMitmViaManagerSync(20128, { execFile, cliToken: "fixture-cli-token" })).toBe(false);
  });

  it("restarts after an unexpected clean app-worker exit instead of orphaning MITM", () => {
    const cliSource = fs.readFileSync(path.join(repoRoot, "cli", "cli.js"), "utf8");
    const closeHandler = cliSource.slice(
      cliSource.indexOf('server.on("close"'),
      cliSource.indexOf("function tryRestart"),
    );
    expect(closeHandler).toContain("tryRestart(code || 1)");
    expect(closeHandler).not.toContain("code === 0");
    expect(cliSource).toMatch(/if\s*\(!cleanup\(\)\)\s*\{/);
  });
});
