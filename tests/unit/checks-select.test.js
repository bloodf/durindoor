import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { selectChecks } from "../../scripts/checks-select.mjs";

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

describe("repository check selection", () => {
  it("selects existing source and test files and excludes deleted files", () => {
    expect(selectChecks([
      "src/app/page.js",
      "tests/unit/checks-select.test.js",
      "src/deleted-file.js",
    ])).toEqual(expect.objectContaining({
      eslint: ["src/app/page.js"],
      tests: ["unit/checks-select.test.js"],
    }));
  });

  it("selects importers of a source hub and leaves unrelated files empty", () => {
    expect(selectChecks(["open-sse/handlers/chatCore.js"]).related).toContain("unit/zcode-provider.test.js");
    expect(selectChecks(["scripts/checks-select.mjs"]).related).toContain("unit/checks-select.test.js");
    expect(selectChecks(["scripts/bench-" + "db-queries.mjs"]).related).toEqual([]);
  });

  it("does not select documentation", () => {
    expect(selectChecks(["AGENTS.md"])).toEqual({ eslint: [], tests: [], related: [] });
  });

  it("selects tests mentioning deleted source basenames and requires full lint", () => {
    expect(selectChecks([], ["src/checks-select.mjs"])).toEqual({
      eslint: [],
      tests: ["unit/checks-select.test.js"],
      related: ["unit/checks-select.test.js"],
      fullLint: true,
    });
    expect(selectChecks(["AGENTS.md"], [])).toEqual(selectChecks(["AGENTS.md"]));
  });

  it("caps test workers", () => {
    expect(read("scripts/checks.sh")).toContain("--maxWorkers=50%");
    expect(read("playwright.config.mjs")).toMatch(/workers: Math\.min\(2,/);
    expect(read("website/playwright.config.mjs")).toMatch(/workers: 2/);
  });

  it("does not wrap test:ci in an outer timeout", () => {
    const script = read("scripts/checks.sh");
    const testCiLines = script.split("\n").filter((line) => line.includes("test:ci") && !line.trim().startsWith("#"));
    expect(testCiLines.length).toBeGreaterThan(0);
    for (const line of testCiLines) expect(line).not.toMatch(/timeout 300|\brun sh\b/);
    expect(script).toMatch(/timeout 300 "\$@"/);
    expect(script).toContain("run pnpm run lint\n");
  });

  it("passes unit vitest runs when no test matches", () => {
    const vitestLines = read("scripts/checks.sh").split("\n").filter((line) => line.includes("vitest.mjs"));
    expect(vitestLines).toHaveLength(2);
    expect(read("scripts/checks.sh")).not.toContain("vitest.mjs related");
    for (const line of vitestLines) expect(line).toContain("--passWithNoTests");
  });
});

// Exercise the shell entrypoint: an exported empty override is an absent path,
// while a nonempty path remains authoritative (including missing-file errors).
describe("check runner file-list overrides", () => {
  function run(overrides) {
    const dir = mkdtempSync(join(tmpdir(), "checks-overrides-"));
    try {
      const list = join(dir, "files");
      writeFileSync(list, "AGENTS.md\n");
      return spawnSync("sh", ["scripts/checks.sh", "unit"], {
        cwd: fileURLToPath(new URL("../../", import.meta.url)),
        env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, DATA_DIR: dir,
          XDG_CACHE_HOME: dir, ORQ_BASE_SHA: "HEAD", ...overrides(list) },
        encoding: "utf8", timeout: 30_000,
      });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }

  it("falls back to Git when both exported overrides are empty", () => {
    const result = run(() => ({ ORQ_CHANGED_FILES: "", ORQ_DELETED_FILES: "" }));
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("accepts an explicit changed list with an empty deleted override", () => {
    const result = run((list) => ({ ORQ_CHANGED_FILES: list, ORQ_DELETED_FILES: "" }));
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("still rejects a nonempty missing override path", () => {
    const result = run(() => ({ ORQ_CHANGED_FILES: "/missing/checks-override-file" }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("/missing/checks-override-file");
  });
});
