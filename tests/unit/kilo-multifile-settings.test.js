import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import path from "path";

vi.mock("fs/promises", () => ({ default: {
  readFile: vi.fn(), access: vi.fn(), lstat: vi.fn(), realpath: vi.fn(),
  readlink: vi.fn(), mkdir: vi.fn(), writeFile: vi.fn(), copyFile: vi.fn(),
  chmod: vi.fn(), rename: vi.fn(), unlink: vi.fn(),
} }));
vi.mock("os", () => ({ default: { homedir: vi.fn(() => "/private/kilo-test"), platform: vi.fn(() => "linux") } }));
vi.mock("child_process", () => ({ exec: vi.fn() }));
import fs from "fs/promises";
import os from "os";
import { exec } from "child_process";
import { GET, POST, DELETE } from "@/app/api/cli-tools/kilo-settings/route";

const home = "/private/kilo-test";
const authPath = path.join(home, ".local/share/kilo/auth.json");
const vscodePath = path.join(home, ".config/Code/User/settings.json");
const failure = (code) => Object.assign(new Error("private failure"), { code });
let files;
const body = { baseUrl: "http://localhost:20128", apiKey: "new-secret", model: "test-model" };
const apply = (input = body) => POST({ json: async () => input });
const json = (file) => JSON.parse(files.get(file));
const untouched = () => {
  expect(fs.mkdir).not.toHaveBeenCalled();
  expect(fs.writeFile).not.toHaveBeenCalled();
  expect(fs.rename).not.toHaveBeenCalled();
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  os.homedir.mockReturnValue(home);
  os.platform.mockReturnValue("linux");
  files = new Map([
    [authPath, '{"other":{"apiKey":"kept-secret","text":"a,}"},"9router":{"baseURL":"http://9router"},}'],
    [vscodePath, '{"unrelated":{"token":"stored-secret","text":"a,}"},}'],
  ]);
  exec.mockImplementation((_command, _options, callback) => callback(null, "kilo", ""));
  fs.readFile.mockImplementation(async (file) => {
    if (!files.has(file)) throw failure("ENOENT");
    return files.get(file);
  });
  fs.access.mockResolvedValue();
  fs.lstat.mockResolvedValue({ uid: process.geteuid?.() });
  fs.realpath.mockImplementation(async (file) => file);
  fs.writeFile.mockImplementation(async (file, content) => { files.set(file, content); });
  fs.copyFile.mockImplementation(async (from, to) => {
    if (!files.has(from)) throw failure("ENOENT");
    files.set(to, files.get(from));
  });
  fs.rename.mockImplementation(async (from, to) => { files.set(to, files.get(from)); files.delete(from); });
});

afterEach(() => vi.restoreAllMocks());

describe("Kilo multi-file settings", () => {
  it("keeps GET fields and applies/resets only owned keys with secrets intact", async () => {
    expect(await (await GET()).json()).toEqual({ installed: true, settings: { auth: ["other", "9router"] }, has9Router: true, authPath });
    expect(await (await apply()).json()).toEqual({ success: true, message: "Kilo Code settings applied successfully!", authPath });
    expect(json(authPath)["openai-compatible"]).toEqual({ type: "api-key", apiKey: body.apiKey, baseUrl: `${body.baseUrl}/v1`, model: body.model });
    expect(json(authPath).other).toEqual({ apiKey: "kept-secret", text: "a,}" });
    expect(json(vscodePath)).toEqual({ unrelated: { token: "stored-secret", text: "a,}" }, "kilocode.customProvider": { name: "DurinDoor", baseURL: `${body.baseUrl}/v1`, apiKey: body.apiKey }, "kilocode.defaultModel": body.model });
    expect(fs.mkdir.mock.calls).toEqual([[path.dirname(authPath), { recursive: true }]]);
    const targets = fs.rename.mock.calls.map(([, target]) => target).filter(target => !target.endsWith(".bak"));
    expect(targets).toEqual([authPath, vscodePath]);
    expect(await (await DELETE()).json()).toEqual({ success: true, message: "DurinDoor settings removed from Kilo Code" });
    expect(json(authPath)).toEqual({ other: { apiKey: "kept-secret", text: "a,}" } });
    expect(json(vscodePath)).toEqual({ unrelated: { token: "stored-secret", text: "a,}" } });
  });

  it("does not duplicate /v1 and resolves paths live", async () => {
    os.homedir.mockReturnValue("/private/another-home");
    await apply({ ...body, baseUrl: `${body.baseUrl}/v1` });
    expect(JSON.parse(files.get("/private/another-home/.local/share/kilo/auth.json"))["openai-compatible"].baseUrl).toBe(`${body.baseUrl}/v1`);
  });

  it.each(["POST", "DELETE"])("%s refuses malformed, unreadable and foreign optional files before mutations", async (method) => {
    for (const kind of ["malformed", "unreadable", "foreign"]) {
      fs.mkdir.mockClear(); fs.writeFile.mockClear(); fs.rename.mockClear();
      files.set(vscodePath, kind === "malformed" ? "{broken-secret" : "{}");
      fs.readFile.mockImplementation(async (file) => {
        if (file === vscodePath && kind === "unreadable") throw failure("EACCES");
        if (!files.has(file)) throw failure("ENOENT");
        return files.get(file);
      });
      fs.lstat.mockImplementation(async (file) => ({ uid: file === vscodePath && kind === "foreign" ? process.geteuid() + 1 : process.geteuid() }));
      const response = await (method === "POST" ? apply() : DELETE());
      expect(response.status).toBe(kind === "unreadable" ? 500 : 409);
      untouched();
      expect(files.get(authPath)).toContain("kept-secret");
      expect(JSON.stringify(console.log.mock.calls)).not.toContain("broken-secret");
    }
  });

  it.each(["POST", "DELETE"])("%s tolerates ordinary optional write failures", async (method) => {
    fs.writeFile.mockImplementation(async (file, content) => {
      if (path.dirname(file) === path.dirname(vscodePath)) throw failure("EROFS");
      files.set(file, content);
    });
    expect((await (method === "POST" ? apply() : DELETE())).status).toBe(200);
    expect(fs.rename.mock.calls.some(([, target]) => target === authPath)).toBe(true);
  });

  it("POST tolerates a dangling VS Code settings symlink whose target folder is missing after auth is written", async () => {
    const missingTarget = "/private/kilo-missing/settings.json";
    files.delete(vscodePath);
    fs.realpath.mockImplementation(async (file) => {
      if (file === vscodePath || file === missingTarget) throw failure("ENOENT");
      return file;
    });
    fs.readlink.mockImplementation(async (file) => {
      if (file === vscodePath) return missingTarget;
      throw failure("ENOENT");
    });
    fs.writeFile.mockImplementation(async (file, content) => {
      if (path.dirname(file) === path.dirname(missingTarget)) throw failure("ENOENT");
      files.set(file, content);
    });
    const response = await apply();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, message: "Kilo Code settings applied successfully!", authPath });
    expect(json(authPath)["openai-compatible"].apiKey).toBe(body.apiKey);
    expect(json(authPath).other).toEqual({ apiKey: "kept-secret", text: "a,}" });
    expect(fs.writeFile.mock.calls.some(([file]) => path.dirname(file) === path.dirname(missingTarget))).toBe(true);
    expect(files.has(vscodePath) || files.has(missingTarget)).toBe(false);
    expect(fs.mkdir.mock.calls).toEqual([[path.dirname(authPath), { recursive: true }]]);
  });

  it.each([["POST", "ENOENT"], ["POST", "ENOTDIR"], ["POST", "EISDIR"], ["DELETE", "ENOENT"], ["DELETE", "ENOTDIR"], ["DELETE", "EISDIR"]])(
    "%s keeps late optional VS Code write %s best effort", async (method, code) => {
      fs.rename.mockImplementation(async (from, to) => {
        if (to === vscodePath) throw failure(code);
        files.set(to, files.get(from)); files.delete(from);
      });
      expect((await (method === "POST" ? apply() : DELETE())).status).toBe(200);
      expect(fs.rename.mock.calls.some(([, target]) => target === authPath)).toBe(true);
      expect(files.get(vscodePath)).toBe('{"unrelated":{"token":"stored-secret","text":"a,}"},}');
    });

  it.each(["ENOENT", "ENOTDIR", "EISDIR"])("POST fails when the primary auth write raises %s", async (code) => {
    fs.writeFile.mockImplementation(async (file, content) => {
      if (path.dirname(file) === path.dirname(authPath)) throw failure(code);
      files.set(file, content);
    });
    expect((await apply()).status).toBe(500);
    expect(files.get(authPath)).toBe('{"other":{"apiKey":"kept-secret","text":"a,}"},"9router":{"baseURL":"http://9router"},}');
    expect(fs.rename).not.toHaveBeenCalled();
    expect(files.get(vscodePath)).toBe('{"unrelated":{"token":"stored-secret","text":"a,}"},}');
  });

  it.each(["POST", "DELETE"])("%s refuses optional preflight ENOTDIR before mutations", async (method) => {
    fs.readFile.mockImplementation(async (file) => {
      if (file === vscodePath) throw failure("ENOTDIR");
      if (!files.has(file)) throw failure("ENOENT");
      return files.get(file);
    });
    expect((await (method === "POST" ? apply() : DELETE())).status).toBe(500);
    untouched();
    expect(files.get(authPath)).toContain("kept-secret");
  });

  it.each([["POST", "ELOOP", 500], ["DELETE", "ELOOP", 500], ["POST", "foreign", 409], ["DELETE", "foreign", 409]])(
    "%s retains optional write-stage %s refusal after preflight", async (method, kind, status) => {
      let realpathCalls = 0, lstatCalls = 0;
      fs.realpath.mockImplementation(async (file) => {
        if (file === vscodePath && kind === "ELOOP" && ++realpathCalls > 1) throw failure("ELOOP");
        return file;
      });
      fs.lstat.mockImplementation(async (file) => ({
        uid: file === vscodePath && kind === "foreign" && ++lstatCalls > 2 ? process.geteuid() + 1 : process.geteuid(),
      }));
      expect((await (method === "POST" ? apply() : DELETE())).status).toBe(status);
      expect(fs.rename.mock.calls.some(([, target]) => target === authPath)).toBe(true);
      expect(fs.rename.mock.calls.some(([, target]) => target === vscodePath)).toBe(false);
    });

  it.each(["POST", "DELETE"])("%s retains optional security write refusals", async (method) => {
    fs.writeFile.mockImplementation(async (file, content) => {
      if (path.dirname(file) === path.dirname(vscodePath)) throw failure("CLI_CONFIG_FOREIGN_OWNER");
      files.set(file, content);
    });
    expect((await (method === "POST" ? apply() : DELETE())).status).toBe(409);
  });

  it("reports malformed auth on GET and refuses apply before directory creation", async () => {
    files.set(authPath, "{broken-secret");
    expect((await GET()).status).toBe(409);
    expect((await apply()).status).toBe(409);
    untouched();
    expect(JSON.stringify(console.log.mock.calls)).not.toContain("broken-secret");
  });

  it("does not create VS Code directories for CLI-only installs", async () => {
    files.delete(vscodePath);
    fs.access.mockRejectedValue(failure("ENOENT"));
    expect((await apply()).status).toBe(200);
    expect(fs.mkdir.mock.calls).toEqual([[path.dirname(authPath), { recursive: true }]]);
    expect(files.has(vscodePath)).toBe(false);
  });

  it("returns early on reset without auth even if VS Code is malformed", async () => {
    files.delete(authPath);
    files.set(vscodePath, "{broken");
    expect(await (await DELETE()).json()).toEqual({ success: true, message: "No settings file to reset" });
    expect(fs.readFile.mock.calls.map(([file]) => file)).toEqual([authPath]);
    untouched();
  });

  it("preserves validation and not-installed responses", async () => {
    expect(await (await apply({})).json()).toEqual({ error: "baseUrl, apiKey and model are required" });
    untouched();
    exec.mockImplementation((_command, _options, callback) => callback(failure("ENOENT")));
    fs.access.mockRejectedValue(failure("ENOENT"));
    expect(await (await GET()).json()).toEqual({ installed: false, settings: null, message: "Kilo Code CLI is not installed" });
  });

  it("uses Windows PATH detection and auth-file fallback", async () => {
    os.platform.mockReturnValue("win32");
    exec.mockImplementation((_command, _options, callback) => callback(failure("ENOENT")));
    expect((await GET()).status).toBe(200);
    expect(exec.mock.calls[0][0]).toBe("where kilo");
    expect(exec.mock.calls[0][1]).toMatchObject({ windowsHide: true, env: { PATH: `${process.env.APPDATA}\\npm;${process.env.PATH}` } });
    expect(fs.access).toHaveBeenCalledWith(authPath);
  });
});
