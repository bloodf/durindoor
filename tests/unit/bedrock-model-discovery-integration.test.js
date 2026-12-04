// Bedrock model discovery through the stored-connection model list and its capability flag.
// The dispatcher, route handlers, proxy resolution and AWS SDK signing run for real. The
// database, network transport and AWS profile resolver are closed mocks; identities are synthetic.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const network = vi.hoisted(() => ({ handler: null, calls: [] }));
const store = vi.hoisted(() => ({ connections: [], pools: {} }));
const aws = vi.hoisted(() => ({ resolve: null }));

vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  proxyAwareFetch: vi.fn(async (url, init, route) => {
    const call = { url: new URL(url), init, route, authorization: new Headers(init.headers).get("authorization") };
    network.calls.push(call);
    if (!network.handler) throw new Error("unexpected network call");
    return network.handler(call);
  }),
}));
vi.mock("@aws-sdk/credential-provider-ini", () => ({ fromIni: vi.fn(() => aws.resolve) }));
vi.mock("@/lib/localDb", async (importOriginal) => ({
  ...(await importOriginal()),
  getProxyPoolById: vi.fn(async (id) => store.pools[id] ?? null),
  getProviderConnectionById: vi.fn(async (id) => store.connections.find((row) => row.id === id) ?? null),
  getProviderConnections: vi.fn(async () => store.connections),
  getProviderNodes: vi.fn(async () => []),
  updateProviderConnection: vi.fn(),
  createProviderConnection: vi.fn(),
}));

const { fetchConnectionModels } = await import("../../src/app/api/providers/[id]/models/fetchConnectionModels.js");
const { GET: getModels } = await import("../../src/app/api/providers/[id]/models/route.js");
const { GET: listProviders, canDiscoverModels } = await import("@/app/api/providers/route.js");
const { isModelAutoSyncEligible } = await import("@/lib/modelAutoSync/runner.js");
const { getProviderModels } = await import("open-sse/config/providerModels.js");
const localDb = await import("@/lib/localDb");
const { fromIni } = await import("@aws-sdk/credential-provider-ini");

const connection = (id, fields = {}) => ({ id, provider: "bedrock", isActive: true, ...fields });
const bearer = (data = {}, key = "synthetic-bearer-key-a") => connection("bearer", { apiKey: key, providerSpecificData: { region: "us-west-2", ...data } });
const iam = (data = {}) => connection("static", { apiKey: "synthetic-aws-secret", providerSpecificData: { accessKeyId: "AKIASYNTHETIC001", region: "eu-central-1", ...data } });
const profile = (data = {}) => connection("profile", { providerSpecificData: { profile: "synthetic-only", ...data } });

const PROXY = { connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.synthetic.test:8080" };
const DIRECT = { oauthProxy: { mode: "direct" } };
const POOLS = {
  http: { id: "http", isActive: true, proxyUrl: "http://pool.synthetic.test:3128" },
  relay: { id: "relay", isActive: true, type: "vercel", proxyUrl: "https://relay.synthetic.test" },
};

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const awsError = (status, type) =>
  json({ message: "leaked synthetic-aws-secret synthetic-bearer-key-a", __type: type }, status, { "x-amzn-errortype": type });
const bedrock = ({ foundation, profiles } = {}) => (call) => call.url.pathname === "/foundation-models" ?
  foundation?.() ?? json({ modelSummaries: [{ modelId: "amazon.nova-micro-v1:0", modelName: "Nova Micro" }] }) :
  profiles?.() ?? json({ inferenceProfileSummaries: [{ inferenceProfileId: "us.amazon.nova-micro-v1:0", models: [] }] });

beforeEach(() => {
  vi.clearAllMocks();
  network.handler = bedrock();
  network.calls = [];
  store.connections = [];
  store.pools = POOLS;
  aws.resolve = vi.fn(async () => ({ accessKeyId: "AKIASYNTHETICPROFILE", secretAccessKey: "synthetic-profile-secret" }));
  for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy"]) {
    vi.stubEnv(name, "");
  }
  vi.stubEnv("AWS_EC2_METADATA_DISABLED", "true");
  vi.stubEnv("AWS_CONFIG_FILE", "/nonexistent/synthetic-config");
  vi.stubEnv("AWS_SHARED_CREDENTIALS_FILE", "/nonexistent/synthetic-credentials");
  vi.stubEnv("AWS_ACCESS_KEY_ID", "AKIAAMBIENTSYNTHETIC");
  vi.stubEnv("AWS_SECRET_ACCESS_KEY", "synthetic-ambient-secret");
  vi.stubEnv("AWS_BEARER_TOKEN_BEDROCK", "synthetic-ambient-bearer");
});

afterEach(() => vi.unstubAllEnvs());

describe("capability flag and dispatcher agree", () => {
  it.each([
    ["bearer key", bearer()],
    ["static keys", iam()],
    ["temporary keys with session token", { ...iam({ accessKeyId: "ASIASYNTHETIC002" }), sessionToken: "synthetic-session" }],
    ["bearer key through a proxy pool", bearer({ proxyPoolId: "http" })],
    ["profile without a proxy", profile()],
    ["profile with the empty pool marker", profile({ proxyPoolId: "__none__" })],
    ["profile with an explicit direct route", profile({ ...PROXY, ...DIRECT })],
    ["profile whose proxy excludes AWS", profile({ ...PROXY, connectionNoProxy: "amazonaws.com" })],
    ["profile in legacy mode ignoring a pool id", profile({ oauthProxy: { mode: "legacy" }, proxyPoolId: "http" })],
  ])("discovers with %s", async (_label, row) => {
    expect(canDiscoverModels(row)).toBe(true);
    expect(network.calls).toHaveLength(0);
    expect(aws.resolve).not.toHaveBeenCalled();

    const result = await fetchConnectionModels(row);
    expect(result.error).toBeUndefined();
    expect(result.models.map((model) => model.id)).toEqual(["amazon.nova-micro-v1:0", "us.amazon.nova-micro-v1:0"]);
  });

  it.each([
    ["no credentials", connection("none")],
    ["a blank key", connection("blank", { apiKey: "   " })],
    ["a key id without a secret", { ...iam(), apiKey: "" }],
    ["temporary keys without a session token", iam({ accessKeyId: "ASIASYNTHETIC003" })],
    ["a session token on a bearer key", { ...bearer(), sessionToken: "synthetic-session" }],
    ["a malformed profile name", profile({ profile: "not a profile" })],
    ["a profile behind a connection proxy", profile(PROXY)],
    ["a profile behind a proxy pool", profile({ proxyPoolId: "http" })],
    ["a profile behind a relay pool", profile({ proxyPoolId: "relay" })],
    ["a profile in strict pool mode", profile({ oauthProxy: { mode: "strict-pool", poolId: "http" } })],
    ["a profile with an unknown proxy mode", profile({ oauthProxy: { mode: "unknown" } })],
  ])("refuses %s before any request or profile resolution", async (_label, row) => {
    expect(canDiscoverModels(row)).toBe(false);

    const result = await fetchConnectionModels(row);
    expect(result.error).toEqual(expect.any(String));
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(result).not.toHaveProperty("models");
    expect(network.calls).toHaveLength(0);
    expect(aws.resolve).not.toHaveBeenCalled();
  });

  it("applies the environment proxy to the profile boundary", async () => {
    vi.stubEnv("HTTPS_PROXY", "http://env.synthetic.test:8080");
    expect(canDiscoverModels(profile())).toBe(false);
    expect(canDiscoverModels(profile(DIRECT))).toBe(true);
    expect(aws.resolve).not.toHaveBeenCalled();
    vi.mocked(fromIni).mockClear();
    await expect(fetchConnectionModels(profile())).resolves.toMatchObject({ status: 400, code: "ProfileRouteUnsupported" });
    expect(fromIni).not.toHaveBeenCalled();
    expect(network.calls).toHaveLength(0);
  });
});

describe("selected identity and route", () => {
  it("sends only the selected connection's bearer key to its regional control plane", async () => {
    for (const key of ["synthetic-bearer-key-a", "synthetic-bearer-key-b"]) {
      network.calls = [];
      await fetchConnectionModels(bearer({}, key));
      expect(network.calls.map((call) => call.authorization)).toEqual([`Bearer ${key}`, `Bearer ${key}`]);
      expect(new Set(network.calls.map((call) => call.url.origin))).toEqual(new Set(["https://bedrock.us-west-2.amazonaws.com"]));
    }
    expect(fromIni).not.toHaveBeenCalled();
  });

  it("signs with the selected static or profile identity and never sends the secret", async () => {
    await fetchConnectionModels(iam());
    await fetchConnectionModels(profile());
    const [fromStatic, , fromProfile] = network.calls;
    expect(fromStatic.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIASYNTHETIC001\//);
    expect(fromProfile.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIASYNTHETICPROFILE\//);
    expect(fromIni).toHaveBeenCalledWith({ profile: "synthetic-only" });
    expect(JSON.stringify(network.calls.map((call) => call.init.headers))).not.toContain("synthetic-aws-secret");
  });

  it("hands the resolved pool, relay and strict restrictions to the transport", async () => {
    await fetchConnectionModels(bearer({ proxyPoolId: "http" }));
    expect(network.calls.at(-1).route).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: POOLS.http.proxyUrl });
    await fetchConnectionModels(iam({ proxyPoolId: "relay" }));
    expect(network.calls.at(-1).route.vercelRelayUrl).toBe(POOLS.relay.proxyUrl);
    await fetchConnectionModels(bearer({ oauthProxy: { mode: "strict-pool", poolId: "missing" } }));
    expect(network.calls.at(-1).route).toMatchObject({ strictProxy: true, disableEnvProxy: true, connectionProxyEnabled: false });
  });
});

describe("stored legacy restrictions", () => {
  const RELAY = { vercelRelayUrl: "https://raw-relay.synthetic.test" };
  const STRICT = { strictProxy: true };
  const NO_ENV = { disableEnvProxy: true };

  it.each([
    ["strict proxy requirement", profile(STRICT)],
    ["relay", profile(RELAY)],
    ["strict proxy requirement in legacy mode", profile({ ...STRICT, oauthProxy: { mode: "legacy" } })],
    ["relay in legacy mode", profile({ ...RELAY, oauthProxy: { mode: "legacy" } })],
    ["strict requirement beside an excluded proxy", profile({ ...STRICT, ...PROXY, connectionNoProxy: "amazonaws.com" })],
  ])("refuses a profile with a stored %s before profile resolution or network", async (_label, row) => {
    expect(canDiscoverModels(row)).toBe(false);
    vi.mocked(fromIni).mockClear();

    await expect(fetchConnectionModels(row)).resolves.toMatchObject({ status: 400, code: "ProfileRouteUnsupported" });
    expect(fromIni).not.toHaveBeenCalled();
    expect(aws.resolve).not.toHaveBeenCalled();
    expect(network.calls).toHaveLength(0);
  });

  it("lets a stored environment proxy opt-out keep profile discovery direct", async () => {
    vi.stubEnv("HTTPS_PROXY", "http://env.synthetic.test:8080");
    expect(canDiscoverModels(profile(NO_ENV))).toBe(true);

    const result = await fetchConnectionModels(profile(NO_ENV));
    expect(result.error).toBeUndefined();
    expect(network.calls.at(-1).route).toMatchObject({ disableEnvProxy: true });
  });

  it.each([
    ["bearer", bearer],
    ["static", iam],
  ])("hands stored restrictions to the transport for %s credentials", async (_label, build) => {
    for (const restriction of [STRICT, RELAY, NO_ENV]) {
      await fetchConnectionModels(build(restriction));
      expect(network.calls.at(-1).route).toMatchObject(restriction);
    }
    await fetchConnectionModels(build({ ...PROXY, ...STRICT }));
    expect(network.calls.at(-1).route).toMatchObject({ ...PROXY, ...STRICT });
  });

  it.each(["direct", " direct "])("clears stale restrictions for explicit durable mode '%s'", async (mode) => {
    vi.stubEnv("HTTPS_PROXY", "http://env.synthetic.test:8080");
    const stale = { ...PROXY, ...STRICT, ...RELAY, oauthProxy: { mode } };
    for (const row of [profile(stale), bearer(stale), iam(stale)]) {
      expect(canDiscoverModels(row)).toBe(true);
      const result = await fetchConnectionModels(row);
      expect(result.error).toBeUndefined();
      expect(network.calls.at(-1).route).toMatchObject({
        connectionProxyEnabled: false,
        connectionProxyUrl: "",
        vercelRelayUrl: "",
        strictProxy: false,
        disableEnvProxy: true,
      });
    }
  });

  it("does not let a stored relay replace the selected pool or reopen a failed one", async () => {
    await fetchConnectionModels(bearer({ ...RELAY, proxyPoolId: "http" }));
    expect(network.calls.at(-1).route).toMatchObject({ connectionProxyUrl: POOLS.http.proxyUrl, vercelRelayUrl: "" });
    await fetchConnectionModels(bearer({ ...RELAY, oauthProxy: { mode: "strict-pool", poolId: "missing" } }));
    expect(network.calls.at(-1).route).toMatchObject({ vercelRelayUrl: "", strictProxy: true, disableEnvProxy: true });
  });
});

describe("public result", () => {
  it("projects descriptive rows only and changes no stored or executable catalog", async () => {
    const catalog = JSON.stringify(getProviderModels("bedrock"));
    const result = await fetchConnectionModels(iam());

    expect(Object.keys(result).sort()).toEqual(["connectionId", "models", "provider", "source"]);
    expect(result).toMatchObject({ provider: "bedrock", connectionId: "static", source: "provider_api" });
    expect(JSON.stringify(result)).not.toMatch(/synthetic-aws-secret|AKIASYNTHETIC/);
    expect(JSON.stringify(getProviderModels("bedrock"))).toBe(catalog);
    expect(localDb.updateProviderConnection).not.toHaveBeenCalled();
    expect(isModelAutoSyncEligible("bedrock")).toBe(false);
    expect(network.calls.map((call) => `${call.init.method} ${call.url.pathname}`)).toEqual([
      "GET /foundation-models",
      "GET /inference-profiles",
    ]);
  });

  it("keeps foundation rows with a sanitized warning when profiles fail", async () => {
    network.handler = bedrock({ profiles: () => awsError(500, "InternalServerException") });
    const result = await fetchConnectionModels(bearer());

    expect(result.models.map((model) => model.id)).toEqual(["amazon.nova-micro-v1:0"]);
    expect(result.warning).toBe("Bedrock inference profiles unavailable (InternalServerException)");
  });

  it.each([
    ["refused credentials", { foundation: () => awsError(403, "AccessDeniedException") }, 403, "AccessDeniedException"],
    ["refused profile listing", { profiles: () => awsError(403, "AccessDeniedException") }, 403, "AccessDeniedException"],
    ["throttling", { foundation: () => awsError(429, "ThrottlingException") }, 429, "ThrottlingException"],
    ["an upstream failure", { foundation: () => awsError(500, "InternalServerException") }, 502, "InternalServerException"],
    ["a missing model list", { foundation: () => json({}) }, 502, "InvalidResponse"],
    ["a transport failure", { foundation: () => { throw new Error("synthetic-bearer-key-a"); } }, 502, "TransportUnavailable"],
  ])("reports %s as an error, not an empty list, without retrying", async (_label, responses, status, code) => {
    network.handler = bedrock(responses);
    const result = await fetchConnectionModels(bearer());

    expect(result).toEqual({ error: expect.any(String), status, code });
    expect(result.error).not.toMatch(/synthetic|leaked/);
    expect(network.calls).toHaveLength(responses.profiles ? 2 : 1);
  });

  it("replaces an unexpected error with a fixed message", async () => {
    const row = bearer();
    Object.defineProperty(row, "sessionToken", { get() { throw new Error("synthetic-bearer-key-a"); } });
    await expect(fetchConnectionModels(row)).resolves.toEqual({ error: "Bedrock model discovery failed", status: 502 });
    expect(network.calls).toHaveLength(0);
  });

  it("forwards the caller's abort signal", async () => {
    const controller = new AbortController();
    network.handler = () => new Promise(() => {});
    const pending = fetchConnectionModels(bearer(), { signal: controller.signal });
    await vi.waitFor(() => expect(network.calls).toHaveLength(1));
    controller.abort();

    await expect(pending).resolves.toMatchObject({ status: 499, code: "AbortError" });
    expect(network.calls[0].init.signal.aborted).toBe(true);
    await expect(fetchConnectionModels(bearer(), { signal: controller.signal })).resolves.toMatchObject({ status: 499 });
    expect(network.calls).toHaveLength(1);
  });
});

describe("route handlers", () => {
  const request = (init) => new Request("http://localhost/api/providers/bearer/models", init);
  const params = { params: Promise.resolve({ id: "bearer" }) };

  it("serves the model list and the sanitized failure from GET /api/providers/[id]/models", async () => {
    store.connections = [bearer()];
    const ok = await getModels(request(), params);
    expect(ok.status).toBe(200);
    await expect(ok.json()).resolves.toMatchObject({ provider: "bedrock", connectionId: "bearer", source: "provider_api" });

    network.handler = bedrock({ foundation: () => awsError(403, "AccessDeniedException") });
    const refused = await getModels(request(), params);
    expect(refused.status).toBe(403);
    await expect(refused.json()).resolves.toEqual({
      error: "Bedrock refused the credentials for model discovery",
      code: "AccessDeniedException",
    });
  });

  it("stops discovery when the incoming request is aborted", async () => {
    store.connections = [bearer()];
    network.handler = () => new Promise(() => {});
    const controller = new AbortController();
    const pending = getModels(request({ signal: controller.signal }), params);
    await vi.waitFor(() => expect(network.calls).toHaveLength(1));
    controller.abort();

    expect((await pending).status).toBe(499);
    expect(network.calls[0].init.signal.aborted).toBe(true);
  });

  it("publishes the capability flag in the provider list", async () => {
    store.connections = [bearer(), profile(PROXY)];
    const body = await (await listProviders(new Request("http://localhost/api/providers"))).json();

    expect(body.connections.map((row) => [row.id, row.canDiscoverModels])).toEqual([["bearer", true], ["profile", false]]);
    expect(JSON.stringify(body)).not.toContain("synthetic-bearer-key-a");
    expect(network.calls).toHaveLength(0);
  });
});
