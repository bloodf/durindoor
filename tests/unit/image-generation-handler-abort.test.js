// #1500: a client abort must not cool down the account, fall through accounts, or keep a combo going.
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  core: vi.fn(),
  credentials: vi.fn(),
  markUnavailable: vi.fn(),
  comboModels: vi.fn(),
  noAuth: vi.fn(),
  wantsDefault: vi.fn(),
  route: vi.fn(),
  comboByName: vi.fn()
}));

vi.mock("../../open-sse/handlers/imageGenerationCore.js", () => ({ handleImageGenerationCore: m.core }));
vi.mock("../../src/sse/services/auth.js", () => ({
  getProviderCredentialsWithQuotaPreflight: m.credentials,
  getNoAuthProviderCredentials: m.noAuth,
  markAccountUnavailable: m.markUnavailable,
  clearAccountError: vi.fn(),
  resolveClientApiKey: vi.fn(async () => ({ apiKey: null, auth: { ok: true, apiKeyId: null, billingEpoch: null } }))
}));
// The app combo wrapper (src/sse/services/combo.js) binds the app database's
// `getComboByName` into the core routing policy, so the database mock exposes
// the same lookup the app uses. The core policy itself stays real: it resolves
// the combo through that binding, and without an injected lookup it fails
// closed instead of treating the combo as unrestricted.
vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(async () => ({})),
  getApiKeyByKey: vi.fn(async () => null),
  getComboForModel: vi.fn(async () => null),
  getComboByName: m.comboByName,
  getProviderConnections: vi.fn(async () => []),
  getApiKeyProviderConnectionIds: vi.fn(async () => [])
}));
vi.mock("../../src/sse/services/model.js", () => ({
  getModelInfo: vi.fn(async (model) => {
    const [provider, ...rest] = String(model).split("/");
    return { provider, model: rest.join("/") };
  }),
  getComboModels: m.comboModels,
  getComboCanonicalName: vi.fn(async () => null)
}));
vi.mock("../../src/sse/services/tokenRefresh.js", () => ({
  updateProviderCredentials: vi.fn(async () => true),
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials)
}));
// The handler records accepted and cancelled work on the ledger too, so the
// whole usage surface is mocked instead of only its success path.
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: vi.fn(async () => null),
  recordApiKeyUsage: vi.fn(async () => undefined),
  recordApiKeyUsageForResponse: vi.fn(async (_key, response) => response),
  recordCancelledUsage: vi.fn(async () => undefined)
}));
vi.mock("../../src/sse/utils/requestCorrelation.js", () => ({
  captureRequestBillingEpoch: vi.fn(async () => {}),
  getRequestId: vi.fn(() => "req-1"),
  withRequestCorrelation: (fn) => fn
}));
// Only the database-backed route resolution is stubbed. The default-route
// combo options stay the production ones, because they decide the combo
// strategy and the empty-body retry the abort path depends on.
vi.mock("../../src/sse/services/mediaRoutes.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    wantsDefaultRoute: (...args) => m.wantsDefault(...args),
    resolveMediaRoute: (...args) => m.route(...args)
  };
});

const { handleImageGeneration } = await import("../../src/sse/handlers/imageGeneration.js");

const abortedResult = () => ({
  success: false,
  status: 499,
  error: "Image generation request aborted",
  response: new Response(JSON.stringify({ error: { message: "aborted" } }), { status: 499 })
});

function request(controller, model = "runwayml/gen4_image") {
  return new Request("http://localhost/v1/images/generations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, prompt: "a fox" }),
    signal: controller.signal
  });
}

describe("image generation handler: client abort", () => {
  beforeEach(() => {
    // Every test owns its mock state. A queued `mockImplementationOnce` from an
    // earlier test would otherwise answer this test's core call with another
    // test's controller, and the abort assertions would count foreign calls.
    vi.clearAllMocks();
    m.core.mockReset();
    m.credentials.mockReset();
    m.markUnavailable.mockReset();
    m.comboModels.mockReset();
    m.noAuth.mockReset();
    m.wantsDefault.mockReset();
    m.route.mockReset();
    m.comboByName.mockReset();

    m.core.mockResolvedValue({ success: true, response: new Response("ok"), accounting: {} });
    m.comboModels.mockResolvedValue(null);
    // No persisted combo row: the routing policy resolves to unrestricted.
    m.comboByName.mockResolvedValue(null);
    m.wantsDefault.mockReturnValue(false);
    // Bounded: a second account lookup means the handler fell through to another account.
    m.credentials
      .mockResolvedValueOnce({ connectionId: "conn-1", apiKey: "k" })
      .mockResolvedValue({ allRateLimited: true, lastError: "exhausted", retryAfter: null });
    m.markUnavailable.mockResolvedValue({ shouldFallback: true });
  });

  it("passes request.signal to the core and returns 499 without marking the account or trying others", async () => {
    const ctrl = new AbortController();
    m.core.mockImplementation(async () => { ctrl.abort(); return abortedResult(); });
    const req = request(ctrl);
    const response = await handleImageGeneration(req);
    expect(response.status).toBe(499);
    expect(m.core.mock.calls[0][0].signal).toBe(req.signal);
    expect(m.markUnavailable).not.toHaveBeenCalled();
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(m.core).toHaveBeenCalledTimes(1);
  });

  it("still marks the account unavailable for a genuine provider failure", async () => {
    const ctrl = new AbortController();
    m.core.mockResolvedValue({ success: false, status: 502, error: "boom", response: new Response("{}", { status: 502 }) });
    m.markUnavailable.mockResolvedValue({ shouldFallback: false });
    await handleImageGeneration(request(ctrl));
    expect(m.markUnavailable).toHaveBeenCalledTimes(1);
  });

  it("a combo stops on client abort and does not try the next member", async () => {
    const ctrl = new AbortController();
    m.comboModels.mockResolvedValue(["runwayml/gen4_image", "fal-ai/flux"]);
    m.credentials.mockReset().mockResolvedValue({ connectionId: "conn-1", apiKey: "k" });
    m.core
      .mockImplementationOnce(async () => { ctrl.abort(); return abortedResult(); })
      .mockResolvedValue({ success: true, response: new Response("ok"), accounting: {} });
    const req = request(ctrl, "my-combo");
    const response = await handleImageGeneration(req);
    expect(response.status).toBe(499);
    expect(m.core).toHaveBeenCalledTimes(1);
    expect(m.core.mock.calls[0][0].signal).toBe(req.signal);
    expect(m.markUnavailable).not.toHaveBeenCalled();
    // The named combo resolved its routing policy through the app database
    // binding, and the abort stopped it before a second account was tried.
    expect(m.comboByName).toHaveBeenCalledWith("my-combo");
    expect(m.credentials).toHaveBeenCalledTimes(1);
  });

  // The core reports 502 here, so only the combo's own signal check can stop it.
  const abortThenSucceed = (ctrl) => m.core
    .mockImplementationOnce(async () => {
      ctrl.abort();
      return { success: false, status: 502, error: "x", response: new Response("{}", { status: 502 }) };
    })
    .mockResolvedValue({ success: true, response: new Response("ok"), accounting: {} });

  it("named combo stops on client abort even when the core reports a plain failure", async () => {
    const ctrl = new AbortController();
    m.credentials.mockReset().mockResolvedValue({ connectionId: "conn-1", apiKey: "k" });
    m.comboModels.mockResolvedValue(["runwayml/gen4_image", "fal-ai/flux"]);
    abortThenSucceed(ctrl);
    const response = await handleImageGeneration(request(ctrl, "my-combo"));
    expect(response.status).toBe(499);
    expect(m.core).toHaveBeenCalledTimes(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
  });

  it("default-route combo stops on client abort even when the core reports a plain failure", async () => {
    const ctrl = new AbortController();
    m.credentials.mockReset().mockResolvedValue({ connectionId: "conn-1", apiKey: "k" });
    m.wantsDefault.mockReturnValue(true);
    m.route.mockResolvedValue({ models: ["runwayml/gen4_image", "fal-ai/flux"] });
    abortThenSucceed(ctrl);
    const response = await handleImageGeneration(request(ctrl, "default"));
    expect(response.status).toBe(499);
    expect(m.core).toHaveBeenCalledTimes(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
  });

  it("no-auth providers also receive request.signal", async () => {
    const ctrl = new AbortController();
    m.noAuth.mockResolvedValue({ connectionId: "n1" });
    m.core.mockResolvedValue({ success: true, response: new Response("ok"), accounting: {} });
    const req = request(ctrl, "sdwebui/sdxl");
    await handleImageGeneration(req);
    expect(m.core.mock.calls[0][0].signal).toBe(req.signal);
  });
});
