/**
 * MITM PID and process-start journal.
 *
 * Module boundary: bare-Node CommonJS (`require`/`module.exports`), loadable
 * without a bundler or ESM loader. It performs filesystem work only: no
 * privilege, signal, process-kill, listener, or network APIs live here.
 *
 * Factory dependency contract for `createPidJournal(options)`. Every option is
 * read when an operation runs, never cached at factory time, so a caller may
 * pass an object with getters (or replace properties) to keep dependencies
 * live across test mocks and require-cache reloads.
 *
 * - `fs`        node:fs-compatible sync API (mkdirSync, chmodSync, openSync,
 *               writeFileSync, fsyncSync, closeSync, unlinkSync). Default: node:fs.
 * - `path`      node:path-compatible (`dirname`, `join`). Default: node:path.
 * - `crypto`    provides `randomBytes(n)`. Default: node:crypto.
 * - `platform`  string or `() => string`. Default: `process.platform` at call time.
 * - `processPid` number or `() => number`, used in temporary file names.
 *               Default: `process.pid` at call time.
 * - `MITM_DIR`  string or `() => string`. Default: `require("./paths").MITM_DIR`
 *               (loaded lazily, only when neither MITM_DIR nor PID_FILE is given).
 * - `PID_FILE`  string or `() => string`. Default: `<MITM_DIR>/.mitm.pid`.
 * - `readFileSnapshot(filePath, fs)` returns `{ raw, ... }` snapshot.
 * - `replaceFileIfUnchanged(filePath, snapshot, replacementPath, fs)` CAS rename.
 * - `removeFileIfUnchanged(filePath, snapshot, fs)` CAS unlink.
 *               The three snapshot/CAS callbacks default to `./startLock`
 *               (loaded lazily, only when a callback is omitted).
 *
 * Returned operations: parsePidRecord, serializePidRecord, fsyncParentDirectory,
 * readPidRecord, pidRecordsMatch, removePidFileIfMatches,
 * replacePidFileIfMatches, writeInitialPidRecord.
 */
"use strict";

const { isString } = require("../shared/utils/typeChecks.cjs");

function parsePidRecord(raw) {
  const value = String(raw || "").trim();
  if (/^[1-9]\d*$/.test(value)) {
    const pid = Number(value);
    return { version: 0, pid, launcherPid: pid, nonce: null, state: "legacy" };
  }
  try {
    const parsed = JSON.parse(value);
    if (parsed?.version !== 1) return null;
    if (!Number.isSafeInteger(parsed?.pid) || parsed.pid <= 0) return null;
    if (!Number.isSafeInteger(parsed?.launcherPid) || parsed.launcherPid <= 0) return null;
    if (!isString(parsed?.nonce) || !/^[a-f0-9]{48}$/.test(parsed.nonce)) return null;
    if (parsed.state !== "starting" && parsed.state !== "running") return null;
    if (!isString(parsed.launcherStart) || parsed.launcherStart.length < 3 || parsed.launcherStart.length > 200) return null;
    if (parsed.processStart != null && (
    !isString(parsed.processStart) || parsed.processStart.length < 3 || parsed.processStart.length > 200)) return null;
    return {
      version: 1,
      pid: parsed.pid,
      launcherPid: parsed.launcherPid,
      nonce: parsed.nonce,
      state: parsed.state,
      launcherStart: parsed.launcherStart,
      processStart: parsed.processStart || (parsed.pid === parsed.launcherPid ? parsed.launcherStart : null)
    };
  } catch {
    return null;
  }
}

function serializePidRecord(record) {
  return `${JSON.stringify({
    version: 1,
    pid: record.pid,
    launcherPid: record.launcherPid,
    nonce: record.nonce,
    state: record.state,
    launcherStart: record.launcherStart,
    processStart: record.processStart || (record.pid === record.launcherPid ? record.launcherStart : null)
  })}\n`;
}

function pidRecordsMatch(actual, expected) {
  if (!actual || !expected) return false;
  if (actual.pid !== expected.pid) return false;
  if (expected.nonce != null && actual.nonce !== expected.nonce) return false;
  if (expected.launcherStart != null && actual.launcherStart !== expected.launcherStart) return false;
  if (expected.processStart != null && actual.processStart !== expected.processStart) return false;
  return true;
}

function resolveValue(value) {
  return typeof value === "function" ? value() : value;
}

function createPidJournal(options = {}) {
  const opts = options || {};

  const getFs = () => opts.fs || require("fs");
  const getPath = () => opts.path || require("path");
  const getCrypto = () => opts.crypto || require("crypto");
  const getPlatform = () => {
    const value = resolveValue(opts.platform);
    return value == null ? process.platform : value;
  };
  const getProcessPid = () => {
    const value = resolveValue(opts.processPid);
    return value == null ? process.pid : value;
  };
  const getMitmDir = () => {
    const value = resolveValue(opts.MITM_DIR);
    if (value != null) return value;
    const pidFile = resolveValue(opts.PID_FILE);
    if (pidFile != null) return getPath().dirname(pidFile);
    return require("./paths").MITM_DIR;
  };
  const getPidFile = () => {
    const value = resolveValue(opts.PID_FILE);
    return value != null ? value : getPath().join(getMitmDir(), ".mitm.pid");
  };
  const snapshotApi = (name) => {
    const fn = opts[name];
    if (typeof fn === "function") return fn;
    return require("./startLock")[name];
  };
  const isWindows = () => getPlatform() === "win32";

  function fsyncParentDirectory(filePath) {
    if (isWindows()) return;
    const fs = getFs();
    let fd;
    try {
      fd = fs.openSync(getPath().dirname(filePath), "r");
      fs.fsyncSync(fd);
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }

  function readPidRecord() {
    const snapshot = snapshotApi("readFileSnapshot")(getPidFile(), getFs());
    return { snapshot, record: parsePidRecord(snapshot.raw) };
  }

  function removePidFileIfMatches(expectedRecord) {
    try {
      const { snapshot, record } = readPidRecord();
      if (!pidRecordsMatch(record, expectedRecord)) return false;
      return snapshotApi("removeFileIfUnchanged")(getPidFile(), snapshot, getFs());
    } catch (error) {
      if (error.code === "ENOENT") return false;
      throw error;
    }
  }

  function replacePidFileIfMatches(expectedRecord, nextRecord) {
    const { snapshot, record } = readPidRecord();
    if (!pidRecordsMatch(record, expectedRecord)) return false;

    const fs = getFs();
    const pidFile = getPidFile();
    const tempPath = `${pidFile}.${getProcessPid()}.${getCrypto().randomBytes(8).toString("hex")}.tmp`;
    let fd;
    try {
      fd = fs.openSync(tempPath, "wx", 0o600);
      fs.writeFileSync(fd, serializePidRecord(nextRecord));
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = undefined;
      if (!isWindows()) fs.chmodSync(tempPath, 0o600);
      if (!snapshotApi("replaceFileIfUnchanged")(pidFile, snapshot, tempPath, fs)) return false;
      fsyncParentDirectory(pidFile);
      return true;
    } finally {
      if (fd !== undefined) {
        try {fs.closeSync(fd);} catch {/* preserve the publication result */}
      }
      try {fs.unlinkSync(tempPath);} catch {/* published or absent */}
    }
  }

  function writeInitialPidRecord(record) {
    const fs = getFs();
    const mitmDir = getMitmDir();
    const pidFile = getPidFile();
    fs.mkdirSync(mitmDir, { recursive: true, mode: 0o700 });
    if (!isWindows()) fs.chmodSync(mitmDir, 0o700);
    const fd = fs.openSync(pidFile, "wx", 0o600);
    try {
      fs.writeFileSync(fd, serializePidRecord(record));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (!isWindows()) fs.chmodSync(pidFile, 0o600);
    fsyncParentDirectory(pidFile);
  }

  return {
    parsePidRecord,
    serializePidRecord,
    fsyncParentDirectory,
    readPidRecord,
    pidRecordsMatch,
    removePidFileIfMatches,
    replacePidFileIfMatches,
    writeInitialPidRecord
  };
}

module.exports = {
  createPidJournal,
  parsePidRecord,
  serializePidRecord,
  pidRecordsMatch
};
