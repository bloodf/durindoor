import { afterEach, expect, it, vi } from "vitest";
import { PROVIDERS, PROVIDER_MEDIA, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { getExecutor } from "../../open-sse/executors/index.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { probeRegistryProvider } from "../../src/lib/providerProbe.js";
import { ROLE } from "../../open-sse/translator/schema/index.js";
const providers = [
  ["synap", "https://synap402.com/v1", "https://synap402.com/v1/"],
  ["infron", "https://llm.onerouter.pro/v1", "https://api.onerouter.pro/v1/balance"],
];
let restore;
afterEach(() => { restore?.(); restore = undefined; });
it.each(providers)("registers %s without invented models or paid validation fallback", (id, base, validateUrl) => {
  expect(PROVIDERS[id]).toMatchObject({ baseUrl: `${base}/chat/completions`, validateUrl, format: "openai", quirks: { validationChatFallback: false } });
  expect(PROVIDER_MEDIA[id].modelsFetcher).toEqual({ url: `${base}/models`, type: "openai" });
  expect(PROVIDER_MODELS[id]).toEqual([]);
  expect(REGISTRY.find(entry => entry.id === id).passthroughModels).toBe(true);
});
it.each(providers.flatMap(([id, base]) => [false, true].map(stream => [id, base, stream])))("dispatches %s chat at %s with Bearer and stream=%s", async (id, base, stream) => {
  const network = vi.fn(async (url, options) => {
    expect(String(url)).toBe(`${base}/chat/completions`);
    expect(options.headers.Authorization).toBe("Bearer synthetic-key");
    expect(options.redirect).toBe("error");
    expect(JSON.parse(options.body)).toMatchObject({ model: "account-model", stream, messages: [{ role: ROLE.USER, content: "hello" }] });
    return Response.json({ choices: [] });
  });
  restore = __setOriginalFetchForTesting(network);
  const result = await getExecutor(id).execute({ model: "account-model", body: { model: "account-model", stream, messages: [{ role: ROLE.USER, content: "hello" }] }, stream, credentials: { apiKey: "synthetic-key" }, proxyOptions: { disableEnvProxy: true } });
  expect(result.response.status).toBe(200);
  expect(network).toHaveBeenCalledTimes(1);
});
it.each([200, 302, 400, 401, 403, 404, 429, 503])("uses Synap's protected root contract (%s)", async status => {
  const network = vi.fn(async (url, init) => {
    expect(String(url)).toBe(providers[0][2]);
    expect(new Request(url, init).method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(init.redirect).toBe("manual");
    if (!new Headers(init.headers).has("Authorization")) return Response.json({}, { status: 401 });
    expect(init.headers.Authorization).toBe("Bearer synthetic-key");
    return Response.json({}, { status });
  });
  const result = await probeRegistryProvider("synap", "synthetic-key", network);
  expect(result.valid).toBe(status === 404);
  expect(network).toHaveBeenCalledTimes(status === 404 ? 2 : 1);
  if (status === 404) expect(new Headers(network.mock.calls[1][1].headers).has("Authorization")).toBe(false);
});
it.each([200, 302, 400, 401, 403, 404, 429, 503])("checks Infron balance with raw auth, never chat (%s)", async status => {
  const network = vi.fn(async (url, init) => {
    expect(String(url)).toBe(providers[1][2]);
    expect(new Request(url, init).method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(init).toMatchObject({ redirect: "manual", headers: { Authorization: "synthetic-key" } });
    return Response.json({ account_name: "fixture", credit_balance: 0 }, { status });
  });
  const result = await probeRegistryProvider("infron", "synthetic-key", network);
  expect(result.valid).toBe(status === 200);
  expect(network).toHaveBeenCalledTimes(1);
});
it.each([{}, null, { account_name: "fixture", credit_balance: "5" }, { account_name: "", credit_balance: 5 }, { error: "invalid key" }])("refuses non-account balance responses", async body => {
  expect(await probeRegistryProvider("infron", "synthetic-key", async () => Response.json(body))).toMatchObject({ valid: false, unavailable: true });
});
it("refuses a successful HTML landing page as balance proof", async () => {
  expect(await probeRegistryProvider("infron", "synthetic-key", async () => new Response("<html>Login</html>"))).toMatchObject({ valid: false, unavailable: true });
});
it("does not generalize Synap's authenticated 404 to other providers", async () => {
  expect(await probeRegistryProvider("zro", "synthetic-key", async () => Response.json({}, { status: 404 }))).toMatchObject({ valid: false, status: 404 });
});
it.each(["synap", "infron"])("keeps %s network failures unavailable", async id => {
  expect(await probeRegistryProvider(id, "synthetic-key", async () => { throw new Error("offline"); })).toMatchObject({ valid: false, unavailable: true });
});

it.each([200, 302, 403, 404, 429, 503])("refuses a Synap 404 when the unauthenticated control returns %s", async status => {
  const network = vi.fn(async (_url, init) => Response.json({}, { status: new Headers(init.headers).has("Authorization") ? 404 : status }));
  expect(await probeRegistryProvider("synap", "synthetic-key", network)).toMatchObject({ valid: false, unavailable: true });
  expect(network).toHaveBeenCalledTimes(2);
});
it("refuses a Synap 404 when the control transport fails", async () => {
  const network = vi.fn(async (_url, init) => {
    if (!new Headers(init.headers).has("Authorization")) throw new Error("offline");
    return Response.json({}, { status: 404 });
  });
  expect(await probeRegistryProvider("synap", "synthetic-key", network)).toMatchObject({ valid: false, unavailable: true });
});
