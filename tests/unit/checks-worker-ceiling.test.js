import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const root = new URL("../../", import.meta.url);

// Exercise the real shell entrypoint and selector; replace only the Vitest child.
function runFixture(failFirst) {
  const dir = mkdtempSync(join(tmpdir(), "checks-workers-"));
  try {
    for (const sub of ["scripts/lib", "tests/unit", "tests/node_modules/vitest", "home", "data", "tmp", "cache"]) {
      mkdirSync(join(dir, sub), { recursive: true });
    }
    for (const file of ["scripts/checks.sh", "scripts/checks-select.mjs", "scripts/lib/is-main-module.mjs"]) {
      copyFileSync(new URL(file, root), join(dir, file));
    }
    writeFileSync(join(dir, "package.json"), '{"type":"module"}');
    const names = Array.from({ length: 153 }, (_, i) => `unit/selected-${String(i).padStart(3, "0")}.test.js`);
    for (const name of names) writeFileSync(join(dir, "tests", name), "");
    writeFileSync(join(dir, "changed"), names.map((name) => `tests/${name}`).join("\n") + "\n");
    writeFileSync(join(dir, "tests/node_modules/vitest/vitest.mjs"), `
import { appendFileSync, existsSync } from 'node:fs';
const first = !existsSync(process.env.ARGV_LOG);
appendFileSync(process.env.ARGV_LOG, JSON.stringify(process.argv.slice(2)) + '\\n');
if (first && process.env.FAIL_FIRST === '1') process.exit(17);
`);
    const result = spawnSync("sh", ["scripts/checks.sh", "unit"], {
      cwd: dir,
      encoding: "utf8",
      timeout: 20_000,
      env: {
        PATH: process.env.PATH, HOME: join(dir, "home"), DATA_DIR: join(dir, "data"),
        TMPDIR: join(dir, "tmp"), XDG_CACHE_HOME: join(dir, "cache"),
        ORQ_CHANGED_FILES: join(dir, "changed"), ARGV_LOG: join(dir, "argv"),
        FAIL_FIRST: failFirst ? "1" : "0",
      },
    });
    expect(result.error).toBeUndefined();
    const calls = readFileSync(join(dir, "argv"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    return { result, calls, names };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function expectBatches({ calls, names }) {
  expect(calls).toHaveLength(2);
  expect(calls.map((args) => args.filter((arg) => arg.endsWith(".test.js")).length)).toEqual([150, 3]);
  expect(calls.flatMap((args) => args.filter((arg) => arg.endsWith(".test.js")))).toEqual(names);
  for (const args of calls) {
    expect(args).toContain("--maxWorkers=4");
    expect(args).toContain("--pool=forks");
    expect(args).toContain("--isolate");
    expect(args).toContain("--passWithNoTests");
    expect(args[0]).toBe("run");
  }
}

describe("selected shell worker ceiling", () => {
  it("retains all selected names across full and final isolated four-fork batches", () => {
    const fixture = runFixture(false);
    expect(fixture.result.status).toBe(0);
    expectBatches(fixture);
  });

  it("propagates a failed child while still running the final batch", () => {
    const fixture = runFixture(true);
    expect(fixture.result.status).toBe(1);
    expect(fixture.result.stderr).toContain("FAILED: selected tests batch");
    expectBatches(fixture);
  });
});
