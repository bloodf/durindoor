import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

/**
 * Staged Nix consumer (#1147): synthetic handoff regression.
 *
 * Runs the exact shell handoff text from nix/package.nix (`stageHandoff`) and
 * the real nix/pnpm-offline.sh helpers around the real producer scripts
 * (cli/scripts/build-cli.js --stage=…, scripts/build-app.mjs and
 * cli/scripts/buildStageMarker.js). Each stage gets its own fresh workspace and
 * a read-only "predecessor output" directory, as the Nix derivations do.
 *
 * Inert fixtures stand in for `next build` (a stub bin that writes a minimal
 * dist dir), for the dependency pool and for the MITM bundler. This proves the
 * handoff mechanics only. It is not a Nix build, a Next.js build or a runtime
 * proof of the package. Nothing listens on a port or reaches the network.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const PACKAGE_NIX = fs.readFileSync(path.join(ROOT, "nix", "package.nix"), "utf8");
const FLAKE_NIX = fs.readFileSync(path.join(ROOT, "flake.nix"), "utf8");
const DIST = ".next-cli-build";
const MARKER = "durindoor-stage.json";
const BUILD_ID = "src-0123456789abcdefghijklmnopqrstuv";

const created = [];
function tempRoot(prefix) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  created.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of created) {
    spawnSync("chmod", ["-R", "u+w", dir]);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function write(root, relative, contents) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
  return file;
}

/** The handoff helpers exactly as nix/package.nix embeds them. */
function extractHandoff() {
  const begin = PACKAGE_NIX.indexOf("# durindoor-stage-handoff:begin");
  const end = PACKAGE_NIX.indexOf("# durindoor-stage-handoff:end");
  if (begin < 0 || end <= begin) throw new Error("nix/package.nix has no stage handoff block");
  const text = PACKAGE_NIX.slice(begin, end);
  // Without interpolation or escapes, the Nix string is this shell text verbatim.
  if (text.includes("${") || text.includes("''")) throw new Error("stage handoff block uses Nix interpolation or escapes");
  return text;
}

const HELPERS = (() => {
  const dir = tempRoot("dd-consumer-helpers-");
  return write(dir, "handoff.sh", extractHandoff());
})();

/** Inert `next build`: a minimal dist dir shaped like the real one. */
const NEXT_STUB = `const fs = require("fs");
const path = require("path");
if (process.env.STUB_NEXT_FAIL === "1") process.exit(3);
const cwd = process.cwd();
const dist = path.join(cwd, process.env.NEXT_DIST_DIR || ".next");
const put = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(dist, rel)), { recursive: true });
  fs.writeFileSync(path.join(dist, rel), text);
};
put("BUILD_ID", process.env.DURINDOOR_BUILD_ID);
// Next writes the absolute compile cwd here (a documented, unrewritten limit).
put("required-server-files.json", JSON.stringify({ appDir: cwd }));
put("static/chunks/main.js", "// chunk\\n");
put("cache/webpack/server.pack", "cache");
// A trace that only the current workspace can resolve (paths are relative).
put("server/app/page.js.nft.json", JSON.stringify({ version: 1, files: ["../../../node_modules/traced-only/index.js", "../../../node_modules/sql.js/index.js"] }));
put("standalone/server.js", "// server\\n");
put("standalone/" + (process.env.NEXT_DIST_DIR || ".next") + "/BUILD_ID", process.env.DURINDOOR_BUILD_ID);
// NFT may keep node_modules as a link into the workspace dependency pool.
fs.symlinkSync("../../node_modules", path.join(dist, "standalone", "node_modules"));
`;

const REAL_SOURCES = [
  "scripts/build-app.mjs",
  "scripts/build-environment.mjs",
  "scripts/lib/is-main-module.mjs",
  "cli/scripts/build-cli.js",
  "cli/scripts/buildStageMarker.js",
  "cli/scripts/buildHomeArtifacts.js",
  "cli/scripts/cliBuildPaths.js",
  "cli/scripts/standaloneSidecars.js",
  "src/shared/utils/typeChecks.cjs",
  // src/shared/utils/typeChecks.cjs is a compatibility re-export that requires
  // the canonical predicates from open-sse; without this real file the
  // synthetic compile child fails with MODULE_NOT_FOUND.
  "open-sse/utils/typeChecks.cjs",
];

const RUNTIME_PACKAGES = ["undici", "https-proxy-agent", "socks-proxy-agent", "jsonc-parser", "stream-json", "better-sqlite3"];

/** The filtered source every stage unpacks: one immutable template. */
const SOURCE = (() => {
  const repo = tempRoot("dd-consumer-source-");
  write(repo, "package.json", JSON.stringify({
    name: "app",
    version: "9.9.9",
    dependencies: Object.fromEntries(RUNTIME_PACKAGES.map((name) => [name, "1.0.0"])),
    optionalDependencies: { "wreq-js": "1.0.0" },
  }));
  write(repo, "pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  write(repo, "next.config.mjs", "export default {};\n");
  write(repo, "scripts/packaging-manifest.json", JSON.stringify([
    { path: "custom-server.js", sidecar: true },
    { path: "open-sse", directory: true },
  ]));
  write(repo, "custom-server.js", "// custom server\n");
  write(repo, "open-sse/utils/proxyFetch.js", "module.exports = {};\n");
  write(repo, "public/favicon.ico", "icon");
  write(repo, "cli/package.json", JSON.stringify({ name: "durindoor", version: "9.9.9" }));
  write(repo, "cli/pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  write(repo, "cli/cli.js", "// cli\n");
  write(repo, "cli/src/index.js", "// cli src\n");
  write(repo, "cli/hooks/hook.js", "// hook\n");
  write(repo, "cli/README.md", "readme\n");
  write(repo, "cli/LICENSE", "MIT\n");
  // Inert stand-in for the esbuild MITM bundle (cli dev dependencies).
  write(repo, "cli/scripts/buildMitm.js", "process.exit(0);\n");
  write(repo, "node_modules/next/package.json", JSON.stringify({ name: "next", version: "16.4.5" }));
  write(repo, "node_modules/next/dist/bin/next", NEXT_STUB);
  for (const name of [...RUNTIME_PACKAGES, "wreq-js", "traced-only"]) {
    write(repo, `node_modules/${name}/package.json`, JSON.stringify({ name, version: "1.0.0", main: "index.js" }));
    write(repo, `node_modules/${name}/index.js`, "module.exports = {};\n");
  }
  write(repo, "node_modules/sql.js/package.json", JSON.stringify({ name: "sql.js", version: "1.0.0", main: "index.js" }));
  write(repo, "node_modules/sql.js/index.js", "module.exports = {};\n");
  write(repo, "node_modules/sql.js/dist/sql-wasm.js", "// wasm loader\n");
  write(repo, "node_modules/sql.js/dist/sql-wasm.wasm", "wasm-bytes");
  for (const relative of REAL_SOURCES) write(repo, relative, fs.readFileSync(path.join(ROOT, relative)));
  return repo;
})();

/** A fresh, writable per-stage build directory, like a derivation's unpacked source. */
function freshWorkspace(mutate) {
  const dir = path.join(tempRoot("dd-consumer-build-"), "source");
  fs.cpSync(SOURCE, dir, { recursive: true, verbatimSymlinks: true });
  mutate?.(dir);
  return dir;
}

/** A not-yet-existing output path, like $out. */
function freshOut() {
  return path.join(tempRoot("dd-consumer-out-"), "out");
}

function makeImmutable(dir) {
  if (spawnSync("chmod", ["-R", "a-w", dir]).status !== 0) throw new Error(`chmod failed for ${dir}`);
}

function treeDigest(dir) {
  const hash = crypto.createHash("sha256");
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const file = path.join(current, entry.name);
      const rel = path.relative(dir, file);
      const stat = fs.lstatSync(file);
      hash.update(`${rel}\0${stat.mode}\0`);
      if (entry.isSymbolicLink()) hash.update(`link:${fs.readlinkSync(file)}\n`);
      else if (entry.isDirectory()) walk(file);
      else hash.update(fs.readFileSync(file));
    }
  };
  walk(dir);
  return hash.digest("hex");
}

/** Run a shell body with the real link helpers and the Nix handoff helpers sourced. */
function sh(cwd, body, env = {}) {
  return spawnSync("bash", ["-euo", "pipefail", "-c",
    `source "$OFFLINE"; source "$HANDOFF"; ${body}`], {
    cwd,
    encoding: "utf8",
    timeout: 60_000,
    env: {
      PATH: process.env.PATH,
      HOME: path.join(cwd, "..", "home"),
      TMPDIR: os.tmpdir(),
      CI: "1",
      DURINDOOR_BUILD_ID: BUILD_ID,
      OFFLINE: path.join(ROOT, "nix", "pnpm-offline.sh"),
      HANDOFF: HELPERS,
      ...env,
    },
  });
}

/** One stage derivation: restore (if any), run the producer stage, publish. */
function runStage(stage, { previous = null, out = freshOut(), workspace = freshWorkspace(), env = {} } = {}) {
  const publish = stage === "package" ? `durindoorInstallAppLayout "$OUT"` : `durindoorExportStage ${stage} "$OUT"`;
  const restore = previous === null ? "" : `durindoorRestoreStage "$PREVIOUS"; `;
  const result = sh(workspace,
    `${restore}(cd cli && node scripts/build-cli.js --stage=${stage}); ${publish}`,
    { OUT: out, PREVIOUS: previous ?? "", ...env });
  return { ...result, out, workspace, log: `${result.stdout}\n${result.stderr}` };
}

function readMarker(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, DIST, MARKER), "utf8"));
}

function findAll(dir, name) {
  const found = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.name === name) found.push(file);
      if (entry.isDirectory() && !entry.isSymbolicLink()) walk(file);
    }
  };
  walk(dir);
  return found;
}

describe("staged Nix consumer wiring (nix/package.nix, flake.nix)", () => {
  it("builds the app as compile, materialize and package derivations chained on immutable outputs", () => {
    expect(PACKAGE_NIX).toMatch(/node scripts\/build-cli\.js --stage=\$\{stage\}/);
    expect(PACKAGE_NIX).toMatch(/appCompile = mkAppStage \{\s*stage = "compile";/);
    expect(PACKAGE_NIX).toMatch(/appMaterialize = mkAppStage \{\s*stage = "materialize";\s*previous = appCompile;/);
    expect(PACKAGE_NIX).toMatch(/appBuild = mkAppStage \{\s*stage = "package";\s*previous = appMaterialize;/);
    expect(PACKAGE_NIX).toContain('durindoorRestoreStage ${previous}');
    expect(PACKAGE_NIX).toContain("cp -R ${appBuild}/. \"$app\"/");
    // One content-derived ID for every stage; the unstaged single build is gone.
    expect(PACKAGE_NIX).toContain('buildId = "src-" + builtins.substring 0 32 (builtins.baseNameOf "${src}");');
    expect(PACKAGE_NIX).toContain("DURINDOOR_BUILD_ID = buildId;");
    expect(PACKAGE_NIX).not.toMatch(/node scripts\/build-cli\.js\)/);
    expect(FLAKE_NIX).toContain("durindoor-app-compile = durindoor.passthru.appStages.compile;");
    expect(FLAKE_NIX).toContain("durindoor-app-materialize = durindoor.passthru.appStages.materialize;");
    expect(FLAKE_NIX).toContain("durindoor-app = durindoor.passthru.app;");
  });
});

describe("staged handoff against the real producer (synthetic fixtures)", () => {
  // The happy chain, shared by the assertions below. Each stage runs in its
  // own workspace path, so the chain itself is the relocation proof.
  const compile = runStage("compile");
  if (compile.status === 0) makeImmutable(compile.out);
  const compileDigest = compile.status === 0 ? treeDigest(compile.out) : null;
  const materialize = compile.status === 0 ? runStage("materialize", { previous: compile.out }) : null;
  if (materialize?.status === 0) makeImmutable(materialize.out);
  const materializeDigest = materialize?.status === 0 ? treeDigest(materialize.out) : null;
  const pkg = materialize?.status === 0 ? runStage("package", { previous: materialize.out }) : null;

  it("compile publishes only its dist dir, with a valid compile marker and no workspace links", () => {
    expect(compile.status, compile.log).toBe(0);
    expect(fs.readdirSync(compile.out)).toEqual([DIST]);
    const marker = readMarker(compile.out);
    expect(marker).toMatchObject({ stage: "compile", buildId: BUILD_ID, distDir: DIST, standaloneRel: "standalone" });
    expect(marker.originCwd).toBe(compile.workspace);
    expect(fs.readFileSync(path.join(compile.out, DIST, "BUILD_ID"), "utf8")).toBe(BUILD_ID);
    // Never read later: Next's cache and the standalone node_modules link.
    expect(fs.existsSync(path.join(compile.out, DIST, "cache"))).toBe(false);
    expect(fs.existsSync(path.join(compile.out, DIST, "standalone", "node_modules"))).toBe(false);
    expect(fs.lstatSync(path.join(compile.out, DIST, "standalone", "server.js")).isFile()).toBe(true);
  });

  it("materialize relocates the compile output into a fresh workspace without touching it", () => {
    expect(materialize.status, materialize.log).toBe(0);
    expect(materialize.workspace).not.toBe(compile.workspace);
    expect(treeDigest(compile.out)).toBe(compileDigest);
    const marker = readMarker(materialize.out);
    expect(marker).toMatchObject({ stage: "materialize", buildId: BUILD_ID, standaloneRel: "standalone" });
    expect(marker.inputFingerprint).toBe(readMarker(compile.out).inputFingerprint);
    expect(marker.originCwd).toBe(materialize.workspace);
    const standalone = path.join(materialize.out, DIST, "standalone");
    // The relative .nft.json trace resolved against the new workspace.
    expect(fs.existsSync(path.join(standalone, "node_modules", "traced-only", "index.js"))).toBe(true);
    expect(fs.lstatSync(path.join(standalone, "node_modules")).isDirectory()).toBe(true);
    expect(fs.existsSync(path.join(standalone, "node_modules", "sql.js", "dist", "sql-wasm.wasm"))).toBe(true);
    expect(fs.existsSync(path.join(standalone, DIST, "static", "chunks", "main.js"))).toBe(true);
    expect(fs.existsSync(path.join(standalone, "open-sse", "utils", "proxyFetch.js"))).toBe(true);
  });

  it("package consumes the materialize marker and installs the npm files layout", () => {
    expect(pkg.status, pkg.log).toBe(0);
    expect(treeDigest(materialize.out)).toBe(materializeDigest);
    expect(fs.existsSync(path.join(pkg.workspace, DIST, MARKER))).toBe(false);
    expect(fs.readdirSync(pkg.out).sort()).toEqual(["LICENSE", "README.md", "app", "cli.js", "hooks", "package.json", "src"]);
    const app = path.join(pkg.out, "app");
    expect(fs.readFileSync(path.join(app, DIST, "BUILD_ID"), "utf8")).toBe(BUILD_ID);
    expect(fs.existsSync(path.join(app, "custom-server.js"))).toBe(true);
    expect(fs.existsSync(path.join(app, "server.js"))).toBe(true);
    expect(fs.existsSync(path.join(app, DIST, "static", "chunks", "main.js"))).toBe(true);
    expect(fs.existsSync(path.join(app, "node_modules", "sql.js", "dist", "sql-wasm.wasm"))).toBe(true);
    expect(fs.existsSync(path.join(app, "node_modules", "undici", "package.json"))).toBe(true);
    // Same stripping as the unstaged build: the final derivation supplies these.
    expect(fs.existsSync(path.join(app, "node_modules", "better-sqlite3"))).toBe(false);
    expect(fs.existsSync(path.join(app, "node_modules", "wreq-js"))).toBe(false);
    expect(findAll(pkg.out, MARKER)).toEqual([]);
    expect(findAll(pkg.out, ".build-home")).toEqual([]);
  });

  it("refuses a missing predecessor before creating anything", () => {
    const empty = tempRoot("dd-consumer-empty-");
    const run = runStage("materialize", { previous: empty });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain(`holds no ${DIST} stage output`);
    expect(fs.existsSync(path.join(run.workspace, DIST))).toBe(false);
    expect(fs.existsSync(run.out)).toBe(false);
  });

  it("refuses a workspace that is not fresh", () => {
    const workspace = freshWorkspace((dir) => write(dir, `${DIST}/BUILD_ID`, "stale"));
    const run = runStage("materialize", { previous: compile.out, workspace });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("a stage needs a fresh workspace");
    expect(fs.existsSync(run.out)).toBe(false);
  });

  it("refuses the wrong predecessor stage: package straight after compile", () => {
    const run = runStage("package", { previous: compile.out });
    expect(run.status).not.toBe(0);
    expect(run.log).toContain("requires a materialize marker");
    expect(fs.existsSync(path.join(run.workspace, "cli", "app"))).toBe(false);
    expect(fs.existsSync(run.out)).toBe(false);
  });

  it("refuses to re-run a stage on its own output", () => {
    const run = runStage("materialize", { previous: materialize.out });
    expect(run.status).not.toBe(0);
    expect(run.log).toContain("requires a compile marker");
    expect(fs.existsSync(run.out)).toBe(false);
  });

  it("refuses a stale artifact: another build ID", () => {
    const run = runStage("materialize", { previous: compile.out, env: { DURINDOOR_BUILD_ID: "src-ffffffffffffffffffffffffffffffff" } });
    expect(run.status).not.toBe(0);
    expect(run.log).toContain("buildId");
    expect(fs.existsSync(run.out)).toBe(false);
  });

  it("refuses a stale artifact: inputs changed after compile", () => {
    const workspace = freshWorkspace((dir) => write(dir, "pnpm-lock.yaml", "lockfileVersion: '9.0'\n# changed\n"));
    const run = runStage("materialize", { previous: compile.out, workspace });
    expect(run.status).not.toBe(0);
    expect(run.log).toContain("inputFingerprint");
    expect(fs.existsSync(run.out)).toBe(false);
  });

  it("refuses a predecessor with a missing artifact", () => {
    const broken = path.join(tempRoot("dd-consumer-broken-"), "out");
    fs.cpSync(compile.out, broken, { recursive: true, verbatimSymlinks: true });
    spawnSync("chmod", ["-R", "u+w", broken]);
    fs.rmSync(path.join(broken, DIST, "static"), { recursive: true, force: true });
    makeImmutable(broken);
    const run = runStage("materialize", { previous: broken });
    expect(run.status).not.toBe(0);
    expect(run.log).toContain("static directory");
    expect(fs.existsSync(run.out)).toBe(false);
  });

  it("publishes nothing when the producer stage fails", () => {
    const run = runStage("compile", { env: { STUB_NEXT_FAIL: "1" } });
    expect(run.status).not.toBe(0);
    expect(fs.existsSync(run.out)).toBe(false);
  });

  it("refuses to publish a stage whose marker is missing", () => {
    const workspace = freshWorkspace();
    const out = freshOut();
    const run = sh(workspace, `(cd cli && node scripts/build-cli.js --stage=compile); rm "${DIST}/${MARKER}"; durindoorExportStage compile "$OUT"`, { OUT: out });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("is missing");
    expect(fs.existsSync(out)).toBe(false);
  });
});
