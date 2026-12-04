/**
 * The realtime limits are owned by core (`open-sse/config/realtimeLimits.cjs`);
 * the app path only re-exports them. Every case runs a Node child inside a
 * private copy of just the files involved, so nothing resolves back into the
 * checkout and no socket, server or provider code is involved.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CORE = "open-sse/config/realtimeLimits.cjs";
const FACADE = "src/shared/utils/realtimeConfig.js";
const CONFIG = "open-sse/config/runtimeConfig.js";
const SESSION = "open-sse/handlers/realtimeCore.js";
const LAYOUT = [
  CORE,
  FACADE,
  CONFIG,
  SESSION,
  "open-sse/config/errorConfig.js",
  "open-sse/utils/typeChecks.js",
  "open-sse/utils/typeChecks.cjs",
  "src/shared/utils/typeChecks.js",
];
const DEFAULTS = {
  MAX_SESSION_ITEMS: 100,
  MAX_REALTIME_FRAME_BYTES: 1024 * 1024,
  MAX_REALTIME_PREAUTH_FRAMES: 32,
  MAX_REALTIME_PREAUTH_BYTES: 2 * 1024 * 1024,
};
const ENV_NAMES = {
  MAX_SESSION_ITEMS: "REALTIME_MAX_SESSION_ITEMS",
  MAX_REALTIME_FRAME_BYTES: "REALTIME_MAX_FRAME_BYTES",
  MAX_REALTIME_PREAUTH_FRAMES: "REALTIME_MAX_PREAUTH_FRAMES",
  MAX_REALTIME_PREAUTH_BYTES: "REALTIME_MAX_PREAUTH_BYTES",
};

let staged;

beforeAll(() => {
  staged = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "realtime-limits-boundary-")));
  for (const file of LAYOUT) {
    fs.mkdirSync(path.dirname(path.join(staged, file)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, file), path.join(staged, file));
  }
});

afterAll(() => {
  fs.rmSync(staged, { recursive: true, force: true });
});

/** Load app facade, core module and both core consumers in a fresh Node process. */
function load(overrides = {}) {
  const program = `
    import assert from "node:assert/strict";
    import { createRequire } from "node:module";
    import path from "node:path";
    const root = process.cwd();
    const require = createRequire(path.join(root, "entry.cjs"));
    const [coreId, facadeId, sessionId] = ${JSON.stringify([CORE, FACADE, SESSION])}.map((file) => path.join(root, file));

    const config = await import("./${CONFIG}");
    const app = require("./${FACADE.replace(/\.js$/, "")}");
    const core = require(coreId);
    require(sessionId);
    assert.equal(app, core);
    assert.equal((await import("./${CORE}")).default, core);
    for (const id of [facadeId, sessionId]) {
      assert.ok(require.cache[id].children.some((child) => child.id === coreId), id);
    }
    assert.ok(!require.cache[sessionId].children.some((child) => child.id === facadeId));

    // Values are captured at module load.
    const captured = { ...core };
    for (const name of ${JSON.stringify(Object.values(ENV_NAMES))}) process.env[name] = "7777";
    assert.equal(require("./${FACADE}"), core);
    assert.deepEqual({ ...core }, captured);

    console.log(JSON.stringify({
      limits: core,
      config: { MAX_SESSION_ITEMS: config.MAX_SESSION_ITEMS, MAX_REALTIME_FRAME_BYTES: config.MAX_REALTIME_FRAME_BYTES },
    }));
  `;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", program], {
    cwd: staged,
    env: { PATH: process.env.PATH, HOME: staged, DATA_DIR: path.join(staged, "data"), TMPDIR: staged, ...overrides },
    encoding: "utf8",
    timeout: 10_000,
  });
  expect(child.error).toBeUndefined();
  expect(child.status, child.stderr).toBe(0);
  return JSON.parse(child.stdout);
}

/** Set every limit variable to the same raw string. */
function allSetTo(raw) {
  return Object.fromEntries(Object.values(ENV_NAMES).map((name) => [name, raw]));
}

function expectLimits(result, expected) {
  expect(result.limits).toEqual(expected);
  expect(result.config).toEqual({
    MAX_SESSION_ITEMS: expected.MAX_SESSION_ITEMS,
    MAX_REALTIME_FRAME_BYTES: expected.MAX_REALTIME_FRAME_BYTES,
  });
}

describe("realtime limits core boundary in a copied layout", () => {
  it("points core consumers at the core module", () => {
    expect(fs.readFileSync(path.join(ROOT, CONFIG), "utf8")).toContain('from "./realtimeLimits.cjs"');
    expect(fs.readFileSync(path.join(ROOT, SESSION), "utf8")).toContain('require("../config/realtimeLimits.cjs")');
    for (const file of [CONFIG, SESSION]) {
      expect(fs.readFileSync(path.join(ROOT, file), "utf8"), file).not.toContain("src/shared/utils/realtimeConfig.js\"");
      expect(fs.readFileSync(path.join(ROOT, file), "utf8"), file).not.toContain("src/shared/utils/realtimeConfig\"");
    }
  });

  it("shares one object with every default when nothing is set", () => {
    expectLimits(load(), DEFAULTS);
  });

  it("reads each variable into its own limit", () => {
    const expected = {
      MAX_SESSION_ITEMS: 11,
      MAX_REALTIME_FRAME_BYTES: 22,
      MAX_REALTIME_PREAUTH_FRAMES: 33,
      MAX_REALTIME_PREAUTH_BYTES: 44,
    };
    const env = Object.fromEntries(Object.entries(ENV_NAMES).map(([key, name]) => [name, String(expected[key])]));

    expectLimits(load(env), expected);
  });

  it.each(["", "  ", "abc", "0", "-5", "Infinity"])("falls back to the defaults for %j", (raw) => {
    expectLimits(load(allSetTo(raw)), DEFAULTS);
  });

  it.each([
    ["12abc", 12],
    ["3.9", 3],
    [" 7 ", 7],
    ["1e6", 1],
  ])("keeps parseInt semantics for %j", (raw, value) => {
    expectLimits(load(allSetTo(raw)), Object.fromEntries(Object.keys(DEFAULTS).map((key) => [key, value])));
  });
});
