import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const MODULE_PATH = "../../src/mitm/redirectJournal.js";
const startLock = require("../../src/mitm/startLock.js");
const { createRedirectJournalStore, serializeRedirectJournal, REDIRECT_JOURNAL_STATES } = require(MODULE_PATH);

const PUBLIC_PORT = 443;
const INTERNAL_PORT = 20443;
const NONCE = "a".repeat(48);
const OTHER_NONCE = "b".repeat(48);
const FAKE_UID = 4242;

function journalRecord(overrides = {}) {
  return {
    version: 1,
    state: "installing",
    ownerKind: "uid",
    ownerValue: String(FAKE_UID),
    publicPort: PUBLIC_PORT,
    internalPort: INTERNAL_PORT,
    nonce: NONCE,
    ...overrides
  };
}

let fixtureDir;
let stateDir;
let journalFile;

beforeEach(() => {
  fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-redirect-journal-"));
  stateDir = path.join(fixtureDir, "mitm-state");
  journalFile = path.join(stateDir, "redirect.json");
});

afterEach(() => {
  fs.rmSync(fixtureDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

/**
 * Wrap the real fs so private fixtures behave as if they belong to FAKE_UID;
 * no real ownership or privilege APIs are exercised.
 */
function uidFs(uid = FAKE_UID) {
  return {
    ...fs,
    lstatSync(target, ...rest) {
      const stat = fs.lstatSync(target, ...rest);
      return Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { uid });
    }
  };
}

function makeStore(extra = {}) {
  const deps = {
    fs: uidFs(),
    platform: "linux",
    processPid: 777,
    stateDir,
    journalFile,
    publicPort: PUBLIC_PORT,
    internalPort: INTERNAL_PORT,
    requireNumericUid: vi.fn(() => FAKE_UID),
    requireWindowsSid: vi.fn(() => "S-1-5-21-1-2-3-1001"),
    ensureWindowsPrivateDirectorySync: vi.fn(),
    readFileSnapshot: startLock.readFileSnapshot,
    replaceFileIfUnchanged: startLock.replaceFileIfUnchanged,
    removeFileIfUnchanged: startLock.removeFileIfUnchanged,
    fsyncParentDirectory: vi.fn(),
    ...extra
  };
  return { deps, store: createRedirectJournalStore(deps) };
}

function writeJournal(record) {
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(journalFile, serializeRedirectJournal(record), { mode: 0o600 });
}

function tempLeftovers() {
  return fs.readdirSync(stateDir).filter((name) => name.endsWith(".tmp"));
}

describe("redirectJournal module boundary", () => {
  it("is plain CommonJS exposing the factory and the former manager operations", () => {
    expect(typeof createRedirectJournalStore).toBe("function");
    expect(serializeRedirectJournal({ a: 1 })).toBe('{"a":1}\n');
    expect(REDIRECT_JOURNAL_STATES).toEqual(["installing", "installed", "uncertain"]);
    expect(Object.isFrozen(REDIRECT_JOURNAL_STATES)).toBe(true);
    const { store } = makeStore();
    expect(Object.keys(store).sort()).toEqual([
      "assertRedirectJournalOwner",
      "createRedirectJournal",
      "currentRedirectOwner",
      "parseRedirectJournal",
      "readRedirectJournal",
      "removeRedirectJournalSnapshot",
      "replaceRedirectJournalIfMatches",
      "serializeRedirectJournal"
    ]);
  });

  it("does not import pidJournal or manager", () => {
    const source = fs.readFileSync(require.resolve(MODULE_PATH), "utf8");
    expect(source).not.toMatch(/require\(["']\.\/pidJournal/);
    expect(source).not.toMatch(/require\(["']\.\/manager/);
    expect(source).not.toMatch(/^\s*(import|export)\s/m);
    expect(source).toMatch(/module\.exports = \{/);
    expect(source).not.toMatch(/typeof\s/);
  });

  it("requires a state location, numeric ports and an injected fsync callback", () => {
    const noLocation = createRedirectJournalStore({ publicPort: 1, internalPort: 2 });
    expect(() => noLocation.readRedirectJournal()).toThrow(/stateDir or journalFile/);
    const { store: noPorts } = makeStore({ publicPort: undefined });
    expect(() => noPorts.parseRedirectJournal(JSON.stringify(journalRecord()))).toThrow(/numeric publicPort/);
    const { store: noFsync } = makeStore({ fsyncParentDirectory: undefined });
    expect(() => noFsync.createRedirectJournal()).toThrow(/fsyncParentDirectory callback/);
  });

  it("derives journalFile from stateDir and stateDir from journalFile", () => {
    const { store: fromDir } = makeStore({ journalFile: undefined });
    const created = fromDir.createRedirectJournal();
    expect(JSON.parse(fs.readFileSync(path.join(stateDir, "redirect.json"), "utf8"))).toEqual(created);
    fs.rmSync(stateDir, { recursive: true });
    const { store: fromFile } = makeStore({ stateDir: undefined });
    fromFile.createRedirectJournal();
    expect(fs.existsSync(journalFile)).toBe(true);
  });
});

describe("currentRedirectOwner and assertRedirectJournalOwner", () => {
  it("uses the numeric UID as a string on POSIX and the SID on Windows", () => {
    const { store, deps } = makeStore();
    expect(store.currentRedirectOwner()).toEqual({ kind: "uid", value: String(FAKE_UID) });
    expect(deps.requireWindowsSid).not.toHaveBeenCalled();
    const { store: win, deps: winDeps } = makeStore({ platform: "win32" });
    expect(win.currentRedirectOwner()).toEqual({ kind: "sid", value: "S-1-5-21-1-2-3-1001" });
    expect(winDeps.requireNumericUid).not.toHaveBeenCalled();
  });

  it("propagates identity lookup failures instead of inventing an owner", () => {
    const { store } = makeStore({ requireNumericUid: () => {throw new Error("no uid");} });
    expect(() => store.currentRedirectOwner()).toThrow("no uid");
  });

  it("accepts a missing record or the matching owner", () => {
    const { store } = makeStore();
    expect(() => store.assertRedirectJournalOwner(null)).not.toThrow();
    expect(() => store.assertRedirectJournalOwner(journalRecord())).not.toThrow();
  });

  it("rejects owner kind or value mismatches", () => {
    const { store } = makeStore();
    expect(() => store.assertRedirectJournalOwner(journalRecord({ ownerValue: "1" }))).
    toThrow("MITM redirect journal belongs to a different OS identity");
    expect(() => store.assertRedirectJournalOwner(journalRecord({ ownerKind: "sid" }))).
    toThrow(/different OS identity/);
    const { store: win } = makeStore({ platform: "win32" });
    expect(() => win.assertRedirectJournalOwner(journalRecord())).toThrow(/different OS identity/);
    expect(() => win.assertRedirectJournalOwner(journalRecord({ ownerKind: "sid", ownerValue: "S-1-5-21-9" }))).
    toThrow(/different OS identity/);
    expect(() => win.assertRedirectJournalOwner(journalRecord({ ownerKind: "sid", ownerValue: "S-1-5-21-1-2-3-1001" }))).
    not.toThrow();
  });

  it("keeps identity callbacks live when the options object is mutated", () => {
    const { store, deps } = makeStore();
    deps.requireNumericUid = () => 9;
    expect(store.currentRedirectOwner()).toEqual({ kind: "uid", value: "9" });
    deps.platform = () => "win32";
    expect(store.currentRedirectOwner().kind).toBe("sid");
  });
});

describe("parseRedirectJournal", () => {
  it("accepts every valid state for the configured ports", () => {
    const { store } = makeStore();
    for (const state of ["installing", "installed", "uncertain"]) {
      const value = journalRecord({ state });
      expect(store.parseRedirectJournal(serializeRedirectJournal(value))).toEqual(value);
    }
  });

  it.each([
  ["empty", ""],
  ["null", null],
  ["not JSON", "{"],
  ["wrong version", JSON.stringify(journalRecord({ version: 2 }))],
  ["unknown state", JSON.stringify(journalRecord({ state: "removed" }))],
  ["unknown owner kind", JSON.stringify(journalRecord({ ownerKind: "gid" }))],
  ["empty owner value", JSON.stringify(journalRecord({ ownerValue: "" }))],
  ["numeric owner value", JSON.stringify(journalRecord({ ownerValue: FAKE_UID }))],
  ["oversized owner value", JSON.stringify(journalRecord({ ownerValue: "x".repeat(201) }))],
  ["short nonce", JSON.stringify(journalRecord({ nonce: "a".repeat(47) }))],
  ["uppercase nonce", JSON.stringify(journalRecord({ nonce: "A".repeat(48) }))],
  ["missing nonce", JSON.stringify(journalRecord({ nonce: undefined }))],
  ["wrong public port", JSON.stringify(journalRecord({ publicPort: 8443 }))],
  ["wrong internal port", JSON.stringify(journalRecord({ internalPort: 443 }))],
  ["string port", JSON.stringify(journalRecord({ publicPort: "443" }))]])(
    "rejects %s records", (_label, raw) => {
      const { store } = makeStore();
      expect(store.parseRedirectJournal(raw)).toBeNull();
    });

  it("accepts the 200-character owner boundary", () => {
    const { store } = makeStore();
    const value = journalRecord({ ownerValue: "x".repeat(200) });
    expect(store.parseRedirectJournal(JSON.stringify(value))).toEqual(value);
  });

  it("reads ports live per call", () => {
    let internal = INTERNAL_PORT;
    const { store } = makeStore({ internalPort: () => internal });
    const raw = JSON.stringify(journalRecord());
    expect(store.parseRedirectJournal(raw)).not.toBeNull();
    internal = 443;
    expect(store.parseRedirectJournal(raw)).toBeNull();
  });
});

describe("readRedirectJournal", () => {
  it("returns the snapshot with the parsed record", () => {
    writeJournal(journalRecord());
    const { store } = makeStore();
    const { snapshot, record } = store.readRedirectJournal();
    expect(record).toEqual(journalRecord());
    expect(snapshot.raw).toBe(serializeRedirectJournal(journalRecord()));
  });

  it("returns a null record with the snapshot for malformed content", () => {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(journalFile, "garbage");
    const { store } = makeStore();
    const result = store.readRedirectJournal();
    expect(result.record).toBeNull();
    expect(result.snapshot.raw).toBe("garbage");
  });

  it("propagates ENOENT and refuses a symlinked journal", () => {
    const { store } = makeStore();
    expect(() => store.readRedirectJournal()).toThrow(expect.objectContaining({ code: "ENOENT" }));
    fs.mkdirSync(stateDir, { recursive: true });
    const target = path.join(fixtureDir, "elsewhere.json");
    fs.writeFileSync(target, serializeRedirectJournal(journalRecord()));
    fs.symlinkSync(target, journalFile);
    expect(() => store.readRedirectJournal()).toThrow(/Unsafe MITM metadata path/);
  });

  it("passes the injected fs to the snapshot callback", () => {
    const readFileSnapshot = vi.fn(() => ({ raw: JSON.stringify(journalRecord()) }));
    const { store, deps } = makeStore({ readFileSnapshot });
    store.readRedirectJournal();
    expect(readFileSnapshot).toHaveBeenCalledWith(journalFile, deps.fs);
  });
});

describe("createRedirectJournal", () => {
  it("creates a private directory and an exclusive 0600 journal, then fsyncs the parent", () => {
    const order = [];
    const baseFs = uidFs();
    const trackedFs = {
      ...baseFs,
      fsyncSync: (fd) => {order.push("fsync-file");return fs.fsyncSync(fd);},
      chmodSync: (target, mode) => {order.push(`chmod:${path.basename(target)}:${mode.toString(8)}`);return fs.chmodSync(target, mode);},
      openSync: (target, flags, mode) => {order.push(`open:${path.basename(target)}:${flags}`);return fs.openSync(target, flags, mode);}
    };
    const fsyncParentDirectory = vi.fn(() => order.push("fsync-parent"));
    const randomBytes = vi.fn((n) => Buffer.alloc(n, 0xab));
    const { store } = makeStore({ fs: trackedFs, fsyncParentDirectory, crypto: { randomBytes } });

    const record = store.createRedirectJournal();

    expect(record).toEqual(journalRecord({ nonce: "ab".repeat(24) }));
    expect(randomBytes).toHaveBeenCalledWith(24);
    expect(JSON.parse(fs.readFileSync(journalFile, "utf8"))).toEqual(record);
    expect(fs.statSync(stateDir).mode & 0o777).toBe(0o700);
    expect(fs.statSync(journalFile).mode & 0o777).toBe(0o600);
    expect(fsyncParentDirectory).toHaveBeenCalledWith(journalFile);
    expect(order).toEqual([
    "chmod:mitm-state:700",
    "open:redirect.json:wx",
    "fsync-file",
    "chmod:redirect.json:600",
    "fsync-parent"]);
  });

  it("refuses to overwrite an existing journal and retains the prior owner record", () => {
    const prior = journalRecord({ state: "installed", ownerValue: "1" });
    writeJournal(prior);
    const { store, deps } = makeStore();
    expect(() => store.createRedirectJournal()).toThrow(expect.objectContaining({ code: "EEXIST" }));
    expect(JSON.parse(fs.readFileSync(journalFile, "utf8"))).toEqual(prior);
    expect(deps.fsyncParentDirectory).not.toHaveBeenCalled();
  });

  it("refuses a symlinked state directory", () => {
    const real = path.join(fixtureDir, "real-state");
    fs.mkdirSync(real, { mode: 0o700 });
    fs.symlinkSync(real, stateDir);
    const { store, deps } = makeStore();
    expect(() => store.createRedirectJournal()).toThrow(`Unsafe global MITM state directory: ${stateDir}`);
    expect(fs.existsSync(path.join(real, "redirect.json"))).toBe(false);
    expect(deps.fsyncParentDirectory).not.toHaveBeenCalled();
  });

  it("refuses a state path that is a regular file", () => {
    fs.writeFileSync(stateDir, "not a directory");
    const fakeFs = { ...uidFs(), mkdirSync: vi.fn() };
    const { store } = makeStore({ fs: fakeFs });
    expect(() => store.createRedirectJournal()).toThrow(/Unsafe global MITM state directory/);
  });

  it("refuses a state directory owned by another UID without chmod or create", () => {
    fs.mkdirSync(stateDir, { mode: 0o755 });
    const chmodSync = vi.fn();
    const { store } = makeStore({ fs: { ...uidFs(FAKE_UID + 1), chmodSync } });
    expect(() => store.createRedirectJournal()).toThrow("Global MITM state directory belongs to a different user");
    expect(chmodSync).not.toHaveBeenCalled();
    expect(fs.existsSync(journalFile)).toBe(false);
  });

  it("propagates a missing UID before touching the journal", () => {
    const { store } = makeStore({ requireNumericUid: () => {throw new Error("uid unavailable");} });
    expect(() => store.createRedirectJournal()).toThrow("uid unavailable");
    expect(fs.existsSync(journalFile)).toBe(false);
  });

  it("uses the Windows ACL hook and SID owner instead of POSIX chmod on win32", () => {
    const chmodSync = vi.fn();
    const { store, deps } = makeStore({ platform: "win32", fs: { ...uidFs(), chmodSync } });
    const record = store.createRedirectJournal();
    expect(deps.ensureWindowsPrivateDirectorySync).toHaveBeenCalledWith(stateDir);
    expect(deps.requireNumericUid).not.toHaveBeenCalled();
    expect(chmodSync).not.toHaveBeenCalled();
    expect(record).toMatchObject({ ownerKind: "sid", ownerValue: "S-1-5-21-1-2-3-1001" });
    expect(deps.fsyncParentDirectory).toHaveBeenCalledWith(journalFile);
  });

  it("refuses when the Windows ACL hook fails", () => {
    const { store } = makeStore({
      platform: "win32",
      ensureWindowsPrivateDirectorySync: () => {throw new Error("acl refused");}
    });
    expect(() => store.createRedirectJournal()).toThrow("acl refused");
    expect(fs.existsSync(journalFile)).toBe(false);
  });

  it("closes the descriptor and skips parent fsync when the write fails", () => {
    const closeSync = vi.fn((fd) => fs.closeSync(fd));
    const writeFileSync = vi.fn(() => {throw new Error("disk full");});
    const { store, deps } = makeStore({ fs: { ...uidFs(), closeSync, writeFileSync } });
    expect(() => store.createRedirectJournal()).toThrow("disk full");
    expect(closeSync).toHaveBeenCalledTimes(1);
    expect(deps.fsyncParentDirectory).not.toHaveBeenCalled();
  });
});

describe("replaceRedirectJournalIfMatches", () => {
  it("publishes the next record through CAS and fsyncs the parent", () => {
    writeJournal(journalRecord());
    const { store, deps } = makeStore();
    const next = journalRecord({ state: "installed" });
    expect(store.replaceRedirectJournalIfMatches(journalRecord(), next)).toBe(true);
    expect(JSON.parse(fs.readFileSync(journalFile, "utf8"))).toEqual(next);
    expect(deps.fsyncParentDirectory).toHaveBeenCalledWith(journalFile);
    expect(tempLeftovers()).toEqual([]);
  });

  it("uses an exclusive pid-and-random temp path beside the journal", () => {
    writeJournal(journalRecord());
    const replaceFileIfUnchanged = vi.fn(startLock.replaceFileIfUnchanged);
    const { store, deps } = makeStore({
      replaceFileIfUnchanged,
      crypto: { randomBytes: (n) => Buffer.alloc(n, 0xcd) }
    });
    store.replaceRedirectJournalIfMatches(journalRecord(), journalRecord({ state: "installed" }));
    const tempPath = `${journalFile}.777.${"cd".repeat(8)}.tmp`;
    expect(replaceFileIfUnchanged).toHaveBeenCalledWith(journalFile, expect.objectContaining({ raw: expect.any(String) }), tempPath, deps.fs);
  });

  it("refuses a nonce mismatch without writing", () => {
    writeJournal(journalRecord({ nonce: OTHER_NONCE }));
    const { store, deps } = makeStore();
    expect(store.replaceRedirectJournalIfMatches(journalRecord(), journalRecord({ state: "installed" }))).toBe(false);
    expect(JSON.parse(fs.readFileSync(journalFile, "utf8")).nonce).toBe(OTHER_NONCE);
    expect(deps.fsyncParentDirectory).not.toHaveBeenCalled();
    expect(tempLeftovers()).toEqual([]);
  });

  it("refuses malformed or wrong-port current records", () => {
    writeJournal(journalRecord({ internalPort: 9999 }));
    const { store } = makeStore();
    expect(store.replaceRedirectJournalIfMatches(journalRecord(), journalRecord({ state: "installed" }))).toBe(false);
    expect(JSON.parse(fs.readFileSync(journalFile, "utf8")).internalPort).toBe(9999);
  });

  it("loses a CAS race and retains the concurrent writer's record", () => {
    writeJournal(journalRecord());
    const racer = journalRecord({ state: "uncertain", ownerValue: "777" });
    const replaceFileIfUnchanged = vi.fn((file, snapshot, temp, fsImpl) => {
      fs.writeFileSync(file, `${JSON.stringify(racer)}\n`);
      return startLock.replaceFileIfUnchanged(file, snapshot, temp, fsImpl);
    });
    const { store, deps } = makeStore({ replaceFileIfUnchanged });
    expect(store.replaceRedirectJournalIfMatches(journalRecord(), journalRecord({ state: "installed" }))).toBe(false);
    expect(JSON.parse(fs.readFileSync(journalFile, "utf8"))).toEqual(racer);
    expect(deps.fsyncParentDirectory).not.toHaveBeenCalled();
    expect(tempLeftovers()).toEqual([]);
  });

  it("retains the original record and cleans the temp file when the temp write fails", () => {
    writeJournal(journalRecord());
    const opened = [];
    const openSync = vi.fn((...args) => {const fd = fs.openSync(...args);opened.push(fd);return fd;});
    const closeSync = vi.fn((fd) => fs.closeSync(fd));
    const writeFileSync = vi.fn(() => {throw new Error("EIO");});
    const { store, deps } = makeStore({ fs: { ...uidFs(), openSync, closeSync, writeFileSync } });
    expect(() => store.replaceRedirectJournalIfMatches(journalRecord(), journalRecord({ state: "installed" }))).toThrow("EIO");
    // One snapshot read descriptor plus the exclusive temp descriptor; both must be closed.
    expect(openSync).toHaveBeenCalledWith(expect.stringMatching(/redirect\.json\.777\.[a-f0-9]{16}\.tmp$/), "wx", 0o600);
    expect(opened).toHaveLength(2);
    expect(closeSync.mock.calls.map(([fd]) => fd).sort()).toEqual([...opened].sort());
    expect(JSON.parse(fs.readFileSync(journalFile, "utf8"))).toEqual(journalRecord());
    expect(deps.fsyncParentDirectory).not.toHaveBeenCalled();
    expect(tempLeftovers()).toEqual([]);
  });

  it("propagates a missing journal", () => {
    const { store } = makeStore();
    expect(() => store.replaceRedirectJournalIfMatches(journalRecord(), journalRecord())).toThrow(expect.objectContaining({ code: "ENOENT" }));
  });

  it("surfaces parent fsync failure after publication", () => {
    writeJournal(journalRecord());
    const { store } = makeStore({ fsyncParentDirectory: () => {throw new Error("fsync failed");} });
    const next = journalRecord({ state: "installed" });
    expect(() => store.replaceRedirectJournalIfMatches(journalRecord(), next)).toThrow("fsync failed");
    expect(JSON.parse(fs.readFileSync(journalFile, "utf8"))).toEqual(next);
  });
});

describe("removeRedirectJournalSnapshot", () => {
  it("removes by nonce when a record is given and fsyncs the parent", () => {
    writeJournal(journalRecord());
    const { store, deps } = makeStore();
    const { snapshot, record } = store.readRedirectJournal();
    expect(store.removeRedirectJournalSnapshot(snapshot, record)).toBe(true);
    expect(fs.existsSync(journalFile)).toBe(false);
    expect(deps.fsyncParentDirectory).toHaveBeenCalledWith(journalFile);
  });

  it("re-reads and still removes when the nonce matches after an in-place rewrite", () => {
    writeJournal(journalRecord());
    const { store } = makeStore();
    const { snapshot, record } = store.readRedirectJournal();
    writeJournal(journalRecord({ state: "uncertain" }));
    expect(store.removeRedirectJournalSnapshot(snapshot, record)).toBe(true);
  });

  it("retains a journal whose nonce changed", () => {
    writeJournal(journalRecord());
    const { store, deps } = makeStore();
    const { snapshot, record } = store.readRedirectJournal();
    writeJournal(journalRecord({ nonce: OTHER_NONCE }));
    expect(store.removeRedirectJournalSnapshot(snapshot, record)).toBe(false);
    expect(fs.existsSync(journalFile)).toBe(true);
    expect(deps.fsyncParentDirectory).not.toHaveBeenCalled();
  });

  it("retains a journal that became malformed", () => {
    writeJournal(journalRecord());
    const { store } = makeStore();
    const { snapshot, record } = store.readRedirectJournal();
    fs.writeFileSync(journalFile, "garbage");
    expect(store.removeRedirectJournalSnapshot(snapshot, record)).toBe(false);
    expect(fs.readFileSync(journalFile, "utf8")).toBe("garbage");
  });

  it("removes a malformed journal by exact snapshot when no record is given", () => {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(journalFile, "garbage");
    const { store, deps } = makeStore();
    const { snapshot, record } = store.readRedirectJournal();
    expect(record).toBeNull();
    expect(store.removeRedirectJournalSnapshot(snapshot, record)).toBe(true);
    expect(fs.existsSync(journalFile)).toBe(false);
    expect(deps.fsyncParentDirectory).toHaveBeenCalledTimes(1);
  });

  it("retains a malformed journal whose snapshot changed (CAS race)", () => {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(journalFile, "garbage");
    const { store, deps } = makeStore();
    const { snapshot } = store.readRedirectJournal();
    fs.writeFileSync(journalFile, "garbage-2");
    expect(store.removeRedirectJournalSnapshot(snapshot, null)).toBe(false);
    expect(fs.readFileSync(journalFile, "utf8")).toBe("garbage-2");
    expect(deps.fsyncParentDirectory).not.toHaveBeenCalled();
  });

  it("returns false for an already-removed journal without a record", () => {
    writeJournal(journalRecord());
    const { store, deps } = makeStore();
    const { snapshot } = store.readRedirectJournal();
    fs.unlinkSync(journalFile);
    expect(store.removeRedirectJournalSnapshot(snapshot, null)).toBe(false);
    expect(deps.fsyncParentDirectory).not.toHaveBeenCalled();
  });

  it("passes the re-read snapshot and injected fs to the CAS callback", () => {
    writeJournal(journalRecord());
    const removeFileIfUnchanged = vi.fn(() => false);
    const { store, deps } = makeStore({ removeFileIfUnchanged });
    const { snapshot, record } = store.readRedirectJournal();
    expect(store.removeRedirectJournalSnapshot({ raw: "stale" }, record)).toBe(false);
    expect(removeFileIfUnchanged).toHaveBeenCalledWith(journalFile, expect.objectContaining({ raw: snapshot.raw }), deps.fs);
    expect(fs.existsSync(journalFile)).toBe(true);
  });
});

describe("live dependencies across require-cache reloads", () => {
  it("keeps per-store state isolated after the module is reloaded", () => {
    const resolved = require.resolve(MODULE_PATH);
    const first = makeStore();
    delete require.cache[resolved];
    const reloaded = require(MODULE_PATH);
    expect(reloaded.createRedirectJournalStore).not.toBe(createRedirectJournalStore);
    const secondFsync = vi.fn();
    const second = reloaded.createRedirectJournalStore({ ...first.deps, fsyncParentDirectory: secondFsync });
    second.createRedirectJournal();
    expect(secondFsync).toHaveBeenCalledTimes(1);
    expect(first.deps.fsyncParentDirectory).not.toHaveBeenCalled();
    first.deps.fsyncParentDirectory = vi.fn();
    const { snapshot, record } = first.store.readRedirectJournal();
    expect(first.store.removeRedirectJournalSnapshot(snapshot, record)).toBe(true);
    expect(first.deps.fsyncParentDirectory).toHaveBeenCalledTimes(1);
    expect(secondFsync).toHaveBeenCalledTimes(1);
  });
});
