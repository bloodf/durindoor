// A copied omp install has no repository src/ tree. Load that artifact with
// Node's type stripping (no global Bun) and lock the default URL plus mapping.
//
// The fixture mirrors the documented omp install: the extension files are copied
// into a private home at omp's user extension root (~/.omp/agent/extensions/<name>)
// and the copied entry is loaded from there, so the run exercises the installed
// artifact instead of the checkout.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sourceDir = path.join(repoRoot, "omp-extension");
const DEFAULT_MODELS_URL = "http://127.0.0.1:20128/v1/models";
// omp resolves user extensions from ~/.omp/agent/extensions (omp-extension/README.md).
const EXTENSION_ROOT = path.join(".omp", "agent", "extensions");

const MODEL_BODY = JSON.stringify({
  data: [{
    id: "xai/grok-3",
    capabilities: { reasoning: false, contextWindow: 204800, maxOutput: 131072 },
  }],
});

/**
 * True when the path runs through a `node_modules` segment. Node refuses to strip
 * types for such files (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING), so a copied
 * `.ts` artifact has to live outside every node_modules tree to load.
 */
function hasNodeModulesSegment(dir) {
  return path.normalize(dir).split(path.sep).includes("node_modules");
}

/** The platform temp dir with TMPDIR/TMP/TEMP stripped, as the sandbox fallback. */
function platformTemp(execFileSync) {
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => !["TMPDIR", "TMP", "TEMP"].includes(key.toUpperCase())));
  const parent = execFileSync(process.execPath, ["-e", "process.stdout.write(require('node:os').tmpdir())"], {
    env, encoding: "utf8", timeout: 5000,
  });
  return realpathSync(parent);
}

function driverSource(entryUrl) {
  return `
import extension, { mapDurinDoorModels } from ${JSON.stringify(entryUrl)};

const mode = process.argv[2];
const payload = process.argv[3];

if (mode === "map") {
  process.stdout.write(JSON.stringify(mapDurinDoorModels(JSON.parse(payload))));
} else if (mode === "refresh" || mode === "refresh-twice") {
  const logs = [];
  const warnings = [];
  const registrations = [];
  const commands = new Map();
  let requestUrl = "";
  let requestHeaders = null;
  let requestCount = 0;
  globalThis.fetch = async (url, init) => {
    requestCount += 1;
    requestUrl = String(url);
    requestHeaders = init && init.headers ? init.headers : null;
    return new Response(payload, { status: 200, headers: { "content-type": "application/json" } });
  };
  const handlers = new Map();
  extension({
    logger: {
      debug: (...args) => logs.push(args),
      info: (...args) => logs.push(args),
      warn: (...args) => warnings.push(args),
    },
    on: (event, handler) => handlers.set(event, handler),
    registerCommand: (name, options) => commands.set(name, options),
    registerProvider: (...args) => registrations.push(args),
  });
  const handler = handlers.get("session_start");
  if (handler) await handler({}, {});
  // A second refresh (the /durindoor-refresh command) must land on the same
  // provider registration instead of appending a second model list.
  if (mode === "refresh-twice") {
    const command = commands.get("durindoor-refresh");
    if (command) await command.handler();
  }
  process.stdout.write(JSON.stringify({ requestUrl, requestHeaders, requestCount, logs, warnings, registrations }));
} else {
  process.stderr.write("unknown driver mode\\n");
  process.exit(2);
}
`;
}

describe("copied omp extension install", () => {
  let rootDir;
  let artifactDir;
  let homeDir;
  let tmpDir;
  let driverPath;
  let spawnSync;
  let execFileSync;

  beforeAll(async () => {
    const runtimeName = ["node", "child_process"].join(":");
    const runtime = await import(runtimeName);
    spawnSync = runtime.spawnSync;
    execFileSync = runtime.execFileSync;

    // The private fixture must not inherit a node_modules ancestor: Node refuses
    // to strip types for a .ts file under one, so the copied entry could not
    // load at all. CI sandboxes can point TMPDIR inside the install cache, so
    // fall back to the platform temp there.
    const inherited = realpathSync(os.tmpdir());
    const parent = hasNodeModulesSegment(inherited) ? platformTemp(execFileSync) : inherited;
    if (hasNodeModulesSegment(parent)) {
      throw new Error(`Isolation requires no node_modules ancestor: ${parent}`);
    }

    rootDir = mkdtempSync(path.join(parent, "omp-install-"));
    homeDir = path.join(rootDir, "home");
    tmpDir = path.join(rootDir, "tmp");
    artifactDir = path.join(homeDir, EXTENSION_ROOT, "durindoor");
    mkdirSync(artifactDir, { recursive: true });
    mkdirSync(tmpDir, { recursive: true });
    for (const name of readdirSync(sourceDir)) {
      const from = path.join(sourceDir, name);
      if (!statSync(from).isFile()) continue;
      cpSync(from, path.join(artifactDir, name));
    }
    driverPath = path.join(rootDir, "driver.mjs");
    writeFileSync(driverPath, driverSource(pathToFileURL(path.join(artifactDir, "index.ts")).href));
  });

  afterAll(() => {
    if (rootDir) rmSync(rootDir, { recursive: true, force: true });
  });

  function childEnv(extra) {
    return {
      PATH: "/usr/bin:/bin",
      HOME: homeDir,
      // The child keeps a private temp: it never writes into the shared temp
      // tree the fixture parent was chosen from.
      TMPDIR: tmpDir,
      LANG: "C",
      LC_ALL: "C",
      ...extra,
    };
  }

  function runDriver(mode, payload, extraEnv) {
    return spawnSync(process.execPath, [driverPath, mode, payload], {
      cwd: artifactDir,
      env: childEnv(extraEnv),
      encoding: "utf8",
      timeout: 20000,
    });
  }

  function parsed(result) {
    expect(result.status, `${result.stderr || ""}${result.stdout || ""}`).toBe(0);
    return JSON.parse(result.stdout);
  }

  it("loads the copied artifact without the checkout helper", () => {
    // The private install tree carries no repository src/ tree: the extension
    // ships its own typeChecks.js and never reaches back into the checkout.
    expect(existsSync(path.join(homeDir, "src", "shared", "utils", "typeChecks.js"))).toBe(false);
    expect(existsSync(path.join(artifactDir, "src"))).toBe(false);
    expect(existsSync(path.join(artifactDir, "typeChecks.js"))).toBe(true);
    const source = readFileSync(path.join(artifactDir, "index.ts"), "utf8");
    expect(source).not.toContain("../src/");
    // The copied entry is loaded by Node's own type stripping, which refuses
    // files under a node_modules ancestor; the private fixture must stay clear.
    expect(hasNodeModulesSegment(rootDir)).toBe(false);
    const mapped = parsed(runDriver("map", "[]"));
    expect(mapped).toEqual({ models: [], skipped: 0 });
  });

  it("copies the extension files byte-identically", () => {
    const installed = readdirSync(artifactDir).sort();
    const shipped = readdirSync(sourceDir)
      .filter((name) => statSync(path.join(sourceDir, name)).isFile())
      .sort();
    expect(installed).toEqual(shipped);
    for (const name of shipped) {
      const from = readFileSync(path.join(sourceDir, name));
      const to = readFileSync(path.join(artifactDir, name));
      expect(to.equals(from), name).toBe(true);
    }
  });

  it("skips malformed rows and preserves the skip count", () => {
    const mapped = parsed(runDriver("map", JSON.stringify([
      null,
      { id: "missing-capabilities" },
      { id: "bad-output", capabilities: { contextWindow: 1, maxOutput: 0 } },
      { id: "ok", capabilities: { reasoning: false, contextWindow: 8, maxOutput: 4 } },
    ])));
    expect(mapped.skipped).toBe(3);
    expect(mapped.models).toEqual([
      expect.objectContaining({ id: "ok", contextWindow: 8, maxTokens: 4, reasoning: false }),
    ]);
  });

  it("honors declared thinking efforts before the format fallback", () => {
    const mapped = parsed(runDriver("map", JSON.stringify([
      {
        id: "kimi/kimi-k3",
        capabilities: {
          reasoning: true,
          thinkingFormat: "kimi",
          thinkingCanDisable: false,
          thinkingEfforts: ["none", "low", "high", "max", "ultra"],
          contextWindow: 262144,
          maxOutput: 131072,
        },
      },
      {
        id: "kimi/format-only",
        capabilities: {
          reasoning: true,
          thinkingFormat: "kimi",
          thinkingCanDisable: true,
          thinkingEfforts: ["none", "ultra"],
          contextWindow: 1024,
          maxOutput: 128,
        },
      },
      {
        id: "cx/gpt-5.6-sol-review",
        capabilities: {
          reasoning: true,
          thinkingFormat: "openai",
          thinkingCanDisable: true,
          thinkingEfforts: ["high", "max"],
          contextWindow: 1024,
          maxOutput: 128,
        },
      },
    ])));
    expect(mapped.skipped).toBe(0);
    expect(mapped.models[0].thinking).toEqual({
      mode: "effort",
      efforts: ["low", "high", "max"],
      requiresEffort: true,
    });
    expect(mapped.models[1].thinking).toEqual({
      mode: "effort",
      efforts: ["low", "medium", "high", "max"],
      requiresEffort: false,
    });
    expect(mapped.models[2].thinking).toEqual({
      mode: "effort",
      efforts: ["high", "max"],
      requiresEffort: false,
    });
  });

  it("uses the gateway default base URL", () => {
    const body = parsed(runDriver("refresh", MODEL_BODY));
    expect(body.requestUrl).toBe(DEFAULT_MODELS_URL);
    expect(body.requestHeaders).toBeNull();
    expect(body.registrations[0][1].baseUrl).toBe("http://127.0.0.1:20128/v1");
    expect(body.registrations[0][1].apiKey).toBe("N/A");
    expect(body.registrations[0][1]).not.toHaveProperty("authHeader");
  });

  it("keeps an explicit base URL override and does not log the key", () => {
    const key = "super-secret-never-log";
    const declared = JSON.stringify({
      data: [{
        id: "kimi/kimi-k3",
        capabilities: {
          reasoning: true,
          thinkingFormat: "kimi",
          thinkingCanDisable: false,
          thinkingEfforts: ["low", "high", "max"],
          contextWindow: 262144,
          maxOutput: 131072,
        },
      }],
    });
    const result = runDriver("refresh", declared, {
      DURINDOOR_BASE_URL: "http://gateway.test/v1/",
      DURINDOOR_API_KEY: key,
    });
    const body = parsed(result);
    expect(body.requestUrl).toBe("http://gateway.test/v1/models");
    expect(body.requestHeaders).toEqual({ Authorization: `Bearer ${key}` });
    expect(body.registrations[0][1].baseUrl).toBe("http://gateway.test/v1/");
    expect(body.registrations[0][1].apiKey).toBe(key);
    expect(body.registrations[0][1].models[0].thinking).toEqual({
      mode: "effort",
      efforts: ["low", "high", "max"],
      requiresEffort: true,
    });
    expect(result.stderr).not.toContain(key);
    expect(JSON.stringify({ logs: body.logs, warnings: body.warnings })).not.toContain(key);
  });

  it("replaces the provider registration when the refresh runs again", () => {
    const body = parsed(runDriver("refresh-twice", MODEL_BODY));
    // session_start and /durindoor-refresh each refresh: the provider is
    // replaced under the same name instead of appending a second model list.
    expect(body.requestCount).toBe(2);
    expect(body.registrations.map(([name]) => name)).toEqual(["durindoor", "durindoor"]);
    expect(body.registrations[1][1]).toEqual(body.registrations[0][1]);
    expect(body.registrations[1][1].models).toHaveLength(1);
  });
});
