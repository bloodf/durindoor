// Shared MiniMax speech voice ownership on /v1/audio/speech (#2814).
//
// Drives the real app route (src/sse/handlers/tts.js), the real media account
// loop, the real combo runner, the real ttsCore and the real MiniMax adapter
// (including its voice/model/default/voice_setting/timber_weights
// normalization), the real voice policy and the real resourceOwnership. Only
// inert dependencies are replaced: client-key admission, account selection and
// health marking, usage recording, model lookup, owner-record reads, the
// billing epoch, and the physical transport under the real proxyAwareFetch.
// Every key is synthetic; nothing reaches a network, a DB or a real provider.
// Nothing here claims MiniMax would accept or refuse any voice.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  epoch: vi.fn(),
  readOwner: vi.fn(),
  resolveClientApiKey: vi.fn(),
  selectCredentials: vi.fn(),
  markAccountUnavailable: vi.fn(),
  recordUsage: vi.fn(),
  recordAccepted: vi.fn(),
  combos: new Map(),
  route: null,
}));

vi.mock("@/lib/db/repos/usageRepo.js", async (importOriginal) => ({ ...(await importOriginal()), getBillingEpoch: m.epoch }));
vi.mock("../../src/sse/services/nativeResourceOwners.js", async (importOriginal) => ({
  ...(await importOriginal()),
  readNativeResourceOwner: m.readOwner,
  createNativeResourceOwner: () => { throw new Error("speech route must never create owners"); },
}));
vi.mock("@/lib/localDb", async (importOriginal) => ({
  ...(await importOriginal()),
  getSettings: async () => ({ requireApiKey: false, comboStrategies: {} }),
  getApiKeyByKey: async () => null,
  getComboForModel: async () => null,
}));
vi.mock("../../src/sse/services/auth.js", async (importOriginal) => ({
  ...(await importOriginal()),
  resolveClientApiKey: m.resolveClientApiKey,
  getProviderCredentialsWithQuotaPreflight: m.selectCredentials,
  markAccountUnavailable: m.markAccountUnavailable,
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", async (importOriginal) => ({
  ...(await importOriginal()),
  enforceApiKeyModelPolicy: async () => null,
  recordApiKeyUsageForResponse: m.recordUsage,
  recordAcceptedJobUsage: m.recordAccepted,
}));
vi.mock("../../src/sse/handlers/modelKind.js", () => ({ modelKindError: async () => null }));
vi.mock("../../src/sse/services/model.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getModelInfo: async (modelStr) => {
    const index = modelStr.indexOf("/");
    return index > 0 ? { provider: modelStr.slice(0, index), model: modelStr.slice(index + 1) } : { provider: null, model: modelStr };
  },
  getComboModels: async (name) => m.combos.get(name) || null,
  getComboCanonicalName: async (name) => (m.combos.has(name) ? name : null),
}));
vi.mock("open-sse/services/comboRoutingPolicy.js", () => ({ getComboRoutingPolicy: async () => null }));
vi.mock("../../src/sse/services/mediaRoutes.js", async (importOriginal) => ({
  ...(await importOriginal()),
  resolveMediaRoute: async () => ({ models: m.route }),
}));

const { __setOriginalFetchForTesting } = await import("../../open-sse/utils/proxyFetch.js");
const { MINIMAX_DISPATCH_GUARD } = await import("../../open-sse/handlers/ttsCore.js");
const { handleTts } = await import("../../src/sse/handlers/tts.js");

const KEY_A = "mm-SYNTHETIC-account-a-0001";
const KEY_B = "mm-SYNTHETIC-account-b-0002";
const KEY_CN = "mm-SYNTHETIC-account-cn-0003";
const T2A = "https://api.minimax.io/v1/t2a_v2";
const T2A_CN = "https://api.minimax.cn/v1/t2a_v2";
const GET_VOICE = "https://api.minimax.io/v1/get_voice";
const SYSTEM = "English_expressive_narrator";
const CLONED = "cloned-voice-of-key-a";

const ACCOUNTS = {
  minimax: [
    { connectionId: "conn-a", connectionName: "A", apiKey: KEY_A, providerSpecificData: { disableEnvProxy: true } },
    { connectionId: "conn-b", connectionName: "B", apiKey: KEY_B, providerSpecificData: { disableEnvProxy: true } },
  ],
  "minimax-cn": [{ connectionId: "conn-cn", connectionName: "CN", apiKey: KEY_CN, providerSpecificData: { disableEnvProxy: true } }],
};
const PRINCIPALS = {
  "key-a": { ok: true, reason: null, stored: true, apiKeyId: "key-a" },
  "key-b": { ok: true, reason: null, stored: true, apiKeyId: "key-b" },
  operator: { ok: true, reason: null, stored: false, operator: true },
};

let records;
let sends;
let catalogIds;
let hooks;

const own = (resourceId, ownerId, { connectionId = "conn-a", provider = "minimax", billingEpoch = "e1" } = {}) => {
  records.set(`${provider}|${connectionId}|${resourceId}`, { ownerId, provider, connectionId, resourceId, billingEpoch, usageEventId: "u-1" });
};
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const speechOk = () => json({ data: { audio: "00010203", status: 2 }, extra_info: { audio_format: "mp3" }, base_resp: { status_code: 0 } });

// The physical transport under the real proxyAwareFetch.
const physical = async (url, init) => {
  const href = String(url);
  const headers = new Headers(init?.headers);
  const send = { url: href, authorization: headers.get("authorization"), init, body: init?.body };
  sends.push(send);
  if (href === GET_VOICE) {
    if (hooks.catalog) return hooks.catalog(init);
    return json({ base_resp: { status_code: 0 }, system_voice: catalogIds.map((voice_id) => ({ voice_id })) });
  }
  if (href === T2A || href === T2A_CN) return hooks.speech ? hooks.speech(init) : speechOk();
  throw new Error(`Unexpected physical send: ${href}`);
};
const speechSends = () => sends.filter((s) => s.url === T2A || s.url === T2A_CN);
const catalogSends = () => sends.filter((s) => s.url === GET_VOICE);
const selectedProviders = () => m.selectCredentials.mock.calls.map(([provider]) => provider);

let restoreFetch;
beforeEach(() => {
  records = new Map();
  sends = [];
  catalogIds = [SYSTEM, "Wise_Woman"];
  hooks = {};
  m.combos.clear();
  m.route = null;
  m.epoch.mockReset().mockResolvedValue("e1");
  m.readOwner.mockReset().mockImplementation(async (provider, connectionId, resourceId) => records.get(`${provider}|${connectionId}|${resourceId}`) ?? null);
  m.resolveClientApiKey.mockReset().mockImplementation(async (request) => {
    const principal = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
    const auth = PRINCIPALS[principal];
    if (!auth) return { apiKey: null, auth: { ok: false, reason: "invalid", billingEpoch: "e1" } };
    // The admission epoch is stamped once here and never refreshed.
    return { apiKey: principal === "operator" ? null : principal, auth: { ...auth, billingEpoch: "e1" } };
  });
  m.selectCredentials.mockReset().mockImplementation(async (provider, excluded) =>
    (ACCOUNTS[provider] || []).filter((account) => !excluded.has(account.connectionId)).map((account) => ({ ...account }))[0] || null);
  m.markAccountUnavailable.mockReset().mockResolvedValue({ shouldFallback: true });
  m.recordUsage.mockReset().mockImplementation(async (_apiKey, response) => response);
  m.recordAccepted.mockReset().mockResolvedValue(undefined);
  restoreFetch = __setOriginalFetchForTesting(physical);
  for (const method of ["debug", "log", "info", "warn", "error"]) vi.spyOn(console, method).mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  vi.restoreAllMocks();
});

const speak = (principal, body, { signal, headers = {} } = {}) => handleTts(new Request("http://localhost/v1/audio/speech", {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${principal}`, ...headers },
  body: JSON.stringify({ input: "Hello there.", ...body }),
  signal,
}));

const expectTerminalDenial = async (response, status) => {
  expect(response.status).toBe(status);
  const text = await response.text();
  for (const secret of [KEY_A, KEY_B, KEY_CN]) expect(text).not.toContain(secret);
  expect(speechSends()).toEqual([]);
  // No cooldown, no next account, no usage.
  expect(m.markAccountUnavailable).not.toHaveBeenCalled();
  expect(m.recordUsage).not.toHaveBeenCalled();
  expect(m.recordAccepted).not.toHaveBeenCalled();
};
const sentPayload = (send = speechSends()[0]) => JSON.parse(send.body);

describe("shared MiniMax speech: owner checks on the final normalized payload", () => {
  it("refuses another key's recorded voice before any send, on the selected connection only", async () => {
    own(CLONED, "key-a");
    const response = await speak("key-b", { model: "minimax/speech-2.8-hd", voice: CLONED });
    await expectTerminalDenial(response, 403);
    // A recorded foreign voice fails before the catalog read, too.
    expect(sends).toEqual([]);
    expect(selectedProviders()).toEqual(["minimax"]);
    expect(m.readOwner).toHaveBeenCalledWith("minimax", "conn-a", CLONED);
  });

  it("lets the recording key speak with its voice on the selected connection and credential", async () => {
    own(CLONED, "key-a");
    const response = await speak("key-a", { model: "minimax/speech-2.8-hd", voice: CLONED, response_format: "mp3" });
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(Buffer.from("00010203", "hex"));
    expect(catalogSends()).toEqual([]);
    expect(speechSends()).toHaveLength(1);
    expect(speechSends()[0].authorization).toBe(`Bearer ${KEY_A}`);
    expect(sentPayload().voice_setting.voice_id).toBe(CLONED);
    expect(m.recordUsage).toHaveBeenCalledTimes(1);
    expect(m.recordUsage.mock.calls[0][2]).toMatchObject({ connectionId: "conn-a", billingEpoch: "e1", apiKeyId: "key-a" });
  });

  it("does not count a record from another connection; the selected credential reads the catalog", async () => {
    own(CLONED, "key-b", { connectionId: "conn-b" });
    const response = await speak("key-b", { model: "minimax/speech-2.8-hd", voice: CLONED });
    await expectTerminalDenial(response, 403);
    expect(catalogSends()).toHaveLength(1);
    expect(catalogSends()[0].authorization).toBe(`Bearer ${KEY_A}`);
    expect(catalogSends()[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(selectedProviders()).toEqual(["minimax"]);
  });

  it("checks the default voice against the system catalog before sending", async () => {
    const response = await speak("key-b", { model: "minimax/speech-2.8-hd" });
    expect(response.status).toBe(200);
    expect(sends.map((s) => s.url)).toEqual([GET_VOICE, T2A]);
    expect(sentPayload()).toMatchObject({ model: "speech-2.8-hd", voice_setting: { voice_id: SYSTEM } });
  });

  it("refuses a model-suffix voice the key does not own and accepts it for the owner", async () => {
    own(CLONED, "key-a");
    await expectTerminalDenial(await speak("key-b", { model: `minimax/speech-2.8-hd/${CLONED}` }), 403);
    const response = await speak("key-a", { model: `minimax/speech-2.8-hd/${CLONED}` });
    expect(response.status).toBe(200);
    expect(sentPayload()).toMatchObject({ model: "speech-2.8-hd", voice_setting: { voice_id: CLONED } });
  });

  it("uses voice_setting overrides, not the guessed request voice field", async () => {
    own(CLONED, "key-a");
    const response = await speak("key-b", { model: "minimax/speech-2.8-hd", voice: SYSTEM, voice_setting: { voice_id: CLONED } });
    await expectTerminalDenial(response, 403);
    expect(sends).toEqual([]);
  });

  it("checks every timber_weights voice", async () => {
    own(CLONED, "key-a");
    const timber_weights = [{ voice_id: SYSTEM, weight: 1 }, { voice_id: CLONED, weight: 1 }];
    await expectTerminalDenial(await speak("key-b", { model: "minimax/speech-2.8-hd", timber_weights }), 403);
    const response = await speak("key-a", { model: "minimax/speech-2.8-hd", timber_weights });
    expect(response.status).toBe(200);
    expect(sentPayload().timber_weights).toEqual(timber_weights);
  });

  it("refuses more than 16 unique voice references with 400 and accepts duplicates", async () => {
    const many = Array.from({ length: 17 }, (_, i) => ({ voice_id: `v-${i}`, weight: 1 }));
    await expectTerminalDenial(await speak("key-a", { model: "minimax/speech-2.8-hd", timber_weights: many }), 400);
    const dupes = Array.from({ length: 20 }, () => ({ voice_id: SYSTEM, weight: 1 }));
    expect((await speak("key-a", { model: "minimax/speech-2.8-hd", timber_weights: dupes })).status).toBe(200);
  });

  it("lets the operator use a recorded voice but still refuses unknown ones", async () => {
    own(CLONED, "key-a");
    expect((await speak("operator", { model: "minimax/speech-2.8-hd", voice: CLONED })).status).toBe(200);
    expect(sentPayload().voice_setting.voice_id).toBe(CLONED);
    expect(m.recordUsage).toHaveBeenCalledTimes(1);
    sends = [];
    m.recordUsage.mockClear();
    await expectTerminalDenial(await speak("operator", { model: "minimax/speech-2.8-hd", voice: "never-recorded" }), 403);
  });

  it("refuses unknown and retired (previous-epoch) voices that the catalog does not list", async () => {
    await expectTerminalDenial(await speak("key-a", { model: "minimax/speech-2.8-hd", voice: "ghost" }), 403);
    own("retired", "key-a", { billingEpoch: "e0" });
    await expectTerminalDenial(await speak("key-a", { model: "minimax/speech-2.8-hd", voice: "retired" }), 403);
    expect(catalogSends()).toHaveLength(2);
  });

  it("ends the route with 502 when the catalog is unavailable, without cooldown or the next account", async () => {
    hooks.catalog = () => json({ error: "down" }, 500);
    await expectTerminalDenial(await speak("key-a", { model: "minimax/speech-2.8-hd", voice: "ghost" }), 502);
    expect(selectedProviders()).toEqual(["minimax"]);
    expect(catalogSends()).toHaveLength(1);
  });

  it("refuses when the billing epoch changes during the catalog read", async () => {
    hooks.catalog = () => {
      m.epoch.mockResolvedValue("e2");
      return json({ base_resp: { status_code: 0 }, system_voice: [{ voice_id: SYSTEM }] });
    };
    await expectTerminalDenial(await speak("key-a", { model: "minimax/speech-2.8-hd" }), 403);
    expect(selectedProviders()).toEqual(["minimax"]);
  });

  it("stops with 499 when the caller aborts during the catalog read", async () => {
    const controller = new AbortController();
    hooks.catalog = (init) => new Promise((_, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
      setTimeout(() => controller.abort(), 5);
    });
    await expectTerminalDenial(await speak("key-a", { model: "minimax/speech-2.8-hd" }, { signal: controller.signal }), 499);
    expect(selectedProviders()).toEqual(["minimax"]);
  });

  it("client JSON cannot supply or replace the trusted guard, and the guard never reaches the wire", async () => {
    own(CLONED, "key-a");
    const forged = { dispatchGuard: "allow", "Symbol(durindoor.minimaxDispatchGuard)": true, onDenied: null, owner: { authorized: true, ownerId: "key-a" } };
    await expectTerminalDenial(await speak("key-b", { model: "minimax/speech-2.8-hd", voice: CLONED, ...forged }), 403);
    const response = await speak("key-a", { model: "minimax/speech-2.8-hd", voice: CLONED });
    expect(response.status).toBe(200);
    const [send] = speechSends();
    expect(typeof send.body).toBe("string");
    expect(Object.getOwnPropertySymbols(send.init)).not.toContain(MINIMAX_DISPATCH_GUARD);
    expect(Object.getOwnPropertySymbols(sentPayload(send))).toEqual([]);
    expect(send.body).not.toMatch(/dispatchGuard|minimaxDispatchGuard|ownerId|billingEpoch/);
  });
});

describe("shared MiniMax speech denial ends combos and default routes", () => {
  it("a denied combo member returns without trying the next member", async () => {
    own(CLONED, "key-a");
    m.combos.set("speech-combo", ["minimax/speech-2.8-hd", "minimax-cn/speech-2.8-hd"]);
    await expectTerminalDenial(await speak("key-b", { model: "speech-combo", voice: CLONED }), 403);
    expect(selectedProviders()).toEqual(["minimax"]);
    expect(sends.filter((s) => s.url.includes("minimax.cn"))).toEqual([]);
  });

  it("a catalog outage on a combo member is terminal too", async () => {
    hooks.catalog = () => json({ error: "down" }, 503);
    m.combos.set("speech-combo", ["minimax/speech-2.8-hd", "minimax-cn/speech-2.8-hd"]);
    await expectTerminalDenial(await speak("key-a", { model: "speech-combo" }), 502);
    expect(selectedProviders()).toEqual(["minimax"]);
  });

  // Control: the same combo does move on after an ordinary upstream failure,
  // so the no-fallback assertions above can observe a fallback.
  it("control: an upstream speech failure still falls to the next member", async () => {
    m.combos.set("speech-combo", ["minimax/speech-2.8-hd", "minimax-cn/speech-2.8-hd"]);
    catalogIds = [SYSTEM];
    m.markAccountUnavailable.mockResolvedValue({ shouldFallback: false });
    hooks.speech = () => (speechSends().length === 1 ? json({ base_resp: { status_code: 1002, status_msg: "rate limited" } }, 429) : speechOk());
    hooks.catalog = undefined;
    const cnCatalog = vi.fn();
    const response = await (async () => {
      // minimax-cn reads its own catalog origin.
      const original = physical;
      restoreFetch();
      restoreFetch = __setOriginalFetchForTesting(async (url, init) => {
        if (String(url) === "https://api.minimax.cn/v1/get_voice") {
          cnCatalog();
          sends.push({ url: String(url), authorization: new Headers(init.headers).get("authorization"), init });
          return json({ base_resp: { status_code: 0 }, system_voice: [{ voice_id: SYSTEM }] });
        }
        return original(url, init);
      });
      return speak("key-a", { model: "speech-combo" });
    })();
    expect(response.status).toBe(200);
    expect(selectedProviders()).toEqual(["minimax", "minimax-cn"]);
    expect(m.markAccountUnavailable).toHaveBeenCalledTimes(1);
    expect(cnCatalog).toHaveBeenCalledTimes(1);
    expect(speechSends().map((s) => s.authorization)).toEqual([`Bearer ${KEY_A}`, `Bearer ${KEY_CN}`]);
  });

  it("the default route carries the same admission identity and stops on denial", async () => {
    own(CLONED, "key-a");
    m.route = ["minimax/speech-2.8-hd", "minimax-cn/speech-2.8-hd"];
    await expectTerminalDenial(await speak("key-b", { model: "auto", voice: CLONED }), 403);
    expect(selectedProviders()).toEqual(["minimax"]);
    const response = await speak("key-a", { model: "auto", voice: CLONED });
    expect(response.status).toBe(200);
    expect(sentPayload().voice_setting.voice_id).toBe(CLONED);
  });
});
