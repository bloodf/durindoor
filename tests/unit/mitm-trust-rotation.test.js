import { describe, it, expect, vi, afterEach } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const require = createRequire(import.meta.url);
const { createTrustRotation } = require("../../src/mitm/trustRotation.js");
const { readFileSnapshot, removeFileIfUnchanged } = require("../../src/mitm/startLock.js");
const dirs = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function fixture(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trust-rotation-"));
  dirs.push(dir);
  const source = path.join(dir, "rootCA.crt");
  const journal = path.join(dir, ".rootCA.previous.ab12.crt");
  fs.writeFileSync(source, "certificate");
  const options = { fs, path, platform: "linux", MITM_DIR: dir,
    getInMemoryPassword: vi.fn(async () => "password"), uninstallCert: vi.fn(async () => {}),
    fsyncParentDirectory: vi.fn(), readFileSnapshot, removeFileIfUnchanged, ...overrides };
  return { ...createTrustRotation(options), options, source, journal, dir };
}
describe("trust rotation ownership", () => {
  it("publishes exclusive private bytes and syncs before closing", () => {
    const events = [];
    const impl = { ...fs, fsyncSync: (fd) => { events.push("sync"); fs.fsyncSync(fd); },
      closeSync: (fd) => { events.push("close"); fs.closeSync(fd); } };
    const f = fixture({ fs: impl, fsyncParentDirectory: () => events.push("parent") });
    f.publishTrustRotationJournal(f.source, f.journal);
    expect(fs.readFileSync(f.journal, "utf8")).toBe("certificate");
    expect(fs.statSync(f.journal).mode & 0o777).toBe(0o600);
    expect(events).toEqual(["sync", "close", "parent", "close"]);
  });
  it("retains foreign bytes on EEXIST", () => {
    const f = fixture(); fs.writeFileSync(f.journal, "foreign");
    expect(() => f.publishTrustRotationJournal(f.source, f.journal)).toThrow();
    expect(fs.readFileSync(f.journal, "utf8")).toBe("foreign");
  });
  it.each([false, true])("cleans only its own inode on failure (replacement=%s)", (replace) => {
    const error = new Error("sync failed");
    const closed = [];
    const f = fixture({ fs: { ...fs, fsyncSync: () => {
      if (replace) { fs.renameSync(f.journal, `${f.journal}.owned`); fs.writeFileSync(f.journal, "foreign"); }
      throw error;
    }, closeSync: (fd) => { closed.push(fd); fs.closeSync(fd); } } });
    expect(() => f.publishTrustRotationJournal(f.source, f.journal)).toThrow(error);
    expect(closed).toHaveLength(replace ? 3 : 4);
    for (const fd of new Set(closed)) expect(() => fs.fstatSync(fd)).toThrow();
    expect(fs.existsSync(f.journal)).toBe(replace);
    if (replace) expect(fs.readFileSync(f.journal, "utf8")).toBe("foreign");
  });
  it("cleans an owned partial write and closes both descriptors", () => {
    const error = new Error("partial write");
    const close = vi.fn(fs.closeSync);
    const f = fixture({ fs: { ...fs, closeSync: close, writeFileSync: (fd) => {
      fs.writeSync(fd, "partial");
      throw error;
    } } });
    expect(() => f.publishTrustRotationJournal(f.source, f.journal)).toThrow(error);
    expect(fs.existsSync(f.journal)).toBe(false);
    expect(close).toHaveBeenCalledTimes(4);
    for (const [fd] of close.mock.calls) expect(() => fs.fstatSync(fd)).toThrow();
  });
  it("retains artifacts when snapshot cleanup is uncertain and preserves error", () => {
    const error = new Error("parent sync failed");
    const f = fixture({ fsyncParentDirectory: () => { throw error; }, readFileSnapshot: () => { throw new Error("uncertain"); } });
    expect(() => f.publishTrustRotationJournal(f.source, f.journal)).toThrow(error);
    expect(fs.existsSync(f.journal)).toBe(true);
  });
  it("refuses symlink sources", () => {
    const f = fixture(); const link = path.join(f.dir, "link"); fs.symlinkSync(f.source, link);
    expect(() => f.publishTrustRotationJournal(link, f.journal)).toThrow("Unsafe");
    expect(fs.existsSync(f.journal)).toBe(false);
  });
  it("refuses a source inode race and closes its descriptor", () => {
    const close = vi.fn(fs.closeSync);
    const f = fixture({ fs: { ...fs, fstatSync: (fd) => ({ ...fs.fstatSync(fd), ino: -1, isFile: () => true }), closeSync: close } });
    expect(() => f.publishTrustRotationJournal(f.source, f.journal)).toThrow("changed");
    expect(close).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(f.journal)).toBe(false);
  });
  it("requires verified replacement before any credential or retirement operation", async () => {
    const f = fixture(); fs.writeFileSync(f.journal, "old");
    await expect(f.cleanupPendingTrustRotations(null)).rejects.toThrow("verified");
    expect(f.options.getInMemoryPassword).not.toHaveBeenCalled();
    expect(f.options.uninstallCert).not.toHaveBeenCalled();
    expect(fs.existsSync(f.journal)).toBe(true);
  });
  it("rejects unsafe retirement entries", async () => {
    const f = fixture(); fs.symlinkSync(f.source, f.journal);
    await expect(f.cleanupPendingTrustRotations(null, { replacementTrusted: true })).rejects.toThrow("Unsafe");
    expect(f.options.uninstallCert).not.toHaveBeenCalled();
  });
  it("uninstalls before CAS retirement and ignores unrelated names", async () => {
    const events = [];
    const f = fixture({ getInMemoryPassword: async (value) => { events.push(value); return "live"; },
      uninstallCert: async (password, file) => { expect(password).toBe("live"); expect(fs.existsSync(file)).toBe(true); events.push("uninstall"); },
      removeFileIfUnchanged: (...args) => { events.push("retire"); return removeFileIfUnchanged(...args); } });
    fs.writeFileSync(f.journal, "old"); const unrelated = path.join(f.dir, ".rootCA.previous.INVALID.crt"); fs.writeFileSync(unrelated, "keep");
    await f.cleanupPendingTrustRotations("supplied", { replacementTrusted: true });
    expect(events).toEqual(["supplied", "uninstall", "retire"]);
    expect(fs.existsSync(f.journal)).toBe(false); expect(fs.existsSync(unrelated)).toBe(true);
  });
  it("retains a replacement made during uninstall", async () => {
    const f = fixture({ uninstallCert: async () => {
      fs.renameSync(f.journal, f.journal + ".retired");
      fs.writeFileSync(f.journal, "foreign");
    } });
    fs.writeFileSync(f.journal, "old");
    await expect(f.cleanupPendingTrustRotations(null, { replacementTrusted: true })).rejects.toThrow("changed");
    expect(fs.readFileSync(f.journal, "utf8")).toBe("foreign");
  });
  it("retains the journal when uninstall fails", async () => {
    const f = fixture({ uninstallCert: async () => { throw new Error("uninstall failed"); } }); fs.writeFileSync(f.journal, "old");
    await expect(f.cleanupPendingTrustRotations(null, { replacementTrusted: true })).rejects.toThrow("uninstall failed");
    expect(fs.existsSync(f.journal)).toBe(true);
  });
});
