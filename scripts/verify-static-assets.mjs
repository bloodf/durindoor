#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { isMainModule } from "./lib/is-main-module.mjs";

const SMOKE_JWT_SECRET = "smoke-jwt-secret-do-not-reuse";
const SMOKE_API_KEY_SECRET = "smoke-api-key-secret-do-not-reuse";

// Platform runtime the standalone process needs. Every other parent value is
// dropped: PostgreSQL settings, proxies, Node preload, and provider or
// publisher credentials.
const PLATFORM_ENV_KEYS = Object.freeze([
  "PATH", "PATHEXT", "SystemRoot", "SYSTEMROOT", "WINDIR", "COMSPEC",
  "LANG", "LC_ALL", "LC_CTYPE", "TZ",
]);

// The parent selects the build and the path prefix. These are not credentials.
const BUILD_ENV_KEYS = Object.freeze(["NEXT_DIST_DIR", "DURINDOOR_BASE_PATH"]);

function isNonEmptyString(value) {
  return Object.prototype.toString.call(value) === "[object String]" && value.length > 0;
}

function isFunction(value) {
  const tag = Object.prototype.toString.call(value);
  return tag === "[object Function]" || tag === "[object AsyncFunction]";
}

function copyEnv(target, source, keys) {
  if (!source) return;
  for (const key of keys) {
    const value = source[key];
    if (!isNonEmptyString(value)) continue;
    target[key] = value;
  }
}

// Allowlist only: dropped keys are absent, never set to "". The current
// custom-server.js normalizes "" to unset before any module reads it, but the
// driver treats DURINDOOR_PG_URL's presence as fail-closed PostgreSQL mode, so
// the key must not exist in the child at all. NODE_OPTIONS and NODE_PATH are
// absent too: Node reads them at exec time, before that normalization runs.
// SQLite is selected by the existing DURINDOOR_DATABASE_ENGINE=sqlite path;
// this does not change database-selection code.
export function buildStaticSmokeEnv(source, home, dataDir, tmp, cache, port, execPath = process.execPath) {
  const env = {};
  copyEnv(env, source, PLATFORM_ENV_KEYS);
  copyEnv(env, source, BUILD_ENV_KEYS);
  if (!env.PATH) env.PATH = path.dirname(execPath);
  env.HOME = home;
  env.USERPROFILE = home;
  env.XDG_CONFIG_HOME = path.join(home, "config");
  env.XDG_CACHE_HOME = cache;
  env.XDG_DATA_HOME = path.join(home, "data");
  env.APPDATA = home;
  env.LOCALAPPDATA = home;
  env.TMPDIR = tmp;
  env.TMP = tmp;
  env.TEMP = tmp;
  env.NODE_ENV = "production";
  env.HOSTNAME = "127.0.0.1";
  env.PORT = String(port);
  env.DATA_DIR = dataDir;
  env.JWT_SECRET = SMOKE_JWT_SECRET;
  env.API_KEY_SECRET = SMOKE_API_KEY_SECRET;
  env.DURINDOOR_DATABASE_ENGINE = "sqlite";
  env.NEXT_TELEMETRY_DISABLED = "1";
  env.DURINDOOR_BROWSER_AUTO_INSTALL = "0";
  env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
  return env;
}

// Node leaves exitCode null when a signal killed the child and sets signalCode.
export function childHasTerminated(child) {
  if (!child) return false;
  return (child.exitCode !== null && child.exitCode !== undefined)
    || (child.signalCode !== null && child.signalCode !== undefined);
}

function signalChild(child, signal) {
  try { child.kill(signal); }
  catch { /* already reaped */ }
}

function boundedWait(exited, timeoutMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    exited.then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

// A child that has already exited will not emit "exit" again. Return before
// waiting. A child that ignores both signals still returns within the budget.
// Resolves true only when the owned child is proved stopped (exit/signal code
// or an observed "exit" event); false means it may still be running.
export async function stopStaticSmokeChild(child, graceMs = 5000, killWaitMs = 2000) {
  if (!child || childHasTerminated(child)) return true;
  let finished = false;
  // Without an "exit" listener the wait cannot end early; the bounded timer
  // still ends it, and only exitCode/signalCode can then prove the stop.
  const exited = new Promise((resolve) => {
    if (!isFunction(child.once)) return;
    child.once("exit", () => {
      finished = true;
      resolve();
    });
  });
  const stopped = () => finished || childHasTerminated(child);
  if (stopped()) return true;
  signalChild(child, "SIGTERM");
  if (stopped()) return true;
  await boundedWait(exited, graceMs);
  if (stopped()) return true;
  signalChild(child, "SIGKILL");
  if (stopped()) return true;
  await boundedWait(exited, killWaitMs);
  return stopped();
}

// Resolves { stopped, exitedBeforeCleanup, preserved }. The private directory
// is removed only after the owned child is proved stopped. Otherwise it is
// kept (preserved names it) so nothing is deleted under a live process.
export function createStaticSmokeCleanup(getChild, getDirectory, graceMs = 5000, killWaitMs = 2000) {
  let pending = null;
  return function cleanupStaticSmoke() {
    if (pending) return pending;
    pending = (async () => {
      const child = getChild();
      const exitedBeforeCleanup = Boolean(child) && childHasTerminated(child);
      const stopped = await stopStaticSmokeChild(child, graceMs, killWaitMs);
      const directory = getDirectory();
      if (!stopped) return { stopped, exitedBeforeCleanup, preserved: directory || null };
      if (directory) {
        try { fs.rmSync(directory, { recursive: true, force: true }); }
        catch { /* Temp cleanup must not replace the smoke failure. */ }
      }
      return { stopped, exitedBeforeCleanup, preserved: null };
    })();
    return pending;
  };
}

function childFailure(child, startupError) {
  if (startupError) return new Error(`Server failed to start: ${startupError.message || startupError}`);
  if (!childHasTerminated(child)) return null;
  if (child.signalCode !== null && child.signalCode !== undefined) {
    return new Error(`Server terminated by signal ${child.signalCode}`);
  }
  return new Error(`Server exited early with code ${child.exitCode}`);
}

// Shared by the build-tree check and the relocated installed-artifact check.
export async function verifyStaticAssets(baseUrl, pageHtml, headers = {}, fetchImpl) {
  const request = fetchImpl ?? ((url, init) => fetch(url, init));
  const urls = new Set();
  const pattern = /(?:src|href)="(\/(?!\/)[^"?#]+\.(?:js|css|ico|webmanifest|woff2|svg|png)(?:[?#][^"]*)?)"/g;
  for (const match of pageHtml.matchAll(pattern)) urls.add(match[1]);
  if (![...urls].some((url) => /\.(js|css)(?:[?#]|$)/.test(url))) {
    throw new Error("No local .js/.css assets found in page HTML");
  }
  for (const url of urls) {
    // WHATWG URLs treat backslashes as slashes: a root-relative-looking path
    // can become an authority URL. Never send the smoke session off-origin.
    const target = new URL(url, baseUrl);
    if (target.origin !== new URL(baseUrl).origin || target.username || target.password) {
      throw new Error(`Asset URL must stay on the artifact origin: ${url}`);
    }
    const response = await request(target, {
      headers, redirect: "manual", signal: AbortSignal.timeout(10000),
    });
    const body = Buffer.from(await response.arrayBuffer());
    const type = response.headers.get("content-type") || "";
    if (response.status !== 200 || !body.length || /text\/html/i.test(type) ||
        /^\s*(?:<!doctype\s+html|<html\b)/i.test(body.toString("utf8", 0, 512))) {
      throw new Error(`Asset ${url}: HTTP ${response.status}, ${type || "no content type"}, ${body.length} bytes`);
    }
    if (/\.js(?:[?#]|$)/.test(url) && !/(?:javascript|ecmascript)/i.test(type) ||
        /\.css(?:[?#]|$)/.test(url) && !/^text\/css\b/i.test(type)) {
      throw new Error(`Asset ${url}: unexpected content type ${type}`);
    }
  }
  return urls.size;
}

const DIST_DIR = process.env.NEXT_DIST_DIR || ".next";
const BASE_STANDALONE = path.join(process.cwd(), DIST_DIR, "standalone");

function resolveStandaloneRoot(base) {
  if (fs.existsSync(path.join(base, "custom-server.js"))) return base;
  // workspace tracing mode nests the app under a project subdirectory
  const nested = fs.existsSync(base)
    ? fs.readdirSync(base)
        .map((name) => path.join(base, name))
        .find((dir) => fs.existsSync(path.join(dir, "custom-server.js")))
    : undefined;
  return nested || base;
}

const STANDALONE_ROOT = resolveStandaloneRoot(BASE_STANDALONE);
const SERVER_ENTRY = path.join(STANDALONE_ROOT, "custom-server.js");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForUrl(url, timeoutMs, child, request, sleepImpl, now, getStartupError) {
  const start = now();
  while (now() - start < timeoutMs) {
    const failure = childFailure(child, getStartupError());
    if (failure) throw failure;
    try {
      const response = await request(url, { redirect: "follow" });
      if (response.status < 500) return response.status;
    } catch {
      // server not ready yet
    }
    const failureAfter = childFailure(child, getStartupError());
    if (failureAfter) throw failureAfter;
    await sleepImpl(250);
  }
  const failure = childFailure(child, getStartupError());
  if (failure) throw failure;
  throw new Error(`Server did not respond within ${timeoutMs}ms`);
}

export async function runStaticAssetSmoke({
  serverEntry = SERVER_ENTRY,
  spawnImpl = spawn,
  fetchImpl,
  sourceEnv = process.env,
  execPath = process.execPath,
  tmpRoot = os.tmpdir(),
  readinessTimeoutMs = 30000,
  graceMs = 5000,
  killWaitMs = 2000,
  sleepImpl = sleep,
  now = () => Date.now(),
  log = (message) => console.log(message),
  findPort = findFreePort,
  installSignalHandlers = false,
} = {}) {
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Standalone server not found at ${serverEntry}. Run "npm run build" first.`);
  }

  const port = await findPort();
  const directory = fs.mkdtempSync(path.join(tmpRoot, "durindoor-static-smoke-"));
  const home = path.join(directory, "home");
  const dataDir = path.join(directory, "data");
  const tmp = path.join(directory, "tmp");
  const cache = path.join(directory, "cache");
  for (const dir of [home, path.join(home, "config"), path.join(home, "data"), dataDir, tmp, cache]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const childEnv = buildStaticSmokeEnv(sourceEnv, home, dataDir, tmp, cache, port, execPath);
  let child = null;
  let startupError = null;
  // With no IPC channel and before cleanup sends any signal, the only source
  // of a child "error" event is a failed spawn: no owned process exists, so
  // there is nothing to stop. Every other case needs exit/signal proof.
  const cleanup = createStaticSmokeCleanup(
    () => (startupError ? null : child), () => directory, graceMs, killWaitMs,
  );
  if (installSignalHandlers) {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
      process.once(signal, () => {
        cleanup().then(() => process.exit(1));
      });
    }
  }

  const baseRequest = fetchImpl ?? ((url, init) => fetch(url, init));
  // Every response must come while the owned child is alive. A 200 seen after
  // it died came from a stale or foreign listener and is not success.
  const assertChildAlive = () => {
    const failure = childFailure(child, startupError);
    if (failure) throw failure;
  };
  const request = async (url, init) => {
    assertChildAlive();
    const response = await baseRequest(url, init);
    assertChildAlive();
    return response;
  };
  let outcome = null;
  let failure = null;
  try {
    try {
      child = spawnImpl(execPath, [serverEntry], {
        env: childEnv,
        stdio: ["ignore", "inherit", "inherit"],
      });
    } catch (error) {
      throw new Error(`Server failed to start: ${error?.message || error}`);
    }
    if (child && isFunction(child.once)) {
      child.once("error", (error) => { startupError = error; });
    }

    const baseUrl = `http://127.0.0.1:${port}`;
    const pageUrl = `${baseUrl}/dashboard`;
    const pageStatus = await waitForUrl(
      pageUrl, readinessTimeoutMs, child, request, sleepImpl, now, () => startupError,
    );
    if (pageStatus !== 200) {
      throw new Error(`Page ${pageUrl} returned ${pageStatus}`);
    }

    const pageHtml = await request(pageUrl, { redirect: "follow" }).then((response) => response.text());
    const count = await verifyStaticAssets(baseUrl, pageHtml, {}, request);
    assertChildAlive();
    outcome = { count, port, directory };
  } catch (error) {
    failure = error;
  }

  const cleaned = await cleanup();
  if (!failure && cleaned.exitedBeforeCleanup) {
    failure = childFailure(child, startupError) || new Error("Server exited before cleanup");
  }
  if (!cleaned.stopped) {
    const note = `Server child could not be proved stopped; private directory preserved at ${cleaned.preserved}`;
    // Keep the original failure text first; the cleanup note never replaces it.
    failure = failure
      ? new Error(`${failure?.message || failure}; ${note}`, { cause: failure })
      : new Error(note);
  }
  if (failure) throw failure;
  log(`Static asset smoke OK: ${outcome.count} assets, port ${port}`);
  return outcome;
}

if (isMainModule(import.meta.url)) {
  runStaticAssetSmoke({ installSignalHandlers: true }).then(
    () => process.exit(0),
    (error) => {
      console.error(error?.message || error);
      process.exit(1);
    },
  );
}
