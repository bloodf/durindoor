import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { resolveModelDisplayName } from "../../src/shared/utils/modelDisplayName.js";

let root;
let claw;
let code;
let execMock;
let fetchMock;
const read = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
const write = async (file, value) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value));
};
const post = (route, body) => route.POST({ json: async () => body });
const id = "claude-opus-5-5";

beforeEach(async () => {
  vi.resetModules();
  root = await fs.mkdtemp(path.join(os.tmpdir(), "dd-writer-4989-"));
  vi.stubEnv("HOME", root);
  vi.stubEnv("XDG_CONFIG_HOME", path.join(root, "config"));
  vi.doMock("os", async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, default: { ...actual.default, homedir: () => root }, homedir: () => root };
  });
  execMock = vi.fn((_command, _options, callback) => callback(new Error("fixture: no executable")));
  vi.doMock("child_process", () => ({ exec: execMock }));
  fetchMock = vi.fn(() => { throw new Error("fixture: network forbidden"); });
  vi.stubGlobal("fetch", fetchMock);
  claw = await import("@/app/api/cli-tools/openclaw-settings/route.js");
  code = await import("@/app/api/cli-tools/opencode-settings/route.js");
});
afterEach(async () => {
  expect(fetchMock).not.toHaveBeenCalled();
  vi.doUnmock("os");
  vi.doUnmock("child_process");
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  await fs.rm(root, { recursive: true, force: true });
});

describe("frozen #4989 real client configuration writers", () => {
  it.each([
    ["claude-opus-5-5", undefined, "Claude Opus 5.5"],
    ["gpt-6.1-sol", undefined, "GPT-6.1 Sol"],
    ["claude-3-5-sonnet-20241022", undefined, "Claude 3.5 Sonnet"],
    ["oc/space-bunny-free", "", "Space Bunny Free"],
    ["claude-opus-5-5", "My Daily Driver", "My Daily Driver"],
    ["custom/identity", "Independent Custom Name", "Independent Custom Name"],
    ["glm-5.3-flash", "glm-5.3-flash", "GLM 5.3 Flash"],
    ["", "", ""],
  ])("resolves %s with explicit label %s", (model, label, expected) => {
    expect(resolveModelDisplayName(model, label)).toBe(expected);
  });

  it("writes a fresh singleton OpenClaw agent's literal source name", async () => {
    const file = path.join(root, ".openclaw", "openclaw.json");
    const agentDir = path.join(root, "fresh-agent");
    await write(file, { agents: { list: [{ id: "main", agentDir }] } });
    expect((await post(claw, { baseUrl: "http://fixture.invalid", apiKey: "fixture-key", model: id })).status).toBe(200);
    expect((await read(path.join(agentDir, "models.json"))).providers["9router"].models).toEqual([{ id, name: "Claude Opus 5.5" }]);
    expect(execMock).not.toHaveBeenCalled();
  });
  it("writes literal source names to OpenClaw provider and per-agent arrays without changing IDs or existing names", async () => {
    const file = path.join(root, ".openclaw", "openclaw.json");
    const agentDir = path.join(root, "agent");
    const agentFile = path.join(agentDir, "models.json");
    const curated = "My Daily Driver";
    await write(file, {
      keep: { enabled: true },
      agents: { list: [{ id: "main", agentDir }] },
      models: { providers: { other: { keep: true }, "9router": { apiKey: "fixture-key", models: [{ id: "custom/unknown-model", name: curated }] } } },
    });
    await write(agentFile, { keep: true, providers: { other: { keep: true }, "9router": { models: [{ id, name: "Agent Curated Name" }] } } });
    expect((await post(claw, { baseUrl: "http://fixture.invalid", model: id, agentModels: { main: "custom/unknown-model" } })).status).toBe(200);
    const saved = await read(file);
    expect(saved.models.providers["9router"]).toEqual({
      apiKey: "fixture-key", api: "openai-completions", baseUrl: "http://fixture.invalid/v1",
      models: [{ id, name: "Claude Opus 5.5" }, { id: "custom/unknown-model", name: curated }],
    });
    expect(saved.keep).toEqual({ enabled: true });
    expect(saved.models.providers.other).toEqual({ keep: true });
    expect(saved.agents.defaults.model.primary).toBe(`9router/${id}`);
    expect(saved.agents.list[0].model).toBe("9router/custom/unknown-model");
    expect((await read(agentFile)).providers["9router"].models).toEqual([{ id: "custom/unknown-model", name: "Unknown Model" }]);
    await write(agentFile, { keep: true, providers: { "9router": { models: [{ id, name: "Agent Curated Name" }] } } });
    // A singleton apply preserves the independent agent label.
    expect((await post(claw, { baseUrl: "http://fixture.invalid/v1", model: id })).status).toBe(200);
    expect((await read(agentFile)).providers["9router"].models).toEqual([{ id, name: "Agent Curated Name" }]);
    expect(execMock).not.toHaveBeenCalled();
    const result = await (await claw.GET()).json();
    expect(result.settings.models.providers["9router"].models).toEqual([{ id, name: "Claude Opus 5.5" }]);
  });

  it.each([false, true])("writes OpenCode singleton/array names and preserves custom entries (array=%s)", async (array) => {
    const file = path.join(root, "config", "opencode", "opencode.json");
    const existingModels = {
      "custom/identity": { name: "Independent Custom Name", limit: { context: 42 } },
      "glm-5.3-flash": { name: "glm-5.3-flash" },
    };
    await write(file, { keep: true, provider: { other: { keep: true }, "9router": { options: { apiKey: "fixture-key", keep: true }, models: existingModels } } });
    const selection = array ? { models: [id, "custom/identity", "glm-5.3-flash", "oc/space-bunny-free"], activeModel: "custom/identity" } : { model: id };
    expect((await post(code, { baseUrl: "http://fixture.invalid", ...selection })).status).toBe(200);
    const saved = await read(file);
    expect(saved.provider["9router"].models[id].name).toBe("Claude Opus 5.5");
    expect(saved.provider["9router"].models["custom/identity"]).toEqual(existingModels["custom/identity"]);
    expect(saved.provider["9router"].options).toEqual({ apiKey: "fixture-key", keep: true, baseURL: "http://fixture.invalid/v1" });
    expect(saved.keep).toBe(true);
    expect(saved.provider.other).toEqual({ keep: true });
    expect(saved.model).toBe(array ? "9router/custom/identity" : `9router/${id}`);
    if (array) {
      expect(Object.keys(saved.provider["9router"].models)).toEqual(["custom/identity", "glm-5.3-flash", id, "oc/space-bunny-free"]);
      expect(saved.provider["9router"].models["glm-5.3-flash"].name).toBe("GLM 5.3 Flash");
      expect(saved.provider["9router"].models["oc/space-bunny-free"].name).toBe("Space Bunny Free");
    }
    expect(execMock).not.toHaveBeenCalled();
    const result = await (await code.GET()).json();
    expect(result.config.provider["9router"].models[id].name).toBe("Claude Opus 5.5");
  });
});
