/**
 * Copied provider sidecars load the shared SSRF classifier outside Next's
 * bundled dependency graph. Ship that helper explicitly; a successful asset
 * smoke does not prove that this plain-Node guard can load.
 * No provider request, DNS lookup, or socket is needed for this regression.
 *
 * #2895 (704313b95) moved the classifier implementation into the canonical
 * core module `open-sse/utils/ssrfGuard.js` and reduced
 * `src/shared/utils/ssrfGuard.js` to an export-star facade, so the plain-Node
 * guard now imports the core sibling (`./ssrfGuard.js`) instead of the app
 * facade. The shipped bundle therefore needs BOTH files: the canonical core
 * classifier (it rides along with the manifest's `open-sse` directory entry)
 * and the shared facade (copied explicitly as a standalone sidecar). The
 * fixture mirrors that layout, so the facade's relative re-export resolves
 * inside the copy exactly as it does in the shipped CLI bundle.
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
const packagingManifest = require("../../scripts/packaging-manifest.json");
const root = fileURLToPath(new URL("../../", import.meta.url));

// The shared facade the manifest copies as a standalone sidecar, and the
// canonical core classifier that facade re-exports.
const facade = "src/shared/utils/ssrfGuard.js";
const core = "open-sse/utils/ssrfGuard.js";

// The real consumer (the plain-Node outbound guard) and its unchanged
// dependencies. `open-sse/utils/typeChecks.js` and
// `open-sse/config/realtimeLimits.cjs` are the canonical core modules the
// runtime config imports since #2895 — the app-side facades
// (`src/shared/utils/typeChecks.js`, `src/shared/utils/realtimeConfig.js`)
// this fixture used to stage are no longer part of the closure.
const consumerClosure = [
  "open-sse/utils/outboundUrlGuard.js",
  "open-sse/utils/typeChecks.js",
  "open-sse/config/runtimeConfig.js",
  "open-sse/config/errorConfig.js",
  "open-sse/config/realtimeLimits.cjs",
];
const directories = [];

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ssrf-sidecar-"));
  directories.push(directory);
  return directory;
}

/**
 * Stage the bundle the way the CLI packaging does: the manifest copier ships
 * the shared facade as a sidecar, the canonical core classifier travels with
 * the `open-sse` directory entry, and the consumer plus its unchanged
 * dependencies are staged byte for byte.
 */
function stage(directory) {
  copyRequiredStandaloneSidecars(root, directory);
  for (const name of [...consumerClosure, core]) {
    const destination = path.join(directory, name);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(root, name), destination);
  }
  fs.mkdirSync(path.join(directory, "node_modules"));
  // Third-party code is unchanged. The actual rebuilt-artifact checkpoint
  // separately proves that its dependency closure is contained in the bundle.
  fs.symlinkSync(path.dirname(require.resolve("undici")), path.join(directory, "node_modules/undici"), "dir");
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
    // The shared facade the manifest copies as a sidecar must resolve its
    // relative re-export to the canonical core classifier inside the copy —
    // the shipped bundle relies on exactly that layout.
    const shared = await import("./src/shared/utils/ssrfGuard.js");
    assert.equal(shared.classifyHost("169.254.169.254"), "blocked");
    assert.equal(shared.classifyHost("example.com"), "public");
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

    // The classifier must reach the bundle through the packaging manifest:
    // the canonical core module rides with the `open-sse` directory entry and
    // the shared facade is copied explicitly as a standalone sidecar. If the
    // manifest stopped shipping either one, the copied bundle would lose it.
    const manifestEntries = new Map(packagingManifest.map((entry) => [entry.path, entry]));
    const shipsCore = manifestEntries.has(core) ||
      packagingManifest.some((entry) => entry.directory && core.startsWith(`${entry.path}/`));
    expect(shipsCore, "the manifest must ship the canonical SSRF classifier").toBe(true);
    expect(manifestEntries.get(facade)?.sidecar, "the shared guard facade must stay a sidecar").toBe(true);

    stage(directory);

    // The copy is the real source, byte for byte — a stub or a rewritten
    // guard would satisfy the policy checks without proving anything.
    for (const name of [facade, core, ...consumerClosure]) {
      expect(fs.readFileSync(path.join(directory, name))).toEqual(fs.readFileSync(path.join(root, name)));
    }

    const loaded = importGuard(directory);
    expect(loaded.error).toBeUndefined();
    expect(loaded.status, loaded.stderr).toBe(0);
    expect(loaded.stdout).toContain("guard import and literal policy checks passed");
  });

  it("fails a fresh process when the copied core classifier is removed", () => {
    const directory = fixture();
    stage(directory);

    // A fresh process must fail if the required helper is removed. This is not
    // satisfied by a cached source-module import or a guard stub.
    fs.unlinkSync(path.join(directory, core));
    const missing = importGuard(directory);
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain("ERR_MODULE_NOT_FOUND");
    expect(missing.stderr).toContain("ssrfGuard.js");
  });

  it("fails a fresh process when the manifest-copied guard facade is removed", () => {
    const directory = fixture();
    stage(directory);

    // The sidecar copy is load-bearing on its own: the facade the app
    // imports must be present in the bundle, not only in the repo.
    fs.unlinkSync(path.join(directory, facade));
    const missing = importGuard(directory);
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain("ERR_MODULE_NOT_FOUND");
    expect(missing.stderr).toContain("ssrfGuard.js");
  });

  it("refuses a missing guard helper before writing a partial CLI sidecar set", () => {
    const copied = [];
    const fsImpl = {
      existsSync: (file) => file !== path.join(root, facade),
      mkdirSync: () => {},
      copyFileSync: (_source, destination) => copied.push(destination),
    };
    expect(() => copyRequiredStandaloneSidecars(root, fixture(), fsImpl)).toThrow("ssrfGuard.js");
    expect(copied).toEqual([]);
  });
});
