import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleFetchCore, parseContext7LibraryId } from "open-sse/handlers/fetch/index.js";
import { normalizeSearchResponse } from "open-sse/handlers/search/normalizers.js";
import { isValidContext7LibraryId } from "open-sse/shared/context7LibraryId.js";

// Inert route fixtures for the public /v1/web/fetch handler (#2775). Only the
// persistence/auth/DNS edges are replaced; the real route, admission,
// per-provider target validation, account loop and handleFetchCore run. No
// real DNS, network, credentials or user database is touched: the outbound
// transport is globalThis.fetch, replaced per test.
const route = vi.hoisted(() => ({
  combos: [],
  settings: {},
  defaultModels: [],
  clientAuth: { ok: true, apiKeyId: "key-1", billingEpoch: 1 },
  policyError: null,
  credentials: vi.fn(),
  noAuth: vi.fn(),
  markUnavailable: vi.fn(async () => ({ shouldFallback: false })),
  recordUsage: vi.fn(async (_key, response) => response),
  policy: vi.fn(),
  dnsGuard: vi.fn(),
}));

vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(async () => route.settings),
  getCombos: vi.fn(async () => route.combos),
  getComboForModel: vi.fn(async (name) => route.combos.find((combo) => combo.name === name)),
  getApiKeyByKey: vi.fn(async () => null),
  getProviderConnections: vi.fn(async () => []),
}));
vi.mock("../../src/sse/services/auth.js", () => ({
  resolveClientApiKey: vi.fn(async () => ({ apiKey: "client-key", auth: route.clientAuth })),
  getProviderCredentialsWithQuotaPreflight: route.credentials,
  getNoAuthProviderCredentials: route.noAuth,
  markAccountUnavailable: route.markUnavailable,
  clearAccountError: vi.fn(),
  projectProviderCredentials: vi.fn(),
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: route.policy,
  recordApiKeyUsageForResponse: route.recordUsage,
}));
vi.mock("../../src/sse/services/tokenRefresh.js", () => ({
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(),
}));
vi.mock("../../src/sse/services/model.js", () => ({
  filterDisabledComboModels: async (models) => models,
  getAutoComboCatalog: vi.fn(),
  getModelInfo: vi.fn(),
}));
vi.mock("../../src/sse/services/mediaRoutes.js", () => ({
  wantsDefaultRoute: (provider) => !provider,
  resolveMediaRoute: vi.fn(async () => ({ models: route.defaultModels })),
  defaultRouteComboOptions: (kind) => ({
    comboName: `media-route:${kind}`, comboStrategy: "fallback", autoSwitch: false, checkEmptyBody: false, comboMembers: [],
  }),
}));
vi.mock("../../src/sse/utils/requestCorrelation.js", () => ({
  getRequestId: () => "request",
  withRequestCorrelation: (handler) => handler,
}));
vi.mock("../../open-sse/utils/ssrfGuard.js", async (importOriginal) => ({
  ...(await importOriginal()),
  assertPublicUrlResolved: route.dnsGuard,
}));
// The route resolves the policy through the app combo adapter
// (src/sse/services/combo.js), which binds its own DB lookup per call. Only
// that routing lookup is replaced; every other app/core combo binding stays real.
vi.mock("@/sse/services/combo.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getComboRoutingPolicy: vi.fn(async () => null),
}));

/**
 * Context7 library references (OmniRoute #20839, merged as
 * b748429cf5b3aeb142a708fd3e8751b6918b9dc8).
 *
 * The fetch executor and the search normalizer must accept the same library
 * ids: exactly two path-safe segments ("/owner/repo"), each starting with an
 * alphanumeric character, with single interior dots allowed.
 *
 * #2775: the fetch handler validates the user-supplied `url` as a generic
 * outbound URL before it reaches the Context7 executor. A Context7 reference
 * is a library id, not a fetch target, so every shorthand form
 * ("/owner/repo", "owner/repo", "context7.com/owner/repo") was rejected at
 * that generic boundary while the shared library-id grammar already accepted
 * it. The reference is now normalized with that grammar before the generic
 * validation, and the guard validates the canonical fixed context7.com
 * target instead of a client-controlled host.
 */

const CONTEXT7_FETCH_CONFIG = {
  formats: ["markdown"],
  timeoutMs: 15000,
  costPerQuery: 0,
};

const originalFetch = globalThis.fetch;

function context7Fetch(url, credentials = {}) {
  return handleFetchCore({
    url,
    provider: "context7",
    providerConfig: CONTEXT7_FETCH_CONFIG,
    credentials,
  });
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("Context7 library reference grammar", () => {
  it.each([
    ["https://context7.com/reactjs/react.dev", "/reactjs/react.dev"],
    ["http://context7.com/reactjs/react.dev", "/reactjs/react.dev"],
    ["https://www.context7.com/reactjs/react.dev", "/reactjs/react.dev"],
    ["www.context7.com/reactjs/react.dev", "/reactjs/react.dev"],
    ["context7.com/reactjs/react.dev", "/reactjs/react.dev"],
    ["/reactjs/react.dev", "/reactjs/react.dev"],
    ["reactjs/react.dev", "/reactjs/react.dev"],
    ["reactjs/react.dev/", "/reactjs/react.dev"],
    ["https://context7.com/vercel/next.js/", "/vercel/next.js"],
    ["/some-org/some_repo", "/some-org/some_repo"],
    ["/facebook/react", "/facebook/react"],
    ["/owner-name/repo-name.2", "/owner-name/repo-name.2"],
    ["  /reactjs/react.dev  ", "/reactjs/react.dev"],
  ])("parses %s into the canonical id %s", (input, expected) => {
    expect(parseContext7LibraryId(input)).toBe(expected);
  });

  it.each([
    ["/owner/.."],
    ["/owner/."],
    ["/owner/../evil"],
    ["/../evil/x"],
    ["/owner/repo/extra"],
    ["/owner//repo"],
    ["/owner/repo//"],
    ["/only-one"],
    ["/owner"],
    ["/-owner/repo"],
    ["/owner/-repo"],
    ["/.owner/repo"],
    ["/owner/repo."],
    ["/foo..bar/baz"],
    ["/foo/bar..baz"],
    ["https://example.com/owner/repo"],
    ["https://context7.com.evil.test/owner/repo"],
    ["ftp://context7.com/owner/repo"],
    ["/owner/repo?type=txt"],
    ["/owner/repo#frag"],
    [""],
    ["/"],
    ["owner"],
  ])("rejects %s", (input) => {
    expect(parseContext7LibraryId(input)).toBeNull();
  });

  it.each([[null], [undefined], [42], [{}], [[]]])("rejects the non-string input %s", (input) => {
    expect(parseContext7LibraryId(input)).toBeNull();
  });

  it("keeps the fetch parser and the search normalizer on one grammar", () => {
    const candidates = [
      "/reactjs/react.dev",
      "/vercel/next.js",
      "/some-org/some_repo",
      "/owner/..",
      "/-owner/repo",
      "/owner/repo/extra",
      "/foo..bar/baz",
      "/owner/repo.",
      "/only-one",
    ];
    const normalized = normalizeSearchResponse(
      "context7",
      { results: candidates.map((id) => ({ id, title: id, description: "" })) },
      "react",
      "web"
    );
    const published = normalized.results.map((result) => result.url.replace("https://context7.com", ""));
    const acceptedByFetch = candidates.filter((id) => parseContext7LibraryId(id) === id);

    expect(published).toEqual(acceptedByFetch);
    expect(published.every((id) => isValidContext7LibraryId(id))).toBe(true);
    expect(published).toEqual(["/reactjs/react.dev", "/vercel/next.js", "/some-org/some_repo"]);
  });

  it("rejects an out-of-grammar reference before contacting Context7", async () => {
    globalThis.fetch = vi.fn();

    const result = await context7Fetch("https://context7.com/owner/..");

    expect(result.success).toBe(false);
    expect(result.status).toBe(400);
    expect(result.error).toContain("Context7 fetch expects a library reference");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("keeps the endpoint construction and the optional bearer credential unchanged", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => "# Context7 docs",
    });

    const result = await context7Fetch("https://context7.com/reactjs/react.dev", { apiKey: "ctx7sk-test" });

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = globalThis.fetch.mock.calls[0];
    expect(calledUrl).toBe("https://context7.com/api/v1/reactjs/react.dev?type=llms.txt");
    expect(init.headers.Authorization).toBe("Bearer ctx7sk-test");
    expect(result.success).toBe(true);
    expect(result.data.url).toBe("https://context7.com/reactjs/react.dev");
  });

  it("sends no Authorization header when no key is configured", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => "# Context7 docs",
    });

    const result = await context7Fetch("https://context7.com/reactjs/react.dev");

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [, init] = globalThis.fetch.mock.calls[0];
    expect(init.headers.Authorization).toBeUndefined();
    expect(result.success).toBe(true);
  });
});

// The handler boundary (#2775): a Context7 reference is admitted at the
// library-id boundary, and the transport only ever sees the fixed
// context7.com upstream target.
describe("Context7 handler reference boundary (#2775)", () => {
  const CONTEXT7_UPSTREAM = "https://context7.com/api/v1/reactjs/react.dev?type=llms.txt";
  const CONTEXT7_CANONICAL_PAGE = "https://context7.com/reactjs/react.dev";

  function inertTransport() {
    return vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => "# Context7 docs",
    });
  }

  it.each([
    ["https://context7.com/reactjs/react.dev"],
    ["http://context7.com/reactjs/react.dev"],
    ["https://www.context7.com/reactjs/react.dev"],
    ["www.context7.com/reactjs/react.dev"],
    ["context7.com/reactjs/react.dev"],
    ["https://context7.com/reactjs/react.dev/"],
    ["/reactjs/react.dev"],
    ["/reactjs/react.dev/"],
    ["reactjs/react.dev"],
    ["reactjs/react.dev/"],
    ["  /reactjs/react.dev  "],
  ])("admits the shorthand reference %s at the library-id boundary", async (reference) => {
    const transport = inertTransport();
    globalThis.fetch = transport;

    const result = await context7Fetch(reference);

    expect(result.success).toBe(true);
    expect(result.status).toBeUndefined();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][0]).toBe(CONTEXT7_UPSTREAM);
    expect(result.data.url).toBe(CONTEXT7_CANONICAL_PAGE);
    expect(result.data.title).toBe("Context7 docs: /reactjs/react.dev");
  });

  it("sends the same fixed upstream URL for a shorthand reference and for the full URL", async () => {
    const transport = inertTransport();
    globalThis.fetch = transport;

    const shorthand = await context7Fetch("/reactjs/react.dev");
    const full = await context7Fetch("https://context7.com/reactjs/react.dev");

    expect(shorthand.success).toBe(true);
    expect(full.success).toBe(true);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[0][0]).toBe(CONTEXT7_UPSTREAM);
    expect(transport.mock.calls[1][0]).toBe(CONTEXT7_UPSTREAM);
    // The host is fixed by the provider, never taken from the reference.
    for (const call of transport.mock.calls) {
      expect(new URL(call[0]).host).toBe("context7.com");
    }
  });

  it("returns the same library result for a shorthand reference and for the full URL", async () => {
    globalThis.fetch = inertTransport();

    const shorthand = await context7Fetch("/reactjs/react.dev");
    const full = await context7Fetch("https://context7.com/reactjs/react.dev");

    expect(shorthand.data.url).toBe(full.data.url);
    expect(shorthand.data.title).toBe(full.data.title);
    expect(shorthand.data.content).toEqual(full.data.content);
    expect(shorthand.data.content.format).toBe("markdown");
    expect(shorthand.data.content.text).toBe("# Context7 docs");
  });

  it.each([
    ["/owner/.."],
    ["/owner/../evil"],
    ["/owner/repo/extra"],
    ["https://context7.com/owner/.."],
    ["https://example.com/owner/repo"],
    ["https://context7.com.evil.test/owner/repo"],
    ["ftp://context7.com/owner/repo"],
    ["http://127.0.0.1:8080/owner/repo"],
    ["http://169.254.169.254/owner/repo"],
  ])("rejects the invalid reference %s before any transport call", async (reference) => {
    const transport = vi.fn();
    globalThis.fetch = transport;

    const result = await context7Fetch(reference);

    expect(result.success).toBe(false);
    expect(result.status).toBe(400);
    expect(result.error).toContain("Context7 fetch expects a library reference");
    expect(transport).not.toHaveBeenCalled();
  });

  it("keeps the generic private-URL protection for every other provider", async () => {
    const transport = vi.fn();
    globalThis.fetch = transport;

    const result = await handleFetchCore({
      url: "http://127.0.0.1:8080/private",
      provider: "jina-reader",
      providerConfig: { formats: ["markdown"], timeoutMs: 15000 },
      credentials: { apiKey: "jina-test-key" },
    });

    expect(result.success).toBe(false);
    expect(result.status).toBe(403);
    expect(result.error).toContain("Blocked private or local provider URL");
    expect(transport).not.toHaveBeenCalled();
  });

  it("keeps the generic metadata-endpoint protection for every other provider", async () => {
    const transport = vi.fn();
    globalThis.fetch = transport;

    const result = await handleFetchCore({
      url: "http://169.254.169.254/latest/meta-data",
      provider: "jina-reader",
      providerConfig: { formats: ["markdown"], timeoutMs: 15000 },
      credentials: { apiKey: "jina-test-key" },
    });

    expect(result.success).toBe(false);
    expect(result.status).toBe(403);
    expect(transport).not.toHaveBeenCalled();
  });
});

// The public route boundary (#2775): /v1/web/fetch validates `url` for the
// concrete provider it resolved — direct id, alias, default route or combo
// member — never for the caller's label. Context7 admits strict library
// references and dispatches only to the fixed Context7 endpoint; every other
// provider keeps the absolute-URL + resolved-DNS public-host contract.
describe("public /v1/web/fetch Context7 reference boundary (#2775)", () => {
  const CONTEXT7_UPSTREAM = "https://context7.com/api/v1/reactjs/react.dev?type=llms.txt";
  const CONTEXT7_SECRET = "ctx7sk-route-fixture";
  const CONTEXT7_CONNECTION = { connectionId: "c7-conn", connectionName: "c7", apiKey: CONTEXT7_SECRET };
  const JINA_CONNECTION = { connectionId: "jina-conn", connectionName: "jina", apiKey: "jina-route-fixture" };

  let handleFetch;
  let transport;

  beforeEach(async () => {
    ({ handleFetch } = await import("../../src/sse/handlers/fetch.js"));
    route.combos = [];
    route.settings = {};
    route.defaultModels = [];
    route.clientAuth = { ok: true, apiKeyId: "key-1", billingEpoch: 1 };
    route.credentials.mockReset();
    route.noAuth.mockReset();
    route.markUnavailable.mockClear();
    route.recordUsage.mockClear();
    route.policy.mockReset().mockImplementation(async () => route.policyError);
    route.policyError = null;
    // Synthetic DNS guard: private/metadata literals "resolve internal".
    route.dnsGuard.mockReset().mockImplementation(async (target) => {
      const host = new URL(target).hostname;
      if (host === "127.0.0.1" || host.startsWith("169.254.") || host === "attacker.internal") {
        throw new Error(`URL resolves to an internal host: ${host}`);
      }
    });
    route.credentials.mockImplementation(async (providerId, excluded) => {
      if (providerId === "context7" && !excluded.has("c7-conn")) return CONTEXT7_CONNECTION;
      if (providerId === "jina-reader" && !excluded.has("jina-conn")) return JINA_CONNECTION;
      return null;
    });
    transport = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "text/plain" }),
      text: async () => "# Context7 docs",
      json: async () => ({}),
    }));
    globalThis.fetch = transport;
  });

  function post(body) {
    return handleFetch(new Request("http://localhost/v1/web/fetch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }));
  }

  function expectOnlyContext7Dispatch() {
    expect(transport).toHaveBeenCalledTimes(1);
    const [target, init] = transport.mock.calls[0];
    expect(target).toBe(CONTEXT7_UPSTREAM);
    expect(new URL(target).host).toBe("context7.com");
    // The credential rides only in the Authorization header.
    expect(target).not.toContain(CONTEXT7_SECRET);
    expect(init.headers.Authorization).toBe(`Bearer ${CONTEXT7_SECRET}`);
  }

  it.each([
    ["https://context7.com/reactjs/react.dev"],
    ["context7.com/reactjs/react.dev"],
    ["www.context7.com/reactjs/react.dev"],
    ["/reactjs/react.dev"],
    ["/reactjs/react.dev/"],
    ["reactjs/react.dev"],
  ])("serves the Context7 reference %s through the real route", async (reference) => {
    const response = await post({ provider: "context7", url: reference });

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.url).toBe("https://context7.com/reactjs/react.dev");
    expect(data.content.text).toBe("# Context7 docs");
    expectOnlyContext7Dispatch();
    // The caller's reference is never DNS-resolved: the host is fixed.
    expect(route.dnsGuard).not.toHaveBeenCalled();
    // Per-key ACL still runs for the resolved provider, and usage is recorded.
    expect(route.policy).toHaveBeenCalledWith(expect.any(Request), "context7/fetch", "client-key");
    expect(route.recordUsage).toHaveBeenCalledTimes(1);
    expect(route.recordUsage.mock.calls[0][2]).toMatchObject({ provider: "context7", billingEpoch: 1, apiKeyId: "key-1" });
  });

  it("resolves a provider alias and the advertised model id to Context7 before validating", async () => {
    for (const model of ["ctx7", "c7", "context7/fetch"]) {
      transport.mockClear();
      const response = await post({ model, url: "/reactjs/react.dev" });
      expect(response.status).toBe(200);
      expectOnlyContext7Dispatch();
    }
  });

  it("validates the default-route member as the resolved Context7 provider", async () => {
    route.defaultModels = ["context7"];

    const response = await post({ url: "reactjs/react.dev" });

    expect(response.status).toBe(200);
    expectOnlyContext7Dispatch();
  });

  it.each([
    ["/owner/../evil"],
    ["/owner/repo/extra"],
    ["https://example.com/owner/repo"],
    ["https://context7.com.evil.test/owner/repo"],
    ["ftp://context7.com/owner/repo"],
    ["http://127.0.0.1:8080/owner/repo"],
    ["http://169.254.169.254/owner/repo"],
  ])("rejects the invalid Context7 reference %s before credentials or dispatch", async (reference) => {
    const response = await post({ provider: "context7", url: reference });

    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("Context7 fetch expects a library reference");
    expect(route.credentials).not.toHaveBeenCalled();
    expect(route.markUnavailable).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
    expect(route.recordUsage).not.toHaveBeenCalled();
  });

  it("keeps null, missing and non-string url rejections ahead of provider resolution", async () => {
    for (const url of [undefined, null, "", 42]) {
      const response = await post({ provider: "context7", url });
      expect(response.status).toBe(400);
      expect((await response.json()).error.message).toBe("Missing required field: url");
    }
    expect(route.credentials).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it("keeps the absolute-URL contract for a non-Context7 provider given a shorthand", async () => {
    const response = await post({ provider: "jina-reader", url: "/reactjs/react.dev" });

    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toBe("Invalid URL format");
    expect(route.credentials).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    ["http://127.0.0.1:8080/private"],
    ["http://169.254.169.254/latest/meta-data"],
    ["https://attacker.internal/context7.com/reactjs/react.dev"],
  ])("keeps the resolved-DNS public-host guard for a non-Context7 provider (%s)", async (target) => {
    const response = await post({ provider: "jina-reader", url: target });

    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("resolves to an internal host");
    expect(route.dnsGuard).toHaveBeenCalledWith(target);
    expect(route.credentials).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it("does not let a combo named like Context7 bypass its members' URL rules", async () => {
    route.combos = [{ name: "context7-docs", models: ["jina-reader"] }];

    const shorthand = await post({ model: "context7-docs", url: "/reactjs/react.dev" });
    expect(shorthand.status).toBe(400);
    expect((await shorthand.json()).error.message).toBe("Invalid URL format");

    const privateTarget = await post({ model: "context7-docs", url: "http://169.254.169.254/latest" });
    expect(privateTarget.status).toBe(400);
    expect((await privateTarget.json()).error.message).toContain("resolves to an internal host");

    expect(route.credentials).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it("validates each resolved combo member: the generic member rejects, Context7 serves", async () => {
    route.combos = [{ name: "docs-fallback", models: ["jina-reader", "context7"] }];

    const response = await post({ model: "docs-fallback", url: "/reactjs/react.dev" });

    expect(response.status).toBe(200);
    expect((await response.json()).url).toBe("https://context7.com/reactjs/react.dev");
    expectOnlyContext7Dispatch();
    // The jina member was rejected at validation, before any account selection.
    expect(route.credentials.mock.calls.map(([providerId]) => providerId)).toEqual(["context7"]);
    expect(route.markUnavailable).not.toHaveBeenCalled();
  });

  it("keeps per-key ACL and admission in front of Context7 dispatch", async () => {
    route.policyError = new Response(JSON.stringify({ error: { message: "denied" } }), { status: 403 });
    const denied = await post({ provider: "context7", url: "/reactjs/react.dev" });
    expect(denied.status).toBe(403);

    route.policyError = null;
    route.clientAuth = { ok: false, reason: "invalid" };
    const unauthenticated = await post({ provider: "context7", url: "/reactjs/react.dev" });
    expect(unauthenticated.status).toBe(401);

    expect(route.credentials).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });
});
