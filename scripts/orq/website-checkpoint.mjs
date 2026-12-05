#!/usr/bin/env node
/**
 * Private controller for the native website E2E checkpoint on immutable main.
 *
 * The owner authorised exactly one full, non-production E2E checkpoint on
 * commit 9d74bebf44ef308a3ce75b0ba993815a4d3bcc8a. This file is the executable
 * form of that authorisation: the coordinator runs it once, inside a clean
 * checkout of that exact commit, and it executes the website browser coverage
 * that the repository's own `website-build` job defines.
 *
 * What it reuses (never re-implements):
 *   scripts/local-ci.mjs
 *     - websiteBrowserInventoryCommand / collectWebsiteBrowserInventory
 *     - planWebsiteBrowserShards / WEBSITE_BROWSER_SHARD_COUNT
 *     - websiteBrowserShardCommands / websiteBrowserShardEnv
 *     - validateWebsiteBrowserShardReport / verifyWebsiteBrowserCoverage
 *     - websiteBrowserAvailable / assertPrivateTemporaryRoot / testEnvironment
 *     - terminateCommandGroup
 *   scripts/lib/website-shard-server.mjs
 *     - newShardOwnerToken / reserveLoopbackPort / snapshotShardBaseline
 *     - cleanupShardServer / websiteBrowserShardCleanupStep
 *     - scanShardProcesses / isPortListening (residual checks)
 *
 * The orchestration shape is copied from the existing `website-build` job of
 * scripts/local-ci.mjs: root install, website install, website build, then the
 * discovered inventory, the deterministic shard plan, the sequential shards,
 * the per-shard cleanup and the coverage union. No test pack is created and no
 * new suite is invented.
 *
 * What it never does: change a repository file, create a test pack, download
 * a browser, install host software, reuse an external or production server,
 * start a subagent, or open a pull request. Every file it writes lives below
 * the private TMPDIR it is given.
 *
 * The specs, the Playwright configuration, the assertions, the retry policy
 * and the worker count are the shipped ones; the controller never patches
 * them. A missing browser, a failed shard, a failed cleanup or an incomplete
 * coverage union fails the checkpoint. Nothing is downgraded to keep it green.
 *
 * Exit codes: 0 all steps passed, 1 a step failed, 2 prerequisite error,
 * 130 interrupted.
 *
 * Provenance: the checkpoint runs the byte-identical copy in the ORQ private
 * temporary root; this committed copy exists so the artefact, its exact
 * SHA256 and the run contract are reviewable in one place. Both copies must
 * stay identical, and the checkpoint still runs against a pristine checkout of
 * EXPECTED_HEAD, never against a tree that carries this file.
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// ---------------------------------------------------------------------------
// Fixed contract of this checkpoint. None of these is read from the
// environment; the coordinator and the report have to agree on them.
// ---------------------------------------------------------------------------

const EXPECTED_HEAD = "9d74bebf44ef308a3ce75b0ba993815a4d3bcc8a";
const EXPECTED_PACKAGE_MANAGER = "12.18.0";
const COMMAND_BUDGET_MS = 300_000;        // shipped supervisor ceiling per command
const SHARD_ENVELOPE_MS = 300_000;        // per shard, teardown included
const SHARD_TEARDOWN_RESERVE_MS = 30_000; // carve-out for cleanup inside that envelope
const SHARD_COMMAND_BUDGET_MS = SHARD_ENVELOPE_MS - SHARD_TEARDOWN_RESERVE_MS;
const SILENCE_WATCHDOG_MS = 180_000;      // shipped no-output watchdog
const DEFAULT_BROWSER = "/home/stormtrooper/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome";
const DEFAULT_BROWSERS_PATH = "/home/stormtrooper/.cache/ms-playwright";

const now = () => new Date().toISOString();
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

const evidence = {
  schema: "durindoor-website-checkpoint/1",
  note: "Produced by a private controller for one owner-authorised website E2E checkpoint. "
    + "It reuses the shipped scripts/local-ci.mjs helpers and scripts/lib/website-shard-server.mjs guards.",
  startedAt: now(), endedAt: null, status: "running",
  expectedHead: EXPECTED_HEAD, head: null,
  limits: {
    commandBudgetMs: COMMAND_BUDGET_MS,
    shardEnvelopeMs: SHARD_ENVELOPE_MS,
    shardTeardownReserveMs: SHARD_TEARDOWN_RESERVE_MS,
    shardCommandBudgetMs: SHARD_COMMAND_BUDGET_MS,
    silenceWatchdogMs: SILENCE_WATCHDOG_MS,
    maxShards: 8,
  },
  environment: {},
  steps: [], reports: [], commands: [], residual: [], shardTimings: [],
  websiteBrowserInventory: null, websiteBrowserFiles: null,
  websiteBrowserShards: null, websiteBrowserCoverage: null,
};

let gateRoot = null;

function save() {
  if (!gateRoot) return;
  const tmp = path.join(gateRoot, "evidence.json.tmp");
  writeFileSync(tmp, JSON.stringify(evidence, null, 2) + "\n");
  renameSync(tmp, path.join(gateRoot, "evidence.json"));
}

function finish(code, status) {
  evidence.endedAt = now();
  evidence.status = status;
  save();
  if (gateRoot) {
    try {
      writeFileSync(path.join(gateRoot, "evidence.sha256"),
        `${sha256(path.join(gateRoot, "evidence.json"))}  evidence.json\n`);
    } catch { /* the evidence file itself is the record */ }
  }
  console.log(`website-checkpoint: ${status.toUpperCase()} (${evidence.steps.length} records)`);
  for (const step of evidence.steps.filter((entry) => ["failed", "not-run", "interrupted"].includes(entry.status))) {
    console.log(`  ${step.status}: ${step.id}${step.reason ? ` (${step.reason})` : ""}`);
  }
  if (gateRoot) console.log(`evidence: ${path.join(gateRoot, "evidence.json")}`);
  process.exitCode = code;
  return code;
}

function die(message) {
  console.error(`website-checkpoint: ${message}`);
  process.exit(2);
}

/** Reads a required environment value; the coordinator must supply it. */
function requireEnv(name) {
  const value = process.env[name];
  if (!value || !String(value).trim()) die(`missing required environment variable ${name}`);
  return String(value);
}

/** The repository under test: the checkout the coordinator put us in. */
function resolveRepoRoot() {
  const raw = process.env.WEBSITE_CHECKPOINT_REPO?.trim() || process.cwd();
  const root = path.resolve(raw);
  if (!existsSync(root)) die(`repository root does not exist: ${root}`);
  return root;
}

/**
 * Satisfies the repository's own `engines.node` range (">=24.22.2 <25")
 * without demanding an exact patch release: the checkpoint host carries a
 * newer patch of the same minor, which the shipped range allows.
 */
function satisfiesNodeRange(version, range) {
  const current = version.replace(/^v/, "").split(".").map((part) => Number.parseInt(part, 10));
  const match = /^\s*>=\s*(\d+)\.(\d+)\.(\d+)\s*<\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?\s*$/.exec(range || "");
  if (!match) return null;
  const lower = [Number(match[1]), Number(match[2]), Number(match[3])];
  const upper = [Number(match[4]), Number(match[5] ?? 0), Number(match[6] ?? 0)];
  const atLeast = current[0] > lower[0]
    || (current[0] === lower[0] && (current[1] > lower[1]
      || (current[1] === lower[1] && current[2] >= lower[2])));
  const below = current[0] < upper[0]
    || (current[0] === upper[0] && (current[1] < upper[1]
      || (current[1] === upper[1] && current[2] < upper[2])));
  return atLeast && below;
}

/**
 * Loads the shipped helpers. scripts/local-ci.mjs imports the root `playwright`
 * package, so it can only be loaded once the root dependencies exist. When they
 * do not, the controller performs the same frozen-lockfile root install it runs
 * as a job step anyway and retries the import.
 */
async function loadShippedHelpers(repo, { pnpmStore, bootstrapEnv, logsDir }) {
  const moduleUrl = pathToFileURL(path.join(repo, "scripts/local-ci.mjs")).href;
  try {
    return await import(moduleUrl);
  } catch (error) {
    const message = String(error?.message || error);
    if (!/Cannot find package|Cannot find module|ERR_MODULE_NOT_FOUND/.test(message)) throw error;
    console.log("website-checkpoint: root dependencies missing; running the frozen-lockfile root install first");
    await bootstrapRootInstall(repo, { pnpmStore, bootstrapEnv, logsDir });
    try {
      return await import(moduleUrl);
    } catch (retryError) {
      die(`the shipped helper scripts/local-ci.mjs could not be loaded after the root install: ${retryError.message}`);
    }
  }
}

/** The root install, used only when the checkout has no root dependencies yet. */
function bootstrapRootInstall(repo, { pnpmStore, bootstrapEnv, logsDir }) {
  return new Promise((resolve, reject) => {
    const args = ["install", "--frozen-lockfile"];
    if (pnpmStore) args.push("--store-dir", pnpmStore);
    const log = path.join(logsDir, "00-pnpm-install-root-bootstrap.log");
    const fd = openSync(log, "w");
    const child = spawn("pnpm", args, {
      cwd: repo, env: bootstrapEnv, detached: true, stdio: ["ignore", fd, fd],
    });
    const timer = setTimeout(() => {
      try { process.kill(-child.pid, "SIGKILL"); } catch { /* child already exited */ }
    }, COMMAND_BUDGET_MS);
    child.on("error", (error) => { clearTimeout(timer); closeSync(fd); reject(error); });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      closeSync(fd);
      if (code === 0) resolve({ log });
      else reject(new Error(`root install failed with status ${code}${signal ? ` (signal ${signal})` : ""}`));
    });
  });
}

async function main() {
  const repo = resolveRepoRoot();
  const web = path.join(repo, "website");

  // ---- private environment -------------------------------------------------
  const tmpdir = path.resolve(requireEnv("TMPDIR"));
  const home = path.resolve(requireEnv("HOME"));
  const dataDir = path.resolve(requireEnv("DATA_DIR"));
  const xdgCache = path.resolve(requireEnv("XDG_CACHE_HOME"));
  const browser = path.resolve(process.env.WEBSITE_CHROMIUM_EXECUTABLE?.trim() || DEFAULT_BROWSER);
  const browsersPath = path.resolve(process.env.PLAYWRIGHT_BROWSERS_PATH?.trim() || DEFAULT_BROWSERS_PATH);
  const pnpmStore = process.env.PNPM_STORE_DIR?.trim() ? path.resolve(process.env.PNPM_STORE_DIR.trim()) : null;

  for (const [label, directory] of [["HOME", home], ["DATA_DIR", dataDir], ["XDG_CACHE_HOME", xdgCache]]) {
    if (!existsSync(directory)) die(`${label} does not exist: ${directory}`);
    const state = lstatSync(directory);
    if (!state.isDirectory() || state.isSymbolicLink() || state.uid !== process.geteuid()) {
      die(`${label} must be a directory owned by this user: ${directory}`);
    }
  }

  // Everything this controller writes lives below this gate root.
  gateRoot = path.join(tmpdir, "website-checkpoint");
  mkdirSync(gateRoot, { recursive: true, mode: 0o700 });
  const logsDir = path.join(gateRoot, "logs");
  const reportRoot = path.join(gateRoot, "website-browser-reports");
  const outputRoot = path.join(gateRoot, "website-browser-output");
  for (const directory of [logsDir, reportRoot, outputRoot]) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
  }
  const npmCache = path.join(xdgCache, "npm");
  mkdirSync(npmCache, { recursive: true, mode: 0o700 });

  // The bootstrap environment, used only for a root install that has to happen
  // before the shipped helpers can be loaded. Every later command uses the
  // shipped allowlist below.
  const bootstrapEnv = {
    PATH: process.env.PATH, LANG: process.env.LANG, LC_ALL: process.env.LC_ALL, TZ: process.env.TZ,
    HOME: home, DATA_DIR: dataDir, TMPDIR: tmpdir, XDG_CACHE_HOME: xdgCache,
    npm_config_cache: npmCache, npm_config_update_notifier: "false", CI: "true",
    PLAYWRIGHT_BROWSERS_PATH: browsersPath, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1",
  };
  for (const key of Object.keys(bootstrapEnv)) {
    if (bootstrapEnv[key] === undefined) delete bootstrapEnv[key];
  }

  evidence.environment = {
    browser, browsersPath, pnpmStore, tmpdir, home, dataDir, xdgCache, npmCache, gateRoot,
    node: process.version, platform: process.platform, arch: process.arch,
  };
  evidence.notes = [
    "The shipped website Playwright config creates its own short Chromium scratch directory under the "
      + "system temp dir and removes it when the runner exits; it is repository code and was not changed. "
      + "Every file this controller writes stays below the private TMPDIR.",
    "No browser is downloaded: the executable is passed explicitly and PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 "
      + "keeps the installed package from fetching one. Host browser dependencies are validated by Playwright "
      + "itself and are never bypassed.",
  ];
  save();

  let seq = 0;
  let anyFail = false;
  const ok = (step) => step.status === "passed";

  // ---- prerequisite 1: the exact commit, from a pristine checkout ---------
  // These run before anything is installed, built or launched, so an
  // unauthorised or dirty checkout costs nothing.
  const head = runPrerequisite("verify-head-commit", "git",
    ["rev-parse", "--verify", "--quiet", `${EXPECTED_HEAD}^{commit}`], repo);
  if (head.status !== "passed" || head.stdout !== EXPECTED_HEAD) {
    skip("identity-head", "setup", `${EXPECTED_HEAD} is not an exact commit in ${repo}`, "failed");
    anyFail = true;
    return finish(2, "prerequisite-error");
  }
  // The commit must exist *and* be what this checkout currently holds.
  const current = runPrerequisite("verify-checkout-head", "git", ["rev-parse", "HEAD"], repo);
  if (current.status !== "passed" || current.stdout !== EXPECTED_HEAD) {
    skip("identity-head", "setup",
      `checkout HEAD is ${current.stdout || "unknown"}, expected ${EXPECTED_HEAD}`, "failed");
    anyFail = true;
    return finish(2, "prerequisite-error");
  }
  evidence.head = EXPECTED_HEAD;
  evidence.checkout = {
    head: current.stdout,
    detached: (runPrerequisite("verify-checkout-state", "git", ["status", "--porcelain=v1", "--branch"], repo).stdout || "")
      .split("\n")[0] || null,
  };
  const headTree = runPrerequisite("head-tree", "git", ["rev-parse", `${EXPECTED_HEAD}^{tree}`], repo);
  if (headTree.status !== "passed") { anyFail = true; return finish(2, "prerequisite-error"); }
  evidence.headTree = headTree.stdout;

  const status = runPrerequisite("source-status", "git", ["status", "--porcelain"], repo);
  const tree = parsePorcelain(status.stdout);
  if (status.status !== "passed" || tree.entries.length) {
    skip("source-clean", "setup",
      `checkout is not clean: ${tree.entries.join(" | ") || "git status failed"}`, "failed");
    anyFail = true;
    return finish(2, "prerequisite-error");
  }
  evidence.sourceStatusNoise = tree.noise;
  evidence.steps.push({ id: "source-clean", job: "setup", kind: "check", status: "passed", at: now() });

  // ---- prerequisite 2: the failure baseline stays empty -------------------
  const baselineFile = path.join(repo, "tests/__baseline__/known-fails.txt");
  if (!existsSync(baselineFile)) {
    skip("baseline-empty", "setup", `missing failure baseline: ${baselineFile}`, "failed");
    anyFail = true;
    return finish(2, "prerequisite-error");
  }
  if (readFileSync(baselineFile, "utf8").trim()) {
    skip("baseline-empty", "setup", "nonempty failure baseline", "failed");
    anyFail = true;
    return finish(2, "prerequisite-error");
  }
  evidence.steps.push({ id: "baseline-empty", job: "setup", kind: "check", status: "passed", at: now() });

  // ---- prerequisite 3: the toolchain the repository declares --------------
  const packageJson = JSON.parse(readFileSync(path.join(repo, "package.json"), "utf8"));
  const range = packageJson.engines?.node;
  const satisfies = satisfiesNodeRange(process.version, range);
  if (satisfies === false) {
    skip("toolchain-node", "setup", `node ${process.version} does not satisfy engines.node ${range}`, "failed");
    anyFail = true;
    return finish(2, "prerequisite-error");
  }
  const pnpmVersion = runPrerequisite("toolchain-pnpm", "pnpm", ["--version"], repo);
  if (pnpmVersion.status !== "passed" || pnpmVersion.stdout !== EXPECTED_PACKAGE_MANAGER) {
    skip("toolchain-pnpm", "setup",
      `need pnpm ${EXPECTED_PACKAGE_MANAGER}; got ${pnpmVersion.stdout || "none"}`, "failed");
    anyFail = true;
    return finish(2, "prerequisite-error");
  }
  evidence.environment.pnpm = pnpmVersion.stdout;
  evidence.steps.push({
    id: "toolchain", job: "setup", kind: "check", status: "passed", at: now(),
    node: process.version, pnpm: pnpmVersion.stdout, packageManager: packageJson.packageManager,
    enginesNode: range ?? null,
  });

  // ---- the shipped helpers, imported from this checkout --------------------
  // scripts/local-ci.mjs imports the root `playwright` package, so the root
  // dependencies have to exist before it can be loaded. The coordinator's
  // documented flow installs them first; when they are missing the controller
  // performs the same frozen-lockfile root install itself and retries.
  const localCi = await loadShippedHelpers(repo, { pnpmStore, bootstrapEnv, logsDir });
  const shardServer = await import(pathToFileURL(path.join(repo, "scripts/lib/website-shard-server.mjs")).href);
  const {
    assertPrivateTemporaryRoot, testEnvironment, websiteBrowserAvailable,
    websiteBrowserInventoryCommand, collectWebsiteBrowserInventory, extractPlaywrightTests,
    planWebsiteBrowserShards, websiteBrowserShardCommands, websiteBrowserShardEnv,
    validateWebsiteBrowserShardReport, verifyWebsiteBrowserCoverage, terminateCommandGroup,
  } = localCi;
  const {
    cleanupShardServer, newShardOwnerToken, reserveLoopbackPort, snapshotShardBaseline,
    scanShardProcesses, isPortListening,
  } = shardServer;
  for (const [name, value] of Object.entries({
    assertPrivateTemporaryRoot, testEnvironment, websiteBrowserAvailable, websiteBrowserInventoryCommand,
    collectWebsiteBrowserInventory, extractPlaywrightTests, planWebsiteBrowserShards,
    websiteBrowserShardCommands, websiteBrowserShardEnv, validateWebsiteBrowserShardReport,
    verifyWebsiteBrowserCoverage, terminateCommandGroup, cleanupShardServer, newShardOwnerToken,
    reserveLoopbackPort, snapshotShardBaseline, scanShardProcesses, isPortListening,
  })) {
    if (!(value instanceof Function)) die(`shipped helper ${name} is missing from the checkout`);
  }
  evidence.limits.maxShards = localCi.WEBSITE_BROWSER_SHARD_COUNT;
  save();

  // ---- child environment: an allowlist, never the host environment --------
  const childEnv = {
    ...testEnvironment(process.env, {
      HOME: home, DATA_DIR: dataDir, TMPDIR: tmpdir, XDG_CACHE_HOME: xdgCache,
      npm_config_cache: npmCache, npm_config_update_notifier: "false",
    }),
    CI: "true",
    NEXT_TELEMETRY_DISABLED: "1",
    PLAYWRIGHT_BROWSERS_PATH: browsersPath,
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1",
    WEBSITE_CHROMIUM_EXECUTABLE: browser,
  };

  let interrupted = null;
  let child = null;
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      interrupted = signal;
      if (child?.pid) { try { process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ } }
    });
  }

  /**
   * One supervised command, shaped like the shipped runner: its own log, a
   * hard budget, a silence watchdog, process-group teardown and a recorded
   * exit status. A command that exceeds either budget is killed and fails.
   */
  async function runCommand(id, { cmd, args, cwd, env = {}, timeoutMs = COMMAND_BUDGET_MS, silenceMs = SILENCE_WATCHDOG_MS }) {
    const step = {
      id, kind: "command", argv: [cmd, ...args], cwd,
      envKeys: Object.keys(env).sort(),
      startedAt: null, endedAt: null, durationMs: null,
      exitCode: null, signal: null, spawnError: null, status: "running",
      stdoutStderrLog: null, logSha256: null,
    };
    evidence.steps.push(step);
    if (interrupted) { step.status = "not-run"; step.reason = `interrupted by ${interrupted}`; save(); return step; }
    try { assertPrivateTemporaryRoot(gateRoot); }
    catch (error) {
      step.spawnError = `private temporary root invalid before command: ${error.message}`;
      step.status = "failed"; anyFail = true; save(); return step;
    }
    const log = path.join(logsDir, `${String(++seq).padStart(2, "0")}-${id}.log`);
    step.stdoutStderrLog = log;
    step.startedAt = now();
    const startedMs = Date.now();
    save();
    const fd = openSync(log, "w");
    console.log(`website-checkpoint: start ${id}`);
    let timer;
    let watchdog;
    let lastBytes = 0;
    let lastProgress = Date.now();
    await new Promise((resolve) => {
      try {
        child = spawn(cmd, args, {
          cwd, env: { ...childEnv, ...env }, detached: true,
          stdio: ["ignore", fd, fd],
        });
      } catch (error) { step.spawnError = String(error); resolve(); return; }
      timer = setTimeout(() => {
        step.spawnError = `command exceeded ${timeoutMs}ms budget`;
        try { process.kill(-child.pid, "SIGKILL"); } catch { /* child already exited */ }
      }, timeoutMs);
      watchdog = setInterval(() => {
        const bytes = statSync(log).size;
        if (bytes !== lastBytes) { lastBytes = bytes; lastProgress = Date.now(); }
        if (Date.now() - lastProgress > silenceMs) {
          step.spawnError = `no command output for ${silenceMs}ms`;
          try { process.kill(-child.pid, "SIGKILL"); } catch { /* child already exited */ }
        }
      }, 30_000);
      child.on("error", (error) => { step.spawnError = String(error); resolve(); });
      child.on("close", (code, signal) => { step.exitCode = code; step.signal = signal; resolve(); });
    });
    clearTimeout(timer);
    clearInterval(watchdog);
    if (child?.pid) {
      try { terminateCommandGroup(child.pid); }
      catch (error) { step.spawnError = `command group cleanup failed: ${error.message}`; }
    }
    child = null;
    closeSync(fd);
    try { assertPrivateTemporaryRoot(gateRoot); }
    catch (error) { step.spawnError = `private temporary root invalid after command: ${error.message}`; }
    step.endedAt = now();
    step.durationMs = Date.now() - startedMs;
    step.logSha256 = sha256(log);
    step.status = interrupted ? "interrupted"
      : step.spawnError || step.signal || step.exitCode !== 0 ? "failed" : "passed";
    if (step.status !== "passed") anyFail = true;
    evidence.commands.push({
      id, argv: step.argv, cwd: step.cwd, exitCode: step.exitCode, signal: step.signal,
      durationMs: step.durationMs, status: step.status, log: step.stdoutStderrLog, logSha256: step.logSha256,
    });
    save();
    console.log(`website-checkpoint: ${step.status} ${id} (${step.exitCode}) in ${step.durationMs}ms`);
    return step;
  }

  /** Runs a command and returns its captured output (trimmed). */
  async function capture(id, cmd, args, cwd) {
    const step = await runCommand(id, { cmd, args, cwd });
    const text = step.stdoutStderrLog && existsSync(step.stdoutStderrLog)
      ? readFileSync(step.stdoutStderrLog, "utf8").trim() : "";
    return { step, text };
  }

  function skip(id, job, reason, kind = "skipped") {
    evidence.steps.push({ id, job, kind: "marker", status: kind, reason, at: now() });
    save();
  }

  /**
   * Splits porcelain output into real status entries and anything else git
   * printed. Only status entries count as a dirty tree; unrelated git output is
   * recorded so it can be read, never silently swallowed.
   */
  function parsePorcelain(text) {
    const lines = text.split("\n").filter(Boolean);
    const entries = lines.filter((line) => /^[ MADRCU?!][ MADRCU?!] /.test(line));
    const noise = lines.filter((line) => !/^[ MADRCU?!][ MADRCU?!] /.test(line));
    return { entries, noise };
  }
  /**
   * A short, read-only prerequisite command. These run before the shipped
   * helpers are loaded, so they use the bootstrap environment and a plain
   * synchronous spawn; no budget, watchdog or log file is needed for a git
   * query that must answer before anything else happens.
   */
  function runPrerequisite(id, cmd, args, cwd) {
    const result = spawnSync(cmd, args, {
      cwd, env: bootstrapEnv, timeout: 30_000, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
    });
    const step = {
      id, kind: "command", argv: [cmd, ...args], cwd,
      exitCode: result.status ?? null, signal: result.signal ?? null,
      spawnError: result.error ? String(result.error) : null,
      stdout: (result.stdout || "").trim(), stderr: (result.stderr || "").trim(),
      status: result.error || result.status !== 0 ? "failed" : "passed",
    };
    evidence.steps.push(step);
    save();
    return step;
  }

  // ---- prerequisite 4: an executable browser ------------------------------
  // A missing browser fails the checkpoint: it is never downloaded and never
  // replaced by a weaker check.
  if (!websiteBrowserAvailable(browser)) {
    skip("browser-available", "setup",
      `required website browser is not an executable file: ${browser}`, "failed");
    anyFail = true;
    return finish(2, "prerequisite-error");
  }
  evidence.steps.push({
    id: "browser-available", job: "setup", kind: "check", status: "passed", at: now(),
    browser, browsersPath,
  });

  // The shipped worker count is the cap; the controller never raises it.
  const websiteConfig = readFileSync(path.join(web, "playwright.config.mjs"), "utf8");
  const workersMatch = /workers:\s*(\d+)/.exec(websiteConfig);
  const shippedWorkers = workersMatch ? Number(workersMatch[1]) : null;
  if (shippedWorkers !== null && shippedWorkers > 2) {
    skip("worker-cap", "setup", `shipped website config asks for ${shippedWorkers} workers (cap is 2)`, "failed");
    anyFail = true;
    return finish(2, "prerequisite-error");
  }
  const testMatch = /testMatch:\s*\[([^\]]*)\]/.exec(websiteConfig);
  evidence.configuredTestMatch = testMatch
    ? testMatch[1].split(",").map((entry) => entry.trim().replace(/^["']|["']$/g, "")).filter(Boolean) : null;
  evidence.steps.push({
    id: "worker-cap", job: "setup", kind: "check", status: "passed", at: now(),
    shippedWorkers, cap: 2, note: "the controller passes no worker override",
  });

  // ---- the existing website job: install, install, build ------------------
  const installArgs = ["install", "--frozen-lockfile"];
  if (pnpmStore) installArgs.push("--store-dir", pnpmStore);
  const buildSteps = [
    { id: "pnpm-install-root", cmd: "pnpm", args: installArgs, cwd: repo },
    { id: "pnpm-install-website", cmd: "pnpm", args: installArgs, cwd: web },
    { id: "website-build", cmd: "pnpm", args: ["run", "build"], cwd: web },
  ];
  for (const step of buildSteps) {
    const result = await runCommand(step.id, { cmd: step.cmd, args: step.args, cwd: step.cwd });
    if (!ok(result)) {
      skip("website-browser-inventory", "website-build", "website build did not pass", "not-run");
      anyFail = true;
      return finish(1, "failed");
    }
  }

  // The pinned Playwright package that will actually drive the browser.
  const pinnedPlaywright = path.join(web, "node_modules/@playwright/test/package.json");
  if (!existsSync(pinnedPlaywright)) {
    skip("pinned-playwright", "website-build", `missing ${pinnedPlaywright}`, "failed");
    anyFail = true;
    return finish(1, "failed");
  }
  evidence.pinnedPlaywright = JSON.parse(readFileSync(pinnedPlaywright, "utf8")).version;
  const pinnedCore = path.join(web, "node_modules/playwright-core/browsers.json");
  if (existsSync(pinnedCore)) {
    try {
      const browsers = JSON.parse(readFileSync(pinnedCore, "utf8")).browsers || [];
      evidence.pinnedChromiumRevision = browsers.find((entry) => entry.name === "chromium")?.revision ?? null;
    } catch { evidence.pinnedChromiumRevision = null; }
  }
  const revisionMatch = /chromium-(\d+)/.exec(browser);
  evidence.browserRevisionDirectory = revisionMatch ? Number(revisionMatch[1]) : null;
  evidence.steps.push({
    id: "pinned-playwright", job: "website-build", kind: "check", status: "passed", at: now(),
    version: evidence.pinnedPlaywright,
    pinnedChromiumRevision: evidence.pinnedChromiumRevision ?? null,
    browserRevisionDirectory: evidence.browserRevisionDirectory,
    executable: browser,
  });

  // ---- discovery: the complete configured inventory -----------------------
  const inventoryFile = path.join(reportRoot, "inventory.json");
  rmSync(inventoryFile, { force: true });
  const [invId, invCmd, invArgs, invOpts] = websiteBrowserInventoryCommand(web, browser, inventoryFile);
  const inventoryStep = await runCommand(invId, {
    cmd: invCmd, args: invArgs, cwd: invOpts.cwd, env: invOpts.env,
  });
  if (!ok(inventoryStep)) {
    skip("verify-website-browser-reports", "website-build", "website browser inventory did not pass", "not-run");
    anyFail = true;
    return finish(1, "failed");
  }
  if (!existsSync(inventoryFile) || statSync(inventoryFile).mtimeMs < Date.parse(inventoryStep.startedAt) - 1000) {
    skip("verify-website-browser-reports", "website-build", "missing or stale website browser inventory report", "not-run");
    anyFail = true;
    return finish(1, "failed");
  }
  const discovered = collectWebsiteBrowserInventory(JSON.parse(readFileSync(inventoryFile, "utf8")));
  evidence.websiteBrowserInventory = discovered.tests.map((entry) => entry.key);
  evidence.websiteBrowserFiles = discovered.files;
  save();

  // ---- the deterministic shard plan (shipped helper) ----------------------
  let shards;
  try {
    shards = await planWebsiteBrowserShards(discovered.tests, async (shard) => {
      const planFile = path.join(reportRoot, `plan-${shard.total}-${shard.index}.json`);
      rmSync(planFile, { force: true });
      const [id, cmd, args, options] = websiteBrowserInventoryCommand(web, browser, planFile);
      const step = await runCommand(`${id}-plan-${shard.total}-${shard.index}`, {
        cmd, args, cwd: options.cwd, env: options.env,
      });
      if (!ok(step)) throw new Error("website browser shard planning failed");
      if (!existsSync(planFile) || statSync(planFile).mtimeMs < Date.parse(step.startedAt) - 1000) {
        throw new Error("missing or stale website browser shard plan");
      }
      return extractPlaywrightTests(JSON.parse(readFileSync(planFile, "utf8")));
    });
  } catch (error) {
    skip("verify-website-browser-reports", "website-build", error.message, "failed");
    anyFail = true;
    return finish(1, "failed");
  }
  evidence.websiteBrowserShards = shards.map((entry) => entry.shard);
  save();

  // ---- the shards: sequential, each with its own server and cleanup ------
  const shardCommands = websiteBrowserShardCommands(web, shards, {
    browser, outputRoot, reportRoot, ownerToken: newShardOwnerToken,
  });
  const shardResults = [];
  let dead = false;
  let shardValidationError = null;

  for (const [shardId, cmd, args, shardOpts] of shardCommands) {
    if (dead) {
      skip(shardId, "website-build", "earlier website browser shard did not pass", "not-run");
      continue;
    }
    rmSync(shardOpts.reportFile, { force: true });
    rmSync(shardOpts.server.stateFile, { force: true });

    // A free loopback port is reserved immediately before the shard starts, so
    // the shard still owns it; the fixed port 3100 is never used.
    const port = await reserveLoopbackPort();
    const baseline = snapshotShardBaseline();
    const shardStartedMs = Date.now();

    const step = await runCommand(shardId, {
      cmd, args, cwd: shardOpts.cwd,
      env: websiteBrowserShardEnv(shardOpts, port),
      timeoutMs: SHARD_COMMAND_BUDGET_MS,
    });

    // Cleanup runs whatever ended the shard: pass, failure, budget or signal.
    const cleanupStep = await websiteBrowserShardCleanupStep(shardId, shardOpts, port, cleanupShardServer, { baseline });
    cleanupStep.at = now();
    evidence.steps.push(cleanupStep);
    save();

    // Independent residual check: the port must be free and no process may
    // still carry this shard's owner token.
    let residual;
    try {
      const scan = scanShardProcesses(shardOpts.server.owner, { baseline });
      const listening = await isPortListening("127.0.0.1", port);
      residual = {
        id: `${shardId}-residual`, job: "website-build", kind: "check", at: now(),
        port, owner: shardOpts.server.owner,
        owned: scan.owned, uncertain: scan.uncertain, portListening: Boolean(listening),
        status: scan.owned.length === 0 && !listening ? "passed" : "failed",
        reason: scan.owned.length === 0 && !listening ? null
          : `residual shard state: owned=${scan.owned.length} portListening=${Boolean(listening)}`,
      };
    } catch (error) {
      residual = {
        id: `${shardId}-residual`, job: "website-build", kind: "check", at: now(),
        port, status: "failed", reason: `residual check could not be established: ${error.message}`,
      };
    }
    evidence.steps.push(residual);
    evidence.residual.push(residual);
    save();

    const shardElapsedMs = Date.now() - shardStartedMs;
    evidence.shardTimings.push({
      shard: shardOpts.shard, elapsedMs: shardElapsedMs, envelopeMs: SHARD_ENVELOPE_MS,
    });
    if (shardElapsedMs > SHARD_ENVELOPE_MS) {
      residual.status = "failed";
      residual.reason = `shard exceeded the ${SHARD_ENVELOPE_MS}ms envelope including teardown`;
      save();
    }

    if (residual.status !== "passed") { anyFail = true; dead = true; continue; }
    if (cleanupStep.status !== "passed") { anyFail = true; dead = true; continue; }
    if (!ok(step)) { dead = true; continue; }
    try {
      const validated = validateWebsiteBrowserShardReport(
        shardOpts.reportFile, Date.parse(step.startedAt), step.exitCode, step.signal,
      );
      shardResults.push(validated);
      evidence.reports.push({ file: validated.file, sha256: validated.sha256, tests: validated.tests });
      save();
    } catch (error) {
      dead = true;
      shardValidationError = error;
    }
  }
  if (shardValidationError) {
    skip("verify-website-browser-reports", "website-build", shardValidationError.message, "failed");
    anyFail = true;
    return finish(1, "failed");
  }
  if (dead) {
    skip("verify-website-browser-reports", "website-build", "one or more website browser shards failed", "failed");
    anyFail = true;
    return finish(1, "failed");
  }

  // ---- coverage: the executed union must equal the discovered inventory ----
  let coverage;
  try {
    coverage = verifyWebsiteBrowserCoverage(discovered.tests, shardResults);
  } catch (error) {
    skip("verify-website-browser-reports", "website-build", error.message, "failed");
    anyFail = true;
    return finish(1, "failed");
  }
  evidence.websiteBrowserCoverage = coverage;
  evidence.steps.push({
    id: "verify-website-browser-reports", job: "website-build", kind: "check", status: "passed", at: now(),
    totalTests: coverage.totalTests, shards: coverage.shards,
  });
  save();

  // The exact list and the actual JSON coverage proof, side by side.
  const coverageProof = {
    schema: "durindoor-website-checkpoint-coverage/1",
    generatedAt: now(),
    head: EXPECTED_HEAD,
    inventoryFile, inventorySha256: sha256(inventoryFile),
    inventoryKeys: discovered.tests.map((entry) => entry.key),
    inventoryFiles: discovered.files,
    shards: shardCommands.map(([shardId, , , shardOpts]) => ({
      id: shardId,
      shard: shardOpts.shard,
      reportFile: shardOpts.reportFile,
      reportSha256: existsSync(shardOpts.reportFile) ? sha256(shardOpts.reportFile) : null,
      tests: shardResults.find((entry) => entry.file === shardOpts.reportFile)?.entries.map((entry) => entry.key) ?? [],
    })),
    coverage,
  };
  writeFileSync(path.join(reportRoot, "coverage.json"), JSON.stringify(coverageProof, null, 2) + "\n");

  // Nothing tracked may have changed, and nothing of ours may be left running.
  const tracked = await capture("post-run-tracked-status", "git", ["status", "--porcelain", "--untracked-files=no"], repo);
  const trackedTree = parsePorcelain(tracked.text);
  evidence.postRunTrackedStatus = trackedTree.entries;
  evidence.postRunTrackedNoise = trackedTree.noise;
  if (!ok(tracked.step) || trackedTree.entries.length) {
    skip("tracked-tree-clean", "website-build",
      `the run changed tracked files: ${trackedTree.entries.join(" | ")}`, "failed");
    anyFail = true;
  } else {
    evidence.steps.push({ id: "tracked-tree-clean", job: "website-build", kind: "check", status: "passed", at: now() });
  }

  const leftover = await capture("post-run-full-status", "git", ["status", "--porcelain"], repo);
  evidence.postRunStatus = parsePorcelain(leftover.text).entries;
  save();

  const bad = anyFail || evidence.steps.some((step) => ["failed", "not-run", "interrupted"].includes(step.status));
  return finish(bad ? 1 : 0, bad ? "failed" : "passed");
}

main().catch((error) => {
  console.error(`website-checkpoint: ${error.stack || error.message}`);
  evidence.endedAt = now();
  evidence.status = "failed";
  save();
  process.exitCode = 1;
});
