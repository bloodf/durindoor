import { afterEach, expect, it, vi } from "vitest";
import { getExecutor, hasSpecializedExecutor } from "../../open-sse/executors/index.js";
import { PROVIDERS, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { probeRegistryProvider } from "../../src/lib/providerProbe.js";
import { ROLE } from "../../open-sse/translator/schema/index.js";

let restore;
afterEach(() => { restore?.(); restore = undefined; });
const input = (model = "auto", stream = false) => ({ model, body: { model: "wrong-body-model", stream, messages: [{ role: ROLE.USER, content: "hello" }] }, stream, credentials: { apiKey: "synthetic-inferbase-key" }, proxyOptions: { disableEnvProxy: true } });

it("registers Auto with its real executor and authenticated credit probe", () => {
  expect(hasSpecializedExecutor("inferbase")).toBe(true);
  expect(PROVIDER_MODELS.inferbase.map(model => model.id)).toEqual(["auto"]);
  expect(PROVIDERS.inferbase.validateUrl).toBe("https://api.inferbase.ai/api/v1/inference/credits");
});
it.each([false, true])("dispatches Auto with Bearer authentication and stream=%s", async stream => {
  const network = vi.fn(async (url, init) => {
    expect(String(url)).toBe("https://api.inferbase.ai/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer synthetic-inferbase-key");
    expect(init.redirect).toBe("error");
    expect(JSON.parse(init.body)).toMatchObject({ model: "auto", stream, messages: [{ role: ROLE.USER, content: "hello" }] });
    return Response.json({ choices: [] });
  });
  restore = __setOriginalFetchForTesting(network);
  expect((await getExecutor("inferbase").execute(input("auto", stream))).response.status).toBe(200);
  expect(network).toHaveBeenCalledTimes(1);
});
it("refuses unsupported models without sending credentials", async () => {
  const network = vi.fn();
  restore = __setOriginalFetchForTesting(network);
  expect((await getExecutor("inferbase").execute(input("unavailable"))).response.status).toBe(400);
  expect(network).not.toHaveBeenCalled();
});
it("sanitizes billing refusals", async () => {
  restore = __setOriginalFetchForTesting(vi.fn(async () => Response.json({ error: { message: "private billing context", stack: "/srv/internal.js" } }, { status: 402 })));
  const response = (await getExecutor("inferbase").execute(input())).response;
  expect(response.status).toBe(402);
  const body = await response.text();
  expect(body).toContain("Inferbase");
  expect(body).not.toMatch(/private billing|internal.js|stack/);
});
it("preserves rate limits and Retry-After", async () => {
  restore = __setOriginalFetchForTesting(vi.fn(async () => Response.json({ error: { code: "rate_limited" } }, { status: 429, headers: { "Retry-After": "60" } })));
  const response = (await getExecutor("inferbase").execute(input())).response;
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe("60");
  expect((await response.json()).error.code).toBe("rate_limited");
});
it.each([200, 401, 403, 302, 404, 429, 503])("validates only against account credits, HTTP %s", async status => {
  const network = vi.fn(async (url, init) => {
    expect(String(url)).toBe("https://api.inferbase.ai/api/v1/inference/credits");
    expect(init.method || "GET").toBe("GET");
    expect(init.headers.Authorization).toBe("Bearer synthetic-inferbase-key");
    expect(init.redirect).toBe("manual");
    return Response.json({}, { status });
  });
  const result = await probeRegistryProvider("inferbase", "synthetic-inferbase-key", network);
  expect(result.valid).toBe(status === 200);
  if (![200, 401, 403].includes(status)) expect(result.unavailable).toBe(true);
  else expect(result.unavailable).not.toBe(true);
  expect(network).toHaveBeenCalledTimes(1);
});
