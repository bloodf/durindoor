// Registered TTOken contracts (register-wave3-ttoken). No real credentials or network.
import { describe, it, expect, vi } from "vitest";

// The generated registry index is written by a later unit. Inject the new entry where
// the generator puts it: code-point order of ttoken.js, between trustedrouter.js and twinmind.js.
vi.mock("../../open-sse/providers/registry/index.js", async (original) => {
  const registry = await original();
  const { default: ttoken } = await import("../../open-sse/providers/registry/ttoken.js");
  const rest = registry.default.filter((entry) => entry.id !== ttoken.id);
  const at = rest.findIndex((entry) => entry.id === "twinmind");
  return { ...registry, default: [...rest.slice(0, at), ttoken, ...rest.slice(at)] };
});

import { TTOKEN_PROVIDER as provider } from "../../open-sse/services/providerParity/native-ttoken/index.js";
import { parseModel } from "../../open-sse/services/model.js";
import { DefaultExecutor } from "../../open-sse/executors/default.js";
import { PROVIDERS } from "../../open-sse/providers/index.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import registered from "../../open-sse/providers/registry/ttoken.js";

const CHAT = "https://api.ttoken.dev/v1/chat/completions";
const MODELS = "https://api.ttoken.dev/v1/models";

describe("registered TTOken contract", () => {
  it("contains the source seed, Gateway key auth and only the chat lane", () => {
    expect(provider).toMatchObject({ id: "ttoken", alias: "ttoken", category: "apikey", authType: "apikey", passthroughModels: true, serviceKinds: ["llm"], transport: { baseUrl: CHAT, validateUrl: MODELS, quirks: { validationChatFallback: false } }, modelsFetcher: { url: MODELS, type: "openai" } });
    expect(provider.display.textIcon).toBe("TT");
    expect(provider.models.map(({ id }) => id)).toEqual(["deepseek/deepseek-v4.1-flash", "z-ai/glm-5.3-flash", "qwen/qwen3.8-27b", "netra/deepseek-v4.1-flash-netra", "ttoken/auto"]);
    expect(provider.transports).toBeUndefined();
    expect(provider.oauth).toBeUndefined();
  });

  it("preserves first-slash model IDs and the literal upstream seed spelling", () => {
    expect(parseModel("ttoken/deepseek/deepseek-v4.1-flash")).toMatchObject({ provider: "ttoken", model: "deepseek/deepseek-v4.1-flash" });
    expect(parseModel("ttoken/ttoken/auto")).toMatchObject({ provider: "ttoken", model: "ttoken/auto" });
  });

  it("uses the existing executor with the registered configuration", () => {
    expect(registered).toBe(provider);
    expect(REGISTRY.filter((entry) => entry.id === "ttoken")).toEqual([provider]);
    expect(PROVIDERS.ttoken).toMatchObject({ ...provider.transport, format: "openai", authType: "apikey" });
    const executor = new DefaultExecutor("ttoken");
    expect(executor.buildUrl("vendor/example", false)).toBe(CHAT);
    expect(executor.buildUrl("vendor/example", true)).toBe(CHAT);
    expect(executor.buildHeaders({ apiKey: "synthetic-key" }, true).Authorization).toBe("Bearer synthetic-key");
  });
});
