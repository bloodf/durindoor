import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProviderConnections: vi.fn(), getCombos: vi.fn(), getCustomModels: vi.fn(),
  getModelAliases: vi.fn(), getDisabledModels: vi.fn(), getSettings: vi.fn(),
  resolveConnectionProxyConfig: vi.fn(), proxyAwareFetch: vi.fn(),
}));
vi.mock("@/lib/localDb", () => ({
  getProviderConnections: mocks.getProviderConnections, getCombos: mocks.getCombos,
  getCustomModels: mocks.getCustomModels, getModelAliases: mocks.getModelAliases,
}));
vi.mock("@/lib/enabledModelsDb", () => ({ getEnabledModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: mocks.getDisabledModels }));
vi.mock("@/lib/db/repos/settingsRepo", () => ({ getSettings: mocks.getSettings }));
vi.mock("@/lib/db/helpers/kvStore.js", () => ({
  makeKv: () => ({ getAll: async () => ({}) }),
}));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: mocks.resolveConnectionProxyConfig }));
vi.mock("@/sse/services/tokenRefresh", () => ({ updateProviderCredentials: vi.fn() }));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: mocks.proxyAwareFetch }));

import { buildModelsList, LLM_KIND } from "../../src/app/api/v1/models/buildModelsList.js";
import { resolveClinepassModels } from "../../open-sse/services/catalogs/clinepassModels.js";

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CLINE_LIVE_CATALOG = "true";
  mocks.getProviderConnections.mockResolvedValue([{ id: "account-4959", provider: "cline", authType: "oauth", accessToken: "token-4959", isActive: true, providerSpecificData: {} }]);
  mocks.getCombos.mockResolvedValue([]);
  mocks.getCustomModels.mockResolvedValue([]);
  mocks.getModelAliases.mockResolvedValue([]);
  mocks.getDisabledModels.mockResolvedValue({});
  mocks.getSettings.mockResolvedValue({});
  mocks.resolveConnectionProxyConfig.mockResolvedValue(null);
});
afterEach(() => { delete process.env.CLINE_LIVE_CATALOG; vi.unstubAllGlobals(); });

it("keeps regular catalog IDs and excludes subscription IDs when the free feed fails", async () => {
  mocks.proxyAwareFetch.mockImplementation(async (url) => url.endsWith("/recommended-models")
    ? { ok: false }
    : { ok: true, json: async () => [{ id: "regular/fixture", name: "Regular" }, { id: "cline-pass/fixture", name: "Subscription" }] });
  const ids = (await buildModelsList([LLM_KIND])).map((model) => model.id);
  expect(ids).toContain("cl/regular/fixture");
  expect(ids).not.toContain("cl/cline-pass/fixture");
});

it("returns only subscription IDs with their canonical upstream identity after a failed feed", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url) => String(url).endsWith("/recommended-models")
    ? { ok: false }
    : { ok: true, json: async () => [{ id: "regular/fixture" }, { id: "cline-free/fixture" }, { id: "cline-pass/fixture", name: "Subscription" }] }));
  await expect(resolveClinepassModels({ apiKey: "key-4959" })).resolves.toEqual({
    models: [{ id: "fixture", name: "Subscription", upstreamModelId: "cline-pass/fixture" }],
  });
});
