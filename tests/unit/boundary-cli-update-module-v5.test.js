// #2292: the launcher update check, extracted into
// cli/src/cli/launcherUpdateCheck.js. Every effect is a fake port: nothing here
// reaches a registry, installs, restarts or arms a real timer.
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const modulePath = fileURLToPath(new URL("../../cli/src/cli/launcherUpdateCheck.js", import.meta.url));
const { createUpdateChecker } = require(modulePath);
// The version policy the launcher binds today.
const { compareVersions } = require("../../cli/cli.js");

/** Fake ports that record every effect, in order, in `log`. */
function harness({ skip = false, overrides = {} } = {}) {
  const log = [];
  const timers = [];
  const requests = [];
  const state = { skip };
  const pkg = { name: "durindoor", version: "4.11.0" };
  const https = {
    get(url, options, onResponse) {
      const req = new EventEmitter();
      req.destroy = () => log.push("destroy");
      requests.push({ req, url, options, onResponse, receiver: this });
      log.push("get");
      return req;
    },
  };
  const ports = {
    pkg,
    compareVersions,
    https,
    setTimeout: (fn, ms) => {
      const timer = { fn, ms };
      timers.push(timer);
      log.push(`setTimeout:${ms}`);
      return timer;
    },
    clearTimeout: (handle) => {
      handle.cleared = true;
      log.push("clearTimeout");
    },
    createSpinner: (text) => ({
      start() {
        log.push(`spinner:start:${text}`);
        return { stop: () => log.push("spinner:stop") };
      },
    }),
    getSkipUpdate: () => state.skip,
    ...overrides,
  };
  const { checkForUpdate } = createUpdateChecker(ports);

  /** Deliver a registry response for one request. */
  function respond(chunks, { index = 0, statusCode = 200 } = {}) {
    const res = new EventEmitter();
    res.statusCode = statusCode;
    requests[index].onResponse(res);
    const listeners = res.eventNames();
    for (const chunk of [].concat(chunks)) res.emit("data", chunk);
    res.emit("end");
    return listeners;
  }

  /** The promise's outcome so far, without waiting for it to settle. */
  const peek = (promise) => Promise.race([promise, Promise.resolve("pending")]);

  return { log, timers, requests, state, pkg, https, checkForUpdate, respond, peek };
}

const START = ["spinner:start:Checking for updates...", "setTimeout:8000", "get"];
const SETTLE = ["clearTimeout", "spinner:stop"];

describe("launcher update check: loading and construction", () => {
  it("loads in bare Node with no dependency, timer, request or output", () => {
    const script = `
      const Module = require("node:module");
      const effects = [];
      const load = Module._load;
      Module._load = function (request, ...rest) { effects.push("require:" + request); return load.call(this, request, ...rest); };
      for (const name of ["setTimeout", "setInterval", "setImmediate"]) global[name] = () => effects.push(name);
      for (const name of ["log", "warn", "error"]) console[name] = () => effects.push("console." + name);
      const exported = require(${JSON.stringify(modulePath)});
      Module._load = load;
      process.stdout.write(JSON.stringify({ effects, keys: Object.keys(exported) }));
    `;
    const child = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", env: {}, timeout: 30_000 });
    expect(child.status).toBe(0);
    expect(child.stderr).toBe("");
    expect(JSON.parse(child.stdout)).toEqual({
      effects: [`require:${modulePath}`],
      keys: ["createUpdateChecker"],
    });
  });

  it("creates a checker without reading state or touching a port", () => {
    const touched = () => { throw new Error("port used during construction"); };
    const checker = createUpdateChecker({
      pkg: { get name() { return touched(); }, get version() { return touched(); } },
      compareVersions: touched,
      https: { get get() { return touched(); } },
      setTimeout: touched,
      clearTimeout: touched,
      createSpinner: touched,
      getSkipUpdate: touched,
    });
    expect(Object.keys(checker)).toEqual(["checkForUpdate"]);
  });
});

describe("launcher update check: skip and request", () => {
  it("reads the skip state on every call and does nothing while it is set", async () => {
    const h = harness({ skip: true });
    await expect(h.checkForUpdate()).resolves.toBeNull();
    expect(h.log).toEqual([]);

    h.state.skip = false;
    const pending = h.checkForUpdate();
    expect(h.log).toEqual(START);
    h.respond('{"version":"4.12.0"}');
    await expect(pending).resolves.toBe("4.12.0");

    h.state.skip = true;
    h.log.length = 0;
    await expect(h.checkForUpdate()).resolves.toBeNull();
    expect(h.log).toEqual([]);
  });

  it("requests the live package's latest release with a 3s timeout on the given https object", async () => {
    const h = harness();
    h.pkg.name = "renamed-package";
    h.pkg.version = "9.0.0";
    const pending = h.checkForUpdate();
    const [request] = h.requests;
    expect(request.url).toBe("https://registry.npmjs.org/renamed-package/latest");
    expect(request.options).toEqual({ timeout: 3000 });
    expect(request.receiver).toBe(h.https);
    expect(request.req.eventNames()).toEqual(["error", "timeout"]);
    expect(h.timers.map((timer) => timer.ms)).toEqual([8000]);
    expect(await h.peek(pending)).toBe("pending");

    expect(h.respond('{"version":"8.9.9"}')).toEqual(["data", "end"]);
    await expect(pending).resolves.toBeNull();
  });
});

describe("launcher update check: version policy", () => {
  it.each([
    ["a newer patch", '{"version":"4.11.1"}', "4.11.1"],
    ["a newer major", '{"version":"5.0.0"}', "5.0.0"],
    ["a newer minor with a prerelease tag", '{"version":"4.12.0-rc.1"}', "4.12.0-rc.1"],
    ["the installed version", '{"version":"4.11.0"}', null],
    ["an older version", '{"version":"4.10.9"}', null],
    ["a prerelease of the next patch", '{"version":"4.11.1-beta"}', null],
    ["no version field", '{"error":"Not found"}', null],
    ["an empty version", '{"version":""}', null],
    ["a non-string version", '{"version":5}', null],
    ["a JSON null body", "null", null],
    ["a non-JSON body", "<html>502</html>", null],
    ["an empty body", "", null],
  ])("settles %s", async (_label, body, expected) => {
    const h = harness();
    const pending = h.checkForUpdate();
    h.respond(body);
    await expect(pending).resolves.toBe(expected);
    expect(h.log).toEqual([...START, ...SETTLE]);
    expect(h.timers[0].cleared).toBe(true);
  });

  it("joins a body split across chunks and does not inspect the HTTP status", async () => {
    const h = harness();
    const pending = h.checkForUpdate();
    h.respond([Buffer.from('{"vers'), Buffer.from('ion":"4.20.0"}')], { statusCode: 500 });
    await expect(pending).resolves.toBe("4.20.0");
  });

  it("asks the bound comparator and reports only a positive result", async () => {
    for (const [result, expected] of [[1, "0.0.1"], [0, null], [-1, null]]) {
      const calls = [];
      const h = harness({ overrides: { compareVersions: (a, b) => { calls.push([a, b]); return result; } } });
      const pending = h.checkForUpdate();
      h.respond('{"version":"0.0.1"}');
      await expect(pending).resolves.toBe(expected);
      expect(calls).toEqual([["0.0.1", "4.11.0"]]);
    }
  });

  it("treats a comparator failure as no update", async () => {
    const h = harness({ overrides: { compareVersions: () => { throw new Error("bad version"); } } });
    const pending = h.checkForUpdate();
    h.respond('{"version":"5.0.0"}');
    await expect(pending).resolves.toBeNull();
    expect(h.log).toEqual([...START, ...SETTLE]);
  });
});

describe("launcher update check: failures settle once", () => {
  it("resolves null on a request error and ignores what follows", async () => {
    const h = harness();
    const pending = h.checkForUpdate();
    h.requests[0].req.emit("error", new Error("ENOTFOUND"));
    h.requests[0].req.emit("error", new Error("again"));
    h.respond('{"version":"5.0.0"}');
    h.timers[0].fn();
    await expect(pending).resolves.toBeNull();
    expect(h.log).toEqual([...START, ...SETTLE]);
  });

  it("destroys the request before settling on a socket timeout", async () => {
    const h = harness();
    const pending = h.checkForUpdate();
    h.requests[0].req.emit("timeout");
    h.requests[0].req.emit("error", new Error("socket hang up"));
    await expect(pending).resolves.toBeNull();
    expect(h.log).toEqual([...START, "destroy", ...SETTLE]);
  });

  it("falls back after 8s without destroying the request, and drops a late answer", async () => {
    const h = harness();
    const pending = h.checkForUpdate();
    expect(await h.peek(pending)).toBe("pending");
    h.timers[0].fn();
    await expect(pending).resolves.toBeNull();
    h.respond('{"version":"5.0.0"}');
    h.requests[0].req.emit("error", new Error("late"));
    expect(h.log).toEqual([...START, "spinner:stop"]);
  });

  it("keeps the first answer when the timer and errors arrive later", async () => {
    const h = harness();
    const pending = h.checkForUpdate();
    h.respond('{"version":"5.0.0"}');
    h.timers[0].fn();
    h.requests[0].req.emit("error", new Error("late"));
    await expect(pending).resolves.toBe("5.0.0");
    expect(h.log).toEqual([...START, ...SETTLE]);
  });

  it("rejects with a synchronous request failure and leaves the safety timer to stop the spinner", async () => {
    const failure = new Error("invalid URL");
    const h = harness({ overrides: { https: { get: () => { throw failure; } } } });
    await expect(h.checkForUpdate()).rejects.toBe(failure);
    expect(h.log).toEqual(START.slice(0, 2));
    h.timers[0].fn();
    expect(h.log).toEqual([...START.slice(0, 2), "spinner:stop"]);
  });

  it("rejects before any timer or request when the spinner cannot start", async () => {
    const failure = new Error("stdout closed");
    const h = harness({ overrides: { createSpinner: () => { throw failure; } } });
    await expect(h.checkForUpdate()).rejects.toBe(failure);
    expect(h.timers).toEqual([]);
    expect(h.requests).toEqual([]);
  });

  it("keeps overlapping checks independent", async () => {
    const h = harness();
    const first = h.checkForUpdate();
    const second = h.checkForUpdate();
    h.requests[0].req.emit("error", new Error("reset"));
    expect(await h.peek(second)).toBe("pending");
    h.respond('{"version":"5.0.0"}', { index: 1 });
    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toBe("5.0.0");
    expect(h.timers.map((timer) => timer.cleared)).toEqual([true, true]);
  });
});
