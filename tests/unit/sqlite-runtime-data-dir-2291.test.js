/**
 * Refs #2291: the CLI SQLite runtime (cli/hooks/sqliteRuntime.js) must resolve
 * its data directory through the shared resolver (cli/src/cli/appDataDir.js),
 * not through a private copy. A relative DATA_DIR therefore resolves against
 * cwd and the platform default matches the server contract
 * (src/lib/updater/dataDir.cjs) instead of diverging from it.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { getRuntimeDir } = require("../../cli/hooks/sqliteRuntime.js");
const { getAppDataDir } = require("../../cli/src/cli/appDataDir.js");

describe("CLI SQLite runtime data directory (#2291)", () => {
  let tempRoot;
  let tempHome;
  let tempCwd;
  let previousDataDir;

  beforeEach(() => {
    previousDataDir = process.env.DATA_DIR;
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-sqlite-datadir-"));
    tempHome = path.join(tempRoot, "home");
    tempCwd = path.join(tempRoot, "cwd");
    fs.mkdirSync(tempHome);
    fs.mkdirSync(tempCwd);
    vi.spyOn(os, "homedir").mockReturnValue(tempHome);
    vi.spyOn(process, "cwd").mockReturnValue(tempCwd);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it("keeps the runtime dir inside an absolute DATA_DIR", () => {
    const dataDir = path.join(tempRoot, "absolute-data");
    process.env.DATA_DIR = dataDir;

    expect(getRuntimeDir()).toBe(path.join(dataDir, "runtime"));
    expect(getRuntimeDir()).toBe(path.join(getAppDataDir(), "runtime"));
  });

  it("resolves a relative DATA_DIR against cwd like the shared resolver", () => {
    process.env.DATA_DIR = "relative-data";

    const expected = path.join(tempCwd, "relative-data");
    expect(getAppDataDir()).toBe(expected);
    expect(getRuntimeDir()).toBe(path.join(expected, "runtime"));
  });

  it("falls back to the shared default when DATA_DIR is unset", () => {
    delete process.env.DATA_DIR;

    expect(getAppDataDir()).toBe(path.join(tempHome, ".9router"));
    expect(getRuntimeDir()).toBe(path.join(tempHome, ".9router", "runtime"));
  });

  it("delegates to the shared resolver instead of keeping a private fallback", () => {
    const source = fs.readFileSync(new URL("../../cli/hooks/sqliteRuntime.js", import.meta.url), "utf8");
    expect(source).toContain('require("../src/cli/appDataDir")');
    expect(source).not.toContain("APPDATA");
  });
});
