import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// GHSA-c859-jr93-m5j4: minimatch escape() before 11.0.8 leaves a leading `!` or `#`
// unescaped, so an "escaped" literal becomes a negation or a comment. glob 14.0.6's
// default entries embed minimatch 11.0.5 and re-export that escape(). These checks
// load glob the way the Storybook docgen plugin does (ESM `import("glob")`) and the
// way a CommonJS consumer next to it would (`require("glob")`), then exercise the
// exported API. They do not inspect version strings.
const root = resolve(import.meta.dirname, "../..");
const appRequire = createRequire(join(root, "package.json"));
const storyRequire = createRequire(appRequire.resolve("@storybook/react-vite"));
// The plugin exposes only an ESM import condition, so require.resolve cannot select it.
const docgenEntry = realpathSync(storyRequire.resolve.paths("@joshwooding/vite-plugin-react-docgen-typescript")
  .map(base => join(base, "@joshwooding/vite-plugin-react-docgen-typescript/dist/index.mjs"))
  .find(file => existsSync(file)));
const docgenDir = dirname(dirname(docgenEntry));
const docgenRequire = createRequire(docgenEntry);

// Real Node ESM resolution of a bare specifier, with the docgen package as parent.
const esmResolve = (specifier, parentDir) => {
  const run = spawnSync(process.execPath, [
    "--input-type=module",
    "-e",
    `process.stdout.write(import.meta.resolve(${JSON.stringify(specifier)}))`,
  ], { cwd: parentDir, encoding: "utf8", timeout: 30_000 });
  expect(run.status, run.stderr).toBe(0);
  return realpathSync(fileURLToPath(run.stdout));
};

const loaders = {
  "ESM import": async () => {
    const entry = esmResolve("glob", docgenDir);
    const globDir = entry.slice(0, entry.lastIndexOf(`${sep}dist${sep}`));
    const matcher = esmResolve("minimatch", globDir);
    return {
      entry,
      glob: await import(pathToFileURL(entry).href),
      minimatch: await import(pathToFileURL(matcher).href),
    };
  },
  "CJS require": async () => {
    const entry = realpathSync(docgenRequire.resolve("glob"));
    const globRequire = createRequire(entry);
    return { entry, glob: docgenRequire("glob"), minimatch: globRequire("minimatch") };
  },
};

const temporary = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const fixture = () => {
  const dir = mkdtempSync(join(tmpdir(), "durindoor-glob-entries-"));
  temporary.push(dir);
  for (const name of ["!keep.txt", "#note.txt", "other.txt", "a*b.txt", "axb.txt"]) writeFileSync(join(dir, name), "");
  return dir;
};

describe("glob default runtime entries escape leading ! and # (GHSA-c859-jr93-m5j4)", () => {
  for (const [label, load] of Object.entries(loaders)) {
    it(`${label} of glob runs the unbundled entry that re-exports the patched matcher`, async () => {
      const { entry, glob, minimatch } = await load();
      expect(entry.endsWith(`${sep}index.min.js`)).toBe(false);
      expect(entry.endsWith(`${sep}index.js`)).toBe(true);
      // The default entry shares escape()/unescape() with its external matcher, not a bundled copy.
      expect(glob.escape).toBe(minimatch.escape);
      expect(glob.unescape).toBe(minimatch.unescape);
    });

    it(`${label} escape() never yields a negated or comment pattern`, async () => {
      const { glob, minimatch } = await load();
      const mm = minimatch.minimatch;

      expect(glob.escape("!keep.txt")).toBe("\\!keep.txt");
      expect(glob.escape("#note.txt")).toBe("\\#note.txt");
      expect(glob.escape("!keep.txt", { windowsPathsNoEscape: true })).toBe("@(!)keep.txt");
      expect(glob.escape("#note.txt", { windowsPathsNoEscape: true })).toBe("[#]note.txt");
      expect(glob.escape("a*b.txt")).toBe("a\\*b.txt");
      expect(glob.escape("mid!dle#.txt")).toBe("mid!dle#.txt");

      // Escaped literals match exactly their own name.
      for (const options of [{}, { windowsPathsNoEscape: true }]) {
        const bang = glob.escape("!keep.txt", options);
        const hash = glob.escape("#note.txt", options);
        expect(mm("!keep.txt", bang, options)).toBe(true);
        expect(mm("other.txt", bang, options)).toBe(false);
        expect(mm("#note.txt", hash, options)).toBe(true);
        expect(mm("other.txt", hash, options)).toBe(false);
        expect(glob.unescape(bang, options)).toBe("!keep.txt");
        expect(glob.unescape(hash, options)).toBe("#note.txt");
      }

      // Negative controls: the same names unescaped keep their pattern meaning.
      expect(mm("other.txt", "!keep.txt")).toBe(true);
      expect(mm("!keep.txt", "!keep.txt")).toBe(true);
      expect(mm("#note.txt", "#note.txt")).toBe(false);
    });

    it(`${label} globbing with escaped names stays literal`, async () => {
      const { glob } = await load();
      const cwd = fixture();
      expect(glob.globSync(glob.escape("!keep.txt"), { cwd })).toEqual(["!keep.txt"]);
      expect(glob.globSync(glob.escape("#note.txt"), { cwd })).toEqual(["#note.txt"]);
      expect(glob.globSync(glob.escape("a*b.txt"), { cwd })).toEqual(["a*b.txt"]);
      expect(glob.globSync("a*b.txt", { cwd }).sort()).toEqual(["a*b.txt", "axb.txt"]);
      expect(glob.hasMagic(glob.escape("a*b.txt"))).toBe(false);
      expect(glob.globSync("*.txt", { cwd, ignore: [glob.escape("!keep.txt"), glob.escape("#note.txt")] }).sort())
        .toEqual(["a*b.txt", "axb.txt", "other.txt"]);
    });
  }
});

// GHSA-c859-jr93-m5j4: before minimatch 11.0.10, an own `__proto__` options key (as
// JSON.parse produces) became the prototype of the matcher's copied options, while
// the matcher was cached under the default-options key. A later call without options
// for the same pattern then reused the altered matcher.
describe("glob default runtime entries isolate the matcher options cache", () => {
  for (const [label, load] of Object.entries(loaders)) {
    it(`${label} hostile __proto__ options do not change a later default match`, async () => {
      const { minimatch } = await load();
      const mm = minimatch.minimatch;
      // Patterns used nowhere else, so the hostile call is the first to compile them.
      const unique = `${label.split(" ")[0]}-${process.pid}-${Date.now()}`;
      const literal = `${unique}-case.txt`;
      const negated = `!${unique}-negated.txt`;

      for (const [option, pattern] of [["nocase", literal], ["nonegate", negated]]) {
        const hostile = JSON.parse(`{"__proto__":{"${option}":true}}`);
        expect(Object.hasOwn(hostile, "__proto__")).toBe(true);
        mm("other.txt", pattern, hostile);
      }

      // Later default matches of those same patterns keep default semantics.
      expect(mm(literal.toUpperCase(), literal)).toBe(false);
      expect(mm(literal, literal)).toBe(true);
      expect(mm("other.txt", negated)).toBe(true);
      expect(mm(negated.slice(1), negated)).toBe(false);

      // Controls that no hostile call touched, then ordinary explicit options.
      const control = `${unique}-control.txt`;
      expect(mm(control.toUpperCase(), control)).toBe(false);
      expect(mm(control, control)).toBe(true);
      expect(mm("other.txt", `!${control}`)).toBe(true);
      expect(mm(control, `!${control}`)).toBe(false);
      expect(mm(control.toUpperCase(), control, { nocase: true })).toBe(true);
      expect(mm(`${unique}.txt`, `${unique}*.txt`)).toBe(true);
      expect(mm(`${unique}.md`, `${unique}*.txt`)).toBe(false);
    });
  }
});
