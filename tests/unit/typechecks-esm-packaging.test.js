/**
 * Runtime packaging ships the ESM type checks helper.
 *
 * The pure predicates live in `open-sse/utils/typeChecks.js`. The app-facing
 * `src/shared/utils/typeChecks.js` is only a compatibility re-export of that
 * module, and the core (`open-sse/config/runtimeConfig.js`) imports the pure
 * module directly — the core must never reach back into the app layer.
 *
 * The packaged layout is proven here at three levels:
 *   - byte: the shipped helper is the real ESM implementation, and the app
 *     layer re-exports it instead of carrying a second copy of the code;
 *   - resolve: the import specifier written in runtimeConfig.js resolves,
 *     through real Node ESM resolution, to the pure helper on disk;
 *   - runtime: a fresh Node process loads the staged package and exercises the
 *     predicates runtimeConfig depends on.
 *
 * No provider request, credential or network access is involved.
 */
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

const RUNTIME_CONFIG = "open-sse/config/runtimeConfig.js";
const PURE_HELPER = "open-sse/utils/typeChecks.js";
const COMPAT_HELPER = "src/shared/utils/typeChecks.js";
/** Every file the staged package needs to load runtimeConfig.js for real. */
const RUNTIME_CLOSURE = [
  RUNTIME_CONFIG,
  "open-sse/config/errorConfig.js",
  "open-sse/config/realtimeLimits.cjs",
  PURE_HELPER,
  COMPAT_HELPER,
];

const read = (relative) => readFileSync(path.join(ROOT, relative), "utf8");
const manifest = () => JSON.parse(read("scripts/packaging-manifest.json"));

/**
 * Manifest entries that ship a path: a file entry ships itself, a directory
 * entry ships everything below it.
 *
 * @param {Array<{path: string, directory?: boolean}>} entries
 * @param {string} relative
 * @returns {Array<{path: string, directory?: boolean}>}
 */
function coveringEntries(entries, relative) {
  return entries.filter((entry) => entry.path === relative
    || (entry.directory && relative.startsWith(`${entry.path}/`)));
}

/**
 * Real Node ESM resolution of a relative specifier, from the directory of the
 * module that writes it. This is the resolver the packaged runtime uses.
 *
 * @param {string} specifier
 * @param {string} importerDir
 * @returns {string} Absolute real path of the resolved module.
 */
function esmResolve(specifier, importerDir) {
  const run = spawnSync(process.execPath, [
    "--input-type=module",
    "-e",
    `process.stdout.write(import.meta.resolve(${JSON.stringify(specifier)}))`,
  ], { cwd: importerDir, encoding: "utf8", timeout: 30_000 });
  expect(run.status, run.stderr).toBe(0);
  return realpathSync(fileURLToPath(run.stdout));
}

const staged = [];
afterEach(() => {
  for (const directory of staged.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/**
 * Stage the packaged layout the standalone build copies: the core module with
 * its dependency closure plus the app compatibility module.
 *
 * @returns {string} Absolute path of the staged directory.
 */
function stagePackage() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "durindoor-typechecks-esm-"));
  staged.push(directory);
  for (const relative of RUNTIME_CLOSURE) {
    const destination = path.join(directory, relative);
    mkdirSync(path.dirname(destination), { recursive: true });
    copyFileSync(path.join(ROOT, relative), destination);
  }
  return directory;
}

/**
 * Load the staged package in a fresh Node process and exercise the predicates
 * the core depends on. A fresh process is required: a cached source-module
 * import would hide a package that cannot actually be loaded.
 *
 * @param {string} directory
 * @returns {{status: number|null, stdout: string, stderr: string}}
 */
function loadStagedPackage(directory) {
  const program = `
    import assert from "node:assert/strict";
    const config = await import("./open-sse/config/runtimeConfig.js");
    const pure = await import("./open-sse/utils/typeChecks.js");
    const compat = await import("./src/shared/utils/typeChecks.js");

    // The shipped predicates are live, not stubs.
    assert.equal(pure.isNumber(5), true);
    assert.equal(pure.isNumber(NaN), true);
    assert.equal(pure.isNumber("5"), false);
    assert.equal(pure.isString("x"), true);
    assert.equal(pure.isString(new String("x")), false);

    // The core consumes those same predicates.
    assert.deepEqual(config.resolveRetryEntry(5), { attempts: 5, delayMs: 2000 });
    assert.deepEqual(config.resolveRetryEntry("5"), { attempts: 0, delayMs: 2000 });
    const rules = config.DEFAULT_PROVIDER_SKIP_RULES;
    assert.equal(config.findMatchingSkipRule("antigravity", { status: 503, text: "CAPACITY" }, rules).action, "skip");
    assert.deepEqual(config.matchSkipRule("antigravity", { status: 503, text: "CAPACITY" }, rules), { action: "skip", sweep: true });
    // A non-string body never matches the "contains" rule: isString is live.
    assert.equal(config.findMatchingSkipRule("antigravity", { status: 503, text: 42 }, rules), null);

    // The app surface re-exports the very same module instance.
    assert.equal(compat.isNumber, pure.isNumber);
    assert.equal(compat.isString, pure.isString);
    console.log("staged ESM helper loaded and behaved");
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
    timeout: 30_000,
  });
}

describe("runtime packaging ships the ESM type checks helper", () => {
  it("runtimeConfig.js imports the pure open-sse helper, not the app layer", () => {
    const runtimeConfigSrc = read(RUNTIME_CONFIG);
    // The core imports the pure predicates from the open-sse layer.
    expect(runtimeConfigSrc).toMatch(/import\s*\{[^}]*\}\s*from\s*"\.\.\/utils\/typeChecks\.js"/);
    // The obsolete spelling pointed the core back into src/; it must not return.
    expect(runtimeConfigSrc).not.toMatch(/from\s*"[^"]*src\/shared\/utils\/typeChecks\.js"/);
  });

  it("resolves the runtimeConfig import specifier to the pure helper on disk", () => {
    const specifier = read(RUNTIME_CONFIG)
      .match(/import\s*\{[^}]*\}\s*from\s*"([^"]*typeChecks\.js)"/)?.[1];
    expect(specifier).toBe("../utils/typeChecks.js");

    const resolved = esmResolve(specifier, path.join(ROOT, "open-sse", "config"));
    expect(resolved).toBe(realpathSync(path.join(ROOT, PURE_HELPER)));
    expect(existsSync(resolved)).toBe(true);

    // The app compatibility module must resolve to that same pure helper, not
    // to a second copy of the implementation.
    const compatSpecifier = read(COMPAT_HELPER)
      .match(/export\s*\*\s*from\s*"([^"]*typeChecks\.js)"/)?.[1];
    expect(compatSpecifier).toBe("../../../open-sse/utils/typeChecks.js");
    expect(esmResolve(compatSpecifier, path.join(ROOT, "src", "shared", "utils")))
      .toBe(resolved);
  });

  it("ships the helper and the app compatibility module through the standalone manifest", () => {
    const entries = manifest();
    const paths = entries.map((entry) => entry.path);
    expect(paths).toContain(COMPAT_HELPER);

    // The pure helper ships as part of a copied directory, so the packaged
    // output carries the file the core actually imports.
    const covering = coveringEntries(entries, PURE_HELPER);
    expect(covering.length).toBeGreaterThan(0);
    expect(covering.some((entry) => entry.directory)).toBe(true);
    expect(coveringEntries(entries, COMPAT_HELPER).length).toBeGreaterThan(0);

    const dockerSrc = read("Dockerfile");
    expect(dockerSrc).toContain("COPY --from=builder /app/.next/standalone ./");
  });

  it("ships real ESM bytes for the helper and keeps the app layer a re-export", () => {
    const pure = read(PURE_HELPER);
    expect(pure).toContain("export function isNumber");
    expect(pure).toContain("export function isString");
    // A CommonJS helper cannot satisfy the ESM import in the packaged output.
    expect(pure).not.toContain("module.exports");
    expect(pure).not.toContain("require(");

    const compat = read(COMPAT_HELPER);
    expect(compat).toContain('export * from "../../../open-sse/utils/typeChecks.js"');
    // The app layer must not carry a second copy of the implementation.
    expect(compat).not.toContain("export function isNumber");
  });

  it("loads the staged package in a fresh Node process and exercises the predicates", () => {
    const directory = stagePackage();
    const loaded = loadStagedPackage(directory);
    expect(loaded.error).toBeUndefined();
    expect(loaded.status, loaded.stderr).toBe(0);
    expect(loaded.stdout).toContain("staged ESM helper loaded and behaved");
  });

  it("fails the staged package when the helper is missing", () => {
    const directory = stagePackage();
    // Not satisfied by a cached import or a stub: a fresh process must fail.
    unlinkSync(path.join(directory, PURE_HELPER));
    const missing = loadStagedPackage(directory);
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain("ERR_MODULE_NOT_FOUND");
    expect(missing.stderr).toContain("typeChecks.js");
  });
});
