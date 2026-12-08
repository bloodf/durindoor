import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Storage and every physical transport are fakes: no real proxy, DNS, AWS,
// provider credential or network request is involved. The probe, the proxy
// resolver and proxyAwareFetch are the real ones.
const db = vi.hoisted(() => ({ getProxyPoolById: vi.fn() }));
vi.mock("@/lib/localDb.js", () => ({ getProxyPoolById: db.getProxyPoolById }));

import { probeConnectionHealth } from "../../src/lib/providerHealthProbe.js";
import { BedrockExecutor } from "../../open-sse/executors/bedrock.js";
import {
  __setBypassTransportForTesting,
  __setOriginalFetchForTesting,
} from "../../open-sse/utils/proxyFetch.js";

const PROXY_URL = "http://proxy-user:proxy-pass@proxy.invalid:8080";
const CREDENTIAL = "fixture-user:fixture-credential";
const SECRETS = [
  "proxy-user", "proxy-pass", "proxy.invalid", "relay-secret-value", "relay.invalid",
  "ambient.invalid", "fixture-credential", "pool-1",
];
const ROUTE_UNAVAILABLE = {
  valid: false, status: null, blocked: true, error: "Required proxy route is unavailable",
};

const pool = (overrides = {}) => ({
  id: "pool-1",
  type: "http",
  proxyUrl: PROXY_URL,
  noProxy: "",
  isActive: true,
  strictProxy: true,
  ...overrides,
});
const relayPool = (type = "vercel") =>
  pool({ type, proxyUrl: "https://relay.invalid/", relaySecret: "relay-secret-value" });

const UNUSABLE = [
  ["missing pool", () => db.getProxyPoolById.mockResolvedValue(null)],
  ["inactive strict pool", () => db.getProxyPoolById.mockResolvedValue(pool({ isActive: false }))],
  ["URL-less strict pool", () => db.getProxyPoolById.mockResolvedValue(pool({ proxyUrl: " " }))],
  ["inactive strict relay", () => db.getProxyPoolById.mockResolvedValue({ ...relayPool(), isActive: false })],
  ["pool lookup failure", () => db.getProxyPoolById.mockRejectedValue(new Error(`lookup failed for ${PROXY_URL}`))],
];

const compatible = (provider) => ({
  provider, apiKey: CREDENTIAL, providerSpecificData: { baseUrl: "https://upstream.example.test/v1" },
});

// One connection per probe branch that can put a credential on a transport.
const BRANCHES = [
  ["registry API key", { provider: "openai", apiKey: CREDENTIAL }],
  ["registry OAuth token", { provider: "claude", accessToken: CREDENTIAL }],
  ["OpenAI-compatible", compatible("openai-compatible-fixture")],
  ["Anthropic-compatible", compatible("anthropic-compatible-fixture")],
  ["local OpenAI-compatible", compatible("lm-studio")],
  ["Ollama local", compatible("ollama-local")],
  ["registry no-auth", compatible("auggie")],
  ["OpenCode Server", compatible("opencode-server")],
  ["OrcaRouter", { provider: "orcarouter", apiKey: CREDENTIAL }],
  ["specialty validator", { provider: "devin", apiKey: CREDENTIAL }],
  ["signed Bedrock", {
    provider: "bedrock",
    apiKey: CREDENTIAL,
    providerSpecificData: { accessKeyId: "AKIAFIXTURE", region: "us-east-1" },
  }],
];

const bind = (connection, binding) =>
  ({ ...connection, providerSpecificData: { ...connection.providerSpecificData, ...binding } });

const direct = vi.fn();
const proxied = vi.fn();
const injected = vi.fn();
const signed = vi.fn();
const FETCHERS = [["default fetch", undefined], ["injected fetcher", injected]];
let restoreFetch;
let restoreBypass;
let consoleSpies;

beforeAll(() => {
  restoreFetch = __setOriginalFetchForTesting(proxied);
  restoreBypass = __setBypassTransportForTesting(proxied);
});

afterAll(() => {
  restoreFetch();
  restoreBypass();
});

beforeEach(() => {
  vi.resetAllMocks();
  const reply = async () => new Response(JSON.stringify({ data: [] }), { status: 200 });
  for (const transport of [direct, proxied, injected]) transport.mockImplementation(reply);
  signed.mockResolvedValue({});
  vi.spyOn(BedrockExecutor.prototype, "createClient").mockReturnValue({ send: signed });
  vi.stubGlobal("fetch", direct);
  // An ambient proxy must never take over from a strict binding.
  vi.stubEnv("HTTPS_PROXY", "http://ambient.invalid:3128");
  vi.stubEnv("NO_PROXY", "");
  vi.stubEnv("no_proxy", "");
  consoleSpies = ["log", "warn", "error", "debug", "info"].map(
    (level) => vi.spyOn(console, level).mockImplementation(() => {}));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const sends = () => [direct, proxied, injected, signed].reduce((total, fn) => total + fn.mock.calls.length, 0);

function expectSanitized(result) {
  const output = JSON.stringify(result) +
    consoleSpies.flatMap((spy) => spy.mock.calls).map((args) => args.map(String).join(" ")).join("\n");
  for (const secret of SECRETS) expect(output).not.toContain(secret);
}

describe.each(FETCHERS)("strict binding without a route, %s (#2806)", (_label, fetcher) => {
  it.each(UNUSABLE)("sends nothing with a %s", async (_name, arrange) => {
    arrange();

    const result = await probeConnectionHealth(
      bind({ provider: "openai", apiKey: CREDENTIAL }, { proxyPoolId: "pool-1" }), { fetcher });

    expect(sends()).toBe(0);
    expect(result).toEqual(ROUTE_UNAVAILABLE);
    expectSanitized(result);
  });

  it.each(BRANCHES)("sends nothing from the %s branch", async (_name, connection) => {
    db.getProxyPoolById.mockResolvedValue(null);

    const result = await probeConnectionHealth(bind(connection, { proxyPoolId: "pool-1" }), { fetcher });

    expect(sends()).toBe(0);
    expect(result).toEqual(ROUTE_UNAVAILABLE);
    expectSanitized(result);
  });

  it("sends nothing for a strict-pool OAuth account whose pool is gone", async () => {
    db.getProxyPoolById.mockResolvedValue(null);

    const result = await probeConnectionHealth(
      bind({ provider: "claude", accessToken: CREDENTIAL }, { oauthProxy: { mode: "strict-pool", poolId: "pool-1" } }),
      { fetcher });

    expect(sends()).toBe(0);
    expect(result).toEqual(ROUTE_UNAVAILABLE);
  });

  it.each([
    ["no route", { strictProxy: true }],
    ["an enabled proxy without a URL", { strictProxy: true, connectionProxyEnabled: true, connectionProxyUrl: "" }],
    ["a URL that is not enabled", { strictProxy: true, connectionProxyEnabled: false, connectionProxyUrl: PROXY_URL }],
  ])("holds a supplied strict proxyConfig with %s to the same rule", async (_name, proxyConfig) => {
    const result = await probeConnectionHealth(
      { provider: "openai", apiKey: CREDENTIAL }, { fetcher, proxyConfig });

    expect(sends()).toBe(0);
    expect(result).toEqual(ROUTE_UNAVAILABLE);
    expectSanitized(result);
  });
});

describe("valid strict routes (#2806)", () => {
  it.each(BRANCHES)("reaches a mock transport from the unbound %s branch (control)", async (_name, connection) => {
    await probeConnectionHealth(connection);

    expect(sends()).toBeGreaterThan(0);
    expect(proxied).not.toHaveBeenCalled();
  });

  it.each([
    ["API key", { provider: "openai", apiKey: CREDENTIAL }, { proxyPoolId: "pool-1" }],
    ["strict-pool OAuth", { provider: "openai", accessToken: CREDENTIAL },
      { oauthProxy: { mode: "strict-pool", poolId: "pool-1" } }],
  ])("routes a strict pool through its proxy for %s", async (_name, connection, binding) => {
    db.getProxyPoolById.mockResolvedValue(pool());

    const result = await probeConnectionHealth(bind(connection, binding));

    expect(result).toMatchObject({ valid: true, status: 200 });
    expect(proxied).toHaveBeenCalledOnce();
    expect(proxied.mock.calls[0][0]).toBe("https://api.openai.com/v1/models");
    expect(proxied.mock.calls[0][1].dispatcher).toBeDefined();
    expect(proxied.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${CREDENTIAL}`);
    expect(sends()).toBe(1);
    expectSanitized(result);
  });

  it.each([
    ["registry", { provider: "openai", apiKey: CREDENTIAL }],
    ["OpenCode Server", compatible("opencode-server")],
  ])("keeps the %s injected fetcher from bypassing a strict proxy", async (_name, connection) => {
    db.getProxyPoolById.mockResolvedValue(pool());

    const result = await probeConnectionHealth(bind(connection, { proxyPoolId: "pool-1" }), { fetcher: injected });

    expect(result.valid).toBe(false);
    expect(sends()).toBe(0);
    expectSanitized(result);
  });

  it.each(["vercel", "cloudflare"])("routes a strict %s relay without exposing its secret", async (type) => {
    db.getProxyPoolById.mockResolvedValue(relayPool(type));

    const result = await probeConnectionHealth(
      bind({ provider: "openai", apiKey: CREDENTIAL }, { proxyPoolId: "pool-1" }));

    expect(result).toMatchObject({ valid: true, status: 200 });
    expect(proxied).toHaveBeenCalledOnce();
    expect(proxied.mock.calls[0][0]).toBe("https://relay.invalid/");
    expect(proxied.mock.calls[0][1].headers.get("x-relay-secret")).toBe("relay-secret-value");
    expect(sends()).toBe(1);
    expectSanitized(result);
  });

  it("routes the OpenCode Server catalog through a strict proxy", async () => {
    db.getProxyPoolById.mockResolvedValue(pool());

    const result = await probeConnectionHealth(bind(compatible("opencode-server"), { proxyPoolId: "pool-1" }));

    expect(result).toEqual({ valid: true, status: 200, error: null });
    expect(proxied).toHaveBeenCalledOnce();
    expect(proxied.mock.calls[0][0]).toBe("https://upstream.example.test/v1/api/model");
    expect(proxied.mock.calls[0][1].dispatcher).toBeDefined();
    expect(sends()).toBe(1);
  });

  it.each([
    ["registry", { provider: "openai", apiKey: CREDENTIAL }, "api.openai.com"],
    ["OpenCode Server", compatible("opencode-server"), "upstream.example.test"],
  ])("does not go direct when NO_PROXY excludes the strict %s target", async (_name, connection, noProxy) => {
    db.getProxyPoolById.mockResolvedValue(pool({ noProxy }));

    const result = await probeConnectionHealth(bind(connection, { proxyPoolId: "pool-1" }));

    expect(sends()).toBe(0);
    expect(result.valid).toBe(false);
    expectSanitized(result);
  });

  it.each([
    ["registry", { provider: "openai", apiKey: CREDENTIAL }],
    ["OpenCode Server", compatible("opencode-server")],
  ])("does not fall back when the strict %s proxy transport fails", async (_name, connection) => {
    db.getProxyPoolById.mockResolvedValue(pool());
    proxied.mockRejectedValue(new Error(`connect failed via ${PROXY_URL}`));

    const result = await probeConnectionHealth(bind(connection, { proxyPoolId: "pool-1" }));

    expect(result.valid).toBe(false);
    expect(proxied).toHaveBeenCalled();
    expect(sends()).toBe(proxied.mock.calls.length);
    expectSanitized(result);
  });

  it("blocks signed Bedrock on a strict route its SDK client cannot use", async () => {
    db.getProxyPoolById.mockResolvedValue(pool());
    const [, connection] = BRANCHES.at(-1);

    const result = await probeConnectionHealth(bind(connection, { proxyPoolId: "pool-1" }));

    expect(result).toEqual({
      valid: false, status: null, blocked: true,
      error: "Strict proxy routing is not supported for signed AWS probes",
    });
    expect(sends()).toBe(0);
    expectSanitized(result);
  });
});

describe("non-strict, direct and unbound routing is unchanged (#2806)", () => {
  it.each([
    ["an unbound connection", {}],
    ["__none__", { proxyPoolId: "__none__" }],
    ["a known non-strict inactive pool", { proxyPoolId: "pool-1" }],
    ["explicit OAuth direct mode", { proxyPoolId: "pool-1", oauthProxy: { mode: "direct" } }],
  ])("probes directly for %s", async (_name, binding) => {
    db.getProxyPoolById.mockResolvedValue(pool({ strictProxy: false, isActive: false }));

    const result = await probeConnectionHealth(bind({ provider: "openai", apiKey: CREDENTIAL }, binding));

    expect(result).toMatchObject({ valid: true, status: 200 });
    expect(direct).toHaveBeenCalledOnce();
    expect(sends()).toBe(1);
  });

  it("keeps a supplied null proxyConfig direct on the injected fetcher", async () => {
    const result = await probeConnectionHealth(
      { provider: "openai", apiKey: CREDENTIAL }, { fetcher: injected, proxyConfig: null });

    expect(result).toMatchObject({ valid: true, status: 200 });
    expect(injected).toHaveBeenCalledOnce();
    expect(sends()).toBe(1);
    expect(db.getProxyPoolById).not.toHaveBeenCalled();
  });

  it("keeps the OpenCode Server catalog direct for a non-strict pool", async () => {
    db.getProxyPoolById.mockResolvedValue(pool({ strictProxy: false }));

    const result = await probeConnectionHealth(
      bind(compatible("opencode-server"), { proxyPoolId: "pool-1" }));

    expect(result).toEqual({ valid: true, status: 200, error: null });
    expect(direct).toHaveBeenCalledOnce();
    expect(proxied).not.toHaveBeenCalled();
  });
});


describe("Bee registry health through real proxy routing", () => {
  it.each([pool(), relayPool()])("uses authenticated usage through the saved route", async (config) => {
    db.getProxyPoolById.mockResolvedValue(config);
    const result = await probeConnectionHealth(bind({ provider: "bee", apiKey: CREDENTIAL }, { proxyPoolId: "pool-1" }));
    expect(result).toMatchObject({ valid: true, status: 200 });
    expect(proxied).toHaveBeenCalledOnce();
    expect(direct).not.toHaveBeenCalled();
    const [url, init] = proxied.mock.calls[0];
    if (config.type === "http") {
      expect(url).toBe("https://api.bee.heossi.com/bee/usage");
      expect(init.dispatcher).toBeDefined();
    } else {
      expect(url).toBe("https://relay.invalid/");
      expect(init.headers.get("x-relay-path")).toBe("/bee/usage");
    }
  });
  it("does not fall back to direct when NO_PROXY excludes Bee", async () => {
    db.getProxyPoolById.mockResolvedValue(pool({ noProxy: "api.bee.heossi.com" }));
    const result = await probeConnectionHealth(bind({ provider: "bee", apiKey: CREDENTIAL }, { proxyPoolId: "pool-1" }));
    expect(result).toMatchObject({ valid: false, status: null, blocked: true });
    expect(sends()).toBe(0);
  });
});

describe("authenticated account probes through real saved proxy routing", () => {
  it.each([
    ["synap", "https://synap402.com/v1/", 404, {}, `Bearer ${CREDENTIAL}`],
    ["infron", "https://api.onerouter.pro/v1/balance", 200, { account_name: "fixture", credit_balance: 0 }, CREDENTIAL],
  ])("routes %s account validation without model-list or inference fallback", async (provider, url, status, body, authorization) => {
    db.getProxyPoolById.mockResolvedValue(pool());
    proxied.mockImplementation(async (_url, init) => Response.json(body, {
      status: provider === "synap" && !new Headers(init.headers).has("Authorization") ? 401 : status,
    }));
    const result = await probeConnectionHealth(bind({ provider, apiKey: CREDENTIAL }, { proxyPoolId: "pool-1" }));
    expect(result).toMatchObject({ valid: true, status });
    expect(proxied).toHaveBeenCalledTimes(provider === "synap" ? 2 : 1);
    const [target, init] = proxied.mock.calls[0];
    expect(target).toBe(url);
    expect(new Request(target, init).method).toBe("GET");
    expect(init.headers.Authorization).toBe(authorization);
    expect(init.body).toBeUndefined();
    expect(init.dispatcher).toBeDefined();
    expect(direct).not.toHaveBeenCalled();
  });
  it.each([
    ["synap", "synap402.com"],
    ["infron", "api.onerouter.pro"],
  ])("refuses direct or ambient fallback for strict %s exclusions", async (provider, noProxy) => {
    db.getProxyPoolById.mockResolvedValue(pool({ noProxy }));
    const result = await probeConnectionHealth(bind({ provider, apiKey: CREDENTIAL }, { proxyPoolId: "pool-1" }));
    expect(result).toMatchObject({ valid: false, status: null, blocked: true });
    expect(sends()).toBe(0);
  });
});

it("never accepts a broken relay's 404 as Synap authentication", async () => {
  db.getProxyPoolById.mockResolvedValue(relayPool());
  proxied.mockImplementation(async () => Response.json({}, { status: 404 }));
  const result = await probeConnectionHealth(bind({ provider: "synap", apiKey: CREDENTIAL }, { proxyPoolId: "pool-1" }));
  expect(result).toMatchObject({ valid: false, unavailable: true });
  expect(proxied).toHaveBeenCalledTimes(2);
  expect(proxied.mock.calls.every(([url]) => url === "https://relay.invalid/")).toBe(true);
  expect(new Headers(proxied.mock.calls[1][1].headers).has("Authorization")).toBe(false);
  expect(direct).not.toHaveBeenCalled();
});
