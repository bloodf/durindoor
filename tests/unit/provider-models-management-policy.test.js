import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fixtures = vi.hoisted(() => ({ requireLogin: true, trusted: false, write: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/localDb", () => ({
  getSettings: async () => ({ requireLogin: fixtures.requireLogin }),
  getProviderNodes: async () => [],
  validateApiKey: async (key) => ["admin-key", "inference-key"].includes(key),
  getApiKeyByKey: async (key) => ({ isAdmin: key === "admin-key" }),
  validateGatewayKey: async () => false,
}));
vi.mock("@/lib/auth/dashboardSession", () => ({ verifyDashboardAuthToken: async (token) => token === "session" }));
vi.mock("@/lib/auth/trustedPeer", () => ({ hasTrustedPeerHeaders: () => fixtures.trusted }));
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: async () => "cli-token" }));
vi.mock("@/lib/db/helpers/kvStore.js", () => ({ makeKv: () => ({ getAll: fixtures.read }) }));
vi.mock("@/lib/db/repos/modelVisibilityRepo.js", () => ({ setProviderModelVisibility: fixtures.write }));

import { proxy } from "../../src/dashboardGuard.js";
import { classifyRoute, isInRouteClass } from "../../src/lib/auth/routePolicy.js";
import { GET, PATCH } from "../../src/app/api/provider-models/route.js";

function request(method, { path = "/api/provider-models", host = "router.test", origin, key, session, cli } = {}) {
  const headers = { host };
  if (origin) headers.origin = origin;
  if (key) headers.authorization = `Bearer ${key}`;
  if (session) headers.cookie = "auth_token=session";
  if (cli) headers["x-9r-cli-token"] = "cli-token";
  return new NextRequest(`http://${host}${path}${path.includes("?") ? "&" : "?"}provider=openai`, {
    method, headers,
    ...(method === "PATCH" ? { body: JSON.stringify({ modelIds: ["model"], visibilityMode: "hidden" }) } : {}),
  });
}
async function throughGuard(req) {
  const guarded = await proxy(req);
  if (guarded.headers.get("x-middleware-next") !== "1") return guarded;
  return (req.method === "GET" ? GET : PATCH)(req);
}

beforeEach(() => {
  vi.clearAllMocks();
  fixtures.requireLogin = true;
  fixtures.trusted = false;
  fixtures.read.mockResolvedValue({ openai: { model: { visibilityMode: "hidden" } } });
  fixtures.write.mockResolvedValue({ model: { visibilityMode: "hidden" } });
});

describe("provider model visibility exact management policy", () => {
  it.each(["GET", "PATCH"])("classifies %s as management, including decoded spellings", async (method) => {
    for (const path of ["/api/provider-models", "/api/provider%2Dmodels", "/api/%70rovider-models"]) {
      expect(classifyRoute(path, method)).toBe("management");
      expect(isInRouteClass(path, "management", method)).toBe(true);
      expect((await proxy(request(method, { path, key: "admin-key" }))).headers.get("x-middleware-next")).toBe("1");
    }
  });

  it.each(["GET", "PATCH"])("preserves exact boundaries and unrelated controls for %s", async (method) => {
    for (const path of ["/api/provider-models/child", "/api/provider-models/", "/api/provider-modelsX", "/api/provider-models%2Fchild"]) {
      expect(classifyRoute(path, method)).toBe("session");
      expect((await proxy(request(method, { path, key: "admin-key" }))).status).toBe(401);
    }
    expect(classifyRoute("/api/health", method)).toBe("public");
    expect(classifyRoute("/api/settings", method)).toBe("management");
    expect(classifyRoute("/api/shutdown", method)).toBe("always-protected");
    expect((await proxy(request(method, { path: "/api/health" }))).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(request(method, { path: "/api/shutdown", key: "admin-key" }))).status).toBe(401);
    expect((await proxy(request(method, { path: "/api/provider-models%" }))).status).toBe(401);
  });

  for (const method of ["GET", "PATCH"]) {
    it(`${method} denies unauthenticated callers in guard and real handler`, async () => {
      expect((await proxy(request(method))).status).toBe(401);
      expect((await (method === "GET" ? GET : PATCH)(request(method))).status).toBe(401);
      expect(fixtures.read).not.toHaveBeenCalled();
      expect(fixtures.write).not.toHaveBeenCalled();
    });
    it(`${method} keeps existing admin, session, CLI and foreign-Origin semantics`, async () => {
      for (const options of [{ key: "admin-key" }, { session: true, origin: "http://router.test" }, { cli: true }, { key: "admin-key", origin: "https://foreign.test" }]) {
        const response = await throughGuard(request(method, options));
        expect(response.status).toBe(200);
        if (method === "PATCH") expect(await response.json()).toMatchObject({ success: true, appliedVisibilityMode: "hidden" });
        else expect(await response.json()).toHaveProperty("records.openai.model");
      }
      expect((await throughGuard(request(method, { session: true, origin: "https://foreign.test" }))).status).toBe(403);
      expect((await throughGuard(request(method, { origin: "https://foreign.test" }))).status).toBe(403);
      expect((await throughGuard(request(method, { key: "inference-key" }))).status).toBe(method === "PATCH" ? 403 : 401);
      expect((await throughGuard(request(method, { path: "/api/provider-models?key=admin-key" }))).status).toBe(method === "PATCH" ? 403 : 401);
    });
    it(`${method} preserves trusted loopback and requireLogin distinctions`, async () => {
      fixtures.requireLogin = false;
      expect((await throughGuard(request(method))).status).toBe(401);
      const local = { host: "localhost", origin: "http://localhost" };
      expect((await throughGuard(request(method, local))).status).toBe(401);
      fixtures.trusted = true;
      expect((await throughGuard(request(method, local))).status).toBe(200);
      expect((await throughGuard(request(method, { host: "localhost" }))).status).toBe(200);
      expect((await throughGuard(request(method, { ...local, origin: "https://foreign.test" }))).status).toBe(403);
      expect((await throughGuard(request(method, { ...local, key: "inference-key" }))).status).toBe(method === "PATCH" ? 403 : 401);
      fixtures.requireLogin = true;
      expect((await throughGuard(request(method, local))).status).toBe(401);
    });
  }
});
