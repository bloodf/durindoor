import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";

/**
 * Staged build contract (#1147), producer side.
 *
 * Every case here drives real behaviour: the marker helper against synthetic
 * temp trees, `cli/scripts/build-cli.js` in a vm with an inert mock child, and
 * `scripts/build-app.mjs` as a bounded subprocess against a stub `next` bin.
 * Nothing listens on a port, reaches the network, starts Docker or reads a
 * provider credential.
 */

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const marker = require("../../cli/scripts/buildStageMarker.js");

const DIST = ".next-cli-build";
const BUILD_ID = "src-0123456789abcdef0123456789abcdef";

const created = [];
function tempRoot(prefix) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  created.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of created) fs.rmSync(dir, { recursive: true, force: true });
});

function write(root, relative, contents) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
  return file;
}

/** Every file with the given name below a directory, sorted for a stable comparison. */
function findFiles(root, name) {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.name === name) found.push(file);
    }
  };
  walk(root);
  return found.sort();
}

/** Records argv/env, fabricates the compile output, and can fail on demand. */
const NEXT_STUB = `const fs = require("fs");
const path = require("path");
const record = process.env.STUB_NEXT_RECORD;
if (record) {
  fs.writeFileSync(record, JSON.stringify({
    argv: process.argv.slice(2),
    distDir: process.env.NEXT_DIST_DIR === undefined ? null : process.env.NEXT_DIST_DIR,
    tracingRootMode: process.env.NEXT_TRACING_ROOT_MODE === undefined ? null : process.env.NEXT_TRACING_ROOT_MODE,
    buildId: process.env.DURINDOOR_BUILD_ID === undefined ? null : process.env.DURINDOOR_BUILD_ID,
    isolatedHome: process.env.HOME === undefined ? null : process.env.HOME,
    dataDir: process.env.DATA_DIR === undefined ? null : process.env.DATA_DIR,
  }));
}
if (process.env.STUB_NEXT_FAIL === "1") process.exit(3);
const dist = path.join(process.cwd(), process.env.NEXT_DIST_DIR || ".next");
const standalone = process.env.STUB_STANDALONE_REL || "standalone";
fs.mkdirSync(path.join(dist, "static"), { recursive: true });
fs.writeFileSync(path.join(dist, "static", "chunk.js"), "// chunk\\n");
fs.writeFileSync(path.join(dist, "BUILD_ID"), process.env.DURINDOOR_BUILD_ID || "generated");
fs.writeFileSync(path.join(dist, "required-server-files.json"), JSON.stringify({ version: 1 }));
fs.mkdirSync(path.join(dist, standalone), { recursive: true });
fs.writeFileSync(path.join(dist, standalone, "server.js"), "// server\\n");
`;

const REAL_SOURCES = [
  "scripts/build-app.mjs",
  "scripts/build-environment.mjs",
  "scripts/lib/is-main-module.mjs",
  "cli/scripts/build-cli.js",
  "cli/scripts/buildStageMarker.js",
  "cli/scripts/cliBuildPaths.js",
  "cli/scripts/standaloneSidecars.js",
  "src/shared/utils/typeChecks.cjs",
  "open-sse/utils/typeChecks.cjs",
];

function makeRepo(options = {}) {
  const repo = tempRoot("dd-stage-repo-");
  write(repo, "package.json", JSON.stringify({
    name: "app",
    version: options.appVersion ?? "9.9.9",
    dependencies: { undici: "1.0.0" },
    optionalDependencies: {},
  }));
  write(repo, "pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  write(repo, "next.config.mjs", "export default {};\n");
  write(repo, "scripts/packaging-manifest.json", JSON.stringify([{ path: "open-sse", directory: true }]));
  write(repo, "cli/package.json", JSON.stringify({ name: "durindoor", version: options.cliVersion ?? "9.9.9" }));
  write(repo, "cli/pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  write(repo, "node_modules/next/package.json", JSON.stringify({ name: "next", version: options.nextVersion ?? "16.4.5" }));
  write(repo, "node_modules/next/dist/bin/next", NEXT_STUB);
  write(repo, "node_modules/undici/package.json", JSON.stringify({ name: "undici", version: "1.0.0", main: "index.js" }));
  write(repo, "node_modules/undici/index.js", "module.exports = {};\n");
  write(repo, "node_modules/sql.js/package.json", JSON.stringify({ name: "sql.js", version: "1.0.0", main: "index.js" }));
  write(repo, "node_modules/sql.js/index.js", "module.exports = {};\n");
  write(repo, "node_modules/sql.js/dist/sql-wasm.js", "// wasm loader\n");
  write(repo, "node_modules/sql.js/dist/sql-wasm.wasm", "wasm-bytes");
  write(repo, "open-sse/utils/proxyFetch.js", "module.exports = {};\n");
  for (const relative of REAL_SOURCES) {
    write(repo, relative, fs.readFileSync(path.join(ROOT, relative)));
  }
  return repo;
}

function makeDist(repo, options = {}) {
  const dist = path.join(repo, DIST);
  const standaloneRel = options.standaloneRel ?? "standalone";
  fs.mkdirSync(path.join(dist, "static"), { recursive: true });
  fs.writeFileSync(path.join(dist, "static", "chunk.js"), "// chunk\n");
  fs.writeFileSync(path.join(dist, "BUILD_ID"), options.buildId ?? BUILD_ID);
  fs.writeFileSync(path.join(dist, "required-server-files.json"), JSON.stringify({ version: 1 }));
  const standalone = path.join(dist, standaloneRel);
  fs.mkdirSync(standalone, { recursive: true });
  fs.writeFileSync(path.join(standalone, "server.js"), "// server\n");
  if (options.materialized) {
    fs.mkdirSync(path.join(standalone, DIST, "static"), { recursive: true });
    fs.mkdirSync(path.join(standalone, "open-sse"), { recursive: true });
    fs.mkdirSync(path.join(standalone, "node_modules", "sql.js", "dist"), { recursive: true });
    fs.writeFileSync(path.join(standalone, "node_modules", "sql.js", "dist", "sql-wasm.wasm"), "wasm-bytes");
  }
  return dist;
}

function writeMarker(dist, overrides = {}) {
  const value = {
    ...marker.createMarker(
      overrides.stage ?? "compile",
      overrides.buildId ?? BUILD_ID,
      overrides.inputFingerprint ?? marker.computeInputFingerprint(path.dirname(dist)),
      overrides.standaloneRel ?? "standalone",
      overrides.originCwd ?? path.dirname(dist)
    ),
    ...overrides.fields,
  };
  marker.writeMarker(marker.markerPathFor(dist), value);
  return value;
}

function readMarkerFile(dist) {
  return JSON.parse(fs.readFileSync(marker.markerPathFor(dist), "utf8"));
}

function runApp(repo, args, extraEnv = {}) {
  return spawnSync(process.execPath, [path.join(repo, "scripts", "build-app.mjs"), ...args], {
    cwd: repo,
    encoding: "utf8",
    timeout: 60_000,
    env: {
      PATH: process.env.PATH,
      HOME: path.join(repo, ".home"),
      TMPDIR: os.tmpdir(),
      NEXT_DIST_DIR: DIST,
      NEXT_TRACING_ROOT_MODE: "workspace",
      DURINDOOR_BUILD_ID: BUILD_ID,
      ...extraEnv,
    },
  });
}

/**
 * Split the production build script into the part that defines the copy
 * helpers and the part that runs as the build. The helpers are module local,
 * so only the production part can call one: a helper the production part
 * never names is out of reach of every stage.
 */
function splitBuildCliSource() {
  const source = fs.readFileSync(path.join(ROOT, "cli", "scripts", "build-cli.js"), "utf8");
  const boundary = source.indexOf("if (require.main === module) {");
  if (boundary === -1) throw new Error("build-cli.js no longer runs its build behind require.main");
  return { helpers: source.slice(0, boundary), production: source.slice(boundary) };
}

/**
 * Run cli/scripts/build-cli.js in a vm with an inert mock child. Execution stops
 * at packaging step 2, which is enough to prove what each stage did and did not
 * do before it.
 *
 * @param {string} repo Synthetic repository the build runs against.
 * @param {string[]} [argv] Arguments handed to the entrypoint.
 * @param {object} [options] Harness options.
 * @param {boolean} [options.stopAtCliApp] Stop at the step that cleans
 *   `cli/app` (default). Set to false to let the run continue into the copy
 *   step, which is where the production build copies its payload.
 */
function runCli(repo, argv = [], options = {}) {
  const cliDir = path.join(repo, "cli");
  const appDir = repo;
  const cliAppDir = path.join(cliDir, "app");
  const distDir = path.join(appDir, DIST);
  const markerPath = marker.markerPathFor(distDir);
  const stop = new Error("stop before packaging");
  const exit = new Error("process exited");
  const observed = {
    required: [],
    exits: [],
    errors: [],
    mkdirSync: [],
    rmSync: [],
    writeFileSync: [],
    execFileSync: [],
    markerAtStep2: null,
    markerAtFirstWrite: null,
  };
  const fsMock = Object.create(fs);
  fsMock.mkdirSync = vi.fn((...args) => {
    if (observed.markerAtFirstWrite === null) observed.markerAtFirstWrite = fs.existsSync(markerPath);
    observed.mkdirSync.push(args);
    return fs.mkdirSync(...args);
  });
  fsMock.rmSync = vi.fn((...args) => {
    if (observed.markerAtFirstWrite === null) observed.markerAtFirstWrite = fs.existsSync(markerPath);
    observed.rmSync.push(args);
    return fs.rmSync(...args);
  });
  fsMock.writeFileSync = vi.fn((...args) => {
    if (observed.markerAtFirstWrite === null) observed.markerAtFirstWrite = fs.existsSync(markerPath);
    observed.writeFileSync.push(args);
    return fs.writeFileSync(...args);
  });
  fsMock.existsSync = vi.fn((file) => {
    if (String(file) === cliAppDir) {
      observed.markerAtStep2 = fs.existsSync(markerPath);
      if (options.stopAtCliApp !== false) throw stop;
    }
    return fs.existsSync(file);
  });
  const child = {
    execSync: vi.fn(() => { throw new Error("redundant npm build dispatcher"); }),
    execFileSync: vi.fn((...args) => { observed.execFileSync.push(args); }),
  };
  const cliModule = { exports: {} };
  const requireMock = Object.assign((name) => {
    observed.required.push(name);
    if (name === "fs") return fsMock;
    if (name === "path") return path;
    if (name === "child_process") return child;
    if (name === "./cliBuildPaths") return { resolveCliAppDir: () => cliAppDir };
    if (name === "./standaloneSidecars") return { copyRequiredStandaloneSidecars: () => [] };
    if (name === "./buildStageMarker") return marker;
    throw new Error(`Unexpected require: ${name}`);
  }, { main: cliModule });
  const processMock = {
    execPath: process.execPath,
    version: process.version,
    argv: ["node", "build-cli.js", ...argv],
    env: { ...process.env, DURINDOOR_BUILD_ID: BUILD_ID },
    exit: vi.fn((code) => { observed.exits.push(code); throw exit; }),
  };
  let stopped;
  try {
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, "cli", "scripts", "build-cli.js"), "utf8"), {
      require: requireMock,
      module: cliModule,
      __dirname: path.join(cliDir, "scripts"),
      process: processMock,
      console: { log: vi.fn(), error: vi.fn((...args) => { observed.errors.push(args.join(" ")); }) },
    });
  } catch (error) {
    stopped = error;
  }
  return { observed, stopped, stop, exit, distDir, markerPath, cliAppDir, appDir, cliDir, child };
}

describe("stage argv is rejected before any write", () => {
  const rejected = [
    ["--stage=bogus"],
    ["--stage"],
    ["--stage="],
    ["--stage=COMPILE"],
    ["compile"],
    ["--unknown"],
    ["--stage=compile", "--stage=materialize"],
    ["--stage=compile", "extra"],
  ];

  it.each(rejected)("build-cli.js refuses %j with exit 2 and writes nothing", (argv) => {
    const repo = makeRepo();
    makeDist(repo);
    const run = runCli(repo, argv);
    expect(run.observed.exits).toEqual([2]);
    expect(run.observed.mkdirSync).toEqual([]);
    expect(run.observed.writeFileSync).toEqual([]);
    expect(run.observed.rmSync).toEqual([]);
    expect(run.observed.execFileSync).toEqual([]);
    expect(fs.existsSync(run.markerPath)).toBe(false);
  });

  it.each(rejected)("build-app.mjs refuses %j with exit 2 and writes nothing", (argv) => {
    const repo = makeRepo();
    const result = runApp(repo, argv);
    expect(result.status).toBe(2);
    expect(fs.existsSync(path.join(repo, DIST))).toBe(false);
  });

  it("build-app.mjs refuses the CLI-only package stage", () => {
    const repo = makeRepo();
    expect(runApp(repo, ["--stage=package"]).status).toBe(2);
    expect(fs.existsSync(path.join(repo, DIST))).toBe(false);
  });

  it("refuses a staged run without a content-derived build ID", () => {
    const repo = makeRepo();
    makeDist(repo);
    writeMarker(path.join(repo, DIST));
    const result = runApp(repo, ["--stage=materialize"], { DURINDOOR_BUILD_ID: undefined });
    expect(result.status).toBe(1);
    expect(fs.existsSync(marker.markerPathFor(path.join(repo, DIST)))).toBe(true);
  });

  it("refuses a build ID outside the existing grammar", () => {
    const repo = makeRepo();
    const result = runApp(repo, ["--stage=compile"], { DURINDOOR_BUILD_ID: "not valid!" });
    expect(result.status).toBe(1);
    expect(fs.existsSync(path.join(repo, DIST))).toBe(false);
  });

  it("refuses a staged run outside the fixed stage environment", () => {
    const repo = makeRepo();
    expect(runApp(repo, ["--stage=compile"], { NEXT_DIST_DIR: ".next" }).status).toBe(1);
    expect(runApp(repo, ["--stage=compile"], { NEXT_TRACING_ROOT_MODE: "project" }).status).toBe(1);
    expect(fs.existsSync(path.join(repo, DIST))).toBe(false);
  });
});

describe("the default build is unchanged", () => {
  it("build-cli.js spawns build-app.mjs with no extra argv and the existing child env", () => {
    const repo = makeRepo();
    makeDist(repo);
    const run = runCli(repo, []);
    expect(run.observed.exits).toEqual([]);
    expect(run.observed.required).not.toContain("./buildStageMarker");
    expect(run.observed.execFileSync).toHaveLength(1);
    const [command, args, options] = run.observed.execFileSync[0];
    expect(command).toBe(process.execPath);
    expect(args).toEqual([path.join(repo, "scripts", "build-app.mjs")]);
    expect(options.cwd).toBe(repo);
    expect(options.stdio).toBe("inherit");
    expect(options.env.NEXT_DIST_DIR).toBe(DIST);
    expect(options.env.NEXT_TRACING_ROOT_MODE).toBe("workspace");
    expect(options.env.HOME).toBe(path.join(repo, "cli", ".build-home"));
    expect(options.env.APPDATA).toBe(path.join(repo, "cli", ".build-home", "AppData", "Roaming"));
    expect(options.env.LOCALAPPDATA).toBe(path.join(repo, "cli", ".build-home", "AppData", "Local"));
    expect(run.observed.rmSync.map((args) => args[0])).toContain(path.join(repo, DIST));
    expect(run.stopped).toBe(run.stop);
  });

  it("build-app.mjs keeps next build argv, passes the env through and writes no marker", () => {
    const repo = makeRepo();
    const record = path.join(repo, "next-record.json");
    const result = runApp(repo, [], { STUB_NEXT_RECORD: record });
    expect(result.status).toBe(0);
    const seen = JSON.parse(fs.readFileSync(record, "utf8"));
    expect(seen.argv).toEqual(["build", "--webpack"]);
    expect(seen.distDir).toBe(DIST);
    expect(seen.tracingRootMode).toBe("workspace");
    expect(seen.buildId).toBe(BUILD_ID);
    // The isolated build environment still redirects HOME and DATA_DIR.
    expect(seen.isolatedHome).not.toBe(path.join(repo, ".home"));
    expect(seen.dataDir).toContain(seen.isolatedHome.slice(0, seen.isolatedHome.lastIndexOf("/")));
    expect(fs.existsSync(marker.markerPathFor(path.join(repo, DIST)))).toBe(false);
    expect(fs.existsSync(path.join(repo, DIST, "standalone", "open-sse"))).toBe(true);
  });

  it("keeps requiring build-cli.js inert", () => {
    const homeBefore = fs.existsSync(path.join(ROOT, "cli", ".build-home"));
    const distBefore = fs.existsSync(path.join(ROOT, DIST));
    const exported = require("../../cli/scripts/build-cli.js");
    // The copy helper the production build uses, plus the dependency-closure
    // helper the offline packaging tests use. Nothing else is exported.
    expect(Object.keys(exported)).toEqual(["copyRecursive", "copyRelativeDependencies"]);
    expect(exported.copyRecursive).toBeInstanceOf(Function);
    expect(exported.copyRelativeDependencies).toBeInstanceOf(Function);
    expect(fs.existsSync(path.join(ROOT, "cli", ".build-home"))).toBe(homeBefore);
    expect(fs.existsSync(path.join(ROOT, DIST))).toBe(distBefore);
  });

  it("keeps the dependency-closure helper out of the production build", () => {
    const { helpers, production } = splitBuildCliSource();
    // The closure helper is defined and exported for the offline packaging
    // tests, and the production build never names it or its internals.
    expect(helpers).toContain("function copyRelativeDependencies(");
    expect(helpers).toContain("module.exports = { copyRecursive, copyRelativeDependencies };");
    expect(production).not.toContain("copyRelativeDependencies");
    expect(production).not.toContain("copyModuleDependencies");
    expect(production).not.toContain("relativeImportSpecifiers");
    expect(production).not.toContain("resolveRelativeImport");
    expect(production).not.toContain("RELATIVE_IMPORT_PATTERN");
    expect(production).not.toContain("isInsideRoot");
    // The production build still copies through copyRecursive alone.
    expect(production).toContain("copyRecursive(");
  });

  it("copies the payload as it is and never runs the dependency closure", () => {
    const repo = makeRepo();
    // The payload imports a file outside the copied tree. Only the dependency
    // closure would pull that file into the package.
    write(repo, path.join(".next", "standalone", "server.js"), 'require("../shared/dep.js");\n');
    write(repo, path.join(".next", "shared", "dep.js"), "module.exports = 'dep';\n");
    // The runtime packages the build insists on, so the run reaches the
    // packaging steps instead of stopping at a missing dependency.
    for (const name of ["https-proxy-agent", "socks-proxy-agent", "jsonc-parser", "stream-json"]) {
      write(repo, path.join("node_modules", name, "package.json"), JSON.stringify({ name, version: "1.0.0", main: "index.js" }));
      write(repo, path.join("node_modules", name, "index.js"), "module.exports = {};\n");
    }

    const run = runCli(repo, [], { stopAtCliApp: false });

    // The payload was copied byte for byte, the way copyRecursive copies.
    expect(fs.readFileSync(path.join(repo, "cli", "app", "server.js"), "utf8")).toBe('require("../shared/dep.js");\n');
    // The dependency the payload leaves behind never entered the package.
    expect(findFiles(repo, "dep.js")).toEqual([path.join(repo, ".next", "shared", "dep.js")]);
    // The run reached the packaging steps: this harness has no MITM builder.
    expect(run.observed.errors).toEqual(["❌ MITM build failed"]);
    expect(run.observed.exits).toEqual([1]);
  });

  it("keeps the staged paths out of the copy step", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    writeMarker(dist, { stage: "compile" });
    const run = runCli(repo, ["--stage=materialize"]);
    expect(run.observed.exits).toEqual([0]);
    expect(fs.existsSync(path.join(repo, "cli", "app"))).toBe(false);
  });

  it("keeps importing build-app.mjs inert", async () => {
    const before = fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith("durindoor-build-")).sort();
    const appModule = await import("../../scripts/build-app.mjs");
    expect(appModule.materializeStandaloneDependencies).toBeInstanceOf(Function);
    const after = fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith("durindoor-build-")).sort();
    expect(after).toEqual(before);
  });
});

describe("input fingerprint", () => {
  it("is a bounded, deterministic hash of the declared inputs", () => {
    const repo = makeRepo();
    const first = marker.computeInputFingerprint(repo);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(marker.computeInputFingerprint(repo)).toBe(first);
    expect(marker.FINGERPRINT_FILES).toEqual([
      "cli/package.json",
      "cli/pnpm-lock.yaml",
      "next.config.mjs",
      "package.json",
      "pnpm-lock.yaml",
      "scripts/packaging-manifest.json",
    ]);
  });

  it.each([
    ["package.json", '{"name":"app","version":"9.9.9","dependencies":{}}'],
    ["pnpm-lock.yaml", "lockfileVersion: '9.1'\n"],
    ["cli/package.json", '{"name":"durindoor","version":"9.9.8"}'],
    ["cli/pnpm-lock.yaml", "lockfileVersion: '9.1'\n"],
    ["next.config.mjs", "export default { output: 'standalone' };\n"],
    ["scripts/packaging-manifest.json", "[]"],
  ])("changes when %s changes", (relative, contents) => {
    const repo = makeRepo();
    const before = marker.computeInputFingerprint(repo);
    write(repo, relative, contents);
    expect(marker.computeInputFingerprint(repo)).not.toBe(before);
  });

  it("changes with the resolved Next version", () => {
    const repo = makeRepo();
    const before = marker.computeInputFingerprint(repo);
    write(repo, "node_modules/next/package.json", JSON.stringify({ name: "next", version: "16.4.6" }));
    expect(marker.computeInputFingerprint(repo)).not.toBe(before);
  });

  it("ignores files outside the declared list", () => {
    const repo = makeRepo();
    const before = marker.computeInputFingerprint(repo);
    write(repo, "src/app/page.js", "export default function Page() {}\n");
    write(repo, "open-sse/services/thing.js", "module.exports = {};\n");
    expect(marker.computeInputFingerprint(repo)).toBe(before);
  });

  it("fails closed when a declared input is missing", () => {
    const repo = makeRepo();
    fs.rmSync(path.join(repo, "cli", "pnpm-lock.yaml"));
    expect(() => marker.computeInputFingerprint(repo)).toThrow(/cli\/pnpm-lock\.yaml|Cannot read fingerprint input/);
  });
});

describe("marker schema", () => {
  it("records exactly the contracted key set", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    writeMarker(dist);
    const written = readMarkerFile(dist);
    expect(Object.keys(written).sort()).toEqual([
      "buildId",
      "distDir",
      "inputFingerprint",
      "nodeVersion",
      "originCwd",
      "schema",
      "stage",
      "standaloneRel",
      "tracingRootMode",
    ]);
    expect(written.schema).toBe(1);
    expect(written.distDir).toBe(DIST);
    expect(written.tracingRootMode).toBe("workspace");
    expect(written.nodeVersion).toBe(process.version);
  });

  it("writes through a private temp file and leaves none behind", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    writeMarker(dist);
    expect(fs.readdirSync(dist).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    expect(marker.readStageMarker(marker.markerPathFor(dist)).stage).toBe("compile");
  });

  it.each([
    ["not json at all", "not json"],
    ["a JSON array", "[]"],
    ["a JSON null", "null"],
    ["a JSON string", '"compile"'],
    ["an extra key", null, { extra: "value" }],
    ["a missing key", null, { originCwd: undefined }],
    ["a wrong schema", null, { schema: 2 }],
    ["a non-string stage", null, { stage: 7 }],
    ["an unknown stage", null, { stage: "package" }],
    ["a bad buildId", null, { buildId: "not valid!" }],
    ["a bad fingerprint", null, { inputFingerprint: "zz" }],
    ["a non-string nodeVersion", null, { nodeVersion: 24 }],
  ])("rejects %s", (_label, raw, overrides) => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    const file = marker.markerPathFor(dist);
    const value = { ...marker.createMarker("compile", BUILD_ID, "a".repeat(64), "standalone", repo), ...overrides };
    for (const key of Object.keys(value)) if (value[key] === undefined) delete value[key];
    fs.writeFileSync(file, raw ?? JSON.stringify(value));
    expect(() => marker.readStageMarker(file)).toThrow();
  });

  it("rejects a symlinked marker", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    const real = path.join(repo, "elsewhere.json");
    writeMarker(dist);
    fs.copyFileSync(marker.markerPathFor(dist), real);
    fs.rmSync(marker.markerPathFor(dist));
    fs.symlinkSync(real, marker.markerPathFor(dist));
    expect(() => marker.readStageMarker(marker.markerPathFor(dist))).toThrow(/not a symlink/);
  });

  it("rejects a directory in place of the marker", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    fs.mkdirSync(marker.markerPathFor(dist));
    expect(() => marker.readStageMarker(marker.markerPathFor(dist))).toThrow(/regular file/);
  });

  it("rejects a missing marker", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    expect(() => marker.readStageMarker(marker.markerPathFor(dist))).toThrow(/missing/);
  });
});

describe("standaloneRel is confined to the dist dir", () => {
  it.each([
    ["an absolute path", "/etc"],
    ["a parent traversal", "../outside"],
    ["an embedded traversal", "standalone/../../outside"],
    ["a backslash separator", "standalone\\app"],
    ["an empty segment", "standalone//app"],
    ["a dot segment", "./standalone"],
    ["an empty value", ""],
    ["a non-string", 7],
  ])("rejects %s", (_label, standaloneRel) => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    expect(() => marker.assertStandaloneRel(standaloneRel, dist)).toThrow();
  });

  it("accepts a nested standalone directory", () => {
    const repo = makeRepo();
    const dist = makeDist(repo, { standaloneRel: path.join("standalone", "durindoor") });
    expect(marker.assertStandaloneRel("standalone/durindoor", dist)).toBe(
      fs.realpathSync(path.join(dist, "standalone", "durindoor"))
    );
  });

  it("rejects a symlink that escapes the dist dir", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    const outside = path.join(repo, "outside");
    fs.mkdirSync(outside, { recursive: true });
    fs.symlinkSync(outside, path.join(dist, "escape"), "dir");
    expect(() => marker.assertStandaloneRel("escape", dist)).toThrow(/resolves outside/);
  });
});

describe("required artifacts", () => {
  it.each([
    ["BUILD_ID", "BUILD_ID"],
    ["required-server-files.json", "required-server-files.json"],
    ["static", "static"],
    ["standalone server.js", path.join("standalone", "server.js")],
  ])("refuses a compile artifact without %s", (_label, relative) => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    fs.rmSync(path.join(dist, relative), { recursive: true, force: true });
    expect(() => marker.assertCompileArtifacts(dist, "standalone")).toThrow(/missing/);
  });

  it.each([
    ["standalone static", path.join("standalone", DIST, "static")],
    ["standalone open-sse", path.join("standalone", "open-sse")],
    ["standalone sql.js wasm", path.join("standalone", "node_modules", "sql.js", "dist", "sql-wasm.wasm")],
  ])("refuses a materialized artifact without %s", (_label, relative) => {
    const repo = makeRepo();
    const dist = makeDist(repo, { materialized: true });
    fs.rmSync(path.join(dist, relative), { recursive: true, force: true });
    expect(() => marker.assertMaterializedArtifacts(dist, "standalone")).toThrow(/missing/);
  });

  it("refuses a dist BUILD_ID that differs from the caller's build ID", () => {
    const repo = makeRepo();
    const dist = makeDist(repo, { buildId: "src-different" });
    expect(() => marker.assertDistBuildId(dist, BUILD_ID)).toThrow(/BUILD_ID mismatch/);
  });
});

describe("a consuming stage validates before it writes", () => {
  const expected = (repo) => ({
    buildId: BUILD_ID,
    inputFingerprint: marker.computeInputFingerprint(repo),
    nodeVersion: process.version,
    distDir: DIST,
    tracingRootMode: "workspace",
  });

  it("accepts the exact predecessor chain", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    writeMarker(dist, { stage: "compile" });
    expect(marker.validateConsumedStage(dist, "materialize", expected(repo)).stage).toBe("compile");

    const packaged = makeDist(repo, { materialized: true });
    writeMarker(packaged, { stage: "materialize" });
    expect(marker.validateConsumedStage(packaged, "package", expected(repo)).stage).toBe("materialize");
  });

  it.each([
    ["materialize against a materialize marker", "materialize", "materialize"],
    ["package against a compile marker", "package", "compile"],
  ])("refuses %s", (_label, stage, recorded) => {
    const repo = makeRepo();
    const dist = makeDist(repo, { materialized: true });
    writeMarker(dist, { stage: recorded });
    expect(() => marker.validateConsumedStage(dist, stage, expected(repo))).toThrow(/requires a/);
  });

  it.each([
    ["buildId", { buildId: "src-ffffffffffffffffffffffffffffffff" }],
    ["inputFingerprint", { inputFingerprint: "b".repeat(64) }],
    ["nodeVersion", { nodeVersion: "v0.0.0" }],
    ["distDir", { distDir: ".next" }],
    ["tracingRootMode", { tracingRootMode: "project" }],
  ])("refuses a %s mismatch", (_label, overrides) => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    writeMarker(dist, { ...overrides, fields: { ...overrides } });
    expect(() => marker.validateConsumedStage(dist, "materialize", expected(repo))).toThrow();
  });

  it("refuses a current fingerprint that no longer matches the marker", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    writeMarker(dist);
    write(repo, "cli/pnpm-lock.yaml", "lockfileVersion: '9.9'\n");
    expect(() => marker.validateConsumedStage(dist, "materialize", expected(repo))).toThrow(/inputFingerprint/);
  });

  it("refuses a dist BUILD_ID that no longer matches the marker", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    writeMarker(dist);
    fs.writeFileSync(path.join(dist, "BUILD_ID"), "src-elsewhere");
    expect(() => marker.validateConsumedStage(dist, "materialize", expected(repo))).toThrow(/BUILD_ID mismatch/);
  });

  it("refuses package when the materialized artifacts are missing", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    writeMarker(dist, { stage: "materialize" });
    expect(() => marker.validateConsumedStage(dist, "package", expected(repo))).toThrow(/missing/);
  });

  it("never compares originCwd", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    writeMarker(dist, { originCwd: path.join(repo, "somewhere", "else", "entirely") });
    expect(marker.validateConsumedStage(dist, "materialize", expected(repo)).stage).toBe("compile");
  });

  it("leaves an invalid marker and its inputs in place", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    writeMarker(dist, { inputFingerprint: "c".repeat(64) });
    const before = fs.readdirSync(dist).sort();
    expect(() => marker.validateConsumedStage(dist, "materialize", expected(repo))).toThrow();
    expect(fs.readdirSync(dist).sort()).toEqual(before);
    expect(fs.existsSync(marker.markerPathFor(dist))).toBe(true);
  });
});

describe("build-app.mjs stage lifecycle", () => {
  it("compiles, proves its own output and records a compile marker last", () => {
    const repo = makeRepo();
    const record = path.join(repo, "next-record.json");
    const result = runApp(repo, ["--stage=compile"], { STUB_NEXT_RECORD: record });
    expect(result.status).toBe(0);
    expect(JSON.parse(fs.readFileSync(record, "utf8")).argv).toEqual(["build", "--webpack"]);
    const written = readMarkerFile(path.join(repo, DIST));
    expect(written.stage).toBe("compile");
    expect(written.buildId).toBe(BUILD_ID);
    expect(written.originCwd).toBe(repo);
    expect(written.standaloneRel).toBe("standalone");
    expect(written.inputFingerprint).toBe(marker.computeInputFingerprint(repo));
    // Compile stops before materialization.
    expect(fs.existsSync(path.join(repo, DIST, "standalone", "open-sse"))).toBe(false);
  });

  it("records a nested standalone directory", () => {
    const repo = makeRepo();
    const result = runApp(repo, ["--stage=compile"], { STUB_STANDALONE_REL: path.join("standalone", "source") });
    expect(result.status).toBe(0);
    expect(readMarkerFile(path.join(repo, DIST)).standaloneRel).toBe("standalone/source");
  });

  it("leaves no marker when the compile child fails", () => {
    const repo = makeRepo();
    expect(runApp(repo, ["--stage=compile"], { STUB_NEXT_FAIL: "1" }).status).toBe(3);
    expect(fs.existsSync(marker.markerPathFor(path.join(repo, DIST)))).toBe(false);
  });

  it("materializes a valid compile artifact and rewrites the marker", () => {
    const repo = makeRepo();
    expect(runApp(repo, ["--stage=compile"]).status).toBe(0);
    const compileMarker = readMarkerFile(path.join(repo, DIST));
    const result = runApp(repo, ["--stage=materialize"]);
    expect(result.status).toBe(0);
    const written = readMarkerFile(path.join(repo, DIST));
    expect(written.stage).toBe("materialize");
    expect(written.inputFingerprint).toBe(compileMarker.inputFingerprint);
    expect(written.standaloneRel).toBe(compileMarker.standaloneRel);
    expect(fs.existsSync(path.join(repo, DIST, "standalone", "open-sse"))).toBe(true);
    expect(fs.existsSync(path.join(repo, DIST, "standalone", "node_modules", "sql.js", "dist", "sql-wasm.wasm"))).toBe(true);
  });

  it("never spawns next build during materialize", () => {
    const repo = makeRepo();
    expect(runApp(repo, ["--stage=compile"]).status).toBe(0);
    const record = path.join(repo, "next-record.json");
    expect(runApp(repo, ["--stage=materialize"], { STUB_NEXT_RECORD: record }).status).toBe(0);
    expect(fs.existsSync(record)).toBe(false);
  });

  it("refuses materialize without a compile marker", () => {
    const repo = makeRepo();
    makeDist(repo);
    expect(runApp(repo, ["--stage=materialize"]).status).toBe(1);
    expect(fs.existsSync(marker.markerPathFor(path.join(repo, DIST)))).toBe(false);
  });

  it("refuses a repeated materialize", () => {
    const repo = makeRepo();
    expect(runApp(repo, ["--stage=compile"]).status).toBe(0);
    expect(runApp(repo, ["--stage=materialize"]).status).toBe(0);
    const result = runApp(repo, ["--stage=materialize"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/requires a compile marker/);
  });

  it("invalidates the marker when materialization fails", () => {
    const repo = makeRepo();
    expect(runApp(repo, ["--stage=compile"]).status).toBe(0);
    expect(fs.existsSync(marker.markerPathFor(path.join(repo, DIST)))).toBe(true);
    // A file where materialization needs a directory. Deleting open-sse would
    // instead crash the stage helper, which loads its predicates from there.
    write(repo, path.join(DIST, "standalone", DIST), "not a directory");
    const result = runApp(repo, ["--stage=materialize"]);
    expect(result.status).toBe(1);
    expect(fs.existsSync(marker.markerPathFor(path.join(repo, DIST)))).toBe(false);
  });

  it("refuses a marker whose fingerprint no longer matches the tree", () => {
    const repo = makeRepo();
    expect(runApp(repo, ["--stage=compile"]).status).toBe(0);
    write(repo, "cli/pnpm-lock.yaml", "lockfileVersion: '9.9'\n");
    const result = runApp(repo, ["--stage=materialize"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/inputFingerprint/);
    expect(fs.existsSync(marker.markerPathFor(path.join(repo, DIST)))).toBe(true);
  });

  it("drops a stale marker before compiling over it", () => {
    const repo = makeRepo();
    makeDist(repo);
    writeMarker(path.join(repo, DIST), { inputFingerprint: "d".repeat(64) });
    expect(runApp(repo, ["--stage=compile"]).status).toBe(0);
    expect(readMarkerFile(path.join(repo, DIST)).inputFingerprint).toBe(marker.computeInputFingerprint(repo));
  });
});

describe("a compiled artifact relocates into a different working directory", () => {
  it("stays valid when only the cwd changes", () => {
    const origin = makeRepo();
    expect(runApp(origin, ["--stage=compile"]).status).toBe(0);
    const originMarker = readMarkerFile(path.join(origin, DIST));

    const relocated = tempRoot("dd-stage-relocated-");
    fs.cpSync(origin, relocated, { recursive: true, dereference: true });
    expect(relocated).not.toBe(origin);

    const result = runApp(relocated, ["--stage=materialize"]);
    expect(result.status).toBe(0);
    const written = readMarkerFile(path.join(relocated, DIST));
    expect(written.stage).toBe("materialize");
    expect(written.originCwd).toBe(relocated);
    expect(written.originCwd).not.toBe(originMarker.originCwd);
    expect(written.inputFingerprint).toBe(originMarker.inputFingerprint);
    expect(written.standaloneRel).toBe(originMarker.standaloneRel);
  });

  it("is refused once the relocated tree's declared inputs differ", () => {
    const origin = makeRepo();
    expect(runApp(origin, ["--stage=compile"]).status).toBe(0);

    const relocated = tempRoot("dd-stage-relocated-");
    fs.cpSync(origin, relocated, { recursive: true, dereference: true });
    write(relocated, "next.config.mjs", "export default { output: 'standalone' };\n");

    const result = runApp(relocated, ["--stage=materialize"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/inputFingerprint/);
    expect(fs.existsSync(marker.markerPathFor(path.join(relocated, DIST)))).toBe(true);
  });
});

describe("build-cli.js stage dispatch", () => {
  it("forwards compile, wipes the dist dir, never writes a marker itself and stops before packaging", () => {
    const repo = makeRepo();
    makeDist(repo);
    const run = runCli(repo, ["--stage=compile"]);
    expect(run.observed.exits).toEqual([0]);
    expect(run.stopped).toBe(run.exit);
    expect(run.observed.markerAtStep2).toBe(null);
    expect(fs.existsSync(run.markerPath)).toBe(false);
    expect(run.observed.rmSync.map((args) => args[0])).toContain(path.join(repo, DIST));
    expect(run.observed.execFileSync).toHaveLength(1);
    expect(run.observed.execFileSync[0][1]).toEqual([path.join(repo, "scripts", "build-app.mjs"), "--stage=compile"]);
    expect(run.observed.execFileSync[0][2].env.NEXT_DIST_DIR).toBe(DIST);
    expect(run.observed.execFileSync[0][2].env.NEXT_TRACING_ROOT_MODE).toBe("workspace");
  });

  it("materializes without wiping the dist dir, rewriting a manifest or packaging", () => {
    const repo = makeRepo();
    const dist = makeDist(repo);
    writeMarker(dist, { stage: "compile" });
    const run = runCli(repo, ["--stage=materialize"]);
    expect(run.observed.exits).toEqual([0]);
    expect(run.stopped).toBe(run.exit);
    expect(run.observed.markerAtStep2).toBe(null);
    expect(run.observed.rmSync.map((args) => args[0])).not.toContain(dist);
    expect(run.observed.writeFileSync).toEqual([]);
    expect(run.observed.execFileSync[0][1]).toEqual([path.join(repo, "scripts", "build-app.mjs"), "--stage=materialize"]);
    expect(fs.existsSync(run.markerPath)).toBe(true);
  });

  it("packages without wiping the dist dir, rebuilding or spawning the app build", () => {
    const repo = makeRepo();
    const dist = makeDist(repo, { materialized: true });
    writeMarker(dist, { stage: "materialize" });
    const run = runCli(repo, ["--stage=package"]);
    expect(run.observed.exits).toEqual([]);
    expect(run.observed.execFileSync).toEqual([]);
    expect(run.observed.rmSync.map((args) => args[0])).not.toContain(dist);
    expect(run.observed.writeFileSync).toEqual([]);
    // The validated marker is gone before packaging step 2 runs.
    expect(run.observed.markerAtStep2).toBe(false);
    expect(fs.existsSync(run.markerPath)).toBe(false);
  });

  it("validates and clears the marker before its first write", () => {
    const repo = makeRepo();
    const dist = makeDist(repo, { materialized: true });
    writeMarker(dist, { stage: "materialize" });
    const run = runCli(repo, ["--stage=package"]);
    expect(run.observed.exits).toEqual([]);
    expect(run.observed.errors).toEqual([]);
    // The validated marker is already gone when the first filesystem write runs,
    // so nothing in this stage can outlive a failure and authorise a retry.
    expect(run.observed.markerAtFirstWrite).toBe(false);
    expect(run.observed.markerAtStep2).toBe(false);
    expect(run.stopped).toBe(run.stop);
  });

  it.each([
    ["a compile marker", "compile"],
    ["a stale fingerprint", "materialize", { inputFingerprint: "e".repeat(64) }],
    ["a foreign build ID", "materialize", { buildId: "src-ffffffffffffffffffffffffffffffff" }],
  ])("refuses package against %s without touching the artifact", (_label, stage, overrides = {}) => {
    const repo = makeRepo();
    const dist = makeDist(repo, { materialized: true });
    writeMarker(dist, { stage, ...overrides });
    const before = fs.readdirSync(dist).sort();
    const run = runCli(repo, ["--stage=package"]);
    expect(run.observed.exits).toEqual([1]);
    expect(run.observed.mkdirSync).toEqual([]);
    expect(run.observed.rmSync).toEqual([]);
    expect(run.observed.writeFileSync).toEqual([]);
    expect(run.observed.execFileSync).toEqual([]);
    expect(fs.readdirSync(dist).sort()).toEqual(before);
    expect(fs.existsSync(run.markerPath)).toBe(true);
  });

  it("refuses a later stage when the app and CLI versions differ, without rewriting", () => {
    const repo = makeRepo({ appVersion: "9.9.8" });
    const dist = makeDist(repo, { materialized: true });
    writeMarker(dist, { stage: "materialize" });
    const appPkgPath = path.join(repo, "package.json");
    const before = fs.readFileSync(appPkgPath, "utf8");
    const run = runCli(repo, ["--stage=package"]);
    expect(run.observed.exits).toEqual([1]);
    expect(run.observed.writeFileSync).toEqual([]);
    expect(fs.readFileSync(appPkgPath, "utf8")).toBe(before);
  });

  it("still syncs the version in the default and compile paths", () => {
    for (const [argv, exits] of [[[], []], [["--stage=compile"], [0]]]) {
      const repo = makeRepo({ appVersion: "9.9.8" });
      makeDist(repo);
      const run = runCli(repo, argv);
      expect(run.observed.exits).toEqual(exits);
      expect(run.observed.writeFileSync).toHaveLength(1);
      expect(run.observed.writeFileSync[0][0]).toBe(path.join(repo, "package.json"));
      expect(JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8")).version).toBe("9.9.9");
    }
  });
});
