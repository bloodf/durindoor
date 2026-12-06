#!/usr/bin/env node
/**
 * Required anti-slop / oxlint gate.
 *
 * Runs vendored dmmulroy/anti-slop (via oxlint) with every generic rule as
 * error. Exit code is non-zero when any diagnostic remains.
 *
 * Oxlint does not rely on Node type stripping. The
 * vendored plugin is pre-bundled to `tools/oxlint/anti-slop/index.bundle.js`
 * by `scripts/build-anti-slop-plugin.mjs` before oxlint runs.
 *
 * @see internal/docs/local-development.mdx
 * @see https://github.com/dmmulroy/anti-slop
 */

import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isNumber, isString } from "../src/shared/utils/typeChecks.js";
import { isMainModule } from "./lib/is-main-module.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OXLINT_CLI = path.join(ROOT, "node_modules", "oxlint", "dist", "cli.js");

/**
 * oxlint prints this line (before the JSON report) when the requested scope
 * resolved to zero lintable files.
 */
const NO_FILES_PREFIX = "No files found to lint";

/**
 * Canonical identity of a path, with every symlink component resolved.
 *
 * Follows the same convention as `scripts/lib/is-main-module.mjs`: the realpath
 * is the identity the filesystem actually uses, and Windows paths are compared
 * case-insensitively.
 *
 * @param {string} target
 * @returns {string}
 */
function canonicalPath(target) {
  let resolved;
  try {
    resolved = realpathSync.native(target);
  } catch (err) {
    throw new Error(
      `runOxlint: cannot resolve canonical path for ${target}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

/**
 * True when `child` is strictly inside `parent`.
 *
 * `parent` itself and any sibling (`..`, `../x`) are outside. The comparison
 * is segment-based, so a legitimate entry whose name merely starts with `..`
 * stays inside.
 *
 * @param {string} parent
 * @param {string} child
 * @returns {boolean}
 */
function isInsideDirectory(parent, child) {
  const relative = path.relative(parent, child);
  if (relative === "" || path.isAbsolute(relative)) return false;
  return relative !== ".." && !relative.startsWith(`..${path.sep}`);
}

/**
 * Resolve the lint scope handed to oxlint.
 *
 * Without `sources` the scope is the `root` directory walk (`.`). oxlint's
 * directory walk honors ignore rules from ancestors outside `root`, so a
 * fixture root that lives under an ignored ancestor (a `node_modules` path, or
 * a directory excluded by an enclosing repository's `.gitignore` /
 * `.git/info/exclude`) silently resolves to zero files. `sources` pins an
 * explicit scope instead: each path is passed to oxlint verbatim, which is
 * linted even when an ancestor of `root` is ignored.
 *
 * Explicit sources never widen the gate: `.oxlintrc.json` `ignorePatterns`
 * still apply to them, so dependencies and vendored files stay unlinted.
 *
 * Containment is enforced on the canonical (symlink-resolved) identity of the
 * root and of the requested source, not on the lexical path alone. A lexical
 * check accepts `root/inside.js` when that path is a symlink to a sibling
 * `outside.js`, which lets the gate read and lint a file outside the root.
 * Both escapes are rejected here:
 *
 * - an outside-root symlink target (`root/inside.js` -> `../outside.js`), and
 * - a symlinked directory escape (`root/linkdir/file.js`, where `linkdir`
 *   points outside the root).
 *
 * A symlink whose target stays inside the canonical root remains a valid
 * source. The scope stays root-relative, so report filenames stay
 * root-relative. The default scan (no `sources`) is unchanged, and a scope
 * that lints nothing still throws instead of reading as a clean tree.
 *
 * @param {string} root
 * @param {string[] | undefined} sources
 * @returns {string[]}
 */
function resolveScope(root, sources) {
  if (sources === undefined) return ["."];
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new Error("runOxlint: sources must be a non-empty array of paths relative to root");
  }

  // The canonical root is the only tree the gate may read from.
  const canonicalRoot = canonicalPath(root);

  return sources.map((source) => {
    if (!isString(source) || source.trim() === "") {
      throw new Error("runOxlint: every source must be a non-empty path string");
    }
    const resolved = path.resolve(root, source);
    if (!existsSync(resolved)) {
      throw new Error(`runOxlint: source not found under root: ${source}`);
    }
    if (!isInsideDirectory(root, resolved)) {
      throw new Error(`runOxlint: source must stay inside root: ${source}`);
    }
    // The lexical path stays inside root, but a symlink can still point
    // outside it. Compare canonical identities before the source is linted.
    const canonical = canonicalPath(resolved);
    if (!isInsideDirectory(canonicalRoot, canonical)) {
      throw new Error(
        `runOxlint: source resolves outside root through a symlink: ${source} -> ${canonical}`,
      );
    }
    // Relative on purpose: report filenames stay root-relative.
    return path.relative(root, resolved);
  });
}

/**
 * Invoke oxlint and return parsed JSON report.
 *
 * Fail-closed by construction: an empty scope is never a pass. oxlint exits 0
 * with `number_of_files: 0` when every requested path is ignored, so a
 * zero-file report throws instead of being read as "0 diagnostics".
 *
 * @param {{ root?: string, args?: string[], sources?: string[] }} [opts]
 * @returns {{ report: object, status: number, stderr: string }}
 */
export function runOxlint(opts = {}) {
  // Absolute root: the config path, the containment checks and the oxlint
  // working directory must all name the same directory.
  const root = path.resolve(opts.root ?? ROOT);
  const configPath = path.join(root, ".oxlintrc.json");
  const scope = resolveScope(root, opts.sources);
  const oxlintArgs = opts.args ?? ["-c", configPath, "--quiet", "-f", "json", ...scope];

  const result = spawnSync(process.execPath, [OXLINT_CLI, ...oxlintArgs], {
    cwd: root,
    env: process.env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

  if (result.error) {
    throw result.error;
  }

  const stdout = String(result.stdout ?? "").trim();
  if (!stdout) {
    throw new Error(
      `oxlint produced empty stdout (status=${result.status}). stderr:\n${result.stderr}`,
    );
  }

  if (stdout.startsWith(NO_FILES_PREFIX)) {
    throw new Error(
      `oxlint linted no files (status=${result.status}, scope=${scope.join(" ")}). ` +
        "An ignored or empty scope is never a pass: pin an explicit source, or move the " +
        "scope out of an ignored ancestor (node_modules, or an enclosing repository's ignore rules).",
    );
  }

  let report;
  try {
    report = JSON.parse(stdout);
  } catch (err) {
    throw new Error(
      `failed to parse oxlint JSON: ${err instanceof Error ? err.message : err}\n---\n${stdout.slice(0, 500)}`,
    );
  }

  if (!isNumber(report?.number_of_files) || report.number_of_files < 1) {
    throw new Error(
      `oxlint reported no linted files (number_of_files=${report?.number_of_files}, ` +
        `scope=${scope.join(" ")}). A zero-file report is never a pass.`,
    );
  }

  return {
    report,
    status: result.status ?? 1,
    stderr: String(result.stderr ?? ""),
  };
}

/**
 * Run the gate over the repository root.
 *
 * A runner failure (unparseable report, failed runner, or a scope that linted
 * nothing) fails the gate; it is never reported as a clean tree.
 *
 * @param {string[]} argv
 * @returns {Promise<number>}
 */
export async function main(argv = process.argv.slice(2)) {
  void argv;

  if (!existsSync(OXLINT_CLI)) {
    console.error(`oxlint CLI missing at ${path.relative(ROOT, OXLINT_CLI)}. Run npm ci.`);
    return 1;
  }

  let run;
  try {
    run = runOxlint();
  } catch (err) {
    console.error(`anti-slop gate failed: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
  const { report, stderr, status } = run;
  if (stderr && /Failed to (parse|load)/i.test(stderr)) {
    console.error(stderr);
    return 1;
  }

  const diagnostics = (report.diagnostics ?? []).filter(
    (d) => !d.severity || d.severity === "error",
  );

  if (diagnostics.length > 0) {
    spawnSync(process.execPath, [OXLINT_CLI, "-c", path.join(ROOT, ".oxlintrc.json"), "--quiet", "."], {
      cwd: ROOT,
      env: process.env,
      encoding: "utf8",
      stdio: "inherit",
      maxBuffer: 64 * 1024 * 1024,
    });
    console.error(
      `anti-slop gate failed: ${diagnostics.length} error(s). Fix every diagnostic; do not baseline.`,
    );
    return 1;
  }

  if (status !== 0 && diagnostics.length === 0) {
    console.error(stderr);
    return status === null ? 1 : status;
  }

  console.log(
    `anti-slop gate OK (0 diagnostics across ${report.number_of_files ?? "?"} files).`,
  );
  return 0;
}

if (isMainModule(import.meta.url)) {
  main().then((code) => process.exit(code));
}
