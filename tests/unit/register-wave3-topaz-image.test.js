import fs from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fixture storage isolation, as in register-native-10: claim a private
// DATA_DIR before any application import and restore only our own env key.
const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-wave3-topaz-data-"));
  process.env.DATA_DIR = dir;
  return { dir, had, previous };
});

const m = vi.hoisted(() => ({
  dir: isolated.dir,
  credentials: null,
  save: null,
  settings: {},
  rows: new Map(),
}));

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
vi.mock("@/lib/db/repos/mediaJobsRepo.js", () => ({ createMediaJob: vi.fn(), getMediaJob: vi.fn(), finishMediaJob: vi.fn() }));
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
vi.mock("../../src/sse/services/mediaRoutes.js", () => ({
  wantsDefaultRoute: () => false,
  resolveMediaRoute: vi.fn(),
  defaultRouteComboOptions: () => ({}),
  listMediaRouteCandidates: vi.fn(),
  providerOfModelId: vi.fn(),
  supportsVideoJobs: () => false,
  supportsTranslation: () => false,
}));
vi.mock("../../open-sse/services/comboRoutingPolicy.js", () => ({ getComboRoutingPolicy: vi.fn(async () => null) }));
vi.mock("@/lib/dataDir.js", () => ({ get DATA_DIR() { return m.dir; } }));
vi.mock("@/lib/db/repos/settingsRepo", () => ({ getSettings: vi.fn(async () => ({})) }));
vi.mock("@/lib/enabledModelsDb", () => ({ getEnabledModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: vi.fn(async () => ({})) }));

import { POST as images } from "../../src/app/api/v1/images/generations/route.js";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);
const input = `data:image/png;base64,${PNG.toString("base64")}`;
let fetchMock;
const invoke = (extra = {}) => images(new Request("http://localhost/v1/images/generations", {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ model: "topaz/topaz-enhance", image: input, response_format: "b64_json", ...extra }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  m.settings = {};
  m.rows.clear();
  const row = { id: "topaz-selected", connectionId: "topaz-selected", provider: "topaz", apiKey: "synthetic-topaz-key", isActive: true, authType: "apikey", providerSpecificData: {} };
  m.rows.set(row.id, row);
  m.credentials = vi.fn(async (_provider, excluded) => excluded?.has?.(row.id) ? null : { ...row, _connection: { ...row } });
  m.save = vi.fn(async () => true);
  fetchMock = vi.fn(async () => { throw new Error("unexpected network request"); });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => {
  if (isolated.had) process.env.DATA_DIR = isolated.previous;
  else delete process.env.DATA_DIR;
  fs.rmSync(isolated.dir, { recursive: true, force: true });
});

describe("registered Topaz public image route (closed mock network)", () => {
  it("uploads once, returns the image and records accounting exactly once", async () => {
    fetchMock.mockResolvedValueOnce(new Response(PNG, { headers: { "content-type": "image/png" } }));
    const response = await invoke();
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual([{ b64_json: PNG.toString("base64") }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.topazlabs.com/image/v1/enhance");
    expect(init.headers["X-API-Key"]).toBe("synthetic-topaz-key");
    expect(init.redirect).toBe("manual");
    expect(init.body).toBeInstanceOf(FormData);
    expect(m.save).toHaveBeenCalledTimes(1);
    expect(m.save.mock.calls[0][0]).toMatchObject({ provider: "topaz", connectionId: "topaz-selected", nativeUnits: { images: 1 } });
  });

  it("redacts an upstream error and records uncertain work once without replay", async () => {
    fetchMock.mockResolvedValueOnce(new Response("synthetic-topaz-key secret upstream body", { status: 503 }));
    const response = await invoke();
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("synthetic-topaz-key");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m.save).toHaveBeenCalledTimes(1);
    expect(m.save.mock.calls[0][0]).toMatchObject({ costSource: "accepted-job", connectionId: "topaz-selected" });
  });

  it("refuses an out-of-bound size without network or accounting", async () => {
    const response = await invoke({ size: "8193x1024" });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(m.save).not.toHaveBeenCalled();
  });
});
