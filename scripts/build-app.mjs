#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createIsolatedBuildEnvironment } from "./build-environment.mjs";
import { isMainModule } from "./lib/is-main-module.mjs";

const require = createRequire(import.meta.url);
// Shared source of runtime files for the standalone build and CLI sidecars.
const packagingManifest = require("./packaging-manifest.json");
// Concurrent package copies; bounded so the post-build step stays light on I/O.
const COPY_CONCURRENCY = 8;

/**
 * Rebuild only traced/runtime packages, never the shared node_modules pool.
 * NFT can preserve node_modules itself as an external symlink; existsSync then
 * mistakes every shared package for a bundled one, and later writes escape.
 * Resolve dependencies at their source location and keep deduplicated links
 * relative to the artifact so nested versions and relocation remain safe.
 */
export async function materializeStandaloneDependencies(standaloneDir, distDir, sourceRoot, runtimePackages) {
  const modules = path.join(standaloneDir, "node_modules");
  const seeds = new Map();
  const findPackage = (name, from) => {
    for (let dir = from; ; dir = path.dirname(dir)) {
      const candidate = path.join(dir, "node_modules", name);
      if (fs.existsSync(path.join(candidate, "package.json"))) return fs.realpathSync(candidate);
      if (path.dirname(dir) === dir) throw new Error(`Cannot locate runtime dependency ${name} from ${from}`);
    }
  };
  const addTrace = (file) => {
    const marker = `${path.sep}node_modules${path.sep}`;
    // pnpm nests packages at node_modules/.pnpm/<name>@<ver>/node_modules/<name>:
    // match the LAST node_modules segment so the real package root is kept.
    const index = file.lastIndexOf(marker);
    if (index < 0) return; // A trace of node_modules itself is not the whole pool.
    const parts = file.slice(index + marker.length).split(path.sep);
    const name = parts.slice(0, parts[0].startsWith("@") ? 2 : 1).join("/");
    const root = file.slice(0, index + marker.length) + name;
    if (fs.existsSync(path.join(root, "package.json"))) seeds.set(name, fs.realpathSync(root));
  };
  const visitTraces = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "standalone" || entry.name === "node_modules") continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) visitTraces(file);
      else if (entry.name.endsWith(".nft.json")) {
        for (const traced of JSON.parse(fs.readFileSync(file, "utf8")).files) {
          addTrace(path.resolve(dir, traced));
        }
      }
    }
  };
  visitTraces(distDir);
  for (const name of runtimePackages) seeds.set(name, findPackage(name, sourceRoot));

  // Unlink the output alias before ANY package write. rm does not follow links.
  // Rebuild traced directories too: their descendants can contain external links.
  fs.rmSync(modules, { recursive: true, force: true });
  fs.mkdirSync(modules, { recursive: true });
  // Plan the closure first (manifests only), then copy packages concurrently.
  // A serial copy waits on one cold store read at a time; on slow disks that
  // alone exceeded the checkpoint's build budget. The plan is built in the
  // same order as before, so every package keeps the same destination and
  // every duplicate keeps the same relative link.
  const copied = new Map();
  const roots = [];
  const links = [];
  const plan = (source, dest, siblings) => {
    const previous = copied.get(source);
    if (previous) {
      if (previous !== dest) links.push({ dest, target: path.relative(path.dirname(dest), previous) });
      return;
    }
    copied.set(source, dest);
    const node = { source, dest, children: [] };
    siblings.push(node);
    const pkg = JSON.parse(fs.readFileSync(path.join(source, "package.json"), "utf8"));
    const optional = { ...pkg.optionalDependencies };
    for (const [name, meta] of Object.entries(pkg.peerDependenciesMeta || {})) {
      if (meta.optional) optional[name] = pkg.peerDependencies?.[name];
    }
    const dependencies = { ...pkg.dependencies, ...pkg.peerDependencies, ...optional };
    for (const name of Object.keys(dependencies)) {
      let dependency;
      try {
        dependency = findPackage(name, source);
      } catch (error) {
        if (Object.hasOwn(optional, name)) continue;
        throw error;
      }
      plan(dependency, path.join(dest, "node_modules", name), node.children);
    }
  };
  for (const [name, source] of seeds) plan(source, path.join(modules, name), roots);

  // Dereference package-local links, but never recursively copy a dependency
  // pool. Dependencies below are selected from manifests, not devDependencies.
  const copyPackage = ({ source, dest }) => fs.promises.cp(source, dest, {
    recursive: true,
    dereference: true,
    filter: (file) => {
      if (file === source) return true;
      if (path.basename(file) === "node_modules") return false;
      const real = fs.realpathSync(file);
      const relative = path.relative(source, real);
      if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)
        || relative.split(path.sep).includes("node_modules")) {
        throw new Error(`Package link escapes its runtime package: ${file} -> ${real}`);
      }
      if (fs.lstatSync(file).isSymbolicLink() && fs.statSync(file).isDirectory()) {
        // Directory aliases can recurse through ancestor links. Reject them
        // rather than copying an unbounded tree; file aliases are materialized.
        throw new Error(`Package directory symlink is not supported: ${file}`);
      }
      return true;
    },
  });
  // A package is copied before its nested dependencies, as in a serial walk,
  // so each package directory is created by its own copy and keeps its mode.
  // After the first failure nothing new starts; in-flight copies settle so no
  // write happens after this function rejects.
  let failure = null;
  let active = 0;
  const waiting = [];
  const settle = async (node) => {
    if (failure) return;
    if (active >= COPY_CONCURRENCY) await new Promise((resolve) => waiting.push(resolve));
    else active += 1;
    try {
      if (!failure) {
        fs.mkdirSync(path.dirname(node.dest), { recursive: true });
        await copyPackage(node);
      }
    } catch (error) {
      failure ??= error;
    } finally {
      const resume = waiting.shift();
      if (resume) resume();
      else active -= 1;
    }
    await Promise.all(node.children.map(settle));
  };
  await Promise.all(roots.map(settle));
  if (failure) throw failure;
  for (const { dest, target } of links) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.symlinkSync(target, dest, "dir");
  }
}

if (isMainModule(import.meta.url)) {
// Opt-in staged build (#1147). No arguments keeps today's full build unchanged,
// and the marker helper is only loaded once a stage was actually asked for.
// argv is rejected here, before the disposable build root is created, so a bad
// invocation never writes anything.
const stageArgv = process.argv.slice(2);
let stage = null;
let stageMarker = null;
if (stageArgv.length > 0) {
  stageMarker = require("../cli/scripts/buildStageMarker.js");
  try {
    stage = stageMarker.parseStageArgv(stageArgv, stageMarker.APP_STAGES);
  } catch (error) {
    console.error(`❌ ${error.message}`);
    process.exit(2);
  }
  try {
    stageMarker.requireBuildId(process.env);
  } catch (error) {
    console.error(`❌ ${error.message}`);
    process.exit(1);
  }
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stagedDistDirName = process.env.NEXT_DIST_DIR || ".next";
const stagedDistDir = path.resolve(process.cwd(), stagedDistDirName);
const markerPath = stage === null ? null : stageMarker.markerPathFor(stagedDistDir);
let consumedMarker = null;

if (stage === "materialize") {
  // Prove the compile artifact before the first write, then clear the validated
  // marker so a failure below cannot leave one that authorises a retry.
  try {
    stageMarker.assertStagedEnvironment(stagedDistDirName, process.env);
    consumedMarker = stageMarker.validateConsumedStage(stagedDistDir, stage, {
      buildId: process.env.DURINDOOR_BUILD_ID,
      inputFingerprint: stageMarker.computeInputFingerprint(repoRoot),
      nodeVersion: process.version,
      distDir: stagedDistDirName,
      tracingRootMode: process.env.NEXT_TRACING_ROOT_MODE,
    });
  } catch (error) {
    console.error(`❌ ${error.message}`);
    process.exit(1);
  }
  stageMarker.removeMarker(markerPath);
} else if (stage === "compile") {
  try {
    stageMarker.assertStagedEnvironment(stagedDistDirName, process.env);
  } catch (error) {
    console.error(`❌ ${error.message}`);
    process.exit(1);
  }
  // A compile overwrites the dist dir, so no marker from an earlier run may
  // survive it and be mistaken for this run's output.
  stageMarker.removeStaleMarker(markerPath);
}

const nextBin = require.resolve("next/dist/bin/next");
const buildRoot = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-build-"));

let status = 1;
try {
  if (stage !== "materialize") {
    const result = spawnSync(process.execPath, [nextBin, "build", "--webpack"], {
      stdio: "inherit",
      env: createIsolatedBuildEnvironment(process.env, buildRoot),
    });
    if (result.error) throw result.error;
    status = result.status ?? 1;
  } else {
    status = 0;
  }
  if (status === 0 && stage !== "compile") {
    const distDir = process.env.NEXT_DIST_DIR || ".next";
    const standaloneRoot = path.join(process.cwd(), distDir, "standalone");
    const standaloneDir = fs.existsSync(path.join(standaloneRoot, "server.js"))
      ? standaloneRoot
      : fs.readdirSync(standaloneRoot)
        .map((name) => path.join(standaloneRoot, name))
        .find((candidate) => fs.existsSync(path.join(candidate, "server.js")));
    if (!standaloneDir) throw new Error(`Standalone server not found under ${standaloneRoot}`);
    const runtimeManifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
    // Copied open-sse and sidecars load runtime packages outside NFT's graph.
    const runtimePackages = Object.keys(runtimeManifest.dependencies || {});
    for (const name of Object.keys(runtimeManifest.optionalDependencies || {})) {
      if (fs.existsSync(path.join(process.cwd(), "node_modules", name))) runtimePackages.push(name);
    }
    await materializeStandaloneDependencies(standaloneDir, path.resolve(distDir), process.cwd(), runtimePackages);

    // Next's standalone trace includes the server bundle but (with this repo's
    // custom distDir/outputFileTracingRoot setup) does NOT copy the client static
    // chunks or public files into the standalone root. Without them, the running
    // server 404s on hashed .js/.css and favicons. Copy fresh on every build so
    // the deployed directory always matches the just-built output.
    const nextStaticSource = path.join(process.cwd(), distDir, "static");
    const nextStaticDest = path.join(standaloneDir, distDir, "static");
    if (fs.existsSync(nextStaticDest)) {
      fs.rmSync(nextStaticDest, { recursive: true, force: true });
    }
    fs.mkdirSync(path.dirname(nextStaticDest), { recursive: true });
    fs.cpSync(nextStaticSource, nextStaticDest, { recursive: true, dereference: true });

    const publicSource = path.join(process.cwd(), "public");
    const publicDest = path.join(standaloneDir, "public");
    if (fs.existsSync(publicDest)) {
      fs.rmSync(publicDest, { recursive: true, force: true });
    }
    if (fs.existsSync(publicSource)) {
      fs.cpSync(publicSource, publicDest, { recursive: true, dereference: true });
    }

    for (const entry of packagingManifest) {
      const source = path.join(process.cwd(), entry.path);
      const dest = path.join(standaloneDir, entry.path);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (entry.directory) {
        if (entry.path === "open-sse") fs.rmSync(dest, { recursive: true, force: true });
        const options = { recursive: true };
        if (entry.path === "open-sse") options.dereference = true;
        fs.cpSync(source, dest, options);
      } else {
        fs.copyFileSync(source, dest);
      }
    }
    // sql.js is the last-resort pure-JS SQLite driver (src/lib/db/driver.js falls
    // back to it when better-sqlite3 and node:sqlite are both unavailable). NFT
    // traces the JS entry but NOT its sibling `sql-wasm.wasm`, which emscripten
    // loads at runtime relative to the script directory. Without the wasm the
    // fallback dies with "[DB] sql.js unavailable" and the app has no database
    // at all (upstream 27f3710c8).
    // `sql.js` exports only "." and "./dist/*", so each asset is resolved through
    // its own subpath export rather than via package.json (not exported).
    const sqlJsDistDest = path.join(standaloneDir, "node_modules", "sql.js", "dist");
    fs.mkdirSync(sqlJsDistDest, { recursive: true });
    for (const asset of ["sql-wasm.js", "sql-wasm.wasm"]) {
      fs.copyFileSync(require.resolve(`sql.js/dist/${asset}`), path.join(sqlJsDistDest, asset));
    }
    // Fail the build (and CI) if the shipped egress code cannot resolve undici
    // from inside the bundle — the 4.9.4 tarball shipped without it. Resolution
    // walks up into the repo's own node_modules, so require an in-bundle path.
    const undiciResolved = createRequire(path.join(standaloneDir, "open-sse", "utils", "proxyFetch.js"))
      .resolve("undici");
    if (!undiciResolved.startsWith(standaloneDir + path.sep)) {
      throw new Error(`undici resolves outside the standalone bundle (${undiciResolved})`);
    }
  }
  // A staged compile proves its own output before recording it, and records it
  // last, so a marker only ever describes a complete artifact.
  if (status === 0 && stage === "compile") {
    const standaloneRel = stageMarker.resolveStandaloneRel(stagedDistDir);
    stageMarker.assertCompileArtifacts(stagedDistDir, standaloneRel);
    stageMarker.assertDistBuildId(stagedDistDir, process.env.DURINDOOR_BUILD_ID);
    stageMarker.writeMarker(markerPath, stageMarker.createMarker(
      "compile",
      process.env.DURINDOOR_BUILD_ID,
      stageMarker.computeInputFingerprint(repoRoot),
      standaloneRel,
      process.cwd()
    ));
  }
  if (status === 0 && stage === "materialize") {
    const standaloneRel = stageMarker.resolveStandaloneRel(stagedDistDir);
    if (standaloneRel !== consumedMarker.standaloneRel) {
      throw new Error(
        `Standalone directory changed during materialization: marker records ${consumedMarker.standaloneRel}, found ${standaloneRel}`
      );
    }
    stageMarker.assertMaterializedArtifacts(stagedDistDir, standaloneRel);
    stageMarker.writeMarker(markerPath, stageMarker.createMarker(
      "materialize",
      process.env.DURINDOOR_BUILD_ID,
      stageMarker.computeInputFingerprint(repoRoot),
      standaloneRel,
      process.cwd()
    ));
  }
} catch (error) {
  // The default build keeps its existing unhandled-rejection behaviour.
  if (stage === null) throw error;
  console.error(`❌ ${error.message}`);
  status = 1;
} finally {
  fs.rmSync(buildRoot, { recursive: true, force: true });
}

process.exit(status);
}
