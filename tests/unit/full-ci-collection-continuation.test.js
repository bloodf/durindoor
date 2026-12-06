import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COMMAND_TIMEOUT_MS, assertBatchReportStructure, assertExactBatchInventory, classifyBatchReport,
  describeContinuableBatchFailure, isSafeCompletedBatch, runCi, validateVitestExecution,
} from "../__baseline__/run-ci.mjs";
import { FULL_BATCH_COUNT, FULL_BATCH_WORKERS, fullBatchArgs } from "../__baseline__/full-batches.mjs";

const BATCHES = [["a.test.js"], ["b.test.js"], ["c.test.js"]];

const passedSuite = (root, file) => ({
  name: path.join(root, file),
  status: "passed",
  assertionResults: [{ fullName: `${file} completes`, status: "passed" }],
});

// A suite that failed to collect reports no failed assertion, so only the
// collection check can catch it.
const collectionFailedSuite = (root, file) => ({
  name: path.join(root, file),
  status: "failed",
  assertionResults: [{ fullName: `${file} loads`, status: "passed" }],
});

const assertionFailedSuite = (root, file) => ({
  name: path.join(root, file),
  status: "failed",
  assertionResults: [{ fullName: `${file} completes`, status: "failed", failureMessages: ["boom"] }],
});

const healthyReport = (root, files) => ({
  success: true,
  numTotalTestSuites: files.length,
  numPassedTestSuites: files.length,
  testResults: files.map((file) => passedSuite(root, file)),
});

const withFirstSuite = (build) => (root, files) => ({
  success: false,
  numTotalTestSuites: files.length,
  numFailedTestSuites: 1,
  testResults: files.map((file, index) => (index === 0 ? build(root, file) : passedSuite(root, file))),
});

const collectionFailureReport = withFirstSuite(collectionFailedSuite);
const assertionFailureReport = withFirstSuite(assertionFailedSuite);
const runtimeErrorReport = (root, files) => ({
  ...healthyReport(root, files),
  success: false,
  numRuntimeErrorTestSuites: 1,
});

const dirs = [];
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true });
});

// Builds a gate whose batch commands are simulated. No Vitest process, browser,
// build or network is involved: the supervisor only writes the batch report the
// real Vitest JSON reporter would have written, and returns the real
// runSupervised result shape. The fake is bounded: an unplanned batch command
// throws instead of silently succeeding.
function createGate(plans) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-ci-continuation-"));
  dirs.push(root);
  const paths = {
    testsRoot: root,
    reportPath: path.join(root, ".test-results.json"),
    junitPath: path.join(root, ".test-results.junit.xml"),
    inventoryPath: path.join(root, ".full-inventory.json"),
    batchReportPath: (index) => path.join(root, `.full-batch-${index + 1}.json`),
  };
  const calls = [];
  const errors = [];
  const verifyBaseline = vi.fn();

  const supervise = async (command, args) => {
    const index = calls.length;
    calls.push({ command, args, cwd: root });
    const plan = plans[index];
    if (!plan) throw new Error(`unexpected batch command ${index + 1}`);
    const startedAt = Date.now();
    const { report, stale = false, ...outcome } = plan;
    const file = paths.batchReportPath(index);
    if (report !== null) {
      const body = report === undefined ? healthyReport(root, BATCHES[index]) : report(root, BATCHES[index]);
      fs.writeFileSync(file, typeof body === "string" ? body : JSON.stringify(body));
      if (stale) {
        const old = new Date(Date.now() - 60_000);
        fs.utimesSync(file, old, old);
      }
    }
    return { code: 0, signal: null, timedOut: false, ...outcome, startedAt, durationMs: 12 };
  };

  const run = () => runCi({
    operations: {
      discover: async () => BATCHES,
      supervise,
      verifyBaseline,
      paths,
      log: () => {},
      logError: (message) => errors.push(message),
    },
  });

  const batchReport = (index) => JSON.parse(fs.readFileSync(paths.batchReportPath(index), "utf8"));
  const merged = () => JSON.parse(fs.readFileSync(paths.reportPath, "utf8"));
  return { root, paths, calls, errors, verifyBaseline, run, batchReport, merged };
}

describe("full checkpoint continuation after safe collection errors", () => {
  it("runs every later independent batch after a collection failure and still fails the gate", async () => {
    const gate = createGate([{ report: collectionFailureReport, code: 1 }, {}, {}]);

    await expect(gate.run()).rejects.toThrow(/collection failed/);

    // The whole inventory ran: batch 1 no longer aborts batches 2 and 3.
    expect(gate.calls).toHaveLength(3);
    expect(gate.errors.join("\n")).toMatch(/recorded a validation failure/);
    expect(gate.errors.join("\n")).toMatch(/continuing with the remaining independent batches/);
  });

  it("keeps the raw failing batch report and never reports a combined success", async () => {
    const gate = createGate([{ report: collectionFailureReport, code: 1 }, {}, {}]);

    await expect(gate.run()).rejects.toThrow(/batch 1 \(exit 1\)/);

    expect(gate.batchReport(0).testResults[0].status).toBe("failed");
    expect(gate.merged().success).toBe(false);
    // Whole-inventory diagnostics still ran over the valid report shapes.
    expect(gate.verifyBaseline).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(gate.paths.junitPath)).toBe(true);
  });

  it("records runtime error statuses as failures and continues", async () => {
    const gate = createGate([{}, { report: runtimeErrorReport, code: 1 }, {}]);

    await expect(gate.run()).rejects.toThrow(/1 runtime error\(s\)/);
    expect(gate.calls).toHaveLength(3);
  });

  it("continues after an assertion failure and still fails on the regression", async () => {
    const gate = createGate([{ report: assertionFailureReport, code: 1 }, {}, {}]);

    await expect(gate.run()).rejects.toThrow(/test regression\(s\) are outside the baseline/);
    expect(gate.calls).toHaveLength(3);
    expect(gate.verifyBaseline).toHaveBeenCalledTimes(1);
  });

  it("passes when every batch is healthy and the merged report covers the inventory", async () => {
    const gate = createGate([{}, {}, {}]);

    await expect(gate.run()).resolves.toBeUndefined();

    expect(gate.calls).toHaveLength(3);
    expect(gate.errors).toEqual([]);
    expect(gate.merged().success).toBe(true);
    expect(gate.merged().testResults.map((suite) => path.basename(suite.name)).sort())
      .toEqual(["a.test.js", "b.test.js", "c.test.js"]);
    expect(gate.verifyBaseline).toHaveBeenCalledTimes(1);
  });

  it("preserves the canonical batch command shape", async () => {
    const gate = createGate([{}, {}, {}]);
    await gate.run();

    expect(FULL_BATCH_COUNT).toBe(12);
    expect(FULL_BATCH_WORKERS).toBe(4);
    expect(COMMAND_TIMEOUT_MS).toBe(300_000);
    for (const [index, call] of gate.calls.entries()) {
      expect(call.command).toBe(process.execPath);
      expect(call.args).toEqual(fullBatchArgs(gate.root, BATCHES[index], gate.paths.batchReportPath(index)));
      expect(call.args).toContain("--maxWorkers=4");
      expect(call.args).toContain("--pool=forks");
      expect(call.args).toContain("--isolate");
    }
  });

  it.each([
    ["a terminating signal", { signal: "SIGKILL", code: null }, /terminated by signal SIGKILL/],
    ["the command ceiling", { timedOut: true, code: null }, /command ceiling/],
    ["an unknown teardown", { error: new Error("command cleanup could not be verified"), code: null }, /cleanup could not be verified/],
    ["a spawn failure", { error: new Error("spawn ENOENT"), code: null }, /spawn ENOENT/],
  ])("stops instead of continuing after %s", async (_label, outcome, expected) => {
    const gate = createGate([outcome, {}, {}]);

    await expect(gate.run()).rejects.toThrow(expected);
    expect(gate.calls).toHaveLength(1);
    expect(gate.errors).toEqual([]);
  });

  it("stops after a missing, stale, unparseable or unproven batch result", async () => {
    const missing = createGate([{ report: null }, {}, {}]);
    await expect(missing.run()).rejects.toThrow(/did not create a JSON report/);
    expect(missing.calls).toHaveLength(1);

    const stale = createGate([{ stale: true }, {}, {}]);
    await expect(stale.run()).rejects.toThrow(/stale/);
    expect(stale.calls).toHaveLength(1);

    const unparseable = createGate([{ report: () => '{"success":true,"testResults":[' }, {}, {}]);
    await expect(unparseable.run()).rejects.toThrow(/not parseable/);
    expect(unparseable.calls).toHaveLength(1);

    // A healthy-looking report is still not a safe completion without a real
    // exit status: the teardown was never proven.
    const unproven = createGate([{ code: null }, {}, {}]);
    await expect(unproven.run()).rejects.toThrow(/provably safe process-group teardown/);
    expect(unproven.calls).toHaveLength(1);
  });

  it("stops on a malformed parseable JSON batch report", async () => {
    // Parseable JSON that is not a report at all: no testResults[], and a
    // top-level array. Neither may be treated as a finished batch.
    const noResults = createGate([{ report: () => '{"success":true,"numTotalTestSuites":1}' }, {}, {}]);
    await expect(noResults.run()).rejects.toThrow(/no trustworthy report: Vitest report has no testResults\[\]/);
    expect(noResults.calls).toHaveLength(1);
    expect(noResults.errors).toEqual([]);
    expect(fs.existsSync(noResults.paths.reportPath)).toBe(false);
    expect(fs.existsSync(noResults.paths.batchReportPath(0))).toBe(true);

    const arrayReport = createGate([{ report: () => "[]" }, {}, {}]);
    await expect(arrayReport.run()).rejects.toThrow(/not a JSON object/);
    expect(arrayReport.calls).toHaveLength(1);
  });

  it("stops on an empty batch report instead of continuing the inventory", async () => {
    const zeroSuites = createGate([{ report: () => ({ success: true, testResults: [] }) }, {}, {}]);
    await expect(zeroSuites.run()).rejects.toThrow(/zero test suites/);
    expect(zeroSuites.calls).toHaveLength(1);
    expect(zeroSuites.errors).toEqual([]);

    const zeroTests = createGate([{
      report: (root, files) => ({
        success: true,
        testResults: files.map((file) => ({ name: path.join(root, file), status: "passed", assertionResults: [] })),
      }),
    }, {}, {}]);
    await expect(zeroTests.run()).rejects.toThrow(/zero tests/);
    expect(zeroTests.calls).toHaveLength(1);
  });

  it("stops when a batch report does not cover exactly its own batch", async () => {
    // A foreign file in the report means this batch never proved it ran the
    // files it was given; it may not be recorded and continued.
    const gate = createGate([
      { report: (root) => ({ success: false, testResults: [collectionFailedSuite(root, "other.test.js")] }), code: 1 },
      {},
      {},
    ]);

    await expect(gate.run()).rejects.toThrow(/no trustworthy report: batch collection mismatch/);
    expect(gate.calls).toHaveLength(1);
    expect(gate.errors).toEqual([]);
    // No empty collection pass may be written in place of the real failure.
    expect(fs.existsSync(gate.paths.reportPath)).toBe(false);
    expect(fs.existsSync(gate.paths.batchReportPath(0))).toBe(true);

    const duplicated = createGate([
      { report: (root, files) => ({
        success: true,
        testResults: [...files, ...files].map((file) => passedSuite(root, file)),
      }) },
      {},
      {},
    ]);
    await expect(duplicated.run()).rejects.toThrow(/batch collection mismatch/);
    expect(duplicated.calls).toHaveLength(1);
  });

  it("stops on a report whose status contradicts its own outcome", async () => {
    const gate = createGate([
      { report: (root, files) => ({ ...assertionFailureReport(root, files), success: true }), code: 1 },
      {},
      {},
    ]);

    await expect(gate.run()).rejects.toThrow(/marks failed assertions successful/);
    expect(gate.calls).toHaveLength(1);
    expect(gate.errors).toEqual([]);
    expect(fs.existsSync(gate.paths.reportPath)).toBe(false);
  });

  it("stops when the exit status contradicts the report", async () => {
    const greenWithFailedAssertions = createGate([{ report: assertionFailureReport, code: 0 }, {}, {}]);
    await expect(greenWithFailedAssertions.run()).rejects.toThrow(/exited 0 despite failed assertions/);
    expect(greenWithFailedAssertions.calls).toHaveLength(1);

    const failedExitGreenReport = createGate([{ report: (root, files) => ({ ...healthyReport(root, files), success: false }), code: 0 }, {}, {}]);
    await expect(failedExitGreenReport.run()).rejects.toThrow(/report\/exit status mismatch/);
    expect(failedExitGreenReport.calls).toHaveLength(1);

    const unexplainedExitOne = createGate([{ report: healthyReport, code: 1 }, {}, {}]);
    await expect(unexplainedExitOne.run()).rejects.toThrow(/exited 1 without assertion failures/);
    expect(unexplainedExitOne.calls).toHaveLength(1);
  });

  it("stops on an unexpected infrastructure exit status", async () => {
    const gate = createGate([{ code: 2 }, {}, {}]);

    await expect(gate.run()).rejects.toThrow(/unexpected infrastructure status 2/);
    expect(gate.calls).toHaveLength(1);
    expect(gate.errors).toEqual([]);
    expect(fs.existsSync(gate.paths.batchReportPath(0))).toBe(true);
    expect(fs.existsSync(gate.paths.reportPath)).toBe(false);
  });

  it("never waives a recorded batch failure through the empty baseline", async () => {
    const knownFails = fs.readFileSync(new URL("../__baseline__/known-fails.txt", import.meta.url), "utf8").trim();
    expect(knownFails).toBe("");

    const gate = createGate([{ report: collectionFailureReport, code: 1 }, {}, {}]);
    await expect(gate.run()).rejects.toThrow(/collection failed/);
    expect(gate.verifyBaseline).toHaveBeenCalledTimes(1);
  });

  it("accepts only proven ordinary completions as continuable", () => {
    expect(isSafeCompletedBatch({ code: 0, signal: null, timedOut: false })).toBe(true);
    expect(isSafeCompletedBatch({ code: 1, signal: null, timedOut: false })).toBe(true);
    for (const unsafe of [
      null,
      undefined,
      {},
      { code: null, signal: null, timedOut: false },
      { code: "1", signal: null, timedOut: false },
      // An integer alone is not proof of an ordinary finish: infrastructure
      // exits must never be continued.
      { code: 2, signal: null, timedOut: false },
      { code: 137, signal: null, timedOut: false },
      { code: 0, signal: "SIGKILL", timedOut: false },
      { code: 0, signal: null, timedOut: true },
      { code: 0, signal: null, timedOut: false, error: new Error("unknown teardown") },
    ]) {
      expect(isSafeCompletedBatch(unsafe)).toBe(false);
    }
  });

  it("classifies structurally instead of by exception text", () => {
    const root = "/tmp/durindoor-classify";
    const healthy = healthyReport(root, ["a.test.js"]);
    expect(classifyBatchReport(healthy, { code: 0, expectedFiles: ["a.test.js"], testsRoot: root }))
      .toEqual({ stop: null, failure: null });

    const collected = classifyBatchReport(collectionFailureReport(root, ["a.test.js"]),
      { code: 1, expectedFiles: ["a.test.js"], testsRoot: root });
    expect(collected.stop).toBeNull();
    expect(collected.failure.message).toMatch(/collection failed/);

    // The same message text must not make a structurally broken report
    // continuable: structure decides, not the wording of an error.
    const broken = classifyBatchReport({ success: false, testResults: "not-an-array" },
      { code: 1, expectedFiles: ["a.test.js"], testsRoot: root });
    expect(broken.failure).toBeNull();
    expect(broken.stop.message).toMatch(/no testResults\[\]/);

    const mismatched = classifyBatchReport(healthyReport(root, ["other.test.js"]),
      { code: 0, expectedFiles: ["a.test.js"], testsRoot: root });
    expect(mismatched.failure).toBeNull();
    expect(mismatched.stop.message).toMatch(/batch collection mismatch/);
  });

  it("keeps the structural and inventory gates usable on their own", () => {
    const root = "/tmp/durindoor-structure";
    const report = healthyReport(root, ["a.test.js"]);
    expect(() => assertBatchReportStructure(report, 0, null, { expectedFiles: ["a.test.js"], testsRoot: root })).not.toThrow();
    expect(() => assertBatchReportStructure(report, 2)).toThrow(/infrastructure status 2/);
    expect(() => assertBatchReportStructure({ testResults: [] }, 1)).toThrow(/zero test suites/);
    expect(() => assertExactBatchInventory(report, ["b.test.js"], root)).toThrow(/batch collection mismatch/);
    expect(describeContinuableBatchFailure(report)).toBeNull();
    expect(describeContinuableBatchFailure(collectionFailureReport(root, ["a.test.js"])).message)
      .toMatch(/collection failed/);
  });

  it("still rejects bad reports instead of accepting them", () => {
    expect(() => validateVitestExecution({ testResults: [] }, 1)).toThrow(/zero test suites/);
    expect(() => validateVitestExecution({ testResults: [collectionFailedSuite("/tmp", "a.test.js")] }, 1))
      .toThrow(/collection failed/);
    expect(() => validateVitestExecution(healthyReport("/tmp", ["a.test.js"]), 0)).not.toThrow();
  });
});
