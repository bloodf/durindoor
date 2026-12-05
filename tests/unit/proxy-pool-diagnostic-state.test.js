/**
 * #2806 — a proxy diagnostic must not change a pool's administrative state.
 *
 * The test route used to persist `isActive: result.ok` together with the
 * health metadata. A failed probe therefore deactivated the pool, and an
 * ordinary binding to a strict pool then resolved to the legacy proxy, to an
 * environment proxy, or to a direct connection instead of failing closed.
 * A successful probe had the mirror problem: it re-enabled a pool the
 * operator had deliberately disabled.
 *
 * This suite drives the real POST handler against inert network and storage
 * boundaries, then resolves ordinary, nested-OAuth and explicit-direct
 * bindings through the real resolver to prove the routing decision is
 * unchanged by the diagnostic.
 *
 * The resolver's strict-binding contract is what keeps a disabled pool safe.
 * An explicit binding whose pool cannot be proven usable and non-strict fails
 * closed with `source: "error"` and `reason: "proxy_pool_unavailable"`, never
 * with a legacy proxy, an environment proxy or a direct connection. A pool the
 * operator disabled therefore resolves to that mandatory error rather than to
 * an unconfigured `source: "none"`, so this suite pins the error contract
 * instead of the removed fail-open fallback.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pools: new Map(),
  updates: [],
  settings: { proxyTestUrl: "https://probe.example.test/" },
  undiciFetch: vi.fn(),
  dnsLookup: vi.fn(),
}));

// The framework envelope only; the route under test is the real one.
vi.mock("next/server", () => ({
  NextResponse: { json: (body, init) => Response.json(body, init) },
}));

// Stateful dummy pool storage. The route and the resolver read the same
// rows, and the update merge matches the repository merge, so a write taken
// by the diagnostic is visible to the next resolution exactly like a real row.
vi.mock("@/lib/localDb", () => ({
  getProxyPoolById: async (id) => {
    const pool = mocks.pools.get(id);
    return pool ? { ...pool } : null;
  },
  updateProxyPool: async (id, patch) => {
    const existing = mocks.pools.get(id);
    if (!existing) return null;
    mocks.updates.push({ id, patch: { ...patch } });
    const merged = { ...existing, ...patch, updatedAt: "2026-01-02T00:00:00.000Z" };
    mocks.pools.set(id, merged);
    return { ...merged };
  },
  getSettings: async () => ({ ...mocks.settings }),
}));

// Transport trap: the undici fetch is the only socket the diagnostic may
// open, and the DNS resolver is the only name lookup it may make. Both are
// inert here — no socket, no provider call, no credential, no host change.
vi.mock("undici", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, fetch: mocks.undiciFetch };
});

vi.mock("node:dns/promises", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, lookup: mocks.dnsLookup };
});

const route = await import("../../src/app/api/proxy-pools/[id]/test/route.js");
const { resolveConnectionProxyConfig } = await import("../../src/lib/network/connectionProxy.js");

const STRICT_HTTP_POOL = {
  id: "pool-strict-http",
  name: "strict http",
  proxyUrl: "http://proxy.strict.test:8080",
  noProxy: "internal.test",
  type: "http",
  isActive: true,
  strictProxy: true,
  testStatus: "unknown",
  lastTestedAt: null,
  lastError: null,
};

const STRICT_RELAY_POOL = {
  id: "pool-strict-relay",
  name: "strict relay",
  proxyUrl: "https://relay.example.test",
  noProxy: "",
  type: "cloudflare",
  isActive: true,
  strictProxy: true,
  testStatus: "unknown",
  lastTestedAt: null,
  lastError: null,
};

const DISABLED_POOL = {
  id: "pool-disabled",
  name: "operator disabled",
  proxyUrl: "http://proxy.disabled.test:8080",
  noProxy: "",
  type: "http",
  isActive: false,
  strictProxy: true,
  testStatus: "unknown",
  lastTestedAt: null,
  lastError: null,
};

/** Minimal stand-in for an undici response; no body is ever read. */
function fakeResponse({ ok = true, status = 200, statusText = "OK", headers = {} } = {}) {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value])
  );
  return {
    ok,
    status,
    statusText,
    headers: { get: (name) => normalized[String(name).toLowerCase()] ?? null },
    body: { cancel: async () => {} },
  };
}

async function postTest(id) {
  const response = await route.POST({}, { params: Promise.resolve({ id }) });
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pools.clear();
  mocks.updates.length = 0;

  for (const pool of [STRICT_HTTP_POOL, STRICT_RELAY_POOL, DISABLED_POOL]) {
    mocks.pools.set(pool.id, { ...pool });
  }

  mocks.dnsLookup.mockReset();
  mocks.dnsLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  mocks.undiciFetch.mockReset();

  // A global fetch would be an untrapped transport; make it fail loudly.
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new Error("unexpected global fetch");
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("POST /api/proxy-pools/[id]/test — diagnostic state", () => {
  it("keeps an active strict pool active when the HTTP diagnostic fails", async () => {
    mocks.undiciFetch.mockRejectedValue(new Error("connect ECONNREFUSED"));

    const { status, body } = await postTest("pool-strict-http");

    expect(status).toBe(200);
    expect(body.ok).toBe(false);
    expect(body.status).toBe(500);
    expect(body.error).toContain("ECONNREFUSED");
    expect(body.testedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const stored = mocks.pools.get("pool-strict-http");
    expect(stored.isActive).toBe(true);
    expect(stored.testStatus).toBe("error");
    expect(stored.lastTestedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(stored.lastError).toContain("ECONNREFUSED");
  });

  it("keeps an active strict pool active when the relay diagnostic fails", async () => {
    mocks.undiciFetch.mockRejectedValue(new Error("relay unreachable"));

    const { status, body } = await postTest("pool-strict-relay");

    expect(status).toBe(200);
    expect(body.ok).toBe(false);
    expect(body.status).toBe(500);
    expect(body.error).toContain("relay unreachable");

    const stored = mocks.pools.get("pool-strict-relay");
    expect(stored.isActive).toBe(true);
    expect(stored.testStatus).toBe("error");
    expect(stored.lastError).toContain("relay unreachable");

    // No relay credential was stored, so none may be sent.
    const [, init] = mocks.undiciFetch.mock.calls[0];
    expect(init.headers["x-relay-secret"]).toBeUndefined();
  });

  it("records a non-2xx diagnostic response as an error without touching the active state", async () => {
    mocks.undiciFetch.mockResolvedValue(fakeResponse({ ok: false, status: 502, statusText: "Bad Gateway" }));

    const { status, body } = await postTest("pool-strict-http");

    expect(status).toBe(200);
    expect(body.ok).toBe(false);
    expect(body.status).toBe(502);
    expect(body.statusText).toBe("Bad Gateway");
    expect(body.error).toBeNull();

    const stored = mocks.pools.get("pool-strict-http");
    expect(stored.isActive).toBe(true);
    expect(stored.testStatus).toBe("error");
    expect(stored.lastError).toBe("Proxy test failed with status 502");
  });

  it("records a successful diagnostic without changing the active state", async () => {
    mocks.undiciFetch.mockResolvedValue(fakeResponse({ ok: true, status: 200, statusText: "OK" }));

    const { status, body } = await postTest("pool-strict-http");

    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.status).toBe(200);
    expect(body.statusText).toBe("OK");
    expect(body.error).toBeNull();
    expect(body.testedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const stored = mocks.pools.get("pool-strict-http");
    expect(stored.isActive).toBe(true);
    expect(stored.testStatus).toBe("active");
    expect(stored.lastError).toBeNull();
  });

  it("does not enable a pool the operator disabled when the diagnostic succeeds", async () => {
    mocks.undiciFetch.mockResolvedValue(fakeResponse({ ok: true, status: 200, statusText: "OK" }));

    const { body } = await postTest("pool-disabled");

    expect(body.ok).toBe(true);

    const stored = mocks.pools.get("pool-disabled");
    expect(stored.isActive).toBe(false);
    expect(stored.testStatus).toBe("active");
    expect(stored.lastError).toBeNull();
  });

  it("never writes the administrative active flag", async () => {
    mocks.undiciFetch.mockResolvedValue(fakeResponse({ ok: true, status: 200, statusText: "OK" }));
    await postTest("pool-strict-http");
    mocks.undiciFetch.mockRejectedValue(new Error("connect ECONNREFUSED"));
    await postTest("pool-strict-http");
    await postTest("pool-disabled");

    expect(mocks.updates).toHaveLength(3);
    for (const update of mocks.updates) {
      expect(update.patch).not.toHaveProperty("isActive");
      expect(Object.keys(update.patch).sort()).toEqual(["lastError", "lastTestedAt", "testStatus"]);
    }
  });

  it("refuses a private relay URL without attempting a request", async () => {
    mocks.pools.set("pool-private-relay", {
      ...STRICT_RELAY_POOL,
      id: "pool-private-relay",
      type: "vercel",
      proxyUrl: "https://127.0.0.1",
    });

    const { status, body } = await postTest("pool-private-relay");

    expect(status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.status).toBe(400);
    expect(body.error).toBeTruthy();
    expect(mocks.undiciFetch).not.toHaveBeenCalled();

    const stored = mocks.pools.get("pool-private-relay");
    expect(stored.isActive).toBe(true);
    expect(stored.testStatus).toBe("error");
  });

  it("returns 404 for an unknown pool without writing anything", async () => {
    const { status, body } = await postTest("pool-missing");

    expect(status).toBe(404);
    expect(body).toEqual({ error: "Proxy pool not found" });
    expect(mocks.updates).toHaveLength(0);
    expect(mocks.undiciFetch).not.toHaveBeenCalled();
  });
});

describe("POST /api/proxy-pools/[id]/test — routing after a failed diagnostic", () => {
  it("resolves an ordinary strict HTTP binding through the pool, not a fallback", async () => {
    mocks.undiciFetch.mockRejectedValue(new Error("connect ECONNREFUSED"));

    await postTest("pool-strict-http");

    const resolved = await resolveConnectionProxyConfig({ proxyPoolId: "pool-strict-http" });

    expect(resolved).toMatchObject({
      source: "pool",
      proxyPoolId: "pool-strict-http",
      connectionProxyEnabled: true,
      connectionProxyUrl: "http://proxy.strict.test:8080",
      connectionNoProxy: "internal.test",
      strictProxy: true,
    });
    expect(resolved.source).not.toBe("legacy");
    expect(resolved.source).not.toBe("none");
    expect(resolved.source).not.toBe("direct");
  });

  it("resolves an ordinary strict relay binding through the relay, not a fallback", async () => {
    mocks.undiciFetch.mockRejectedValue(new Error("relay unreachable"));

    await postTest("pool-strict-relay");

    const resolved = await resolveConnectionProxyConfig({ proxyPoolId: "pool-strict-relay" });

    expect(resolved).toMatchObject({
      source: "cloudflare",
      proxyPoolId: "pool-strict-relay",
      connectionProxyEnabled: false,
      vercelRelayUrl: "https://relay.example.test",
      strictProxy: true,
    });
    expect(resolved.source).not.toBe("legacy");
    expect(resolved.source).not.toBe("none");
    expect(resolved.source).not.toBe("direct");
  });

  it("fails closed for an operator-disabled pool after a successful diagnostic", async () => {
    mocks.undiciFetch.mockResolvedValue(fakeResponse({ ok: true, status: 200, statusText: "OK" }));

    await postTest("pool-disabled");

    // The diagnostic still leaves the administrative state and the health
    // metadata exactly as the operator configured them.
    const stored = mocks.pools.get("pool-disabled");
    expect(stored.isActive).toBe(false);
    expect(stored.testStatus).toBe("active");
    expect(stored.lastTestedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(stored.lastError).toBeNull();

    const resolved = await resolveConnectionProxyConfig({ proxyPoolId: "pool-disabled" });

    // An explicit binding to a strict pool that the operator disabled cannot
    // be proven non-strict, so it fails closed with a mandatory error. No
    // legacy proxy, no environment proxy and no direct connection may take
    // over from the unresolved binding.
    expect(resolved).toEqual({
      source: "error",
      reason: "proxy_pool_unavailable",
      proxyPoolId: "pool-disabled",
      proxyPool: null,
      connectionProxyEnabled: false,
      connectionProxyUrl: "",
      connectionNoProxy: "",
      vercelRelayUrl: "",
      relaySecret: "",
      strictProxy: true,
      disableEnvProxy: true,
    });
    expect(resolved.source).not.toBe("legacy");
    expect(resolved.source).not.toBe("none");
    expect(resolved.source).not.toBe("direct");
  });

  it("keeps nested strict-pool OAuth routing strict and fail-closed", async () => {
    mocks.undiciFetch.mockRejectedValue(new Error("connect ECONNREFUSED"));

    await postTest("pool-strict-http");

    const nested = await resolveConnectionProxyConfig({
      oauthProxy: { mode: "strict-pool", poolId: "pool-strict-http" },
    });
    expect(nested).toMatchObject({
      source: "pool",
      proxyPoolId: "pool-strict-http",
      connectionProxyEnabled: true,
      connectionProxyUrl: "http://proxy.strict.test:8080",
      strictProxy: true,
      disableEnvProxy: true,
    });

    const unavailable = await resolveConnectionProxyConfig({
      oauthProxy: { mode: "strict-pool", poolId: "pool-missing" },
    });
    expect(unavailable).toMatchObject({
      source: "error",
      reason: "proxy_pool_unavailable",
      strictProxy: true,
      disableEnvProxy: true,
    });
  });

  it("keeps explicit direct OAuth routing direct", async () => {
    mocks.undiciFetch.mockRejectedValue(new Error("connect ECONNREFUSED"));

    await postTest("pool-strict-http");

    const direct = await resolveConnectionProxyConfig({
      proxyPoolId: "pool-strict-http",
      oauthProxy: { mode: "direct", poolId: "pool-strict-http" },
      connectionProxyEnabled: true,
      connectionProxyUrl: "http://legacy.test:8080",
    });

    expect(direct).toMatchObject({
      source: "direct",
      proxyPoolId: null,
      connectionProxyEnabled: false,
      connectionProxyUrl: "",
      disableEnvProxy: true,
      strictProxy: false,
    });
  });
});

describe("POST /api/proxy-pools/[id]/test — transport boundary", () => {
  it("probes only the trapped resolver and the trapped transport", async () => {
    mocks.undiciFetch.mockResolvedValue(fakeResponse({ ok: true, status: 200, statusText: "OK" }));

    await postTest("pool-strict-http");

    expect(mocks.dnsLookup).toHaveBeenCalledTimes(1);
    expect(mocks.dnsLookup.mock.calls[0][0]).toBe("probe.example.test");
    expect(mocks.undiciFetch).toHaveBeenCalledTimes(1);
    expect(String(mocks.undiciFetch.mock.calls[0][0])).toContain("93.184.216.34");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
