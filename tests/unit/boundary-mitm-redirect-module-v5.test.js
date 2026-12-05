import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Executes the real production modules: the new lifecycle factory over the
// real redirect journal store in a temp directory. Every privileged effect
// (sudo, pf/iptables, elevated PowerShell) is a recording fake port.
const require = createRequire(import.meta.url);
const { createRedirectLifecycle } = require("../../src/mitm/redirectLifecycle.js");
const { createRedirectJournalStore, serializeRedirectJournal } = require("../../src/mitm/redirectJournal.js");

const PUBLIC_PORT = 443;
const INTERNAL_PORT = 20443;
const UID = typeof process.getuid === "function" ? process.getuid() : 1000;
const FOREIGN_NONCE = "c".repeat(48);
const UNCERTAIN = "MITM_PRIVILEGED_OPERATION_UNCERTAIN";

let fixtureDir;
let journalFile;
let effects;
let store;

function record(overrides = {}) {
  return {
    version: 1, state: "installed", ownerKind: "uid", ownerValue: String(UID),
    publicPort: PUBLIC_PORT, internalPort: INTERNAL_PORT, nonce: FOREIGN_NONCE, ...overrides
  };
}

function writeJournal(value) {
  fs.mkdirSync(path.dirname(journalFile), { recursive: true, mode: 0o700 });
  fs.writeFileSync(journalFile, typeof value === "string" ? value : serializeRedirectJournal(value), { mode: 0o600 });
}

function readJournal() {
  return fs.existsSync(journalFile) ? JSON.parse(fs.readFileSync(journalFile, "utf8")) : null;
}

function makePorts(overrides = {}) {
  const ports = {
    isWindows: false,
    isMac: false,
    publicPort: PUBLIC_PORT,
    internalPort: INTERNAL_PORT,
    isSudoAvailable: () => {effects.push(["isSudoAvailable"]);return true;},
    execWithPassword: async (command, password, options) => {
      effects.push(["exec", command, password, options]);
      const outcome = ports.outcomes?.[options.operation];
      if (outcome) throw outcome();
    },
    runElevatedPowerShell: async (script) => {effects.push(["powershell", script]);},
    requireNumericUid: () => UID,
    requireWindowsSid: () => "S-1-5-21-1-2-3-1001",
    buildLinuxRedirect: (o) => {effects.push(["buildLinux", o]);return { install: "linux-install", remove: "linux-remove" };},
    buildMacRedirect: (o) => {effects.push(["buildMac", o]);return { install: "mac-install", remove: "mac-remove" };},
    buildWindowsRedirect: (o) => {effects.push(["buildWindows", o]);return { install: "win-install", remove: "win-remove" };},
    readRedirectJournal: () => store.readRedirectJournal(),
    assertRedirectJournalOwner: (r) => store.assertRedirectJournalOwner(r),
    createRedirectJournal: () => {effects.push(["createJournal"]);return store.createRedirectJournal();},
    replaceRedirectJournalIfMatches: (a, b) => store.replaceRedirectJournalIfMatches(a, b),
    removeRedirectJournalSnapshot: (s, r) => {effects.push(["removeJournal", r?.nonce ?? null]);return store.removeRedirectJournalSnapshot(s, r);},
    ...overrides
  };
  return ports;
}

const execs = () => effects.filter((e) => e[0] === "exec").map((e) => e[3].operation);
const failWith = (code, message = "boom") => () => Object.assign(new Error(message), code ? { code } : {});

beforeEach(() => {
  fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-redirect-lifecycle-"));
  journalFile = path.join(fixtureDir, "mitm-state", "redirect.json");
  effects = [];
  store = createRedirectJournalStore({
    stateDir: path.dirname(journalFile), journalFile,
    platform: "linux", publicPort: PUBLIC_PORT, internalPort: INTERNAL_PORT,
    requireNumericUid: () => UID,
    requireWindowsSid: () => {throw new Error("not windows");},
    fsyncParentDirectory: () => {}
  });
});

afterEach(() => {
  fs.rmSync(fixtureDir, { recursive: true, force: true });
});

describe("redirectLifecycle module boundary", () => {
  it("exports only the factory and does not load the manager owner", () => {
    const mod = require("../../src/mitm/redirectLifecycle.js");
    expect(Object.keys(mod)).toEqual(["createRedirectLifecycle"]);
    const managerPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../src/mitm/manager.js");
    expect(Object.keys(require.cache)).not.toContain(managerPath);
    const api = createRedirectLifecycle(makePorts());
    expect(Object.keys(api).sort()).toEqual(["installPortRedirect", "mutatePortRedirect", "removePortRedirect"]);
  });

  it("fails closed with a TypeError when a required port is missing, before any effect", async () => {
    const ports = makePorts();
    delete ports.isSudoAvailable;
    await expect(createRedirectLifecycle(ports).mutatePortRedirect("install", "pw")).rejects.toThrow(TypeError);
    const noJournal = makePorts();
    delete noJournal.readRedirectJournal;
    await expect(createRedirectLifecycle(noJournal).removePortRedirect("pw")).rejects.toThrow(/readRedirectJournal/);
    expect(execs()).toEqual([]);
  });

  it("reads ports live at call time, not as factory snapshots", async () => {
    const ports = makePorts();
    const lifecycle = createRedirectLifecycle(ports);
    ports.isMac = () => true;
    await lifecycle.mutatePortRedirect("install", "pw");
    ports.isMac = false;
    let sudo = true;
    ports.isSudoAvailable = () => sudo;
    sudo = false;
    await lifecycle.mutatePortRedirect("remove", "pw");
    expect(effects.filter((e) => e[0].startsWith("build")).map((e) => e[0])).toEqual(["buildMac"]);
    expect(execs()).toEqual(["install"]);
  });
});

describe("mutatePortRedirect", () => {
  it("builds the Linux redirect and dispatches through the sudo executor with tags", async () => {
    await createRedirectLifecycle(makePorts()).mutatePortRedirect("install", null, { allowExisting: false });
    expect(effects).toEqual([
      ["isSudoAvailable"],
      ["buildLinux", { uid: UID, publicPort: PUBLIC_PORT, internalPort: INTERNAL_PORT, allowExisting: false }],
      ["exec", "linux-install", "", { operation: "install", scope: "mitm-port-redirect" }]
    ]);
  });

  it("defaults allowExisting to true and selects pf on macOS", async () => {
    await createRedirectLifecycle(makePorts({ isMac: () => true })).mutatePortRedirect("remove", "pw");
    expect(effects[1]).toEqual(["buildMac", { uid: UID, publicPort: PUBLIC_PORT, internalPort: INTERNAL_PORT, allowExisting: true }]);
    expect(effects[2]).toEqual(["exec", "mac-remove", "pw", { operation: "remove", scope: "mitm-port-redirect" }]);
  });

  it("uses only the elevated PowerShell path on Windows and never consults sudo", async () => {
    await createRedirectLifecycle(makePorts({ isWindows: () => true })).mutatePortRedirect("install", "pw", { allowExisting: false });
    expect(effects).toEqual([
      ["buildWindows", { sid: "S-1-5-21-1-2-3-1001", publicPort: PUBLIC_PORT, allowExisting: false }],
      ["powershell", "win-install"]
    ]);
  });

  it("treats missing sudo as a no-op for remove but refuses install", async () => {
    const lifecycle = createRedirectLifecycle(makePorts({ isSudoAvailable: () => false }));
    await expect(lifecycle.mutatePortRedirect("remove", "pw")).resolves.toBeUndefined();
    await expect(lifecycle.mutatePortRedirect("install", "pw")).rejects.toThrow(/sudo is required/);
    expect(execs()).toEqual([]);
  });

  it("propagates a missing numeric uid before any dispatch", async () => {
    const lifecycle = createRedirectLifecycle(makePorts({ requireNumericUid: () => {throw new Error("no uid");} }));
    await expect(lifecycle.mutatePortRedirect("install", "pw")).rejects.toThrow("no uid");
    expect(execs()).toEqual([]);
  });
});

describe("installPortRedirect journaling", () => {
  it("creates an owned installing journal, installs with allowExisting=false, then commits installed", async () => {
    await createRedirectLifecycle(makePorts()).installPortRedirect("pw");
    const order = effects.map((e) => e[0]).filter((n) => n === "createJournal" || n === "exec" || n.startsWith("build"));
    expect(order).toEqual(["createJournal", "buildLinux", "exec"]);
    expect(effects.find((e) => e[0] === "buildLinux")[1].allowExisting).toBe(false);
    expect(readJournal()).toMatchObject({ state: "installed", ownerKind: "uid", ownerValue: String(UID) });
  });

  it("re-installs over an owned installed journal with allowExisting=true and leaves it intact", async () => {
    writeJournal(record());
    await createRedirectLifecycle(makePorts()).installPortRedirect("pw");
    expect(effects.find((e) => e[0] === "buildLinux")[1].allowExisting).toBe(true);
    expect(effects.some((e) => e[0] === "createJournal")).toBe(false);
    expect(readJournal()).toEqual(record());
  });

  it("refuses a journal owned by another OS identity without dispatching or touching it", async () => {
    writeJournal(record({ ownerValue: String(UID + 1) }));
    await expect(createRedirectLifecycle(makePorts()).installPortRedirect("pw")).rejects.toThrow(/different OS identity/);
    expect(execs()).toEqual([]);
    expect(readJournal()).toEqual(record({ ownerValue: String(UID + 1) }));
  });

  it("refuses a malformed journal without dispatching or deleting it", async () => {
    writeJournal("{not json");
    await expect(createRedirectLifecycle(makePorts()).installPortRedirect("pw")).rejects.toThrow(/Malformed/);
    expect(execs()).toEqual([]);
    expect(fs.readFileSync(journalFile, "utf8")).toBe("{not json");
  });

  it("quarantines a stale installing journal to uncertain and refuses", async () => {
    writeJournal(record({ state: "installing" }));
    await expect(createRedirectLifecycle(makePorts()).installPortRedirect("pw")).rejects.toMatchObject({ code: UNCERTAIN });
    expect(execs()).toEqual([]);
    expect(readJournal().state).toBe("uncertain");
  });

  it("refuses an uncertain journal without dispatching", async () => {
    writeJournal(record({ state: "uncertain" }));
    await expect(createRedirectLifecycle(makePorts()).installPortRedirect("pw")).rejects.toMatchObject({ code: UNCERTAIN });
    expect(execs()).toEqual([]);
    expect(readJournal().state).toBe("uncertain");
  });

  it("rolls back a failed install with the exact inverse and discards its own journal", async () => {
    const ports = makePorts();
    ports.outcomes = { install: failWith(null, "install failed") };
    await expect(createRedirectLifecycle(ports).installPortRedirect("pw")).rejects.toThrow("install failed");
    expect(execs()).toEqual(["install", "remove"]);
    expect(readJournal()).toBeNull();
  });

  it("keeps the journal as recovery authority and attaches cleanupError when rollback fails", async () => {
    const ports = makePorts();
    ports.outcomes = { install: failWith(null, "install failed"), remove: failWith(null, "rollback failed") };
    const error = await createRedirectLifecycle(ports).installPortRedirect("pw").catch((e) => e);
    expect(error.message).toBe("install failed");
    expect(error.cleanupError.message).toBe("rollback failed");
    expect(readJournal().state).toBe("installing");
  });

  it("quarantines instead of rolling back when privileged termination is unconfirmed", async () => {
    const ports = makePorts();
    ports.outcomes = { install: failWith("PRIVILEGED_TERMINATION_UNCONFIRMED") };
    const error = await createRedirectLifecycle(ports).installPortRedirect("pw").catch((e) => e);
    expect(error.code).toBe(UNCERTAIN);
    expect(error.cause.code).toBe("PRIVILEGED_TERMINATION_UNCONFIRMED");
    expect(error.cleanupError).toBeUndefined();
    expect(execs()).toEqual(["install"]);
    expect(readJournal().state).toBe("uncertain");
  });

  it("does not remove a journal whose nonce changed during failed-install cleanup", async () => {
    const ports = makePorts();
    ports.outcomes = { install: () => {
      writeJournal(record({ state: "installed" }));
      return new Error("install failed");
    } };
    await expect(createRedirectLifecycle(ports).installPortRedirect("pw")).rejects.toThrow("install failed");
    expect(execs()).toEqual(["install", "remove"]);
    expect(readJournal()).toEqual(record({ state: "installed" }));
  });
});

describe("removePortRedirect ownership", () => {
  it("dispatches remove with no journal and touches no journal state", async () => {
    await createRedirectLifecycle(makePorts()).removePortRedirect("pw");
    expect(execs()).toEqual(["remove"]);
    expect(effects.some((e) => e[0] === "removeJournal")).toBe(false);
  });

  it("removes an owned installed journal only after the remove mutation", async () => {
    writeJournal(record());
    await createRedirectLifecycle(makePorts()).removePortRedirect("pw");
    const order = effects.map((e) => e[0]).filter((n) => n === "exec" || n === "removeJournal");
    expect(order).toEqual(["exec", "removeJournal"]);
    expect(readJournal()).toBeNull();
  });

  it("cannot remove redirect state owned by another OS identity", async () => {
    writeJournal(record({ ownerValue: String(UID + 1) }));
    await expect(createRedirectLifecycle(makePorts()).removePortRedirect("pw")).rejects.toThrow(/different OS identity/);
    expect(execs()).toEqual([]);
    expect(effects.some((e) => e[0] === "removeJournal")).toBe(false);
    expect(readJournal()).toEqual(record({ ownerValue: String(UID + 1) }));
  });

  it("refuses cleanup and quarantines while an installing operation is unconfirmed", async () => {
    writeJournal(record({ state: "installing" }));
    await expect(createRedirectLifecycle(makePorts()).removePortRedirect("pw")).rejects.toThrow(/Refusing cleanup/);
    expect(execs()).toEqual([]);
    expect(readJournal().state).toBe("uncertain");
  });

  it("keeps the journal and surfaces the error when the remove mutation fails", async () => {
    writeJournal(record());
    const ports = makePorts();
    ports.outcomes = { remove: failWith(null, "remove failed") };
    await expect(createRedirectLifecycle(ports).removePortRedirect("pw")).rejects.toThrow("remove failed");
    expect(readJournal()).toEqual(record());
  });

  it("reports a journal that changed during cleanup instead of deleting it", async () => {
    writeJournal(record());
    const ports = makePorts();
    ports.execWithPassword = async (command, password, options) => {
      effects.push(["exec", command, password, options]);
      writeJournal(record({ nonce: "d".repeat(48) }));
    };
    await expect(createRedirectLifecycle(ports).removePortRedirect("pw")).rejects.toThrow(/changed during cleanup/);
    expect(readJournal().nonce).toBe("d".repeat(48));
  });

  it("propagates non-ENOENT journal read failures without dispatching", async () => {
    const ports = makePorts({ readRedirectJournal: () => {throw Object.assign(new Error("EACCES read"), { code: "EACCES" });} });
    await expect(createRedirectLifecycle(ports).removePortRedirect("pw")).rejects.toThrow("EACCES read");
    expect(execs()).toEqual([]);
  });
});
