import fs from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

import { describe, expect, it } from "vitest";

const cliSource = fs.readFileSync(new URL("../../cli/cli.js", import.meta.url), "utf8");
// The launcher binds getLanIp from the real environment module
// (cli/src/cli/launcherEnvironment.js); run that exact binding line.
const require = createRequire(import.meta.url);
const wiring = cliSource.match(/^const \{ createLauncherEnvironment \} = require\([^)]*\);$/m)[0];
const binding = cliSource.match(/^const \{ getLanIp[^}]*\} = createLauncherEnvironment\([^)]*\);$/m)[0];

function run(networkInterfaces) {
  const context = {
    os: { networkInterfaces }, fs: {}, process: { env: {}, platform: "linux" }, exec: () => {}, console: {},
    require: (id) => {
      if (id !== "./src/cli/launcherEnvironment") throw new Error(`Unexpected require ${id}`);
      return require("../../cli/src/cli/launcherEnvironment.js");
    },
  };
  return vm.runInNewContext(`${wiring}\n${binding}\ngetLanIp()`, context);
}

describe("CLI getLanIp guard (#1408)", () => {
  it("returns first external IPv4 address", () => {
    expect(run(() => ({ lo: [{ family: "IPv4", internal: true, address: "127.0.0.1" }], en0: [{ family: "IPv4", internal: false, address: "10.0.0.5" }] }))).toBe("10.0.0.5");
  });

  it("returns null when no external address exists", () => {
    expect(run(() => ({}))).toBeNull();
  });

  it("returns undefined when interface enumeration throws", () => {
    expect(run(() => { throw new Error("uv_interface_addresses failed"); })).toBeUndefined();
  });

  it("prints an explicit unknown-binding warning instead of staying silent", () => {
    expect(cliSource).toMatch(/lanIp === undefined \? "but the binding address is unknown/);
    expect(cliSource).toMatch(/but no external IPv4 address was found/);
  });
});
