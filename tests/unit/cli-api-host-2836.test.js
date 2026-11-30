import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const read = (file) => fs.readFileSync(new URL(`../../cli/${file}`, import.meta.url), "utf8");
const hostHelpers = require("../../cli/src/cli/host.js");

function terminalRequests(host, port = 23456) {
  const requests = [];
  const fakeHttp = { request: (options, callback) => {
    requests.push(options);
    const req = new EventEmitter();
    req.setTimeout = () => {};
    req.end = () => {
      const res = new EventEmitter();
      res.statusCode = 200;
      callback(res);
      res.emit("data", "{}");
      res.emit("end");
    };
    return req;
  } };
  const clientModule = { exports: {} };
  vm.runInNewContext(read("src/cli/api/client.js"), {
    module: clientModule, Buffer,
    require: (name) => {
      if (name === "http" || name === "https") return fakeHttp;
      if (name === "node:fs") return { readFileSync: () => "inert", mkdirSync: vi.fn(), writeFileSync: vi.fn() };
      if (name === "node-machine-id") return { machineIdSync: () => "inert" };
      if (name === "../appDataDir") return { getAppDataDir: () => "/inert" };
      return require(name);
    },
  });
  const terminalModule = { exports: {} };
  vm.runInNewContext(read("src/cli/terminalUI.js"), {
    module: terminalModule,
    require: (name) => {
      if (name === "./api/client") return clientModule.exports;
      if (name === "./host") return hostHelpers;
      if (name === "./utils/menuHelper") return { showMenuWithBack: async () => {} };
      return {};
    },
  });
  return terminalModule.exports.startTerminalUI(port, host).then(() => requests);
}

describe("terminal API listener host", () => {
  it.each([
    ["192.0.2.42", "192.0.2.42"], ["::1", "::1"],
    ["0.0.0.0", "127.0.0.1"], ["::", "::1"], [undefined, "localhost"],
  ])("requests the selected host %s via %s", async (host, expected) => {
    const requests = await terminalRequests(host);
    expect(requests).toHaveLength(2);
    for (const request of requests) expect(request).toMatchObject({ hostname: expected, port: 23456 });
  });
});

it.each(["192.0.2.42", "::1", "0.0.0.0", "::"])("launcher passes listener %s to terminal UI", async (host) => {
  const source = read("cli.js");
  const calls = [];
  const proc = new EventEmitter();
  proc.env = {};
  proc.platform = "linux";
  const child = new EventEmitter();
  child.stderr = new EventEmitter();
  const context = {
    host, port: 23456, DEFAULT_HOST: "unused", headless: false, trayMode: false,
    showLog: false, process: proc, console: { log: vi.fn(), error: vi.fn() },
    getDisplayHost: hostHelpers.getDisplayHost, spawn: () => child,
    RUNTIME: "/inert/node", serverPath: "/inert/server", standaloneDir: "/inert",
    buildNodeArgs: () => [], buildEnvWithRuntime: (env) => env,
    waitServerReady: async () => true,
    showInterfaceMenu: vi.fn().mockResolvedValueOnce("terminal").mockImplementationOnce(() => new Promise(() => {})),
    require: (name) => {
      if (name === "./src/cli/terminalUI") return { startTerminalUI: async (...args) => { calls.push(args); } };
      if (name === "./hooks/trayRuntime") return { ensureTrayRuntime: () => Promise.resolve() };
      if (name === "./src/cli/tray/tray") return { initTray: vi.fn() };
      throw new Error(`Unexpected module: ${name}`);
    },
    path, setTimeout, clearTimeout,
  };
  vm.runInNewContext(source.slice(source.indexOf("const MAX_RESTARTS ="), source.indexOf("function main(")) + ";startServer(null)", context);
  await new Promise(setImmediate);
  expect(calls).toEqual([[23456, host]]);
});
