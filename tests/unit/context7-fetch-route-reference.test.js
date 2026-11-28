import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Public web-fetch route for Context7 library references (#2775).
 *
 * The real route and the real fetch core run together. DNS answers, the
 * transport, auth, settings, and the database are inert stand-ins. The
 * shared library-id parser, the public URL/DNS guard, and the core outbound
 * URL guard stay on their real implementations.
 */

const CONTEXT7_UPSTREAM = "https://context7.com/api/v1/reactjs/react.dev?type=llms.txt";
const CONTEXT7_PAGE = "https://context7.com/reactjs/react.dev";
const PUBLIC_ADDRESS = "93.184.216.34";

const mocks = vi.hoisted(() => ({
  clearAccountError: vi.fn(),
  combos: [],
  deniedHosts: new Map(),
  enforceApiKeyModelPolicy: vi.fn(async () => null),
  getNoAuthProviderCredentials: vi.fn(),
  getProviderCredentials: vi.fn(),
  log: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), request: vi.fn(), warn: vi.fn() },
  lookup: vi.fn(),
  markAccountUnavailable: vi.fn(),
  recordApiKeyUsageForResponse: vi.fn(async (_apiKey, response) => response),
}));

vi.mock("node:dns", () => ({
  default: { promises: { lookup: (...args) => mocks.lookup(...args) }, lookup: (...args) => mocks.lookup(...args) },
  lookup: (...args) => mocks.lookup(...args),
  promises: { lookup: (...args) => mocks.lookup(...args) },
}));
vi.mock("@/lib/localDb", () => ({
  getApiKeyByKey: vi.fn(async () => null),
  getComboByName: vi.fn(async (name) => mocks.combos.find((combo) => combo.name === name) || null),
  getComboForModel: vi.fn(async (name) => mocks.combos.find((combo) => combo.name === name) || null),
  getCombos: vi.fn(async () => mocks.combos),
  getProviderConnections: vi.fn(async () => []),
  getSettings: vi.fn(async () => ({ requireApiKey: false })),
}));
vi.mock("../../src/sse/services/auth.js", () => ({
  clearAccountError: mocks.clearAccountError,
  getNoAuthProviderCredentials: mocks.getNoAuthProviderCredentials,
  getProviderCredentialsWithQuotaPreflight: mocks.getProviderCredentials,
  markAccountUnavailable: mocks.markAccountUnavailable,
  projectProviderCredentials: vi.fn((connection) => connection),
  resolveClientApiKey: vi.fn(async () => ({ apiKey: null, auth: { ok: true, apiKeyId: "local", billingEpoch: 1 } })),
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: mocks.enforceApiKeyModelPolicy,
  recordApiKeyUsageForResponse: mocks.recordApiKeyUsageForResponse,
}));
vi.mock("../../src/sse/services/tokenRefresh.js", () => ({
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(),
}));
vi.mock("../../src/sse/services/model.js", () => ({
  filterDisabledComboModels: async (models) => models,
  getAutoComboCatalog: vi.fn(),
}));
vi.mock("../../src/sse/utils/logger.js", () => mocks.log);

import { resetComboScoring } from "open-sse/services/combo.js";
import { handleFetch } from "../../src/sse/handlers/fetch.js";

const originalFetch = globalThis.fetch;

function credentialsFor(provider) {
  return {
    connectionId: `${provider}-connection`,
    connectionName: provider,
    provider,
    apiKey: "",
    isActive: true,
  };
}

function routeRequest(body, init = {}) {
  return new Request("http://localhost/v1/web/fetch", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    ...init,
  });
}

function stableResult(data) {
  const { metrics, ...rest } = data;
  return rest;
}

async function readError(response) {
  const body = await response.json();
  return body.error.message;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.combos = [];
  mocks.deniedHosts = new Map();
  mocks.lookup.mockImplementation(async (host) => {
    const denied = mocks.deniedHosts.get(host);
    return [{ address: denied || PUBLIC_ADDRESS, family: 4 }];
  });
  mocks.getProviderCredentials.mockImplementation(async (provider) => credentialsFor(provider));
  mocks.getNoAuthProviderCredentials.mockResolvedValue(null);
  mocks.markAccountUnavailable.mockResolvedValue({ shouldFallback: false });
  globalThis.fetch = vi.fn(async () => ({
    ok: true,
    status: 200,
    text: async () => "# Context7 docs",
  }));
  resetComboScoring("context7");
  resetComboScoring("library-docs");
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("public Context7 fetch references", () => {
  it.each([
    ["context7", "https://context7.com/reactjs/react.dev"],
    ["context7/fetch", "/reactjs/react.dev"],
    ["ctx7", "context7.com/reactjs/react.dev"],
    ["c7", "reactjs/react.dev"],
    ["context7", "  /reactjs/react.dev  "],
    ["context7", "https://www.context7.com/reactjs/react.dev/"],
    ["context7", "http://context7.com/reactjs/react.dev"],
    ["context7", "www.context7.com/reactjs/react.dev"],
  ])("routes %s reference %s to the fixed Context7 upstream", async (provider, url) => {
    const response = await handleFetch(routeRequest({ provider, url }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(globalThis.fetch.mock.calls[0][0]).toBe(CONTEXT7_UPSTREAM);
    expect(new URL(globalThis.fetch.mock.calls[0][0]).host).toBe("context7.com");
    expect(globalThis.fetch.mock.calls[0][1].headers.Authorization).toBeUndefined();
    expect(mocks.lookup).toHaveBeenCalledWith("context7.com", { all: true, verbatim: true });
    expect(mocks.lookup.mock.calls.every((call) => call[0] === "context7.com")).toBe(true);
    expect(mocks.getProviderCredentials).toHaveBeenCalledWith(
      "context7",
      expect.any(Set),
      null,
      expect.objectContaining({ webFetch: true }),
    );
    expect(mocks.getNoAuthProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.recordApiKeyUsageForResponse).toHaveBeenCalledWith(
      null,
      expect.any(Response),
      expect.objectContaining({ provider: "context7", model: "fetch", modality: "webFetch" }),
    );
    expect(stableResult(body)).toMatchObject({
      provider: "context7",
      url: CONTEXT7_PAGE,
      title: "Context7 docs: /reactjs/react.dev",
      content: { format: "markdown", text: "# Context7 docs", length: 15 },
    });
  });

  it("returns the same result for a direct full URL and an advertised shorthand", async () => {
    const full = await handleFetch(routeRequest({
      provider: "context7",
      url: "https://context7.com/reactjs/react.dev",
    }));
    const shorthand = await handleFetch(routeRequest({
      model: "context7/fetch",
      url: "/reactjs/react.dev",
    }));

    expect(full.status).toBe(200);
    expect(shorthand.status).toBe(200);
    expect(stableResult(await full.json())).toEqual(stableResult(await shorthand.json()));
    expect(globalThis.fetch.mock.calls.map((call) => call[0])).toEqual([CONTEXT7_UPSTREAM, CONTEXT7_UPSTREAM]);
  });

  it("validates a combo member by its resolved provider, not the combo name", async () => {
    mocks.combos = [{ id: "combo-context7", name: "context7", models: ["jina-reader", "ctx7"] }];

    const response = await handleFetch(routeRequest({
      provider: "context7",
      url: "/reactjs/react.dev",
    }));

    expect(response.status).toBe(200);
    expect(stableResult(await response.json()).url).toBe(CONTEXT7_PAGE);
    expect(mocks.enforceApiKeyModelPolicy.mock.calls.map((call) => call[1])).toEqual([
      "jina-reader/fetch",
      "context7/fetch",
    ]);
    expect(mocks.getProviderCredentials.mock.calls.map((call) => call[0])).toEqual(["context7"]);
    expect(mocks.log.warn).toHaveBeenCalledWith("FETCH", "Invalid URL", { url: "/reactjs/react.dev" });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(globalThis.fetch.mock.calls[0][0]).toBe(CONTEXT7_UPSTREAM);
  });

  it("keeps a non-Context7 combo member on its own guard", async () => {
    mocks.combos = [{ id: "combo-library", name: "library-docs", models: ["context7", "jina-reader"] }];

    const response = await handleFetch(routeRequest({
      provider: "library-docs",
      url: "http://127.0.0.1/secret",
    }));

    expect(response.status).toBe(400);
    expect(await readError(response)).toContain("Context7 fetch expects a library reference");
    expect(mocks.enforceApiKeyModelPolicy.mock.calls.map((call) => call[1])).toEqual([
      "context7/fetch",
      "jina-reader/fetch",
    ]);
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.getNoAuthProviderCredentials).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(mocks.log.warn).toHaveBeenCalledWith("FETCH", "Blocked URL", { url: "http://127.0.0.1/secret" });
  });
});

describe("public fetch target rejection", () => {
  it.each([
    ["https://context7.com/owner/.."],
    ["/owner/../evil"],
    ["https://example.com/owner/repo"],
    ["https://context7.com.evil.test/owner/repo"],
    ["ftp://context7.com/owner/repo"],
    ["http://127.0.0.1/owner/repo"],
    ["http://169.254.169.254/latest/meta-data"],
  ])("rejects Context7 grammar %s before transport and credentials", async (url) => {
    const response = await handleFetch(routeRequest({ provider: "context7", url }));

    expect(response.status).toBe(400);
    expect(await readError(response)).toContain("Context7 fetch expects a library reference");
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.getNoAuthProviderCredentials).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("rejects a non-Context7 shorthand before transport and credentials", async () => {
    const response = await handleFetch(routeRequest({
      provider: "jina-reader",
      url: "/reactjs/react.dev",
    }));

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("Invalid URL format");
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["http://127.0.0.1/secret", "Blocked URL: internal host"],
    ["http://localhost/secret", "Blocked URL: internal host"],
    ["http://169.254.169.254/latest/meta-data", "Blocked URL: internal host"],
    ["http://10.1.2.3/secret", "Blocked URL: internal host"],
  ])("rejects private or metadata target %s before transport and credentials", async (url, message) => {
    const response = await handleFetch(routeRequest({ provider: "jina-reader", url }));

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe(message);
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("rejects a hostname that resolves to an internal address before transport and credentials", async () => {
    mocks.deniedHosts.set("rebind.example", "169.254.169.254");

    const response = await handleFetch(routeRequest({
      provider: "jina-reader",
      url: "http://rebind.example/latest/meta-data",
    }));

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("Blocked URL: hostname resolves to an internal host");
    expect(mocks.lookup).toHaveBeenCalledWith("rebind.example", { all: true, verbatim: true });
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("rejects Context7 when the fixed canonical target resolves internally", async () => {
    mocks.deniedHosts.set("context7.com", "127.0.0.1");

    const response = await handleFetch(routeRequest({
      provider: "ctx7",
      url: "/reactjs/react.dev",
    }));

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("Blocked URL: hostname resolves to an internal host");
    expect(mocks.lookup).toHaveBeenCalledWith("context7.com", { all: true, verbatim: true });
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("still fetches an absolute public URL through a non-Context7 provider", async () => {
    const response = await handleFetch(routeRequest({
      provider: "jina-reader",
      url: "https://example.com/article",
    }));

    expect(response.status).toBe(200);
    expect(mocks.lookup).toHaveBeenCalledWith("example.com", { all: true, verbatim: true });
    expect(mocks.getProviderCredentials).toHaveBeenCalledWith(
      "jina-reader",
      expect.any(Set),
      null,
      expect.objectContaining({ webFetch: true }),
    );
    expect(globalThis.fetch.mock.calls[0][0]).toBe(`https://r.jina.ai/${encodeURIComponent("https://example.com/article")}`);
    expect((await response.json()).provider).toBe("jina-reader");
  });

  it.each([
    [{ provider: "context7" }, "Missing required field: url"],
    [{ provider: "context7", url: 12 }, "Missing required field: url"],
    [{ provider: 12, url: "https://example.com/article" }, "Invalid field: provider (or model) must be a string"],
  ])("keeps the required input check for %j", async (body, message) => {
    const response = await handleFetch(routeRequest(body));

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe(message);
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("stops an aborted caller before credential dispatch", async () => {
    const response = await handleFetch(routeRequest(
      { provider: "context7", url: "/reactjs/react.dev" },
      { signal: AbortSignal.abort() },
    ));

    expect(response.status).toBe(499);
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
