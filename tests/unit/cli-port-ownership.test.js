// Startup must not signal a listener it cannot prove belongs to this install.
// Every scan, exec, and signal here is a fixture. Nothing in this file may
// inspect or kill a real process, port, or service.
import childProcess from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixtureRoot = mkdtempSync(path.join(tmpdir(), "cli-port-own-"));
const installDir = path.join(fixtureRoot, "durindoor");
mkdirSync(installDir);
const installCli = path.join(installDir, "cli.js");
writeFileSync(installCli, "");
const dataDir = path.join(fixtureRoot, "data");
const ownedCommand = `node "${installCli}" --port 20128`;
const chain = new Set([2, 10, 20, 30]);

let killProcessOnPort;

beforeAll(async () => {
  vi.spyOn(childProcess, "execSync").mockImplementation(() => {
    throw new Error("real execSync");
  });
  vi.spyOn(childProcess, "execFileSync").mockImplementation(() => {
    throw new Error("real execFileSync");
  });
  vi.spyOn(childProcess, "exec").mockImplementation(() => {
    throw new Error("real exec");
  });
  vi.spyOn(childProcess, "spawn").mockImplementation(() => {
    throw new Error("real spawn");
  });
  vi.spyOn(process, "kill").mockImplementation(() => {
    throw new Error("real signal");
  });
  const loaded = await import("../../cli/cli.js");
  killProcessOnPort = loaded.killProcessOnPort || loaded.default?.killProcessOnPort;
});

beforeEach(() => {
  process.kill.mockClear();
});

afterAll(() => {
  vi.restoreAllMocks();
  rmSync(fixtureRoot, { recursive: true, force: true });
});

function fixtureExec(pidText) {
  const calls = [];
  const execSync = (command) => {
    const text = String(command);
    calls.push(text);
    if (text.includes("lsof") || text.includes("netstat")) return pidText;
    if (text.includes("kill -9") || text.includes("taskkill")) return "";
    throw new Error(`unexpected fixture command: ${text}`);
  };
  return { calls, execSync };
}

function run(pidText, readCommand, extra = {}) {
  const { calls, execSync } = fixtureExec(pidText);
  const result = killProcessOnPort(20128, {
    execSync,
    platform: "linux",
    delayMs: 0,
    chain,
    installDir,
    dataDir,
    appPort: 20128,
    readCommand,
    ...extra,
  });
  return { calls, result };
}

describe("CLI occupied-port ownership", () => {
  it("stops a verified stale listener from this installation", async () => {
    const { calls, result } = run("4242\n", () => ownedCommand);
    await result;
    expect(calls.some((command) => command.includes("kill -9 4242"))).toBe(true);
    expect(process.kill).not.toHaveBeenCalled();
  });

  it("refuses a foreign listener and does not signal it", async () => {
    const { calls, result } = run("4242\n", () => "nginx: master process nginx");
    await expect(result).rejects.toThrow(/not a DurinDoor process from this installation. DurinDoor will not stop it/);
    expect(calls.some((command) => command.includes("kill"))).toBe(false);
  });

  it("refuses an unknown listener", async () => {
    const { calls, result } = run("4242\n", () => null);
    await expect(result).rejects.toThrow(/could not verify/);
    expect(calls.some((command) => command.includes("kill"))).toBe(false);
  });

  it("refuses a name-only DurinDoor command", async () => {
    const { calls, result } = run("4242\n", () => "node /usr/lib/node_modules/durindoor/cli.js --port 20128");
    await expect(result).rejects.toThrow(/could not verify/);
    expect(calls.some((command) => command.includes("kill"))).toBe(false);
  });

  it("refuses a listener whose identity changes before the stop", async () => {
    const commands = [ownedCommand, "postgres -D /var/lib/postgres"];
    const { calls, result } = run("4242\n", () => commands.shift());
    await expect(result).rejects.toThrow(/changed identity/);
    expect(calls.some((command) => command.includes("kill"))).toBe(false);
  });

  it("leaves an ancestor alone", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { calls, result } = run("20\n", () => {
        throw new Error("ancestor command must not be read");
      });
      await result;
      expect(calls.some((command) => command.includes("kill"))).toBe(false);
      expect(warn).toHaveBeenCalledWith("[port 20128] is held by pid 20, part of our own process tree — leaving it alone");
    } finally {
      warn.mockRestore();
    }
  });

  it("leaves PID 1 alone", async () => {
    const { calls, result } = run("1\n", () => {
      throw new Error("PID 1 command must not be read");
    });
    await result;
    expect(calls.some((command) => command.includes("kill"))).toBe(false);
    expect(process.kill).not.toHaveBeenCalled();
  });

  it("does not signal when the listener lookup fails", async () => {
    const calls = [];
    const result = killProcessOnPort(20128, {
      execSync: (command) => {
        calls.push(String(command));
        throw new Error("fixture lookup failed");
      },
      platform: "linux",
      delayMs: 0,
      chain,
      installDir,
      dataDir,
      readCommand: () => { throw new Error("missing listener must not be read"); },
    });
    await result;
    expect(calls.some((command) => command.includes("kill"))).toBe(false);
  });

  it("startup awaits a port refusal before launching the server", () => {
    const source = readFileSync(new URL("../../cli/cli.js", import.meta.url), "utf8");
    const startup = source.slice(source.indexOf("const portWasAvailable"), source.indexOf("})().catch"));
    expect(startup).toContain("await killProcessOnPort(port)");
    expect(startup.indexOf("await killProcessOnPort(port)")).toBeLessThan(startup.indexOf("startServer("));
    const catchBlock = source.slice(source.indexOf("})().catch"), source.indexOf("module.exports"));
    expect(catchBlock).toContain("Startup cleanup failed:");
    expect(catchBlock).toContain("process.exitCode = 1");
  });
});
