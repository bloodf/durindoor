// The real synchronous video handler must dispatch the post-refresh credential.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ select: vi.fn(), refresh: vi.fn(), dispatch: vi.fn(), mark: vi.fn() }));
vi.mock("@/sse/services/admission.js", () => ({ admit: async () => ({ settings: {}, apiKey: "synthetic-caller", auth: { apiKeyId: "synthetic-key" } }) }));
vi.mock("@/sse/services/apiKeyPolicy.js", () => ({ enforceApiKeyModelPolicy: vi.fn(), recordAcceptedJobUsage: vi.fn(), recordApiKeyUsage: vi.fn(), recordApiKeyUsageForResponse: vi.fn() }));
vi.mock("@/sse/services/auth.js", () => ({ getProviderCredentialsWithQuotaPreflight: m.select, markAccountUnavailable: m.mark, clearAccountError: vi.fn() }));
vi.mock("@/sse/services/tokenRefresh.js", () => ({ checkAndRefreshToken: m.refresh, updateProviderCredentials: vi.fn() }));
vi.mock("@/lib/localDb", () => ({ getSettings: async () => ({}), getApiKeyByKey: vi.fn(), getProviderConnectionById: vi.fn(), getApiKeyProviderConnectionIds: async () => [] }));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ retractAcceptedUsage: vi.fn(), getBillingEpoch: async () => null }));
vi.mock("@/lib/db/repos/mediaJobsRepo.js", () => ({ createMediaJob: vi.fn(), getMediaJob: vi.fn(), finishMediaJob: vi.fn() }));
vi.mock("@/lib/db/repos/reportQueriesRepo.js", () => ({ assertVideoBillingEpoch: vi.fn() }));
// Registration and model policy have their own tests. Keep this test at the
// handler's admitted-model boundary while using its actual refresh/dispatch path.
vi.mock("@/sse/handlers/media/pipeline.js", async (original) => ({ ...await original(), resolveTypedMediaModel: async (_request, id) => { const [provider, model] = id.split("/"); return { provider, model }; } }));
vi.mock("@/sse/services/mediaTransport.js", () => ({ mediaEndpointSupport: () => ({ supported: true }) }));
vi.mock("@/sse/services/mediaRoutes.js", async (original) => ({ ...await original(), wantsDefaultRoute: () => false }));
vi.mock("open-sse/handlers/videoGenerationCore.js", () => ({ handleVideoGenerationCore: m.dispatch, supportsVideoGeneration: () => true }));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: () => { throw new Error("unexpected proxy transport"); } }));
import { handleVideoGeneration } from "../../src/sse/handlers/video.js";
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", () => { throw new Error("unexpected network transport"); });
  m.refresh.mockImplementation(async (_provider, credentials) => ({ ...credentials, accessToken: "synthetic-refreshed-token" }));
  m.dispatch.mockResolvedValue({ success: false, status: 401, error: "synthetic rejection", response: new Response("synthetic rejection", { status: 401 }) });
});
afterEach(() => vi.unstubAllGlobals());
it.each([
  ["renderhour", "oauth", true],
  ["grok-cli", "oauth", true],
  ["xai", "oauth", true],
  ["xai", "apikey", false],
])("%s/%s refresh selection and health snapshot", async (provider, authType, refreshed) => {
  const selected = { connectionId: "synthetic-connection", authType, ...(authType === "oauth" ? { accessToken: "synthetic-stored-token" } : { apiKey: "synthetic-api-key" }) };
  m.select.mockResolvedValue(selected);
  const request = new Request("http://local/v1/video/generations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: `${provider}/synthetic-model`, prompt: "synthetic" }) });
  expect((await handleVideoGeneration(request)).status).toBe(401);
  expect(m.refresh).toHaveBeenCalledTimes(refreshed ? 1 : 0);
  if (refreshed) expect(m.refresh).toHaveBeenCalledWith(provider, selected);
  expect(m.select).toHaveBeenCalledOnce();
  expect(m.dispatch).toHaveBeenCalledOnce();
  const sent = m.dispatch.mock.calls[0][0];
  expect(sent.provider).toBe(provider);
  expect(sent.signal).toBe(request.signal);
  expect(sent.credentials).toEqual(refreshed ? { ...selected, accessToken: "synthetic-refreshed-token" } : selected);
  expect(m.mark).toHaveBeenCalledOnce();
  expect(m.mark.mock.calls[0][6].usedCredential).toBe(refreshed ? "synthetic-refreshed-token" : "synthetic-api-key");
});
