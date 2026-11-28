/**
 * #2311: staging is declared in open-sse/executors/staged.json, not in comments.
 * An executor or provider module is staged when no production entry point can
 * import it. The manifest must match that set exactly, so both an undeclared
 * orphan and a promoted module still listed as staged fail here.
 */
import fs from "node:fs";
import { parse } from "@babel/parser";
import traverseModule from "@babel/traverse";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import manifest from "../../open-sse/executors/staged.json";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { hasSpecializedExecutor } from "../../open-sse/executors/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SOURCE = /\.(?:[cm]?js|jsx|tsx?)$/;
const NOT_PRODUCTION = /\.(?:test|spec|stories)\./;
// A copy-me template for new registry entries; it is never meant to be imported.
const TEMPLATES = new Set(["open-sse/providers/REGISTRY_TEMPLATE.js"]);
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)["']([^"'\n]+)["']/gm;

const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
  if (entry.name === "node_modules" || entry.name.startsWith(".")) return [];
  const relative = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return walk(relative);
  return SOURCE.test(entry.name) && !NOT_PRODUCTION.test(entry.name) ? [relative] : [];
});

const files = new Set([...walk("src"), ...walk("open-sse")]);

function resolveImport(from, specifier) {
  let base = null;
  if (specifier.startsWith(".")) base = path.posix.join(path.posix.dirname(from), specifier);
  else if (specifier.startsWith("@/")) base = `src/${specifier.slice(2)}`;
  else if (specifier === "open-sse" || specifier.startsWith("open-sse/")) base = specifier;
  if (!base) return null;
  return [base, `${base}.js`, `${base}.mjs`, `${base}.jsx`, `${base}.ts`, `${base}/index.js`].find((file) => files.has(file)) ?? null;
}

// Worker entry files are runtime asset edges, not static imports. Recognize
// only bound node:worker_threads constructors and these literal path forms;
// comments, unrelated strings, dynamic paths and shadowed names grant no edge.
function workerAssets(source, from, inventory = files) {
  if (!source.includes("node:worker_threads")) return [];
  const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
  const traverse = traverseModule.default || traverseModule;
  const targets = new Set();
  const imported = (ref, module, name) => {
    if (!ref?.isIdentifier()) return false;
    const binding = ref.scope.getBinding(ref.node.name);
    if (!binding?.constant || binding.path.parent.source?.value !== module) return false;
    return name === "default" ? binding.path.isImportDefaultSpecifier() :
      binding.path.isImportSpecifier() && binding.path.node.imported.name === name;
  };
  const metaUrl = (ref) => ref?.matchesPattern("import.meta.url");
  function paths(ref, visiting = new Set()) {
    if (!ref?.node) return [];
    if (ref.isStringLiteral()) return [ref.node.value];
    if (ref.isIdentifier()) {
      const binding = ref.scope.getBinding(ref.node.name);
      if (!binding?.constant || !binding.path.isVariableDeclarator() || visiting.has(binding)) return [];
      return paths(binding.path.get("init"), new Set([...visiting, binding]));
    }
    if (ref.isConditionalExpression()) {
      const test = ref.get("test");
      if (!test.isCallExpression() || !imported(test.get("callee"), "node:fs", "existsSync")) return [];
      const observed = paths(test.get("arguments.0"), visiting);
      const yes = paths(ref.get("consequent"), visiting);
      const no = paths(ref.get("alternate"), visiting);
      return observed.length && JSON.stringify(observed) === JSON.stringify(yes) && no.length ? [...yes, ...no] : [];
    }
    if (!ref.isCallExpression()) return [];
    const callee = ref.get("callee");
    const args = ref.get("arguments");
    if (callee.matchesPattern("process.cwd") && !ref.scope.getBinding("process") && !args.length) return ["."];
    if (!callee.isMemberExpression() || callee.node.computed || !imported(callee.get("object"), "node:path", "default")) return [];
    const method = callee.node.property.name;
    if (method === "dirname" && args.length === 1) {
      const arg = args[0];
      if (arg.isCallExpression() && imported(arg.get("callee"), "node:url", "fileURLToPath") && arg.node.arguments.length === 1 && metaUrl(arg.get("arguments.0"))) return [path.posix.dirname(from)];
      return [];
    }
    if (method !== "join" || !args.length) return [];
    const parts = args.map((arg) => paths(arg, visiting));
    if (parts.some((part) => part.length !== 1)) return [];
    return [path.posix.join(...parts.map((part) => part[0]))];
  }
  traverse(ast, { NewExpression(ref) {
    if (!imported(ref.get("callee"), "node:worker_threads", "Worker")) return;
    for (const target of paths(ref.get("arguments.0"))) {
      if (inventory.has(target)) targets.add(target);
    }
  } });
  return [...targets];
}

function unreachableModules() {
  const queue = [...files].filter((file) => file.startsWith("src/"));
  queue.push("open-sse/index.js", "open-sse/executors/index.js", "open-sse/providers/index.js");
  const seen = new Set();
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = fs.readFileSync(path.join(root, file), "utf8");
    queue.push(...workerAssets(source, file));
    for (const match of source.matchAll(IMPORT)) {
      const target = resolveImport(file, match[1]);
      if (target) queue.push(target);
    }
  }
  return [...files]
    .filter((file) => /^open-sse\/(?:executors|providers)\//.test(file) && !seen.has(file) && !TEMPLATES.has(file))
    .sort();
}

describe("executor staging manifest", () => {
  it("lists exactly the executor and provider modules production cannot reach", () => {
    expect(manifest.modules.map((entry) => entry.module).sort()).toEqual(unreachableModules());
  });

  it("follows both literal runtime-root and sibling Worker assets", () => {
    const source = fs.readFileSync(path.join(root, "open-sse/executors/deepseek-web/pow.js"), "utf8");
    const worker = "open-sse/executors/deepseek-web/deepseek-pow-worker.mjs";
    expect(workerAssets(source, "open-sse/executors/deepseek-web/pow.js")).toEqual([worker]);
    const imports = `import { Worker } from "node:worker_threads";
      import path from "node:path"; import { fileURLToPath } from "node:url";`;
    const inventory = new Set(["open-sse/executors/runtime.mjs", "open-sse/executors/nested/sibling.mjs"]);
    expect(workerAssets(`${imports} new Worker(path.join(process.cwd(), "open-sse/executors/runtime.mjs"));`, "open-sse/executors/nested/source.js", inventory)).toEqual(["open-sse/executors/runtime.mjs"]);
    expect(workerAssets(`${imports} new Worker(path.join(path.dirname(fileURLToPath(import.meta.url)), "sibling.mjs"));`, "open-sse/executors/nested/source.js", inventory)).toEqual(["open-sse/executors/nested/sibling.mjs"]);
  });

  it("does not promote strings, comments, dynamic or shadowed Worker references", () => {
    const imports = `import { Worker } from "node:worker_threads"; import path from "node:path";`;
    const inventory = new Set(["open-sse/executors/unused.mjs"]);
    const asset = 'path.join(process.cwd(), "open-sse/executors/unused.mjs")';
    for (const code of [
      `const unused = ${asset};`,
      `// new Worker(${asset});`,
      `new Worker(path.join(process.cwd(), suppliedName));`,
      `function f(Worker) { new Worker(${asset}); }`,
      `function f(path) { new Worker(${asset}); }`,
      `function f(process) { new Worker(${asset}); }`,
      `let target = ${asset}; target = suppliedName; new Worker(target);`,
      `new Worker(path.join(process.cwd(), "not-in-inventory.mjs"));`,
    ]) expect(workerAssets(`${imports} ${code}`, "open-sse/executors/source.js", inventory), code).toEqual([]);
  });

  it("marks every entry staged and gives a reason", () => {
    for (const entry of manifest.modules) {
      expect(entry.staged, entry.module).toBe(true);
      expect(entry.reason?.length, entry.module).toBeGreaterThan(0);
    }
  });

  it("declares a staged executor whose provider is already in the catalog", () => {
    const catalog = new Set(REGISTRY.map((entry) => entry.id));
    for (const entry of manifest.modules) {
      const id = path.basename(entry.module, ".js");
      expect(entry.catalogProvider, entry.module).toBe(catalog.has(id) ? id : undefined);
      if (entry.catalogProvider) expect(hasSpecializedExecutor(entry.catalogProvider), entry.module).toBe(false);
    }
  });
});
