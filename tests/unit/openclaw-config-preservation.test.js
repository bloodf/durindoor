// Actual openclaw-settings route, with fs, os, exec, and the config writer
// replaced before the route module loads. Nothing here touches a real home
// directory, config file, credential, CLI, database, network, or service.
//
// Apply and Reset must accept trailing commas, leave string literals that
// contain comma-braces intact, and refuse an unreadable, malformed, or
// non-object existing config before any directory or file write. A missing
// file is still created. Stored apiKey values stay when the request omits one.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import path from "path";

const HOME = "/inert/home";
const SETTINGS = path.join(HOME, ".openclaw", "openclaw.json");
const MAIN_AGENT = "/inert/agents/main";
const OTHER_AGENT = "/inert/agents/other";
const MAIN_MODELS = path.join(MAIN_AGENT, "models.json");
const OTHER_MODELS = path.join(OTHER_AGENT, "models.json");

const io = vi.hoisted(() => {
  const files = new Map();
  const missing = (filePath) => Object.assign(new Error(`ENOENT: ${filePath}`), { code: "ENOENT" });
  return {
    files,
    readFile: vi.fn(async (filePath) => {
      if (!files.has(filePath)) throw missing(filePath);
      const value = files.get(filePath);
      if (value instanceof Error) throw value;
      return value;
    }),
    access: vi.fn(async (filePath) => {
      if (!files.has(filePath)) throw missing(filePath);
    }),
    mkdir: vi.fn(async () => {}),
    write: vi.fn(async () => {}),
    exec: vi.fn((command, options, callback) => {
      const done = callback ?? options;
      done(Object.assign(new Error("inert exec"), { code: "ENOENT" }));
    }),
    homedir: vi.fn(() => HOME),
    platform: vi.fn(() => "linux"),
  };
});

vi.mock("fs/promises", () => ({
  default: {
    readFile: io.readFile,
    access: io.access,
    mkdir: io.mkdir,
  },
}));

vi.mock("os", () => ({
  default: { homedir: io.homedir, platform: io.platform },
  homedir: io.homedir,
  platform: io.platform,
}));

vi.mock("child_process", () => ({
  exec: io.exec,
}));

vi.mock("@/lib/cliTools/readExistingConfig", async () => {
  const actual = await vi.importActual("@/lib/cliTools/readExistingConfig");
  return { ...actual, writeConfigAtomic: io.write };
});

vi.mock("next/server", () => ({
  NextResponse: {
    json: (data, init = {}) => ({ status: init.status ?? 200, json: async () => data }),
  },
}));

const { GET, POST, DELETE } = await import("@/app/api/cli-tools/openclaw-settings/route.js");

const applyBody = {
  baseUrl: "http://127.0.0.1:20128",
  model: "demo-model",
};

const post = (body = applyBody) => POST({ json: async () => body });
const written = () => io.write.mock.calls.map(([filePath, content]) => ({
  filePath,
  content,
  json: JSON.parse(content),
}));
const settingsWrite = () => written().find((entry) => entry.filePath === SETTINGS);
const modelsWrite = (filePath) => written().find((entry) => entry.filePath === filePath);

const assertNoWrites = () => {
  expect(io.mkdir).not.toHaveBeenCalled();
  expect(io.write).not.toHaveBeenCalled();
  expect(io.exec).not.toHaveBeenCalled();
};

describe("OpenClaw existing-config preservation", () => {
  beforeEach(() => {
    io.files.clear();
    io.readFile.mockClear();
    io.access.mockClear();
    io.mkdir.mockClear();
    io.write.mockClear();
    io.exec.mockClear();
  });

  afterEach(() => {
    expect(io.exec.mock.calls.every((call) => call[0] !== undefined)).toBe(true);
  });

  it("keeps agents, another provider, and a user flag when the existing config has trailing commas", async () => {
    io.files.set(SETTINGS, `{
      "keepMe": true,
      "agents": { "list": [{ "id": "main", "name": "Main" },] },
      "models": { "providers": { "other": { "baseUrl": "http://127.0.0.1:9" }, "9router": { "apiKey": "stored-main-key" }, } },
    }`);

    const response = await post();
    const body = await response.json();
    const saved = settingsWrite();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(io.write).toHaveBeenCalledTimes(1);
    expect(saved.json.keepMe).toBe(true);
    expect(saved.json.agents.list).toEqual([{ id: "main", name: "Main" }]);
    expect(saved.json.models.providers.other).toEqual({ baseUrl: "http://127.0.0.1:9" });
    expect(saved.json.models.providers["9router"].apiKey).toBe("stored-main-key");
  });

  it("does not rewrite comma-brace text inside string literals", async () => {
    const note = "keep ,} and ,] and ,{ literally";
    io.files.set(SETTINGS, `{
      "note": ${JSON.stringify(note)},
      "keepMe": true,
    }`);

    const response = await post();
    const saved = settingsWrite();

    expect(response.status).toBe(200);
    expect(saved.json.note).toBe(note);
    expect(saved.json.keepMe).toBe(true);
    expect(saved.content).toContain(note);
  });

  it("returns the same string from GET", async () => {
    const note = "status ,} ,] ,{";
    io.files.set(SETTINGS, `{ "note": ${JSON.stringify(note)}, "keepMe": true, }`);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.installed).toBe(true);
    expect(body.settings.note).toBe(note);
    expect(body.settings.keepMe).toBe(true);
    expect(io.mkdir).not.toHaveBeenCalled();
    expect(io.write).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed object", "{ \"keepMe\": true,"],
    ["array root", "[{\"id\":\"main\"},]"],
    ["string root", "\"keepMe\""],
    ["number root", "42"],
    ["boolean root", "true"],
    ["null root", "null"],
  ])("refuses a %s before any write", async (_label, contents) => {
    io.files.set(SETTINGS, contents);

    const response = await post();
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.error).toContain("refusing to overwrite it");
    expect(body.error).not.toContain("keepMe");
    assertNoWrites();
  });

  it("refuses an unreadable existing config before any write", async () => {
    io.files.set(SETTINGS, Object.assign(new Error("EACCES: openclaw.json"), { code: "EACCES" }));

    const response = await post();
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.error).toBe("Failed to update openclaw settings");
    assertNoWrites();
  });

  it("writes nothing when a per-agent models.json cannot be parsed", async () => {
    io.files.set(SETTINGS, `{
      "keepMe": true,
      "agents": { "list": [
        { "id": "main", "agentDir": ${JSON.stringify(MAIN_AGENT)} },
        { "id": "other", "agentDir": ${JSON.stringify(OTHER_AGENT)} }
      ] },
      "models": { "providers": { "other": { "id": "other" }, "9router": { "apiKey": "stored-main-key" } } }
    }`);
    io.files.set(MAIN_MODELS, `{
      "providers": { "kept": { "apiKey": "stored-kept" }, "9router": { "apiKey": "stored-agent-key", } },
    }`);
    io.files.set(OTHER_MODELS, "{ \"providers\": ");

    const response = await post();
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.error).toContain("refusing to overwrite it");
    expect(body.error).toContain(OTHER_MODELS);
    assertNoWrites();
  });

  it("writes nothing when a per-agent models.json cannot be read", async () => {
    io.files.set(SETTINGS, `{
      "agents": { "list": [{ "id": "main", "agentDir": ${JSON.stringify(MAIN_AGENT)} }] }
    }`);
    io.files.set(MAIN_MODELS, Object.assign(new Error("EACCES: models.json"), { code: "EACCES" }));

    const response = await post();

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe("Failed to update openclaw settings");
    assertNoWrites();
  });

  it("creates a missing config without reading a stored key", async () => {
    const response = await post();
    const saved = settingsWrite();

    expect(response.status).toBe(200);
    expect(io.mkdir).toHaveBeenCalledWith(path.join(HOME, ".openclaw"), { recursive: true });
    expect(saved.json.models.providers["9router"].apiKey).toBe("your_api_key");
    expect(saved.json.models.providers["9router"].models.map((entry) => entry.id)).toEqual(["demo-model"]);
    expect(saved.json.agents.defaults.model.primary).toBe("9router/demo-model");
  });

  it("preserves unrelated fields and stored keys on a valid Apply when apiKey is omitted", async () => {
    io.files.set(SETTINGS, JSON.stringify({
      keepMe: true,
      agents: {
        defaults: { model: { primary: "other/legacy" }, models: { "other/legacy": {} } },
        list: [{ id: "main", model: "other/custom", agentDir: MAIN_AGENT }, { id: "plain", name: "Plain" }],
      },
      models: { providers: { other: { baseUrl: "http://127.0.0.1:9" }, "9router": { apiKey: "stored-main-key" } } },
    }));
    io.files.set(MAIN_MODELS, JSON.stringify({
      providers: {
        kept: { apiKey: "stored-kept" },
        "9router": { apiKey: "stored-agent-key", baseUrl: "http://old.example/v1" },
      },
    }));

    const response = await post({ ...applyBody, agentModels: { plain: "agent-model" } });
    const saved = settingsWrite();
    const agentFile = modelsWrite(MAIN_MODELS);

    expect(response.status).toBe(200);
    expect(saved.json.keepMe).toBe(true);
    expect(saved.json.models.providers.other).toEqual({ baseUrl: "http://127.0.0.1:9" });
    expect(saved.json.models.providers["9router"].apiKey).toBe("stored-main-key");
    expect(saved.json.agents.list).toEqual([
      { id: "main", model: "other/custom", agentDir: MAIN_AGENT },
      { id: "plain", name: "Plain", model: "9router/agent-model" },
    ]);
    expect(agentFile.json.providers.kept).toEqual({ apiKey: "stored-kept" });
    expect(agentFile.json.providers["9router"].apiKey).toBe("stored-agent-key");
    expect(io.write.mock.calls.map(([filePath]) => filePath)).not.toContain(path.join(OTHER_AGENT, "models.json"));
  });

  it("writes a supplied apiKey into the main config and the agent file", async () => {
    io.files.set(SETTINGS, JSON.stringify({
      models: { providers: { "9router": { apiKey: "stored-main-key" } } },
      agents: { list: [{ id: "main", agentDir: MAIN_AGENT }] },
    }));
    io.files.set(MAIN_MODELS, JSON.stringify({
      providers: { "9router": { apiKey: "stored-agent-key" } },
    }));

    const response = await post({ ...applyBody, apiKey: "request-key" });

    expect(response.status).toBe(200);
    expect(settingsWrite().json.models.providers["9router"].apiKey).toBe("request-key");
    expect(modelsWrite(MAIN_MODELS).json.providers["9router"].apiKey).toBe("request-key");
  });

  it("resets only DurinDoor fields and keeps the rest of a trailing-comma config", async () => {
    io.files.set(SETTINGS, `{
      "keepMe": true,
      "agents": {
        "defaults": { "model": { "primary": "9router/demo-model", }, "models": { "9router/demo-model": {}, "other/legacy": {}, }, },
        "list": [{ "id": "main", "name": "Main" },],
      },
      "models": { "providers": { "other": { "baseUrl": "http://127.0.0.1:9" }, "9router": { "apiKey": "stored-main-key" }, } },
    }`);

    const response = await DELETE();
    const saved = settingsWrite();

    expect(response.status).toBe(200);
    expect((await response.json()).success).toBe(true);
    expect(saved.json.keepMe).toBe(true);
    expect(saved.json.agents.list).toEqual([{ id: "main", name: "Main" }]);
    expect(saved.json.models.providers.other).toEqual({ baseUrl: "http://127.0.0.1:9" });
    expect(saved.json.models.providers["9router"]).toBeUndefined();
    expect(saved.json.agents.defaults.models["other/legacy"]).toEqual({});
    expect(saved.json.agents.defaults.models["9router/demo-model"]).toBeUndefined();
    expect(saved.json.agents.defaults.model.primary).toBeUndefined();
  });

  it("reports a missing config on Reset without writing", async () => {
    const response = await DELETE();

    expect(response.status).toBe(200);
    expect((await response.json()).message).toBe("No settings file to reset");
    assertNoWrites();
  });

  it.each([
    ["malformed object", "{"],
    ["array root", "[]"],
    ["string root", "\"x\""],
    ["number root", "7"],
    ["boolean root", "false"],
    ["null root", "null"],
  ])("refuses Reset of a %s before any write", async (_label, contents) => {
    io.files.set(SETTINGS, contents);

    const response = await DELETE();

    expect(response.status).toBe(500);
    expect((await response.json()).error).toContain("refusing to overwrite it");
    assertNoWrites();
  });
});
