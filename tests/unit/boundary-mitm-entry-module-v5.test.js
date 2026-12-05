import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { createServerEntrypointResolver } = require("../../src/mitm/serverEntrypoint.js");

const OUTSIDE = "Production MITM server entrypoint is outside the installed module directory";

let root;
let env;
let cwd;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mitm-entry-")));
  env = {};
  cwd = path.join(root, "work", "app");
  fs.mkdirSync(cwd, { recursive: true });
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const at = (...parts) => path.join(root, ...parts);

function file(...parts) {
  const target = at(...parts);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, "// fixture entrypoint\n");
  return target;
}

function link(target, ...parts) {
  const linkPath = at(...parts);
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  fs.symlinkSync(target, linkPath);
  return linkPath;
}

function resolver(overrides = {}) {
  return createServerEntrypointResolver({
    fs, path, managerDir: at("install"), env: () => env, cwd: () => cwd, ...overrides,
  });
}

describe("assertSafeServerEntrypoint", () => {
  it("returns the realpath of a regular file inside its trusted root", () => {
    const entry = file("install", "server.js");
    expect(resolver().assertSafeServerEntrypoint(entry, { trustedRoot: at("install") })).toBe(entry);
  });

  it("refuses a symlinked entrypoint even when its target is inside the root", () => {
    const target = file("install", "real.js");
    const alias = link(target, "install", "server.js");
    expect(() => resolver().assertSafeServerEntrypoint(alias, { trustedRoot: at("install") }))
      .toThrow(`Unsafe MITM server entrypoint: ${alias}`);
  });

  it("refuses a directory and propagates the lstat error for a missing path", () => {
    fs.mkdirSync(at("install", "server.js"), { recursive: true });
    const { assertSafeServerEntrypoint } = resolver();
    expect(() => assertSafeServerEntrypoint(at("install", "server.js"))).toThrow("Unsafe MITM server entrypoint");
    expect(() => assertSafeServerEntrypoint(at("absent.js"))).toThrow(expect.objectContaining({ code: "ENOENT" }));
  });

  it("refuses traversal and a sibling directory that shares the root's prefix", () => {
    file("install", "keep.js");
    file("outside.js");
    const prefixed = file("install-evil", "server.js");
    const { assertSafeServerEntrypoint } = resolver();
    const traversal = `${at("install")}${path.sep}..${path.sep}outside.js`;
    expect(() => assertSafeServerEntrypoint(traversal, { trustedRoot: at("install") })).toThrow(OUTSIDE);
    expect(() => assertSafeServerEntrypoint(prefixed, { trustedRoot: at("install") })).toThrow(OUTSIDE);
  });

  it("refuses a parent-directory symlink that escapes the trusted root", () => {
    file("elsewhere", "server.js");
    link(at("elsewhere"), "install", "mitm");
    expect(() => resolver().assertSafeServerEntrypoint(at("install", "mitm", "server.js"),
      { trustedRoot: at("install") })).toThrow(OUTSIDE);
  });

  it("compares realpaths when the trusted root is itself a symlink", () => {
    const entry = file("versions", "1", "server.js");
    const current = link(at("versions", "1"), "current");
    expect(resolver().assertSafeServerEntrypoint(path.join(current, "server.js"), { trustedRoot: current }))
      .toBe(entry);
  });
});

describe("resolveBundledServerPath override", () => {
  it("prefers MITM_SERVER_PATH over the packaged sibling outside production", () => {
    file("install", "server.js");
    env.MITM_SERVER_PATH = file("dev", "server.js");
    expect(resolver().resolveBundledServerPath()).toBe(env.MITM_SERVER_PATH);
  });

  it("ignores MITM_SERVER_PATH in production unless the caller allows it", () => {
    const sibling = file("install", "server.js");
    env.NODE_ENV = "production";
    env.MITM_SERVER_PATH = file("dev", "server.js");
    const { resolveBundledServerPath } = resolver();
    expect(resolveBundledServerPath()).toBe(sibling);
    expect(resolveBundledServerPath({ allowOverride: true })).toBe(env.MITM_SERVER_PATH);
  });

  it("lets the caller disable the override outside production", () => {
    const sibling = file("install", "server.js");
    env.MITM_SERVER_PATH = file("dev", "server.js");
    expect(resolver().resolveBundledServerPath({ allowOverride: false })).toBe(sibling);
  });

  it("refuses a symlinked or missing override instead of falling back", () => {
    file("install", "server.js");
    const { resolveBundledServerPath } = resolver();
    env.MITM_SERVER_PATH = link(file("dev", "real.js"), "dev", "server.js");
    expect(() => resolveBundledServerPath()).toThrow("Unsafe MITM server entrypoint");
    env.MITM_SERVER_PATH = at("dev", "absent.js");
    expect(() => resolveBundledServerPath()).toThrow(expect.objectContaining({ code: "ENOENT" }));
  });
});

describe("resolveBundledServerPath packaged layout", () => {
  beforeEach(() => { env.NODE_ENV = "production"; });

  it("prefers the manager sibling over the standalone root", () => {
    const sibling = file("install", "server.js");
    file("standalone", "src", "mitm", "server.js");
    env.DURINDOOR_STANDALONE_ROOT = at("standalone");
    expect(resolver().resolveBundledServerPath()).toBe(sibling);
  });

  it("refuses a symlinked sibling instead of falling back to the standalone root", () => {
    const alias = link(file("dev", "server.js"), "install", "server.js");
    file("standalone", "src", "mitm", "server.js");
    env.DURINDOOR_STANDALONE_ROOT = at("standalone");
    expect(() => resolver().resolveBundledServerPath()).toThrow(`Unsafe MITM server entrypoint: ${alias}`);
  });

  it("falls back to an absolute standalone root", () => {
    const entry = file("standalone", "src", "mitm", "server.js");
    env.DURINDOOR_STANDALONE_ROOT = at("standalone");
    expect(resolver().resolveBundledServerPath()).toBe(entry);
  });

  it("refuses a standalone entrypoint that escapes through a directory symlink", () => {
    file("elsewhere", "server.js");
    link(at("elsewhere"), "standalone", "src", "mitm");
    env.DURINDOOR_STANDALONE_ROOT = at("standalone");
    expect(() => resolver().resolveBundledServerPath()).toThrow(OUTSIDE);
  });

  it.each([
    ["unset", () => undefined],
    ["relative", () => path.relative(process.cwd(), at("standalone"))],
    ["without an entrypoint", () => at("empty")],
  ])("fails closed when the standalone root is %s, ignoring cwd fallbacks", (_label, standaloneRoot) => {
    file("standalone", "src", "mitm", "server.js");
    file("work", "app", "src", "mitm", "server.js");
    env.DURINDOOR_STANDALONE_ROOT = standaloneRoot();
    expect(() => resolver().resolveBundledServerPath())
      .toThrow(`Trusted packaged MITM server entrypoint is missing: ${at("install", "server.js")}`);
  });
});

describe("resolveBundledServerPath dev layout", () => {
  it("uses cwd before its parent and ignores the standalone root", () => {
    const fromCwd = file("work", "app", "src", "mitm", "server.js");
    file("work", "src", "mitm", "server.js");
    file("standalone", "src", "mitm", "server.js");
    env.DURINDOOR_STANDALONE_ROOT = at("standalone");
    expect(resolver().resolveBundledServerPath()).toBe(fromCwd);
  });

  it("falls back to the parent of cwd", () => {
    const fromParent = file("work", "src", "mitm", "server.js");
    expect(resolver().resolveBundledServerPath()).toBe(fromParent);
  });

  it("refuses a symlinked cwd candidate instead of trying the parent", () => {
    link(file("dev", "server.js"), "work", "app", "src", "mitm", "server.js");
    file("work", "src", "mitm", "server.js");
    expect(() => resolver().resolveBundledServerPath()).toThrow("Unsafe MITM server entrypoint");
  });

  it("names the working directory when nothing is found", () => {
    expect(() => resolver().resolveBundledServerPath())
      .toThrow(`MITM server entrypoint not found under ${cwd}`);
  });
});

describe("factory ports", () => {
  it("reads environment, working directory and manager directory at call time", () => {
    const first = file("work", "app", "src", "mitm", "server.js");
    const moved = file("moved", "src", "mitm", "server.js");
    const sibling = file("late", "server.js");
    const options = { fs, path, managerDir: at("install"), env: () => env, cwd: () => cwd };
    const { resolveBundledServerPath } = createServerEntrypointResolver(options);
    expect(resolveBundledServerPath()).toBe(first);
    cwd = at("moved");
    expect(resolveBundledServerPath()).toBe(moved);
    options.managerDir = at("late");
    expect(resolveBundledServerPath()).toBe(sibling);
    env = { NODE_ENV: "development", MITM_SERVER_PATH: first };
    expect(resolveBundledServerPath()).toBe(first);
  });
});
