// register-wave3-image-upscale: POST and GET /v1/images/upscale over a closed
// mock network. Every key is synthetic, every request is answered by a stubbed
// fetch, and an unexpected request fails. Passing here says nothing about the
// live Topaz or Stability AI services.
import fs from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-wave3-upscale-data-"));
  process.env.DATA_DIR = dir;
  return { dir, had, previous };
});

const m = vi.hoisted(() => ({ dir: isolated.dir, credentials: null, save: null, settings: {}, rows: new Map() }));

vi.mock("@/dashboardGuard", () => ({
  isOperatorRequest: vi.fn(async () => true),
  canManageAccessConfig: vi.fn(async () => true),
}));
vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(async () => m.settings),
  getApiKeyByKey: vi.fn(async () => null),
  getApiKeyById: vi.fn(async () => null),
  getApiKeyUsageTotals: vi.fn(async () => ({})),
  getComboForModel: vi.fn(async () => null),
  getCombos: vi.fn(async () => []),
  getModelAliases: vi.fn(async () => ({})),
  getCustomModels: vi.fn(async () => []),
  getSyncedModelCatalog: vi.fn(async () => null),
  getProviderNodes: vi.fn(async () => []),
  getProviderNodeById: vi.fn(async () => null),
  getProviderConnections: vi.fn(async ({ provider } = {}) => [...m.rows.values()].filter((row) => !provider || row.provider === provider).map((row) => ({ ...row }))),
  getProviderConnectionById: vi.fn(async (id) => m.rows.get(id) ?? null),
  getApiKeyProviderConnectionIds: vi.fn(async () => []),
  getProxyPoolById: vi.fn(async () => null),
  saveRequestUsage: (...args) => m.save(...args),
  updateProviderConnection: vi.fn(async (id) => m.rows.get(id) ?? null),
  recordProviderConnectionFallbackState: vi.fn(async () => ({ applied: true, connection: null })),
}));
vi.mock("@/shared/services/providerRateLimitEvidence", () => ({
  recordProviderRateLimitEvidence: vi.fn(async () => {}),
  clearProviderRateLimitEvidence: vi.fn(async () => {}),
}));
vi.mock("@/lib/webhooks/index.js", () => ({ notifyWebhookEvent: vi.fn() }));
vi.mock("../../src/sse/services/auth.js", () => ({
  getProviderCredentialsWithQuotaPreflight: (...args) => m.credentials(...args),
  getNoAuthProviderCredentials: vi.fn(async () => null),
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: false })),
  clearAccountError: vi.fn(async () => {}),
  resolveClientApiKey: vi.fn(async () => ({ apiKey: "caller-key", auth: { ok: true, apiKeyId: "caller-id", billingEpoch: null } })),
  extractApiKey: vi.fn(),
  hasValidCliToken: vi.fn(),
}));
vi.mock("../../src/sse/services/tokenRefresh.js", () => ({
  updateProviderCredentials: vi.fn(),
  refreshWithRetry: vi.fn(async () => null),
  checkAndRefreshToken: vi.fn(async (_provider, row) => row),
}));
vi.mock("../../src/sse/utils/logger.js", () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), request: vi.fn(), maskKey: vi.fn(() => "***") }));
vi.mock("@/lib/dataDir.js", () => ({ get DATA_DIR() { return m.dir; } }));
vi.mock("@/lib/db/repos/settingsRepo", () => ({ getSettings: vi.fn(async () => ({})) }));
vi.mock("@/lib/enabledModelsDb", () => ({ getEnabledModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: vi.fn(async () => ({})) }));

import { GET, POST } from "../../src/app/api/v1/images/upscale/route.js";
import topaz from "../../open-sse/providers/registry/topaz.js";
import stability from "../../open-sse/providers/registry/stability-ai.js";

const REGISTRATION = JSON.parse(fs.readFileSync(new URL("../../open-sse/services/providerParity/native-image-upscale/registration.json", import.meta.url), "utf8"));

function png(width = 100, height = 50) {
  const head = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dims = Buffer.alloc(8);
  dims.writeUInt32BE(width, 0);
  dims.writeUInt32BE(height, 4);
  return Buffer.concat([head, dims, Buffer.alloc(24, 9)]);
}
const PNG = png();
const OUT = png(200, 100);
const SOURCE = `data:image/png;base64,${PNG.toString("base64")}`;
const KEYS = { topaz: "tpz-SYNTHETIC-upscale-route-key", "stability-ai": "sk-SYNTHETIC-stability-route-key" };

let fetchMock;
const post = (body) => POST(new Request("http://localhost/v1/images/upscale", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
}));

beforeEach(() => {
  vi.clearAllMocks();
  m.settings = {};
  m.rows.clear();
  for (const provider of Object.keys(KEYS)) {
    const id = `${provider}-selected`;
    m.rows.set(id, { id, connectionId: id, provider, apiKey: KEYS[provider], isActive: true, authType: "apikey", providerSpecificData: {} });
  }
  m.credentials = vi.fn(async (provider, excluded) => {
    const row = m.rows.get(`${provider}-selected`);
    return !row || excluded?.has?.(row.id) ? null : { ...row, _connection: { ...row } };
  });
  m.save = vi.fn(async () => true);
  fetchMock = vi.fn(async (url) => { throw new Error(`unexpected network request: ${url}`); });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => {
  if (isolated.had) process.env.DATA_DIR = isolated.previous;
  else delete process.env.DATA_DIR;
  fs.rmSync(isolated.dir, { recursive: true, force: true });
});

describe("registration", () => {
  it("is registered by this unit and adds upscale to topaz and stability-ai without removing anything", () => {
    expect(REGISTRATION).toMatchObject({ status: "registered", registeredBy: "register-wave3-image-upscale" });
    expect(topaz.serviceKinds).toEqual(["image", "upscale"]);
    expect(topaz.models.map((row) => row.id)).toEqual(["topaz-enhance"]);
    expect(topaz.upscaleConfig.models.map((row) => row.id)).toEqual(["topaz-enhance"]);
    expect(stability.serviceKinds).toEqual(["image", "upscale"]);
    expect(stability.models.map((row) => row.id)).toEqual(["stable-image-ultra", "stable-image-core", "sd3.5-large", "sd3.5-large-turbo", "sd3.5-medium"]);
    expect(stability.upscaleConfig.models.map((row) => row.id)).toEqual(["fast", "conservative", "creative"]);
  });
});

describe("GET /v1/images/upscale", () => {
  it("answers the source discovery list with no network", async () => {
    const response = await GET(new Request("http://localhost/v1/images/upscale"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.object).toBe("list");
    expect(body.data.map((row) => row.id)).toEqual([
      "stability-ai/fast", "stability-ai/conservative", "stability-ai/creative", "topaz/topaz-enhance",
      "syntx/magnific/magnific", "stx/magnific/magnific", "syntx/topaz_ai/topaz", "stx/topaz_ai/topaz", "syntx/ideogram/upscale", "stx/ideogram/upscale",
    ]);
    expect(body.data[3]).toEqual({ id: "topaz/topaz-enhance", name: "Topaz Labs Enhance", provider: "topaz", format: "topaz-upscale" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST /v1/images/upscale", () => {
  it("upscales on Topaz once and records accounting exactly once", async () => {
    fetchMock.mockResolvedValueOnce(new Response(OUT, { headers: { "content-type": "image/png" } }));
    const response = await post({ model: "topaz/topaz-enhance", image: SOURCE, factor: 2, response_format: "b64_json" });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data).toEqual([{ b64_json: OUT.toString("base64") }]);
    expect(body.upscale).toMatchObject({ provider: "topaz", model: "topaz-enhance", factor: 2, width: 200, height: 100 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.topazlabs.com/image/v1/enhance");
    expect(init.headers["X-API-Key"]).toBe(KEYS.topaz);
    expect(init.redirect).toBe("manual");
    expect(m.save).toHaveBeenCalledTimes(1);
    expect(m.save.mock.calls[0][0]).toMatchObject({
      provider: "topaz", model: "topaz-enhance", connectionId: "topaz-selected", endpoint: "/v1/images/upscale", nativeUnits: { images: 1 },
    });
  });

  it("upscales on Stability AI fast once and records accounting exactly once", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ image: PNG.toString("base64"), finish_reason: "SUCCESS", seed: 7 }), {
      headers: { "content-type": "application/json" },
    }));
    const response = await post({ model: "stability-ai/fast", image: SOURCE });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data).toEqual([{ url: SOURCE }]);
    expect(body.upscale).toMatchObject({ provider: "stability-ai", model: "fast", output_format: "png" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.stability.ai/v2beta/stable-image/upscale/fast");
    expect(init.headers.Authorization).toBe(`Bearer ${KEYS["stability-ai"]}`);
    expect(m.save).toHaveBeenCalledTimes(1);
    expect(m.save.mock.calls[0][0]).toMatchObject({ provider: "stability-ai", model: "fast", connectionId: "stability-ai-selected", nativeUnits: { images: 1 } });
  });

  it.each([
    ["a loopback URL", "http://127.0.0.1/source.png"],
    ["a private URL", "https://10.0.0.5/source.png"],
    ["a URL with credentials", "https://user:pass@93.184.216.34/source.png"],
  ])("refuses %s as source before any account or fetch", async (_name, image) => {
    const response = await post({ model: "topaz/topaz-enhance", image });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(m.credentials).not.toHaveBeenCalled();
    expect(m.save).not.toHaveBeenCalled();
  });

  it.each(["adobe-firefly/topaz", "firefly/topaz-bloom", "adobe-firefly-api/topaz"])("answers the unavailable %s with 501 and no credential or network", async (model) => {
    const response = await post({ model, image: SOURCE });
    expect(response.status).toBe(501);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(m.credentials).not.toHaveBeenCalled();
    expect(m.save).not.toHaveBeenCalled();
  });

  it.each(["syntx/magnific/magnific", "stx/ideogram/upscale"])("keeps unregistered SYNTX %s on the not-configured answer with no network", async (model) => {
    const response = await post({ model, image: SOURCE, factor: 2 });
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toMatch(/No upscale adapter is configured for syntx/);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(m.credentials).not.toHaveBeenCalled();
  });

  it("records an uncertain vendor failure once as accepted work and never resends it", async () => {
    fetchMock.mockResolvedValueOnce(new Response(`echo ${KEYS.topaz}`, { status: 503 }));
    const response = await post({ model: "topaz/topaz-enhance", image: SOURCE });
    expect(response.status).toBe(502);
    expect(response.headers.get("x-durindoor-accepted-job")).toBe("1");
    expect(await response.text()).not.toContain(KEYS.topaz);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m.save).toHaveBeenCalledTimes(1);
    expect(m.save.mock.calls[0][0]).toMatchObject({ costSource: "accepted-job", connectionId: "topaz-selected", endpoint: "/v1/images/upscale" });
  });
});
