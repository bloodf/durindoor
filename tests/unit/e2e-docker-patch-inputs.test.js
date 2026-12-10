import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse, parseAllDocuments } from "yaml";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

const DOCKERFILES = [
  { file: "tests/e2e/Dockerfile", stageName: "deps" },
  { file: "Dockerfile", stageName: "builder" },
];
const WORKSPACE = parse(readFileSync(path.join(ROOT, "pnpm-workspace.yaml"), "utf8"));
// pnpm-lock.yaml carries more than one YAML document (a config-dependencies
// lockfile alongside the install lockfile). The patched-dependency hashes live in
// whichever document declares them.
const LOCKFILE = parseAllDocuments(readFileSync(path.join(ROOT, "pnpm-lock.yaml"), "utf8"))
  .map((document) => document.toJS())
  .find((document) => document && document.patchedDependencies) || {};
const DOCKERIGNORE = readFileSync(path.join(ROOT, ".dockerignore"), "utf8");

// The deps stage installs the root workspace with a frozen lockfile, before any
// source copy. pnpm resolves `patchedDependencies` inputs from the workspace root
// during that install, so every declared patch file has to be in the build context
// first. This test reads the declared set from the workspace manifest instead of
// hardcoding a package, so a newly declared patch cannot silently go missing.

/** Normalizes a build-context path to a workspace-relative POSIX path. */
function normalizeRel(value) {
  return String(value).replace(/^\.\//, "").replace(/^\/+/, "").split("/").filter(Boolean).join("/");
}

/** Joins a COPY destination with a path relative to it. */
function joinDest(dest, rel) {
  const base = String(dest).replace(/\/+$/, "");
  const baseParts = base === "" || base === "." ? [] : normalizeRel(base).split("/");
  return [...baseParts, ...String(rel).split("/").filter(Boolean)].join("/");
}

/** A COPY destination is a directory when it ends in "/" or names the current directory. */
function isDirLikeDest(dest) {
  const value = String(dest);
  return value.endsWith("/") || value === "." || value === "./";
}

/** Converts a glob to a regular expression: "**" spans directories, "*" stays in one. */
function globToRegExp(pattern) {
  let source = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === "*") {
      if (pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") {
          source += "(?:.*/)?";
          i += 2;
        } else {
          source += ".*";
          i += 1;
        }
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

/** Reads Dockerfile instructions, joining line continuations and dropping comments. */
function dockerInstructions(text) {
  const instructions = [];
  let buffer = "";
  let startLine = 0;
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!buffer) {
      if (!line || line.startsWith("#")) return;
      startLine = index + 1;
    }
    buffer += buffer ? ` ${line}` : line;
    if (/\\$/.test(buffer)) {
      buffer = buffer.replace(/\\$/, "");
      return;
    }
    instructions.push({ text: buffer, line: startLine });
    buffer = "";
  });
  if (buffer) instructions.push({ text: buffer, line: startLine });
  return instructions;
}

/** Splits a Dockerfile into named stages, preserving instruction order per stage. */
function parseStages(text) {
  const stages = [];
  let current = null;
  for (const instruction of dockerInstructions(text)) {
    const from = instruction.text.match(/^FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?$/i);
    if (from) {
      current = { base: from[1], name: String(from[2] || "").toLowerCase(), instructions: [] };
      stages.push(current);
      continue;
    }
    if (current) current.instructions.push(instruction);
  }
  return stages;
}

/** Parses a COPY instruction into its sources, destination, and optional stage source. */
function parseCopy(instruction) {
  if (!/^COPY\b/i.test(instruction.text)) return null;
  const tokens = instruction.text.replace(/^COPY\s+/i, "").split(/\s+/).filter(Boolean);
  const operands = [];
  let fromStage = null;
  for (const token of tokens) {
    if (token.startsWith("--")) {
      if (token.startsWith("--from=")) fromStage = token.slice("--from=".length);
      continue;
    }
    operands.push(token);
  }
  // The last operand is the destination; everything before it is a source.
  if (operands.length < 2) return null;
  return { sources: operands.slice(0, -1), dest: operands[operands.length - 1], fromStage };
}

/** True when the instruction runs a frozen pnpm install. */
function isFrozenInstall(instruction) {
  return /^RUN\b/i.test(instruction.text)
    && /\bpnpm\s+install\b/.test(instruction.text)
    && /--frozen-lockfile/.test(instruction.text);
}

/**
 * Resolves where a COPY places a build-context file, in workspace-relative terms.
 * Docker copies a directory's *contents* into the destination, copies a file to the
 * destination itself, and copies multiple sources into the destination directory by
 * basename. Returns null when the COPY cannot deliver that file.
 */
function copyDestination(copy, targetRel) {
  for (const source of copy.sources) {
    const sourcePath = path.join(ROOT, source);
    let isDir = false;
    try {
      isDir = statSync(sourcePath).isDirectory();
    } catch {
      isDir = false;
    }
    const hasGlob = /[*?]/.test(source);
    if (isDir && !hasGlob) {
      const prefix = `${normalizeRel(source)}/`;
      if (!targetRel.startsWith(prefix)) continue;
      const destination = joinDest(copy.dest, targetRel.slice(prefix.length));
      if (destination === targetRel) return destination;
      continue;
    }
    if (hasGlob) {
      const sourceDir = normalizeRel(path.posix.dirname(source));
      if (sourceDir !== path.posix.dirname(targetRel)) continue;
      if (!globToRegExp(path.posix.basename(source)).test(path.posix.basename(targetRel))) continue;
    } else if (normalizeRel(source) !== targetRel) {
      continue;
    }
    const destination = copy.sources.length > 1 || isDirLikeDest(copy.dest)
      ? joinDest(copy.dest, path.posix.basename(targetRel))
      : normalizeRel(copy.dest);
    if (destination === targetRel) return destination;
  }
  return null;
}

/** Applies .dockerignore rules; the last matching rule wins, negation re-includes. */
function dockerignoreExcludes(targetRel) {
  let excluded = false;
  for (const raw of DOCKERIGNORE.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const negated = line.startsWith("!");
    const pattern = (negated ? line.slice(1) : line).trim().replace(/^\/+/, "").replace(/\/+$/, "");
    if (!pattern) continue;
    const matches = pattern === targetRel
      || targetRel.startsWith(`${pattern}/`)
      || globToRegExp(pattern).test(targetRel)
      || globToRegExp(`${pattern}/**`).test(targetRel);
    if (matches) excluded = !negated;
  }
  return excluded;
}

const declaredPatches = Object.entries(WORKSPACE.patchedDependencies || {});

for (const { file, stageName } of DOCKERFILES) {
  const stages = parseStages(readFileSync(path.join(ROOT, file), "utf8"));
  const depsStage = stages.find((stage) => stage.name === stageName);

  describe(`${file} ${stageName} stage - patched dependency inputs`, () => {
    it("declares at least one patched dependency to guard", () => {
      expect(declaredPatches.length).toBeGreaterThan(0);
      expect(depsStage, `${file} has no '${stageName}' stage`).toBeDefined();
    });

    it(`copies the workspace manifest that declares the patched dependencies into ${stageName}`, () => {
      const copies = depsStage.instructions.map(parseCopy).filter(Boolean);
      const sources = copies.flatMap((copy) => copy.sources.map(normalizeRel));
      expect(sources).toContain("pnpm-workspace.yaml");
    });

    it(`runs a frozen pnpm install in the ${stageName} stage`, () => {
      const installs = depsStage.instructions.filter(isFrozenInstall);
      expect(installs.length).toBeGreaterThan(0);
    });

    for (const [specifier, patchPath] of declaredPatches) {
      const patchRel = normalizeRel(patchPath);

      it(`copies the ${specifier} patch input into the ${stageName} stage before the frozen install`, () => {
        // The declared input must exist in the repository, so the COPY has a source.
        expect(existsSync(path.join(ROOT, patchRel)), `missing patch input ${patchRel}`).toBe(true);

        // The bytes must still match the hash frozen into the lockfile, otherwise a
        // frozen install rejects them and the patch silently stops applying.
        const hash = createHash("sha256").update(readFileSync(path.join(ROOT, patchRel))).digest("hex");
        expect(LOCKFILE.patchedDependencies?.[specifier], `lockfile has no frozen hash for ${specifier}`)
          .toBe(hash);

        // The build context must not exclude the input, or the COPY has nothing to read.
        expect(dockerignoreExcludes(patchRel), `.dockerignore excludes ${patchRel}`).toBe(false);

        const installIndex = depsStage.instructions.findIndex(isFrozenInstall);
        expect(installIndex, `${file} ${stageName} stage runs no frozen install`).toBeGreaterThanOrEqual(0);

        const landings = depsStage.instructions
          .map((instruction, index) => ({ index, copy: parseCopy(instruction) }))
          .filter((entry) => entry.copy && !entry.copy.fromStage)
          .map((entry) => ({ index: entry.index, destination: copyDestination(entry.copy, patchRel) }))
          .filter((entry) => entry.destination !== null);

        expect(landings.length, `${file} ${stageName} stage never copies ${patchRel} to its declared path`).toBeGreaterThan(0);
        expect(Math.min(...landings.map((entry) => entry.index)),
          `${patchRel} is copied after the frozen install`).toBeLessThan(installIndex);
      });
    }
  });
}
