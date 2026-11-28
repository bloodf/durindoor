// Regression tests for the process sweep that used to kill unrelated processes.
//
// The old code scanned `ps aux` line by line and took the second whitespace
// token as the pid. `ps` wraps long command lines, and a wrapped continuation
// still contains the strings the sweep matches on ("9router", "next-server", …),
// so the "pid" was often just a number from the command text — and `kill -9` then
// hit whatever process owned it. A supervisor that had started the CLI was killed
// this way. These tests pin the parsing, the verification and the ancestor rule.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import processScan from "../../cli/src/lib/processScan.js";

// Model a package installation even when CI checks the source out under a random name.
const fixtureRoot = mkdtempSync(path.join(tmpdir(), "process-scan-"));
const installDir = path.join(fixtureRoot, "durindoor");
mkdirSync(installDir);
const installCli = path.join(installDir, "cli.js");
writeFileSync(installCli, "");
afterAll(() => rmSync(fixtureRoot, { recursive: true, force: true }));

const {
  collectAppPids,
  isAppProcess,
  ownProcessChain,
  portOccupantToKill,
  parseProcessTable,
  parseWindowsProcessTable,
  maxAncestors,
} = processScan;

describe("parseProcessTable — a pid only ever comes from the pid column", () => {
  it("reads pid and command from `ps -eo pid=,command=`", () => {
    const output = [
      "    1 /sbin/init",
      "  421 node /usr/lib/9router/cli.js -p 4000 -H 0.0.0.0",
      "  512 next-server (v16.3.4)",
    ].join("\n");
    expect(parseProcessTable(output)).toEqual([
      { pid: 421, command: "node /usr/lib/9router/cli.js -p 4000 -H 0.0.0.0" },
      { pid: 512, command: "next-server (v16.3.4)" },
    ]);
  });

  it("does not wrap: continuation text never reaches the table", () => {
    // `ps` is invoked with -ww and a wide COLUMNS, so a long `node -e` command
    // stays on one line. A wrapped fragment (which could start with a number, as
    // the old `ps aux` scan happily accepted) must not appear as its own row.
    const oneLine = [
      "  707 node -e require('9router/hooks/sqliteRuntime').ensureSqliteRuntime({}); require('9router/hooks/trayRuntime').ensureTrayRuntime({})",
      "  710 node /usr/lib/9router/cli.js -p 4000",
    ].join("\n");
    expect(parseProcessTable(oneLine).map((row) => row.pid)).toEqual([707, 710]);
  });

  it("drops headers, blank lines and pid 1", () => {
    const output = ["  PID COMMAND", "", "  1 init", `  ${process.pid} node test.js`].join("\n");
    // Our own pid is parsed here and excluded later, by collectAppPids.
    expect(parseProcessTable(output).map((row) => row.pid)).toEqual([process.pid]);
  });

  it("reads the Windows process table shape", () => {
    const json = JSON.stringify([
      { ProcessId: 42, CommandLine: "C:\\app\\9router\\tray_windows_release.exe" },
      { ProcessId: 43, CommandLine: null },
    ]);
    expect(parseWindowsProcessTable(json)).toEqual([
      { pid: 42, command: "C:\\app\\9router\\tray_windows_release.exe" },
    ]);
  });
});

describe("collectAppPids — verified candidates only", () => {
  const rows = [
    { pid: 100, command: `node "${installCli}" --port 20128` },
    { pid: 200, command: "next-server (v16.3.4)" },
    { pid: 300, command: "vim /home/me/notes.txt" },
    { pid: 400, command: `node "${installCli}" --port 20128` },
  ];
  // 400 looks like one of ours in the table but the pid now runs something else.
  const live = (pid) => {
    if (pid === 400) return "vim /tmp/notes.txt";
    return rows.find((row) => row.pid === pid)?.command ?? null;
  };

  it("matches our processes and skips everything else", () => {
    expect(collectAppPids({ processes: rows, readCommand: live, exclude: new Set(), installDir, appPort: 20128, ownsNextServer: () => true })).toEqual([100, 200]);
  });

  it("never kills a number that only looked like a pid", () => {
    // The regression case: a wrapped line contributed 4096, and 4096 is a real
    // process — but not one of ours, so verification rejects it.
    const processes = [
      { pid: 100, command: `node "${installCli}" --port 20128` },
      { pid: 4096, command: "/home/me/app/node_modules/9router/hooks/trayRuntime.js" },
    ];
    const readCommand = (pid) => (pid === 4096 ? "postgres -D /var/lib/postgres" : `node "${installCli}" --port 20128`);
    expect(collectAppPids({ processes, readCommand, exclude: new Set(), installDir, appPort: 20128 })).toEqual([100]);
  });

  it("skips a recycled pid that no longer matches", () => {
    expect(collectAppPids({ processes: rows, readCommand: (pid) => (pid === 100 ? null : live(pid)), exclude: new Set(), installDir, appPort: 20128, ownsNextServer: () => true }))
      .toEqual([200]);
  });

  it("never targets our own process or any ancestor", () => {
    const chain = ownProcessChain(30, (pid) => (pid === 30 ? 20 : pid === 20 ? 10 : null));
    expect([...chain].sort((a, b) => a - b)).toEqual([10, 20, 30]);

    const all = [10, 20, 30].map((pid) => ({ pid, command: `node "${installCli}" --port 20128` }));
    const pids = collectAppPids({
      processes: all,
      readCommand: () => `node "${installCli}" --port 20128`,
      exclude: chain,
      installDir,
      appPort: 20128,
    });
    // The supervisor (10, 20) started us; killing it would take down the thing
    // that keeps us running.
    expect(pids).toEqual([]);
  });

  it("bounds the ancestor walk", () => {
    expect(ownProcessChain(2, (pid) => pid + 1).size).toBe(maxAncestors);
  });

  it("survives a failing process listing", () => {
    expect(collectAppPids({ processes: [], readCommand: () => null, exclude: new Set() })).toEqual([]);
  });
});

describe("portOccupantToKill — who may be killed to free a port", () => {
  const chain = new Set([2, 10, 20, 30]);
  const ownedCommand = `node "${installCli}" --port 20128`;
  const ownedRead = () => ownedCommand;

  it("stops a verified stale listener from this installation", () => {
    expect(portOccupantToKill(4242, chain, {
      readCommand: ownedRead,
      installDir,
      appPort: 20128,
    })).toEqual({ pid: 4242, reason: "ok", command: ownedCommand });
  });

  it("stops a verified stale Next worker and leaves an unverified one", () => {
    const command = "next-server (v16)";
    const base = { readCommand: () => command, appDir: "/our/app", appPort: 20128 };
    expect(portOccupantToKill(200, chain, { ...base, ownsNextServer: () => true })).toEqual({
      pid: 200,
      reason: "ok",
      command,
    });
    expect(portOccupantToKill(200, chain, { ...base, ownsNextServer: () => false })).toEqual({
      pid: null,
      reason: "unverifiable",
      command,
    });
  });

  it("refuses a foreign listener", () => {
    const command = "nginx: master process nginx";
    expect(portOccupantToKill(4242, chain, {
      readCommand: () => command,
      installDir,
      appPort: 20128,
    })).toEqual({ pid: null, reason: "foreign", command });
  });

  it("refuses an unknown listener", () => {
    expect(portOccupantToKill(4242, chain, {
      readCommand: () => null,
      installDir,
      appPort: 20128,
    })).toEqual({ pid: null, reason: "unknown" });
    expect(portOccupantToKill(4242, chain, {
      readCommand: () => { throw new Error("unreadable"); },
      installDir,
      appPort: 20128,
    })).toEqual({ pid: null, reason: "unknown" });
  });

  it("refuses a name-only or wrong-port command from this installation", () => {
    const named = "node /usr/lib/node_modules/durindoor/cli.js --port 20128";
    expect(portOccupantToKill(4242, chain, {
      readCommand: () => named,
      installDir,
      appPort: 20128,
    })).toEqual({ pid: null, reason: "unverifiable", command: named });

    const otherPort = `node "${installCli}" --port 19999`;
    expect(portOccupantToKill(4242, chain, {
      readCommand: () => otherPort,
      installDir,
      appPort: 20128,
    })).toEqual({ pid: null, reason: "unverifiable", command: otherPort });
  });

  it("refuses a listener whose identity changes before the stop", () => {
    const commands = [ownedCommand, "postgres -D /var/lib/postgres"];
    const readCommand = () => commands.shift();
    const first = portOccupantToKill(4242, chain, { readCommand, installDir, appPort: 20128 });
    expect(first).toEqual({ pid: 4242, reason: "ok", command: ownedCommand });
    expect(portOccupantToKill(4242, chain, {
      readCommand,
      installDir,
      appPort: 20128,
      expectedCommand: first.command,
    })).toEqual({ pid: null, reason: "changed", command: "postgres -D /var/lib/postgres" });
  });

  it("refuses our own process tree, which is what a health-probe client looks like", () => {
    // `lsof -ti:<port>` lists clients too, and a supervisor health-checking the
    // port is the process that started us: killing it takes down the supervisor.
    expect(portOccupantToKill(20, chain)).toEqual({ pid: null, reason: "own-process-tree" });
  });

  it("does not read the command of an ancestor or PID 1", () => {
    const readCommand = () => { throw new Error("fixture must not be read"); };
    expect(portOccupantToKill(20, chain, { readCommand })).toEqual({ pid: null, reason: "own-process-tree" });
    expect(portOccupantToKill(1, chain, { readCommand })).toEqual({ pid: null, reason: "none" });
  });

  it("ignores junk, pid 1 and missing output", () => {
    for (const candidate of [undefined, null, "", "abc", 0, 1, -5]) {
      expect(portOccupantToKill(candidate, chain)).toEqual({ pid: null, reason: "none" });
    }
  });
});

describe("isAppProcess", () => {
  it("accepts our own processes", () => {
    for (const command of [
      "node /usr/lib/node_modules/9router/cli.js",
      "next-server (v16.3.4)",
      "/usr/local/bin/cloudflared tunnel --url http://127.0.0.1:20128",
      "/home/me/.9router/runtime/tray_linux",
    ]) {
      expect(isAppProcess(command)).toBe(true);
    }
  });

  it("rejects lookalikes", () => {
    for (const command of [
      "vim /home/me/notes/9router.md",
      "grep -r 9router /var/log",
      // A shell whose command line mentions the package is not one of our
      // processes — it used to be killed by the loose substring match.
      "/bin/bash -c node --check /usr/lib/node_modules/9router/cli.js",
      "sh -c 'ps aux | grep 9router'",
      "node /home/me/scripts/other.js",
      // The updater and the npm install it runs must survive the sweep: they are
      // what is replacing the app. The old substring match killed them.
      "node /home/me/.9router/runtime/updater/updater.js",
      "npm i -g 9router@latest --prefer-online",
      "",
    ]) {
      expect(isAppProcess(command)).toBe(false);
    }
  });
});


describe("Next worker ownership", () => {
  it("leaves unrelated or unverifiable Next workers alone", () => {
    const processes = [{ pid: 200, command: "next-server (v16)" }];
    const options = { processes, readCommand: () => "next-server (v16)", exclude: new Set(), appDir: "/our/app" };
    expect(collectAppPids({ ...options, ownsNextServer: () => false })).toEqual([]);
    expect(collectAppPids({ ...options, ownsNextServer: () => true })).toEqual([200]);
    expect(collectAppPids(options)).toEqual([]);
  });
});
