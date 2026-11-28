/**
 * Unit tests for the anti-slop gate runner (clean-tree mode, no baseline).
 */
import { describe, expect, it } from "vitest";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runOxlint } from "../../scripts/check-anti-slop.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("check-anti-slop", () => {
  it("exposes runOxlint that returns a JSON report shape", () => {
    expect(existsSync(path.join(ROOT, "node_modules/oxlint/bin/oxlint"))).toBe(true);
    expect(typeof runOxlint).toBe("function");
  });

  it("reports diagnostics as an array on the JSON report", () => {
    // Lint only the typeChecks helper (must stay typeof-free and clean).
    const { report } = runOxlint({
      args: [
        "-c",
        path.join(ROOT, ".oxlintrc.json"),
        "--quiet",
        "-f",
        "json",
        "src/shared/utils/typeChecks.js",
      ],
    });
    expect(Array.isArray(report.diagnostics)).toBe(true);
    expect(report.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  });

  it("ignores private run dependencies while checking source files", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "anti-slop-census-"));
    try {
      mkdirSync(path.join(root, "tools/oxlint/anti-slop"), { recursive: true });
      mkdirSync(path.join(root, ".local-ci/private-gate/home/.local/share/pnpm/package-manager-store/node_modules/pnpm/dist"), { recursive: true });
      mkdirSync(path.join(root, "src"));
      copyFileSync(path.join(ROOT, ".oxlintrc.json"), path.join(root, ".oxlintrc.json"));
      copyFileSync(path.join(ROOT, "tools/oxlint/anti-slop/index.bundle.js"), path.join(root, "tools/oxlint/anti-slop/index.bundle.js"));
      writeFileSync(path.join(root, ".local-ci/private-gate/home/.local/share/pnpm/package-manager-store/node_modules/pnpm/dist/census.js"), "export const generated = typeof value;\n");
      const source = path.join(root, "src/census.js");
      writeFileSync(source, "export const source = typeof value;\n");

      const failing = runOxlint({ root });
      expect(failing.status).toBe(1);
      expect(failing.report.diagnostics.map(({ code, filename }) => ({ code, filename }))).toEqual([
        { code: "anti-slop(no-runtime-typeof)", filename: "src/census.js" },
      ]);

      writeFileSync(source, "export const source = 1;\n");
      const passing = runOxlint({ root });
      expect(passing.status).toBe(0);
      expect(passing.report.diagnostics).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

});
