import { afterEach, describe, expect, it, vi } from "vitest";
import { PROVIDERS, PROVIDER_MEDIA, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { getExecutor } from "../../open-sse/executors/index.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { probeRegistryProvider } from "../../src/lib/providerProbe.js";
import { ROLE } from "../../open-sse/translator/schema/index.js";

// Every request below is a local mock with a synthetic key.
const CHAT_URL = "https://api.anubisrouter.com/v1/chat/completions";
const MODELS_URL = "https://api.anubisrouter.com/v1/models";
const MODEL = "deepseek/deepseek-v4.1-flash";
const KEY = "synthetic-provider-key";
let restore;
afterEach(() => { restore?.(); restore = undefined; });

describe("Anubis Router connection", () => {
  it("registers the chat endpoint, seeded models and live discovery", () => {
    const entry = REGISTRY.find((candidate) => candidate.id === "anubisrouter");
    expect(entry).toMatchObject({ category: "apikey", authType: "apikey", passthroughModels: true });
    expect(PROVIDERS.anubisrouter).toMatchObject({ baseUrl: CHAT_URL, validateUrl: MODELS_URL, format: "openai" });
    expect(PROVIDER_MODELS.anubisrouter[0].id).toBe(MODEL);
    expect(PROVIDER_MEDIA.anubisrouter.modelsFetcher.url).toBe(MODELS_URL);
  });

  it.each([false, true])("dispatches the caller's chat and stream choice (%s)", async (stream) => {
    const body = { model: MODEL, stream, messages: [{ role: ROLE.USER, content: "hello" }] };
    const network = vi.fn(async (url, options) => {
      expect(String(url)).toBe(CHAT_URL);
      expect(options.headers.Authorization).toBe(`Bearer ${KEY}`);
      expect(JSON.parse(options.body)).toMatchObject(body);
      return Response.json({ choices: [] });
    });
    restore = __setOriginalFetchForTesting(network);
    const result = await getExecutor("anubisrouter").execute({
      model: MODEL,
      body,
      stream,
      credentials: { apiKey: KEY },
      proxyOptions: { disableEnvProxy: true },
    });
    expect(result.response.status).toBe(200);
    expect(network).toHaveBeenCalledTimes(1);
  });

  it.each([200, 401, 403, 404, 503])("validates the key against the model list, with no chat call (%s)", async (status) => {
    const network = vi.fn(async (url, options) => {
      expect(String(url)).toBe(MODELS_URL);
      expect(options.headers.Authorization).toBe(`Bearer ${KEY}`);
      return Response.json({ data: [] }, { status });
    });
    const result = await probeRegistryProvider("anubisrouter", KEY, network);
    expect(result.valid).toBe(status === 200);
    expect(network).toHaveBeenCalledTimes(1);
  });
});
