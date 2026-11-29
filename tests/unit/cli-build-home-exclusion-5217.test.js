import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { copyRecursive } = require("../../cli/scripts/build-cli.js");
const { scrubBuildHomeTraces, assertNoBuildHomeArtifacts } = require("../../cli/scripts/buildHomeArtifacts.js");
const { resolveCliAppDir } = require("../../cli/scripts/cliBuildPaths.js");
const roots = [];

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-home-5217-"));
  roots.push(root);
  return root;
}
function write(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

describe("CLI build HOME artifacts", () => {
  it("excludes nested private trees and scrubs both trace separator forms in the staged app", () => {
    const root = fixture();
    const source = path.join(root, "standalone");
    const target = resolveCliAppDir(root, {});
    for (const name of ["jwt-secret", "machine-id", "data.sqlite", "data.sqlite-wal"]) {
      write(path.join(source, "nested", ".build-home", ".9router", name), "synthetic");
    }
    write(path.join(source, "home", "keep.txt"), "keep");
    write(path.join(source, "nested", ".build-home-other", "keep.txt"), "keep too");
    const trace = { version: 1, metadata: { keep: true }, files: ["../home/keep.txt", "nested/.build-home/.9router/jwt-secret", "nested\\.build-home\\.9router\\data.sqlite-wal", "nested/.build-home-other/keep.txt"] };
    write(path.join(source, "nested", "server.nft.json"), JSON.stringify(trace));
    const untouched = '{ "version": 2, "files": ["home/keep.txt"], "extra": 3 }';
    write(path.join(source, "other.nft.json"), untouched);
    copyRecursive(source, target);
    expect(fs.existsSync(path.join(target, "nested", ".build-home"))).toBe(false);
    expect(fs.readFileSync(path.join(target, "home", "keep.txt"), "utf8")).toBe("keep");
    expect(fs.existsSync(path.join(target, "nested", ".build-home-other", "keep.txt"))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(target, "nested", "server.nft.json"), "utf8")).files).toHaveLength(4);
    scrubBuildHomeTraces(target);
    expect(JSON.parse(fs.readFileSync(path.join(target, "nested", "server.nft.json"), "utf8"))).toEqual({ ...trace, files: [trace.files[0], trace.files[3]] });
    expect(fs.readFileSync(path.join(target, "other.nft.json"), "utf8")).toBe(untouched);
    expect(() => assertNoBuildHomeArtifacts(target)).not.toThrow();
  });

  it("fails closed on malformed traces and stray private artifacts", () => {
    const root = fixture();
    const trace = path.join(root, "bad.nft.json");
    for (const invalid of ["{", "null", '{"files":[7]}', '{"version":1}']) {
      write(trace, invalid);
      expect(() => scrubBuildHomeTraces(root)).toThrow();
      expect(() => assertNoBuildHomeArtifacts(root)).toThrow();
    }
    write(trace, JSON.stringify({ files: ["x\\.build-home\\machine-id"] }));
    expect(() => assertNoBuildHomeArtifacts(root)).toThrow(/trace reference/);
    scrubBuildHomeTraces(root);
    write(path.join(root, "deep", ".build-home", "data.sqlite"), "synthetic");
    expect(() => assertNoBuildHomeArtifacts(root)).toThrow(/Build HOME artifact/);
  });
});
