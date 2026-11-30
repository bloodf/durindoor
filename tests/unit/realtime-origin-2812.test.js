/**
 * #2812 — realtime browser admission.
 *
 * A browser on a foreign origin can open a WebSocket to the local gateway: the
 * WebSocket API is not CORS-bound, so the page reads the reply. The upgrade
 * handler replays the request over loopback to reach the Next auth stack, and
 * that replay used to DROP the browser's `Origin` and `Host`. The Next policy
 * then saw a request with no browser context at all and admitted it as a local,
 * credential-free caller — the exact thing the HTTP public-LLM path refuses for
 * a foreign Origin.
 *
 * These regressions drive the real dispatch: the real upgrade handler, the real
 * loopback probe, the real trusted Next policy (dashboardGuard) and the real
 * auth bridge route. Only the database and provider boundaries are mocked, and
 * no provider or external service is contacted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "module";
import http from "http";
import { once } from "events";
import { WebSocket } from "ws";

const require = createRequire(import.meta.url);
const cs = require("../../custom-server.js");

const mocks = vi.hoisted(() => ({
  nextResponse: Symbol("next"),
  getSettings: vi.fn(),
  validateApiKey: vi.fn(),
  validateGatewayKey: vi.fn(),
  getApiKeyByKey: vi.fn(),
  getApiKeyById: vi.fn(),
  getConsistentMachineId: vi.fn(),
  verifyDashboardAuthToken: vi.fn(),
  getBillingEpoch: vi.fn(),
}));

vi.mock("next/server", () => {
  class MockNextResponse {
    constructor(body, init) {
      this.status = init?.status || 200;
      this.body = body;
      this.headers = new Headers(init?.headers);
    }
  }
  MockNextResponse.next = vi.fn(() => mocks.nextResponse);
  MockNextResponse.json = vi.fn((body, init) => ({ status: init?.status || 200, body }));
  MockNextResponse.redirect = vi.fn((url) => ({ status: 307, url }));
  MockNextResponse.rewrite = vi.fn((url) => ({ rewritten: String(url?.pathname ?? url) }));
  return { NextResponse: MockNextResponse };
});

vi.mock("@/lib/localDb", () => ({
  getSettings: mocks.getSettings,
  validateApiKey: mocks.validateApiKey,
  validateGatewayKey: mocks.validateGatewayKey,
  getApiKeyByKey: mocks.getApiKeyByKey,
  getApiKeyById: mocks.getApiKeyById,
}));
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: mocks.getConsistentMachineId }));
vi.mock("@/lib/auth/dashboardSession", () => ({ verifyDashboardAuthToken: mocks.verifyDashboardAuthToken }));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getBillingEpoch: mocks.getBillingEpoch }));
vi.mock("@/sse/utils/requestCorrelation.js", () => ({
  captureRequestBillingEpoch: async () => "billing-epoch-2812",
}));
// The REAL credential resolver, so the bridge decides with production logic.
vi.mock("@/sse/services/auth.js", async () => await import("../../src/sse/services/auth/clientApiKeys.js"));

const { proxy } = await import("../../src/dashboardGuard.js");
const { GET } = await import("@/app/api/v1/realtime/auth/route.js");

const PEER_TOKEN = "peer-token-2812";
const CLI_TOKEN = "cli-token-2812";
const VALID_KEY = "sk-valid-key-2812";

const tick = () => new Promise((resolve) => queueMicrotask(resolve));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await sleep(10);
  }
  throw new Error("waitFor timed out");
}

/**
 * Mirror of the custom-server request wrapper's trusted-peer stamping
 * (custom-server.js). The probe reaches the policy over real loopback HTTP,
 * so the wrapper's proof is what makes a peer "local" and what turns a
 * forwarded peer into a remote one. Reproducing it keeps the real peer and
 * forwarded classification intact.
 */
function stampTrustedPeer(req) {
  const socketIp = req.socket?.remoteAddress || "";
  const xff = req.headers["x-forwarded-for"];
  const xRealIp = req.headers["x-real-ip"];
  const viaProxy = Boolean(xff || xRealIp);
  const isLoopbackProxy = socketIp === "127.0.0.1" || socketIp === "::1" || socketIp === "::ffff:127.0.0.1";
  const lastXff = xff ? String(xff).split(",").map((s) => s.trim()).filter(Boolean).pop() : "";
  const ip = isLoopbackProxy && lastXff ? lastXff : socketIp;
  delete req.headers["x-9r-real-ip"];
  delete req.headers["x-forwarded-for"];
  delete req.headers["x-9r-via-proxy"];
  delete req.headers["x-9r-peer-token"];
  req.headers["x-9r-real-ip"] = ip;
  if (viaProxy) req.headers["x-9r-via-proxy"] = "1";
  req.headers["x-9r-peer-token"] = PEER_TOKEN;
}

/** Shape a Node request like the Next middleware hands to the guard. */
function toNextRequest(req) {
  const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  return {
    nextUrl: {
      pathname: url.pathname,
      search: url.search,
      searchParams: url.searchParams,
      clone() { return { pathname: this.pathname, search: this.search, searchParams: this.searchParams }; },
    },
    headers,
    method: req.method,
    cookies: { get: () => undefined },
    url: url.href,
  };
}

describe("realtime browser admission (#2812)", () => {
  let server;
  let port;
  let nativeCalls;
  let chatCalls;
  let previousPeerToken;

  beforeEach(async () => {
    nativeCalls = [];
    chatCalls = [];
    previousPeerToken = process.env.NINEROUTER_PEER_TOKEN;
    process.env.NINEROUTER_PEER_TOKEN = PEER_TOKEN;

    vi.clearAllMocks();
    mocks.getSettings.mockResolvedValue({ requireApiKey: false, requireLogin: true });
    mocks.validateApiKey.mockImplementation(async (key) => key === VALID_KEY);
    mocks.validateGatewayKey.mockResolvedValue(false);
    mocks.getApiKeyByKey.mockImplementation(async (key) => (
      key === VALID_KEY ? { id: "key-2812", key: VALID_KEY, isActive: true } : null
    ));
    mocks.getApiKeyById.mockResolvedValue(null);
    mocks.getConsistentMachineId.mockResolvedValue(CLI_TOKEN);
    mocks.verifyDashboardAuthToken.mockResolvedValue(false);
    mocks.getBillingEpoch.mockResolvedValue("billing-epoch-2812");

    server = http.createServer(async (req, res) => {
      stampTrustedPeer(req);
      const request = toNextRequest(req);

      // Every hop passes the trusted Next policy first, exactly like the
      // middleware does in production.
      const guard = await proxy(request);
      if (guard !== mocks.nextResponse) {
        res.writeHead(guard.status || 403, { "content-type": "application/json" });
        res.end(JSON.stringify(guard.body || { error: "denied" }));
        return;
      }

      if (req.url === "/api/v1/realtime/auth") {
        const response = await GET(request);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(await response.text());
        return;
      }
      if (req.url === "/api/v1/realtime/native") {
        nativeCalls.push({ headers: { ...req.headers } });
        req.resume();
        req.on("end", () => { res.writeHead(204); res.end(); });
        return;
      }
      if (req.url === "/api/v1/chat/completions") {
        chatCalls.push({ headers: { ...req.headers } });
        req.resume();
        req.on("end", () => {
          res.writeHead(200, { "content-type": "text/event-stream" });
          res.end('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = server.address().port;
    cs.installRealtimeUpgradeDispatcher(server, { dashboardPort: port });
    await tick();
  });

  afterEach(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
    if (previousPeerToken === undefined) delete process.env.NINEROUTER_PEER_TOKEN;
    else process.env.NINEROUTER_PEER_TOKEN = previousPeerToken;
  });

  /** Open a realtime upgrade and collect its events and close code. */
  async function upgrade({ headers = {} } = {}) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/realtime?model=openai/gpt-4o-mini`, { headers });
    const events = [];
    const closes = [];
    ws.on("message", (data) => events.push(JSON.parse(data.toString())));
    ws.on("close", (code) => closes.push(code));
    ws.on("error", () => {});
    await once(ws, "open");
    return { ws, events, closes };
  }

  /** Wait for the socket to be refused and report the close code and error. */
  async function expectRefusal(headers) {
    const { ws, events, closes } = await upgrade({ headers });
    await waitFor(() => closes.length > 0);
    const error = events.find((event) => event.type === "error")?.error;
    return { closes, error, events };
  }

  it("denies a local upgrade from a foreign Origin with no credential before any native, provider or session work", async () => {
    const { closes, error, events } = await expectRefusal({ Origin: "https://evil.example" });

    expect(closes[0]).toBe(4001);
    expect(error.type).toBe("invalid_request_error");
    expect(error.code).toBe("cross_origin_denied");
    expect(events.some((event) => event.type === "session.created")).toBe(false);
    expect(nativeCalls).toHaveLength(0);
    expect(chatCalls).toHaveLength(0);
  });

  it.each([
    ["null", "a sandboxed frame Origin"],
    ["not a url", "a malformed Origin"],
  ])("denies a local upgrade with %s (%s) and no credential", async (origin) => {
    const { closes, error } = await expectRefusal({ Origin: origin });
    expect(closes[0]).toBe(4001);
    expect(error.code).toBe("cross_origin_denied");
    expect(nativeCalls).toHaveLength(0);
    expect(chatCalls).toHaveLength(0);
  });

  it("denies a DNS-rebinding upgrade whose Host is not loopback", async () => {
    // A rebound Host is the browser's own address claim; the loopback bridge
    // must not launder it into a local credential-free admission.
    const { closes, error } = await expectRefusal({
      Origin: "http://localhost:3000",
      Host: `evil.example:${port}`,
    });
    expect(closes[0]).toBe(4001);
    expect(error.code).toBe("cross_origin_denied");
    expect(nativeCalls).toHaveLength(0);
    expect(chatCalls).toHaveLength(0);
  });

  it("denies a local upgrade that presents an invalid API key", async () => {
    const { closes, error } = await expectRefusal({
      Origin: "https://evil.example",
      Authorization: "Bearer sk-invalid-key-2812",
    });
    expect(closes[0]).toBe(4001);
    expect(error.code).toBe("cross_origin_denied");
    expect(nativeCalls).toHaveLength(0);
    expect(chatCalls).toHaveLength(0);
  });

  it("denies a local upgrade that presents an invalid CLI token", async () => {
    const { closes, error } = await expectRefusal({
      Origin: "https://evil.example",
      "x-9r-cli-token": "not-the-machine-token",
    });
    expect(closes[0]).toBe(4001);
    expect(error.code).toBe("cross_origin_denied");
    expect(nativeCalls).toHaveLength(0);
    expect(chatCalls).toHaveLength(0);
  });

  it("allows a local upgrade with no Origin when the API key is not required", async () => {
    const { ws, events } = await upgrade({});
    await waitFor(() => events.some((event) => event.type === "session.created"));
    expect(nativeCalls).toHaveLength(1);
    ws.close();
  });

  it("refuses a local upgrade with no Origin when the API key is required", async () => {
    mocks.getSettings.mockResolvedValue({ requireApiKey: true, requireLogin: true });
    const { closes, error } = await expectRefusal({});
    expect(closes[0]).toBe(4001);
    expect(error.code).toBe("invalid_api_key");
    expect(nativeCalls).toHaveLength(0);
    expect(chatCalls).toHaveLength(0);
  });

  it("allows a loopback Origin across port and scheme differences", async () => {
    const { ws, events } = await upgrade({ headers: { Origin: "http://localhost:3000" } });
    await waitFor(() => events.some((event) => event.type === "session.created"));
    expect(nativeCalls).toHaveLength(1);
    ws.close();
  });

  it("keeps cross-origin access for a valid API key", async () => {
    const { ws, events } = await upgrade({
      headers: { Origin: "https://evil.example", Authorization: `Bearer ${VALID_KEY}` },
    });
    await waitFor(() => events.some((event) => event.type === "session.created"));
    expect(nativeCalls).toHaveLength(1);
    ws.close();
  });

  it("keeps cross-origin access for a valid CLI token", async () => {
    const { ws, events } = await upgrade({
      headers: { Origin: "https://evil.example", "x-9r-cli-token": CLI_TOKEN },
    });
    await waitFor(() => events.some((event) => event.type === "session.created"));
    expect(nativeCalls).toHaveLength(1);
    ws.close();
  });

  it("keeps the remote key rule: a forwarded peer needs a credential", async () => {
    const refused = await expectRefusal({ "x-forwarded-for": "203.0.113.9" });
    expect(refused.closes[0]).toBe(4001);
    expect(refused.error.code).toBe("invalid_api_key");
    expect(nativeCalls).toHaveLength(0);
    expect(chatCalls).toHaveLength(0);

    const { ws, events } = await upgrade({
      headers: { "x-forwarded-for": "203.0.113.9", Authorization: `Bearer ${VALID_KEY}` },
    });
    await waitFor(() => events.some((event) => event.type === "session.created"));
    expect(nativeCalls).toHaveLength(1);
    ws.close();
  });

  it("carries the browser context into the native hop and the Chat fallback", async () => {
    const { ws, events } = await upgrade({ headers: { Origin: "http://localhost:3000" } });
    await waitFor(() => events.some((event) => event.type === "session.created"));
    ws.send(JSON.stringify({ type: "conversation.item.create", item: { type: "message", role: "user", content: "go" } }));
    ws.send(JSON.stringify({ type: "response.create" }));
    await waitFor(() => events.some((event) => event.type === "response.done"));

    expect(nativeCalls).toHaveLength(1);
    expect(nativeCalls[0].headers.origin).toBe("http://localhost:3000");
    expect(chatCalls).toHaveLength(1);
    expect(chatCalls[0].headers.origin).toBe("http://localhost:3000");
    ws.close();
  });
});
