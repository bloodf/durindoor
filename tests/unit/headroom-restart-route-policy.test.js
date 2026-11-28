import { describe, it, expect, vi, beforeEach } from "vitest";
import { classifyRoute, isInRouteClass } from "../../src/lib/auth/routePolicy.js";

const mocks = vi.hoisted(() => ({
  nextResponse: Symbol("next"),
  jsonResponse: vi.fn((body, init) => ({
    status: init?.status || 200,
    body,
  })),
  getSettings: vi.fn(),
  validateApiKey: vi.fn(),
  getApiKeyByKey: vi.fn(),
  getConsistentMachineId: vi.fn(),
  verifyDashboardAuthToken: vi.fn(),
  hasTrustedPeerHeaders: vi.fn(),
  fetchOidcDiscovery: vi.fn(),
  probeOidcClientSecret: vi.fn(),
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
  MockNextResponse.json = mocks.jsonResponse;
  MockNextResponse.redirect = vi.fn((url) => ({ status: 307, url }));
  MockNextResponse.rewrite = vi.fn((url) => ({ rewritten: String(url?.pathname ?? url), search: url?.search ?? "" }));
  return { NextResponse: MockNextResponse };
});

vi.mock("@/lib/localDb", () => ({
  getSettings: mocks.getSettings,
  validateApiKey: mocks.validateApiKey,
  getApiKeyByKey: mocks.getApiKeyByKey,
}));

vi.mock("@/shared/utils/machineId", () => ({
  getConsistentMachineId: mocks.getConsistentMachineId,
}));

vi.mock("@/lib/auth/dashboardSession", () => ({
  verifyDashboardAuthToken: mocks.verifyDashboardAuthToken,
}));
vi.mock("@/lib/auth/trustedPeer", () => ({
  hasTrustedPeerHeaders: mocks.hasTrustedPeerHeaders,
}));
vi.mock("@/mitm/controlProof", () => ({
  CONTROL_PORT_HEADER: "x-9r-control-port",
  CONTROL_PROOF_HEADER: "x-9r-control-proof",
  verifyControlProof: vi.fn(() => false),
}));
vi.mock("@/lib/auth/oidc", () => ({
  fetchOidcDiscovery: mocks.fetchOidcDiscovery,
  probeOidcClientSecret: mocks.probeOidcClientSecret,
  getPublicOrigin: () => "https://gateway.example",
}));

const { proxy } = await import("../../src/dashboardGuard.js");

function request(pathname, headers = {}, method = "GET") {
  const normalizedHeaders = new Headers(headers);
  const url = new URL(`http://localhost${pathname}`);
  return {
    nextUrl: {
      pathname: url.pathname,
      search: url.search,
      searchParams: url.searchParams,
      clone() { return { pathname: this.pathname, search: this.search, searchParams: this.searchParams }; },
    },
    headers: normalizedHeaders,
    method,
    cookies: { get: vi.fn(() => undefined) },
    url: `http://localhost${pathname}`,
  };
}

// Exercise only the real guard; never import or invoke a lifecycle handler.
describe("Headroom restart process-control policy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSettings.mockResolvedValue({ requireLogin: true });
    mocks.validateApiKey.mockResolvedValue(true);
    mocks.getConsistentMachineId.mockResolvedValue("cli-token");
    mocks.verifyDashboardAuthToken.mockResolvedValue(false);
    mocks.hasTrustedPeerHeaders.mockReturnValue(true);
  });

  it.each(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])("uses the start/stop class for %s", (method) => {
    for (const action of ["start", "stop", "restart"]) {
      const path = `/api/headroom/${action}`;
      expect(classifyRoute(path, method)).toBe("local-only");
      expect(isInRouteClass(path, "local-only", method)).toBe(true);
    }
    expect(classifyRoute("/api/headroom/restartX", method)).toBe("session");
  });

  it.each([
    ["remote unauthenticated", false, "router.example", {}, false, 403],
    ["remote API key", false, "router.example", { authorization: "Bearer valid-api-key" }, false, 403],
    ["loopback login enabled", true, "localhost:20128", {}, false, 403],
    ["loopback API key with login enabled", true, "localhost:20128", { authorization: "Bearer valid-api-key" }, false, 403],
    ["loopback login disabled", false, "localhost:20128", {}, false, 200],
    ["loopback dashboard JWT", true, "localhost:20128", {}, true, 200],
    ["remote CLI token", true, "router.example", { "x-9r-cli-token": "cli-token" }, false, 200],
  ])("matches start/stop: %s", async (_label, requireLogin, host, credentials, jwt, status) => {
    mocks.getSettings.mockResolvedValue({ requireLogin });
    mocks.verifyDashboardAuthToken.mockResolvedValue(jwt);
    for (const action of ["start", "stop", "restart"]) {
      const req = request(`/api/headroom/${action}`, { host, origin: `http://${host}`, ...credentials }, "POST");
      if (jwt) req.cookies.get.mockReturnValue({ value: "valid-jwt" });
      const response = await proxy(req);
      if (status === 200) expect(response).toBe(mocks.nextResponse);
      else expect(response).toMatchObject({ status: 403, body: { error: "Local only: CLI token required" } });
    }
  });

  it("rejects absent and foreign Origin with login disabled just like start/stop", async () => {
    mocks.getSettings.mockResolvedValue({ requireLogin: false });
    for (const action of ["start", "stop", "restart"]) {
      for (const origin of [undefined, "http://foreign.example"]) {
        const headers = { host: "localhost:20128" };
        if (origin) headers.origin = origin;
        expect((await proxy(request(`/api/headroom/${action}`, headers, "POST"))).status).toBe(403);
      }
    }
  });
});
