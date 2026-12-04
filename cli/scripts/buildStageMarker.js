"use strict";

/**
 * Opt-in staged build contract (issue #1147).
 *
 * The default build (`node scripts/build-cli.js`, no arguments) is untouched and
 * never reads or writes a marker. A caller that passes `--stage=<...>` splits the
 * same pipeline into separately runnable steps so a packager can give each step
 * its own command budget:
 *
 *   compile     next build --webpack only
 *   materialize standalone dependency materialization, sidecars, undici check
 *   package     CLI packaging steps 2 onward, no compile, no materialization
 *
 * Staged artifacts are bound by CONTENT identity, never by path: the marker
 * records the build ID, a bounded input fingerprint and the fixed dist dir name,
 * while `originCwd` is provenance only and is never compared. That keeps an
 * immutable artifact relocatable into a fresh private build directory.
 *
 * This module is pure: requiring it performs no filesystem access, and every
 * function below only touches the filesystem when it is explicitly called.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { isObject, isString, isNumber } = require("../../src/shared/utils/typeChecks.cjs");

/** Fixed dist dir name for every staged run; a staged artifact is never read from elsewhere. */
const STAGE_DIST_DIR = ".next-cli-build";
/** Fixed tracing root mode; the staged artifact only exists in this mode. */
const STAGE_TRACING_ROOT_MODE = "workspace";
/** Marker file name, relative to the dist dir, so the artifact stays relocatable. */
const STAGE_MARKER_NAME = "durindoor-stage.json";
const MARKER_SCHEMA = 1;

/** Stages `cli/scripts/build-cli.js` accepts. */
const CLI_STAGES = ["compile", "materialize", "package"];
/** Stages `scripts/build-app.mjs` accepts; it never packages. */
const APP_STAGES = ["compile", "materialize"];
/** Stage values a marker may hold. `package` consumes a marker and writes none. */
const MARKER_STAGES = ["compile", "materialize"];
/** Exact predecessor each consuming stage requires; re-running a stage is refused. */
const STAGE_PREDECESSOR = { materialize: "compile", package: "materialize" };

/** Grammar already enforced by next.config.mjs for DURINDOOR_BUILD_ID. */
const BUILD_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Bounded fingerprint inputs, sorted. Only these declared manifests plus the
 * resolved toolchain are hashed, so no stage walks or hashes a whole tree.
 */
const FINGERPRINT_FILES = [
  "cli/package.json",
  "cli/pnpm-lock.yaml",
  "next.config.mjs",
  "package.json",
  "pnpm-lock.yaml",
  "scripts/packaging-manifest.json",
];

/** Exact marker key set, sorted. A parse that adds or drops a key is rejected. */
const MARKER_KEYS = [
  "buildId",
  "distDir",
  "inputFingerprint",
  "nodeVersion",
  "originCwd",
  "schema",
  "stage",
  "standaloneRel",
  "tracingRootMode",
];

const STRING_MARKER_KEYS = [
  "buildId",
  "distDir",
  "inputFingerprint",
  "nodeVersion",
  "originCwd",
  "stage",
  "standaloneRel",
  "tracingRootMode",
];

class StageArgvError extends Error {
  constructor(message) {
    super(message);
    this.name = "StageArgvError";
    this.exitCode = 2;
  }
}

class StageContractError extends Error {
  constructor(message) {
    super(message);
    this.name = "StageContractError";
    this.exitCode = 1;
  }
}

function contractError(message) {
  return new StageContractError(message);
}

/**
 * Parse `--stage=<...>`. No arguments means the default full build (null).
 * Anything else - an unknown flag, a bad value, a duplicate or a positional
 * argument - throws before the caller performs a single write.
 *
 * @param {string[]} argv Arguments after the script path.
 * @param {string[]} allowedStages Stage values this entrypoint accepts.
 * @returns {string|null} The requested stage, or null for the default build.
 */
function parseStageArgv(argv, allowedStages) {
  if (!Array.isArray(argv)) {
    throw new StageArgvError("Stage arguments must be an array of strings");
  }
  if (argv.length === 0) return null;
  const accepted = `--stage=<${allowedStages.join("|")}>`;
  if (argv.length > 1) {
    throw new StageArgvError(
      `Expected at most one ${accepted} argument, received ${argv.length}: ${argv.map(describeArg).join(" ")}`
    );
  }
  const argument = argv[0];
  if (!isString(argument) || !argument.startsWith("--stage=")) {
    throw new StageArgvError(`Unknown argument ${describeArg(argument)}; the only accepted argument is ${accepted}`);
  }
  const value = argument.slice("--stage=".length);
  if (!allowedStages.includes(value)) {
    throw new StageArgvError(`Invalid --stage value ${describeArg(value)}; expected one of ${allowedStages.join(", ")}`);
  }
  return value;
}

function describeArg(value) {
  return isString(value) ? JSON.stringify(value) : String(value);
}

/**
 * Staged mode requires a content-derived build ID. It is the only identity the
 * marker binds, so an unset or malformed value fails before any write.
 *
 * @param {NodeJS.ProcessEnv} env
 * @returns {string} The validated build ID.
 */
function requireBuildId(env) {
  const buildId = env && env.DURINDOOR_BUILD_ID;
  if (buildId === undefined || buildId === null) {
    throw contractError("Staged builds require DURINDOOR_BUILD_ID to be set to a content-derived build ID");
  }
  if (!isString(buildId) || !BUILD_ID_PATTERN.test(buildId)) {
    throw contractError("Invalid DURINDOOR_BUILD_ID: expected to match /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/");
  }
  return buildId;
}

/** Marker path inside a dist dir. Always relative to the dist dir, so it relocates with it. */
function markerPathFor(distDir) {
  return path.join(distDir, STAGE_MARKER_NAME);
}

/**
 * A staged artifact only exists under the fixed dist dir name and tracing root
 * mode the marker records, so an entrypoint that builds one must be running in
 * exactly that environment.
 *
 * @param {string} distDirName Effective dist dir name for this run.
 * @param {NodeJS.ProcessEnv} env
 */
function assertStagedEnvironment(distDirName, env) {
  if (distDirName !== STAGE_DIST_DIR) {
    throw contractError(`Staged builds require NEXT_DIST_DIR=${STAGE_DIST_DIR}, received ${describeArg(distDirName)}`);
  }
  const tracingRootMode = env ? env.NEXT_TRACING_ROOT_MODE : undefined;
  if (tracingRootMode !== STAGE_TRACING_ROOT_MODE) {
    throw contractError(
      `Staged builds require NEXT_TRACING_ROOT_MODE=${STAGE_TRACING_ROOT_MODE}, received ${describeArg(tracingRootMode)}`
    );
  }
}

/** Resolve the installed Next.js version without walking the tree. */
function resolveNextVersion(repoRoot) {
  let manifest;
  try {
    manifest = require.resolve("next/package.json", { paths: [repoRoot] });
  } catch (error) {
    throw contractError(`Cannot resolve the installed Next.js version from ${repoRoot}: ${error.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(manifest, "utf8"));
  } catch (error) {
    throw contractError(`Cannot read the installed Next.js manifest ${manifest}: ${error.message}`);
  }
  if (!isObject(parsed) || !isString(parsed.version)) {
    throw contractError(`Installed Next.js manifest ${manifest} has no string version`);
  }
  return parsed.version;
}

/**
 * SHA-256 over a fixed, sorted list of declared manifests plus the resolved
 * toolchain. Bounded by construction: six files and three scalar inputs.
 *
 * @param {string} repoRoot Repository root holding package.json and cli/.
 * @returns {string} 64 lowercase hex characters.
 */
function computeInputFingerprint(repoRoot) {
  const records = FINGERPRINT_FILES.map((relative) => {
    const file = path.join(repoRoot, relative);
    let bytes;
    try {
      bytes = fs.readFileSync(file);
    } catch (error) {
      throw contractError(`Cannot read fingerprint input ${file}: ${error.message}`);
    }
    return { label: `file:${relative}`, digest: crypto.createHash("sha256").update(bytes).digest("hex") };
  });
  records.push({ label: "next-version", digest: sha256Text(resolveNextVersion(repoRoot)) });
  records.push({ label: "node-version", digest: sha256Text(process.version) });
  records.push({ label: "platform-arch", digest: sha256Text(`${process.platform}-${process.arch}`) });
  records.sort((left, right) => (left.label < right.label ? -1 : left.label > right.label ? 1 : 0));
  const hash = crypto.createHash("sha256");
  for (const record of records) {
    hash.update(`${record.label}\u0000${record.digest}\n`);
  }
  return hash.digest("hex");
}

function sha256Text(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Locate the standalone directory the same way scripts/build-app.mjs does, and
 * return it as a POSIX path relative to the dist dir.
 */
function resolveStandaloneRel(distDir) {
  const standaloneRoot = path.join(distDir, "standalone");
  let standaloneDir = null;
  if (fs.existsSync(path.join(standaloneRoot, "server.js"))) {
    standaloneDir = standaloneRoot;
  } else {
    let entries = [];
    try {
      entries = fs.readdirSync(standaloneRoot);
    } catch (error) {
      throw contractError(`Standalone output is missing under ${standaloneRoot}: ${error.message}`);
    }
    const found = entries
      .map((name) => path.join(standaloneRoot, name))
      .find((candidate) => fs.existsSync(path.join(candidate, "server.js")));
    standaloneDir = found ?? null;
  }
  if (standaloneDir === null) {
    throw contractError(`Standalone server not found under ${standaloneRoot}`);
  }
  return toPosixRelative(path.relative(distDir, standaloneDir));
}

function toPosixRelative(relative) {
  return relative.split(path.sep).join("/");
}

/**
 * A recorded standalone path must stay inside the dist dir it was written for.
 * Rejects absolute paths, `..`, backslashes and empty segments before any
 * resolved path is trusted.
 */
function assertStandaloneRel(standaloneRel, distDir) {
  if (!isString(standaloneRel) || standaloneRel === "") {
    throw contractError("Marker standaloneRel must be a non-empty string");
  }
  if (standaloneRel.includes("\\")) {
    throw contractError(`Marker standaloneRel must use POSIX separators: ${standaloneRel}`);
  }
  if (path.posix.isAbsolute(standaloneRel) || path.isAbsolute(standaloneRel)) {
    throw contractError(`Marker standaloneRel must be relative: ${standaloneRel}`);
  }
  const segments = standaloneRel.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw contractError(`Marker standaloneRel must not contain empty, "." or ".." segments: ${standaloneRel}`);
  }
  const realDist = fs.realpathSync(distDir);
  const realStandalone = fs.realpathSync(path.join(distDir, standaloneRel));
  const relative = path.relative(realDist, realStandalone);
  if (relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw contractError(`Marker standaloneRel resolves outside ${realDist}: ${realStandalone}`);
  }
  return realStandalone;
}

function assertPathExists(file, description) {
  if (!fs.existsSync(file)) {
    throw contractError(`Required ${description} is missing: ${file}`);
  }
}

/**
 * Compile output every later stage depends on. A stage never rebuilds, so a
 * missing input is a hard failure rather than a reason to recompile.
 */
function assertCompileArtifacts(distDir, standaloneRel) {
  assertPathExists(path.join(distDir, "BUILD_ID"), "BUILD_ID file");
  assertPathExists(path.join(distDir, "required-server-files.json"), "required-server-files.json");
  assertPathExists(path.join(distDir, "static"), "static directory");
  const standaloneDir = assertStandaloneRel(standaloneRel, distDir);
  assertPathExists(path.join(standaloneDir, "server.js"), "standalone server.js");
  return standaloneDir;
}

/** Materialization outputs the packaging stage consumes. */
function assertMaterializedArtifacts(distDir, standaloneRel) {
  const standaloneDir = assertCompileArtifacts(distDir, standaloneRel);
  assertPathExists(path.join(standaloneDir, STAGE_DIST_DIR, "static"), "standalone static directory");
  assertPathExists(path.join(standaloneDir, "open-sse"), "standalone open-sse directory");
  assertPathExists(
    path.join(standaloneDir, "node_modules", "sql.js", "dist", "sql-wasm.wasm"),
    "standalone sql.js wasm"
  );
  return standaloneDir;
}

/** The actual BUILD_ID written by Next must equal the caller's content-derived ID. */
function assertDistBuildId(distDir, expectedBuildId) {
  const file = path.join(distDir, "BUILD_ID");
  let actual;
  try {
    actual = fs.readFileSync(file, "utf8");
  } catch (error) {
    throw contractError(`Cannot read ${file}: ${error.message}`);
  }
  if (actual !== expectedBuildId) {
    throw contractError(`BUILD_ID mismatch: ${file} holds ${JSON.stringify(actual)}, expected ${JSON.stringify(expectedBuildId)}`);
  }
}

function parseMarkerText(text, markerPath) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw contractError(`Stage marker ${markerPath} is not valid JSON: ${error.message}`);
  }
  if (parsed === null || !isObject(parsed) || Array.isArray(parsed)) {
    throw contractError(`Stage marker ${markerPath} must be a JSON object`);
  }
  const keys = Object.keys(parsed).sort();
  if (keys.length !== MARKER_KEYS.length || keys.some((key, index) => key !== MARKER_KEYS[index])) {
    throw contractError(
      `Stage marker ${markerPath} key set must be exactly [${MARKER_KEYS.join(", ")}], received [${keys.join(", ")}]`
    );
  }
  if (!isNumber(parsed.schema) || parsed.schema !== MARKER_SCHEMA) {
    throw contractError(`Stage marker ${markerPath} schema must be ${MARKER_SCHEMA}`);
  }
  for (const key of STRING_MARKER_KEYS) {
    if (!isString(parsed[key])) {
      throw contractError(`Stage marker ${markerPath} field ${key} must be a string`);
    }
  }
  if (!MARKER_STAGES.includes(parsed.stage)) {
    throw contractError(`Stage marker ${markerPath} stage must be one of ${MARKER_STAGES.join(", ")}, received ${parsed.stage}`);
  }
  if (!BUILD_ID_PATTERN.test(parsed.buildId)) {
    throw contractError(`Stage marker ${markerPath} buildId does not match the DURINDOOR_BUILD_ID grammar`);
  }
  if (!FINGERPRINT_PATTERN.test(parsed.inputFingerprint)) {
    throw contractError(`Stage marker ${markerPath} inputFingerprint must be 64 lowercase hex characters`);
  }
  return parsed;
}

/**
 * Read a marker fail-closed. A missing marker, a symlink, a directory or any
 * other non-regular file is rejected before the contents are trusted.
 */
function readStageMarker(markerPath) {
  let stats;
  try {
    stats = fs.lstatSync(markerPath);
  } catch (error) {
    throw contractError(`Stage marker ${markerPath} is missing: ${error.message}`);
  }
  if (stats.isSymbolicLink()) {
    throw contractError(`Stage marker ${markerPath} must be a regular file, not a symlink`);
  }
  if (!stats.isFile()) {
    throw contractError(`Stage marker ${markerPath} must be a regular file`);
  }
  return parseMarkerText(fs.readFileSync(markerPath, "utf8"), markerPath);
}

/**
 * Validate everything a consuming stage must prove before it writes anything.
 * Every mismatch is fatal: a stage never falls back to rebuilding.
 *
 * @param {string} distDir Absolute dist dir holding the artifact and the marker.
 * @param {string} stage The stage about to run.
 * @param {object} expected Current buildId, inputFingerprint, nodeVersion, distDir and tracingRootMode.
 * @returns {object} The validated marker.
 */
function validateConsumedStage(distDir, stage, expected) {
  const predecessor = STAGE_PREDECESSOR[stage];
  if (predecessor === undefined) {
    throw contractError(`Stage ${stage} does not consume a marker`);
  }
  const markerPath = markerPathFor(distDir);
  const marker = readStageMarker(markerPath);
  if (marker.stage !== predecessor) {
    throw contractError(
      `Stage ${stage} requires a ${predecessor} marker, but ${markerPath} records ${marker.stage}`
    );
  }
  const compared = [
    ["buildId", expected.buildId],
    ["inputFingerprint", expected.inputFingerprint],
    ["nodeVersion", expected.nodeVersion],
    ["distDir", expected.distDir],
    ["tracingRootMode", expected.tracingRootMode],
  ];
  for (const [key, value] of compared) {
    if (marker[key] !== value) {
      throw contractError(
        `Stage marker ${markerPath} ${key} is ${JSON.stringify(marker[key])}, current build has ${JSON.stringify(value)}`
      );
    }
  }
  assertDistBuildId(distDir, expected.buildId);
  if (stage === "package") assertMaterializedArtifacts(distDir, marker.standaloneRel);
  else assertCompileArtifacts(distDir, marker.standaloneRel);
  return marker;
}

/**
 * Remove a marker. Called only after validation, so a stage that fails midway
 * can never leave a marker that authorises a retry on a half-written tree.
 */
function removeMarker(markerPath) {
  fs.rmSync(markerPath, { force: true });
}

/** Drop a stale marker before a compile overwrites the dist dir. */
function removeStaleMarker(markerPath) {
  let stats;
  try {
    stats = fs.lstatSync(markerPath);
  } catch {
    return;
  }
  if (!stats.isFile() && !stats.isSymbolicLink()) return;
  fs.rmSync(markerPath, { force: true });
}

/**
 * Write a marker last, through a private temp file in the same directory and an
 * atomic rename, so a reader never observes a partial marker.
 */
function writeMarker(markerPath, marker) {
  const directory = path.dirname(markerPath);
  const temporary = path.join(
    directory,
    `.${STAGE_MARKER_NAME}.${process.pid}.${crypto.randomBytes(8).toString("hex")}.tmp`
  );
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(marker, null, 2)}\n`);
    fs.renameSync(temporary, markerPath);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw contractError(`Cannot write stage marker ${markerPath}: ${error.message}`);
  }
}

/**
 * Build the exact marker key set. `originCwd` records where the artifact was
 * produced and is never compared against a later stage's cwd.
 */
function createMarker(stage, buildId, inputFingerprint, standaloneRel, originCwd) {
  if (!MARKER_STAGES.includes(stage)) {
    throw contractError(`Marker stage must be one of ${MARKER_STAGES.join(", ")}, received ${stage}`);
  }
  return {
    schema: MARKER_SCHEMA,
    stage,
    buildId,
    inputFingerprint,
    distDir: STAGE_DIST_DIR,
    tracingRootMode: STAGE_TRACING_ROOT_MODE,
    standaloneRel,
    nodeVersion: process.version,
    originCwd,
  };
}

/**
 * Later stages never rewrite a manifest, so the app and CLI versions must
 * already agree. Compile may still sync them; every other stage refuses.
 */
function assertAppVersionMatchesCli(appDir, cliDir) {
  const cliPkg = readJson(path.join(cliDir, "package.json"));
  const appPkg = readJson(path.join(appDir, "package.json"));
  if (appPkg.version !== cliPkg.version) {
    throw contractError(
      `package.json version ${JSON.stringify(appPkg.version)} differs from cli/package.json version ${JSON.stringify(cliPkg.version)}; ` +
      "only the compile stage may sync it"
    );
  }
  return cliPkg.version;
}

function readJson(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw contractError(`Cannot read ${file}: ${error.message}`);
  }
  if (parsed === null || !isObject(parsed) || Array.isArray(parsed)) {
    throw contractError(`${file} must contain a JSON object`);
  }
  return parsed;
}

module.exports = {
  APP_STAGES,
  BUILD_ID_PATTERN,
  CLI_STAGES,
  FINGERPRINT_FILES,
  MARKER_KEYS,
  MARKER_SCHEMA,
  MARKER_STAGES,
  STAGE_DIST_DIR,
  STAGE_MARKER_NAME,
  STAGE_PREDECESSOR,
  STAGE_TRACING_ROOT_MODE,
  StageArgvError,
  StageContractError,
  assertAppVersionMatchesCli,
  assertCompileArtifacts,
  assertDistBuildId,
  assertMaterializedArtifacts,
  assertStagedEnvironment,
  assertStandaloneRel,
  computeInputFingerprint,
  createMarker,
  markerPathFor,
  parseStageArgv,
  readStageMarker,
  removeMarker,
  removeStaleMarker,
  requireBuildId,
  resolveNextVersion,
  resolveStandaloneRel,
  toPosixRelative,
  validateConsumedStage,
  writeMarker,
};
