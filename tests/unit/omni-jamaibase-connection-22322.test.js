import { fetchConnectionModels } from "../../src/app/api/providers/[id]/models/fetchConnectionModels.js";
import { afterEach, expect, it, vi } from "vitest";
import { getExecutor, hasSpecializedExecutor } from "../../open-sse/executors/index.js";
import { PROVIDERS, PROVIDER_MEDIA } from "../../open-sse/providers/index.js";
import { buildJamaiBaseProjectHeaders, JAMAI_BASE_CHAT_MODEL } from "../../open-sse/providers/registry/jamaibase.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { buildRegistryProviderProbe, probeRegistryProvider } from "../../src/lib/providerProbe.js";
import { ROLE } from "../../open-sse/translator/schema/index.js";
let restore;
afterEach(() => { restore?.(); restore = undefined; });
const input = (stream = false) => ({ model: JAMAI_BASE_CHAT_MODEL, body: { model: "wrong", stream, response_format: { type: "json_object" }, messages: [{ role: ROLE.USER, content: "hello" }] }, stream, credentials: { apiKey: "synthetic-jamai-key", providerSpecificData: { projectId: " proj_123 " } }, proxyOptions: { disableEnvProxy: true } });
it("registers project-scoped chat and authenticated model discovery", () => {
  expect(hasSpecializedExecutor("jamaibase")).toBe(true);
  expect(PROVIDERS.jamaibase.validateUrl).toBe("https://api.jamaibase.com/api/v1/models?capabilities=chat");
  expect(PROVIDER_MEDIA.jamaibase.modelsFetcher.url).toBe(PROVIDERS.jamaibase.validateUrl);
});
it.each([false, true])("dispatches the selected project, model and stream=%s", async stream => {
  const network = vi.fn(async (url, init) => {
    expect(String(url)).toBe("https://api.jamaibase.com/api/v1/chat/completions");
    expect(init.headers).toMatchObject({ Authorization: "Bearer synthetic-jamai-key", "X-PROJECT-ID": "proj_123" });
    expect(init.redirect).toBe("error");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ model: JAMAI_BASE_CHAT_MODEL, stream });
    expect(body).not.toHaveProperty("response_format");
    return Response.json({ choices: [] });
  });
  restore = __setOriginalFetchForTesting(network);
  expect((await getExecutor("jamaibase").execute(input(stream))).response.status).toBe(200);
  expect(network).toHaveBeenCalledTimes(1);
});
it.each([undefined, "", "\r\nAuthorization: bad", "x".repeat(201), {}])("omits invalid project headers: %s", project => {
  expect(buildJamaiBaseProjectHeaders(project)).toEqual({});
});
it.each([200, 401, 403, 302])("probes models without inference, HTTP %s", async status => {
  const network = vi.fn(async (url, init) => {
    expect(String(url)).toBe(PROVIDERS.jamaibase.validateUrl);
    expect(init.headers).toMatchObject({ Authorization: "Bearer synthetic-jamai-key", "X-PROJECT-ID": "proj_123" });
    expect(init.redirect).toBe("manual");
    return Response.json({ data: [] }, { status });
  });
  expect((await probeRegistryProvider("jamaibase", "synthetic-jamai-key", network, { projectId: "proj_123" })).valid).toBe(status === 200);
  expect(network).toHaveBeenCalledTimes(1);
});
it("never sends another provider's project header", () => {
  expect(buildRegistryProviderProbe("openai", "synthetic", { projectId: "proj_123" }).options.headers).not.toHaveProperty("X-PROJECT-ID");
});
it("redacts provider error envelopes and preserves retry delay", async () => {
  restore = __setOriginalFetchForTesting(vi.fn(async () => Response.json({ detail: "Authorization: synthetic-jamai-key" }, { status: 429, headers: { "Retry-After": "12" } })));
  const { response } = await getExecutor("jamaibase").execute(input());
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe("12");
  expect(await response.text()).not.toContain("synthetic-jamai-key");
});

it("discovers models with the saved project and token", async () => {
  const network = vi.fn(async (url, init) => {
    expect(String(url)).toBe(PROVIDERS.jamaibase.validateUrl);
    expect(init.headers).toMatchObject({ Authorization: "Bearer synthetic-jamai-key", "X-PROJECT-ID": "proj_saved" });
    return Response.json({ data: [{ id: JAMAI_BASE_CHAT_MODEL }] });
  });
  restore = __setOriginalFetchForTesting(network);
  const result = await fetchConnectionModels({ id: "jamai-test", provider: "jamaibase", apiKey: "synthetic-jamai-key", providerSpecificData: { projectId: "proj_saved" } });
  expect(result.error).toBeUndefined();
  expect(result.models.map(model => model.id)).toContain(JAMAI_BASE_CHAT_MODEL);
  expect(network).toHaveBeenCalledTimes(1);
});
