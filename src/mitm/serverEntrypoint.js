/**
 * MITM server entrypoint resolution and trust checks.
 *
 * Module boundary: bare-Node CommonJS (`require`/`module.exports`), loadable
 * without a bundler or ESM loader. It reads the filesystem only (existsSync,
 * lstatSync, realpathSync). It launches nothing, writes nothing and never
 * imports `./manager`.
 *
 * Factory dependency contract for `createServerEntrypointResolver(options)`.
 * Every port is required: there are no defaults. Each is read when an operation
 * runs, never cached at factory time.
 *
 * - `fs`         node:fs-compatible sync API (existsSync, lstatSync,
 *                realpathSync).
 * - `path`       node:path-compatible (`join`, `relative`, `isAbsolute`).
 * - `managerDir` string: the directory of the owning manager (`__dirname`). Its
 *                `server.js` sibling is preferred, and it is that sibling's
 *                trusted root.
 * - `env`        `() => object`: the live environment, normally
 *                `() => process.env`. Reads NODE_ENV, MITM_SERVER_PATH and
 *                DURINDOOR_STANDALONE_ROOT.
 * - `cwd`        `() => string`: the live working directory, normally
 *                `() => process.cwd()`.
 *
 * The factory owns no mutable state. Filesystem errors from lstat and realpath
 * propagate unchanged.
 *
 * Returned operations (same signatures as the manager.js functions):
 *
 * - `assertSafeServerEntrypoint(candidate, { trustedRoot = null })` returns the
 *   realpath of `candidate`. It refuses a final component that is a symlink or
 *   not a regular file and, when `trustedRoot` is set, a realpath outside the
 *   realpath of that root. Without `trustedRoot` there is no containment check.
 * - `resolveBundledServerPath({ allowOverride })` returns the checked
 *   entrypoint. `allowOverride` defaults to NODE_ENV !== "production". Order:
 *   1. MITM_SERVER_PATH, when overrides are allowed and it is set (no root).
 *   2. `<managerDir>/server.js`, contained in `managerDir`.
 *   3. Production only: `<DURINDOOR_STANDALONE_ROOT>/src/mitm/server.js` for an
 *      absolute root, contained in that root. Otherwise it throws.
 *   4. Outside production: `<cwd>/src/mitm/server.js`, then
 *      `<cwd>/../src/mitm/server.js`. Otherwise it throws.
 */
"use strict";

const STANDALONE_ROOT_ENV = "DURINDOOR_STANDALONE_ROOT";

function createServerEntrypointResolver(options) {
  function assertSafeServerEntrypoint(candidate, { trustedRoot = null } = {}) {
    const { fs, path } = options;
    const stat = fs.lstatSync(candidate);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Unsafe MITM server entrypoint: ${candidate}`);
    const realCandidate = fs.realpathSync(candidate);
    if (trustedRoot) {
      const realRoot = fs.realpathSync(trustedRoot);
      const relative = path.relative(realRoot, realCandidate);
      if (relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new Error("Production MITM server entrypoint is outside the installed module directory");
      }
    }
    return realCandidate;
  }

  function resolveBundledServerPath({ allowOverride = options.env().NODE_ENV !== "production" } = {}) {
    const { fs, path, managerDir } = options;
    const env = options.env();
    if (allowOverride && env.MITM_SERVER_PATH) {
      return assertSafeServerEntrypoint(env.MITM_SERVER_PATH);
    }
    const sibling = path.join(managerDir, "server.js");
    if (fs.existsSync(sibling)) return assertSafeServerEntrypoint(sibling, { trustedRoot: managerDir });
    if (env.NODE_ENV === "production") {
      const standaloneRoot = env[STANDALONE_ROOT_ENV];
      if (standaloneRoot && path.isAbsolute(standaloneRoot)) {
        const candidate = path.join(standaloneRoot, "src", "mitm", "server.js");
        if (fs.existsSync(candidate)) {
          return assertSafeServerEntrypoint(candidate, { trustedRoot: standaloneRoot });
        }
      }
      throw new Error(`Trusted packaged MITM server entrypoint is missing: ${sibling}`);
    }
    const fromCwd = path.join(options.cwd(), "src", "mitm", "server.js");
    if (fs.existsSync(fromCwd)) return assertSafeServerEntrypoint(fromCwd);
    const fromNext = path.join(options.cwd(), "..", "src", "mitm", "server.js");
    if (fs.existsSync(fromNext)) return assertSafeServerEntrypoint(fromNext);
    throw new Error(`MITM server entrypoint not found under ${options.cwd()}`);
  }

  return { assertSafeServerEntrypoint, resolveBundledServerPath };
}

module.exports = { createServerEntrypointResolver };
