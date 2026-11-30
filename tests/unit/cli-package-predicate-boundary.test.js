// The published `durindoor` package ships the CLI tree as `src/`. Seven CLI
// modules pulled their runtime predicates from the repository tree with
// `../../../../src/shared/utils/typeChecks.cjs`, which escapes the installed
// package and lands in `node_modules/src/...` — a directory the package never
// ships. An installed launcher therefore failed with MODULE_NOT_FOUND as soon
// as it loaded `src/cli/utils/input.js`.
//
// This suite rebuilds a private installed-package layout from the real CLI
// artifact files, loads the real modules out of it, and proves that:
//
//   1. every affected module resolves the predicates from inside the package;
//   2. the escape target does not exist next to the installed package;
//   3. the packaged predicates keep the canonical semantics; and
//   4. the callers that depend on them still behave, including the #2777 tray
//      quit veto.
//
// Nothing here starts a CLI server, tray binary, service or provider. The tray
// runs against an inert stub, the menus never open a prompt, stdin raw mode is
// never primed, and no child process, signal or host hook is reachable.
import { cpSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const cliDir = path.join(repoRoot, "cli");

/** The seven modules whose first line imports the runtime predicates. */
const AFFECTED_MODULES = [
  { file: "src/cli/menus/combos.js", predicates: ["isObject", "isString"] },
  { file: "src/cli/tray/tray.js", predicates: ["isFunction"] },
  { file: "src/cli/utils/apiKeyExpiry.js", predicates: ["isFunction", "isString"] },
  { file: "src/cli/utils/comboModelId.js", predicates: ["isString"] },
  { file: "src/cli/utils/format.js", predicates: ["isNumber"] },
  { file: "src/cli/utils/input.js", predicates: ["isString"] },
  { file: "src/cli/utils/menuHelper.js", predicates: ["isFunction"] },
];

/** The specifier the published package must use for the predicates. */
const PACKAGED_PREDICATE_SPECIFIER = "../../shared/utils/typeChecks.cjs";

/** The specifier that escaped the installed package. */
const ESCAPING_PREDICATE_SPECIFIER = "../../../../src/shared/utils/typeChecks.cjs";

// --- private installed-package layout ---------------------------------------

const fixtureRoot = mkdtempSync(path.join(tmpdir(), "cli-pkg-boundary-"));
const modulesRoot = path.join(fixtureRoot, "node_modules");
const packageRoot = path.join(modulesRoot, "durindoor");
const packagedPredicate = path.join(packageRoot, "src/shared/utils/typeChecks.cjs");

const privateHome = path.join(fixtureRoot, "home");
const privateData = path.join(fixtureRoot, "data");
const privateTmp = path.join(fixtureRoot, "tmp");
const privateCache = path.join(fixtureRoot, "cache");
for (const dir of [modulesRoot, packageRoot, privateHome, privateData, privateTmp, privateCache]) {
  mkdirSync(dir, { recursive: true });
}

// The published artifact: `files` in cli/package.json ships cli.js, src and
// hooks as the package root.
copyFileSync(path.join(cliDir, "cli.js"), path.join(packageRoot, "cli.js"));
cpSync(path.join(cliDir, "src"), path.join(packageRoot, "src"), { recursive: true });
cpSync(path.join(cliDir, "hooks"), path.join(packageRoot, "hooks"), { recursive: true });
// The package also ships the built Next.js app bundle; the CLI reads the
// shared data-directory helper from it while loading. Mirrors the build step
// that copies src/lib/updater into cli/app/src/lib/updater.
cpSync(path.join(repoRoot, "src/lib/updater"), path.join(packageRoot, "app/src/lib/updater"), { recursive: true });

// Inert dependency stub: the CLI reads the machine id through this package.
const machineIdDir = path.join(modulesRoot, "node-machine-id");
mkdirSync(machineIdDir, { recursive: true });
writeFileSync(
  path.join(machineIdDir, "package.json"),
  JSON.stringify({ name: "node-machine-id", version: "0.0.0-stub", main: "index.js" }),
);
writeFileSync(
  path.join(machineIdDir, "index.js"),
  "module.exports = { machineIdSync: () => \"stub-machine-id\" };\n",
);

const packageRequire = createRequire(path.join(packageRoot, "src/cli/utils/input.js"));

// --- private environment ----------------------------------------------------

// env -i for the modules under test: HOME, DATA_DIR, TMPDIR and the caches
// point into the private fixture, and no ambient value reaches a sandbox.
vi.stubEnv("HOME", privateHome);
vi.stubEnv("USERPROFILE", privateHome);
vi.stubEnv("DATA_DIR", privateData);
vi.stubEnv("TMPDIR", privateTmp);
vi.stubEnv("XDG_CACHE_HOME", privateCache);
vi.stubEnv("XDG_CONFIG_HOME", privateCache);
vi.stubEnv("XDG_DATA_HOME", privateCache);
vi.stubEnv("npm_config_cache", path.join(privateCache, "npm"));

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(fixtureRoot, { recursive: true, force: true });
});

// --- helpers ----------------------------------------------------------------

function isInside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/** The specifier of the first-line require of a CommonJS module. */
function firstLineRequireSpecifier(source) {
  const firstLine = source.split("\n", 1)[0];
  const match = firstLine.match(/require\(\s*["']([^"']+)["']\s*\)/);
  return match ? match[1] : null;
}

function packagedSource(relativeFile) {
  return readFileSync(path.join(packageRoot, relativeFile), "utf8");
}

/**
 * Load a packaged module in a sandbox whose `require` resolves real files
 * inside the installed package and returns inert stubs for everything the
 * host owns. The module under test is never given a real process, terminal,
 * timer or dependency.
 */
function loadPackagedModule(relativeFile, { stubs = {}, globals = {} } = {}) {
  const absolute = path.join(packageRoot, relativeFile);
  const source = readFileSync(absolute, "utf8");
  const realRequire = createRequire(absolute);
  const timers = [];
  const console_ = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
  const fakeProcess = {
    platform: "darwin",
    env: {},
    exit: vi.fn(),
    kill: vi.fn(() => { throw new Error("real signal"); }),
    getuid: () => 1000,
    stdin: {
      isTTY: false,
      on: vi.fn(),
      removeListener: vi.fn(),
      resume: vi.fn(),
      setRawMode: vi.fn(() => { throw new Error("raw mode"); }),
      setEncoding: vi.fn(),
    },
    stdout: { write: vi.fn(), columns: 80 },
  };
  const context = {
    module: { exports: {} },
    exports: {},
    __dirname: path.dirname(absolute),
    __filename: absolute,
    console: console_,
    process: fakeProcess,
    Buffer,
    setTimeout: (fn, delay) => {
      const timer = { fn, delay, unref: () => {} };
      timers.push(timer);
      return timer;
    },
    clearTimeout: vi.fn(),
    setInterval: vi.fn(() => ({ unref: () => {} })),
    clearInterval: vi.fn(),
    require: (name) => (Object.prototype.hasOwnProperty.call(stubs, name) ? stubs[name] : realRequire(name)),
    ...globals,
  };
  vm.runInNewContext(source, context);
  return { exports: context.module.exports, context, timers, console: console_, process: fakeProcess };
}

// --- predicate oracle -------------------------------------------------------

// The canonical implementation the seven modules used to reach for. It is the
// oracle for "the packaged copy preserves the canonical semantics"; it is
// never a runtime dependency of the packaged module.
const canonicalPredicates = createRequire(import.meta.url)("../../src/shared/utils/typeChecks.cjs");

const PREDICATE_VALUES = [
  undefined, null, true, false, 0, 1, -1, NaN, Infinity, "", "text", "0",
  123n, Symbol("symbol"), [], [1, 2], {}, { a: 1 },
  () => {}, async () => {}, function* () {}, async function* () {}, class Shape {},
  new String("boxed"), new Number(1), new Boolean(true), new Date(0), /re/, Promise.resolve(),
];

describe("published CLI predicate imports stay inside the package", () => {
  it("ships the predicate module inside the installed package", () => {
    expect(existsSync(packagedPredicate)).toBe(true);
  });

  it("ships no shared helper next to the installed package", () => {
    // `node_modules/src` is where the old relative import escaped to.
    expect(existsSync(path.join(modulesRoot, "src"))).toBe(false);
  });

  it("cannot resolve the escaping specifier from the installed package", () => {
    const escaping = createRequire(path.join(packageRoot, "src/cli/utils/input.js"));
    expect(() => escaping.resolve(ESCAPING_PREDICATE_SPECIFIER)).toThrow(/Cannot find module/);
  });

  it.each(AFFECTED_MODULES)("resolves the predicates inside the package for $file", ({ file, predicates }) => {
    const source = packagedSource(file);
    const specifier = firstLineRequireSpecifier(source);

    expect(specifier).toBe(PACKAGED_PREDICATE_SPECIFIER);
    expect(source).not.toContain(ESCAPING_PREDICATE_SPECIFIER);

    const resolved = createRequire(path.join(packageRoot, file)).resolve(specifier);
    expect(resolved).toBe(packagedPredicate);
    expect(isInside(packageRoot, resolved)).toBe(true);

    // The module asks for exactly the predicates it uses.
    const firstLine = source.split("\n", 1)[0];
    expect(firstLine).toContain(predicates.join(", "));
  });

  it("loads every affected module out of the installed layout", () => {
    for (const { file } of AFFECTED_MODULES) {
      expect(() => packageRequire(path.join(packageRoot, file)), file).not.toThrow();
    }
    for (const { file } of AFFECTED_MODULES) {
      const entry = packageRequire.cache[path.join(packageRoot, file)];
      // The module required the packaged predicates, not a copy outside it.
      expect(entry.children.map((child) => child.id), file).toContain(packagedPredicate);
      for (const child of entry.children) {
        if (child.id.endsWith("typeChecks.cjs")) {
          expect(isInside(packageRoot, child.id), file).toBe(true);
        }
      }
    }
  });
});

describe("the packaged predicates keep the canonical semantics", () => {
  const packaged = packageRequire(packagedPredicate);

  it("exports the same predicates as the canonical module", () => {
    expect(Object.keys(packaged).sort()).toEqual(Object.keys(canonicalPredicates).sort());
  });

  it("agrees with the canonical module on every predicate and value", () => {
    for (const name of Object.keys(canonicalPredicates)) {
      if (name === "isBrowser") continue;
      for (const value of PREDICATE_VALUES) {
        expect(packaged[name](value), `${name}(${String(value)})`).toBe(canonicalPredicates[name](value));
      }
    }
  });

  it("agrees with the canonical module on the browser probe", () => {
    expect(packaged.isBrowser()).toBe(canonicalPredicates.isBrowser());
  });

  it("keeps the primitive-only string, number and boolean rules", () => {
    expect(packaged.isString("text")).toBe(true);
    expect(packaged.isString(new String("boxed"))).toBe(false);
    expect(packaged.isNumber(1)).toBe(true);
    expect(packaged.isNumber(NaN)).toBe(true);
    expect(packaged.isNumber(new Number(1))).toBe(false);
    expect(packaged.isBoolean(true)).toBe(true);
    expect(packaged.isBoolean(new Boolean(true))).toBe(false);
  });

  it("keeps the function and object rules", () => {
    expect(packaged.isFunction(() => {})).toBe(true);
    expect(packaged.isFunction(async () => {})).toBe(true);
    expect(packaged.isFunction(function* () {})).toBe(true);
    expect(packaged.isFunction({})).toBe(false);
    expect(packaged.isObject(null)).toBe(true);
    expect(packaged.isObject([])).toBe(true);
    expect(packaged.isObject(() => {})).toBe(false);
  });

  it("keeps the runtime type names", () => {
    expect(packaged.runtimeTypeName(null)).toBe("object");
    expect(packaged.runtimeTypeName([])).toBe("array");
    expect(packaged.runtimeTypeName("text")).toBe("string");
    expect(packaged.runtimeTypeName(1)).toBe("number");
    expect(packaged.runtimeTypeName(true)).toBe("boolean");
    expect(packaged.runtimeTypeName(() => {})).toBe("function");
    expect(packaged.runtimeTypeName(Symbol("s"))).toBe("symbol");
    expect(packaged.runtimeTypeName(1n)).toBe("bigint");
    expect(packaged.runtimeTypeName(undefined)).toBe("undefined");
  });
});

describe("the packaged callers keep their predicate behaviour", () => {
  it("resolves combo model ids through the packaged isString", () => {
    const { comboModelId } = packageRequire(path.join(packageRoot, "src/cli/utils/comboModelId.js"));

    expect(comboModelId("gpt-5")).toBe("gpt-5");
    expect(comboModelId({ fullModel: "vendor/gpt-5" })).toBe("vendor/gpt-5");
    expect(comboModelId({ provider: "vendor", model: "gpt-5" })).toBe("vendor/gpt-5");
    expect(comboModelId({ provider: "vendor", model: 5 })).toBe(null);
    expect(comboModelId("")).toBe(null);
    expect(comboModelId(null)).toBe(null);
  });

  it("formats numbers through the packaged isNumber", () => {
    const { formatNumber, formatBytes } = packageRequire(path.join(packageRoot, "src/cli/utils/format.js"));

    expect(formatNumber(1234.5)).toBe("1,234.5");
    expect(formatNumber("1234")).toBe("0");
    expect(formatNumber(NaN)).toBe("0");
    expect(formatBytes(2048)).toBe("2.00 KB");
    expect(formatBytes("2048")).toBe("0 B");
  });

  it("formats expiry through the packaged isFunction and isString", () => {
    const { formatExpiry, isExpired } = packageRequire(path.join(packageRoot, "src/cli/utils/apiKeyExpiry.js"));

    expect(formatExpiry(null)).toBe("Never expires");
    expect(formatExpiry("not-a-timestamp")).toBe("Invalid expiry");
    expect(formatExpiry("2030-01-01T00:00:00Z", Date.now(), (value) => value)).toBe("Expires: 2030-01-01T00:00:00Z");
    expect(formatExpiry("2030-01-01T00:00:00Z", Date.now(), "not-a-function")).toContain("Expires: ");
    expect(isExpired("2030-01-01T00:00:00Z")).toBe(false);
    expect(isExpired("not-a-timestamp")).toBe(true);
  });

  it("loads the prompt module without priming raw mode or a prompt", () => {
    const readlineCalls = [];
    const { exports } = loadPackagedModule("src/cli/utils/input.js", {
      stubs: {
        readline: {
          createInterface: vi.fn(() => { readlineCalls.push("createInterface"); throw new Error("menu prompt"); }),
          emitKeypressEvents: vi.fn(() => { readlineCalls.push("emitKeypressEvents"); throw new Error("raw mode"); }),
        },
      },
    });

    expect(readlineCalls).toEqual([]);
    expect(typeof exports.prompt).toBe("function");
    expect(typeof exports.promptSecret).toBe("function");
    expect(typeof exports.selectMenu).toBe("function");
    expect(typeof exports.confirm).toBe("function");
  });

  it("resolves menu labels and headers through the packaged isFunction", async () => {
    const selectMenu = vi.fn(async () => 1);
    const { exports } = loadPackagedModule("src/cli/utils/menuHelper.js", {
      stubs: { "./input": { selectMenu } },
    });
    // The menu repeats until an action reports false, so the action ends it.
    const action = vi.fn(async () => false);

    await exports.showMenuWithBack({
      title: "Combo",
      headerContent: (data) => `header:${data.id}`,
      refresh: async () => ({ id: 7 }),
      items: [{ label: (data) => `label:${data.id}`, action }],
    });

    expect(selectMenu).toHaveBeenCalledTimes(1);
    const rendered = selectMenu.mock.calls[0][1];
    expect(rendered[1].label).toBe("label:7");
    expect(selectMenu.mock.calls[0][4]).toBe("header:7");
    expect(action).toHaveBeenCalledWith({ id: 7 });
  });

  it("leaves plain menu labels and headers untouched", async () => {
    const selectMenu = vi.fn(async () => 0);
    const { exports } = loadPackagedModule("src/cli/utils/menuHelper.js", {
      stubs: { "./input": { selectMenu } },
    });

    await exports.showMenuWithBack({
      title: "Combo",
      headerContent: "plain-header",
      items: [{ label: "plain-label", action: vi.fn() }],
    });

    const rendered = selectMenu.mock.calls[0][1];
    expect(rendered[1].label).toBe("plain-label");
    expect(selectMenu.mock.calls[0][4]).toBe("plain-header");
  });
});

describe("the tray keeps the #2777 quit veto in the installed package", () => {
  const QUIT_ITEM = 3;

  class FakeSysTray {
    constructor(options) {
      this.options = options;
      this.killed = [];
      this.click = null;
    }
    onClick(handler) { this.click = handler; }
    ready() { return Promise.resolve(); }
    kill(graceful) { this.killed.push(graceful); }
    sendAction() {}
  }

  function loadTray() {
    const exec = vi.fn();
    const loaded = loadPackagedModule("src/cli/tray/tray.js", {
      stubs: {
        child_process: { exec },
        fs: { existsSync: () => false, readFileSync: () => Buffer.alloc(0), chmodSync: vi.fn() },
        systray2: { default: FakeSysTray },
        "./autostart": { isAutoStartEnabled: () => false, enableAutoStart: vi.fn(), disableAutoStart: vi.fn() },
        "./trayWin": { initWinTray: vi.fn(() => null) },
        "../../../hooks/sqliteRuntime": { getRuntimeNodeModules: () => null },
      },
    });
    return { ...loaded, exec };
  }

  it("keeps the tray and the launcher alive when the cleanup is refused", () => {
    const tray = loadTray();
    const onQuit = vi.fn(() => false);

    const instance = tray.exports.initTray({ port: 20128, onQuit, onError: vi.fn() });
    expect(instance).not.toBeNull();
    instance.click({ seq_id: QUIT_ITEM });

    expect(onQuit).toHaveBeenCalledTimes(1);
    // The tray binary is not killed and the launcher does not exit.
    expect(instance.killed).toEqual([]);
    expect(tray.process.exit).not.toHaveBeenCalled();
    expect(tray.timers.filter(({ delay }) => delay === 500)).toEqual([]);
    expect(tray.console.error).toHaveBeenCalled();
    expect(tray.console.error.mock.calls[0][0]).toContain("refused");
    expect(tray.exec).not.toHaveBeenCalled();
  });

  it("quits when the launcher confirms the cleanup", () => {
    const tray = loadTray();
    const onQuit = vi.fn(() => true);

    const instance = tray.exports.initTray({ port: 20128, onQuit, onError: vi.fn() });
    instance.click({ seq_id: QUIT_ITEM });

    expect(instance.killed).toEqual([true, false]);
    const exit = tray.timers.filter(({ delay }) => delay === 500);
    expect(exit).toHaveLength(1);
    expect(tray.process.exit).not.toHaveBeenCalled();
    exit[0].fn();
    expect(tray.process.exit).toHaveBeenCalledWith(0);
    expect(tray.exec).not.toHaveBeenCalled();
  });

  it("uses the packaged isFunction to find the tray child process", async () => {
    const tray = loadTray();
    const child = { pid: 4242, once: vi.fn(), kill: vi.fn() };
    const instance = tray.exports.initTray({ port: 20128, onQuit: vi.fn(), onError: vi.fn() });
    // A function-valued `process` is what the packaged isFunction selects.
    instance.process = () => child;

    const killed = tray.exports.killTray();

    expect(child.once).toHaveBeenCalledWith("exit", expect.any(Function));
    expect(instance.killed).toEqual([true]);
    // The graceful quit is not closed until the child reports its exit.
    expect(instance.killed).not.toContain(false);

    child.once.mock.calls[0][1]();
    await killed;

    expect(instance.killed).toEqual([true, false]);
    // No real signal was sent: the escalation timers never ran.
    expect(tray.process.kill).not.toHaveBeenCalled();
    expect(child.kill).not.toHaveBeenCalled();
  });
});
