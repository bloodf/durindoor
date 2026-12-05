/**
 * Unit tests for the anti-slop gate runner (clean-tree mode, no baseline).
 */
import { describe, expect, it } from "vitest";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
      const privateDepDir = path.join(root, ".local-ci/private-gate/home/.local/share/pnpm/package-manager-store/node_modules/pnpm/dist");
      mkdirSync(privateDepDir, { recursive: true });
      mkdirSync(path.join(root, "src"));
      copyFileSync(path.join(ROOT, ".oxlintrc.json"), path.join(root, ".oxlintrc.json"));
      copyFileSync(path.join(ROOT, "tools/oxlint/anti-slop/index.bundle.js"), path.join(root, "tools/oxlint/anti-slop/index.bundle.js"));
      // Private dependency: carries the same banned construct, must never be linted.
      const privateDep = path.join(privateDepDir, "census.js");
      writeFileSync(privateDep, "export const generated = typeof value;\n");
      const source = path.join(root, "src/census.js");
      writeFileSync(source, "export const source = typeof value;\n");

      // Explicit source scope: a fixture root under an ignored ancestor
      // (node_modules, or an enclosing repository's ignore rules) empties
      // oxlint's directory walk, so the scope is pinned to the source file.
      const failing = runOxlint({ root, sources: ["src/census.js"] });
      expect(failing.status).toBe(1);
      expect(failing.report.diagnostics.map(({ code, filename }) => ({ code, filename }))).toEqual([
        { code: "anti-slop(no-runtime-typeof)", filename: "src/census.js" },
      ]);
      // Exactly the source file was linted; the private dependency was not enumerated.
      expect(failing.report.number_of_files).toBe(1);

      writeFileSync(source, "export const source = 1;\n");
      const passing = runOxlint({ root, sources: ["src/census.js"] });
      expect(passing.status).toBe(0);
      expect(passing.report.diagnostics).toEqual([]);
      // Still linted: a clean source is proven by a one-file report, not by an empty scope.
      expect(passing.report.number_of_files).toBe(1);

      // An ignored scope resolves to zero files and oxlint can exit 0 there;
      // the runner must fail closed instead of reporting a clean tree.
      expect(() => runOxlint({ root, sources: [path.relative(root, privateDep)] })).toThrow(
        /linted no files|no linted files/,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails closed when an explicit source does not exist", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "anti-slop-missing-"));
    try {
      expect(() => runOxlint({ root, sources: ["src/absent.js"] })).toThrow(
        /source not found under root/,
      );
      expect(() => runOxlint({ root, sources: [] })).toThrow(/non-empty array/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects a source whose symlink target escapes the root", () => {
    // Owned fixture: the root, the outside tree and both symlinks live under
    // one private temp dir that this test removes again.
    const base = mkdtempSync(path.join(os.tmpdir(), "anti-slop-escape-"));
    try {
      const root = path.join(base, "root");
      const outsideDir = path.join(base, "outside");
      mkdirSync(path.join(root, "src"), { recursive: true });
      mkdirSync(path.join(root, "tools/oxlint/anti-slop"), { recursive: true });
      mkdirSync(outsideDir, { recursive: true });
      copyFileSync(path.join(ROOT, ".oxlintrc.json"), path.join(root, ".oxlintrc.json"));
      copyFileSync(path.join(ROOT, "tools/oxlint/anti-slop/index.bundle.js"), path.join(root, "tools/oxlint/anti-slop/index.bundle.js"));

      const outsideFile = path.join(outsideDir, "outside.js");
      writeFileSync(outsideFile, "export const outside = typeof value;\n");
      // Both lexical paths stay inside the root: the file symlink points at a
      // sibling outside file, and the directory symlink points at a directory
      // outside the root.
      symlinkSync(outsideFile, path.join(root, "src", "inside.js"));
      symlinkSync(outsideDir, path.join(root, "linkdir"));

      expect(() => runOxlint({ root, sources: ["src/inside.js"] })).toThrow(
        /resolves outside root through a symlink/,
      );
      expect(() => runOxlint({ root, sources: ["linkdir/outside.js"] })).toThrow(
        /resolves outside root through a symlink/,
      );
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("keeps a symlink that stays inside the root a valid, root-relative source", () => {
    const base = mkdtempSync(path.join(os.tmpdir(), "anti-slop-inside-"));
    try {
      const root = path.join(base, "root");
      mkdirSync(path.join(root, "src"), { recursive: true });
      mkdirSync(path.join(root, "tools/oxlint/anti-slop"), { recursive: true });
      copyFileSync(path.join(ROOT, ".oxlintrc.json"), path.join(root, ".oxlintrc.json"));
      copyFileSync(path.join(ROOT, "tools/oxlint/anti-slop/index.bundle.js"), path.join(root, "tools/oxlint/anti-slop/index.bundle.js"));

      const target = path.join(root, "src", "real.js");
      writeFileSync(target, "export const real = typeof value;\n");
      // The symlink resolves to a file inside the canonical root, so it stays
      // a valid source and the report filename stays root-relative.
      symlinkSync(target, path.join(root, "src", "safe.js"));

      const { report, status } = runOxlint({ root, sources: ["src/safe.js"] });
      expect(status).toBe(1);
      expect(report.number_of_files).toBe(1);
      expect(report.diagnostics.map(({ code, filename }) => ({ code, filename }))).toEqual([
        { code: "anti-slop(no-runtime-typeof)", filename: "src/safe.js" },
      ]);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

});
