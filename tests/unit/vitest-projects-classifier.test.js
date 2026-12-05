import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { createFileClassifier, isIntegrationSource } from "../__baseline__/vitest-projects.mjs";

describe("Vitest project resource classification", () => {
  it("detects a listener in an imported helper without overrides", () => {
    const root = mkdtempSync(join(tmpdir(), "vitest-classifier-"));
    try {
      const tests = join(root, "tests");
      mkdirSync(tests);
      writeFileSync(join(tests, "sample.test.js"), 'import "./helper.js";');
      writeFileSync(join(tests, "helper.js"), "server.listen(0);");
      expect(createFileClassifier(tests, root)("sample.test.js")).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("conservatively follows commented-out local imports", () => {
    const root = mkdtempSync(join(tmpdir(), "vitest-classifier-"));
    try {
      const tests = join(root, "tests");
      mkdirSync(tests);
      writeFileSync(join(tests, "sample.test.js"), '// import "./helper.js";');
      writeFileSync(join(tests, "helper.js"), "server.listen(0);");
      expect(createFileClassifier(tests, root)("sample.test.js")).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it.each([
    ["multiline dynamic import", 'await import(\n "./helper.js"\n);'],
    ["CommonJS local require", 'const helper = require("./helper.js");'],
    ["bare builtin import", 'import "node:child_process";'],
    ["commented builtin import", 'import cp from /* c */ "node:child_process"; cp.spawn("echo");'],
    ["spaced builtin require", 'const cp = require( "node:child_process"); cp.spawn("echo");'],
    ["malformed source", "const = ;"],
  ])("classifies %s at the file boundary", (_name, source) => {
    const root = mkdtempSync(join(tmpdir(), "vitest-classifier-"));
    try {
      const tests = join(root, "tests");
      mkdirSync(tests);
      writeFileSync(join(tests, "sample.test.js"), source);
      writeFileSync(join(tests, "helper.js"), "server.listen(0);");
      expect(createFileClassifier(tests, root)("sample.test.js")).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("rebuilds corrupt cache and invalidates changed helper files", () => {
    const root = mkdtempSync(join(tmpdir(), "vitest-classifier-"));
    try {
      const tests = join(root, "tests");
      const cache = join(tests, "node_modules", ".cache");
      mkdirSync(cache, { recursive: true });
      writeFileSync(join(cache, "vitest-projects.json"), "{broken");
      writeFileSync(join(tests, "sample.test.js"), 'import "./helper.js";');
      writeFileSync(join(tests, "helper.js"), "export const value = 1;");
      const first = createFileClassifier(tests, root);
      expect(first("sample.test.js")).toBe(false);
      first.saveCache();
      writeFileSync(join(tests, "helper.js"), "server.listen(12345);");
      expect(createFileClassifier(tests, root)("sample.test.js")).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  function classify(files) {
    const root = mkdtempSync(join(tmpdir(), "vitest-classifier-"));
    try {
      const tests = join(root, "tests");
      mkdirSync(tests);
      for (const [name, source] of Object.entries(files)) {
        mkdirSync(dirname(join(tests, name)), { recursive: true });
        writeFileSync(join(tests, name), source);
      }
      return createFileClassifier(tests, root)("x.test.js");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
  const helperPaths = [".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx"]
    .flatMap((extension) => [`helper${extension}`, `helper/index${extension}`]);
  it.each(helperPaths)("detects a listener in an extensionless import of %s", (helper) => {
    expect(classify({ "x.test.js": 'import "./helper";', [helper]: "server.listen(0);" })).toBe(true);
  });
  // Without this control, failing closed would hide an extension that never resolves.
  it.each(helperPaths)("resolves a resource-free %s instead of failing closed", (helper) => {
    expect(classify({ "x.test.js": 'import "./helper";', [helper]: "export const value = 1;" })).toBe(false);
  });
  it.each(["./missing", "../missing.js", "@/missing", "open-sse/missing.js"])(
    "classifies the unresolved local import %s as integration",
    (specifier) => {
      expect(classify({ "x.test.js": `import "${specifier}";` })).toBe(true);
    },
  );
  it("classifies an unresolved import in a helper as integration", () => {
    expect(classify({ "x.test.js": 'import "./helper";', "helper.js": 'import "./missing";' })).toBe(true);
  });
  // A node_modules ancestor of the configured root is not this project's
  // dependency tree, so it must not stop the traversal of the root's sources.
  it("follows imports when the configured root sits under a node_modules ancestor", () => {
    const outer = mkdtempSync(join(tmpdir(), "vitest-classifier-"));
    try {
      const root = join(outer, "node_modules", ".cache", "project");
      const tests = join(root, "tests");
      mkdirSync(tests, { recursive: true });
      writeFileSync(join(tests, "sample.test.js"), 'import "./helper.js";');
      writeFileSync(join(tests, "helper.js"), "server.listen(0);");
      expect(createFileClassifier(tests, root)("sample.test.js")).toBe(true);
    } finally {
      rmSync(outer, { recursive: true, force: true });
    }
  });
  // The complement of the case above: a node_modules directory inside the
  // configured root is a real dependency tree and is still never traversed.
  it("never traverses a dependency tree inside the configured root", () => {
    const root = mkdtempSync(join(tmpdir(), "vitest-classifier-"));
    try {
      const tests = join(root, "tests");
      const dependency = join(root, "node_modules", "dep");
      mkdirSync(tests);
      mkdirSync(dependency, { recursive: true });
      writeFileSync(join(tests, "sample.test.js"), 'import "../node_modules/dep/index.js";');
      writeFileSync(join(dependency, "index.js"), "server.listen(0);");
      expect(createFileClassifier(tests, root)("sample.test.js")).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("detects a listener after a regex literal containing comment delimiters", () => {
    expect(isIntegrationSource("const slash = /[//]/; server.listen(0);" )).toBe(true);
  });
  it("does not hide listeners after regex literals containing quote characters", () => {
    expect(isIntegrationSource('const slash = /[\"]/; server.listen(0); const x = "value";')).toBe(true);
  });
  it("ignores resource words in comments and string-only code", () => {
    expect(isIntegrationSource('// server.listen(0); new Worker()\nconst text = "server.listen(0); Worker";')).toBe(false);
    expect(isIntegrationSource(`const text = "from 'node:child_process'";`)).toBe(false);
  });
  it("handles template literals containing slashes", () => {
    expect(isIntegrationSource('const url = `https://example.com`; server.listen(0);')).toBe(true);
    expect(isIntegrationSource('const value = `${server.listen(0)}`;')).toBe(true);
  });
  it("parses JSX and fails closed on invalid source", () => {
    expect(isIntegrationSource('const view = <div>hello</div>;')).toBe(false);
    expect(isIntegrationSource('const = ;')).toBe(true);
  });
});
