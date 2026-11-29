import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const repo = fileURLToPath(new URL("../..", import.meta.url));

function runGate(failure = "") {
  const root = mkdtempSync(join(tmpdir(), "gate-"));
  try {
    for (const dir of ["scripts/lib", "src", "tests/unit", "tests/node_modules/vitest", "bin", "home", "data", "tmp", "cache"]) mkdirSync(join(root, dir), { recursive: true });
    for (const file of ["scripts/checks.sh", "scripts/checks-select.mjs", "scripts/lib/is-main-module.mjs"]) copyFileSync(join(repo, file), join(root, file));
    writeFileSync(join(root, "src/example.js"), "export const example = 1;\n");
    const tests = Array.from({ length: 151 }, (_, i) => `tests/unit/case-${i}.test.js`);
    for (const file of tests) writeFileSync(join(root, file), "");
    writeFileSync(join(root, "changed"), ["src/example.js", ...tests].join("\n"));
    writeFileSync(join(root, "bin/pnpm"), `#!/bin/sh\nprintf 'pnpm %s\\n' "$*" >> "$CALLS"\ncase "$*" in\n  "$FAILURE") printf 'diagnostic stdout\\n'; printf 'diagnostic stderr\\n' >&2; exit 17;;\nesac\n`, { mode: 0o755 });
    writeFileSync(join(root, "bin/git"), `#!/bin/sh\nprintf 'git %s\\n' "$*" >> "$CALLS"\nprintf 'tests/unit/related.test.js\\n'\n`, { mode: 0o755 });
    writeFileSync(join(root, "tests/node_modules/vitest/vitest.mjs"), `import { appendFileSync } from "node:fs";\nappendFileSync(process.env.CALLS, JSON.stringify(process.argv.slice(2)) + "\\n");\n`);
    symlinkSync(process.execPath, join(root, "bin/node"));
    const result = spawnSync("/bin/sh", [join(root, "scripts/checks.sh"), "unit"], {
      cwd: root,
      encoding: "utf8",
      env: { PATH: `${join(root, "bin")}:/usr/bin:/bin`, HOME: join(root, "home"), DATA_DIR: join(root, "data"), TMPDIR: join(root, "tmp"), XDG_CACHE_HOME: join(root, "cache"), ORQ_CHANGED_FILES: join(root, "changed"), CALLS: join(root, "calls"), FAILURE: failure },
    });
    return { ...result, calls: readFileSync(join(root, "calls"), "utf8").trim().split("\n") };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

for (const failure of ["exec eslint src/example.js", "run lint:anti-slop"]) {
  it(`stops before test discovery when ${failure} fails`, () => {
    const result = runGate(failure);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`+ pnpm ${failure}`);
    expect(result.stdout).toContain("diagnostic stdout");
    expect(result.stderr).toContain("diagnostic stderr");
    expect(result.stderr).toContain(`FAILED: pnpm ${failure}`);
    expect(result.calls.some((call) => call.startsWith("git ") || call.startsWith("["))).toBe(false);
  });
}

it("runs the same explicit and related tests in unchanged batches after lint passes", () => {
  const result = runGate();
  expect(result.status).toBe(0);
  expect(result.calls.slice(0, 2)).toEqual(["pnpm exec eslint src/example.js", "pnpm run lint:anti-slop"]);
  expect(result.calls.filter((call) => call.startsWith("git "))).toHaveLength(1);
  const batches = result.calls.filter((call) => call.startsWith("[")).map(JSON.parse);
  const options = ["run", "--passWithNoTests", "--maxWorkers=4", "--pool=forks", "--isolate"];
  expect(batches.map((batch) => batch.slice(0, 5))).toEqual([options, options]);
  expect(batches.map((batch) => batch.length - 5)).toEqual([150, 2]);
  expect(batches.flatMap((batch) => batch.slice(5))).toEqual([...Array.from({ length: 151 }, (_, i) => `unit/case-${i}.test.js`), "unit/related.test.js"]);
});
