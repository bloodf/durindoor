import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { analyzeVitestReport, printAnalysis } from "./verify-no-regression.mjs";
import { verifyBaselineDiff } from "./verify-baseline-diff.mjs";
import { writeDiagnosticJunit, writeJunitReport } from "./junit.mjs";
import {
  combineBatchReports, fullBatchArgs, mandatoryTestInventory, missingFromDiscovery, partitionInventory,
} from "./full-batches.mjs";

import { validateCompletedReportStates } from "./report-states.mjs";

const testsDir = fileURLToPath(new URL("../", import.meta.url));
const repoRoot = path.resolve(testsDir, "..");
const reportPath = path.join(testsDir, ".test-results.json");
const junitPath = path.join(testsDir, ".test-results.junit.xml");
const inventoryPath = path.join(testsDir, ".full-inventory.json");
const batchReportPath = (index) => path.join(testsDir, `.full-batch-${index + 1}.json`);

// Every command in the gate has a five-minute ceiling, including kill grace.
export const COMMAND_TIMEOUT_MS = 300_000;

export function readFreshReport(file, startedAt) {
  if (!fs.existsSync(file)) throw new Error("Vitest did not create a JSON report");
  const stat = fs.statSync(file);
  if (stat.mtimeMs < startedAt - 1000) throw new Error("Vitest JSON report is stale");
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`Vitest JSON report is not parseable: ${error.message}`);
  }
}

export function validateVitestExecution(report, exitCode, signal = null) {
  if (signal) throw new Error(`Vitest terminated by signal ${signal}`);
  if (!Array.isArray(report?.testResults)) throw new Error("Vitest report has no testResults[]");
  if (![0, 1].includes(exitCode)) throw new Error(`Vitest exited with infrastructure status ${exitCode}`);
  if (report.testResults.length === 0) throw new Error("Vitest collected zero test suites");
  validateCompletedReportStates(report);
  const assertions = report.testResults.flatMap((suite) => suite.assertionResults || []);
  if (assertions.length === 0) throw new Error("Vitest collected zero tests");
  const collectionFailures = report.testResults.filter(
    (suite) => suite.status === "failed"
      && (!Array.isArray(suite.assertionResults) || !suite.assertionResults.some((test) => test.status === "failed")),
  );
  const runtimeErrors = Number(report.numRuntimeErrorTestSuites || 0)
    + (Array.isArray(report.unhandledErrors) ? report.unhandledErrors.length : 0);
  const assertionFailures = assertions.filter((test) => test.status === "failed").length;
  if (collectionFailures.length > 0) throw new Error(`Vitest collection failed in ${collectionFailures.length} suite(s)`);
  if (runtimeErrors > 0) throw new Error(`Vitest reported ${runtimeErrors} runtime error(s)`);
  if (exitCode === 0 && assertionFailures > 0) throw new Error("Vitest exited 0 despite failed assertions");
  if (exitCode === 1 && assertionFailures === 0) throw new Error("Vitest exited 1 without assertion failures");
  if (report.success === true && assertionFailures > 0) throw new Error("Vitest report marks failed assertions successful");
  if (report.success === false && exitCode === 0) throw new Error("Vitest report/exit status mismatch");
}

/**
 * A batch may only be treated as "finished, just unsuccessful" when the
 * supervisor proved the whole process group came down on its own: no spawn or
 * cleanup error, no command ceiling, no terminating signal, and a real integer
 * exit status. Anything else leaves the teardown unknown, and an unknown
 * teardown must stop the inventory rather than let the remaining independent
 * batches run on a machine that may still hold live fork workers.
 *
 * The exit status itself is part of the proof: only the ordinary Vitest
 * statuses may be treated as a finished run — 0 (everything green) or 1 (tests
 * failed). Any other integer is an infrastructure exit (bad flag, crashed
 * runner, missing binary), so the batch never produced a trustworthy result.
 */
export function isSafeCompletedBatch(result) {
  if (!result || typeof result !== "object") return false;
  if (result.error) return false;
  if (result.timedOut === true) return false;
  if (result.signal !== null && result.signal !== undefined) return false;
  if (!Number.isInteger(result.code)) return false;
  return result.code === 0 || result.code === 1;
}

/**
 * Structural gate for one batch report. Everything checked here decides whether
 * the report may be trusted as the completed run of exactly this batch. A
 * failure is a hard stop, never a continuable test failure: the remaining
 * independent batches must not run on top of a report that may not describe
 * this batch at all.
 */
export function assertBatchReportStructure(report, exitCode, signal = null,
  { expectedFiles = null, testsRoot = null } = {}) {
  if (signal) throw new Error(`Vitest terminated by signal ${signal}`);
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    throw new Error("Vitest report is not a JSON object");
  }
  if (!Array.isArray(report.testResults)) throw new Error("Vitest report has no testResults[]");
  if (![0, 1].includes(exitCode)) throw new Error(`Vitest exited with infrastructure status ${exitCode}`);
  if (report.testResults.length === 0) throw new Error("Vitest collected zero test suites");
  validateCompletedReportStates(report);
  const assertions = report.testResults.flatMap((suite) => suite.assertionResults || []);
  if (assertions.length === 0) throw new Error("Vitest collected zero tests");
  if (expectedFiles !== null) assertExactBatchInventory(report, expectedFiles, testsRoot);
}

/**
 * A batch report must cover exactly the files the batch command was given —
 * no missing file, no foreign file, no duplicate. A report that covers anything
 * else does not prove this batch ran, so it stops the gate.
 */
export function assertExactBatchInventory(report, expectedFiles, testsRoot) {
  if (typeof testsRoot !== "string" || testsRoot.length === 0) throw new Error("batch inventory root is unknown");
  if (!Array.isArray(expectedFiles) || expectedFiles.length === 0) throw new Error("batch inventory is empty");
  const actual = report.testResults.map((suite) => {
    if (typeof suite.name !== "string" || suite.name.length === 0) throw new Error("Vitest suite has no file name");
    return path.relative(testsRoot, suite.name).split(path.sep).join("/");
  }).sort();
  if (JSON.stringify(actual) !== JSON.stringify([...expectedFiles].sort())) {
    throw new Error(`batch collection mismatch: expected ${expectedFiles.length} file(s), report covers ${actual.length}`);
  }
}

/**
 * Real test-level outcomes that a batch may legitimately finish with. These are
 * results, not unknown states: the batch ran, so the remaining independent
 * batches still produce whole-inventory diagnostics. Returns null when the
 * report shows no such failure.
 */
export function describeContinuableBatchFailure(report) {
  const collectionFailures = report.testResults.filter(
    (suite) => suite.status === "failed"
      && (!Array.isArray(suite.assertionResults) || !suite.assertionResults.some((test) => test.status === "failed")),
  );
  if (collectionFailures.length > 0) return new Error(`Vitest collection failed in ${collectionFailures.length} suite(s)`);
  const runtimeErrors = Number(report.numRuntimeErrorTestSuites || 0)
    + (Array.isArray(report.unhandledErrors) ? report.unhandledErrors.length : 0);
  if (runtimeErrors > 0) return new Error(`Vitest reported ${runtimeErrors} runtime error(s)`);
  return null;
}

/**
 * Report/exit contradictions. A batch whose report and exit status disagree
 * cannot be classified as a test failure, so it stops the gate instead of
 * being recorded and continued.
 */
export function assertConsistentBatchStatus(report, exitCode, { explained = false } = {}) {
  const assertions = report.testResults.flatMap((suite) => suite.assertionResults || []);
  const assertionFailures = assertions.filter((test) => test.status === "failed").length;
  if (exitCode === 0 && assertionFailures > 0) throw new Error("Vitest exited 0 despite failed assertions");
  if (report.success === true && assertionFailures > 0) throw new Error("Vitest report marks failed assertions successful");
  if (report.success === false && exitCode === 0) throw new Error("Vitest report/exit status mismatch");
  // A collection or runtime failure legitimately exits 1 with no failed
  // assertion; without such an explanation exit 1 is unexplained.
  if (exitCode === 1 && assertionFailures === 0 && !explained) {
    throw new Error("Vitest exited 1 without assertion failures");
  }
}

/**
 * Single decision point for one batch: `stop` is a hard stop (malformed,
 * empty, mismatched, contradictory or unexpected-status batch), `failure` is a
 * continuable real collection/runtime failure. Structural checks decide, never
 * the text of an exception.
 */
export function classifyBatchReport(report, { code, signal = null, expectedFiles = null, testsRoot = null } = {}) {
  try {
    assertBatchReportStructure(report, code, signal, { expectedFiles, testsRoot });
  } catch (error) {
    return { stop: error, failure: null };
  }
  const failure = describeContinuableBatchFailure(report);
  try {
    assertConsistentBatchStatus(report, code, { explained: failure !== null });
  } catch (error) {
    return { stop: error, failure: null };
  }
  return { stop: null, failure };
}

function describeBatchFailure({ batch, code, signal, file, error }) {
  const status = signal ? `signal ${signal}` : `exit ${code}`;
  return `batch ${batch} (${status}): ${error.message} — raw report ${file}`;
}

function ensureDiagnosticArtifacts(error) {
  let hasParseableJson = false;
  try {
    JSON.parse(fs.readFileSync(reportPath, "utf8"));
    hasParseableJson = true;
  } catch {}
  if (!hasParseableJson) {
    fs.writeFileSync(reportPath, `${JSON.stringify({
      success: false,
      infrastructureError: error?.stack || error?.message || String(error),
      testResults: [],
    }, null, 2)}\n`);
  }
  if (!fs.existsSync(junitPath)) writeDiagnosticJunit(error, junitPath);
}

// ps works on Linux and Darwin. Zombies cannot execute and may remain until
// their parent (or the host reaper) collects them; they are not live workers.
export function processGroupMembers(pid, timeoutMs = 2000) {
  const result = spawnSync("ps", ["-axo", "pid=,pgid=,stat="], {
    encoding: "utf8", timeout: Math.max(1, Math.min(2000, timeoutMs)), maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) throw new Error(`cannot inspect command process group: ${result.error?.message || result.stderr}`);
  return result.stdout.trim().split("\n").filter(Boolean).map((line) => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)$/);
    if (!match) throw new Error("invalid ps process group inventory");
    return { pid: Number(match[1]), group: Number(match[2]), state: match[3] };
  }).filter((row) => row.group === pid && !row.state.startsWith("Z")).map((row) => row.pid);
}

export async function killGroup(pid, { kill = process.kill, members = processGroupMembers,
  deadline = Date.now() + 5000 } = {}) {
  if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) throw new Error("invalid command process group");
  const failures = [];
  try { kill(-pid, "SIGKILL"); }
  catch (error) { if (error.code !== "ESRCH") failures.push(error); }
  // A failed ps is unknown, not an empty group. Reserve time for one last
  // inventory after the final signal, and retry transient listing failures.
  const finalReserve = Math.min(500, Math.max(0, Math.floor((deadline - Date.now()) / 2)));
  let lastError = null;
  const inspect = (reserve = 0) => {
    try { const live = members(pid, Math.max(1, deadline - reserve - Date.now())); lastError = null; return live; }
    catch (error) { lastError = error; return null; }
  };
  while (Date.now() < deadline - finalReserve) {
    const live = inspect(finalReserve);
    if (live && live.length === 0) return;
    if (live) for (const member of live) {
      if (!Number.isInteger(member) || member <= 1 || member === process.pid) throw new Error("unsafe command group member");
      try { kill(member, "SIGKILL"); }
      catch (error) { if (error.code !== "ESRCH") failures.push(error); }
    }
    const delay = Math.min(10, Math.max(0, deadline - finalReserve - Date.now()));
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
  }
  const final = inspect();
  if (final && final.length === 0) return;
  if (!final) throw new AggregateError([...failures, lastError].filter(Boolean), "command cleanup could not be verified");
  const codes = [...new Set(failures.map((error) => error.code || error.message))].join(", ");
  throw new AggregateError(failures, `command cleanup deadline exceeded; live workers may remain${codes ? ` (${codes})` : ""}`);
}

// Reserve cleanup time inside the command ceiling. Close alone is not proof
// that workers exited; cleanup failures must reach the caller and fail the gate.
export function runSupervised(command, args, { cwd, env = process.env, timeoutMs = COMMAND_TIMEOUT_MS,
  operations = {} } = {}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const deadline = startedAt + timeoutMs;
    const grace = Math.min(5000, timeoutMs / 4);
    let child;
    try {
      child = (operations.spawn || spawn)(command, args, { cwd, env, stdio: "inherit", detached: true });
    } catch (error) {
      resolve({ code: null, signal: null, timedOut: false, error, startedAt, durationMs: 0 });
      return;
    }
    let timedOut = false;
    let finishing = false;
    const finish = async (result) => {
      if (finishing) return;
      finishing = true;
      clearTimeout(timer);
      try {
        if (child.pid) await killGroup(child.pid, { ...operations, deadline: Math.min(deadline, Date.now() + grace) });
      } catch (error) {
        result.error = result.error ? new AggregateError([result.error, error], "command and cleanup failed") : error;
      }
      resolve({ timedOut, startedAt, durationMs: Date.now() - startedAt, ...result });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      void finish({ code: null, signal: null });
    }, Math.max(0, timeoutMs - grace));
    child.on("error", (error) => { void finish({ code: null, signal: null, error }); });
    child.on("close", (code, signal) => { void finish({ code, signal }); });
  });
}

function assertCompleted(label, result) {
  if (result.error) throw result.error;
  if (result.timedOut) throw new Error(`${label} exceeded the ${COMMAND_TIMEOUT_MS}ms command ceiling`);
}

function trackedTestPaths() {
  const result = spawnSync("git", ["ls-files", "-z", "--", "tests"], { cwd: repoRoot, encoding: "utf8" });
  if (result.error || result.status !== 0) {
    throw new Error(`cannot list the tracked test inventory: ${result.error?.message || result.stderr.trim()}`);
  }
  return result.stdout.split("\0").filter(Boolean);
}

async function discoverBatches(vitestBin, env) {
  const result = await runSupervised(process.execPath,
    [vitestBin, "list", "--filesOnly", `--json=${inventoryPath}`], { cwd: testsDir, env });
  assertCompleted("Vitest discovery", result);
  if (result.code !== 0) throw new Error(`Vitest discovery exited ${result.code ?? result.signal}`);
  const batches = partitionInventory(readFreshReport(inventoryPath, result.startedAt), testsDir);
  const mandatory = mandatoryTestInventory(trackedTestPaths(),
    { hasCloud: fs.existsSync(path.join(repoRoot, "cloud")) });
  const missing = missingFromDiscovery(batches, mandatory);
  if (missing.length > 0) {
    throw new Error(`Vitest discovery missed ${missing.length} tracked test file(s): ${missing.slice(0, 5).join(", ")}`);
  }
  return batches;
}

const DEFAULT_PATHS = Object.freeze({ testsRoot: testsDir, reportPath, junitPath, inventoryPath, batchReportPath });

export async function runCi({ env = process.env, operations = {} } = {}) {
  // Every seam below defaults to the trusted production helper; tests inject
  // fakes only to avoid spawning real Vitest commands.
  const {
    discover = discoverBatches,
    supervise = runSupervised,
    verifyBaseline = verifyBaselineDiff,
    log = console.log,
    logError = console.error,
  } = operations;
  const paths = { ...DEFAULT_PATHS, ...(operations.paths || {}) };
  const { testsRoot, reportPath: mergedPath, junitPath: junitFile, inventoryPath: inventoryFile, batchReportPath: batchFile } = paths;

  for (const file of [mergedPath, junitFile, inventoryFile]) fs.rmSync(file, { force: true });
  const vitestBin = fileURLToPath(new URL("../node_modules/vitest/vitest.mjs", import.meta.url));
  const batches = await discover(vitestBin, env);
  log(`test:ci: ${batches.flat().length} files in ${batches.length} sequential batches`);

  const reports = [];
  const batchFailures = [];
  for (let i = 0; i < batches.length; i++) {
    const file = batchFile(i);
    fs.rmSync(file, { force: true });
    log(`test:ci: batch ${i + 1}/${batches.length} start (${batches[i].length} files)`);
    const result = await supervise(process.execPath, fullBatchArgs(testsRoot, batches[i], file), { cwd: testsRoot, env });
    // Spawn failures, unknown teardown and the command ceiling are hard stops.
    assertCompleted(`Vitest batch ${i + 1}`, result);
    // Never continue on an unproven teardown or an unexpected exit status, even
    // when a report file exists and would have validated. Keep the precise
    // supervisor reason and the raw report on disk.
    if (!isSafeCompletedBatch(result)) {
      const reason = result.signal ? `terminated by signal ${result.signal}`
        : Number.isInteger(result.code) ? `exited ${result.code}` : "without a real exit status";
      const message = result.signal || !Number.isInteger(result.code)
        ? `Vitest batch ${i + 1} did not finish with a provably safe process-group teardown (${reason}); raw report ${file}`
        : `Vitest batch ${i + 1} exited with unexpected infrastructure status ${result.code}; raw report ${file}`;
      throw new Error(message);
    }
    // A missing, stale or unparseable report is never a completed batch either.
    const report = readFreshReport(file, result.startedAt);
    // Structural, inventory and report/exit consistency checks decide whether
    // this batch may be treated as a finished run at all. Anything malformed,
    // empty, mismatched or contradictory stops the gate immediately.
    const { stop, failure } = classifyBatchReport(report, {
      code: result.code, signal: result.signal, expectedFiles: batches[i], testsRoot,
    });
    if (stop) {
      throw new Error(`Vitest batch ${i + 1} produced no trustworthy report: ${stop.message} — raw report ${file}`);
    }
    if (failure) {
      // Safe completion + fresh, structurally valid, exact-inventory report: the
      // batch really ran and its failure is a result, not an unknown state.
      // Record it and keep going so the remaining independent batches still
      // produce whole-inventory diagnostics. The recorded failure can never be
      // waived later.
      batchFailures.push({ batch: i + 1, file, code: result.code, signal: result.signal, error: failure });
      logError(`test:ci: batch ${i + 1}/${batches.length} recorded a validation failure: ${failure.message}`);
      logError(`test:ci: continuing with the remaining independent batches; raw report ${file}`);
    }
    log(`test:ci: batch ${i + 1}/${batches.length} finished in ${(result.durationMs / 1000).toFixed(1)}s`);
    reports.push(report);
  }

  // Whole-inventory diagnostics still run whenever every batch report has a
  // valid shape, so a recorded failure cannot be hidden by a combined report,
  // a JUnit file or a baseline that happens to cover the assertions.
  let diagnosticsError = null;
  let regressions = null;
  try {
    const merged = combineBatchReports(batches, reports, testsRoot);
    fs.writeFileSync(mergedPath, `${JSON.stringify(merged)}\n`);
    writeJunitReport(merged, junitFile);
    const analysis = analyzeVitestReport(merged);
    printAnalysis(analysis);
    verifyBaseline();
    regressions = analysis.regressions;
  } catch (error) {
    diagnosticsError = error;
  }

  if (batchFailures.length > 0) {
    const errors = batchFailures.map((failure) => failure.error);
    if (diagnosticsError) errors.push(diagnosticsError);
    if (regressions?.length) errors.push(new Error(`${regressions.length} test regression(s) are outside the baseline`));
    const summary = [
      `${batchFailures.length} batch(es) finished with validation failures; raw batch reports: ${reports.map((_, i) => batchFile(i)).join(", ")}`,
      ...batchFailures.map((failure) => `  - ${describeBatchFailure(failure)}`),
      diagnosticsError ? `  - whole-inventory merge/diagnostics failed: ${diagnosticsError.message}` : null,
    ].filter(Boolean).join("\n");
    throw new AggregateError(errors, summary);
  }
  if (diagnosticsError) throw diagnosticsError;
  if (regressions.length > 0) {
    throw new Error(`${regressions.length} test regression(s) are outside the baseline`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCi().catch((error) => {
    ensureDiagnosticArtifacts(error);
    console.error(`CI test gate failed: ${error.message}`);
    process.exit(1);
  });
}
