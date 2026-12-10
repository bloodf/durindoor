import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { materializeStandaloneDependencies } from "../../scripts/build-app.mjs";
const { copyRecursive } = createRequire(import.meta.url)("../../cli/scripts/build-cli.js");

// Install through npm, not tar: pacote drops link entries that plain tar extracts.
function installPacked(packageDir, temp) {
  const env = { ...process.env, npm_config_cache: path.join(temp, "npm-cache") };
  const packed = JSON.parse(execFileSync("npm", ["pack", "--ignore-scripts", "--json"], {
    cwd: packageDir, encoding: "utf8", env,
  }));
  const installed = path.join(temp, "installed");
  fs.mkdirSync(installed);
  fs.writeFileSync(path.join(installed, "package.json"), JSON.stringify({ name: "consumer", version: "1.0.0" }));
  execFileSync("npm", ["install", "--ignore-scripts", "--offline", "--no-audit", "--no-fund", path.join(packageDir, packed[0].filename)], {
    cwd: installed, encoding: "utf8", env,
  });
  return path.join(installed, "node_modules", packed[0].name, "app");
}

function snapshot(root) {
  const result = {};
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      const key = path.relative(root, file);
      if (entry.isSymbolicLink()) result[key] = { link: fs.readlinkSync(file) };
      else if (entry.isDirectory()) {
        result[key] = { directory: true };
        visit(file);
      } else result[key] = fs.readFileSync(file).toString("base64");
    }
  };
  visit(root);
  return result;
}

describe("standalone dependency closure", () => {
  it("uses Dirent types for payload entries and stats only resolved symlink targets", () => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cli-payload-metadata-")));
    try {
      const source = path.join(temp, "source");
      const pkg = path.join(source, "node_modules", "payload");
      const nested = path.join(pkg, "nested");
      fs.mkdirSync(nested, { recursive: true, mode: 0o750 });
      fs.writeFileSync(path.join(pkg, "package.json"), '{"name":"payload"}');
      const binary = path.join(pkg, "binary");
      const plain = path.join(pkg, "plain.txt");
      const child = path.join(nested, "child.txt");
      fs.writeFileSync(binary, Buffer.from([0, 255, 1, 13, 10]));
      fs.chmodSync(binary, 0o751);
      fs.writeFileSync(plain, "plain\n");
      fs.writeFileSync(child, "nested\n");
      fs.chmodSync(child, 0o640);
      fs.symlinkSync("binary", path.join(pkg, "file-link"));
      fs.symlinkSync("nested", path.join(pkg, "directory-link"), "dir");
      const before = snapshot(source);
      const paths = [pkg, nested, binary, plain, child, path.join(pkg, "file-link"), path.join(pkg, "directory-link")];
      const modes = paths.map(file => fs.lstatSync(file).mode);
      const staged = path.join(temp, "staged");
      const stat = vi.spyOn(fs, "statSync");
      const realpath = vi.spyOn(fs, "realpathSync");
      let statQueries;
      let realpathQueries;
      try {
        copyRecursive(source, staged);
        statQueries = stat.mock.calls.map(([file]) => String(file)).filter(file => file.startsWith(pkg + path.sep));
        realpathQueries = realpath.mock.calls.map(([file]) => String(file));
      } finally {
        stat.mockRestore();
        realpath.mockRestore();
      }
      const output = path.join(staged, "node_modules", "payload");
      expect(fs.readFileSync(path.join(output, "binary"))).toEqual(Buffer.from([0, 255, 1, 13, 10]));
      expect(fs.readFileSync(path.join(output, "file-link"))).toEqual(fs.readFileSync(binary));
      expect(fs.readFileSync(path.join(output, "directory-link", "child.txt"), "utf8")).toBe("nested\n");
      expect(fs.readFileSync(path.join(output, "plain.txt"), "utf8")).toBe("plain\n");
      expect(fs.statSync(path.join(output, "binary")).mode & 0o777).toBe(0o751);
      expect(fs.statSync(path.join(output, "file-link")).mode & 0o777).toBe(0o751);
      expect(fs.statSync(path.join(output, "nested", "child.txt")).mode & 0o777).toBe(0o640);
      expect(fs.statSync(path.join(output, "nested")).mode & 0o777).toBe(0o777 & ~process.umask());
      expect(Object.values(snapshot(staged)).some(value => value && typeof value === "object" && "link" in value)).toBe(false);
      expect(fs.statSync(path.join(output, "binary")).nlink).toBe(1);
      expect(fs.statSync(path.join(output, "binary")).ino).not.toBe(fs.statSync(binary).ino);
      expect(snapshot(source)).toEqual(before);
      expect(paths.map(file => fs.lstatSync(file).mode)).toEqual(modes);
      expect(realpathQueries).toEqual(expect.arrayContaining(paths));
      // These are fs API calls, not a count of underlying kernel syscalls.
      expect(statQueries.sort()).toEqual([binary, nested].sort());
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it.each([
    // Darwin copyfile may classify a directory source as ENOTSUP; both reject it.
    ["file", process.platform === "darwin" ? ["EISDIR", "ENOTSUP"] : ["EISDIR"]],
    ["directory", ["ENOTDIR"]],
  ])("fails closed when a %s Dirent becomes stale", (kind, codes) => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cli-stale-dirent-")));
    try {
      const source = path.join(temp, "source");
      const pkg = path.join(source, "node_modules", "payload");
      fs.mkdirSync(pkg, { recursive: true });
      fs.writeFileSync(path.join(pkg, "package.json"), '{"name":"payload"}');
      const victim = path.join(pkg, "victim");
      if (kind === "file") fs.writeFileSync(victim, "original");
      else fs.mkdirSync(victim);
      const readDirectory = fs.readdirSync;
      let changed = false;
      const read = vi.spyOn(fs, "readdirSync").mockImplementation((dir, ...args) => {
        const entries = readDirectory(dir, ...args);
        if (String(dir) === pkg && !changed) {
          changed = true;
          fs.rmSync(victim, { recursive: true });
          if (kind === "file") {
            fs.mkdirSync(victim);
            fs.writeFileSync(path.join(victim, "replacement.txt"), "replacement must not be copied");
          }
          else fs.writeFileSync(victim, "replacement must not be copied");
        }
        return entries;
      });
      try {
        let failure;
        try { copyRecursive(source, path.join(temp, "staged")); }
        catch (error) { failure = error; }
        expect(failure).toBeDefined();
        expect(codes).toContain(failure?.code);
        const output = path.join(temp, "staged");
        expect(Object.values(snapshot(output))).not.toContain(
          Buffer.from("replacement must not be copied").toString("base64"),
        );
        expect(fs.existsSync(path.join(output, "node_modules", "payload", "victim", "replacement.txt"))).toBe(false);
      } finally {
        read.mockRestore();
      }
      expect(changed).toBe(true);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it.each(["external-file", "external-directory", "directory-cycle"])("rejects payload %s links", (kind) => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-payload-link-"));
    try {
      const source = path.join(temp, "source");
      const pkg = path.join(source, "node_modules", "payload");
      const outside = path.join(temp, "outside");
      fs.mkdirSync(pkg, { recursive: true });
      fs.mkdirSync(outside);
      fs.writeFileSync(path.join(pkg, "package.json"), '{"name":"payload"}');
      fs.writeFileSync(path.join(outside, "private.txt"), "must not ship");
      const target = kind === "directory-cycle" ? pkg : kind === "external-file" ? path.join(outside, "private.txt") : outside;
      fs.symlinkSync(target, path.join(pkg, "link"), kind === "external-file" ? "file" : "dir");
      const before = snapshot(source);
      const privateBefore = snapshot(outside);
      expect(() => copyRecursive(source, path.join(temp, "staged"))).toThrow(
        kind === "directory-cycle" ? "Runtime payload directory cycle" : "Copy link escapes its runtime bundle",
      );
      expect(snapshot(source)).toEqual(before);
      expect(snapshot(outside)).toEqual(privateBefore);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("keeps rejecting directory links outside a package payload", () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-top-level-link-"));
    try {
      const source = path.join(temp, "source");
      fs.mkdirSync(path.join(source, "nested"), { recursive: true });
      fs.symlinkSync("nested", path.join(source, "alias"), "dir");
      const before = snapshot(source);
      expect(() => copyRecursive(source, path.join(temp, "staged"))).toThrow("Runtime payload directory symlink is not supported");
      expect(snapshot(source)).toEqual(before);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("places sibling version conflicts before resolving their children", () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-sibling-versions-"));
    try {
      const source = path.join(temp, "source");
      const modules = path.join(source, "node_modules");
      const makePackage = (dir, name, version, code, dependencies = {}) => {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version, main: "index.js", dependencies }));
        fs.writeFileSync(path.join(dir, "index.js"), code);
      };
      makePackage(path.join(modules, "leaf"), "leaf", "1.0.0", 'module.exports = "root";');
      makePackage(path.join(modules, "reader"), "reader", "1.0.0", 'module.exports = "root-reader";');
      const consumer = path.join(modules, "consumer");
      makePackage(consumer, "consumer", "1.0.0", 'module.exports = require("reader");', { reader: "2", leaf: "2" });
      makePackage(path.join(consumer, "node_modules", "reader"), "reader", "2.0.0", 'module.exports = require("leaf");', { leaf: "2" });
      makePackage(path.join(consumer, "node_modules", "leaf"), "leaf", "2.0.0", 'module.exports = "nested";');
      const before = snapshot(source);
      const staged = path.join(temp, "staged");
      copyRecursive(source, staged);
      const require = createRequire(path.join(staged, "server.js"));
      expect(require("consumer")).toBe("nested");
      expect(require("reader")).toBe("root-reader");
      expect(require("leaf")).toBe("root");
      expect(fs.existsSync(path.join(staged, "node_modules", "consumer", "node_modules", "reader", "node_modules", "leaf"))).toBe(false);
      expect(snapshot(source)).toEqual(before);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it.each(["root", "package"])("materializes external %s links without changing the source pool", async (topology) => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "standalone-closure-")));
    try {
      const pool = path.join(temp, "pool", "node_modules");
      const source = path.join(temp, "source");
      const dist = path.join(source, ".next");
      const output = path.join(dist, "standalone");
      const modules = path.join(output, "node_modules");
      const makePackage = (dir, name, code, extra = {}) => {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, main: "index.js", ...extra }));
        fs.writeFileSync(path.join(dir, "index.js"), code);
      };
      makePackage(path.join(pool, "undici"), "undici", 'module.exports = require("dep") + require("./alias.js");', {
        dependencies: { dep: "1" }, optionalDependencies: { absent: "1" }, devDependencies: { unused: "1" },
      });
      fs.writeFileSync(path.join(pool, "undici", "value.js"), 'module.exports = ":linked";');
      fs.symlinkSync("value.js", path.join(pool, "undici", "alias.js"));
      makePackage(path.join(pool, "dep"), "dep", 'module.exports = require("leaf");', { dependencies: { leaf: "1" } });
      makePackage(path.join(pool, "leaf"), "leaf", 'module.exports = "hoisted";', { dependencies: { dep: "1" } });
      makePackage(path.join(pool, "unused"), "unused", 'throw new Error("dev dependency must not ship");');
      makePackage(path.join(pool, "traced"), "traced", 'module.exports = require("leaf");', { dependencies: { leaf: "2" } });
      makePackage(path.join(pool, "traced", "node_modules", "leaf"), "leaf", 'module.exports = "nested";');
      makePackage(path.join(pool, "second"), "second", 'module.exports = require("leaf");', { dependencies: { leaf: "2" } });
      fs.mkdirSync(path.join(pool, "second", "node_modules"));
      fs.symlinkSync(path.join(pool, "traced", "node_modules", "leaf"), path.join(pool, "second", "node_modules", "leaf"), "dir");
      fs.mkdirSync(output, { recursive: true });
      fs.symlinkSync(pool, path.join(source, "node_modules"), "dir");
      if (topology === "root") fs.symlinkSync(pool, modules, "dir");
      else {
        fs.mkdirSync(modules);
        fs.symlinkSync(path.join(pool, "undici"), path.join(modules, "undici"), "dir");
      }
      fs.writeFileSync(path.join(dist, "server.js.nft.json"), JSON.stringify({ files: [
        path.relative(dist, path.join(source, "node_modules")),
        path.relative(dist, path.join(pool, "traced", "index.js")),
        path.relative(dist, path.join(pool, "second", "index.js")),
      ] }));
      const before = snapshot(path.join(temp, "pool"));
      const sourceLink = fs.readlinkSync(path.join(source, "node_modules"));

      await materializeStandaloneDependencies(output, dist, source, ["undici", "leaf"]);

      expect(fs.lstatSync(modules).isSymbolicLink()).toBe(false);
      expect(snapshot(path.join(temp, "pool"))).toEqual(before);
      expect(fs.readlinkSync(path.join(source, "node_modules"))).toBe(sourceLink);
      expect(fs.realpathSync(path.join(source, "node_modules"))).toBe(pool);
      expect(fs.existsSync(path.join(modules, "unused"))).toBe(false);
      // npm pack omits symlinks, even when the standalone filesystem resolves.
      // Exercise the real pack and install boundary, with both input trees unavailable.
      const packageDir = path.join(temp, "cli-package");
      const staged = path.join(packageDir, "app");
      copyRecursive(output, staged);
      const stagedModules = path.join(staged, "node_modules");
      expect(fs.lstatSync(path.join(stagedModules, "leaf")).isSymbolicLink()).toBe(false);
      // Hard links never survive npm install, so conflict payloads must be real files.
      expect(fs.statSync(path.join(stagedModules, "traced", "node_modules", "leaf", "index.js")).nlink).toBe(1);
      expect(fs.statSync(path.join(stagedModules, "second", "node_modules", "leaf", "index.js")).nlink).toBe(1);
      expect(Object.values(snapshot(staged)).some(value => value && typeof value === "object" && "link" in value)).toBe(false);
      expect(snapshot(path.join(temp, "pool"))).toEqual(before);
      fs.writeFileSync(path.join(packageDir, "package.json"), JSON.stringify({
        name: "standalone-pack-regression", version: "1.0.0", files: ["app"],
      }));
      const installedApp = installPacked(packageDir, temp);
      const relocated = installedApp;
      fs.renameSync(staged, path.join(temp, "hidden-stage"));
      fs.renameSync(output, path.join(temp, "hidden-standalone"));
      fs.renameSync(path.join(temp, "pool"), path.join(temp, "hidden-pool"));
      const require = createRequire(path.join(relocated, "custom-server.js"));
      expect(require("undici")).toBe("hoisted:linked");
      expect(require("traced")).toBe("nested");
      expect(require("second")).toBe("nested");
      expect(require("leaf")).toBe("hoisted");
      expect(require.resolve("undici").startsWith(relocated + path.sep)).toBe(true);
      expect(require("dep")).toBe("hoisted");
      expect(fs.existsSync(path.join(relocated, "node_modules", "dep", "node_modules", "leaf"))).toBe(false);
      expect(fs.existsSync(path.join(relocated, "node_modules", "leaf", "node_modules", "dep"))).toBe(false);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }, 30_000);

  it("preserves overlapping nested-app and fallback packages through npm pack", () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "standalone-overlap-"));
    try {
      const standalone = path.join(temp, "standalone");
      const app = path.join(standalone, "project");
      const localModules = path.join(app, "node_modules");
      const fallbackModules = path.join(standalone, "node_modules");
      const makePackage = (dir, name, code, dependencies = {}) => {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, main: "index.js", dependencies }));
        fs.writeFileSync(path.join(dir, "index.js"), code);
      };
      makePackage(path.join(localModules, "leaf"), "leaf", 'module.exports = "local";');
      fs.symlinkSync("leaf", path.join(localModules, "alias"), "dir");
      makePackage(path.join(localModules, "local-consumer"), "local-consumer", 'module.exports = require("leaf");', { leaf: "1" });
      makePackage(path.join(fallbackModules, "leaf"), "leaf", 'module.exports = "fallback";');
      fs.symlinkSync("leaf", path.join(fallbackModules, "alias"), "dir");
      makePackage(path.join(fallbackModules, "fallback-consumer"), "fallback-consumer", 'module.exports = require("leaf");', { leaf: "2" });
      makePackage(path.join(fallbackModules, "second-consumer"), "second-consumer", 'module.exports = require("leaf");', { leaf: "2" });
      const before = snapshot(standalone);
      const packageDir = path.join(temp, "package");
      const staged = path.join(packageDir, "app");
      copyRecursive(app, staged, fs.realpathSync(standalone), fallbackModules);
      expect(snapshot(standalone)).toEqual(before);
      expect(Object.values(snapshot(staged)).some(value => value && typeof value === "object" && "link" in value)).toBe(false);
      fs.writeFileSync(path.join(packageDir, "package.json"), JSON.stringify({
        name: "standalone-overlap-regression", version: "1.0.0", files: ["app"],
      }));
      const installedApp = installPacked(packageDir, temp);
      fs.rmSync(standalone, { recursive: true });
      fs.rmSync(staged, { recursive: true });
      const require = createRequire(path.join(installedApp, "server.js"));
      expect(require("leaf")).toBe("local");
      expect(require("alias")).toBe("local");
      expect(require("local-consumer")).toBe("local");
      expect(require("fallback-consumer")).toBe("fallback");
      expect(require("second-consumer")).toBe("fallback");
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }, 30_000);

  it("isolates staged payloads from the source pool", () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-source-isolation-"));
    try {
      const source = path.join(temp, "source");
      const modules = path.join(source, "node_modules");
      const pkg = path.join(modules, "leaf");
      fs.mkdirSync(pkg, { recursive: true });
      fs.writeFileSync(path.join(pkg, "package.json"), '{"name":"leaf","main":"index.js"}');
      fs.writeFileSync(path.join(pkg, "index.js"), 'module.exports = "source";');
      fs.symlinkSync("leaf", path.join(modules, "alias"), "dir");
      const before = snapshot(source);
      const staged = path.join(temp, "staged");
      copyRecursive(source, staged);
      fs.writeFileSync(path.join(staged, "node_modules", "alias", "index.js"), 'module.exports = "staged";');
      expect(snapshot(source)).toEqual(before);
      const sourceRequire = createRequire(path.join(source, "server.js"));
      const stagedRequire = createRequire(path.join(staged, "server.js"));
      expect(sourceRequire("leaf")).toBe("source");
      expect(sourceRequire("alias")).toBe("source");
      // Conflict payloads are real copies, so editing an alias reaches neither source nor sibling.
      expect(stagedRequire("leaf")).toBe("source");
      expect(stagedRequire("alias")).toBe("staged");
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("copies each package before its nested dependencies so package modes match a serial copy", async () => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "standalone-order-")));
    try {
      const pool = path.join(temp, "pool", "node_modules");
      const source = path.join(temp, "source");
      const dist = path.join(source, ".next");
      const output = path.join(dist, "standalone");
      const makePackage = (dir, name, dependencies = {}) => {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, main: "index.js", dependencies }));
        fs.writeFileSync(path.join(dir, "index.js"), `module.exports = ${JSON.stringify(name)};`);
      };
      // Many roots exceed the copy concurrency; each nests a private child and
      // shares one hoisted leaf, which must become a relative link, not a copy.
      const roots = Array.from({ length: 20 }, (_, index) => `root${index}`);
      makePackage(path.join(pool, "leaf"), "leaf");
      for (const name of roots) {
        makePackage(path.join(pool, name), name, { child: "1", leaf: "1" });
        makePackage(path.join(pool, name, "node_modules", "child"), "child", { leaf: "1" });
        fs.chmodSync(path.join(pool, name), 0o751);
      }
      fs.mkdirSync(output, { recursive: true });
      fs.symlinkSync(pool, path.join(source, "node_modules"), "dir");

      await materializeStandaloneDependencies(output, dist, source, ["leaf", ...roots]);

      const modules = path.join(output, "node_modules");
      expect(fs.lstatSync(path.join(modules, "leaf")).isDirectory()).toBe(true);
      for (const name of roots) {
        expect(fs.statSync(path.join(modules, name)).mode & 0o777).toBe(0o751);
        expect(fs.readlinkSync(path.join(modules, name, "node_modules", "leaf"))).toBe(path.join("..", "..", "leaf"));
        const child = path.join(modules, name, "node_modules", "child");
        expect(fs.lstatSync(child).isDirectory()).toBe(true);
        expect(fs.readlinkSync(path.join(child, "node_modules", "leaf"))).toBe(path.join("..", "..", "..", "..", "leaf"));
      }
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it.each(["absolute", "relative"])("rejects %s package links escaping into the shared pool", async (kind) => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "standalone-unsafe-link-"));
    try {
      const source = path.join(temp, "source");
      const pool = path.join(temp, "pool", "node_modules");
      const pkg = path.join(pool, "undici");
      const dist = path.join(source, ".next");
      const output = path.join(dist, "standalone");
      fs.mkdirSync(pkg, { recursive: true });
      fs.mkdirSync(output, { recursive: true });
      fs.writeFileSync(path.join(pkg, "package.json"), '{"name":"undici","main":"index.js"}');
      fs.writeFileSync(path.join(pool, "private.txt"), "must not ship");
      fs.symlinkSync(kind === "absolute" ? path.join(pool, "private.txt") : "../private.txt", path.join(pkg, "index.js"));
      fs.symlinkSync(pool, path.join(source, "node_modules"), "dir");
      fs.symlinkSync(pool, path.join(output, "node_modules"), "dir");
      const before = snapshot(path.join(temp, "pool"));

      await expect(materializeStandaloneDependencies(output, dist, source, ["undici"]))
        .rejects.toThrow("Package link escapes its runtime package");
      expect(snapshot(path.join(temp, "pool"))).toEqual(before);
      expect(fs.readlinkSync(path.join(source, "node_modules"))).toBe(pool);
      expect(fs.existsSync(path.join(output, "node_modules", "undici", "index.js"))).toBe(false);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
  it("rejects CLI copy links to an external shared dependency pool", () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-unsafe-link-"));
    try {
      const source = path.join(temp, "standalone");
      const pool = path.join(temp, "pool");
      fs.mkdirSync(source);
      fs.mkdirSync(pool);
      fs.writeFileSync(path.join(pool, "private.txt"), "must not ship");
      fs.symlinkSync(pool, path.join(source, "node_modules"), "dir");
      const before = snapshot(pool);
      expect(() => copyRecursive(source, path.join(temp, "cli-app")))
        .toThrow("Copy link escapes its runtime bundle");
      expect(snapshot(pool)).toEqual(before);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("excludes build-time optionalDependencies and optional peerDependencies while keeping native/optional runtime packages", async () => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "standalone-optional-prune-")));
    try {
      const source = path.join(temp, "source");
      const pool = path.join(source, "node_modules");
      const dist = path.join(source, ".next");
      const output = path.join(dist, "standalone");
      const makePkg = (name, extra = {}) => {
        const dir = path.join(pool, name);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, main: "index.js", ...extra }));
        fs.writeFileSync(path.join(dir, "index.js"), `module.exports = ${JSON.stringify(name)};`);
      };
      makePkg("undici", {
        dependencies: { "req-dep": "1" },
        optionalDependencies: { "@next/swc-linux-x64-gnu": "1", sharp: "1", "@img/sharp-linux-x64": "1", "detect-libc": "1", "@babel/core": "1" },
        peerDependencies: { "req-peer": "1", "opt-peer": "1" },
        peerDependenciesMeta: { "opt-peer": { optional: true }, "req-peer": { optional: false } },
      });
      makePkg("req-dep");
      makePkg("req-peer");
      makePkg("opt-peer");
      makePkg("@next/swc-linux-x64-gnu");
      makePkg("sharp");
      makePkg("@img/sharp-linux-x64");
      makePkg("detect-libc");
      makePkg("@babel/core");
      makePkg("better-sqlite3");
      makePkg("wreq-js");
      fs.mkdirSync(output, { recursive: true });
      fs.writeFileSync(path.join(dist, "server.js.nft.json"), JSON.stringify({
        files: [path.relative(dist, path.join(pool, "@next", "swc-linux-x64-gnu", "index.js"))],
      }));

      await materializeStandaloneDependencies(output, dist, source, ["undici", "better-sqlite3", "wreq-js", "sharp"]);

      const modules = path.join(output, "node_modules");
      expect(fs.existsSync(path.join(modules, "undici", "index.js"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "undici", "node_modules", "req-dep", "index.js"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "undici", "node_modules", "req-peer", "index.js"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "better-sqlite3", "index.js"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "wreq-js", "index.js"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "undici", "node_modules", "opt-peer"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "opt-peer"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "undici", "node_modules", "@next", "swc-linux-x64-gnu"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "@next", "swc-linux-x64-gnu"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "undici", "node_modules", "sharp"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "sharp"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "undici", "node_modules", "@img"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "@img"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "undici", "node_modules", "detect-libc"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "detect-libc"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "undici", "node_modules", "@babel"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "@babel"))).toBe(false);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("prunes maps, declarations, markdown and package-specific bloat while preserving legal notices and runtime assets", async () => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "standalone-file-prune-")));
    try {
      const source = path.join(temp, "source");
      const pool = path.join(source, "node_modules");
      const dist = path.join(source, ".next");
      const output = path.join(dist, "standalone");
      const writeFiles = (pkgName, files) => {
        const pkgDir = path.join(pool, pkgName);
        fs.mkdirSync(pkgDir, { recursive: true });
        fs.writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify({ name: pkgName }));
        for (const [rel, body] of Object.entries(files)) {
          const target = path.join(pkgDir, rel);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, body);
        }
      };
      writeFiles("sql.js", {
        "LICENSE": "MIT",
        "README.md": "# docs",
        "dist/sql-wasm.js": "// wasm js",
        "dist/sql-wasm.wasm": "wasm",
        "dist/sql-asm.js": "// asm",
        "dist/sql-asm-debug.js": "// debug",
        "dist/sql-wasm-debug.js": "// wasm debug",
      });
      writeFiles("tls-client-node", {
        "LICENSE.md": "Apache-2.0",
        "NOTICE.txt": "notice",
        "dist/index.js": "// tls",
        "dist/index.js.map": "map",
        "dist/index.d.ts": "types",
        "dist/index.d.mts": "types",
        "dist/index.d.cts": "types",
        "CHANGELOG.markdown": "notes",
        "bin/tls-client.so": "host-so",
      });
      writeFiles("react-dom", {
        "cjs/react-dom.production.js": "// prod",
        "cjs/react-dom.development.js": "// dev",
        "cjs/react-dom.profiling.js": "// prof",
      });
      writeFiles("gpt-tokenizer", {
        "esm/index.js": "// esm",
        "dist/bundle.js": "// dist",
        "src/index.ts": "// src",
      });
      writeFiles("pxpipe-proxy", {
        "dist/core/library.js": "// library",
        "dist/node.js": "// node server",
      });
      writeFiles("koffi", {
        "index.js": "// koffi",
        "src/koffi.cc": "// src",
        "vendor/libffi.c": "// vendor",
        "doc/manual.md": "# doc",
        "build/koffi/linux_x64/koffi.node": "linux",
        "build/koffi/darwin_arm64/koffi.node": "darwin",
        "build/koffi/freebsd_x64/koffi.node": "freebsd",
      });
      fs.mkdirSync(output, { recursive: true });

      await materializeStandaloneDependencies(output, dist, source, [
        "sql.js", "tls-client-node", "react-dom", "gpt-tokenizer", "pxpipe-proxy", "koffi",
      ]);

      const modules = path.join(output, "node_modules");
      expect(fs.existsSync(path.join(modules, "sql.js", "LICENSE"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "sql.js", "README.md"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "sql.js", "dist", "sql-wasm.js"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "sql.js", "dist", "sql-wasm.wasm"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "sql.js", "dist", "sql-asm.js"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "sql.js", "dist", "sql-asm-debug.js"))).toBe(false);

      expect(fs.existsSync(path.join(modules, "tls-client-node", "LICENSE.md"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "tls-client-node", "NOTICE.txt"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "tls-client-node", "dist", "index.js"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "tls-client-node", "dist", "index.js.map"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "tls-client-node", "dist", "index.d.ts"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "tls-client-node", "dist", "index.d.mts"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "tls-client-node", "dist", "index.d.cts"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "tls-client-node", "CHANGELOG.markdown"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "tls-client-node", "bin"))).toBe(false);

      expect(fs.existsSync(path.join(modules, "react-dom", "cjs", "react-dom.production.js"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "react-dom", "cjs", "react-dom.development.js"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "react-dom", "cjs", "react-dom.profiling.js"))).toBe(false);

      expect(fs.existsSync(path.join(modules, "gpt-tokenizer", "esm", "index.js"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "gpt-tokenizer", "dist"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "gpt-tokenizer", "src"))).toBe(false);

      expect(fs.existsSync(path.join(modules, "pxpipe-proxy", "dist", "core", "library.js"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "pxpipe-proxy", "dist", "node.js"))).toBe(false);

      expect(fs.existsSync(path.join(modules, "koffi", "index.js"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "koffi", "src"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "koffi", "vendor"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "koffi", "doc"))).toBe(false);
      expect(fs.existsSync(path.join(modules, "koffi", "build", "koffi", "linux_x64", "koffi.node"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "koffi", "build", "koffi", "darwin_arm64", "koffi.node"))).toBe(true);
      expect(fs.existsSync(path.join(modules, "koffi", "build", "koffi", "freebsd_x64"))).toBe(false);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("materializes next at file granularity from .nft.json traces and falls back when empty", async () => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "standalone-next-nft-")));
    try {
      const setupFixture = (name, withTraces, escapingTrace = false) => {
        const base = path.join(temp, name);
        const source = path.join(base, "source");
        const nextPkg = path.join(source, "node_modules", "next");
        const dist = path.join(source, ".next");
        const output = path.join(dist, "standalone");
        fs.mkdirSync(path.join(nextPkg, "dist", "bin"), { recursive: true });
        fs.mkdirSync(path.join(nextPkg, "dist", "server"), { recursive: true });
        fs.mkdirSync(output, { recursive: true });
        fs.writeFileSync(path.join(nextPkg, "package.json"), JSON.stringify({ name: "next", version: "16.4.5" }));
        fs.writeFileSync(path.join(nextPkg, "LICENSE"), "MIT");
        fs.writeFileSync(path.join(nextPkg, "README.md"), "# next");
        fs.writeFileSync(path.join(nextPkg, "dist", "bin", "next"), "#!/usr/bin/env node\n");
        fs.chmodSync(path.join(nextPkg, "dist", "bin", "next"), 0o751);
        fs.writeFileSync(path.join(nextPkg, "dist", "server", "used.js"), "// used");
        fs.writeFileSync(path.join(nextPkg, "dist", "server", "used.js.map"), "map");
        fs.writeFileSync(path.join(nextPkg, "dist", "server", "used.d.ts"), "types");
        fs.writeFileSync(path.join(nextPkg, "dist", "server", "unused.js"), "// unused");
        if (escapingTrace) {
          const outside = path.join(base, "secret.txt");
          fs.writeFileSync(outside, "secret");
          fs.symlinkSync(outside, path.join(nextPkg, "dist", "server", "escape.js"));
        }
        if (withTraces) {
          const files = [
            path.relative(dist, path.join(nextPkg, "dist", "bin", "next")),
            path.relative(dist, path.join(nextPkg, "dist", "server", "used.js")),
            path.relative(dist, path.join(nextPkg, "dist", "server", "used.js.map")),
            path.relative(dist, path.join(nextPkg, "dist", "server", "used.d.ts")),
          ];
          if (escapingTrace) files.push(path.relative(dist, path.join(nextPkg, "dist", "server", "escape.js")));
          fs.writeFileSync(path.join(dist, "server.js.nft.json"), JSON.stringify({ files }));
        }
        return { source, dist, output };
      };

      const traced = setupFixture("traced", true);
      await materializeStandaloneDependencies(traced.output, traced.dist, traced.source, ["next"]);
      const tracedNext = path.join(traced.output, "node_modules", "next");
      expect(fs.existsSync(path.join(tracedNext, "package.json"))).toBe(true);
      expect(fs.existsSync(path.join(tracedNext, "LICENSE"))).toBe(true);
      expect(fs.existsSync(path.join(tracedNext, "README.md"))).toBe(false);
      expect(fs.existsSync(path.join(tracedNext, "dist", "bin", "next"))).toBe(true);
      expect(fs.statSync(path.join(tracedNext, "dist", "bin", "next")).mode & 0o777).toBe(0o751);
      expect(fs.existsSync(path.join(tracedNext, "dist", "server", "used.js"))).toBe(true);
      expect(fs.existsSync(path.join(tracedNext, "dist", "server", "used.js.map"))).toBe(false);
      expect(fs.existsSync(path.join(tracedNext, "dist", "server", "used.d.ts"))).toBe(false);
      expect(fs.existsSync(path.join(tracedNext, "dist", "server", "unused.js"))).toBe(false);

      const fallback = setupFixture("fallback", false);
      await materializeStandaloneDependencies(fallback.output, fallback.dist, fallback.source, ["next"]);
      const fallbackNext = path.join(fallback.output, "node_modules", "next");
      expect(fs.existsSync(path.join(fallbackNext, "dist", "bin", "next"))).toBe(true);
      expect(fs.existsSync(path.join(fallbackNext, "dist", "server", "unused.js"))).toBe(true);
      expect(fs.existsSync(path.join(fallbackNext, "dist", "server", "used.js.map"))).toBe(false);

      const escaping = setupFixture("escaping", true, true);
      await expect(materializeStandaloneDependencies(escaping.output, escaping.dist, escaping.source, ["next"]))
        .rejects.toThrow("Package link escapes its runtime package");
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("copyRecursive excludes better-sqlite3, wreq-js, @next/swc-* and optional peers without hoisting their transitive deps", () => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cli-exclude-transitive-")));
    try {
      const bundle = path.join(temp, "bundle");
      const app = path.join(bundle, "app");
      const appModules = path.join(app, "node_modules");
      const sharedModules = path.join(bundle, "node_modules");
      const makePkg = (dir, name, extra = {}) => {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, main: "index.js", ...extra }));
        fs.writeFileSync(path.join(dir, "index.js"), `module.exports = ${JSON.stringify(name)};`);
      };
      makePkg(path.join(appModules, "consumer"), "consumer", {
        dependencies: { "@next/env": "1" },
        optionalDependencies: { "better-sqlite3": "1", "wreq-js": "1", "@next/swc-linux-x64-gnu": "1" },
        peerDependencies: { "req-peer": "1", "opt-peer": "1" },
        peerDependenciesMeta: { "opt-peer": { optional: true } },
      });
      makePkg(path.join(appModules, "@next", "env"), "@next/env");
      makePkg(path.join(appModules, "@next", "swc-linux-x64-gnu"), "@next/swc-linux-x64-gnu", {
        dependencies: { "swc-only-dep": "1" },
      });
      makePkg(path.join(appModules, "@next", "swc-linux-x64-gnu", "node_modules", "swc-only-dep"), "swc-only-dep");
      makePkg(path.join(appModules, "better-sqlite3"), "better-sqlite3", {
        dependencies: { bindings: "1" },
      });
      makePkg(path.join(appModules, "better-sqlite3", "node_modules", "bindings"), "bindings");
      makePkg(path.join(appModules, "wreq-js"), "wreq-js", {
        dependencies: { "@wreq-js/linux-x64": "1" },
      });
      makePkg(path.join(appModules, "wreq-js", "node_modules", "@wreq-js", "linux-x64"), "@wreq-js/linux-x64");
      makePkg(path.join(sharedModules, "req-peer"), "req-peer");
      makePkg(path.join(sharedModules, "opt-peer"), "opt-peer", {
        dependencies: { "opt-peer-dep": "1" },
      });
      makePkg(path.join(sharedModules, "opt-peer-dep"), "opt-peer-dep");

      const staged = path.join(temp, "staged");
      copyRecursive(app, staged, fs.realpathSync(bundle));

      const stagedModules = path.join(staged, "node_modules");
      expect(fs.existsSync(path.join(stagedModules, "consumer", "index.js"))).toBe(true);
      expect(fs.existsSync(path.join(stagedModules, "@next", "env", "index.js"))).toBe(true);
      expect(fs.existsSync(path.join(stagedModules, "req-peer", "index.js"))).toBe(true);
      expect(fs.existsSync(path.join(stagedModules, "better-sqlite3"))).toBe(false);
      expect(fs.existsSync(path.join(stagedModules, "bindings"))).toBe(false);
      expect(fs.existsSync(path.join(stagedModules, "wreq-js"))).toBe(false);
      expect(fs.existsSync(path.join(stagedModules, "@wreq-js"))).toBe(false);
      expect(fs.existsSync(path.join(stagedModules, "@next", "swc-linux-x64-gnu"))).toBe(false);
      expect(fs.existsSync(path.join(stagedModules, "swc-only-dep"))).toBe(false);
      expect(fs.existsSync(path.join(stagedModules, "opt-peer"))).toBe(false);
      expect(fs.existsSync(path.join(stagedModules, "opt-peer-dep"))).toBe(false);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
});
