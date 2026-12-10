import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Docs claims for the shared/ui tree (#2305).
 *
 * `src/shared/ui/README.md` and `src/shared/ui/v5/DESIGN.md` describe what the
 * tree ships. These tests recompute the importer census from the source tree
 * and hold both documents to it, so a doc cannot claim a path is a preview
 * while app code imports it, and the `v5.css` statement cannot drift from the
 * files that import it.
 */

const repoRoot = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const uiRoot = path.join(repoRoot, "src/shared/ui");
const v5Root = path.join(uiRoot, "v5");
const readmePath = path.join(uiRoot, "README.md");
const designPath = path.join(v5Root, "DESIGN.md");

const MODULE_EXTENSIONS = [".js", ".jsx", ".mjs", ".cjs"];
const STYLE_EXTENSIONS = [".css"];
const IMPORT_PATTERN = /(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|import\s*["']([^"']+)["']/g;
const STORY_PATTERN = /\.stories\.[cm]?[jt]sx?$/;
const COUNT_WORDS = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

function listFiles(target) {
  if (!existsSync(target)) return [];
  if (statSync(target).isFile()) return [target];
  const files = [];
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    files.push(...listFiles(path.join(target, entry.name)));
  }
  return files;
}

const relative = (file) => path.relative(repoRoot, file).split(path.sep).join("/");
const isModuleFile = (file) => /\.(js|jsx|mjs|cjs|css)$/.test(file);
const isStoryFile = (file) => STORY_PATTERN.test(file);

function resolveModule(candidate) {
  const attempts = [
    candidate,
    ...MODULE_EXTENSIONS.map((extension) => candidate + extension),
    ...STYLE_EXTENSIONS.map((extension) => candidate + extension),
    ...MODULE_EXTENSIONS.map((extension) => path.join(candidate, `index${extension}`)),
  ];
  return attempts.find((attempt) => existsSync(attempt) && statSync(attempt).isFile()) ?? null;
}

function resolveSpecifier(fromFile, specifier) {
  if (specifier.startsWith("@/")) return path.join(repoRoot, "src", specifier.slice(2));
  if (specifier.startsWith(".")) return path.resolve(path.dirname(fromFile), specifier);
  return null;
}

/** Import specifiers in a file, resolved to repository module paths. */
function importedModules(file) {
  const source = readFileSync(file, "utf8");
  const modules = [];
  for (const match of source.matchAll(IMPORT_PATTERN)) {
    const specifier = match[1] ?? match[2];
    if (!specifier) continue;
    const target = resolveSpecifier(file, specifier);
    if (!target) continue;
    const resolved = resolveModule(target);
    if (resolved) modules.push(relative(resolved));
  }
  return modules;
}

/**
 * Shipped importers of a module: source files outside `src/shared/ui/` that
 * are not Storybook stories. The website dashboard demo ships production
 * components too, so its sources count as well.
 */
function collectShippedImporters() {
  const importers = new Map();
  const roots = [
    path.join(repoRoot, "src"),
    path.join(repoRoot, "website/src"),
  ];
  for (const root of roots) {
    for (const file of listFiles(root)) {
      if (!isModuleFile(file) || isStoryFile(file)) continue;
      if (relative(file).startsWith("src/shared/ui/")) continue;
      for (const module of importedModules(file)) {
        if (!importers.has(module)) importers.set(module, new Set());
        importers.get(module).add(relative(file));
      }
    }
  }
  return importers;
}

/** Every importer of a module, stories and `src/shared/ui/` included. */
function collectAllImporters(modulePath) {
  const importers = new Set();
  const roots = [
    path.join(repoRoot, "src"),
    path.join(repoRoot, "website/src"),
    path.join(repoRoot, ".storybook"),
  ];
  for (const root of roots) {
    for (const file of listFiles(root)) {
      if (!isModuleFile(file)) continue;
      if (importedModules(file).includes(modulePath)) importers.add(relative(file));
    }
  }
  return importers;
}

/**
 * Transitive shipped reachability: starts from direct external importers and
 * follows non-story imports inside `src/shared/ui/` (e.g., LoginView.js ->
 * v5/login/GateScene.jsx -> v5/login/gate-scene.js -> login/durinDoorBackdrop.js).
 */
function collectTransitiveShippedImporters(direct) {
  const reachable = new Map([...direct.entries()].map(([module, importers]) => [module, new Set(importers)]));
  const queue = [...reachable.keys()].filter((module) => module.startsWith("src/shared/ui/"));
  const visited = new Set(queue);
  while (queue.length) {
    const current = queue.shift();
    const file = path.join(repoRoot, current);
    if (!existsSync(file) || isStoryFile(file)) continue;
    for (const module of importedModules(file)) {
      if (!reachable.has(module)) reachable.set(module, new Set());
      reachable.get(module).add(current);
      if (module.startsWith("src/shared/ui/") && !visited.has(module)) {
        visited.add(module);
        queue.push(module);
      }
    }
  }
  return reachable;
}

const directShippedImporters = collectShippedImporters();
const shippedImporters = collectTransitiveShippedImporters(directShippedImporters);

/** Direct external shipped importers of a file or of every module under a directory. */
function directShippedImportersOf(target) {
  const importers = new Set();
  for (const file of listFiles(target)) {
    if (!isModuleFile(file)) continue;
    for (const importer of directShippedImporters.get(relative(file)) ?? []) importers.add(importer);
  }
  return importers;
}

/** Shipped importers (direct or transitive through shared/ui) of a file or directory. */
function shippedImportersOf(target) {
  const importers = new Set();
  for (const file of listFiles(target)) {
    if (!isModuleFile(file)) continue;
    for (const importer of shippedImporters.get(relative(file)) ?? []) importers.add(importer);
  }
  return importers;
}

/** Modules under a directory that no shipped file imports. */
function modulesWithoutShippedImporter(target) {
  return listFiles(target)
    .filter(isModuleFile)
    .filter((file) => !(shippedImporters.get(relative(file))?.size))
    .map(relative);
}

/** Rows of the README directory map: `| `path` | Status | ... |`. */
function readDirectoryMap(markdown) {
  return markdown
    .split("\n")
    .filter((line) => line.trimStart().startsWith("| `"))
    .map((line) => {
      const cells = line.split("|").map((cell) => cell.trim());
      const paths = [...(cells[1] ?? "").matchAll(/`([^`]+)`/g)].map((match) => match[1]);
      return { paths, status: (cells[2] ?? "").replace(/\*\*/g, "").trim() };
    });
}

/** The DESIGN.md archive section, from its heading to the next heading. */
function readArchiveSection(markdown) {
  const start = markdown.indexOf("## Archive lane");
  if (start === -1) return "";
  const rest = markdown.slice(start + "## Archive lane".length);
  const next = rest.indexOf("\n## ");
  return next === -1 ? rest : rest.slice(0, next);
}

describe("shared/ui documentation claims (#2305)", () => {
  const readme = readFileSync(readmePath, "utf8");
  const design = readFileSync(designPath, "utf8");

  it("states the shipped importer count for the shared/ui primitives", () => {
    const claim = readme.match(/(\d+)\s+non-story source files outside `src\/shared\/ui\/` import them/);
    expect(claim).not.toBeNull();
    const shipped = directShippedImportersOf(path.join(uiRoot, "components"));
    expect(shipped.size).toBeGreaterThan(0);
    expect(Number(claim[1])).toBe(shipped.size);
  });

  it("agrees with the importers of every path in the README directory map", () => {
    const rows = readDirectoryMap(readme);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.paths.length).toBeGreaterThan(0);
      for (const documented of row.paths) {
        const target = path.join(uiRoot, documented.replace(/\/$/, ""));
        expect(existsSync(target), `${documented} does not exist`).toBe(true);
        const shipped = shippedImportersOf(target);
        if (row.status === "Production") {
          expect(shipped.size, `${documented} is documented as production but nothing ships it`).toBeGreaterThan(0);
        } else if (row.status === "Preview") {
          expect(shipped.size, `${documented} is documented as a preview but shipped code imports it`).toBe(0);
        } else if (row.status === "Mixed") {
          expect(shipped.size, `${documented} is documented as mixed but nothing ships it`).toBeGreaterThan(0);
          expect(
            modulesWithoutShippedImporter(target).length,
            `${documented} is documented as mixed but every module ships`,
          ).toBeGreaterThan(0);
        } else {
          throw new Error(`${documented} has unknown status "${row.status}"`);
        }
      }
    }
  });

  it("maps every top-level entry of src/shared/ui", () => {
    const documented = new Set(
      readDirectoryMap(readme).flatMap((row) => row.paths.map((value) => value.replace(/\/$/, ""))),
    );
    const entries = readdirSync(uiRoot, { withFileTypes: true })
      .filter((entry) => entry.name !== "README.md")
      .map((entry) => entry.name);
    for (const entry of entries) {
      const covered = [...documented].some((value) => value === entry || value.startsWith(`${entry}/`));
      expect(covered, `${entry} is missing from the README directory map`).toBe(true);
    }
  });

  it("matches the DESIGN.md v5.css statement to the files that import it", () => {
    const modulePath = "src/shared/ui/v5/v5.css";
    const importers = collectAllImporters(modulePath);
    const named = new Set(
      [...readArchiveSection(design).matchAll(/^\s*-\s+`([^`]+)`/gm)].map((match) =>
        path.relative(v5Root, path.join(v5Root, match[1])).split(path.sep).join("/"),
      ),
    );
    const actual = new Set(
      [...importers].map((importer) =>
        importer.startsWith("src/shared/ui/v5/")
          ? importer.slice("src/shared/ui/v5/".length)
          : importer,
      ),
    );
    expect([...named].sort()).toEqual([...actual].sort());

    const claimedCount = readArchiveSection(design).match(/exactly (\w+) files/);
    expect(claimedCount).not.toBeNull();
    expect(COUNT_WORDS[claimedCount[1]]).toBe(actual.size);

    if (actual.size === 0) {
      expect(design).toMatch(/no file imports it|is not imported/i);
    } else {
      expect(named.size).toBeGreaterThan(0);
      expect(design).not.toMatch(/no file imports it|is not imported/i);
    }
  });

  it("keeps v5.css out of the shipped dashboard", () => {
    const shipped = shippedImportersOf(path.join(v5Root, "v5.css"));
    expect(shipped.size).toBe(0);
  });
});
