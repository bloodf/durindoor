import { beforeEach, describe, expect, it, vi } from "vitest";
import path from "path";

vi.mock("fs/promises", () => ({ default: {
  readFile: vi.fn(), access: vi.fn(), realpath: vi.fn(), mkdir: vi.fn(),
} }));
vi.mock("child_process", () => ({ exec: vi.fn() }));
vi.mock("util", () => ({ promisify: () => vi.fn(async () => {}) }));
vi.mock("os", () => ({ default: { homedir: () => "/private/cline-test", platform: () => "linux" } }));
vi.mock("@/lib/cliTools/readExistingConfig", async (original) => ({
  ...await original(), assertWriterOwnsTarget: vi.fn(), writeConfigAtomic: vi.fn(),
}));

import fs from "fs/promises";
import { assertWriterOwnsTarget, writeConfigAtomic } from "@/lib/cliTools/readExistingConfig";
import { GET, POST, DELETE } from "@/app/api/cli-tools/cline-settings/route";

const statePath = path.join("/private/cline-test", ".cline/data/globalState.json");
const secretsPath = path.join("/private/cline-test", ".cline/data/secrets.json");
const failure = (code) => Object.assign(new Error("private failure"), { code });
let files;
const apply = (body = { baseUrl: "http://localhost:20128/v1", apiKey: "new-key", model: "model" }) => POST({ json: async () => body });
const untouched = () => {
  expect(fs.mkdir).not.toHaveBeenCalled();
  expect(writeConfigAtomic).not.toHaveBeenCalled();
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  files = new Map([
    [statePath, '{"nested":{"keep":[1,2]},"text":"a,}",}'],
    [secretsPath, '{"otherCredential":"keep","nested":{"keep":true}}'],
  ]);
  fs.readFile.mockImplementation(async (file) => {
    if (!files.has(file)) throw failure("ENOENT");
    return files.get(file);
  });
  fs.realpath.mockImplementation(async (file) => {
    if (!files.has(file)) throw failure("ENOENT");
    return file;
  });
  writeConfigAtomic.mockImplementation(async (file, content) => files.set(file, content));
});

describe("Cline multi-file settings compatibility", () => {
  it("applies, reports only public fields, and resets while retaining unrelated data", async () => {
    const result = await apply();
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ success: true, message: "Cline settings applied successfully!", globalStatePath: statePath });
    expect(writeConfigAtomic.mock.calls.map(([file]) => file)).toEqual([statePath, secretsPath]);
    expect(JSON.parse(files.get(statePath))).toEqual({ nested: { keep: [1, 2] }, text: "a,}", actModeApiProvider: "openai", planModeApiProvider: "openai", openAiBaseUrl: "http://localhost:20128", openAiModelId: "model", planModeOpenAiModelId: "model" });
    expect(JSON.parse(files.get(secretsPath))).toEqual({ otherCredential: "keep", nested: { keep: true }, openAiApiKey: "new-key" });
    expect(await (await GET()).json()).toEqual({ installed: true, settings: { actModeApiProvider: "openai", planModeApiProvider: "openai", openAiBaseUrl: "http://localhost:20128", openAiModelId: "model" }, has9Router: true, globalStatePath: statePath });
    expect(await (await DELETE()).json()).toEqual({ success: true, message: "DurinDoor settings removed from Cline" });
    expect(JSON.parse(files.get(statePath))).toEqual({ nested: { keep: [1, 2] }, text: "a,}", actModeApiProvider: "cline", planModeApiProvider: "cline" });
    expect(JSON.parse(files.get(secretsPath))).toEqual({ otherCredential: "keep", nested: { keep: true } });
  });

  it.each(["POST", "DELETE"])("%s refuses a malformed, unreadable, or foreign second file before mutations", async (method) => {
    const invoke = method === "POST" ? apply : DELETE;
    const original = new Map(files);
    for (const kind of ["malformed", "unreadable", "foreign"]) {
      files = new Map(original);
      fs.mkdir.mockClear();
      writeConfigAtomic.mockClear();
      assertWriterOwnsTarget.mockReset();
      files.set(secretsPath, kind === "malformed" ? "{secret broken" : "{}");
      fs.readFile.mockImplementation(async (file) => {
        if (file === secretsPath && kind === "unreadable") throw failure("EACCES");
        return files.get(file);
      });
      if (kind === "foreign") assertWriterOwnsTarget.mockImplementation(async (file) => {
        if (file === secretsPath) throw failure("CLI_CONFIG_FOREIGN_OWNER");
      });
      expect((await invoke()).status).toBe(kind === "unreadable" ? 500 : 409);
      untouched();
      expect(files.get(statePath)).toBe(original.get(statePath));
    }
  });

  it("creates missing files after preflight", async () => {
    files.clear();
    expect((await apply()).status).toBe(200);
    expect(writeConfigAtomic.mock.calls.map(([file]) => file)).toEqual([statePath, secretsPath]);
    expect(fs.mkdir).toHaveBeenCalledTimes(2);
    expect(assertWriterOwnsTarget.mock.invocationCallOrder.at(-1)).toBeLessThan(fs.mkdir.mock.invocationCallOrder[0]);
  });

  it("returns early on missing primary without reading broken secrets", async () => {
    files.delete(statePath);
    files.set(secretsPath, "broken");
    expect(await (await DELETE()).json()).toEqual({ success: true, message: "No settings file to reset" });
    expect(fs.readFile.mock.calls.map(([file]) => file)).toEqual([statePath]);
    untouched();
  });

  it("keeps non-openai state on reset but removes only the owned credential", async () => {
    files.set(statePath, JSON.stringify({ actModeApiProvider: "other", planModeApiProvider: "openai", openAiBaseUrl: "keep", openAiModelId: "keep", planModeOpenAiModelId: "keep" }));
    const original = files.get(statePath);
    expect((await DELETE()).status).toBe(200);
    expect(JSON.parse(files.get(statePath))).toEqual(JSON.parse(original));
    expect(JSON.parse(files.get(secretsPath))).toEqual({ otherCredential: "keep", nested: { keep: true } });
  });

  it("preserves required-field validation without filesystem mutation", async () => {
    const response = await apply({ baseUrl: "url" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "baseUrl, apiKey and model are required" });
    untouched();
  });
});
