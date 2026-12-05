import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The core no longer imports the app data-dir module (#2255/#2314): every call
// below passes this callback explicitly, and the mock only supplies it.
const getDataDir = vi.hoisted(() => vi.fn(() => "/synthetic-data"));
vi.mock("../../src/lib/dataDir.js", () => ({ getDataDir }));

import { buildNativeTlsClientOptions } from "../../open-sse/services/tlsClientDownloadDir.js";

const PATH_ENV = "DURINDOOR_TLS_NATIVE_LIBRARY_PATH";
const METHOD_ENV = "DURINDOOR_INSTALL_METHOD";

let root;
const at = (name) => join(root, name);

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "tls-native-path-"));
  writeFileSync(at("lib.so"), "not a shared library");
  writeFileSync(at("unreadable.so"), "x");
  chmodSync(at("unreadable.so"), 0o000);
  mkdirSync(at("dir"));
  symlinkSync(at("lib.so"), at("link.so"));
  symlinkSync(at("dir"), at("dir-link"));
  symlinkSync(at("gone.so"), at("dangling.so"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(() => {
  getDataDir.mockClear();
  vi.stubEnv(PATH_ENV, undefined);
  vi.stubEnv(METHOD_ENV, undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("buildNativeTlsClientOptions", () => {
  it.each([undefined, "", "npm", "other"])("keeps the download dir for install method %j", (method) => {
    vi.stubEnv(METHOD_ENV, method);
    expect(buildNativeTlsClientOptions({ getDataDir })).toStrictEqual({
      runtimeMode: "native",
      downloadDir: join("/synthetic-data", "tls-client", "bin"),
    });
  });

  it.each(["lib.so", "link.so"])("uses %s exactly as given, without the data dir", (name) => {
    for (const method of [undefined, "npm", "nix"]) {
      vi.stubEnv(METHOD_ENV, method);
      vi.stubEnv(PATH_ENV, at(name));
      expect(buildNativeTlsClientOptions({ getDataDir })).toStrictEqual({ runtimeMode: "native", nativeLibraryPath: at(name) });
    }
    expect(getDataDir).not.toHaveBeenCalled();
  });

  it.each([
    ["empty", () => ""],
    ["relative", () => "lib.so"],
    ["missing", () => at("gone.so")],
    ["a dangling symlink", () => at("dangling.so")],
    ["a directory", () => at("dir")],
    ["a symlink to a directory", () => at("dir-link")],
    ["below a regular file", () => at("lib.so/child")],
    ["unreadable", () => at("unreadable.so")],
  ])("rejects a path that is %s", (_, value) => {
    vi.stubEnv(PATH_ENV, value());
    expect(() => buildNativeTlsClientOptions({ getDataDir })).toThrow(PATH_ENV);
    expect(getDataDir).not.toHaveBeenCalled();
  });

  it("requires the path under nix", () => {
    vi.stubEnv(METHOD_ENV, "nix");
    expect(() => buildNativeTlsClientOptions({ getDataDir })).toThrow(PATH_ENV);
    expect(getDataDir).not.toHaveBeenCalled();
  });

  it("makes the installed tls-client-node load only that file and fail without downloading", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv(PATH_ENV, at("lib.so"));
    const { TLSClient } = createRequire(new URL("../../package.json", import.meta.url))("tls-client-node");
    await expect(new TLSClient(buildNativeTlsClientOptions({ getDataDir })).start()).rejects.toThrow("Failed to load shared library");
    expect(fetch).not.toHaveBeenCalled();
  });
});
