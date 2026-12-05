import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COMMAND_TIMEOUT_MS, isSafeCompletedBatch, runCi, validateVitestExecution } from "../__baseline__/run-ci.mjs";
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
// runSupervised result shape.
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
    const { report, ...outcome } = plan;
    if (report !== null) {
      const body = report === undefined ? healthyReport(root, BATCHES[index]) : report(root, BATCHES[index]);
      fs.writeFileSync(paths.batchReportPath(index), typeof body === "string" ? body : JSON.stringify(body));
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
  });

  it("stops after a missing, unparseable or unproven batch result", async () => {
    const missing = createGate([{ report: null }, {}, {}]);
    await expect(missing.run()).rejects.toThrow(/did not create a JSON report/);
    expect(missing.calls).toHaveLength(1);

    const unparseable = createGate([{ report: () => '{"success":true,"testResults":[' }, {}, {}]);
    await expect(unparseable.run()).rejects.toThrow(/not parseable/);
    expect(unparseable.calls).toHaveLength(1);

    // A healthy-looking report is still not a safe completion without a real
    // exit status: the teardown was never proven.
    const unproven = createGate([{ code: null }, {}, {}]);
    await expect(unproven.run()).rejects.toThrow(/provably safe process-group teardown/);
    expect(unproven.calls).toHaveLength(1);
  });

  it("fails honestly with raw batch references when the reports cannot be merged", async () => {
    const gate = createGate([
      { report: () => ({ success: false, testResults: [collectionFailedSuite(gate.root, "other.test.js")] }), code: 1 },
      {},
      {},
    ]);

    await expect(gate.run()).rejects.toThrow(/whole-inventory merge\/diagnostics failed/);
    expect(gate.calls).toHaveLength(3);
    // No empty collection pass may be written in place of the real failure.
    expect(fs.existsSync(gate.paths.reportPath)).toBe(false);
    for (let index = 0; index < BATCHES.length; index++) {
      expect(fs.existsSync(gate.paths.batchReportPath(index))).toBe(true);
    }
  });

  it("never waives a recorded batch failure through the empty baseline", async () => {
    const knownFails = fs.readFileSync(new URL("../__baseline__/known-fails.txt", import.meta.url), "utf8").trim();
    expect(knownFails).toBe("");

    const gate = createGate([{ report: collectionFailureReport, code: 1 }, {}, {}]);
    await expect(gate.run()).rejects.toThrow(/collection failed/);
    expect(gate.verifyBaseline).toHaveBeenCalledTimes(1);
  });

  it("accepts only proven completions as continuable", () => {
    expect(isSafeCompletedBatch({ code: 0, signal: null, timedOut: false })).toBe(true);
    expect(isSafeCompletedBatch({ code: 1, signal: null, timedOut: false })).toBe(true);
    for (const unsafe of [
      null,
      undefined,
      {},
      { code: null, signal: null, timedOut: false },
      { code: "1", signal: null, timedOut: false },
      { code: 0, signal: "SIGKILL", timedOut: false },
      { code: 0, signal: null, timedOut: true },
      { code: 0, signal: null, timedOut: false, error: new Error("unknown teardown") },
    ]) {
      expect(isSafeCompletedBatch(unsafe)).toBe(false);
    }
  });

  it("still rejects bad reports instead of accepting them", () => {
    expect(() => validateVitestExecution({ testResults: [] }, 1)).toThrow(/zero test suites/);
    expect(() => validateVitestExecution({ testResults: [collectionFailedSuite("/tmp", "a.test.js")] }, 1))
      .toThrow(/collection failed/);
    expect(() => validateVitestExecution(healthyReport("/tmp", ["a.test.js"]), 0)).not.toThrow();
  });
});
