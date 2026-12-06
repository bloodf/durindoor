/**
 * Resolve the axe-core browser bundle that the Storybook accessibility gate
 * injects into every story.
 *
 * Why this is not a literal path
 * ------------------------------
 * The gate used to hardcode `<repo-root>/node_modules/axe-core/axe.min.js`.
 * pnpm's default `node-linker=isolated` only materializes a package at the
 * root of `node_modules/` when the root project declares it. `axe-core` is
 * declared by neither the root project nor `tests/`; it is a transitive
 * dependency of the declared `@axe-core/playwright`, so pnpm keeps it inside
 * the virtual store and links it next to its dependent only:
 *
 *   node_modules/.pnpm/axe-core@4.13.0/node_modules/axe-core/axe.min.js
 *   node_modules/.pnpm/@axe-core+playwright@4.13.0_.../node_modules/axe-core
 *
 * The literal path therefore never existed under pnpm. `AXE_SOURCE` was null,
 * every story reported "axe-core source missing; runtime scan not executed"
 * with a `fail` status, and the accessibility criteria were recorded as
 * unverified instead of being scanned.
 *
 * How it resolves now
 * -------------------
 * Standard Node module resolution is asked for the dependency the repository
 * actually declares (`@axe-core/playwright`) and then for `axe-core` *from
 * inside that package*. Resolving from the declared package's own location is
 * what makes its transitive dependency reachable: Node walks the parent
 * directories of `@axe-core/playwright`, which under pnpm is the virtual-store
 * directory holding the `axe-core` link. Nothing here is pnpm-specific, no
 * dependency, lockfile, or hoisting setting changes, and the same code resolves
 * the same file under a flat npm/yarn layout.
 *
 * The caller keeps the failure contract: a null result means "axe source
 * missing", and the accessibility gate still fails the story rather than
 * skipping the scan.
 */

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// The declared dependency. axe-core is reached only through it.
const AXE_PLAYWRIGHT_PACKAGE = "@axe-core/playwright";
const AXE_PACKAGE = "axe-core";
// The browser bundle the gate has always injected. axe-core publishes it next
// to its package entry; the entry is the fallback when the minified build is
// not shipped.
const AXE_BROWSER_BUNDLE = "axe.min.js";

/**
 * Find the install root of a package from one of its resolved files by walking
 * up to the nearest package.json that declares that package name. The manifest
 * names the root exactly, whatever the package's entry-point layout is.
 */
function packageRootFor(entryPath, packageName) {
  let dir = path.dirname(entryPath);
  for (;;) {
    const manifest = path.join(dir, "package.json");
    if (existsSync(manifest)) {
      try {
        if (JSON.parse(readFileSync(manifest, "utf8"))?.name === packageName) return dir;
      } catch {
        // An unreadable manifest is not this package's; keep walking.
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Resolve a module specifier from a given module path with the standard Node
 * resolver. Exported so the missing-dependency contract can be exercised
 * without depending on what the ambient module chain happens to contain.
 */
export function resolveModule(specifier, from) {
  return createRequire(from).resolve(specifier);
}

/**
 * Resolve the axe-core browser bundle, or null when it cannot be reached.
 *
 * @param {{ from?: string|URL, resolve?: (specifier: string, from: string|URL) => string }} options
 *   `from` is the module the declared dependency is resolved from; it defaults
 *   to this helper's own location, which sits beside the Storybook spec.
 *   `resolve` performs the module lookup and defaults to `resolveModule`.
 * @returns {string|null} absolute path to the axe-core browser bundle.
 */
export function resolveAxeSource({ from = import.meta.url, resolve = resolveModule } = {}) {
  // 1. The dependency the repository declares. A failure here means the
  //    dependency is not installed for this module.
  let declaredEntry;
  try {
    declaredEntry = resolve(AXE_PLAYWRIGHT_PACKAGE, from);
  } catch {
    return null;
  }
  // 2. axe-core, resolved from inside the declared dependency so that a
  //    transitive dependency stays reachable under an isolated layout.
  let axeEntry;
  try {
    axeEntry = resolve(AXE_PACKAGE, declaredEntry);
  } catch {
    return null;
  }
  // 3. The browser bundle the gate injects. The minified build is preferred
  //    because that is the file the gate has always injected; the package
  //    entry is the fallback for a package that ships no minified build.
  const root = packageRootFor(axeEntry, AXE_PACKAGE);
  const candidates = [];
  if (root) candidates.push(path.join(root, AXE_BROWSER_BUNDLE));
  candidates.push(axeEntry);
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}
