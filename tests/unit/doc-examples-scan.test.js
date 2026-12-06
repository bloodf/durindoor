import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectDocExampleFiles, scanDocExamples } from "../utils/docExamples.js";

const temporary = [];
function fixture(parent = os.tmpdir()) {
  const root = fs.mkdtempSync(path.join(parent, "durindoor-doc-examples-"));
  temporary.push(root);
  for (const file of [".env.example", "README.md", "docker-compose.yml", "docs/a.md", "docs/nested/a.mdx", "docs/UPPER.MDX",
    "website/.hidden/a.yaml", "website/.next/a.md", "website/node_modules-lookalike/a.md",
    "website/node_modules/pkg/ignored.md", "website/deep/node_modules/pkg/ignored.md", "website/code.js"]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), "INITIAL_PASSWORD=change-me\nJWT_SECRET: replace-me\n");
  }
  return root;
}
afterEach(() => { vi.restoreAllMocks(); for (const root of temporary.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

function oldFiles(root) {
  const files = [];
  for (const name of [".env.example", "README.md", "docker-compose.yml", "docs", "website"]) {
    const abs = path.join(root, name);
    if (!fs.existsSync(abs)) continue;
    if (fs.statSync(abs).isFile()) { files.push(abs); continue; }
    for (const rel of fs.readdirSync(abs, { recursive: true })) {
      if (String(rel).split(path.sep).includes("node_modules")) continue;
      const file = path.join(abs, rel);
      if (/\.(mdx?|ya?ml|example)$/i.test(file) && fs.statSync(file).isFile()) files.push(file);
    }
  }
  return files;
}

/**
 * Accepted contract: an excluded dependency directory is a `node_modules`
 * directory inside the scanned tree, at any depth below the scanned root.
 *
 * The check is relative to that root on purpose. The private temporary
 * directory of this environment lives under `node_modules/.cache/orq/tmp`, so
 * an absolute-path check would reject the fixture root itself: a `node_modules`
 * ancestor is a storage location, not the dependency tree the scanner prunes.
 * A descendant `node_modules` directory stays refused at every depth, while
 * lookalike names (`node_modules-lookalike`) and build directories (`.next`)
 * stay traversable, exactly as the scanner treats them.
 */
function isExcludedDependencyPath(root, directory) {
  const relative = path.relative(root, String(directory));
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`)) return false;
  return relative.split(path.sep).includes("node_modules");
}

describe("document example scan retains security coverage", () => {
  it("collects exactly the previous file set, including hidden/build docs and similar directory names", () => {
    const root = fixture();
    expect(collectDocExampleFiles(root).sort()).toEqual(oldFiles(root).sort());
    expect(collectDocExampleFiles(root)).toContain(path.join(root, "website/.next/a.md"));
    expect(collectDocExampleFiles(root)).toContain(path.join(root, "website/node_modules-lookalike/a.md"));
    expect(collectDocExampleFiles(root)).toContain(path.join(root, "docs/UPPER.MDX"));
  });
  it("does not enumerate an excluded dependency directory", () => {
    const root = fixture(); const read = fs.readdirSync.bind(fs);
    const visited = [];
    vi.spyOn(fs, "readdirSync").mockImplementation((directory, options) => {
      visited.push(String(directory));
      if (isExcludedDependencyPath(root, directory)) throw new Error("excluded dependency traversal");
      return read(directory, options);
    });
    expect(collectDocExampleFiles(root).length).toBe(9);
    // No dependency directory below the fixture root was enumerated.
    expect(visited.filter((directory) => isExcludedDependencyPath(root, directory))).toEqual([]);
    // The guard still refuses a real descendant dependency directory at every depth.
    expect(isExcludedDependencyPath(root, path.join(root, "website/node_modules"))).toBe(true);
    expect(isExcludedDependencyPath(root, path.join(root, "website/node_modules/pkg"))).toBe(true);
    expect(isExcludedDependencyPath(root, path.join(root, "website/deep/node_modules/pkg"))).toBe(true);
    // Lookalike and build directories stay traversable.
    expect(isExcludedDependencyPath(root, path.join(root, "website/node_modules-lookalike"))).toBe(false);
    expect(isExcludedDependencyPath(root, path.join(root, "website/.next"))).toBe(false);
  });
  it("scans a fixture root that lives under a node_modules ancestor", () => {
    const outer = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-doc-examples-ancestor-"));
    temporary.push(outer);
    const ancestor = path.join(outer, "node_modules");
    fs.mkdirSync(ancestor, { recursive: true });
    const root = fixture(ancestor);
    // The fixture really sits below a `node_modules` ancestor.
    expect(root.split(path.sep)).toContain("node_modules");
    const read = fs.readdirSync.bind(fs);
    vi.spyOn(fs, "readdirSync").mockImplementation((directory, options) => {
      if (isExcludedDependencyPath(root, directory)) throw new Error("excluded dependency traversal");
      return read(directory, options);
    });
    // An ancestor `node_modules` must not make the scanner refuse the tree.
    expect(collectDocExampleFiles(root).length).toBe(9);
    expect(collectDocExampleFiles(root)).toContain(path.join(root, "website/node_modules-lookalike/a.md"));
    // A descendant `node_modules` stays refused at every depth below that root.
    expect(isExcludedDependencyPath(root, path.join(root, "website/node_modules"))).toBe(true);
    expect(isExcludedDependencyPath(root, path.join(root, "website/deep/node_modules/pkg"))).toBe(true);
    // The ancestor itself is storage, not an excluded dependency tree.
    expect(isExcludedDependencyPath(root, ancestor)).toBe(false);
    expect(isExcludedDependencyPath(root, path.join(ancestor, ".."))).toBe(false);
  });
  it("keeps the literal parser and excludes variable/angle-bracket placeholders", () => {
    const root = fixture();
    fs.writeFileSync(path.join(root, "README.md"), 'INITIAL_PASSWORD="explicit-example"\nINITIAL_PASSWORD=$VARIABLE\nINITIAL_PASSWORD=<replace>\n');
    expect([...scanDocExamples("INITIAL_PASSWORD", root).keys()].sort()).toEqual(["change-me", "explicit-example"]);
    expect([...scanDocExamples("JWT_SECRET", root).keys()]).toEqual(["replace-me"]);
  });
  it("follows eligible file entries through stat, without following directory symlinks", () => {
    const root = fixture(); const abs = path.join(root, "docs");
    vi.spyOn(fs, "readdirSync").mockImplementation((directory) => {
      expect(directory).toBe(abs);
      return [{ name: "link.md", isDirectory: () => false }, { name: "linked-directory", isDirectory: () => false }];
    });
    const stat = fs.statSync.bind(fs);
    vi.spyOn(fs, "statSync").mockImplementation((file) => file === path.join(abs, "link.md") ? { isFile: () => true } : stat(file));
    expect(collectDocExampleFiles(root, ["docs"])).toEqual([path.join(abs, "link.md")]);
  });
});
