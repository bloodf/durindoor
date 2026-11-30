/**
 * Copied provider sidecars load the shared SSRF classifier outside Next's
 * bundled dependency graph. Ship that helper explicitly; a successful asset
 * smoke does not prove that this plain-Node guard can load.
 * No provider request, DNS lookup, or socket is needed for this regression.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { copyRequiredStandaloneSidecars } = require("../../cli/scripts/standaloneSidecars.js");
const root = fileURLToPath(new URL("../../", import.meta.url));
const helper = "src/shared/utils/ssrfGuard.js";
const directories = [];

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ssrf-sidecar-"));
  directories.push(directory);
  return directory;
}

function importGuard(directory) {
  const program = `
    import assert from "node:assert/strict";
    globalThis.fetch = () => { throw new Error("fixture forbids network"); };
    const guard = await import("./open-sse/utils/outboundUrlGuard.js");
    assert.throws(() => guard.assertOutboundUrlAllowed("http://169.254.169.254/latest/meta-data/", "block-metadata"), { code: "OUTBOUND_URL_GUARD_BLOCKED" });
    assert.throws(() => guard.assertOutboundUrlAllowed("http://127.0.0.1/", "public-only"), { code: "OUTBOUND_URL_GUARD_BLOCKED" });
    assert.throws(() => guard.assertResolvedAddressAllowed("169.254.169.254", "block-metadata"), { code: "OUTBOUND_URL_GUARD_BLOCKED" });
    assert.equal(guard.assertOutboundUrlAllowed("https://example.com/", "public-only").href, "https://example.com/");
    console.log("guard import and literal policy checks passed");
  `;
  return spawnSync(process.execPath, ["--input-type=module", "-e", program], {
    cwd: directory,
    env: {
      PATH: process.env.PATH,
      HOME: directory,
      DATA_DIR: path.join(directory, "data"),
      TMPDIR: directory,
      XDG_CACHE_HOME: path.join(directory, "cache"),
      CI: "true",
    },
    encoding: "utf8",
    timeout: 10_000,
  });
}

describe("standalone SSRF guard dependency", () => {
  it("loads the real guard through the manifest copy and keeps its literal address checks", () => {
    const directory = fixture();
    copyRequiredStandaloneSidecars(root, directory);

    // Stage the real consumer and its unchanged dependencies. The missing
    // classifier itself must come exclusively from the actual manifest copier.
    for (const name of [
      "open-sse/utils/outboundUrlGuard.js",
      "open-sse/config/runtimeConfig.js",
      "open-sse/config/errorConfig.js",
      "src/shared/utils/typeChecks.js",
      "src/shared/utils/realtimeConfig.js",
    ]) {
      const destination = path.join(directory, name);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(path.join(root, name), destination);
    }
    fs.mkdirSync(path.join(directory, "node_modules"));
    // Third-party code is unchanged. The actual rebuilt-artifact checkpoint
    // separately proves that its dependency closure is contained in the bundle.
    fs.symlinkSync(path.dirname(require.resolve("undici")), path.join(directory, "node_modules/undici"), "dir");

    const loaded = importGuard(directory);
    expect(loaded.error).toBeUndefined();
    expect(loaded.status, loaded.stderr).toBe(0);
    expect(loaded.stdout).toContain("guard import and literal policy checks passed");

    // A fresh process must fail if the required helper is removed. This is not
    // satisfied by a cached source-module import or a guard stub.
    fs.unlinkSync(path.join(directory, helper));
    const missing = importGuard(directory);
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain("ERR_MODULE_NOT_FOUND");
    expect(missing.stderr).toContain("ssrfGuard.js");
  });

  it("refuses a missing guard helper before writing a partial CLI sidecar set", () => {
    const copied = [];
    const fsImpl = {
      existsSync: (file) => file !== path.join(root, helper),
      mkdirSync: () => {},
      copyFileSync: (_source, destination) => copied.push(destination),
    };
    expect(() => copyRequiredStandaloneSidecars(root, fixture(), fsImpl)).toThrow("ssrfGuard.js");
    expect(copied).toEqual([]);
  });
});
