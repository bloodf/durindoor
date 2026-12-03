import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import * as smoke from "../../scripts/verify-static-assets.mjs";

const scriptPath = fileURLToPath(new URL("../../scripts/verify-static-assets.mjs", import.meta.url));
const roots = [];
const leftovers = [];
// The checker creates its private root with os.tmpdir(), so this has to exist.
// It is still an inherited temp the child must not keep.
const inheritedTmp = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-parent-tmp-"));
// Loader and preload settings in this file are inert data, never an active
// setting for a native process. They point into a private directory that is
// never populated, so no marker can name a loadable library or a module path
// even if a future change leaks one into a real exec.
const loaderMarkerRoot = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-loader-marker-"));
const loaderMarker = {
  LD_PRELOAD: path.join(loaderMarkerRoot, "preload-marker.so"),
  LD_LIBRARY_PATH: path.join(loaderMarkerRoot, "library-marker"),
  DYLD_INSERT_LIBRARIES: path.join(loaderMarkerRoot, "insert-marker.dylib"),
  NODE_PATH: path.join(loaderMarkerRoot, "module-marker"),
};
// Every key the dynamic linker or the module loader reads at exec time.
const loaderKeys = Object.freeze([
  "LD_PRELOAD", "LD_LIBRARY_PATH", "DYLD_INSERT_LIBRARIES", "NODE_OPTIONS", "NODE_PATH",
]);
afterAll(() => {
  fs.rmSync(inheritedTmp, { recursive: true, force: true });
  fs.rmSync(loaderMarkerRoot, { recursive: true, force: true });
});

const forbiddenKeys = [
  "DURINDOOR_PG_URL", "DURINDOOR_PG_SSLMODE", "PGHOST", "PGUSER", "PGPASSWORD",
  "PGDATABASE", "PGPORT", "DATABASE_URL", "POSTGRES_URL",
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
  "http_proxy", "https_proxy", "all_proxy", "no_proxy",
  "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "NPM_TOKEN", "NODE_AUTH_TOKEN",
  "GH_TOKEN", "GITHUB_TOKEN", "AWS_SECRET_ACCESS_KEY",
  "LD_PRELOAD", "LD_LIBRARY_PATH", "DYLD_INSERT_LIBRARIES",
];

afterEach(() => {
  for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  for (const dir of leftovers.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function isText(value) {
  return Object.prototype.toString.call(value) === "[object String]";
}

function rememberPrivate(env) {
  if (!env) return;
  for (const value of [env.DATA_DIR, env.HOME, env.TMPDIR, env.XDG_CACHE_HOME]) {
    if (!isText(value) || !value.includes("durindoor-") || path.dirname(value) === value) continue;
    leftovers.push(value);
    const parent = path.dirname(value);
    if (path.basename(parent).startsWith("durindoor-")) leftovers.push(parent);
  }
}

function readChildEnv(standalone) {
  const env = JSON.parse(fs.readFileSync(path.join(standalone, "child-env.json"), "utf8"));
  rememberPrivate(env);
  return env;
}

// Shared parent values. The database, proxy, and credential entries are inert
// for the checker process and exist so the real run still proves the server
// allowlist drops them.
function baseEnv() {
  return {
    PATH: process.env.PATH,
    LANG: "C",
    HOME: "/inherited-home",
    TMPDIR: inheritedTmp,
    NEXT_DIST_DIR: "dist",
    DURINDOOR_BASE_PATH: "/router",
    DURINDOOR_PG_URL: "postgres://smoke-dummy:dummy@127.0.0.1:1/no-such-db",
    DURINDOOR_PG_SSLMODE: "require",
    DURINDOOR_DATABASE_ENGINE: "postgres",
    PGHOST: "203.0.113.10",
    PGUSER: "smoke-dummy",
    PGPASSWORD: "dummy-pg-password",
    PGDATABASE: "no-such-db",
    PGPORT: "1",
    DATABASE_URL: "postgres://smoke-dummy:dummy@127.0.0.1:1/no-such-db",
    POSTGRES_URL: "postgres://smoke-dummy:dummy@127.0.0.1:1/no-such-db",
    HTTP_PROXY: "http://127.0.0.1:9",
    HTTPS_PROXY: "http://127.0.0.1:9",
    ALL_PROXY: "socks5://127.0.0.1:9",
    NO_PROXY: "127.0.0.1",
    http_proxy: "http://127.0.0.1:9",
    https_proxy: "http://127.0.0.1:9",
    all_proxy: "socks5://127.0.0.1:9",
    no_proxy: "127.0.0.1",
    OPENAI_API_KEY: "dummy-openai-key",
    ANTHROPIC_API_KEY: "dummy-anthropic-key",
    NPM_TOKEN: "dummy-npm-token",
    NODE_AUTH_TOKEN: "dummy-node-auth",
    GH_TOKEN: "dummy-gh-token",
    GITHUB_TOKEN: "dummy-github-token",
    AWS_SECRET_ACCESS_KEY: "dummy-aws-secret",
    JWT_SECRET: "inherited-jwt-secret",
    API_KEY_SECRET: "inherited-api-key-secret",
  };
}

// The hostile source environment. The loader entries are data only: they are
// never handed to a real exec, they only feed the mocked allowlist checks.
function hostileEnv(extra = {}) {
  return {
    ...baseEnv(),
    ...loaderMarker,
    NODE_OPTIONS: "--no-deprecation",
    ...extra,
  };
}

// The environment for a real exec of the checker. It keeps the hostile
// database, proxy, and credential values so the real run still proves the
// server allowlist drops them, and it never carries a loader or preload
// setting: the dynamic linker and the module loader read those before any
// JavaScript in the checker can sanitize an environment.
function checkerEnv(extra = {}) {
  const env = hostileEnv(extra);
  for (const key of loaderKeys) delete env[key];
  return env;
}

function assertIsolated(env, parent) {
  for (const key of forbiddenKeys) expect(env[key], key).toBeUndefined();
  expect(env.NODE_OPTIONS || "").toBe("");
  expect(env.NODE_PATH || "").toBe("");
  expect(env.DURINDOOR_DATABASE_ENGINE).toBe("sqlite");
  expect(env.PATH).toBe(parent.PATH);
  expect(env.NEXT_DIST_DIR).toBe("dist");
  expect(env.DURINDOOR_BASE_PATH).toBe("/router");
  expect(env.JWT_SECRET).toBe("smoke-jwt-secret-do-not-reuse");
  expect(env.API_KEY_SECRET).toBe("smoke-api-key-secret-do-not-reuse");
  expect(env.HOSTNAME).toBe("127.0.0.1");
  expect(env.HOME).not.toBe("/inherited-home");
  expect(env.TMPDIR).not.toBe(parent.TMPDIR);
  expect(env.DATA_DIR).toBeTruthy();
  expect(env.XDG_CACHE_HOME).toBeTruthy();
  const root = path.dirname(env.HOME);
  expect(path.dirname(env.DATA_DIR)).toBe(root);
  expect(path.dirname(env.TMPDIR)).toBe(root);
  expect(path.dirname(env.XDG_CACHE_HOME)).toBe(root);
  for (const value of Object.values(env)) {
    const text = String(value);
    expect(text).not.toContain("dummy-");
    expect(text).not.toContain("inherited-");
    expect(text).not.toContain("postgres://");
    expect(text).not.toContain("203.0.113.10");
    expect(text).not.toContain("should-not-inject");
    expect(text).not.toContain("no-deprecation");
    expect(text).not.toContain(loaderMarkerRoot);
  }
}

function makeFixture(source) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-fixture-"));
  roots.push(root);
  const standalone = path.join(root, "dist", "standalone");
  fs.mkdirSync(standalone, { recursive: true });
  fs.writeFileSync(path.join(standalone, "custom-server.js"), source);
  return { root, standalone };
}

const recordEnv = `import fs from "node:fs";
import path from "node:path";
fs.writeFileSync(path.join(path.dirname(process.argv[1]), "child-env.json"), JSON.stringify(process.env));
`;

const signalSource = `${recordEnv}process.kill(process.pid, "SIGTERM");\n`;
const nonzeroSource = `${recordEnv}process.exit(7);\n`;
const successSource = `${recordEnv}
import http from "node:http";
const html = '<!doctype html><link href="/app.css" rel="stylesheet"><script src="/app.js"></script>';
const server = http.createServer((req, res) => {
  if (req.url === "/dashboard") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
    return;
  }
  if (req.url === "/app.js") {
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
    res.end("console.log(1)");
    return;
  }
  if (req.url === "/app.css") {
    res.writeHead(200, { "content-type": "text/css; charset=utf-8" });
    res.end("body{}");
    return;
  }
  res.writeHead(404);
  res.end();
});
server.listen(Number(process.env.PORT), "127.0.0.1");
`;

function runVerifier(cwd, env, timeoutMs = 8000, spawnImpl = spawn) {
  return new Promise((resolve) => {
    const child = spawnImpl(process.execPath, [scriptPath], {
      cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true,
    });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    const timer = setTimeout(() => {
      try { process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ }
    }, timeoutMs);
    const finish = (code, signal) => {
      clearTimeout(timer);
      try { process.kill(-child.pid, "SIGKILL"); } catch { /* group already gone */ }
      resolve({ code, signal, output });
    };
    child.once("error", (error) => finish(null, error.message));
    child.once("exit", (code, signal) => finish(code, signal));
  });
}

function fakeChild({ exitCode = null, signalCode = null, onKill } = {}) {
  const events = new EventEmitter();
  const child = {
    pid: 4242,
    exitCode,
    signalCode,
    signals: [],
    kill(signal) {
      child.signals.push(signal);
      if (onKill) onKill(child, signal, events);
    },
    once(event, listener) { events.once(event, listener); },
  };
  return { child, events };
}

function bounded(work, ms = 1000) {
  return Promise.race([
    work,
    new Promise((_, reject) => setTimeout(() => reject(new Error("cleanup hung")), ms)),
  ]);
}

describe("static asset smoke isolation", () => {
  it("fails nonzero when the inert child is signalled and does not wait out readiness", async () => {
    const { root, standalone } = makeFixture(signalSource);
    const result = await runVerifier(root, checkerEnv(), 5000);
    const env = readChildEnv(standalone);
    expect(result.code).toBe(1);
    expect(result.signal).toBeNull();
    expect(result.output).toContain("Server terminated by signal SIGTERM");
    expect(fs.existsSync(env.DATA_DIR)).toBe(false);
    assertIsolated(env, checkerEnv());
  });

  it("fails nonzero when the inert child exits during startup and removes its private directory", async () => {
    const { root, standalone } = makeFixture(nonzeroSource);
    const result = await runVerifier(root, checkerEnv());
    const env = readChildEnv(standalone);
    expect(result.code).toBe(1);
    expect(result.signal).toBeNull();
    expect(result.output).toContain("Server exited early with code 7");
    expect(fs.existsSync(env.DATA_DIR)).toBe(false);
    assertIsolated(env, checkerEnv());
  });

  it("fails nonzero when the standalone entry is missing", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-fixture-"));
    roots.push(root);
    const result = await runVerifier(root, checkerEnv());
    expect(result.code).toBe(1);
    expect(result.signal).toBeNull();
    expect(result.output).toContain("Standalone server not found");
  });

  it("accepts a disposable asset server and removes the private directory", async () => {
    const { root, standalone } = makeFixture(successSource);
    const result = await runVerifier(root, {
      PATH: process.env.PATH,
      LANG: "C",
      HOME: "/inherited-home",
      NEXT_DIST_DIR: "dist",
    });
    const env = readChildEnv(standalone);
    expect(result.code).toBe(0);
    expect(result.signal).toBeNull();
    expect(result.output).toContain("Static asset smoke OK: 2 assets");
    expect(fs.existsSync(env.DATA_DIR)).toBe(false);
  });

  it("drops a dummy inherited PostgreSQL URL and other parent credentials", async () => {
    const parent = hostileEnv();
    const seen = {};
    const entryDir = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-fixture-"));
    roots.push(entryDir);
    const serverEntry = path.join(entryDir, "custom-server.js");
    fs.writeFileSync(serverEntry, "// inert\n");
    const { child } = fakeChild({ exitCode: 7 });
    await expect(smoke.runStaticAssetSmoke({
      serverEntry,
      sourceEnv: parent,
      spawnImpl: (_exe, _args, options) => { seen.env = options.env; return child; },
      fetchImpl: async () => { throw new Error("fetch should not run after a nonzero exit"); },
      findPort: async () => 9,
      tmpRoot: entryDir,
      readinessTimeoutMs: 1000,
      graceMs: 40,
      killWaitMs: 40,
      sleepImpl: async () => {},
    })).rejects.toThrow("Server exited early with code 7");
    assertIsolated(seen.env, parent);
    expect(fs.existsSync(seen.env.DATA_DIR)).toBe(false);
  });

  it("keeps loader and preload inputs out of the native exec while the allowlist still drops them", async () => {
    const { root, standalone } = makeFixture(nonzeroSource);
    const captured = [];
    // The capture records the exec options and then runs the real spawn. No
    // native module is built and no preload is ever applied.
    const result = await runVerifier(root, checkerEnv(), 5000, (exe, args, options) => {
      captured.push({ exe, args, options });
      return spawn(exe, args, options);
    });
    expect(result.code).toBe(1);
    expect(captured).toHaveLength(1);
    const { exe, args, options } = captured[0];
    expect(exe).toBe(process.execPath);
    expect(args).toEqual([scriptPath]);
    // The dynamic linker and the module loader read these before any
    // JavaScript in the checker can sanitize an environment.
    for (const key of loaderKeys) {
      expect(options.env[key], key).toBeUndefined();
    }
    for (const value of Object.values(options.env)) {
      expect(String(value)).not.toContain(loaderMarkerRoot);
    }
    // The inherited database values still reach the checker, so the real run
    // keeps proving the server child is isolated from them.
    expect(options.env.DURINDOOR_PG_URL).toBe("postgres://smoke-dummy:dummy@127.0.0.1:1/no-such-db");
    expect(options.env.DURINDOOR_DATABASE_ENGINE).toBe("postgres");
    const env = readChildEnv(standalone);
    assertIsolated(env, checkerEnv());

    // The mocked source environment still carries the loader inputs as data,
    // and the server allowlist drops them.
    const parent = hostileEnv();
    expect(parent.LD_PRELOAD).toBe(loaderMarker.LD_PRELOAD);
    expect(parent.LD_LIBRARY_PATH).toBe(loaderMarker.LD_LIBRARY_PATH);
    expect(parent.DYLD_INSERT_LIBRARIES).toBe(loaderMarker.DYLD_INSERT_LIBRARIES);
    const entryDir = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-fixture-"));
    roots.push(entryDir);
    const serverEntry = path.join(entryDir, "custom-server.js");
    fs.writeFileSync(serverEntry, "// inert\n");
    const { child } = fakeChild({ exitCode: 7 });
    const seen = {};
    await expect(smoke.runStaticAssetSmoke({
      serverEntry,
      sourceEnv: parent,
      spawnImpl: (_exe, _args, options) => { seen.env = options.env; return child; },
      fetchImpl: async () => { throw new Error("fetch should not run after a nonzero exit"); },
      findPort: async () => 9,
      tmpRoot: entryDir,
      readinessTimeoutMs: 1000,
      graceMs: 40,
      killWaitMs: 40,
      sleepImpl: async () => {},
    })).rejects.toThrow("Server exited early with code 7");
    for (const key of loaderKeys) {
      expect(seen.env[key], key).toBeFalsy();
    }
    assertIsolated(seen.env, parent);
    expect(fs.existsSync(seen.env.DATA_DIR)).toBe(false);
  });

  it("returns immediately for a signalled child and again on a repeated cleanup", async () => {
    expect(smoke.stopStaticSmokeChild).toEqual(expect.any(Function));
    const { child } = fakeChild({ signalCode: "SIGTERM" });
    child.once = () => { throw new Error("cleanup waited for an exit that already happened"); };
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-cleanup-"));
    roots.push(directory);
    const cleanup = smoke.createStaticSmokeCleanup(() => child, () => directory);
    await bounded(cleanup());
    await bounded(cleanup());
    expect(child.signals).toEqual([]);
    expect(fs.existsSync(directory)).toBe(false);
  });

  it("bounds TERM then KILL when the child ignores the first signal", async () => {
    const { child } = fakeChild({
      onKill(proc, signal, events) {
        if (signal !== "SIGKILL") return;
        proc.signalCode = "SIGKILL";
        events.emit("exit", null, "SIGKILL");
      },
    });
    const started = Date.now();
    await bounded(smoke.stopStaticSmokeChild(child, 40, 40));
    expect(Date.now() - started).toBeLessThan(500);
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
    await bounded(smoke.stopStaticSmokeChild(child, 40, 40));
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
  });

  it("shares one in-flight cleanup across repeated calls", async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const { child } = fakeChild({
      onKill(proc, signal, events) {
        if (signal !== "SIGTERM") return;
        gate.then(() => {
          proc.signalCode = "SIGTERM";
          events.emit("exit", null, "SIGTERM");
        });
      },
    });
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-cleanup-"));
    roots.push(directory);
    const cleanup = smoke.createStaticSmokeCleanup(() => child, () => directory, 1000, 40);
    const first = cleanup();
    const second = cleanup();
    expect(second).toBe(first);
    expect(child.signals).toEqual(["SIGTERM"]);
    release();
    await bounded(first);
    await second;
    expect(fs.existsSync(directory)).toBe(false);
  });

  it("fails a signalled mocked child without fetching and still removes the private root", async () => {
    const parent = hostileEnv();
    const entryDir = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-fixture-"));
    roots.push(entryDir);
    const serverEntry = path.join(entryDir, "custom-server.js");
    fs.writeFileSync(serverEntry, "// inert\n");
    const { child } = fakeChild({ signalCode: "SIGTERM" });
    const listen = child.once.bind(child);
    child.once = (event, listener) => {
      if (event === "exit") throw new Error("cleanup waited for an exit that already happened");
      return listen(event, listener);
    };
    const seen = {};
    await expect(bounded(smoke.runStaticAssetSmoke({
      serverEntry,
      sourceEnv: parent,
      spawnImpl: (_exe, _args, options) => { seen.env = options.env; return child; },
      fetchImpl: async () => { throw new Error("fetch should not run"); },
      findPort: async () => 9,
      tmpRoot: entryDir,
      readinessTimeoutMs: 1000,
      graceMs: 40,
      killWaitMs: 40,
      sleepImpl: async () => {},
    }))).rejects.toThrow("Server terminated by signal SIGTERM");
    assertIsolated(seen.env, parent);
    expect(child.signals).toEqual([]);
    expect(fs.existsSync(seen.env.DATA_DIR)).toBe(false);
  });

  it("fails a mocked startup error and a missing entry without hanging", async () => {
    const entryDir = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-fixture-"));
    roots.push(entryDir);
    await expect(smoke.runStaticAssetSmoke({
      serverEntry: path.join(entryDir, "missing.js"),
      sourceEnv: hostileEnv(),
      tmpRoot: entryDir,
    })).rejects.toThrow(/Standalone server not found/);

    const serverEntry = path.join(entryDir, "custom-server.js");
    fs.writeFileSync(serverEntry, "// inert\n");
    const { child, events } = fakeChild();
    const seen = {};
    const run = smoke.runStaticAssetSmoke({
      serverEntry,
      sourceEnv: hostileEnv(),
      spawnImpl: (_exe, _args, options) => {
        seen.env = options.env;
        setImmediate(() => events.emit("error", new Error("ENOENT")));
        return child;
      },
      fetchImpl: async () => { throw new Error("not listening"); },
      findPort: async () => 9,
      tmpRoot: entryDir,
      readinessTimeoutMs: 2000,
      graceMs: 40,
      killWaitMs: 40,
      sleepImpl: () => new Promise((resolve) => setImmediate(resolve)),
    });
    await expect(bounded(run, 2000)).rejects.toThrow("Server failed to start: ENOENT");
    expect(fs.existsSync(seen.env.DATA_DIR)).toBe(false);
  });

  it("accepts mocked dashboard assets and passes the allowlisted environment to the child", async () => {
    const parent = hostileEnv();
    const entryDir = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-fixture-"));
    roots.push(entryDir);
    const serverEntry = path.join(entryDir, "custom-server.js");
    fs.writeFileSync(serverEntry, "// inert\n");
    const html = '<link href="/app.css" rel="stylesheet"><script src="/app.js"></script>';
    const { child } = fakeChild({
      onKill(proc, signal, events) {
        proc.signalCode = signal;
        events.emit("exit", null, signal);
      },
    });
    const seen = {};
    const result = await smoke.runStaticAssetSmoke({
      serverEntry,
      sourceEnv: parent,
      spawnImpl: (_exe, args, options) => {
        seen.env = options.env;
        seen.args = args;
        return child;
      },
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.endsWith("/dashboard")) {
          return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
        }
        if (href.endsWith("/app.js")) {
          return new Response("console.log(1)", { status: 200, headers: { "content-type": "text/javascript" } });
        }
        if (href.endsWith("/app.css")) {
          return new Response("body{}", { status: 200, headers: { "content-type": "text/css" } });
        }
        return new Response("missing", { status: 404 });
      },
      findPort: async () => 9,
      tmpRoot: entryDir,
      graceMs: 40,
      killWaitMs: 40,
      sleepImpl: async () => {},
    });
    expect(result.count).toBe(2);
    expect(result.port).toBe(9);
    expect(seen.args).toEqual([serverEntry]);
    expect(child.signals).toEqual(["SIGTERM"]);
    assertIsolated(seen.env, parent);
    expect(fs.existsSync(result.directory)).toBe(false);
  });

  // #2771 current-source completion: ownership of every response and proof of stop.
  function mockedRun(child, fetchImpl, extra = {}) {
    const entryDir = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-fixture-"));
    roots.push(entryDir);
    const serverEntry = path.join(entryDir, "custom-server.js");
    fs.writeFileSync(serverEntry, "// inert\n");
    const seen = {};
    const run = smoke.runStaticAssetSmoke({
      serverEntry,
      sourceEnv: hostileEnv(),
      spawnImpl: (_exe, _args, options) => { seen.env = options.env; return child; },
      fetchImpl,
      findPort: async () => 9,
      tmpRoot: entryDir,
      readinessTimeoutMs: 1000,
      graceMs: 40,
      killWaitMs: 40,
      sleepImpl: async () => {},
      log: () => {},
      ...extra,
    });
    return { run, seen };
  }

  const assetHtml = '<link href="/app.css" rel="stylesheet"><script src="/app.js"></script>';
  function assetResponse(href) {
    if (href.endsWith("/dashboard")) {
      return new Response(assetHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (href.endsWith("/app.js")) {
      return new Response("console.log(1)", { status: 200, headers: { "content-type": "text/javascript" } });
    }
    if (href.endsWith("/app.css")) {
      return new Response("body{}", { status: 200, headers: { "content-type": "text/css" } });
    }
    return new Response("missing", { status: 404 });
  }
  function stoppable() {
    return fakeChild({
      onKill(proc, signal, events) {
        proc.signalCode = signal;
        events.emit("exit", null, signal);
      },
    });
  }

  it("fails when the owned child dies during asset verification even though the listener still answers 200", async () => {
    const { child } = stoppable();
    const { run, seen } = mockedRun(child, async (url) => {
      const href = String(url);
      if (href.endsWith("/app.js")) child.exitCode = 3;
      return assetResponse(href);
    });
    await expect(bounded(run)).rejects.toThrow("Server exited early with code 3");
    expect(child.signals).toEqual([]);
    expect(fs.existsSync(seen.env.DATA_DIR)).toBe(false);
  });

  it("fails when the owned child is signalled after the last asset body is read", async () => {
    const { child } = stoppable();
    const { run, seen } = mockedRun(child, async (url) => {
      const href = String(url);
      const response = assetResponse(href);
      if (href.endsWith("/app.js")) {
        const read = response.arrayBuffer.bind(response);
        response.arrayBuffer = async () => {
          child.signalCode = "SIGKILL";
          return read();
        };
      }
      return response;
    });
    await expect(bounded(run)).rejects.toThrow("Server terminated by signal SIGKILL");
    expect(child.signals).toEqual([]);
    expect(fs.existsSync(seen.env.DATA_DIR)).toBe(false);
  });

  it("fails and preserves the private root when the child cannot be proved stopped", async () => {
    const { child } = fakeChild();
    const { run, seen } = mockedRun(child, async (url) => assetResponse(String(url)));
    const failure = await bounded(run).then(() => null, (error) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure.message).toContain("could not be proved stopped");
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
    const root = path.dirname(seen.env.DATA_DIR);
    expect(failure.message).toContain(root);
    expect(fs.existsSync(seen.env.DATA_DIR)).toBe(true);
    leftovers.push(root);
  });

  it("keeps the original failure first when the child also cannot be proved stopped", async () => {
    const { child } = fakeChild();
    const { run, seen } = mockedRun(child, async (url) => {
      const href = String(url);
      if (href.endsWith("/app.css")) return new Response("<!doctype html>", { status: 200, headers: { "content-type": "text/css" } });
      return assetResponse(href);
    });
    const failure = await bounded(run).then(() => null, (error) => error);
    expect(failure.message).toMatch(/^Asset \/app\.css: HTTP 200/);
    expect(failure.message).toContain("could not be proved stopped");
    expect(fs.existsSync(seen.env.DATA_DIR)).toBe(true);
    leftovers.push(path.dirname(seen.env.DATA_DIR));
  });

  it("reports stop proof from cleanup and never deletes under an unproved child", async () => {
    const { child } = fakeChild();
    expect(await bounded(smoke.stopStaticSmokeChild(child, 20, 20))).toBe(false);
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "static-smoke-cleanup-"));
    roots.push(directory);
    const kept = await bounded(smoke.createStaticSmokeCleanup(() => child, () => directory, 20, 20)());
    expect(kept).toEqual({ stopped: false, exitedBeforeCleanup: false, preserved: directory });
    expect(fs.existsSync(directory)).toBe(true);

    const { child: gone } = fakeChild({ exitCode: 0 });
    expect(await smoke.stopStaticSmokeChild(gone)).toBe(true);
    const removed = await bounded(smoke.createStaticSmokeCleanup(() => gone, () => directory)());
    expect(removed).toEqual({ stopped: true, exitedBeforeCleanup: true, preserved: null });
    expect(fs.existsSync(directory)).toBe(false);
  });

  it("does not treat a child without an exit listener as stopped until its codes say so", async () => {
    const child = { exitCode: null, signalCode: null, signals: [], kill(signal) { child.signals.push(signal); } };
    expect(await bounded(smoke.stopStaticSmokeChild(child, 20, 20))).toBe(false);
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
  });

  it("omits loader keys instead of setting them to empty strings", () => {
    const env = smoke.buildStaticSmokeEnv(hostileEnv(), "/h", "/d", "/t", "/c", 9);
    for (const key of [...loaderKeys, "DURINDOOR_PG_URL"]) expect(Object.hasOwn(env, key), key).toBe(false);
  });
});
