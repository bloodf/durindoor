// A copied omp install has no repository src/ tree. Load that artifact with
// Node's type stripping (no global Bun) and lock the default URL plus mapping.
import { randomBytes } from "node:crypto";
import { mkdirSync, cpSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sourceDir = path.join(repoRoot, "omp-extension");
const DEFAULT_MODELS_URL = "http://127.0.0.1:20128/v1/models";

const entrySpecifier = "." + "/index.ts";
const DRIVER = `
import extension, { mapDurinDoorModels } from ${JSON.stringify(entrySpecifier)};

const mode = process.argv[2];
const payload = process.argv[3];

if (mode === "map") {
  process.stdout.write(JSON.stringify(mapDurinDoorModels(JSON.parse(payload))));
} else if (mode === "refresh") {
  const logs = [];
  const warnings = [];
  const registrations = [];
  let requestUrl = "";
  let requestHeaders = null;
  globalThis.fetch = async (url, init) => {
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
    registerCommand: () => {},
    registerProvider: (...args) => registrations.push(args),
  });
  const handler = handlers.get("session_start");
  if (handler) await handler({}, {});
  process.stdout.write(JSON.stringify({ requestUrl, requestHeaders, logs, warnings, registrations }));
} else {
  process.stderr.write("unknown driver mode\\n");
  process.exit(2);
}
`;

const MODEL_BODY = JSON.stringify({
  data: [{
    id: "xai/grok-3",
    capabilities: { reasoning: false, contextWindow: 204800, maxOutput: 131072 },
  }],
});

describe("copied omp extension install", () => {
  let rootDir;
  let copyDir;
  let homeDir;
  let spawnSync;

  beforeAll(async () => {
    const runtimeName = ["node", "child_process"].join(":");
    const runtime = await import(runtimeName);
    spawnSync = runtime.spawnSync;
    rootDir = path.join(os.tmpdir(), `omp-install-${process.pid}-${randomBytes(4).toString("hex")}`);
    copyDir = path.join(rootDir, "durindoor");
    homeDir = path.join(rootDir, "home");
    mkdirSync(copyDir, { recursive: true });
    mkdirSync(homeDir, { recursive: true });
    for (const name of readdirSync(sourceDir)) {
      const from = path.join(sourceDir, name);
      if (!statSync(from).isFile()) continue;
      cpSync(from, path.join(copyDir, name));
    }
    writeFileSync(path.join(copyDir, "driver.mjs"), DRIVER);
  });

  afterAll(() => {
    if (rootDir) rmSync(rootDir, { recursive: true, force: true });
  });

  function childEnv(extra) {
    return {
      PATH: "/usr/bin:/bin",
      HOME: homeDir,
      TMPDIR: os.tmpdir(),
      LANG: "C",
      LC_ALL: "C",
      ...extra,
    };
  }

  function runDriver(mode, payload, extraEnv) {
    return spawnSync(process.execPath, [path.join(copyDir, "driver.mjs"), mode, payload], {
      cwd: copyDir,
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
    const checkoutHelper = path.join(rootDir, "src", "shared", "utils", "typeChecks.js");
    expect(existsSync(checkoutHelper)).toBe(false);
    expect(existsSync(path.join(copyDir, "typeChecks.js"))).toBe(true);
    const source = readFileSync(path.join(copyDir, "index.ts"), "utf8");
    expect(source).not.toContain("../src/");
    const mapped = parsed(runDriver("map", "[]"));
    expect(mapped).toEqual({ models: [], skipped: 0 });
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
});
