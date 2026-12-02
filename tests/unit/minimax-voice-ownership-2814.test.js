import { beforeEach, describe, expect, it, vi } from "vitest";

// #2814: MiniMax custom voices on a shared connection stay with their creator.
// The handler and owner resolution are real; ownership storage, credentials and
// the physical transport are mocked.
const m = vi.hoisted(() => ({
  auth: null, owners: new Map(), observed: [], catalog: null, epoch: "epoch-now",
  fetch: vi.fn(), credentials: vi.fn(), readOwner: vi.fn(), createOwner: vi.fn(),
}));
vi.mock("@/sse/services/admission.js", () => ({ admit: async () => ({ apiKey: "gateway", auth: m.auth }) }));
vi.mock("@/sse/services/auth.js", () => ({ getProviderCredentialsWithQuotaPreflight: m.credentials, resolveClientApiKey: vi.fn() }));
vi.mock("@/sse/services/apiKeyPolicy.js", () => ({ enforceApiKeyModelPolicy: async () => null }));
vi.mock("@/sse/services/nativeUsage.js", () => ({
  nativeDirectSessionAllowed: async () => true,
  nativeUsageAdmission: async () => null,
  observeNativeResponse: (response, options) => { m.observed.push(options); return response; },
}));
vi.mock("@/sse/services/model.js", () => ({ getModelInfo: async (id) => ({ provider: id.split("/")[0], model: id.split("/")[1] }) }));
vi.mock("@/lib/localDb", () => ({ getApiKeyById: vi.fn(), getSettings: vi.fn() }));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getBillingEpoch: async () => m.epoch }));
vi.mock("@/sse/services/nativeResourceOwners.js", () => ({ readNativeResourceOwner: m.readOwner, createNativeResourceOwner: m.createOwner }));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: m.fetch }));
vi.mock("open-sse/providers/registry/index.js", () => ({ default: [{ id: "minimax", models: [{ id: "speech-02-hd" }] }] }));

const { handleNativeProvider } = await import("../../src/sse/handlers/nativeProvider.js");

const keyA = { ok: true, stored: true, apiKeyId: "key-a", billingEpoch: "epoch-now" };
const keyB = { ok: true, stored: true, apiKeyId: "key-b", billingEpoch: "epoch-now" };
const operator = { ok: true, operator: true, billingEpoch: "epoch-now" };
const slot = (provider, connectionId, resourceId) => `${provider}|${connectionId}|${resourceId}`;
const own = (voiceId, ownerId) => m.owners.set(slot("minimax", "conn-shared", voiceId), { ownerId, model: "speech-02-hd", usageEventId: `event-${voiceId}`, billingEpoch: "epoch-now" });

function send(path, body, { auth = keyA, query = "", headers = {} } = {}) {
  m.auth = auth;
  const request = new Request(`http://local${path}${query}`, {
    method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json", "x-connection-id": "conn-shared", ...headers },
  });
  return handleNativeProvider(request, "minimax", path);
}
const listVoices = (options) => send("/v1/get_voice", { voice_type: "all" }, { query: "?model=speech-02-hd", ...options });
const speak = (voiceId, options) => send("/v1/t2a_v2", { model: "speech-02-hd", text: "hi", voice_setting: { voice_id: voiceId } }, options);
const upstreamPaths = () => m.fetch.mock.calls.map(([url]) => new URL(url).pathname);
const ids = (entries) => (entries || []).map((entry) => entry.voice_id);

beforeEach(() => {
  vi.clearAllMocks();
  m.owners.clear();
  m.observed.length = 0;
  m.epoch = "epoch-now";
  own("voice-a", "key-a");
  own("design-a", "key-a");
  own("voice-b", "key-b");
  m.catalog = {
    system_voice: [{ voice_id: "English_expressive_narrator", voice_name: "Narrator" }],
    voice_cloning: [{ voice_id: "voice-a" }, { voice_id: "voice-b" }, { voice_id: "console-made" }, { voice_name: "no id" }],
    voice_generation: [{ voice_id: "design-a" }],
    base_resp: { status_code: 0, status_msg: "success" },
  };
  m.readOwner.mockImplementation(async (...identity) => m.owners.get(slot(...identity)) || null);
  m.createOwner.mockImplementation(async (owner) => { m.owners.set(slot(owner.provider, owner.connectionId, owner.resourceId), owner); });
  m.credentials.mockResolvedValue({ apiKey: "vendor-secret", connectionId: "conn-shared" });
  m.fetch.mockImplementation(async (url) => new URL(url).pathname === "/v1/get_voice"
    ? Response.json(m.catalog)
    : Response.json({ data: { audio: "00" }, base_resp: { status_code: 0 } }));
});

describe("MiniMax get_voice ownership", () => {
  it("shows each key only its own custom voices, plus every system voice", async () => {
    const a = await (await listVoices({ auth: keyA })).json();
    expect(ids(a.system_voice)).toEqual(["English_expressive_narrator"]);
    expect(ids(a.voice_cloning)).toEqual(["voice-a"]);
    expect(ids(a.voice_generation)).toEqual(["design-a"]);
    expect(a.base_resp).toEqual({ status_code: 0, status_msg: "success" });

    const b = await (await listVoices({ auth: keyB })).json();
    expect(ids(b.system_voice)).toEqual(["English_expressive_narrator"]);
    expect(ids(b.voice_cloning)).toEqual(["voice-b"]);
    expect(b.voice_generation).toEqual([]);
    expect(m.readOwner).toHaveBeenCalledWith("minimax", "conn-shared", "voice-a");
  });

  it("lets the operator see every recorded owner's voices, never unrecorded ones", async () => {
    const body = await (await listVoices({ auth: operator })).json();
    expect(ids(body.voice_cloning)).toEqual(["voice-a", "voice-b"]);
    expect(ids(body.voice_generation)).toEqual(["design-a"]);
  });

  it("still requires an account pin and an owner principal", async () => {
    expect((await listVoices({ headers: { "x-connection-id": "" } })).status).toBe(400);
    expect((await listVoices({ auth: { ok: false, reason: "missing" } })).status).toBe(403);
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("fails closed on a malformed catalog", async () => {
    m.fetch.mockImplementation(async () => new Response("not json", { headers: { "content-type": "application/json" } }));
    expect((await listVoices()).status).toBe(502);
  });
});

describe("MiniMax TTS voice ownership", () => {
  it("lets the owner speak with its custom voice without a catalog read", async () => {
    const response = await speak("voice-a");
    expect(response.status).toBe(200);
    expect(upstreamPaths()).toEqual(["/v1/t2a_v2"]);
  });

  it("refuses another key's voice on the shared connection with no upstream call", async () => {
    const response = await speak("voice-a", { auth: keyB });
    expect(response.status).toBe(403);
    expect((await response.json()).error.message).toBe("Forbidden");
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("does not let a connection pin stand in for ownership", async () => {
    m.credentials.mockResolvedValue({ apiKey: "vendor-secret", connectionId: "conn-other" });
    const response = await speak("voice-a", { headers: { "x-connection-id": "conn-other" } });
    expect(response.status).toBe(403);
    expect(m.readOwner).toHaveBeenCalledWith("minimax", "conn-other", "voice-a");
    expect(upstreamPaths()).not.toContain("/v1/t2a_v2");
  });

  it.each([["a key", keyA], ["the operator", operator]])("refuses an unknown custom voice for %s before TTS dispatch", async (_label, auth) => {
    const response = await speak("console-made", { auth });
    expect(response.status).toBe(403);
    expect((await response.json()).error.message).toBe("Unknown native resource owner");
    expect(upstreamPaths()).toEqual(["/v1/get_voice"]);
  });

  it("keeps system voices available to every key", async () => {
    const response = await speak("English_expressive_narrator", { auth: keyB });
    expect(response.status).toBe(200);
    expect(upstreamPaths()).toEqual(["/v1/get_voice", "/v1/t2a_v2"]);
    expect(m.fetch.mock.calls[0][1].headers.get("authorization")).toBe("Bearer vendor-secret");
  });

  it("lets the operator use a recorded voice from any key", async () => {
    expect((await speak("voice-b", { auth: operator })).status).toBe(200);
    expect(upstreamPaths()).toEqual(["/v1/t2a_v2"]);
  });

  it("checks every voice in the body, including mixes and duplicate keys", async () => {
    const mix = { model: "speech-02-hd", text: "hi", timber_weights: [{ voice_id: "voice-a", weight: 1 }, { voice_id: "voice-b", weight: 1 }] };
    expect((await send("/v1/t2a_v2", mix)).status).toBe(403);
    const duplicate = '{"model":"speech-02-hd","voice_setting":{"voice_id":"voice-a","Voice_ID":"voice-b"}}';
    expect((await send("/v1/t2a_v2", duplicate)).status).toBe(403);
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("guards async TTS the same way", async () => {
    const body = { model: "speech-02-hd", text: "hi", voice_setting: { voice_id: "voice-a" } };
    expect((await send("/v1/t2a_async_v2", body, { auth: keyB })).status).toBe(403);
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it.each([
    [{ model: "speech-02-hd", voice_setting: { voice_id: 7 } }, ""],
    [{ model: "speech-02-hd", voice_setting: { voice_id: "" } }, ""],
    [{ model: "speech-02-hd" }, "?voice_id=voice-b"],
  ])("refuses malformed or smuggled voice references: %j %s", async (body, query) => {
    expect((await send("/v1/t2a_v2", body, { query })).status).toBe(400);
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("fails closed when the system catalog cannot be read", async () => {
    m.fetch.mockImplementationOnce(async () => Response.json({ base_resp: { status_code: 1004 } }));
    expect((await speak("English_expressive_narrator")).status).toBe(502);
    expect(upstreamPaths()).toEqual(["/v1/get_voice"]);
  });

  it("refuses a system voice when the billing epoch is already stale, before the catalog", async () => {
    m.epoch = "epoch-next";
    const response = await speak("English_expressive_narrator");
    expect(response.status).toBe(403);
    expect((await response.json()).error.message).toBe("Stale or missing billing epoch");
    expect(m.fetch).not.toHaveBeenCalled();
    expect(m.createOwner).not.toHaveBeenCalled();
    expect(m.observed).toEqual([]);
  });

  it("refuses TTS when the billing epoch retires while the system catalog is pending", async () => {
    let releaseCatalog;
    const catalogRequested = new Promise((resolve) => {
      m.fetch.mockImplementation(async (url) => {
        if (new URL(url).pathname !== "/v1/get_voice") return Response.json({ data: { audio: "00" }, base_resp: { status_code: 0 } });
        resolve();
        await new Promise((release) => { releaseCatalog = release; });
        return Response.json(m.catalog);
      });
    });
    const pending = speak("English_expressive_narrator", { auth: keyB });
    await catalogRequested;
    m.epoch = "epoch-next";
    releaseCatalog();
    const response = await pending;
    expect(response.status).toBe(403);
    expect((await response.json()).error.message).toBe("Stale or missing billing epoch");
    expect(upstreamPaths()).toEqual(["/v1/get_voice"]);
    expect(m.createOwner).not.toHaveBeenCalled();
    expect(m.observed).toEqual([]);
  });

  it("speaks without a voice reference and without owner lookups", async () => {
    expect((await send("/v1/t2a_v2", { model: "speech-02-hd", text: "hi" })).status).toBe(200);
    expect(m.readOwner).not.toHaveBeenCalled();
  });
});
