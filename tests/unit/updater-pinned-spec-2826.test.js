// Regression for #2826: the detached updater refused the exact install spec
// the update route produces ("durindoor@4.11.0"), so a normal in-app update
// stopped the app and then refused to install anything.
//
// These cases drive the real detached-updater source in a sandboxed VM. Every
// boundary that source touches is stubbed — fs writes, the status HTTP server,
// the app-port probe, the npm spawn, timers and process.exit — so no npm run,
// registry call, network listener or process signal is ever reached. The
// assertions are about observable dispatch: which spec reached the npm spawn,
// and which spec was refused before it.
import fs from "node:fs";
import vm from "node:vm";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { formatUpdaterPackageSpec } from "../../src/shared/utils/updaterVersion.js";

const require = createRequire(import.meta.url);
const updaterSource = fs.readFileSync(
  new URL("../../src/lib/updater/updater.js", import.meta.url),
  "utf8",
);

// Stand-in for the resolved data directory. The sandbox never writes to it:
// the fs boundary is stubbed, and the real resolver is never consulted.
const SANDBOX_DATA_DIR = "/private/durindoor-updater-sandbox";

/**
 * Run the detached updater source with every effect boundary stubbed.
 * @param {string} spec value placed in UPDATER_PKG_NAME, as the route builds it
 */
function createUpdaterRun(spec) {
  const spawnCalls = [];
  const statusWrites = [];
  const logWrites = [];
  const exitCodes = [];
  const listenCalls = [];
  const mkdirCalls = [];
  const timers = [];
  let timerSeq = 0;
  let npmChild = null;

  const clock = {
    setTimeout(callback, delay) {
      const id = ++timerSeq;
      timers.push({ id, callback, delay });
      return id;
    },
    clearTimeout(id) {
      const index = timers.findIndex((timer) => timer.id === id);
      if (index >= 0) timers.splice(index, 1);
    },
  };

  const server = {
    closed: false,
    on() {
      return server;
    },
    listen(port, host, callback) {
      listenCalls.push({ port, host });
      clock.setTimeout(callback, 0);
      return server;
    },
    close() {
      server.closed = true;
    },
  };

  const socketHandlers = {};
  const socket = {
    setTimeout() {},
    once(event, callback) {
      socketHandlers[event] = callback;
      return socket;
    },
    connect() {
      queueMicrotask(() => socketHandlers.error?.(new Error("connection refused")));
    },
    destroy() {},
  };

  const spawnStub = (command, args, options) => {
    spawnCalls.push({ command, args, options });
    npmChild = new EventEmitter();
    npmChild.stdout = new EventEmitter();
    npmChild.stderr = new EventEmitter();
    return npmChild;
  };

  const fsStub = {
    mkdirSync(dir, options) {
      mkdirCalls.push({ dir, options });
    },
    writeFileSync(file, data) {
      statusWrites.push({ file, data });
    },
    appendFileSync(file, data) {
      logWrites.push({ file, data });
    },
  };

  const context = {
    console,
    process: {
      env: {
        UPDATER_PKG_NAME: spec,
        UPDATER_PORT: "20129",
        UPDATER_APP_PORT: "20128",
        UPDATER_TAIL_LINES: "8",
        UPDATER_RETRIES: "3",
        UPDATER_RETRY_DELAY_MS: "5000",
        UPDATER_LINGER_MS: "0",
        UPDATER_WAIT_MIN_MS: "0",
        UPDATER_WAIT_MAX_MS: "1",
        UPDATER_WAIT_CHECK_MS: "500",
        UPDATER_DEPLOYMENT_MODE: "local",
      },
      platform: "linux",
      exit(code) {
        exitCodes.push(code);
      },
    },
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    require(name) {
      if (name === "child_process") return { spawn: spawnStub };
      if (name === "http") return { createServer: () => server };
      if (name === "net") return { Socket: class { constructor() { return socket; } } };
      if (name === "fs") return fsStub;
      if (name === "path") return require("node:path");
      if (name === "./dataDir.cjs") return { resolveDataDir: () => SANDBOX_DATA_DIR };
      if (name === "./deploymentMode.cjs") return require("../../src/lib/updater/deploymentMode.cjs");
      if (name === "./statusCors.cjs") return require("../../src/lib/updater/statusCors.cjs");
      throw new Error(`unexpected require: ${name}`);
    },
  };

  vm.runInNewContext(updaterSource, context, { filename: "src/lib/updater/updater.js" });

  /** Run queued timers, flushing the microtasks each callback schedules. */
  async function drain() {
    for (let guard = 0; guard < 100 && timers.length > 0; guard += 1) {
      const timer = timers.shift();
      timer.callback();
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  return {
    spawnCalls,
    statusWrites,
    logWrites,
    exitCodes,
    listenCalls,
    mkdirCalls,
    drain,
    get npmChild() {
      return npmChild;
    },
  };
}

/** The status the updater last persisted. */
function lastStatus(run) {
  const write = run.statusWrites[run.statusWrites.length - 1];
  return write ? JSON.parse(write.data) : null;
}

/** Run the updater far enough to decide whether npm was asked to install. */
async function runUpdater(spec) {
  const run = createUpdaterRun(spec);
  await run.drain();
  return run;
}

describe("detached updater exact install spec (#2826)", () => {
  it("installs the route-generated 4.x spec through npm", async () => {
    const spec = formatUpdaterPackageSpec("durindoor", "4.11.0");
    expect(spec).toBe("durindoor@4.11.0");

    const run = await runUpdater(spec);

    expect(run.spawnCalls).toHaveLength(1);
    expect(run.spawnCalls[0].command).toBe("npm");
    expect(run.spawnCalls[0].args).toEqual(["i", "-g", "durindoor@4.11.0", "--prefer-online"]);
    expect(run.spawnCalls[0].options).toMatchObject({
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      shell: false,
    });
    expect(lastStatus(run).phase).toBe("installing");
  });

  it("keeps the status server, data directory and npm spawn arguments unchanged", async () => {
    const run = await runUpdater("durindoor@4.11.0");

    expect(run.listenCalls).toEqual([{ port: 20129, host: "127.0.0.1" }]);
    expect(run.mkdirCalls).toEqual([
      { dir: `${SANDBOX_DATA_DIR}/update`, options: { recursive: true } },
    ]);
    expect(run.statusWrites.every((write) => write.file === `${SANDBOX_DATA_DIR}/update/status.json`)).toBe(true);

    // The install completes through the same success path as before the fix.
    run.npmChild.emit("close", 0);
    await run.drain();

    const status = lastStatus(run);
    expect(status.phase).toBe("done");
    expect(status.success).toBe(true);
    expect(run.exitCodes).toEqual([0]);
    expect(run.spawnCalls).toHaveLength(1);
  });

  it.each([
    ["a 2.x exact pin", "durindoor@2.3.4"],
    ["a 4.x exact pin", "durindoor@4.11.0"],
    ["a 10.x exact pin", "durindoor@10.0.0"],
    ["a scoped package", "@durindoor/cli@1.2.3"],
    ["a prerelease version", "durindoor@1.2.3-beta.1"],
    ["a prerelease with build metadata", "durindoor@1.2.3-rc.1+build.5"],
    ["build metadata only", "durindoor@1.2.3+build.5"],
  ])("reaches npm for %s", async (_label, spec) => {
    const run = await runUpdater(spec);

    expect(run.spawnCalls).toHaveLength(1);
    expect(run.spawnCalls[0].args).toEqual(["i", "-g", spec, "--prefer-online"]);
    expect(run.exitCodes).toEqual([]);
  });

  it.each([
    ["an empty spec", ""],
    ["the latest tag", "durindoor@latest"],
    ["the next tag", "durindoor@next"],
    ["a beta tag", "durindoor@beta"],
    ["a caret range", "durindoor@^4.11.0"],
    ["a tilde range", "durindoor@~4.11.0"],
    ["a comparator range", "durindoor@>=1.0.0"],
    ["a wildcard range", "durindoor@1.x"],
    ["a star range", "durindoor@*"],
    ["a missing version", "durindoor"],
    ["an empty version", "durindoor@"],
    ["a missing package name", "@4.11.0"],
    ["a short version", "durindoor@1.2"],
    ["an over-long version", "durindoor@1.2.3.4"],
    ["a leading-zero component", "durindoor@01.2.3"],
    ["a leading-zero prerelease identifier", "durindoor@1.2.3-01"],
    ["an empty prerelease identifier", "durindoor@1.2.3-beta..1"],
    ["an empty prerelease list", "durindoor@1.2.3-."],
    ["an empty build identifier", "durindoor@1.2.3+."],
    ["an extra npm argument", "durindoor@4.11.0 --registry=https://evil.example"],
    ["a command separator", "durindoor@4.11.0; rm -rf /"],
    ["a command substitution", "durindoor@$(id)"],
    ["a command substitution in the name", "$(whoami)@4.11.0"],
    ["a file path", "./local@4.11.0"],
    ["a tarball URL", "https://example.com/pkg.tgz@4.11.0"],
    ["a file URL", "file:///tmp/pkg@4.11.0"],
    ["an embedded newline", "durindoor@4.11.0\nnpm run build"],
  ])("refuses %s before npm runs", async (_label, spec) => {
    const run = await runUpdater(spec);

    expect(run.spawnCalls).toEqual([]);
    const status = lastStatus(run);
    expect(status.phase).toBe("error");
    expect(status.success).toBe(false);
    expect(status.error).toBe(`Refusing unpinned install spec: ${spec || "(empty)"}`);
    expect(run.exitCodes).toEqual([1]);
  });
});
