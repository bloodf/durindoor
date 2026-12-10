#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { execSync, execFileSync } = require("child_process");
const { resolveCliAppDir } = require("./cliBuildPaths");
const { copyRequiredStandaloneSidecars } = require("./standaloneSidecars");

const cliDir = path.resolve(__dirname, "..");
const appDir = path.resolve(cliDir, "..");
const rootDir = path.resolve(appDir, "..");
const cliAppDir = resolveCliAppDir(cliDir);
const buildHomeDir = path.join(cliDir, ".build-home");
const buildDistDirName = ".next-cli-build";
const buildDistDir = path.join(appDir, buildDistDirName);

// Exclude patterns for files/folders we don't want to copy
const EXCLUDE_PATTERNS = [
  ".build-home",    // Private synthetic build HOME
  "@img",           // Sharp image processing (not needed with unoptimized images)
  "sharp",          // Sharp core lib (not needed with unoptimized images)
  "detect-libc",    // Sharp dependency
  "better-sqlite3", // Installed into data runtime dir to avoid global CLI lock/EBUSY
  "wreq-js",        // Native binding fetched by CLI optionalDependencies
  "@wreq-js",       // Platform bindings for wreq-js
  ".env",           // Environment files
  ".env.local",
  ".env.*.local",
  "*.log",          // Log files
  "tmp",            // Temp files
  ".DS_Store",      // macOS files
];

function shouldExclude(name) {
  return EXCLUDE_PATTERNS.some(pattern => {
    if (pattern.includes("*")) {
      const regex = new RegExp("^" + pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
      return regex.test(name);
    }
    return name === pattern;
  });
}

function shouldExcludeRuntimePackage(name) {
  if (shouldExclude(name) || shouldExclude(name.split("/")[0])) return true;
  return name.startsWith("@next/swc-");
}

// Relative module specifiers a copied module can require at runtime. The
// pattern covers static imports/exports, dynamic imports and CommonJS requires.
const RELATIVE_IMPORT_PATTERN = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*(['"])(\.{1,2}\/[^'"\n]*)\1/g;
// Suffixes a resolver appends to a relative specifier, then the directory-index
// forms it falls back to. An exact relative specifier (any extension, including
// a WASM asset) is matched before these.
const RELATIVE_FILE_SUFFIXES = ["", ".js", ".mjs", ".cjs", ".json"];
const RELATIVE_INDEX_SUFFIXES = ["index.js", "index.mjs", "index.cjs", "index.json"];

/**
 * @param {string} file
 * @returns {boolean} True when `file` is a regular file.
 */
function isRegularFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Resolve a relative import specifier the way Node resolves it from `fromFile`.
 *
 * @param {string} fromFile Absolute path of the importing file.
 * @param {string} specifier Relative specifier, e.g. `../../utils/typeChecks.js`.
 * @returns {{ file: string, suffix: string } | null} The resolved file plus the
 *   suffix that resolution appended, or null when nothing matches.
 */
function resolveRelativeImport(fromFile, specifier) {
  const base = path.resolve(path.dirname(fromFile), specifier);
  for (const suffix of RELATIVE_FILE_SUFFIXES) {
    const candidate = base + suffix;
    if (isRegularFile(candidate)) return { file: candidate, suffix };
  }
  for (const suffix of RELATIVE_INDEX_SUFFIXES) {
    const candidate = path.join(base, suffix);
    if (isRegularFile(candidate)) return { file: candidate, suffix: `/${suffix}` };
  }
  return null;
}

/**
 * Destination of a relative dependency, placed exactly where the importing
 * copied file resolves it at runtime.
 *
 * @param {string} destFile Absolute destination path of the importing file.
 * @param {string} specifier Relative specifier used by that import.
 * @param {string} suffix Suffix that resolution appended to the specifier.
 * @returns {string} Absolute destination path of the dependency.
 */
function relativeDependencyDestination(destFile, specifier, suffix) {
  const base = path.resolve(path.dirname(destFile), specifier);
  return suffix.startsWith("/") ? path.join(base, suffix.slice(1)) : base + suffix;
}

/**
 * Every relative import specifier declared by a JavaScript source file.
 *
 * @param {string} source File contents.
 * @returns {string[]} Distinct relative specifiers.
 */
function relativeImportSpecifiers(source) {
  const specifiers = new Set();
  for (const match of source.matchAll(RELATIVE_IMPORT_PATTERN)) specifiers.add(match[2]);
  return [...specifiers];
}

/**
 * Containment check that survives symlinked roots on either side: the deepest
 * existing ancestor of `target` is resolved before the comparison.
 *
 * @param {string} root Root the target must stay inside.
 * @param {string} target Path to test.
 * @returns {boolean} True when `target` resolves inside `root`.
 */
function isInsideRoot(root, target) {
  let probe = path.resolve(target);
  const tail = [];
  for (;;) {
    if (fs.existsSync(probe)) break;
    const parent = path.dirname(probe);
    if (parent === probe) return false;
    tail.unshift(path.basename(probe));
    probe = parent;
  }
  const relative = path.relative(fs.realpathSync(root), path.join(fs.realpathSync(probe), ...tail));
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/**
 * Copy the relative-import dependency closure of one copied module.
 *
 * The dependency lands exactly where the importing copied file looks for it,
 * so the destination resolves that import itself instead of reaching back into
 * the source tree. Dependencies keep the bytes and the mode of their source,
 * and the same exclusion list applies, so no credential file is copied.
 *
 * @param {string} sourceFile Absolute source path of the copied module.
 * @param {string} destFile Absolute destination path of the copied module.
 * @param {object} options Closure options.
 * @param {string} options.dependencySourceRoot Root a dependency source must stay inside.
 * @param {string} options.dependencyDestRoot Root a dependency destination must stay inside.
 * @param {Set<string>} closure Already materialized source/destination pairs.
 */
function copyModuleDependencies(sourceFile, destFile, options, closure) {
  let source;
  try {
    source = fs.readFileSync(sourceFile, "utf8");
  } catch {
    return;
  }
  for (const specifier of relativeImportSpecifiers(source)) {
    const resolved = resolveRelativeImport(sourceFile, specifier);
    if (!resolved) continue;
    const destination = relativeDependencyDestination(destFile, specifier, resolved.suffix);
    const pair = `${resolved.file}\u0000${destination}`;
    if (closure.has(pair)) continue;
    closure.add(pair);
    if (shouldExclude(path.basename(resolved.file))) continue;
    if (!isInsideRoot(options.dependencySourceRoot, resolved.file)) {
      throw new Error(`Runtime dependency escapes its source bundle: ${resolved.file}`);
    }
    if (!isInsideRoot(options.dependencyDestRoot, destination)) {
      throw new Error(`Runtime dependency escapes its destination bundle: ${destination}`);
    }
    if (!fs.existsSync(destination)) {
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(resolved.file, destination);
    }
    copyModuleDependencies(resolved.file, destination, options, closure);
  }
}

/**
 * Close the relative-import dependency graph of an already copied payload.
 *
 * `copyRecursive` copies a tree as it is. When only part of a tree is copied,
 * the copied modules can still import a file that was left behind, and the
 * packaged asset fails at runtime with ERR_MODULE_NOT_FOUND. This helper
 * closes that gap: every relative import specifier of every module in
 * `sourceDir` is resolved the way Node resolves it, and the resolved
 * dependency is copied to exactly the path the importing copied module looks
 * for it at.
 *
 * Both roots are mandatory. A dependency whose source or destination leaves
 * them is rejected before it is copied, and a missing root is rejected before
 * the first copy. Dependencies of dependencies are followed as well, and the
 * walk is cycle safe.
 *
 * @param {string} sourceDir Source directory that was copied.
 * @param {string} destDir Destination directory the payload was copied to.
 * @param {object} options Closure options.
 * @param {string} options.dependencySourceRoot Root a dependency source must stay inside.
 * @param {string} options.dependencyDestRoot Root a dependency destination must stay inside.
 */
function copyRelativeDependencies(sourceDir, destDir, options) {
  if (!options?.dependencySourceRoot || !options?.dependencyDestRoot) {
    throw new Error("copyRelativeDependencies requires dependencySourceRoot and dependencyDestRoot");
  }
  const closure = new Set();
  const walk = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (shouldExclude(entry.name)) continue;
      const source = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(source);
        continue;
      }
      if (!entry.isFile()) continue;
      const dest = path.join(destDir, path.relative(sourceDir, source));
      copyModuleDependencies(source, dest, options, closure);
    }
  };
  walk(sourceDir);
}

// npm pack drops symlinks. Hoist each physical package once, then retain only
// version conflicts below consumers. Conflict payloads are real copies: pacote drops
// every *Link tar entry on install, and npm 11's tar can hang packing hard links.
function copyRuntimeModules(sources, dest, sourceRoot) {
  const packages = new Map();
  const checkedRealpath = (file) => {
    const real = fs.realpathSync(file);
    const relative = path.relative(sourceRoot, real);
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error(`Copy link escapes its runtime bundle: ${file} -> ${real}`);
    }
    return real;
  };
  const scan = (dir) => {
    const entries = new Map();
    if (!fs.existsSync(dir)) return entries;
    checkedRealpath(dir);
    for (const entry of fs.readdirSync(dir).sort()) {
      if (entry.startsWith(".") || shouldExclude(entry)) continue;
      const names = entry.startsWith("@")
        ? fs.readdirSync(checkedRealpath(path.join(dir, entry))).sort().map(name => `${entry}/${name}`)
        : [entry];
      for (const name of names) {
        if (shouldExcludeRuntimePackage(name)) continue;
        const file = path.join(dir, name);
        const real = checkedRealpath(file);
        if (!fs.existsSync(path.join(real, "package.json"))) {
          throw new Error(`Runtime dependency has no package.json: ${file}`);
        }
        entries.set(name, real);
        if (!packages.has(real)) {
          const pkg = { dependencies: null };
          packages.set(real, pkg); // Register before following dependency cycles.
          pkg.dependencies = scan(path.join(real, "node_modules"));
        }
      }
    }
    return entries;
  };
  const roots = new Map();
  for (const source of sources) {
    for (const [name, real] of scan(source)) {
      if (!roots.has(name)) roots.set(name, real);
    }
  }
  // Preserve each package's original resolution before merging local and fallback
  // roots. A fallback consumer may need a different version than the app root.
  for (const [real, pkg] of packages) {
    const manifest = JSON.parse(fs.readFileSync(path.join(real, "package.json"), "utf8"));
    const requiredPeers = {};
    for (const [peerName, version] of Object.entries(manifest.peerDependencies || {})) {
      if (!manifest.peerDependenciesMeta?.[peerName]?.optional) requiredPeers[peerName] = version;
    }
    const names = Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies, ...requiredPeers });
    for (const name of names) {
      if (shouldExcludeRuntimePackage(name) || pkg.dependencies.has(name)) continue;
      for (let dir = real; ; dir = path.dirname(dir)) {
        const candidate = path.join(dir, "node_modules", name);
        if (fs.existsSync(path.join(candidate, "package.json"))) {
          const dependency = checkedRealpath(candidate);
          if (!packages.has(dependency)) {
            const child = { dependencies: null };
            packages.set(dependency, child);
            child.dependencies = scan(path.join(dependency, "node_modules"));
          }
          pkg.dependencies.set(name, dependency);
          break;
        }
        if (dir === sourceRoot || dir === path.dirname(dir)) break;
      }
    }
  }
  // Explicit root aliases win over transitive versions encountered during DFS.
  for (const pkg of packages.values()) {
    for (const [name, real] of pkg.dependencies) {
      if (!roots.has(name)) roots.set(name, real);
    }
  }
  const placements = new Map();
  const copyPayload = (source, target, ancestors = new Set()) => {
    const real = checkedRealpath(source);
    if (ancestors.has(real)) throw new Error(`Runtime payload directory cycle: ${source}`);
    const next = new Set(ancestors).add(real);
    fs.mkdirSync(target, { recursive: true });
    for (const entry of fs.readdirSync(real, { withFileTypes: true })) {
      if (entry.name === "node_modules" || shouldExclude(entry.name)) continue;
      const file = checkedRealpath(path.join(real, entry.name));
      const output = path.join(target, entry.name);
      // Dirents carry non-link types; resolved symlinks still need stat.
      const directory = entry.isSymbolicLink() ? fs.statSync(file).isDirectory() : entry.isDirectory();
      if (directory) copyPayload(file, output, next);
      else fs.copyFileSync(file, output);
    }
  };
  const place = (real, target) => {
    placements.set(target, real);
    copyPayload(real, target);
  };
  for (const [name, real] of roots) place(real, path.join(dest, name));
  const resolve = (from, name) => {
    for (let dir = from; ; dir = path.dirname(dir)) {
      const found = placements.get(path.join(dir, "node_modules", name));
      if (found) return found;
      if (dir === path.dirname(dest)) return null;
    }
  };
  const wire = (real, target, ancestors = new Set()) => {
    if (ancestors.has(real)) {
      throw new Error(`Cannot flatten shadowed runtime dependency cycle: ${real}`);
    }
    const next = new Set(ancestors).add(real);
    const nestedPackages = [];
    for (const [name, dependency] of packages.get(real).dependencies) {
      if (resolve(target, name) === dependency) continue;
      const nested = path.join(target, "node_modules", name);
      place(dependency, nested);
      nestedPackages.push([dependency, nested]);
    }
    // Install siblings before resolving their dependencies: a sibling version
    // can shadow a hoisted package for every nested consumer.
    for (const [dependency, nested] of nestedPackages) wire(dependency, nested, next);
  };
  for (const [name, real] of roots) wire(real, path.join(dest, name));
}

/**
 * Copy a directory tree into a destination.
 *
 * The tree is copied as it is. Use `copyRelativeDependencies` afterwards to
 * close the relative-import graph of a partially copied payload.
 *
 * @param {string} src Source directory.
 * @param {string} dest Destination directory.
 * @param {string} [sourceRoot] Root a copied symlink must stay inside.
 * @param {string|null} [fallbackModules] Extra node_modules root for runtime packages.
 */
// Reject external links instead of pulling shared dependencies or ancestors in.
function copyRecursive(src, dest, sourceRoot, fallbackModules = null) {
  if (src.split(/[\\/]/).includes(".build-home")) return;
  if (!fs.existsSync(src)) {
    console.warn(`Warning: Source ${src} does not exist`);
    return;
  }
  sourceRoot ??= fs.realpathSync(src);
  if (path.basename(src) === "node_modules") {
    copyRuntimeModules([src], dest, sourceRoot);
    return;
  }
  
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }

  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    if (shouldExclude(entry.name)) {
      continue;
    }

    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.name === "node_modules") {
      copyRuntimeModules(fallbackModules ? [srcPath, fallbackModules] : [srcPath], destPath, sourceRoot);
    } else if (entry.isSymbolicLink()) {
      const real = fs.realpathSync(srcPath);
      const relative = path.relative(sourceRoot, real);
      if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error(`Copy link escapes its runtime bundle: ${srcPath} -> ${real}`);
      }
      if (fs.statSync(real).isDirectory()) {
        throw new Error(`Runtime payload directory symlink is not supported: ${srcPath}`);
      }
      fs.copyFileSync(real, destPath);
    } else if (entry.isDirectory()) {
      copyRecursive(srcPath, destPath, sourceRoot);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
  if (fallbackModules && !fs.existsSync(path.join(src, "node_modules"))) {
    copyRuntimeModules([fallbackModules], path.join(dest, "node_modules"), sourceRoot);
  }
}

module.exports = { copyRecursive, copyRelativeDependencies };

if (require.main === module) {
// Opt-in staged build (#1147). No arguments keeps today's full build byte for
// byte, and the marker helper is only loaded once a stage was actually asked
// for. argv is rejected here, before the build-home mkdir, the version sync or
// the dist removal below, so a bad invocation never writes anything.
const stageArgv = process.argv.slice(2);
let stage = null;
let stageMarker = null;
if (stageArgv.length > 0) {
  stageMarker = require("./buildStageMarker");
  try {
    stage = stageMarker.parseStageArgv(stageArgv, stageMarker.CLI_STAGES);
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

console.log("📦 Building 9Router CLI package with Next.js...\n");

// A consuming stage proves the whole artifact identity before its first write:
// the predecessor marker, the actual BUILD_ID, the current input fingerprint,
// the toolchain and the required files. Any mismatch is fatal; no stage falls
// back to rebuilding a stale or invalid input.
if (stage === "materialize" || stage === "package") {
  try {
    stageMarker.assertAppVersionMatchesCli(appDir, cliDir);
    stageMarker.validateConsumedStage(buildDistDir, stage, {
      buildId: process.env.DURINDOOR_BUILD_ID,
      inputFingerprint: stageMarker.computeInputFingerprint(appDir),
      nodeVersion: process.version,
      distDir: buildDistDirName,
      tracingRootMode: "workspace",
    });
  } catch (error) {
    console.error(`❌ ${error.message}`);
    process.exit(1);
  }
  // Only now, with the marker proven valid, does package clear it. A stage that
  // fails afterwards therefore leaves no marker that would authorise a retry on
  // a half-written tree. Materialize leaves removal to the app wrapper, which
  // owns the marker rewrite for that stage.
  if (stage === "package") {
    stageMarker.removeMarker(stageMarker.markerPathFor(buildDistDir));
  }
}

fs.mkdirSync(buildHomeDir, { recursive: true });
fs.mkdirSync(path.join(buildHomeDir, "AppData", "Roaming"), { recursive: true });
fs.mkdirSync(path.join(buildHomeDir, "AppData", "Local"), { recursive: true });

console.log("0️⃣  Syncing version to app/package.json...");
const cliPkg = JSON.parse(fs.readFileSync(path.join(cliDir, "package.json"), "utf8"));
const appPkgPath = path.join(appDir, "package.json");
const appPkg = JSON.parse(fs.readFileSync(appPkgPath, "utf8"));
if (appPkg.version !== cliPkg.version) {
  if (stage === "materialize" || stage === "package") {
    // Only compile may sync a manifest. Later stages validate the fingerprint
    // against the tree they were given, so rewriting package.json here would
    // silently invalidate the marker they already proved.
    console.error(`❌ package.json version ${appPkg.version} differs from cli/package.json version ${cliPkg.version}; only the compile stage may sync it`);
    process.exit(1);
  }
  appPkg.version = cliPkg.version;
  fs.writeFileSync(appPkgPath, JSON.stringify(appPkg, null, 2) + "\n");
  console.log(`✅ Version synced: ${cliPkg.version}\n`);
} else {
  console.log(`✅ Version already synced: ${cliPkg.version}\n`);
}

// Remove any stale staged build so compiled modules never survive across runs
// (port of decolua/9router #2748). Prevents stale-module runtime bugs.
// The materialize and package stages consume the existing artifact instead of
// wiping it, so an immutable compile output can cross a derivation boundary.
if (stage !== "package") {
  if (stage !== "materialize" && fs.existsSync(buildDistDir)) {
    fs.rmSync(buildDistDir, { recursive: true, force: true });
  }
  console.log(stage === "materialize" ? "1️⃣  Materializing standalone build..." : "1️⃣  Building Next.js app...");
  try {
    // Invoke the build script directly under the active Node runtime, without a package-manager shell.
    execFileSync(process.execPath, [
      path.join(appDir, "scripts", "build-app.mjs"),
      ...(stage === null ? [] : [`--stage=${stage}`]),
    ], {
      stdio: "inherit",
      cwd: appDir,
      env: {
        ...process.env,
        HOME: buildHomeDir,
        USERPROFILE: buildHomeDir,
        APPDATA: path.join(buildHomeDir, "AppData", "Roaming"),
        LOCALAPPDATA: path.join(buildHomeDir, "AppData", "Local"),
        NEXT_DIST_DIR: buildDistDirName,
        NEXT_TRACING_ROOT_MODE: "workspace",
      }
    });
    console.log("✅ Next.js build completed\n");
  } catch (error) {
    console.error("❌ Next.js build failed");
    process.exit(1);
  }
  // compile and materialize end at their own marker; packaging is a separate
  // --stage=package run that consumes the materialize marker.
  if (stage !== null) {
    console.log(`✅ Stage ${stage} completed`);
    process.exit(0);
  }
}

console.log("2️⃣  Cleaning old app/cli/app...");
if (fs.existsSync(cliAppDir)) {
  fs.rmSync(cliAppDir, { recursive: true, force: true });
}
console.log("✅ Cleaned\n");


// Newer Next.js standalone output writes server.js/package.json plus .next/, src/, and
// node_modules/ directly under .next/standalone, but sometimes nests under a workspace
// project subfolder (e.g. 9router/). Scan any direct subdir for server.js before falling back to app/.
console.log("3️⃣  Copying Next.js standalone build to app/cli/app...");
const standaloneRoot = path.join(appDir, ".next", "standalone");
const standaloneRootResolved = path.join(buildDistDir, "standalone");
let standaloneRootToUse = fs.existsSync(standaloneRootResolved) ? standaloneRootResolved : standaloneRoot;
// Next.js 16 nests standalone output under the project name when NEXT_TRACING_ROOT_MODE=workspace
// e.g. .next-cli-build/standalone/9router/server.js
let standaloneApp = standaloneRootToUse;
if (!fs.existsSync(path.join(standaloneApp, "server.js"))) {
  const subdirs = fs.readdirSync(standaloneRootToUse).filter(name => {
    try {
      return fs.statSync(path.join(standaloneRootToUse, name)).isDirectory() && name !== "node_modules";
    } catch {
      return false;
    }
  });
  const found = subdirs.find(name => fs.existsSync(path.join(standaloneRootToUse, name, "server.js")));
  if (found) {
    standaloneApp = path.join(standaloneRootToUse, found);
  } else {
    standaloneApp = path.join(standaloneRootToUse, "app");
  }
}
if (!fs.existsSync(standaloneApp)) {
  console.error("❌ Next.js standalone build not found under .next/standalone");
  console.error("Expected either .next/standalone/server.js or .next/standalone/app/ or .next/standalone/[folder]/");
  process.exit(1);
}
// Merge nested-app and standalone-root dependencies in one placement graph.
// Local aliases win, while fallback consumers retain their original versions.
const standaloneNodeModules = path.join(standaloneRootToUse, "node_modules");
copyRecursive(standaloneApp, cliAppDir, fs.realpathSync(standaloneRootToUse),
  standaloneApp !== standaloneRootToUse && fs.existsSync(standaloneNodeModules) ? standaloneNodeModules : null);
console.log("✅ Copied standalone build\n");

// Step 3a: Copy custom server + required root sidecars (custom-server.js
// injects real socket IP / strips spoofable XFF; head-response-guard.cjs is
// its #6608 HEAD guard). These live outside Next's standalone trace, so a
// missing copy crashes the shipped CLI at boot (OmniRoute #6908).
console.log("3️⃣ a Copying custom server + sidecars...");
try {
  copyRequiredStandaloneSidecars(appDir, cliAppDir);
  console.log("✅ Copied custom-server.js + head-response-guard.cjs\n");
} catch (error) {
  console.error(`❌ ${error.message}`);
  process.exit(1);
}

// Step 3b: Ensure sql.js (pure JS fallback) bundled in app/cli/app/node_modules.
// Strip better-sqlite3 (native) — it lives in ~/.9router/runtime to avoid
// Windows EBUSY during global CLI updates. node:sqlite (Node ≥22.5) is also
// available as a no-install middle tier.
console.log("3️⃣ b Configuring SQLite drivers...");
function ensureModuleInBundle(pkg, { required = false } = {}) {
  const dest = path.join(cliAppDir, "node_modules", pkg);
  if (fs.existsSync(dest)) {
    console.log(`✅ ${pkg} already bundled`);
    return dest;
  }
  const candidates = [
    path.join(appDir, "node_modules", pkg),
    path.join(rootDir, "node_modules", pkg),
  ];
  const src = candidates.find((p) => fs.existsSync(p));
  if (!src) {
    if (required) throw new Error(`Required standalone dependency ${pkg} not found locally`);
    console.warn(`⚠️  ${pkg} not found locally — bundle will rely on node:sqlite or runtime install`);
    return null;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  copyRecursive(src, dest);
  console.log(`✅ Bundled ${pkg}`);
  return dest;
}
function ensureModuleTree(pkg, seen = new Set()) {
  if (seen.has(pkg)) return;
  seen.add(pkg);
  const dest = ensureModuleInBundle(pkg, { required: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(dest, "package.json"), "utf8"));
  for (const dependency of Object.keys(manifest.dependencies || {})) ensureModuleTree(dependency, seen);
}
ensureModuleInBundle("sql.js");
ensureModuleTree("https-proxy-agent");
ensureModuleTree("socks-proxy-agent");
ensureModuleTree("jsonc-parser");
ensureModuleTree("undici");
ensureModuleTree("stream-json");
const betterDir = path.join(cliAppDir, "node_modules", "better-sqlite3");
if (fs.existsSync(betterDir)) {
  fs.rmSync(betterDir, { recursive: true, force: true });
  console.log("✅ Stripped better-sqlite3 (lives in ~/.9router/runtime)");
}
// wreq-js ships a per-platform native binding, so the build host's copy is
// wrong elsewhere. cli/package.json lists it in optionalDependencies, so the
// global install fetches the user's binding; without it OpenCode uses fetch.
for (const pkg of ["wreq-js", "@wreq-js"]) {
  fs.rmSync(path.join(cliAppDir, "node_modules", pkg), { recursive: true, force: true });
}
console.log("");

console.log("4️⃣  Copying static files...");
const staticSrc = path.join(appDir, ".next", "static");
const staticSrcResolved = path.join(buildDistDir, "static");
const staticDest = path.join(cliAppDir, buildDistDirName, "static");
if (fs.existsSync(staticSrcResolved) || fs.existsSync(staticSrc)) {
  copyRecursive(fs.existsSync(staticSrcResolved) ? staticSrcResolved : staticSrc, staticDest);
  console.log("✅ Copied static files\n");
} else {
  console.log("⏭️  No static files found\n");
}

console.log("5️⃣  Copying public folder...");
const publicSrc = path.join(appDir, "public");
const publicDest = path.join(cliAppDir, "public");
if (fs.existsSync(publicSrc)) {
  copyRecursive(publicSrc, publicDest);
  console.log("✅ Copied public folder\n");
} else {
  console.log("⏭️  No public folder found\n");
}

// Step 6: Copy vendor-chunks (required for production)
console.log("6️⃣  Copying vendor-chunks...");
const vendorChunksSrc = path.join(appDir, ".next", "server", "vendor-chunks");
const vendorChunksSrcResolved = path.join(buildDistDir, "server", "vendor-chunks");
const vendorChunksDest = path.join(cliAppDir, buildDistDirName, "server", "vendor-chunks");
if (fs.existsSync(vendorChunksSrcResolved) || fs.existsSync(vendorChunksSrc)) {
  copyRecursive(fs.existsSync(vendorChunksSrcResolved) ? vendorChunksSrcResolved : vendorChunksSrc, vendorChunksDest);
  console.log("✅ Copied vendor-chunks\n");
} else {
  console.log("⏭️  No vendor-chunks found\n");
}

// Step 7: Copy MITM server files (not bundled by Next.js standalone)
console.log("7️⃣  Copying MITM server files...");
const mitmSrc = path.join(appDir, "src", "mitm");
const mitmDest = path.join(cliAppDir, "src", "mitm");
if (fs.existsSync(mitmSrc)) {
  copyRecursive(mitmSrc, mitmDest);
  console.log("✅ Copied MITM files\n");
} else {
  console.log("⏭️  No MITM files found\n");
}

// Step 7b: Copy standalone updater (headless Node process for install progress)
console.log("7️⃣ b Copying updater files...");
const updaterSrc = path.join(appDir, "src", "lib", "updater");
const updaterDest = path.join(cliAppDir, "src", "lib", "updater");
if (fs.existsSync(updaterSrc)) {
  copyRecursive(updaterSrc, updaterDest);
  console.log("✅ Copied updater files\n");
} else {
  console.log("⏭️  No updater files found\n");
}

// Step 8: Build MITM server (config driven - see app/cli/scripts/buildMitm.js)
console.log("8️⃣  Building MITM server...");
try {
  execSync("node scripts/buildMitm.js", { stdio: "inherit", cwd: cliDir });
  console.log("✅ MITM server build completed\n");
} catch (error) {
  console.error("❌ MITM build failed");
  process.exit(1);
}

const { scrubBuildHomeTraces, assertNoBuildHomeArtifacts } = require("./buildHomeArtifacts");
scrubBuildHomeTraces(cliAppDir);
assertNoBuildHomeArtifacts(cliAppDir);

console.log("✨ CLI package build completed!");
console.log(`📁 Output: ${cliAppDir}`);

try {
  const { execSync: exec } = require("child_process");
  const size = exec(`du -sh "${cliAppDir}"`, { encoding: "utf8" }).trim();
  console.log(`📊 Package size: ${size.split("\t")[0]}`);
} catch (e) {
  // Silent fail on size check
}
}
