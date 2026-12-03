import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const journalModule = require("../../src/mitm/pidJournal.js");
const startLock = require("../../src/mitm/startLock.js");
const { createPidJournal, parsePidRecord, serializePidRecord, pidRecordsMatch } = journalModule;

const NONCE = "a".repeat(48);
const OTHER_NONCE = "b".repeat(48);

function record(overrides = {}) {
  return {
    pid: 4321,
    launcherPid: 4321,
    nonce: NONCE,
    state: "running",
    launcherStart: "start-4321",
    processStart: "start-4321",
    ...overrides
  };
}

function makeFixtureDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-pid-journal-"));
}

function realJournal(dir, extra = {}) {
  return createPidJournal({
    MITM_DIR: dir,
    PID_FILE: path.join(dir, ".mitm.pid"),
    processPid: 777,
    platform: "linux",
    readFileSnapshot: startLock.readFileSnapshot,
    replaceFileIfUnchanged: startLock.replaceFileIfUnchanged,
    removeFileIfUnchanged: startLock.removeFileIfUnchanged,
    ...extra
  });
}

function mockFs() {
  let nextFd = 10;
  return {
    mkdirSync: vi.fn(),
    chmodSync: vi.fn(),
    openSync: vi.fn(() => nextFd++),
    writeFileSync: vi.fn(),
    fsyncSync: vi.fn(),
    closeSync: vi.fn(),
    unlinkSync: vi.fn()
  };
}

describe("pidJournal module boundary", () => {
  it("is plain CommonJS exposing the factory and pure helpers", () => {
    expect(typeof createPidJournal).toBe("function");
    expect(typeof parsePidRecord).toBe("function");
    expect(typeof serializePidRecord).toBe("function");
    expect(typeof pidRecordsMatch).toBe("function");
    const journal = createPidJournal({ MITM_DIR: "/private/fixture", fs: mockFs() });
    expect(Object.keys(journal).sort()).toEqual([
      "fsyncParentDirectory",
      "parsePidRecord",
      "pidRecordsMatch",
      "readPidRecord",
      "removePidFileIfMatches",
      "replacePidFileIfMatches",
      "serializePidRecord",
      "writeInitialPidRecord"
    ]);
  });
});

describe("parsePidRecord", () => {
  it("recognizes legacy bare PID files", () => {
    expect(parsePidRecord("1234\n")).toEqual({
      version: 0, pid: 1234, launcherPid: 1234, nonce: null, state: "legacy"
    });
    expect(parsePidRecord(Buffer.from("  99 "))).toMatchObject({ version: 0, pid: 99, state: "legacy" });
  });

  it("rejects malformed legacy and JSON payloads", () => {
    for (const raw of [
      "", null, undefined, "0", "-5", "012", "12a", "1.5", "{", "[]", "null",
      JSON.stringify({ ...record(), version: 2 }),
      JSON.stringify({ ...record(), pid: 0 }),
      JSON.stringify({ ...record(), pid: 1.5 }),
      JSON.stringify({ ...record(), pid: Number.MAX_SAFE_INTEGER + 1, version: 1 }),
      JSON.stringify({ ...record(), launcherPid: -1, version: 1 }),
      JSON.stringify({ ...record(), nonce: "A".repeat(48), version: 1 }),
      JSON.stringify({ ...record(), nonce: "a".repeat(47), version: 1 }),
      JSON.stringify({ ...record(), state: "legacy", version: 1 }),
      JSON.stringify({ ...record(), launcherStart: "ab", version: 1 }),
      JSON.stringify({ ...record(), launcherStart: "x".repeat(201), version: 1 }),
      JSON.stringify({ ...record(), launcherStart: 123, version: 1 }),
      JSON.stringify({ ...record(), processStart: "ab", version: 1 }),
      JSON.stringify({ ...record(), processStart: 42, version: 1 })
    ]) {
      expect(parsePidRecord(raw), String(raw)).toBeNull();
    }
  });

  it("parses v1 records and derives processStart only for same-PID launches", () => {
    const same = parsePidRecord(JSON.stringify({ ...record(), version: 1, processStart: null }));
    expect(same).toEqual({
      version: 1, pid: 4321, launcherPid: 4321, nonce: NONCE, state: "running",
      launcherStart: "start-4321", processStart: "start-4321"
    });
    const split = parsePidRecord(JSON.stringify({
      ...record({ pid: 50, launcherPid: 40, state: "starting" }), version: 1, processStart: undefined
    }));
    expect(split).toMatchObject({ pid: 50, launcherPid: 40, state: "starting", processStart: null });
    expect(parsePidRecord(JSON.stringify({ ...record({ pid: 50, launcherPid: 40, processStart: "child-50" }), version: 1 })))
      .toMatchObject({ processStart: "child-50" });
  });

  it("round-trips through serializePidRecord with a trailing newline", () => {
    const text = serializePidRecord({ ...record({ processStart: null }), extra: "dropped" });
    expect(text.endsWith("\n")).toBe(true);
    expect(JSON.parse(text)).toEqual({
      version: 1, pid: 4321, launcherPid: 4321, nonce: NONCE, state: "running",
      launcherStart: "start-4321", processStart: "start-4321"
    });
    expect(parsePidRecord(text)).toMatchObject(record());
    expect(JSON.parse(serializePidRecord(record({ pid: 9, launcherPid: 8, processStart: null }))).processStart).toBeNull();
  });
});

describe("pidRecordsMatch", () => {
  it("matches on pid and only the identity fields the expectation pins", () => {
    const actual = parsePidRecord(serializePidRecord(record()));
    expect(pidRecordsMatch(actual, { pid: 4321 })).toBe(true);
    expect(pidRecordsMatch(actual, record())).toBe(true);
    expect(pidRecordsMatch(actual, { pid: 4322 })).toBe(false);
    expect(pidRecordsMatch(actual, { pid: 4321, nonce: OTHER_NONCE })).toBe(false);
    expect(pidRecordsMatch(actual, { pid: 4321, launcherStart: "start-other" })).toBe(false);
    expect(pidRecordsMatch(actual, { pid: 4321, processStart: "reused-pid" })).toBe(false);
    expect(pidRecordsMatch(null, record())).toBe(false);
    expect(pidRecordsMatch(actual, null)).toBe(false);
  });

  it("lets a legacy record match a pid-only expectation but not a nonce expectation", () => {
    const legacy = parsePidRecord("4321");
    expect(pidRecordsMatch(legacy, { pid: 4321, nonce: null })).toBe(true);
    expect(pidRecordsMatch(legacy, { pid: 4321, nonce: NONCE })).toBe(false);
  });
});

describe("file operations on a private fixture directory", () => {
  let dir;
  beforeEach(() => { dir = makeFixtureDir(); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it("writes the initial record exclusively with owner-only modes", () => {
    const mitmDir = path.join(dir, "mitm");
    const journal = realJournal(mitmDir);
    journal.writeInitialPidRecord(record());
    const pidFile = path.join(mitmDir, ".mitm.pid");
    expect(parsePidRecord(fs.readFileSync(pidFile, "utf8"))).toMatchObject(record());
    if (process.platform !== "win32") {
      expect(fs.statSync(pidFile).mode & 0o777).toBe(0o600);
      expect(fs.statSync(mitmDir).mode & 0o777).toBe(0o700);
    }
    expect(() => journal.writeInitialPidRecord(record({ pid: 1 }))).toThrow(expect.objectContaining({ code: "EEXIST" }));
    expect(parsePidRecord(fs.readFileSync(pidFile, "utf8")).pid).toBe(4321);
  });

  it("reads snapshot plus parsed record and reports legacy files", () => {
    const journal = realJournal(dir);
    fs.writeFileSync(path.join(dir, ".mitm.pid"), "555\n");
    const { snapshot, record: parsed } = journal.readPidRecord();
    expect(snapshot.raw).toBe("555\n");
    expect(parsed).toMatchObject({ version: 0, pid: 555, state: "legacy" });
  });

  it("replaces a matching record and leaves no temporary files", () => {
    const journal = realJournal(dir);
    journal.writeInitialPidRecord(record({ state: "starting", processStart: null, pid: 10, launcherPid: 9 }));
    const ok = journal.replacePidFileIfMatches(
      { pid: 10, nonce: NONCE, launcherStart: "start-4321" },
      record({ pid: 10, launcherPid: 9, processStart: "child-10" })
    );
    expect(ok).toBe(true);
    expect(journal.readPidRecord().record).toMatchObject({ pid: 10, state: "running", processStart: "child-10" });
    expect(fs.readdirSync(dir)).toEqual([".mitm.pid"]);
  });

  it("refuses replacement when the nonce or start identity differs", () => {
    const journal = realJournal(dir);
    journal.writeInitialPidRecord(record());
    const before = fs.readFileSync(path.join(dir, ".mitm.pid"), "utf8");
    expect(journal.replacePidFileIfMatches({ pid: 4321, nonce: OTHER_NONCE }, record({ state: "starting" }))).toBe(false);
    expect(journal.replacePidFileIfMatches({ pid: 4321, processStart: "recycled" }, record({ state: "starting" }))).toBe(false);
    expect(fs.readFileSync(path.join(dir, ".mitm.pid"), "utf8")).toBe(before);
    expect(fs.readdirSync(dir)).toEqual([".mitm.pid"]);
  });

  it("returns false and removes the temp file when the CAS rename loses", () => {
    const replaceFileIfUnchanged = vi.fn(() => false);
    const journal = realJournal(dir, { replaceFileIfUnchanged });
    journal.writeInitialPidRecord(record());
    expect(journal.replacePidFileIfMatches(record(), record({ state: "starting" }))).toBe(false);
    expect(replaceFileIfUnchanged).toHaveBeenCalledTimes(1);
    const [target, snapshot, tempPath, fsArg] = replaceFileIfUnchanged.mock.calls[0];
    expect(target).toBe(path.join(dir, ".mitm.pid"));
    expect(snapshot.raw).toContain(NONCE);
    expect(tempPath).toMatch(new RegExp(`^${path.join(dir, ".mitm.pid").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.777\\.[a-f0-9]{16}\\.tmp$`));
    expect(fsArg).toBe(fs);
    expect(fs.readdirSync(dir)).toEqual([".mitm.pid"]);
    expect(journal.readPidRecord().record.state).toBe("running");
  });

  it("detects a concurrent rewrite through the real snapshot CAS", () => {
    const pidFile = path.join(dir, ".mitm.pid");
    const journal = realJournal(dir, {
      replaceFileIfUnchanged: (file, snapshot, tempPath, fsImpl) => {
        fs.writeFileSync(file, serializePidRecord(record({ nonce: OTHER_NONCE })));
        return startLock.replaceFileIfUnchanged(file, snapshot, tempPath, fsImpl);
      }
    });
    journal.writeInitialPidRecord(record());
    expect(journal.replacePidFileIfMatches(record(), record({ state: "starting" }))).toBe(false);
    expect(parsePidRecord(fs.readFileSync(pidFile, "utf8")).nonce).toBe(OTHER_NONCE);
    expect(fs.readdirSync(dir)).toEqual([".mitm.pid"]);
  });

  it("removes only a matching record and treats a missing file as no-op", () => {
    const journal = realJournal(dir);
    const pidFile = path.join(dir, ".mitm.pid");
    expect(journal.removePidFileIfMatches(record())).toBe(false);
    journal.writeInitialPidRecord(record());
    expect(journal.removePidFileIfMatches({ pid: 4321, nonce: OTHER_NONCE })).toBe(false);
    expect(fs.existsSync(pidFile)).toBe(true);
    expect(journal.removePidFileIfMatches({ pid: 4321, launcherStart: "start-4321" })).toBe(true);
    expect(fs.existsSync(pidFile)).toBe(false);
  });

  it("removes a legacy file through a pid-only expectation", () => {
    const journal = realJournal(dir);
    fs.writeFileSync(path.join(dir, ".mitm.pid"), "4321");
    expect(journal.removePidFileIfMatches({ pid: 4321, nonce: NONCE })).toBe(false);
    expect(journal.removePidFileIfMatches({ pid: 4321 })).toBe(true);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("propagates non-ENOENT snapshot failures from removal", () => {
    const journal = realJournal(dir, {
      readFileSnapshot: () => { throw Object.assign(new Error("unsafe"), { code: "EINVAL" }); }
    });
    expect(() => journal.removePidFileIfMatches(record())).toThrow("unsafe");
  });
});

describe("mocked filesystem behaviour", () => {
  it("fsyncs the parent directory and always closes it", () => {
    const fsMock = mockFs();
    const journal = createPidJournal({ fs: fsMock, platform: "linux", PID_FILE: "/private/m/.mitm.pid" });
    journal.fsyncParentDirectory("/private/m/.mitm.pid");
    expect(fsMock.openSync).toHaveBeenCalledWith("/private/m", "r");
    expect(fsMock.fsyncSync).toHaveBeenCalledWith(10);
    expect(fsMock.closeSync).toHaveBeenCalledWith(10);

    fsMock.fsyncSync.mockImplementationOnce(() => { throw new Error("fsync failed"); });
    expect(() => journal.fsyncParentDirectory("/private/m/.mitm.pid")).toThrow("fsync failed");
    expect(fsMock.closeSync).toHaveBeenLastCalledWith(11);
  });

  it("skips directory fsync and chmod on win32", () => {
    const fsMock = mockFs();
    const journal = createPidJournal({ fs: fsMock, platform: "win32", MITM_DIR: "C:\\private\\mitm", path: path.win32 });
    journal.fsyncParentDirectory("C:\\private\\mitm\\.mitm.pid");
    expect(fsMock.openSync).not.toHaveBeenCalled();
    journal.writeInitialPidRecord(record());
    expect(fsMock.chmodSync).not.toHaveBeenCalled();
    expect(fsMock.mkdirSync).toHaveBeenCalledWith("C:\\private\\mitm", { recursive: true, mode: 0o700 });
    expect(fsMock.openSync).toHaveBeenCalledWith("C:\\private\\mitm\\.mitm.pid", "wx", 0o600);
  });

  it("closes the exclusive fd when the initial write fails and skips publication fsync", () => {
    const fsMock = mockFs();
    fsMock.writeFileSync.mockImplementation(() => { throw new Error("disk full"); });
    const journal = createPidJournal({ fs: fsMock, platform: "linux", MITM_DIR: "/private/mitm" });
    expect(() => journal.writeInitialPidRecord(record())).toThrow("disk full");
    expect(fsMock.closeSync).toHaveBeenCalledWith(10);
    expect(fsMock.chmodSync).toHaveBeenCalledTimes(1);
    expect(fsMock.chmodSync).toHaveBeenCalledWith("/private/mitm", 0o700);
    expect(fsMock.openSync).toHaveBeenCalledTimes(1);
  });

  it("closes and unlinks the temp file when the replacement write fails", () => {
    const fsMock = mockFs();
    const replaceFileIfUnchanged = vi.fn();
    fsMock.fsyncSync.mockImplementation(() => { throw new Error("fsync failed"); });
    const journal = createPidJournal({
      fs: fsMock,
      platform: "linux",
      PID_FILE: "/private/mitm/.mitm.pid",
      processPid: () => 31,
      crypto: { randomBytes: () => Buffer.from("0011223344556677", "hex") },
      readFileSnapshot: () => ({ raw: serializePidRecord(record()) }),
      replaceFileIfUnchanged
    });
    expect(() => journal.replacePidFileIfMatches(record(), record({ state: "starting" }))).toThrow("fsync failed");
    const tempPath = "/private/mitm/.mitm.pid.31.0011223344556677.tmp";
    expect(fsMock.openSync).toHaveBeenCalledWith(tempPath, "wx", 0o600);
    expect(fsMock.closeSync).toHaveBeenCalledWith(10);
    expect(fsMock.unlinkSync).toHaveBeenCalledWith(tempPath);
    expect(replaceFileIfUnchanged).not.toHaveBeenCalled();
  });

  it("does not create a temp file when the current record does not match", () => {
    const fsMock = mockFs();
    const journal = createPidJournal({
      fs: fsMock,
      PID_FILE: "/private/mitm/.mitm.pid",
      readFileSnapshot: () => ({ raw: "garbage" })
    });
    expect(journal.replacePidFileIfMatches(record(), record())).toBe(false);
    expect(fsMock.openSync).not.toHaveBeenCalled();
  });

  it("reads dependencies live at call time instead of caching them", () => {
    const first = mockFs();
    const second = mockFs();
    const deps = { fs: first, platform: "linux", MITM_DIR: "/private/a" };
    const journal = createPidJournal(deps);
    journal.writeInitialPidRecord(record());
    expect(first.openSync).toHaveBeenCalledWith("/private/a/.mitm.pid", "wx", 0o600);

    deps.fs = second;
    deps.MITM_DIR = () => "/private/b";
    deps.platform = () => "win32";
    journal.writeInitialPidRecord(record());
    expect(second.openSync).toHaveBeenCalledWith("/private/b/.mitm.pid", "wx", 0o600);
    expect(second.chmodSync).not.toHaveBeenCalled();
    expect(first.openSync).toHaveBeenCalledTimes(2); // only the first call's file + parent dir

    const snapshots = [];
    deps.readFileSnapshot = (file) => { snapshots.push(file); return { raw: "88" }; };
    expect(journal.readPidRecord().record.pid).toBe(88);
    expect(snapshots).toEqual(["/private/b/.mitm.pid"]);
  });

  it("keeps separate factory state per journal instance", () => {
    const a = createPidJournal({ readFileSnapshot: () => ({ raw: "1" }), PID_FILE: "/private/a/.mitm.pid" });
    const b = createPidJournal({ readFileSnapshot: () => ({ raw: "2" }), PID_FILE: "/private/b/.mitm.pid" });
    expect(a.readPidRecord().record.pid).toBe(1);
    expect(b.readPidRecord().record.pid).toBe(2);
  });
});
