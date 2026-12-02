import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Storage and the physical transport are the only fakes: no real proxy, DNS,
// provider credential or network request is involved.
const db = vi.hoisted(() => ({ getProxyPoolById: vi.fn(), getProviderConnections: vi.fn() }));
vi.mock("@/lib/localDb.js", () => ({
  getProxyPoolById: db.getProxyPoolById,
  getProviderConnections: db.getProviderConnections,
  getProviderConnectionById: vi.fn(),
  updateProviderConnection: vi.fn(),
}));

import { resolveConnectionProxyConfig } from "../../src/lib/network/connectionProxy.js";
import { POST } from "../../src/app/api/translator/send/route.js";
import {
  __setBypassTransportForTesting,
  __setOriginalFetchForTesting,
} from "../../open-sse/utils/proxyFetch.js";

const SECRETS = ["proxy-user", "proxy-pass", "relay-secret-value", "proxy.invalid"];
const PROXY_URL = "http://proxy-user:proxy-pass@proxy.invalid:8080";

const pool = (overrides = {}) => ({
  id: "pool-1",
  type: "http",
  proxyUrl: PROXY_URL,
  noProxy: "",
  isActive: true,
  strictProxy: true,
  ...overrides,
});

// Every way an explicit binding can be unusable without proving it is non-strict.
const UNUSABLE = [
  ["inactive strict pool", () => db.getProxyPoolById.mockResolvedValue(pool({ isActive: false }))],
  ["URL-less strict pool", () => db.getProxyPoolById.mockResolvedValue(pool({ proxyUrl: "   " }))],
  ["inactive strict relay", () => db.getProxyPoolById.mockResolvedValue(
    pool({ type: "vercel", isActive: false, relaySecret: "relay-secret-value" }))],
  ["missing pool", () => db.getProxyPoolById.mockResolvedValue(null)],
  ["pool lookup failure", () => db.getProxyPoolById.mockRejectedValue(new Error(`lookup failed for ${PROXY_URL}`))],
];

// Legacy proxy fields must not take over from an unresolved binding either.
const BOUND = {
  proxyPoolId: "pool-1",
  connectionProxyEnabled: true,
  connectionProxyUrl: PROXY_URL,
};

const failedState = {
  source: "error",
  reason: "proxy_pool_unavailable",
  proxyPoolId: "pool-1",
  proxyPool: null,
  connectionProxyEnabled: false,
  connectionProxyUrl: "",
  connectionNoProxy: "",
  vercelRelayUrl: "",
  relaySecret: "",
  strictProxy: true,
  disableEnvProxy: true,
};

let consoleSpies;

beforeEach(() => {
  vi.resetAllMocks();
  consoleSpies = ["log", "warn", "error", "debug", "info"].map(
    (level) => vi.spyOn(console, level).mockImplementation(() => {}));
});

afterEach(() => {
  for (const spy of consoleSpies) spy.mockRestore();
  vi.unstubAllEnvs();
});

const logged = () => consoleSpies.flatMap((spy) => spy.mock.calls).map((args) => args.map(String).join(" ")).join("\n");

function expectNoSecrets(text) {
  for (const secret of SECRETS) expect(text).not.toContain(secret);
}

describe("unusable explicit proxy binding (#2806)", () => {
  it.each(UNUSABLE)("fails closed for a non-OAuth binding with a %s", async (_name, arrange) => {
    arrange();

    const result = await resolveConnectionProxyConfig(BOUND);

    expect(result).toEqual(failedState);
    expectNoSecrets(JSON.stringify(result));
    expectNoSecrets(logged());
  });

  it.each(UNUSABLE)("keeps strict-pool OAuth fail-closed with a %s", async (_name, arrange) => {
    arrange();

    const result = await resolveConnectionProxyConfig({ oauthProxy: { mode: "strict-pool", poolId: "pool-1" } });

    expect(result).toEqual(failedState);
    expectNoSecrets(JSON.stringify(result));
    expectNoSecrets(logged());
  });

  it("keeps strict-pool OAuth fail-closed for a known non-strict unusable pool", async () => {
    db.getProxyPoolById.mockResolvedValue(pool({ isActive: false, strictProxy: false }));

    await expect(resolveConnectionProxyConfig({ oauthProxy: { mode: "strict-pool", poolId: "pool-1" } }))
      .resolves.toEqual(failedState);
  });

  it.each(["", "__none__"])("keeps strict-pool OAuth with pool id %j fail-closed", async (poolId) => {
    await expect(resolveConnectionProxyConfig({ oauthProxy: { mode: "strict-pool", poolId } }))
      .resolves.toEqual({ ...failedState, proxyPoolId: null });
    expect(db.getProxyPoolById).not.toHaveBeenCalled();
  });
});

describe("compatible routing is unchanged (#2806)", () => {
  it.each([
    ["inactive", { isActive: false }],
    ["URL-less", { proxyUrl: "" }],
  ])("falls back to legacy or no proxy for a known non-strict %s pool", async (_name, overrides) => {
    db.getProxyPoolById.mockResolvedValue(pool({ strictProxy: false, ...overrides }));

    await expect(resolveConnectionProxyConfig(BOUND)).resolves.toMatchObject({
      source: "legacy", connectionProxyUrl: PROXY_URL, strictProxy: false, disableEnvProxy: false,
    });
    await expect(resolveConnectionProxyConfig({ proxyPoolId: "pool-1" })).resolves.toMatchObject({
      source: "none", connectionProxyEnabled: false, strictProxy: false, disableEnvProxy: false,
    });
  });

  it.each([
    ["no binding", {}],
    ["a blank binding", { proxyPoolId: "  " }],
    ["__none__", { proxyPoolId: "__none__" }],
  ])("keeps legacy and environment routing with %s", async (_name, binding) => {
    await expect(resolveConnectionProxyConfig(binding)).resolves.toMatchObject({
      source: "none", strictProxy: false, disableEnvProxy: false,
    });
    await expect(resolveConnectionProxyConfig({ ...BOUND, proxyPoolId: undefined, ...binding }))
      .resolves.toMatchObject({ source: "legacy", strictProxy: false, disableEnvProxy: false });
    expect(db.getProxyPoolById).not.toHaveBeenCalled();
  });

  it("keeps explicit OAuth direct and legacy modes ahead of a stale binding", async () => {
    db.getProxyPoolById.mockRejectedValue(new Error("must not be consulted"));

    await expect(resolveConnectionProxyConfig({ ...BOUND, oauthProxy: { mode: "direct" } }))
      .resolves.toMatchObject({ source: "direct", strictProxy: false, disableEnvProxy: true });
    await expect(resolveConnectionProxyConfig({ ...BOUND, oauthProxy: { mode: "legacy" } }))
      .resolves.toMatchObject({ source: "legacy", strictProxy: false, disableEnvProxy: false });
    expect(db.getProxyPoolById).not.toHaveBeenCalled();
  });

  it.each([true, false])("routes a valid pool with strictProxy=%s", async (strictProxy) => {
    db.getProxyPoolById.mockResolvedValue(pool({ strictProxy }));

    await expect(resolveConnectionProxyConfig({ proxyPoolId: "pool-1" })).resolves.toMatchObject({
      source: "pool", connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL, strictProxy, disableEnvProxy: false,
    });
    await expect(resolveConnectionProxyConfig({ oauthProxy: { mode: "strict-pool", poolId: "pool-1" } }))
      .resolves.toMatchObject({ source: "pool", strictProxy: true, disableEnvProxy: true });
  });

  it.each(["vercel", "cloudflare"])("routes a valid %s relay without exposing its secret on the pool", async (type) => {
    db.getProxyPoolById.mockResolvedValue(
      pool({ type, proxyUrl: "https://relay.invalid/", relaySecret: "relay-secret-value" }));

    const result = await resolveConnectionProxyConfig({ proxyPoolId: "pool-1" });

    expect(result).toMatchObject({
      source: type,
      connectionProxyEnabled: false,
      vercelRelayUrl: "https://relay-secret-value@relay.invalid/",
      relaySecret: "relay-secret-value",
      strictProxy: true,
    });
    expect(result.proxyPool).not.toHaveProperty("relaySecret");
  });
});

describe("existing translator send caller (#2806)", () => {
  const transport = vi.fn();
  let restoreFetch;
  let restoreBypass;

  beforeAll(() => {
    restoreFetch = __setOriginalFetchForTesting(transport);
    restoreBypass = __setBypassTransportForTesting(transport);
  });

  afterAll(() => {
    restoreFetch();
    restoreBypass();
  });

  beforeEach(() => {
    transport.mockReset().mockImplementation(async () => new Response("data: [DONE]\n\n", { status: 200 }));
    // An ambient proxy must not take over from the unresolved binding.
    vi.stubEnv("HTTPS_PROXY", "http://ambient.invalid:3128");
    vi.stubEnv("NO_PROXY", "");
    vi.stubEnv("no_proxy", "");
  });

  const send = (providerSpecificData) => {
    db.getProviderConnections.mockResolvedValue(
      [{ id: "fixture", provider: "openai", apiKey: "sk-fixture", providerSpecificData }]);
    return POST(new Request("http://localhost/api/translator/send", {
      method: "POST",
      body: JSON.stringify({ provider: "openai", model: "fixture", body: { messages: [] } }),
    }));
  };

  it.each(UNUSABLE)("sends nothing upstream for an API-key binding with a %s", async (_name, arrange) => {
    arrange();

    const response = await send({ proxyPoolId: "pool-1" });
    const body = await response.text();

    expect(transport).not.toHaveBeenCalled();
    expect(response.status).toBe(500);
    expect(body).toContain("Proxy required but unavailable");
    expectNoSecrets(body);
    expectNoSecrets(logged());
  });

  it("reaches the mock transport when the connection is unbound (control)", async () => {
    vi.stubEnv("HTTPS_PROXY", "");
    vi.stubEnv("https_proxy", "");
    vi.stubEnv("HTTP_PROXY", "");
    vi.stubEnv("http_proxy", "");
    vi.stubEnv("ALL_PROXY", "");
    vi.stubEnv("all_proxy", "");

    const response = await send({});

    expect(response.status).toBe(200);
    expect(transport).toHaveBeenCalledOnce();
  });
});
