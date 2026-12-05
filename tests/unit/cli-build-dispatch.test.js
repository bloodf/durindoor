import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const nodeRequire = createRequire(import.meta.url);
const typeChecks = nodeRequire("../../src/shared/utils/typeChecks.cjs");

const builderSource = readFileSync(new URL("../../cli/scripts/build-cli.js", import.meta.url), "utf8");
const markerSource = readFileSync(new URL("../../cli/scripts/buildStageMarker.js", import.meta.url), "utf8");

const REPO = "/repo";
const CLI_DIR = "/repo/cli";
const CLI_APP_DIR = "/repo/cli/app";
const BUILD_HOME = "/repo/cli/.build-home";
const DIST_DIR = "/repo/.next-cli-build";
const MARKER_PATH = path.join(DIST_DIR, "durindoor-stage.json");
const APP_BUILDER = "/repo/scripts/build-app.mjs";
const APP_PACKAGE = path.join(REPO, "package.json");
const BUILD_ID = "build-abc123";
const DIRECTORY = Symbol("directory");

/**
 * Accepted CLI build dispatch contract (issue #1147).
 *
 * `cli/scripts/build-cli.js` never compiles the app itself. It dispatches the app
 * build to `scripts/build-app.mjs` through the active Node runtime
 * (`process.execPath`), never through a shell, and the dispatch is staged:
 *
 *   (no argument)  the legacy full build
 *   compile        next build --webpack only
 *   materialize    standalone dependency materialization
 *   package        CLI packaging steps, consuming the materialize artifact
 *
 * Every accepted stage dispatches the same builder script and only adds its own
 * `--stage=<stage>` argument. The dispatch options are fixed: `cwd` is the app
 * dir, `stdio` is `inherit`, and the environment replaces the parent's
 * HOME/USERPROFILE/APPDATA/LOCALAPPDATA with the private synthetic build HOME
 * while pinning NEXT_DIST_DIR/NEXT_TRACING_ROOT_MODE. Everything else of the
 * parent environment is inherited unchanged.
 *
 * The stages are ordered by ownership of the artifact:
 *
 *   compile/default  remove the stale dist dir, then spawn the builder
 *   materialize      consume the compile artifact untouched, then spawn it
 *   package          consume the materialize marker, remove it once it is
 *                    proven, and never spawn the builder at all
 *
 * A rejected invocation (unknown stage argument, missing build ID, a consumed
 * marker that does not match the current build, manifest drift outside the
 * compile stage) must fail closed: the builder is never spawned and nothing is
 * written. A builder failure is fatal and reported as exit code 1; no stage
 * falls back to another builder.
 */
const BASE_ENV = {
  PATH: "/usr/bin",
  RETAINED: "yes",
  DURINDOOR_BUILD_ID: BUILD_ID,
  HOME: "/old-home",
  USERPROFILE: "/old-profile",
  APPDATA: "/old-appdata",
  LOCALAPPDATA: "/old-local",
  NEXT_DIST_DIR: "old-dist",
  NEXT_TRACING_ROOT_MODE: "old-mode",
};

/**
 * The environment the builder is expected to see: the parent environment with
 * the private build HOME and the fixed dist/tracing values applied on top.
 *
 * @param {object} env Parent environment handed to the builder entrypoint.
 * @returns {object} Expected builder environment.
 */
function expectedBuilderEnv(env) {
  return {
    ...env,
    HOME: BUILD_HOME,
    USERPROFILE: BUILD_HOME,
    APPDATA: path.join(BUILD_HOME, "AppData", "Roaming"),
    LOCALAPPDATA: path.join(BUILD_HOME, "AppData", "Local"),
    NEXT_DIST_DIR: ".next-cli-build",
    NEXT_TRACING_ROOT_MODE: "workspace",
  };
}

/**
 * In-memory filesystem for the builder fixture. Only the calls the builder and
 * the stage marker actually make are implemented; every one of them is a spy so
 * the test can assert order, targets and options.
 *
 * @param {Error} stopBeforePackaging Sentinel thrown when the packaging step is reached.
 * @returns {{ fs: object, entries: Map<string, object> }} The mock and its backing store.
 */
function createFsMock(stopBeforePackaging) {
  const entries = new Map();
  const enoent = (file) => Object.assign(new Error(`ENOENT: no such file or directory, open '${file}'`), { code: "ENOENT" });
  const statOf = (file) => {
    const entry = entries.get(file);
    if (!entry) throw enoent(file);
    return {
      isFile: () => entry.type === "file",
      isDirectory: () => entry.type === "dir",
      isSymbolicLink: () => false,
    };
  };
  const fs = {
    existsSync: vi.fn((file) => {
      // The packaging step is out of scope here: stop the run at its first
      // filesystem probe so no real packaging work is ever reached.
      if (file === CLI_APP_DIR) throw stopBeforePackaging;
      return entries.has(file);
    }),
    readFileSync: vi.fn((file) => {
      const entry = entries.get(file);
      if (!entry || entry.type !== "file") throw enoent(file);
      return entry.data;
    }),
    writeFileSync: vi.fn((file, data) => { entries.set(file, { type: "file", data }); }),
    mkdirSync: vi.fn((dir) => { entries.set(dir, { type: "dir" }); }),
    rmSync: vi.fn((file) => { entries.delete(file); }),
    statSync: vi.fn(statOf),
    lstatSync: vi.fn(statOf),
    realpathSync: vi.fn((file) => file),
    readdirSync: vi.fn((dir) => {
      const names = new Set();
      for (const key of entries.keys()) {
        if (path.dirname(key) === dir) names.add(path.basename(key));
      }
      return [...names];
    }),
    copyFileSync: vi.fn((from, to) => { entries.set(to, entries.get(from)); }),
    renameSync: vi.fn((from, to) => { entries.set(to, entries.get(from)); entries.delete(from); }),
  };
  return { fs, entries };
}

/**
 * Run `cli/scripts/build-cli.js` against a mocked filesystem and a mocked
 * child process. The real stage marker module runs inside the same sandbox, so
 * the argv grammar, the build ID grammar and the marker contract are the
 * production ones; only the filesystem and the spawned builder are mocked.
 *
 * @param {object} [options] Fixture options.
 * @param {string[]} [options.argv] Stage arguments handed to the entrypoint.
 * @param {boolean} [options.failBuild] Whether the builder fails.
 * @param {object} [options.env] Environment overrides; `undefined` removes a key.
 * @param {string} [options.appVersion] Version of the app manifest.
 * @param {string} [options.cliVersion] Version of the CLI manifest.
 * @param {object|null} [options.marker] Marker to publish before the run.
 * @returns {object} The run context.
 */
function createHarness(options = {}) {
  const {
    argv = [],
    failBuild = false,
    env: envOverrides = {},
    appVersion = "0.0.0",
    cliVersion = "1.2.3",
    marker = null,
  } = options;

  const stopBeforePackaging = new Error("stop before packaging");
  const exit = new Error("process exited");
  const { fs, entries } = createFsMock(stopBeforePackaging);

  const files = {
    [APP_PACKAGE]: JSON.stringify({ version: appVersion, private: true }),
    [path.join(CLI_DIR, "package.json")]: JSON.stringify({ version: cliVersion }),
    [path.join(CLI_DIR, "pnpm-lock.yaml")]: "cli lockfile",
    [path.join(REPO, "next.config.mjs")]: "export default {};",
    [path.join(REPO, "pnpm-lock.yaml")]: "root lockfile",
    [path.join(REPO, "scripts", "packaging-manifest.json")]: JSON.stringify({ files: [] }),
    [path.join(REPO, "node_modules", "next", "package.json")]: JSON.stringify({ version: "16.0.0" }),
    // A leftover dist dir: compile and the default build remove it before they
    // spawn the builder.
    [DIST_DIR]: DIRECTORY,
  };
  for (const [file, contents] of Object.entries(files)) {
    entries.set(file, contents === DIRECTORY ? { type: "dir" } : { type: "file", data: contents });
  }

  const child = {
    execSync: vi.fn(() => { throw new Error("shell dispatcher must not be used"); }),
    execFileSync: vi.fn(() => { if (failBuild) throw new Error("builder failed"); }),
  };
  const consoleMock = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };

  const env = { ...BASE_ENV };
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) delete env[key]; else env[key] = value;
  }

  const processMock = {
    argv: ["/runtime/node", path.join(CLI_DIR, "scripts", "build-cli.js"), ...argv],
    env,
    execPath: "/runtime/node",
    version: "v24.22.3",
    platform: "linux",
    arch: "x64",
    pid: 4242,
    exit: vi.fn(() => { throw exit; }),
  };

  const modules = {
    fs,
    path,
    crypto,
    child_process: child,
    "../../src/shared/utils/typeChecks.cjs": typeChecks,
    "./cliBuildPaths": { resolveCliAppDir: () => CLI_APP_DIR },
    "./standaloneSidecars": { copyRequiredStandaloneSidecars: vi.fn() },
  };
  const sandboxRequire = (name) => {
    if (name in modules) return modules[name];
    throw new Error(`Unexpected require: ${name}`);
  };
  sandboxRequire.resolve = (name) => {
    if (name === "next/package.json") return path.join(REPO, "node_modules", "next", "package.json");
    throw new Error(`Unexpected require.resolve: ${name}`);
  };

  // The real stage marker runs in the sandbox, so it sees the mocked filesystem
  // and the mocked process, but keeps its production grammar and contract.
  const markerModule = { exports: {} };
  vm.runInNewContext(markerSource, {
    require: sandboxRequire,
    module: markerModule,
    exports: markerModule.exports,
    process: processMock,
    console: consoleMock,
    __dirname: path.join(CLI_DIR, "scripts"),
  });
  modules["./buildStageMarker"] = markerModule.exports;

  if (marker) {
    const markerBuildId = marker.buildId ?? BUILD_ID;
    const fingerprint = markerModule.exports.computeInputFingerprint(REPO);
    const record = markerModule.exports.createMarker(
      marker.stage,
      markerBuildId,
      fingerprint,
      marker.standaloneRel ?? "standalone",
      "/origin/cwd",
    );
    entries.set(MARKER_PATH, { type: "file", data: `${JSON.stringify(record, null, 2)}\n` });
    // Artifacts a consuming stage proves before it writes anything.
    const artifacts = {
      [path.join(DIST_DIR, "BUILD_ID")]: BUILD_ID,
      [path.join(DIST_DIR, "required-server-files.json")]: "{}",
      [path.join(DIST_DIR, "static")]: DIRECTORY,
      [path.join(DIST_DIR, "standalone")]: DIRECTORY,
      [path.join(DIST_DIR, "standalone", "server.js")]: "server",
      // The materialized tree keeps the fixed dist dir name inside the
      // standalone output.
      [path.join(DIST_DIR, "standalone", ".next-cli-build", "static")]: DIRECTORY,
      [path.join(DIST_DIR, "standalone", "open-sse")]: DIRECTORY,
      [path.join(DIST_DIR, "standalone", "node_modules", "sql.js", "dist", "sql-wasm.wasm")]: "wasm",
    };
    for (const [file, contents] of Object.entries(artifacts)) {
      entries.set(file, contents === DIRECTORY ? { type: "dir" } : { type: "file", data: contents });
    }
  }

  const module = { exports: {} };
  sandboxRequire.main = module;

  let stopped;
  try {
    vm.runInNewContext(builderSource, {
      require: sandboxRequire,
      module,
      exports: module.exports,
      process: processMock,
      console: consoleMock,
      __dirname: path.join(CLI_DIR, "scripts"),
    });
  } catch (error) { stopped = error; }

  return { fs, child, process: processMock, console: consoleMock, env, stopped, stopBeforePackaging, exit };
}

describe("CLI app build dispatch", () => {
  it("dispatches the default full build to the app builder under the private build HOME", () => {
    const run = createHarness();
    expect(run.child.execSync).not.toHaveBeenCalled();
    expect(run.child.execFileSync).toHaveBeenCalledExactlyOnceWith(
      "/runtime/node",
      [APP_BUILDER],
      { stdio: "inherit", cwd: REPO, env: expectedBuilderEnv(run.env) },
    );
    expect(run.fs.mkdirSync).toHaveBeenCalledWith(BUILD_HOME, { recursive: true });
    expect(run.fs.mkdirSync).toHaveBeenCalledWith(path.join(BUILD_HOME, "AppData", "Roaming"), { recursive: true });
    expect(run.fs.mkdirSync).toHaveBeenCalledWith(path.join(BUILD_HOME, "AppData", "Local"), { recursive: true });
    expect(run.fs.writeFileSync).toHaveBeenCalledExactlyOnceWith(
      APP_PACKAGE,
      `${JSON.stringify({ version: "1.2.3", private: true }, null, 2)}\n`,
    );
    expect(run.fs.rmSync).toHaveBeenCalledExactlyOnceWith(DIST_DIR, { recursive: true, force: true });
    expect(run.fs.rmSync.mock.invocationCallOrder[0]).toBeLessThan(run.child.execFileSync.mock.invocationCallOrder[0]);
    expect(run.process.exit).not.toHaveBeenCalled();
    expect(run.stopped).toBe(run.stopBeforePackaging);
  });

  it("propagates a builder failure to exit 1 instead of packaging", () => {
    const run = createHarness({ failBuild: true });
    expect(run.child.execFileSync).toHaveBeenCalledExactlyOnceWith(
      "/runtime/node",
      [APP_BUILDER],
      { stdio: "inherit", cwd: REPO, env: expectedBuilderEnv(run.env) },
    );
    expect(run.console.error).toHaveBeenCalledWith("❌ Next.js build failed");
    expect(run.process.exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(run.stopped).toBe(run.exit);
  });

  it("dispatches the compile stage with its stage argument and clears the stale dist dir first", () => {
    const run = createHarness({ argv: ["--stage=compile"] });
    expect(run.child.execSync).not.toHaveBeenCalled();
    expect(run.child.execFileSync).toHaveBeenCalledExactlyOnceWith(
      "/runtime/node",
      [APP_BUILDER, "--stage=compile"],
      { stdio: "inherit", cwd: REPO, env: expectedBuilderEnv(run.env) },
    );
    expect(run.fs.rmSync).toHaveBeenCalledExactlyOnceWith(DIST_DIR, { recursive: true, force: true });
    expect(run.fs.rmSync.mock.invocationCallOrder[0]).toBeLessThan(run.child.execFileSync.mock.invocationCallOrder[0]);
    // Only compile may sync the manifest.
    expect(run.fs.writeFileSync).toHaveBeenCalledExactlyOnceWith(
      APP_PACKAGE,
      `${JSON.stringify({ version: "1.2.3", private: true }, null, 2)}\n`,
    );
    expect(run.process.exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(run.stopped).toBe(run.exit);
  });

  it("dispatches the materialize stage without destroying the artifact it consumes", () => {
    const run = createHarness({
      argv: ["--stage=materialize"],
      appVersion: "1.2.3",
      cliVersion: "1.2.3",
      marker: { stage: "compile" },
    });
    expect(run.child.execFileSync).toHaveBeenCalledExactlyOnceWith(
      "/runtime/node",
      [APP_BUILDER, "--stage=materialize"],
      { stdio: "inherit", cwd: REPO, env: expectedBuilderEnv(run.env) },
    );
    // The compile artifact crosses the stage boundary untouched.
    expect(run.fs.rmSync).not.toHaveBeenCalled();
    // Later stages never rewrite a manifest.
    expect(run.fs.writeFileSync).not.toHaveBeenCalled();
    expect(run.process.exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(run.stopped).toBe(run.exit);
  });

  it("packages from the proven artifact without spawning the builder", () => {
    const run = createHarness({
      argv: ["--stage=package"],
      appVersion: "1.2.3",
      cliVersion: "1.2.3",
      marker: { stage: "materialize" },
    });
    expect(run.child.execSync).not.toHaveBeenCalled();
    expect(run.child.execFileSync).not.toHaveBeenCalled();
    // The marker is removed only after it was proven against the current build.
    expect(run.fs.rmSync).toHaveBeenCalledExactlyOnceWith(MARKER_PATH, { force: true });
    expect(run.fs.writeFileSync).not.toHaveBeenCalled();
    expect(run.process.exit).not.toHaveBeenCalled();
    expect(run.stopped).toBe(run.stopBeforePackaging);
  });

  it("rejects an unknown stage argument before it writes anything", () => {
    const run = createHarness({ argv: ["--stage=bogus"] });
    expect(run.console.error.mock.calls[0][0]).toContain("Invalid --stage value");
    expect(run.process.exit).toHaveBeenCalledExactlyOnceWith(2);
    expect(run.fs.mkdirSync).not.toHaveBeenCalled();
    expect(run.fs.writeFileSync).not.toHaveBeenCalled();
    expect(run.fs.rmSync).not.toHaveBeenCalled();
    expect(run.child.execFileSync).not.toHaveBeenCalled();
    expect(run.stopped).toBe(run.exit);
  });

  it("rejects a staged run without a build ID before it writes anything", () => {
    const run = createHarness({ argv: ["--stage=compile"], env: { DURINDOOR_BUILD_ID: undefined } });
    expect(run.console.error.mock.calls[0][0]).toContain("DURINDOOR_BUILD_ID");
    expect(run.process.exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(run.fs.mkdirSync).not.toHaveBeenCalled();
    expect(run.fs.writeFileSync).not.toHaveBeenCalled();
    expect(run.fs.rmSync).not.toHaveBeenCalled();
    expect(run.child.execFileSync).not.toHaveBeenCalled();
    expect(run.stopped).toBe(run.exit);
  });

  it("refuses to rebuild when the consumed marker does not match the current build", () => {
    const run = createHarness({
      argv: ["--stage=materialize"],
      appVersion: "1.2.3",
      cliVersion: "1.2.3",
      marker: { stage: "compile", buildId: "other-build" },
    });
    expect(run.console.error.mock.calls[0][0]).toContain("buildId");
    expect(run.process.exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(run.fs.mkdirSync).not.toHaveBeenCalled();
    expect(run.fs.writeFileSync).not.toHaveBeenCalled();
    expect(run.fs.rmSync).not.toHaveBeenCalled();
    expect(run.child.execFileSync).not.toHaveBeenCalled();
    expect(run.stopped).toBe(run.exit);
  });

  it("refuses to sync the manifest outside the compile stage", () => {
    const run = createHarness({
      argv: ["--stage=materialize"],
      appVersion: "0.0.0",
      cliVersion: "1.2.3",
      marker: { stage: "compile" },
    });
    expect(run.console.error.mock.calls[0][0]).toContain("only the compile stage may sync it");
    expect(run.process.exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(run.fs.writeFileSync).not.toHaveBeenCalled();
    expect(run.child.execFileSync).not.toHaveBeenCalled();
    expect(run.stopped).toBe(run.exit);
  });
});
