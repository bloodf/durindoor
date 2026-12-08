import { afterEach, expect, it, vi } from "vitest";
import { PROVIDERS, PROVIDER_MEDIA } from "../../open-sse/providers/index.js";
import { getExecutor } from "../../open-sse/executors/index.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { probeRegistryProvider } from "../../src/lib/providerProbe.js";
import { ROLE } from "../../open-sse/translator/schema/index.js";
const base = "https://api.bee.heossi.com/bee";
let restore;
afterEach(() => { restore?.(); restore = undefined; });
it("registers the documented chat, authenticated usage and public discovery endpoints", () => {
  expect(PROVIDERS.bee).toMatchObject({ baseUrl: `${base}/chat/completions`, validateUrl: `${base}/usage`, format: "openai", quirks: { validationChatFallback: false } });
  expect(PROVIDER_MEDIA.bee.modelsFetcher).toEqual({ url: `${base}/models`, type: "openai" });
});
it.each([false, true])("dispatches the caller's chat and stream choice (%s)", async stream => {
  const network = vi.fn(async (url, options) => {
    expect(String(url)).toBe(`${base}/chat/completions`);
    expect(options.headers.Authorization).toBe("Bearer synthetic-bee-key");
    expect(options.redirect).toBe("error");
    expect(JSON.parse(options.body)).toMatchObject({ model: "bee-cell", stream, messages: [{ role: ROLE.USER, content: "hello" }] });
    return Response.json({ choices: [] });
  });
  restore = __setOriginalFetchForTesting(network);
  const result = await getExecutor("bee").execute({ model: "bee-cell", body: { model: "bee-cell", stream, messages: [{ role: ROLE.USER, content: "hello" }] }, stream, credentials: { apiKey: "synthetic-bee-key" }, proxyOptions: { disableEnvProxy: true } });
  expect(result.response.status).toBe(200);
  expect(network).toHaveBeenCalledTimes(1);
});
it.each([200, 401, 403, 302, 404, 503])("validates through account usage without inference or public-catalog fallback (%s)", async status => {
  const network = vi.fn(async (url, options) => {
    expect(String(url)).toBe(`${base}/usage`);
    expect(new Request(String(url), options).method).toBe("GET");
    expect(options.body).toBeUndefined();
    expect(options).toMatchObject({ redirect: "manual", headers: { Authorization: "Bearer synthetic-bee-key" } });
    return Response.json({}, { status });
  });
  const result = await probeRegistryProvider("bee", "synthetic-bee-key", network);
  expect(result.valid).toBe(status === 200);
  expect(network).toHaveBeenCalledTimes(1);
});
