import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "module";
import handoff from "../../open-sse/handlers/nativeRealtimeHandoff.cjs";

const previousControlSecret = process.env.DURINDOOR_CONTROL_PROOF_SECRET;
const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(), getApiKeyByKey: vi.fn(), getApiKeyUsageLimitStatus: vi.fn(), saveRequestUsage: vi.fn(),
  resolveClientApiKey: vi.fn(), getProviderCredentialsWithQuotaPreflight: vi.fn(),
  enforceApiKeyModelPolicy: vi.fn(), getModelInfo: vi.fn(), registry: [],
  getBillingEpoch: vi.fn(), readNativeResourceOwner: vi.fn(), proxyAwareFetch: vi.fn(),
}));
vi.mock("@/lib/localDb", () => ({ getSettings: mocks.getSettings, getApiKeyByKey: mocks.getApiKeyByKey, getApiKeyUsageLimitStatus: mocks.getApiKeyUsageLimitStatus, saveRequestUsage: mocks.saveRequestUsage }));
vi.mock("@/sse/services/auth", () => ({ resolveClientApiKey: mocks.resolveClientApiKey, getProviderCredentialsWithQuotaPreflight: mocks.getProviderCredentialsWithQuotaPreflight }));
vi.mock("@/sse/services/apiKeyPolicy", async (importOriginal) => ({ ...await importOriginal(), enforceApiKeyModelPolicy: mocks.enforceApiKeyModelPolicy }));
vi.mock("@/sse/services/model", () => ({ getModelInfo: mocks.getModelInfo }));
vi.mock("open-sse/config/providerModels", () => ({ PROVIDER_ID_TO_ALIAS: {}, getModelQuotaFamily: vi.fn(), getModelUpstreamId: (_provider, model) => model }));
vi.mock("open-sse/providers/registry/index.js", () => ({ default: mocks.registry }));
vi.mock("@/lib/db/repos/usageRepo.js", async (importOriginal) => ({ ...await importOriginal(), getBillingEpoch: mocks.getBillingEpoch }));
vi.mock("@/sse/services/nativeResourceOwners.js", () => ({ readNativeResourceOwner: mocks.readNativeResourceOwner, createNativeResourceOwner: vi.fn() }));
vi.mock("open-sse/utils/proxyFetch.js", async (importOriginal) => ({ ...await importOriginal(), proxyAwareFetch: mocks.proxyAwareFetch }));

const require = createRequire(import.meta.url);
const { createControlProof, createRealtimeOperatorProof, verifyRealtimeOperatorProof } = require("../../src/mitm/controlProof.js");
const { POST } = await import("../../src/app/api/v1/realtime/native/route.js");
const { resolveCredentialProxyOptions } = await import("../../open-sse/services/oauthCredentialManager.js");

function request(headers = {}, body = { model: "openai/gpt-realtime-2.1", path: "/v1/realtime" }) {
  return new Request("http://localhost/api/v1/realtime/native", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

describe("native realtime credential boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DURINDOOR_CONTROL_PROOF_SECRET = "a".repeat(64);
    mocks.registry.length = 0;
    mocks.registry.push({ id: "openai", models: [{ id: "gpt-realtime-2.1", kind: "realtime" }], realtimeConfig: {
      authScheme: "Bearer", protocols: { realtime: { wsUrl: "wss://api.openai.com/v1/realtime", modelInQuery: true } }
    } });
    mocks.getSettings.mockResolvedValue({ requireApiKey: true });
    mocks.resolveClientApiKey.mockResolvedValue({ apiKey: "gateway-key", auth: { ok: true, apiKeyId: "gateway", billingEpoch: "epoch-before-import" } });
    mocks.enforceApiKeyModelPolicy.mockResolvedValue(null);
    mocks.getModelInfo.mockResolvedValue({ provider: "openai", model: "gpt-realtime-2.1" });
    mocks.getApiKeyByKey.mockResolvedValue(null);
    mocks.getApiKeyUsageLimitStatus.mockResolvedValue({ exceeded: false });
    mocks.saveRequestUsage.mockResolvedValue(true);
    mocks.getProviderCredentialsWithQuotaPreflight.mockResolvedValue({ connectionId: "conn-a", apiKey: "private-provider-secret", providerSpecificData: {
      connectionProxyEnabled: true, connectionProxyUrl: "http://user:private-proxy-secret@127.0.0.1:9000", strictProxy: true, disableEnvProxy: true
    } });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    if (previousControlSecret === undefined) delete process.env.DURINDOOR_CONTROL_PROOF_SECRET;
    else process.env.DURINDOOR_CONTROL_PROOF_SECRET = previousControlSecret;
  });

  it("fails closed before credential resolution without valid owner proof", async () => {
    const result = await POST(request({ "x-9r-owner-port": "43210", "x-9r-owner-proof": "0".repeat(64) }));
    expect(result.status).toBe(404);
    expect(mocks.resolveClientApiKey).not.toHaveBeenCalled();
    expect(mocks.getProviderCredentialsWithQuotaPreflight).not.toHaveBeenCalled();
  });

  it("binds operator proof to model, path, and expiry", () => {
    const expiresAt = Date.now() + 1_000;
    const proof = createRealtimeOperatorProof({ model: "openai/gpt-realtime-2.1", path: "/v1/realtime", expiresAt });
    expect(createControlProof({ method: "POST", pathname: "/api/v1/realtime/native", remotePort: 43210 })).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyRealtimeOperatorProof({ proof, model: "openai/gpt-realtime-2.1", path: "/v1/realtime", expiresAt })).toBe(true);
    expect(verifyRealtimeOperatorProof({ proof, model: "openai/gpt-live-1", path: "/v1/realtime", expiresAt })).toBe(false);
    expect(verifyRealtimeOperatorProof({ proof, model: "openai/gpt-realtime-2.1", path: "/v1/live/sessions", expiresAt })).toBe(false);
    expect(verifyRealtimeOperatorProof({ proof, model: "openai/gpt-realtime-2.1", path: "/v1/realtime", expiresAt: Date.now() - 1 })).toBe(false);
  });

  it("keeps Gemini credentials private and records each generation even when later usage is smaller", async () => {
    mocks.registry.length = 0;
    mocks.registry.push({ id: "gemini", models: [{ id: "gemini-3.8-live", kind: "live" }] });
    mocks.getModelInfo.mockResolvedValue({ provider: "gemini", model: "gemini-3.8-live" });
    const admission = { ok: true, apiKeyId: "gateway", billingEpoch: "epoch-before-import" };
    mocks.resolveClientApiKey.mockResolvedValue({ apiKey: "gateway-key", auth: admission });
    const credentials = await mocks.getProviderCredentialsWithQuotaPreflight();
    mocks.getProviderCredentialsWithQuotaPreflight.mockImplementation(async () => {
      admission.billingEpoch = "epoch-after-import";
      return credentials;
    });
    const proof = createControlProof({ method: "POST", pathname: "/api/v1/realtime/native", remotePort: 43210 });
    const result = await POST(request({ "x-9r-owner-port": "43210", "x-9r-owner-proof": proof, "x-9r-realtime-client-key": "gateway-key" }, { model: "gemini/gemini-3.8-live", path: "/v1/native/gemini/live", connectionId: "conn-a" }));
    const payload = await result.clone().json();
    const { handoffId } = payload;
    expect(Object.keys(payload)).toEqual(["handoffId"]);
    expect(await result.text()).not.toContain("private-provider-secret");
    const prepared = handoff.consumeNativeRealtimeHandoff(handoffId);
    expect(new URL(prepared.wsUrl).searchParams.getAll("key")).toEqual(["private-provider-secret"]);
    expect(prepared).toMatchObject({ authorization: null, queryAuthParameter: "key", pinnedModel: "gemini-3.8-live", geminiLive: true });
    await prepared.onProviderEvent({ usageMetadata: { promptTokenCount: 3, responseTokenCount: 2, totalTokenCount: 5 } });
    await prepared.onProviderEvent({ serverContent: { turnComplete: true } });
    await prepared.onProviderEvent({ usageMetadata: { promptTokenCount: 2, responseTokenCount: 1, totalTokenCount: 3 }, serverContent: { turnComplete: true } });
    await prepared.onProviderEvent({ serverContent: { turnComplete: true } });
    expect(mocks.saveRequestUsage.mock.calls.map(([entry]) => entry.tokens)).toEqual([
      expect.objectContaining({ input_tokens: 3, output_tokens: 2, total_tokens: 5 }),
      expect.objectContaining({ input_tokens: 2, output_tokens: 1, total_tokens: 3 }),
    ]);
    expect(mocks.saveRequestUsage.mock.calls.map(([entry]) => entry.billingEpoch)).toEqual([
      "epoch-before-import", "epoch-before-import",
    ]);
  });

  it("deduplicates interrupted completion and resets usage before the next generation", async () => {
    mocks.registry.length = 0;
    mocks.registry.push({ id: "gemini", models: [{ id: "gemini-3.8-live", kind: "live" }] });
    mocks.getModelInfo.mockResolvedValue({ provider: "gemini", model: "gemini-3.8-live" });
    const proof = createControlProof({ method: "POST", pathname: "/api/v1/realtime/native", remotePort: 43210 });
    const result = await POST(request({ "x-9r-owner-port": "43210", "x-9r-owner-proof": proof }, { model: "gemini/gemini-3.8-live", path: "/v1/native/gemini/live" }));
    const prepared = handoff.consumeNativeRealtimeHandoff((await result.json()).handoffId);
    const first = { promptTokenCount: 10, responseTokenCount: 5, totalTokenCount: 15 };
    await prepared.onProviderEvent({ usageMetadata: first, serverContent: { interrupted: true } });
    await prepared.onProviderEvent({ usageMetadata: first, serverContent: { turnComplete: true } });
    await prepared.onProviderEvent({ usageMetadata: { promptTokenCount: 1, responseTokenCount: 1, totalTokenCount: 2 }, serverContent: { turnComplete: true } });
    await prepared.onProviderClose();
    expect(mocks.saveRequestUsage.mock.calls.map(([entry]) => entry.tokens.total_tokens)).toEqual([15, 2]);
    const identities = mocks.saveRequestUsage.mock.calls.map(([entry]) => entry.usageEventId);
    expect(new Set(identities).size).toBe(2);
  });

  it("returns only an opaque single-use handoff, never provider or proxy credentials", async () => {
    const proof = createControlProof({ method: "POST", pathname: "/api/v1/realtime/native", remotePort: 43210 });
    const result = await POST(request({ "x-9r-owner-port": "43210", "x-9r-owner-proof": proof, "x-9r-realtime-client-key": "gateway-key" }));
    expect(result.status).toBe(200);
    const text = await result.text();
    expect(text).not.toContain("private-provider-secret");
    expect(text).not.toContain("private-proxy-secret");
    const body = JSON.parse(text);
    expect(Object.keys(body)).toEqual(["handoffId"]);
    expect(body.handoffId).toMatch(/^[a-f0-9]{64}$/);
    const prepared = handoff.consumeNativeRealtimeHandoff(body.handoffId);
    expect(prepared.authorization).toBe(["Bearer", "private-provider-secret"].join(" "));
    expect(prepared.wsUrl).toBe("wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1");
    expect(handoff.consumeNativeRealtimeHandoff(body.handoffId)).toBeNull();
  });

  it("rejects an expired handoff even before its cleanup timer runs", () => {
    const id = handoff.createNativeRealtimeHandoff({ marker: "expired-fixture" });
    const afterExpiry = Date.now() + 10001;
    vi.spyOn(Date, "now").mockReturnValue(afterExpiry);
    expect(handoff.consumeNativeRealtimeHandoff(id)).toBeNull();
  });


  it("uses canonical ACL without RPM for authorizeModel callbacks", async () => {
    const proof = createControlProof({ method: "POST", pathname: "/api/v1/realtime/native", remotePort: 43210 });
    const result = await POST(request({ "x-9r-owner-port": "43210", "x-9r-owner-proof": proof, "x-9r-realtime-client-key": "gateway-key" }, { model: "openai/gpt-realtime-2.1", path: "/v1/realtime", authorizeModel: "gpt-realtime-2.1" }));
    expect(result.status).toBe(204);
    expect(mocks.enforceApiKeyModelPolicy).toHaveBeenCalledWith(expect.any(Request), "openai/gpt-realtime-2.1", "gateway-key", { limits: false });
  });

  it("records each billable response once, preserving token components and unknown cost", async () => {
    const proof = createControlProof({ method: "POST", pathname: "/api/v1/realtime/native", remotePort: 43210 });
    const result = await POST(request({ "x-9r-owner-port": "43210", "x-9r-owner-proof": proof, "x-9r-realtime-client-key": "gateway-key" }));
    const prepared = handoff.consumeNativeRealtimeHandoff((await result.json()).handoffId);
    await prepared.onProviderEvent({ type: "session.created", session: { id: "session-a" } });
    expect(mocks.saveRequestUsage).not.toHaveBeenCalled();
    const usage = { input_tokens: 3, output_tokens: 5, input_tokens_details: { cached_tokens: 2, audio_tokens: 1 }, output_tokens_details: { reasoning_tokens: 2 } };
    const event = { type: "response.completed", response: { id: "resp-a", usage } };
    expect(await prepared.onProviderEvent(event)).toBe(true);
    await prepared.onProviderEvent(event);
    await prepared.onProviderEvent({ ...event, response: { id: "resp-b", usage } });
    expect(mocks.saveRequestUsage.mock.calls.map(([entry]) => entry.usageEventId)).toEqual([
      "openai:conn-a:resp-a:terminal", "openai:conn-a:resp-b:terminal",
    ]);
    expect(mocks.saveRequestUsage).toHaveBeenCalledWith(expect.objectContaining({
      apiKey: "gateway-key", provider: "openai", model: "gpt-realtime-2.1", connectionId: "conn-a",
      endpoint: "/v1/realtime", modality: "realtime", tokens: usage, nativeUnits: {},
      billingEpoch: "epoch-before-import",
      cost: null, costStatus: "unknown", costSource: "provider-cost-unavailable",
    }));
    await expect(prepared.onProviderEvent({ type: "response.completed", id: "session-a", usage })).rejects.toThrow("billable response ID");
  });

  it("settles interrupted Gemini usage once on close with all reported components", async () => {
    mocks.registry.length = 0;
    mocks.registry.push({ id: "gemini", models: [{ id: "gemini-3.8-live", kind: "live" }] });
    mocks.getModelInfo.mockResolvedValue({ provider: "gemini", model: "gemini-3.8-live" });
    const proof = createControlProof({ method: "POST", pathname: "/api/v1/realtime/native", remotePort: 43210 });
    const result = await POST(request({ "x-9r-owner-port": "43210", "x-9r-owner-proof": proof }, { model: "gemini/gemini-3.8-live", path: "/v1/native/gemini/live" }));
    const prepared = handoff.consumeNativeRealtimeHandoff((await result.json()).handoffId);
    const usage = { promptTokenCount: 5, responseTokenCount: 2, totalTokenCount: 7, thoughtsTokenCount: 1, input_tokens_details: { cached_tokens: 4 } };
    await prepared.onProviderEvent({ usageMetadata: usage, serverContent: { interrupted: true } });
    expect(mocks.saveRequestUsage).not.toHaveBeenCalled();
    await prepared.onProviderClose();
    await prepared.onProviderClose();
    expect(mocks.saveRequestUsage).toHaveBeenCalledTimes(1);
    expect(mocks.saveRequestUsage).toHaveBeenCalledWith(expect.objectContaining({
      tokens: { ...usage, input_tokens: 5, output_tokens: 2, total_tokens: 7 },
      billingEpoch: "epoch-before-import",
    }));
  });

  it.each([null, "epoch-before-import"])("rejects late realtime usage after import from epoch %s", async (billingEpoch) => {
    mocks.resolveClientApiKey.mockResolvedValue({ apiKey: "gateway-key", auth: { ok: true, apiKeyId: "gateway", billingEpoch } });
    const proof = createControlProof({ method: "POST", pathname: "/api/v1/realtime/native", remotePort: 43210 });
    const result = await POST(request({ "x-9r-owner-port": "43210", "x-9r-owner-proof": proof, "x-9r-realtime-client-key": "gateway-key" }));
    const { handoffId } = await result.json();
    const prepared = handoff.consumeNativeRealtimeHandoff(handoffId);
    mocks.saveRequestUsage.mockRejectedValueOnce(new Error("Stale or missing billing epoch"));
    await expect(prepared.onProviderEvent({ type: "response.completed", response: { id: "resp-fail", usage: { input_tokens: 1, output_tokens: 1 } } })).rejects.toThrow("Stale or missing billing epoch");
    expect(mocks.saveRequestUsage).toHaveBeenCalledWith(expect.objectContaining({ billingEpoch }));
  });

  it("stops realtime relay after daily limit becomes exhausted", async () => {
    mocks.getApiKeyUsageLimitStatus.mockResolvedValueOnce({ exceeded: false }).mockResolvedValueOnce({ exceeded: true });
    const proof = createControlProof({ method: "POST", pathname: "/api/v1/realtime/native", remotePort: 43210 });
    const result = await POST(request({ "x-9r-owner-port": "43210", "x-9r-owner-proof": proof, "x-9r-realtime-client-key": "gateway-key" }));
    const { handoffId } = await result.json();
    const prepared = handoff.consumeNativeRealtimeHandoff(handoffId);
    expect(await prepared.onProviderEvent({ type: "response.completed", response: { id: "resp-limit", usage: { input_tokens: 1, output_tokens: 1 } } })).toBe(false);
  });
});

describe("MiniMax native WebSocket voice ownership (#2814)", () => {
  const MINIMAX_PATH = "/v1/native/minimax/ws/v1/t2a_v2";
  const record = (resourceId, ownerId, extra = {}) => ({ provider: "minimax", connectionId: "conn-a", resourceId, ownerId, billingEpoch: "epoch-a", ...extra });
  const catalog = (ids) => new Response(JSON.stringify({ system_voice: ids.map((voice_id) => ({ voice_id })), base_resp: { status_code: 0 } }), { status: 200 });
  let credentials;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DURINDOOR_CONTROL_PROOF_SECRET = "a".repeat(64);
    mocks.registry.length = 0;
    mocks.registry.push({ id: "minimax", models: [{ id: "speech-2.8-hd", kind: "tts" }] });
    mocks.getSettings.mockResolvedValue({ requireApiKey: true });
    mocks.resolveClientApiKey.mockResolvedValue({ apiKey: "gateway-key", auth: { ok: true, stored: true, apiKeyId: "key-a", billingEpoch: "epoch-a" } });
    mocks.enforceApiKeyModelPolicy.mockResolvedValue(null);
    mocks.getModelInfo.mockResolvedValue({ provider: "minimax", model: "speech-2.8-hd" });
    mocks.getApiKeyByKey.mockResolvedValue(null);
    mocks.getApiKeyUsageLimitStatus.mockResolvedValue({ exceeded: false });
    mocks.saveRequestUsage.mockResolvedValue(true);
    mocks.getBillingEpoch.mockResolvedValue("epoch-a");
    mocks.readNativeResourceOwner.mockResolvedValue(null);
    mocks.proxyAwareFetch.mockImplementation(async () => catalog(["male-qn-qingse"]));
    credentials = { connectionId: "conn-a", apiKey: "minimax-selected-secret", providerSpecificData: {
      connectionProxyEnabled: true, connectionProxyUrl: "http://user:private-proxy-secret@127.0.0.1:9000", strictProxy: true, disableEnvProxy: true
    } };
    mocks.getProviderCredentialsWithQuotaPreflight.mockResolvedValue(credentials);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    if (previousControlSecret === undefined) delete process.env.DURINDOOR_CONTROL_PROOF_SECRET;
    else process.env.DURINDOOR_CONTROL_PROOF_SECRET = previousControlSecret;
  });

  async function admit({ headers = {}, body = {} } = {}) {
    const proof = createControlProof({ method: "POST", pathname: "/api/v1/realtime/native", remotePort: 43210 });
    const result = await POST(request({ "x-9r-owner-port": "43210", "x-9r-owner-proof": proof, "x-9r-realtime-client-key": "gateway-key", ...headers },
      { model: "minimax/speech-2.8-hd", path: MINIMAX_PATH, connectionId: "conn-a", ...body }));
    return result;
  }
  async function prepared(options) {
    const result = await admit(options);
    expect(result.status).toBe(200);
    const text = await result.text();
    expect(text).not.toContain("minimax-selected-secret");
    return handoff.consumeNativeRealtimeHandoff(JSON.parse(text).handoffId);
  }
  const live = () => new AbortController().signal;

  it("returns a mandatory frame authorization callback only for MiniMax native sockets", async () => {
    const native = await prepared();
    expect(native.requireClientFrameAuthorization).toBe(true);
    expect(native.authorizeClientFrame).toBeTypeOf("function");
    expect(native.authorization).toBe(["Bearer", "minimax-selected-secret"].join(" "));
    expect(native.wsUrl).toBe("wss://api.minimax.io/ws/v1/t2a_v2");

    mocks.registry.length = 0;
    mocks.registry.push({ id: "openai", models: [{ id: "gpt-realtime-2.1", kind: "realtime" }], realtimeConfig: { authScheme: "Bearer", protocols: { realtime: { wsUrl: "wss://api.openai.com/v1/realtime", modelInQuery: true } } } });
    mocks.getModelInfo.mockResolvedValue({ provider: "openai", model: "gpt-realtime-2.1" });
    const openai = await prepared({ body: { model: "openai/gpt-realtime-2.1", path: "/v1/realtime" } });
    expect(openai).not.toHaveProperty("authorizeClientFrame");
    expect(openai).not.toHaveProperty("requireClientFrameAuthorization");
  });

  it("refuses a voice recorded for another owner on the selected connection without any network call", async () => {
    const native = await prepared();
    mocks.readNativeResourceOwner.mockResolvedValue(record("voice-b", "key-b"));
    await expect(native.authorizeClientFrame('{"event":"task_start","voice_setting":{"voice_id":"voice-b"}}', { signal: live() })).rejects.toMatchObject({ status: 403 });
    expect(mocks.readNativeResourceOwner).toHaveBeenCalledWith("minimax", "conn-a", "voice-b");
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
  });

  it("does not accept a record from another connection as ownership on the selected one", async () => {
    const native = await prepared();
    mocks.readNativeResourceOwner.mockResolvedValue(record("voice-a", "key-a", { connectionId: "conn-b" }));
    await expect(native.authorizeClientFrame('{"voice_setting":{"voice_id":"voice-a"}}', { signal: live() })).rejects.toMatchObject({ status: 403, code: "voice_owner_unknown" });
    expect(mocks.readNativeResourceOwner).toHaveBeenCalledWith("minimax", "conn-a", "voice-a");
  });

  it("allows the caller's own recorded voice in the admitted epoch", async () => {
    const native = await prepared();
    mocks.readNativeResourceOwner.mockResolvedValue(record("voice-a", "key-a"));
    await expect(native.authorizeClientFrame('{"voice_setting":{"voice_id":"voice-a"}}', { signal: live() })).resolves.toBeUndefined();
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
  });

  it("checks system voices with the selected secret, egress and live relay signal", async () => {
    const native = await prepared();
    const signal = live();
    await expect(native.authorizeClientFrame('{"voice_setting":{"voice_id":"male-qn-qingse"}}', { signal })).resolves.toBeUndefined();
    expect(mocks.proxyAwareFetch).toHaveBeenCalledOnce();
    const [url, init, proxyOptions] = mocks.proxyAwareFetch.mock.calls[0];
    expect(String(url)).toBe("https://api.minimax.io/v1/get_voice");
    expect(init.headers.get("authorization")).toBe(["Bearer", "minimax-selected-secret"].join(" "));
    expect(init.signal).toBe(signal);
    expect(proxyOptions).toEqual(resolveCredentialProxyOptions(credentials));
    await expect(native.authorizeClientFrame('{"voice_setting":{"voice_id":"not-a-system-voice"}}', { signal })).rejects.toMatchObject({ status: 403 });
  });

  it("rejects a stale epoch observed after a delayed catalog read", async () => {
    const native = await prepared();
    mocks.proxyAwareFetch.mockImplementation(async () => {
      mocks.getBillingEpoch.mockResolvedValue("epoch-b");
      return catalog(["male-qn-qingse"]);
    });
    await expect(native.authorizeClientFrame('{"voice_setting":{"voice_id":"male-qn-qingse"}}', { signal: live() })).rejects.toMatchObject({ status: 403, code: "billing_epoch_stale" });
  });

  it("fences every frame on the immutable admission epoch, even without a voice_id", async () => {
    const admission = { ok: true, stored: true, apiKeyId: "key-a", billingEpoch: "epoch-a" };
    mocks.resolveClientApiKey.mockResolvedValue({ apiKey: "gateway-key", auth: admission });
    mocks.getProviderCredentialsWithQuotaPreflight.mockImplementation(async () => { admission.billingEpoch = "epoch-b"; return credentials; });
    const native = await prepared();
    await expect(native.authorizeClientFrame('{"event":"task_continue","text":"hi"}', { signal: live() })).resolves.toBeUndefined();
    mocks.getBillingEpoch.mockResolvedValue("epoch-b");
    await expect(native.authorizeClientFrame('{"event":"task_continue","text":"hi"}', { signal: live() })).rejects.toMatchObject({ status: 403, code: "billing_epoch_stale" });
    expect(mocks.readNativeResourceOwner).not.toHaveBeenCalled();
  });

  it("grants canonical operator authority only through the operator proof", async () => {
    mocks.resolveClientApiKey.mockResolvedValue({ apiKey: null, auth: { ok: false, reason: "missing", billingEpoch: "epoch-a" } });
    const operatorExpiresAt = Date.now() + 5_000;
    const operatorProof = createRealtimeOperatorProof({ model: "minimax/speech-2.8-hd", path: MINIMAX_PATH, expiresAt: operatorExpiresAt });
    const native = await prepared({ headers: { "x-9r-realtime-client-key": "", "x-9r-realtime-operator-proof": operatorProof }, body: { operatorExpiresAt } });
    mocks.readNativeResourceOwner.mockResolvedValue(record("voice-b", "key-b"));
    await expect(native.authorizeClientFrame('{"voice_setting":{"voice_id":"voice-b"}}', { signal: live() })).resolves.toBeUndefined();

    const denied = await admit({ headers: { "x-9r-realtime-client-key": "" } });
    expect(denied.status).toBe(401);
  });

  it("never turns an API key without identity into an operator or local owner", async () => {
    mocks.resolveClientApiKey.mockResolvedValue({ apiKey: "gateway-key", auth: { ok: true, stored: true, apiKeyId: undefined, billingEpoch: "epoch-a" } });
    const result = await admit();
    expect(result.status).toBe(403);
    expect(mocks.getProviderCredentialsWithQuotaPreflight).not.toHaveBeenCalled();
    mocks.resolveClientApiKey.mockResolvedValue({ apiKey: "gateway-key", auth: { ok: true, operator: true, billingEpoch: "epoch-a" } });
    expect((await admit()).status).toBe(403);
  });

  it("checks every raw duplicate, escaped and case-variant reference and caps unique references", async () => {
    const native = await prepared();
    mocks.readNativeResourceOwner.mockImplementation(async (_provider, _connection, id) => id === "voice-b" ? record("voice-b", "key-b") : record(id, "key-a"));
    const raw = String.raw`{"voice_setting":{"voice_id":"voice-a","voice_id":"voice-b","VOICE_ID":"voice-a"}}`;
    await expect(native.authorizeClientFrame(raw, { signal: live() })).rejects.toMatchObject({ status: 403 });
    expect(mocks.readNativeResourceOwner.mock.calls.map(([, , id]) => id)).toEqual(["voice-a", "voice-b"]);
    const many = JSON.stringify({ items: Array.from({ length: 17 }, (_, index) => ({ voice_id: `voice-${index}` })) });
    await expect(native.authorizeClientFrame(many, { signal: live() })).rejects.toMatchObject({ status: 400 });
    await expect(native.authorizeClientFrame('{"voice_setting":{"voice_id":7}}', { signal: live() })).rejects.toMatchObject({ status: 400 });
    await expect(native.authorizeClientFrame("{not json", { signal: live() })).rejects.toMatchObject({ status: 400 });
  });

  it("fails with the relay's cancellation instead of a completed control request", async () => {
    const native = await prepared();
    const controller = new AbortController();
    controller.abort();
    await expect(native.authorizeClientFrame('{"voice_setting":{"voice_id":"male-qn-qingse"}}', { signal: controller.signal })).rejects.toMatchObject({ status: 499 });
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
  });
});
