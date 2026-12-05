import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { resolveAxeSource, resolveModule } from "../e2e/axe-source.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const helperUrl = new URL("../e2e/axe-source.mjs", import.meta.url);
const sandboxes = [];
let sandboxCounter = 0;

afterEach(() => {
  while (sandboxes.length) rmSync(sandboxes.pop(), { force: true, recursive: true });
});

/**
 * A private scratch root for one fixture. Built by hand rather than with a
 * scratch-directory helper so this stays a unit test: it owns no runtime
 * resource beyond its own tree.
 */
function createSandbox() {
  sandboxCounter += 1;
  const sandbox = path.join(os.tmpdir(), `durindoor-storybook-axe-${process.pid}-${sandboxCounter}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(sandbox, { recursive: true });
  sandboxes.push(sandbox);
  return sandbox;
}

/**
 * Build the pnpm isolated layout the repository installs:
 *
 *   sandbox/node_modules/@axe-core/playwright  -> .pnpm/<pkg>/node_modules/@axe-core/playwright
 *   sandbox/node_modules/.pnpm/<pkg>/node_modules/axe-core -> ../../axe-core@<v>/node_modules/axe-core
 *   sandbox/node_modules/.pnpm/axe-core@<v>/node_modules/axe-core/{package.json,axe.js,axe.min.js}
 *
 * The consumer's own node_modules never holds axe-core: pnpm links it only
 * next to its dependent, which is exactly the property that makes the old
 * literal node_modules/axe-core path unusable and the resolver necessary.
 */
function buildIsolatedLayout({ withAxeCore = true, withMinifiedBundle = true, withBundle = true } = {}) {
  const sandbox = createSandbox();
  const consumerFile = path.join(sandbox, "consumer", "storybook.spec.mjs");
  mkdirSync(path.dirname(consumerFile), { recursive: true });
  writeFileSync(consumerFile, "export {};\n");

  const store = path.join(sandbox, "node_modules", ".pnpm");
  const declaredDir = path.join(store, "@axe-core+playwright@4.13.0", "node_modules", "@axe-core", "playwright");
  mkdirSync(path.join(declaredDir, "dist"), { recursive: true });
  writeFileSync(path.join(declaredDir, "package.json"), `${JSON.stringify({ name: "@axe-core/playwright", version: "4.13.0", main: "./dist/index.js" })}\n`);
  writeFileSync(path.join(declaredDir, "dist", "index.js"), "module.exports = {};\n");

  const link = path.join(sandbox, "node_modules", "@axe-core", "playwright");
  mkdirSync(path.dirname(link), { recursive: true });
  symlinkSync(path.relative(path.dirname(link), declaredDir), link, "dir");

  const axeDir = path.join(store, "axe-core@4.13.0", "node_modules", "axe-core");
  if (withAxeCore) {
    mkdirSync(axeDir, { recursive: true });
    // The manifest always names an entry point. When the package ships no
    // bundle the entry point is absent, so Node reports the package as
    // unresolvable at this level instead of walking up to an ambient copy.
    writeFileSync(path.join(axeDir, "package.json"), `${JSON.stringify({ name: "axe-core", version: "4.13.0", main: "axe.js" })}\n`);
    if (withBundle) {
      writeFileSync(path.join(axeDir, "axe.js"), "/*! axe v4.13.0 */\n");
      if (withMinifiedBundle) writeFileSync(path.join(axeDir, "axe.min.js"), "/*! axe v4.13.0 */\n");
    }
    const axeLink = path.join(store, "@axe-core+playwright@4.13.0", "node_modules", "axe-core");
    symlinkSync(path.relative(path.dirname(axeLink), axeDir), axeLink, "dir");
  }
  return { sandbox, consumerFile, axeDir };
}

/** A Node resolution failure for a specifier that cannot be resolved. */
function moduleNotFound(specifier) {
  return Object.assign(new Error(`Cannot find module '${specifier}'`), { code: "MODULE_NOT_FOUND" });
}

describe("storybook axe source resolution", () => {
  it("resolves the axe bundle through the declared dependency in an isolated pnpm layout", () => {
    const { sandbox, consumerFile, axeDir } = buildIsolatedLayout();
    // The isolation property the fix depends on: axe-core is not in the
    // consumer's own node_modules, only next to the declared dependency.
    expect(existsSync(path.join(sandbox, "node_modules", "axe-core"))).toBe(false);
    const resolved = resolveAxeSource({ from: consumerFile });
    expect(resolved).toBe(path.join(axeDir, "axe.min.js"));
    expect(existsSync(resolved)).toBe(true);
    // The fixture's own nested copy, not an ambient one.
    expect(resolved.startsWith(sandbox)).toBe(true);
  });

  it("resolves axe-core from inside the declared dependency, never from the consumer", () => {
    const { consumerFile } = buildIsolatedLayout();
    const hops = [];
    const resolved = resolveAxeSource({
      from: consumerFile,
      resolve: (specifier, base) => {
        hops.push({ specifier, base });
        return resolveModule(specifier, base);
      },
    });
    expect(resolved).toBeTruthy();
    expect(hops.map((hop) => hop.specifier)).toEqual(["@axe-core/playwright", "axe-core"]);
    // The second hop resolves from the declared dependency's own location,
    // which is what keeps a transitive dependency reachable under pnpm.
    const declaredEntry = resolveModule("@axe-core/playwright", consumerFile);
    expect(hops[1].base).toBe(declaredEntry);
  });

  it("returns null when the declared dependency cannot be resolved", () => {
    const { consumerFile } = buildIsolatedLayout();
    expect(resolveAxeSource({
      from: consumerFile,
      resolve: (specifier, base) => {
        if (specifier === "@axe-core/playwright") throw moduleNotFound(specifier);
        return resolveModule(specifier, base);
      },
    })).toBeNull();
  });

  it("returns null when axe-core is unreachable from the declared dependency", () => {
    const { consumerFile } = buildIsolatedLayout();
    expect(resolveAxeSource({
      from: consumerFile,
      resolve: (specifier, base) => {
        if (specifier === "axe-core") throw moduleNotFound(specifier);
        return resolveModule(specifier, base);
      },
    })).toBeNull();
  });

  it("returns null when the axe-core package publishes no browser bundle", () => {
    const { consumerFile } = buildIsolatedLayout({ withBundle: false });
    expect(resolveAxeSource({ from: consumerFile })).toBeNull();
  });
  it("falls back to the package entry when no minified bundle is published", () => {
    const { consumerFile, axeDir } = buildIsolatedLayout({ withMinifiedBundle: false });
    expect(resolveAxeSource({ from: consumerFile })).toBe(path.join(axeDir, "axe.js"));
  });

  it("resolves the axe bundle the repository actually installs", () => {
    // The regression premise: under pnpm's isolated layout the repository
    // never materializes axe-core at the root of node_modules, so the old
    // literal lookup could not find the bundle the gate injects.
    const literal = path.join(repoRoot, "node_modules", "axe-core", "axe.min.js");
    expect(existsSync(literal)).toBe(false);

    const resolved = resolveAxeSource({ from: helperUrl });
    expect(resolved).toBeTruthy();
    expect(existsSync(resolved)).toBe(true);
    expect(path.basename(resolved)).toBe("axe.min.js");
    // The resolved file is the axe-core browser bundle, not some other script.
    expect(readFileSync(resolved, "utf8")).toMatch(/^\/\*! axe v\d+\.\d+\.\d+/);
    // It is owned by axe-core, the transitive dependency of the declared
    // @axe-core/playwright package the repository declares.
    const owner = JSON.parse(readFileSync(path.join(path.dirname(resolved), "package.json"), "utf8"));
    expect(owner.name).toBe("axe-core");
    expect(createRequire(helperUrl).resolve("@axe-core/playwright")).toContain("@axe-core");
  });
});
