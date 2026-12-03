import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import os from "os";
import path from "path";

vi.mock("fs/promises", async (original) => {
  const actual = await original();
  return { ...actual, default: { ...actual.default,
    readFile: vi.fn(actual.default.readFile),
    realpath: vi.fn(actual.default.realpath),
    mkdir: vi.fn(),
  } };
});
vi.mock("@/lib/cliTools/readExistingConfig", async (original) => {
  const actual = await original();
  return { ...actual, assertWriterOwnsTarget: vi.fn(), writeConfigAtomic: vi.fn() };
});

import fs from "fs/promises";
import { assertWriterOwnsTarget, writeConfigAtomic } from "@/lib/cliTools/readExistingConfig";
import { createMultiFileSettingsRoute } from "@/lib/cliTools/multiFileSettingsRoute";

const realFs = (await vi.importActual("fs/promises")).default;
const failure = (code) => Object.assign(new Error("private failure"), { code });
let dir, first, second, adapter;
const entries = () => [
  { key: "first", value: { enabled: true } },
  { key: "second", value: { enabled: true }, bestEffort: true },
];
const untouched = () => {
  expect(fs.mkdir).not.toHaveBeenCalled();
  expect(writeConfigAtomic).not.toHaveBeenCalled();
};

beforeEach(async () => {
  vi.resetAllMocks();
  fs.readFile.mockImplementation(realFs.readFile);
  fs.realpath.mockImplementation(realFs.realpath);
  dir = await realFs.mkdtemp(path.join(os.tmpdir(), "multifile-settings-"));
  first = path.join(dir, "first.json");
  second = path.join(dir, "second.json");
  await realFs.writeFile(first, '{"nested":{"keep":[1,2]},"text":"a,}",}');
  await realFs.writeFile(second, "{}");
  adapter = createMultiFileSettingsRoute({ files: {
    first: { resolvePath: () => first },
    second: { resolvePath: () => second, createParent: false },
  } });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await realFs.rm(dir, { recursive: true, force: true });
});

describe("shared multi-file settings adapter", () => {
  it("preserves string commas and caller-retained nested fields in ordered writes", async () => {
    const value = await adapter.readFile("first");
    expect(value).toEqual({ nested: { keep: [1, 2] }, text: "a,}" });
    value.enabled = true;
    await adapter.writeFiles([{ key: "first", value }, entries()[1]]);
    expect(writeConfigAtomic.mock.calls).toEqual([
      [first, JSON.stringify(value, null, 2)], [second, JSON.stringify({ enabled: true }, null, 2)],
    ]);
    expect(fs.mkdir.mock.calls).toEqual([[dir, { recursive: true }]]);
    expect(assertWriterOwnsTarget.mock.invocationCallOrder.at(-1)).toBeLessThan(fs.mkdir.mock.invocationCallOrder[0]);
  });

  it.each(["{broken secret", "[]", "null", "42", '"text"'])("refuses invalid second config %s before mutations", async (raw) => {
    await realFs.writeFile(second, raw);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(adapter.writeFiles(entries())).rejects.toMatchObject({ code: "CLI_CONFIG_PARSE_ERROR" });
    expect(JSON.stringify(log.mock.calls)).not.toContain("broken secret");
    untouched();
  });

  it.each(["EACCES", "EIO", "ENOTDIR"])("does not treat read %s as missing or optional", async (code) => {
    const error = failure(code);
    fs.readFile.mockImplementation(async (file, ...args) => {
      if (file === second) throw error;
      return realFs.readFile(file, ...args);
    });
    await expect(adapter.readFile("second")).rejects.toBe(error);
    await expect(adapter.writeFiles(entries())).rejects.toBe(error);
    untouched();
  });

  it("returns null for ENOENT and permits creation after all preflight checks", async () => {
    await realFs.unlink(second);
    expect(await adapter.readFile("second")).toBeNull();
    await adapter.writeFiles(entries());
    expect(writeConfigAtomic).toHaveBeenLastCalledWith(second, JSON.stringify({ enabled: true }, null, 2));
  });

  it.each([false, true])("refuses foreign supplied or symlink target ownership (link=%s)", async (link) => {
    const target = path.join(dir, "foreign.json");
    await realFs.writeFile(target, "{}");
    if (link) {
      await realFs.unlink(second);
      await realFs.symlink(target, second);
    }
    const error = failure("CLI_CONFIG_FOREIGN_OWNER");
    assertWriterOwnsTarget.mockImplementation(async (file) => {
      if (file === (link ? target : second)) throw error;
    });
    await expect(adapter.writeFiles(entries())).rejects.toBe(error);
    untouched();
  });

  it.each(["EACCES", "ELOOP", "EIO"])("refuses realpath %s during preflight", async (code) => {
    const error = failure(code);
    fs.realpath.mockImplementation(async (file) => {
      if (file === second) throw error;
      return realFs.realpath(file);
    });
    await expect(adapter.writeFiles(entries())).rejects.toBe(error);
    untouched();
  });

  it("resolves paths anew on every operation", async () => {
    let current = first;
    const resolvePath = vi.fn(() => current);
    const dynamic = createMultiFileSettingsRoute({ files: { config: { resolvePath } } });
    expect(await dynamic.readFile("config")).toHaveProperty("text", "a,}");
    current = second;
    expect(await dynamic.readFile("config")).toEqual({});
    await dynamic.writeFiles([{ key: "config", value: {} }]);
    expect(resolvePath).toHaveBeenCalledTimes(3);
    expect(writeConfigAtomic).toHaveBeenCalledWith(second, "{}");
  });

  it.each(["unknown", "duplicate"])("rejects %s keys before filesystem work", async (kind) => {
    await expect(adapter.writeFiles(kind === "unknown" ? [...entries(), { key: "toString", value: {} }] : [...entries(), entries()[0]] )).rejects.toThrow();
    expect(fs.readFile).not.toHaveBeenCalled();
    untouched();
    await expect(adapter.readFile("missing")).rejects.toThrow();
  });

  it("preflights serialization failures before mutations", async () => {
    const circular = {};
    circular.self = circular;
    await expect(adapter.writeFiles([entries()[0], { key: "second", value: circular }])).rejects.toThrow();
    untouched();
  });

  it("continues after an optional ordinary write failure", async () => {
    writeConfigAtomic.mockRejectedValueOnce(failure("EROFS"));
    await adapter.writeFiles([{ ...entries()[1] }, entries()[0]]);
    expect(writeConfigAtomic.mock.calls.map(([file]) => file)).toEqual([second, first]);
  });

  it.each(["ENOENT", "ENOTDIR", "EISDIR"])("continues after optional late write-stage %s", async (code) => {
    writeConfigAtomic.mockRejectedValueOnce(failure(code));
    await adapter.writeFiles([{ ...entries()[1] }, entries()[0]]);
    expect(writeConfigAtomic.mock.calls.map(([file]) => file)).toEqual([second, first]);
  });

  it("tolerates a dangling optional symlink whose target folder disappears at write time", async () => {
    const missing = path.join(dir, "gone", "settings.json");
    await realFs.unlink(second);
    await realFs.symlink(missing, second);
    expect(await adapter.readFile("second")).toBeNull();
    writeConfigAtomic.mockImplementation(async (file) => {
      if (file === second) throw failure("ENOENT");
    });
    await adapter.writeFiles([entries()[0], entries()[1]]);
    expect(writeConfigAtomic.mock.calls.map(([file]) => file)).toEqual([first, second]);
    expect(fs.mkdir.mock.calls).toEqual([[dir, { recursive: true }]]);
  });

  it.each(["ENOENT", "ENOTDIR", "EISDIR"])("keeps optional mkdir %s best effort", async (code) => {
    fs.mkdir.mockRejectedValueOnce(failure(code));
    await adapter.writeFiles([{ ...entries()[0], bestEffort: true }, entries()[1]]);
    expect(writeConfigAtomic.mock.calls.map(([file]) => file)).toEqual([second]);
  });

  it.each(["ENOENT", "ENOTDIR", "EISDIR"])("preserves required write and mkdir %s", async (code) => {
    const error = failure(code);
    writeConfigAtomic.mockRejectedValueOnce(error);
    await expect(adapter.writeFiles(entries())).rejects.toBe(error);
    expect(writeConfigAtomic).toHaveBeenCalledTimes(1);
    const mkdirError = failure(code);
    fs.mkdir.mockRejectedValueOnce(mkdirError);
    await expect(adapter.writeFiles(entries())).rejects.toBe(mkdirError);
    expect(writeConfigAtomic).toHaveBeenCalledTimes(1);
  });

  it.each(["ENOTDIR", "EISDIR"])("still refuses optional preflight read %s before mutations", async (code) => {
    const error = failure(code);
    fs.readFile.mockImplementation(async (file, ...args) => {
      if (file === second) throw error;
      return realFs.readFile(file, ...args);
    });
    await expect(adapter.writeFiles([entries()[1], entries()[0]])).rejects.toBe(error);
    untouched();
  });

  it.each(["CLI_CONFIG_FOREIGN_OWNER", "CLI_CONFIG_PARSE_ERROR", "ELOOP", "UNEXPECTED"])("preserves optional write refusal %s", async (code) => {
    const error = failure(code);
    writeConfigAtomic.mockRejectedValueOnce(error);
    await expect(adapter.writeFiles([entries()[1], entries()[0]])).rejects.toBe(error);
    expect(writeConfigAtomic).toHaveBeenCalledTimes(1);
  });

  it("never swallows resolver failures, including ENOENT", async () => {
    const error = failure("ENOENT");
    const broken = createMultiFileSettingsRoute({ files: {
      first: { resolvePath: () => first },
      second: { resolvePath: () => { throw error; } },
    } });
    await expect(broken.readFile("second")).rejects.toBe(error);
    await expect(broken.writeFiles(entries())).rejects.toBe(error);
    untouched();
  });

  it("allows optional directory creation failures only at the write stage", async () => {
    fs.mkdir.mockRejectedValueOnce(failure("EACCES"));
    await adapter.writeFiles([{ ...entries()[0], bestEffort: true }, entries()[1]]);
    expect(writeConfigAtomic.mock.calls.map(([file]) => file)).toEqual([second]);
  });

  it.each([null, [], "text", new Date()])("refuses non-object supplied values", async (value) => {
    await expect(adapter.writeFiles([entries()[0], { key: "second", value }])).rejects.toThrow();
    untouched();
  });

  it("preserves the primary required write exception", async () => {
    const error = failure("ENOSPC");
    writeConfigAtomic.mockRejectedValueOnce(error);
    await expect(adapter.writeFiles(entries())).rejects.toBe(error);
    expect(writeConfigAtomic).toHaveBeenCalledTimes(1);
  });
});
