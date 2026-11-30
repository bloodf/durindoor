import { createRequire } from "module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock("@/lib/localDb", () => ({ getSettings: async () => ({ requireApiKey: false }) }));
vi.mock("@/sse/services/auth.js", () => ({ resolveClientApiKey: mocks.resolve }));

const { GET } = await import("@/app/api/v1/realtime/auth/route.js");
const { probeApiKey, REALTIME_HOST_HEADER } = createRequire(import.meta.url)("../../src/shared/utils/wsHandshake.js");

/**
 * Stand in for the loopback bridge: the custom-server wrapper stamps the
 * trusted peer headers, and every real HTTP request carries a Host.
 */
function bridgeRequest(url, options) {
  const headers = new Headers(options.headers);
  const forwarded = headers.get("x-forwarded-for");
  headers.delete("x-forwarded-for");
  headers.set("x-9r-peer-token", "test-peer-token");
  headers.set("x-9r-real-ip", forwarded || "127.0.0.1");
  if (forwarded) headers.set("x-9r-via-proxy", "1");
  headers.set("host", "127.0.0.1:20128");
  return new Request(url, { headers });
}

describe("realtime peer admission", () => {
  it.each([
    [true, null, null, false],
    [true, "valid", null, true],
    [true, "invalid", null, false],
    [true, null, "cli", true],
    [false, null, null, true],
  ])("applies the remote key rule (remote=%s, key=%s, cli=%s)", async (remotePeer, key, cliToken, allowed) => {
    const previous = process.env.NINEROUTER_PEER_TOKEN;
    process.env.NINEROUTER_PEER_TOKEN = "test-peer-token";
    mocks.resolve.mockImplementation(async (request, { required }) => ({
      auth: { ok: request.headers.get("authorization") === "Bearer valid" || request.headers.get("x-9r-cli-token") === "cli" || (!required && !request.headers.has("authorization")) },
    }));
    try {
      const result = await probeApiKey({ key, cliToken, remotePeer, authUrl: "http://127.0.0.1/api/v1/realtime/auth", fetchFn: async (url, options) => {
        // Simulate the HTTP wrapper's trusted peer stamp on the loopback hop.
        return GET(bridgeRequest(url, options));
      } });
      expect(result.ok).toBe(allowed);
      expect(mocks.resolve.mock.lastCall[1].required).toBe(remotePeer);
    } finally {
      if (previous === undefined) delete process.env.NINEROUTER_PEER_TOKEN;
      else process.env.NINEROUTER_PEER_TOKEN = previous;
    }
  });
});

describe("realtime browser context admission (#2812)", () => {
  const previousToken = process.env.NINEROUTER_PEER_TOKEN;

  beforeEach(() => {
    process.env.NINEROUTER_PEER_TOKEN = "test-peer-token";
    vi.clearAllMocks();
    // Mirror the real resolver: a CLI token is an operator credential, a
    // stored key resolves to an apiKeyId, and anything else stays keyless.
    mocks.resolve.mockImplementation(async (request, { required }) => {
      if (request.headers.get("x-9r-cli-token") === "cli") {
        return { apiKey: null, auth: { ok: true, operator: true } };
      }
      if (request.headers.get("authorization") === "Bearer valid") {
        return { apiKey: "valid", auth: { ok: true, stored: true, apiKeyId: "key-1" } };
      }
      return { apiKey: null, auth: { ok: !required } };
    });
  });

  afterEach(() => {
    if (previousToken === undefined) delete process.env.NINEROUTER_PEER_TOKEN;
    else process.env.NINEROUTER_PEER_TOKEN = previousToken;
  });

  /** Run the bridge probe with the given browser context and credential. */
  async function admit({ origin = null, host = "127.0.0.1:20128", key = null, cliToken = null }) {
    const result = await probeApiKey({
      key,
      cliToken,
      remotePeer: false,
      origin,
      host,
      authUrl: "http://127.0.0.1/api/v1/realtime/auth",
      fetchFn: async (url, options) => GET(bridgeRequest(url, options)),
    });
    return result;
  }

  it("denies a local upgrade whose Origin is not loopback and that presents no credential", async () => {
    const result = await admit({ origin: "https://evil.example" });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(403);
  });

  it.each(["null", "not-a-url", "://broken"])("denies a malformed Origin (%s)", async (origin) => {
    const result = await admit({ origin });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(403);
  });

  it("denies a local upgrade whose carried Host is not loopback (DNS rebinding context)", async () => {
    // A loopback Origin must not launder a rebound Host: the bridge's own
    // Host is loopback by construction, so the carried Host is the only
    // evidence of what the browser actually dialed.
    const result = await admit({ origin: "http://localhost:3000", host: "evil.example:20128" });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(403);
  });

  it("allows a local upgrade with no Origin at all (curl, CLI, SDK) on a loopback Host", async () => {
    const result = await admit({ origin: null });
    expect(result.ok).toBe(true);
  });

  it("allows a local upgrade whose Origin is loopback on another port or scheme", async () => {
    for (const origin of ["http://localhost:3000", "https://localhost:20128", "http://127.0.0.1:5173"]) {
      const result = await admit({ origin });
      expect(result.ok).toBe(true);
    }
  });

  it("keeps cross-origin access for a valid API key and for a valid CLI token", async () => {
    expect((await admit({ origin: "https://evil.example", key: "valid" })).ok).toBe(true);
    expect((await admit({ origin: "https://evil.example", cliToken: "cli" })).ok).toBe(true);
  });

  it("denies an invalid credential instead of treating it as keyless local access", async () => {
    const result = await admit({ origin: "https://evil.example", key: "invalid" });
    expect(result.ok).toBe(false);
  });

  it("carries the browser Host in the dedicated bridge header", async () => {
    let seen = null;
    await probeApiKey({
      key: null,
      cliToken: null,
      remotePeer: false,
      origin: "http://localhost:3000",
      host: "127.0.0.1:20128",
      authUrl: "http://127.0.0.1/api/v1/realtime/auth",
      fetchFn: async (url, options) => {
        seen = new Headers(options.headers);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });
    expect(seen.get(REALTIME_HOST_HEADER)).toBe("127.0.0.1:20128");
    expect(seen.get("origin")).toBe("http://localhost:3000");
  });
});
