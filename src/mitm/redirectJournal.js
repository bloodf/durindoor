/**
 * MITM port-redirect journal: identity, ownership, and CAS publication.
 *
 * Module boundary: bare-Node CommonJS (`require`/`module.exports`), loadable
 * without a bundler or ESM loader. It performs filesystem work only: no
 * privilege escalation, signal, process-kill, listener, firewall, or network
 * APIs live here. It does not import `./pidJournal`; directory fsync is an
 * injected callback.
 *
 * Factory dependency contract for `createRedirectJournalStore(options)`.
 * Every option is read when an operation runs, never cached at factory time,
 * so a caller may pass an object with getters (or replace properties, or pass
 * `() => value` thunks for scalar options) to keep dependencies live across
 * test mocks and require-cache reloads. Nothing is stored at module scope.
 *
 * - `fs`           node:fs-compatible sync API (mkdirSync, lstatSync, chmodSync,
 *                  openSync, writeFileSync, fsyncSync, closeSync, unlinkSync).
 *                  Default: node:fs.
 * - `path`         node:path-compatible (`dirname`, `join`). Default: node:path.
 * - `crypto`       provides `randomBytes(n)`. Default: node:crypto.
 * - `platform`     string or `() => string`; "win32" selects SID ownership and
 *                  the Windows ACL path, anything else selects numeric UID
 *                  ownership and POSIX 0700/0600 modes. Default: `process.platform`.
 * - `processPid`   number or `() => number`, used in temporary file names.
 *                  Default: `process.pid`.
 * - `stateDir`     string or `() => string`: global MITM state directory.
 *                  Default: dirname of `journalFile`.
 * - `journalFile`  string or `() => string`. Default: `<stateDir>/redirect.json`.
 *                  At least one of `stateDir` / `journalFile` is required.
 * - `publicPort`   number or `() => number` (required): the redirected public port.
 * - `internalPort` number or `() => number` (required): the local listener port.
 *                  Records whose ports differ from these are treated as malformed.
 * - `requireNumericUid()`   returns the effective POSIX UID (throws if absent).
 * - `requireWindowsSid()`   returns the current Windows SID (throws if absent).
 *                  Both default lazily to `./portRedirect`.
 * - `ensureWindowsPrivateDirectorySync(dir)` hardens the directory ACL on
 *                  Windows. Default lazily: `./windowsAcl`.
 * - `readFileSnapshot(filePath, fs)` returns `{ raw, ... }`; refuses symlinks.
 * - `replaceFileIfUnchanged(filePath, snapshot, replacementPath, fs)` CAS rename.
 * - `removeFileIfUnchanged(filePath, snapshot, fs)` CAS unlink.
 *                  The three snapshot/CAS callbacks default lazily to `./startLock`.
 * - `fsyncParentDirectory(filePath)` (required): durably flushes the parent
 *                  directory after every publication or removal.
 *
 * Returned operations (names match the former manager.js functions):
 * currentRedirectOwner, parseRedirectJournal, serializeRedirectJournal,
 * readRedirectJournal, assertRedirectJournalOwner, createRedirectJournal,
 * replaceRedirectJournalIfMatches, removeRedirectJournalSnapshot.
 */
"use strict";

const { isFunction, isNumber, isString } = require("../shared/utils/typeChecks.cjs");

const REDIRECT_JOURNAL_STATES = Object.freeze(["installing", "installed", "uncertain"]);
const NONCE_PATTERN = /^[a-f0-9]{48}$/;

function serializeRedirectJournal(record) {
  return `${JSON.stringify(record)}\n`;
}

function resolveValue(value) {
  return isFunction(value) ? value() : value;
}

function createRedirectJournalStore(options = {}) {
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
  const getJournalFile = () => {
    const value = resolveValue(opts.journalFile);
    if (value != null) return value;
    const dir = resolveValue(opts.stateDir);
    if (dir == null) throw new TypeError("createRedirectJournalStore requires stateDir or journalFile");
    return getPath().join(dir, "redirect.json");
  };
  const getStateDir = () => {
    const value = resolveValue(opts.stateDir);
    return value != null ? value : getPath().dirname(getJournalFile());
  };
  const getPort = (name) => {
    const value = resolveValue(opts[name]);
    if (!Number.isSafeInteger(value)) throw new TypeError(`createRedirectJournalStore requires numeric ${name}`);
    return value;
  };
  const callback = (name, moduleId) => {
    const fn = opts[name];
    if (isFunction(fn)) return fn;
    if (!moduleId) throw new TypeError(`createRedirectJournalStore requires ${name} callback`);
    return require(moduleId)[name];
  };
  const isWindows = () => getPlatform() === "win32";
  const fsyncParent = (filePath) => callback("fsyncParentDirectory")(filePath);

  function currentRedirectOwner() {
    return isWindows() ?
    { kind: "sid", value: callback("requireWindowsSid", "./portRedirect")() } :
    { kind: "uid", value: String(callback("requireNumericUid", "./portRedirect")()) };
  }

  function parseRedirectJournal(raw) {
    const publicPort = getPort("publicPort");
    const internalPort = getPort("internalPort");
    try {
      const value = JSON.parse(String(raw || ""));
      if (value?.version !== 1) return null;
      if (!REDIRECT_JOURNAL_STATES.includes(value.state)) return null;
      if (value.ownerKind !== "uid" && value.ownerKind !== "sid") return null;
      if (!isString(value.ownerValue) || value.ownerValue.length < 1 || value.ownerValue.length > 200) return null;
      if (!NONCE_PATTERN.test(value.nonce || "")) return null;
      if (value.publicPort !== publicPort || value.internalPort !== internalPort) return null;
      return value;
    } catch {
      return null;
    }
  }

  function readRedirectJournal() {
    const snapshot = callback("readFileSnapshot", "./startLock")(getJournalFile(), getFs());
    return { snapshot, record: parseRedirectJournal(snapshot.raw) };
  }

  function assertRedirectJournalOwner(record) {
    if (!record) return;
    const owner = currentRedirectOwner();
    if (record.ownerKind !== owner.kind || record.ownerValue !== owner.value) {
      throw new Error("MITM redirect journal belongs to a different OS identity");
    }
  }

  function createRedirectJournal() {
    const fs = getFs();
    const stateDir = getStateDir();
    const journalFile = getJournalFile();
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    const directoryStat = fs.lstatSync(stateDir);
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) {
      throw new Error(`Unsafe global MITM state directory: ${stateDir}`);
    }
    if (!isWindows()) {
      const uid = callback("requireNumericUid", "./portRedirect")();
      if (isNumber(directoryStat.uid) && directoryStat.uid !== uid) {
        throw new Error("Global MITM state directory belongs to a different user");
      }
      fs.chmodSync(stateDir, 0o700);
    } else {
      callback("ensureWindowsPrivateDirectorySync", "./windowsAcl")(stateDir);
    }
    const owner = currentRedirectOwner();
    const record = {
      version: 1,
      state: "installing",
      ownerKind: owner.kind,
      ownerValue: owner.value,
      publicPort: getPort("publicPort"),
      internalPort: getPort("internalPort"),
      nonce: getCrypto().randomBytes(24).toString("hex")
    };
    const fd = fs.openSync(journalFile, "wx", 0o600);
    try {
      fs.writeFileSync(fd, serializeRedirectJournal(record));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (!isWindows()) fs.chmodSync(journalFile, 0o600);
    fsyncParent(journalFile);
    return record;
  }

  function replaceRedirectJournalIfMatches(expectedRecord, nextRecord) {
    const { snapshot, record } = readRedirectJournal();
    if (!record || record.nonce !== expectedRecord.nonce) return false;
    const fs = getFs();
    const journalFile = getJournalFile();
    const tempPath = `${journalFile}.${getProcessPid()}.${getCrypto().randomBytes(8).toString("hex")}.tmp`;
    let fd;
    try {
      fd = fs.openSync(tempPath, "wx", 0o600);
      fs.writeFileSync(fd, serializeRedirectJournal(nextRecord));
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = undefined;
      if (!callback("replaceFileIfUnchanged", "./startLock")(journalFile, snapshot, tempPath, fs)) return false;
      fsyncParent(journalFile);
      return true;
    } finally {
      if (fd !== undefined) try {fs.closeSync(fd);} catch {/* preserve result */}
      try {fs.unlinkSync(tempPath);} catch {/* published or absent */}
    }
  }

  function removeRedirectJournalSnapshot(snapshot, record) {
    const journalFile = getJournalFile();
    const removeIfUnchanged = callback("removeFileIfUnchanged", "./startLock");
    const removed = record ?
    (() => {
      const current = readRedirectJournal();
      if (!current.record || current.record.nonce !== record.nonce) return false;
      return removeIfUnchanged(journalFile, current.snapshot, getFs());
    })() :
    removeIfUnchanged(journalFile, snapshot, getFs());
    if (removed) fsyncParent(journalFile);
    return removed;
  }

  return {
    currentRedirectOwner,
    parseRedirectJournal,
    serializeRedirectJournal,
    readRedirectJournal,
    assertRedirectJournalOwner,
    createRedirectJournal,
    replaceRedirectJournalIfMatches,
    removeRedirectJournalSnapshot
  };
}

module.exports = {
  createRedirectJournalStore,
  serializeRedirectJournal,
  REDIRECT_JOURNAL_STATES
};
