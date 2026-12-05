import { beforeEach, describe, expect, it, vi } from "vitest";

// Behavioral coverage for upstream #2203: per-key combo access control.
// The guard lives in src/sse/handlers/chat.js (and siblings) and must reject a
// request whose API key is not granted the requested combo BEFORE the combo
// engine runs. We stub handleComboChat itself so the test exercises only the
// gate: denied -> 403 and handleComboChat never called; allowed -> gate passes
// and handleComboChat drives the 200.
//
// Boundary note: the app/core boundary extraction moved the refresh adapter
// into src/sse/services/tokenRefresh.js, where src/sse/services/chatCoreRuntime.js
// binds it. The mocks below therefore keep the REAL modules and stub only the
// network, credential-write and database callbacks this file must not perform,
// so the real validators, constants and the frozen adapter stay authoritative.

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getApiKeyByKey: vi.fn(),
  getApiKeyUsageLimitStatus: vi.fn(),
  getComboByName: vi.fn(),
  getComboModels: vi.fn(),
  getComboCanonicalName: vi.fn(),
  extractApiKey: vi.fn(),
  getModelInfo: vi.fn(),
  evaluateApiKeyAuth: vi.fn(),
  enforceApiKeyModelPolicy: vi.fn(),
  handleComboChat: vi.fn(),
  handleFusionChat: vi.fn(),
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(),
}));

// Database boundary. The three trailing callbacks are the ones the real app
// refresh chain reads (connection lookup, credential write, proxy-pool lookup);
// they are stubbed so no query and no credential write ever happens here.
vi.mock("@/lib/localDb", () => ({
  getSettings: mocks.getSettings,
  getApiKeyByKey: mocks.getApiKeyByKey,
  getApiKeyUsageLimitStatus: mocks.getApiKeyUsageLimitStatus,
  getComboByName: mocks.getComboByName,
  getComboForModel: vi.fn(async () => null),
  getProviderConnectionById: vi.fn(async () => null),
  updateProviderConnection: vi.fn(async () => false),
  getProxyPoolById: vi.fn(async () => null),
}));

vi.mock("../../src/sse/services/model.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getComboModels: mocks.getComboModels,
  getComboCanonicalName: mocks.getComboCanonicalName,
  getModelInfo: mocks.getModelInfo,
  loadCustomCapabilities: async () => null,
}));

vi.mock("../../src/sse/services/auth.js", () => ({
  extractApiKey: mocks.extractApiKey,
  evaluateApiKeyAuth: mocks.evaluateApiKeyAuth,
  resolveClientApiKey: async (request, options) => ({
    apiKey: mocks.extractApiKey(request),
    auth: await mocks.evaluateApiKeyAuth(mocks.extractApiKey(request), { ...options, request }),
  }),
  isValidApiKey: vi.fn(async () => true),
  getProviderCredentials: vi.fn(),
  getProviderCredentialsWithQuotaPreflight: vi.fn(),
  markAccountUnavailable: vi.fn(),
  clearAccountError: vi.fn(),
}));

vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: mocks.enforceApiKeyModelPolicy,
  isModelAllowed: vi.fn(() => true),
  recordApiKeyUsage: vi.fn(),
  recordApiKeyUsageForResponse: vi.fn(),
}));

// The combo module also carries the real admission helpers the app reads
// (`getFusionRequiredInput`, `comboPolicyRejection`). Keep the real module and
// stub only the two combo-engine entry points, so this file exercises the
// access-control gate without ever running the engine.
vi.mock("open-sse/services/combo.js", async (importOriginal) => ({
  ...(await importOriginal()),
  handleComboChat: mocks.handleComboChat,
  handleFusionChat: mocks.handleFusionChat,
}));

vi.mock("../../open-sse/handlers/chatCore.js", () => ({
  handleChatCore: vi.fn(),
}));

// ─── App/core boundary: the refresh adapter is app-owned ────────────────────
// The accepted app/core boundary extraction moved the refresh adapter into this
// app module: src/sse/services/chatCoreRuntime.js binds the exported frozen
// `refreshRuntime` object from here. A factory mock that returned only the two
// call sites dropped that export, so the module graph failed to evaluate and
// every assertion in this file failed before it could run.
//
// Keep the REAL module (importOriginal) so the frozen adapter, `runtimeOptions`
// and the real refresh validators/constants stay authoritative, and override
// ONLY the two callbacks this test must not perform for real: the proactive
// provider network refresh and the credential write.
vi.mock("../../src/sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  checkAndRefreshToken: mocks.checkAndRefreshToken,
  updateProviderCredentials: mocks.updateProviderCredentials,
}));

// `removeConnection` belongs to the same closed boundary: the real refresh
// module imports it next to `getProjectIdForConnection`.
vi.mock("../../open-sse/services/projectId.js", () => ({
  getProjectIdForConnection: vi.fn(),
  removeConnection: vi.fn(),
}));

const API_KEY = "sk-test-key";

function makeRequest(model = "combo-privileged") {
  return new Request("http://localhost/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: "hello" }],
    }),
  });
}

describe("per-key combo access control (#2203)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.extractApiKey.mockReturnValue(API_KEY);
    mocks.getSettings.mockResolvedValue({ requireApiKey: false });
    mocks.evaluateApiKeyAuth.mockResolvedValue({ ok: true });
    mocks.getApiKeyUsageLimitStatus.mockResolvedValue({ exceeded: false, usedTokens: 0, limitTokens: 0 });
    mocks.enforceApiKeyModelPolicy.mockResolvedValue(null);
    mocks.getComboByName.mockImplementation(async (name) => (
      name === "Combo-Privileged"
        ? { id: "combo-privileged-id", name: "Combo-Privileged", allowedConnectionIds: [] }
        : null
    ));
    mocks.getComboModels.mockImplementation(async (model) =>
      model.toLowerCase() === "combo-privileged" ? ["prov/model-a", "prov/model-b"] : null
    );
    mocks.getComboCanonicalName.mockImplementation(async (model) =>
      model.toLowerCase() === "combo-privileged" ? "Combo-Privileged" : null
    );
    mocks.getModelInfo.mockImplementation(async (modelStr) => ({ provider: "prov", model: modelStr }));
    mocks.handleComboChat.mockResolvedValue(new Response("ok", { status: 200 }));
    mocks.handleFusionChat.mockResolvedValue(new Response("ok", { status: 200 }));
  });

  it("denies a differently cased request when the canonical combo is not granted", async () => {
    mocks.getApiKeyByKey.mockResolvedValue({
      name: "limited-key",
      allowedCombos: ["combo-other"],
    });

    const { handleChat } = await import("../../src/sse/handlers/chat.js");
    const res = await handleChat(makeRequest("COMBO-PRIVILEGED"));

    expect(res.status).toBe(403);
    expect(mocks.handleComboChat).not.toHaveBeenCalled();
  });

  it("uses the canonical combo name for strategy and rotation", async () => {
    mocks.getSettings.mockResolvedValue({
      requireApiKey: false,
      comboStrategies: { "Combo-Privileged": { fallbackStrategy: "round-robin" } },
    });
    mocks.getApiKeyByKey.mockResolvedValue({ name: "granted-key", allowedCombos: ["Combo-Privileged"] });

    const { handleChat } = await import("../../src/sse/handlers/chat.js");
    const res = await handleChat(makeRequest("COMBO-PRIVILEGED"));

    expect(res.status, await res.clone().text()).toBe(200);
    expect(mocks.handleComboChat).toHaveBeenCalledWith(expect.objectContaining({
      comboName: "Combo-Privileged",
      comboStrategy: "round-robin",
    }));
  });

  it("denies (403) a key whose allowedCombos does not include the requested combo, and never runs the combo engine", async () => {
    mocks.getApiKeyByKey.mockResolvedValue({
      name: "limited-key",
      allowedCombos: ["combo-other"], // does NOT include combo-privileged
    });

    const { handleChat } = await import("../../src/sse/handlers/chat.js");
    const res = await handleChat(makeRequest("combo-privileged"));

    expect(res.status).toBe(403);
    // Guard must short-circuit before the combo engine.
    expect(mocks.handleComboChat).not.toHaveBeenCalled();
    expect(mocks.handleFusionChat).not.toHaveBeenCalled();
    expect(mocks.enforceApiKeyModelPolicy).not.toHaveBeenCalled();
  });

  it("allows a key whose allowedCombos includes the requested combo and runs the combo engine (200)", async () => {
    mocks.getApiKeyByKey.mockResolvedValue({
      name: "granted-key",
      allowedCombos: ["Combo-Privileged"],
    });

    const { handleChat } = await import("../../src/sse/handlers/chat.js");
    const res = await handleChat(makeRequest("combo-privileged"));

    expect(res.status, await res.clone().text()).toBe(200);
    expect(mocks.handleComboChat).toHaveBeenCalled();
  });

  it("empty allowedCombos means unrestricted: key runs the combo engine", async () => {
    mocks.getApiKeyByKey.mockResolvedValue({
      name: "open-key",
      allowedCombos: [],
    });

    const { handleChat } = await import("../../src/sse/handlers/chat.js");
    const res = await handleChat(makeRequest("combo-privileged"));

    expect(res.status, await res.clone().text()).toBe(200);
    expect(mocks.handleComboChat).toHaveBeenCalled();
  });

});

describe("per-key allowAutoCombos gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.extractApiKey.mockReturnValue(API_KEY);
    mocks.getSettings.mockResolvedValue({ requireApiKey: false });
    mocks.evaluateApiKeyAuth.mockResolvedValue({ ok: true });
    mocks.getApiKeyUsageLimitStatus.mockResolvedValue({ exceeded: false, usedTokens: 0, limitTokens: 0 });
    mocks.enforceApiKeyModelPolicy.mockResolvedValue(null);
    // `auto/gemini` is a virtual id: no stored combo row, so canonical-name /
    // getComboModels resolution both miss and the allowedCombos ACL above
    // never fires for it (mirrors production: resolveRequestedComboName
    // returns null for auto/* ids).
    mocks.getComboByName.mockResolvedValue(null);
    mocks.getComboModels.mockResolvedValue(null);
    mocks.getComboCanonicalName.mockResolvedValue(null);
    mocks.getModelInfo.mockImplementation(async (modelStr) => ({ provider: "prov", model: modelStr }));
    mocks.handleComboChat.mockResolvedValue(new Response("ok", { status: 200 }));
    mocks.handleFusionChat.mockResolvedValue(new Response("ok", { status: 200 }));
  });

  it("denies auto/* for a key with allowAutoCombos: false, before the combo engine runs", async () => {
    mocks.getApiKeyByKey.mockResolvedValue({
      name: "no-auto-key",
      allowedCombos: [],
      policy: { allowAutoCombos: false },
    });

    const { handleChat } = await import("../../src/sse/handlers/chat.js");
    const res = await handleChat(makeRequest("auto/gemini"));

    expect(res.status).toBe(403);
    expect(mocks.handleComboChat).not.toHaveBeenCalled();
    expect(mocks.handleFusionChat).not.toHaveBeenCalled();
  });

  it("does not 403 auto/* for a key with no policy (default allowed)", async () => {
    mocks.getApiKeyByKey.mockResolvedValue({ name: "default-key", allowedCombos: [] });

    const { handleChat } = await import("../../src/sse/handlers/chat.js");
    const res = await handleChat(makeRequest("auto/gemini"));

    expect(res.status).not.toBe(403);
  });

  it("does not 403 auto/* for a key with allowAutoCombos: true", async () => {
    mocks.getApiKeyByKey.mockResolvedValue({
      name: "auto-key",
      allowedCombos: [],
      policy: { allowAutoCombos: true },
    });

    const { handleChat } = await import("../../src/sse/handlers/chat.js");
    const res = await handleChat(makeRequest("auto/gemini"));

    expect(res.status).not.toBe(403);
  });

  it("does not gate a non-auto model even when allowAutoCombos is false", async () => {
    mocks.getApiKeyByKey.mockResolvedValue({
      name: "no-auto-key",
      allowedCombos: [],
      policy: { allowAutoCombos: false },
    });

    const { handleChat } = await import("../../src/sse/handlers/chat.js");
    const res = await handleChat(makeRequest("prov/model-a"));

    expect(res.status, await res.clone().text()).not.toBe(403);
  });
});

describe("mocked tokenRefresh boundary stays faithful to the real app module", () => {
  it("keeps every real export except the two stubbed network/credential-write callbacks", async () => {
    const mocked = await import("../../src/sse/services/tokenRefresh.js");
    const real = await vi.importActual("../../src/sse/services/tokenRefresh.js");
    const stubbed = new Set(["checkAndRefreshToken", "updateProviderCredentials"]);

    const realNames = Object.keys(real).sort();
    expect(realNames.length).toBeGreaterThan(0);
    for (const name of realNames) {
      if (stubbed.has(name)) {
        expect(mocked[name], `${name} must stay stubbed`).not.toBe(real[name]);
      } else {
        // A dropped export breaks evaluation of the whole module graph, which
        // is exactly how the missing `refreshRuntime` export failed this file.
        // Every other export must stay the real reference, never a stand-in.
        expect(mocked[name], `mock must keep the real ${name}`).toBe(real[name]);
      }
    }

    // The adapter stays the real frozen object: core binds it as-is, so the
    // dispatch executor-refresh fallback still reaches the app-owned Codex
    // claim and xAI exchange instead of failing closed.
    expect(Object.isFrozen(mocked.refreshRuntime)).toBe(true);
    expect(mocked.runtimeOptions.runtime).toBe(mocked.refreshRuntime);
    for (const member of ["exchangeAntigravityRefresh", "claimCodexRefreshAttempt", "refreshXaiAccessToken"]) {
      expect(typeof mocked.refreshRuntime[member]).toBe("function");
    }

    // Real core constants, not a hand-written stand-in.
    const core = await import("open-sse/services/tokenRefresh.js");
    expect(mocked.TOKEN_EXPIRY_BUFFER_MS).toBe(core.TOKEN_EXPIRY_BUFFER_MS);
  });
});
