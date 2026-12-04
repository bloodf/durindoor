import { beforeEach, describe, expect, it, vi } from "vitest";

// Inert: the epoch, owner records and transport are mocked; no DB, files or network.
const m = vi.hoisted(() => ({ epoch: vi.fn(), readOwner: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getBillingEpoch: m.epoch }));
vi.mock("@/sse/services/nativeResourceOwners.js", () => ({
  readNativeResourceOwner: m.readOwner,
  createNativeResourceOwner: () => { throw new Error("voice policy must never create owners"); },
}));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: m.fetch }));

const {
  MinimaxVoicePolicyError, isMinimaxVoicePolicyError, collectMinimaxVoiceIds,
  authorizeMinimaxVoices, filterMinimaxVoiceCatalog, assertMinimaxVoiceEpoch,
} = await import("../../src/sse/services/minimaxVoicePolicy.js");

const SECRET = "sk-minimax-secret-value";
const PROXY_URL = "http://proxy-user:proxy-pass@proxy.internal:3128";
const credentials = { connectionId: "conn-1", apiKey: SECRET, providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL } };
const keyA = { authorized: true, ownerId: "key-a", allowAllOwners: false };
const keyB = { authorized: true, ownerId: "key-b", allowAllOwners: false };
const operator = { authorized: true, ownerId: "operator", allowAllOwners: true };

let records;
const record = (resourceId, ownerId, overrides = {}) => ({ ownerId, provider: "minimax", connectionId: "conn-1", resourceId, billingEpoch: "e1", usageEventId: "u", ...overrides });
const base = (overrides = {}) => ({ provider: "minimax", connectionId: "conn-1", owner: keyA, billingEpoch: "e1", credentials, ...overrides });
const catalogResponse = (body, init = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });
const systemCatalog = (ids = ["English_expressive_narrator", "Wise_Woman"]) => ({ base_resp: { status_code: 0 }, system_voice: ids.map((voice_id) => ({ voice_id })) });

async function rejection(promise) {
  try { await promise; } catch (error) { return error; }
  throw new Error("expected rejection");
}
function expectPolicyError(error, status) {
  expect(isMinimaxVoicePolicyError(error)).toBe(true);
  expect(error).toBeInstanceOf(MinimaxVoicePolicyError);
  expect(error.status).toBe(status);
  expect(error.message).not.toContain(SECRET);
  expect(error.message).not.toContain("proxy-pass");
}
const fetchedUrls = () => m.fetch.mock.calls.map(([url]) => String(url));

beforeEach(() => {
  records = new Map();
  m.epoch.mockReset().mockResolvedValue("e1");
  m.readOwner.mockReset().mockImplementation(async (provider, connectionId, resourceId) => records.get(`${provider}|${connectionId}|${resourceId}`) ?? null);
  m.fetch.mockReset().mockImplementation(async () => catalogResponse(systemCatalog()));
});
const own = (id, ownerId, overrides = {}) => {
  const value = record(id, ownerId, overrides);
  records.set(`${overrides.provider ?? "minimax"}|${overrides.connectionId ?? "conn-1"}|${id}`, value);
  return value;
};

describe("collectMinimaxVoiceIds", () => {
  it("raw JSON keeps duplicate, escaped and case-insensitive voice_id keys in order", () => {
    const raw = '{"voice_setting":{"voice_id":"first","voice_id":"second"},"timber_weights":[{"VOICE_ID":"third"},{"voice\\u005fid":"fourth"}],"x":[[{"Voice_Id":"first"}]]}';
    expect(JSON.parse(raw).voice_setting.voice_id).toBe("second");
    expect(collectMinimaxVoiceIds(raw)).toEqual(["first", "second", "third", "fourth", "first"]);
  });

  it("object scan walks nested arrays and mixed shapes", () => {
    const body = { voice_setting: { voice_id: "a" }, timber_weights: [{ voice_id: "b", weight: 1 }, [{ nested: { Voice_ID: "c" } }]], list: [1, "x", null] };
    expect(collectMinimaxVoiceIds(body)).toEqual(["a", "b", "c"]);
    expect(collectMinimaxVoiceIds(null)).toEqual([]);
    expect(collectMinimaxVoiceIds({ text: "hi" })).toEqual([]);
  });

  it.each([
    ['{"voice_id":1}'], ['{"voice_id":""}'], ['{"voice_id":null}'], ['{"a":[{"voice_id":{"x":"y"}}]}'],
    ["{not json"], ['{"voice_id":"a",}'], ['{/*c*/"voice_id":"a"}'],
  ])("raw %s is an invalid reference (400)", (raw) => {
    let error;
    try { collectMinimaxVoiceIds(raw); } catch (caught) { error = caught; }
    expectPolicyError(error, 400);
  });

  it("object non-string, empty and cyclic references fail 400", () => {
    for (const body of [{ voice_id: 7 }, { a: [{ VOICE_ID: "" }] }, { voice_setting: { voice_id: null } }]) {
      expect(() => collectMinimaxVoiceIds(body)).toThrow(MinimaxVoicePolicyError);
    }
    const cyclic = { a: [] };
    cyclic.a.push(cyclic);
    let error;
    try { collectMinimaxVoiceIds(cyclic); } catch (caught) { error = caught; }
    expectPolicyError(error, 400);
  });
});

describe("assertMinimaxVoiceEpoch", () => {
  it("accepts the current epoch and rejects stale, null, missing and aborted", async () => {
    await expect(assertMinimaxVoiceEpoch({ billingEpoch: "e1" })).resolves.toBeUndefined();
    expectPolicyError(await rejection(assertMinimaxVoiceEpoch({ billingEpoch: "e0" })), 403);
    expectPolicyError(await rejection(assertMinimaxVoiceEpoch({ billingEpoch: null })), 403);
    expectPolicyError(await rejection(assertMinimaxVoiceEpoch({})), 403);
    const controller = new AbortController();
    controller.abort();
    expectPolicyError(await rejection(assertMinimaxVoiceEpoch({ billingEpoch: "e1", signal: controller.signal })), 499);
    m.epoch.mockResolvedValue(null);
    await expect(assertMinimaxVoiceEpoch({ billingEpoch: null })).resolves.toBeUndefined();
  });
});

describe("authorizeMinimaxVoices", () => {
  it.each([
    [undefined], [{ authorized: false, ownerId: "key-a" }], [{ authorized: true, ownerId: "" }],
    [{ authorized: "true", ownerId: "key-a" }], [{ authorized: true, ownerId: null, allowAllOwners: true }],
  ])("owner %j is refused even for system or empty references", async (owner) => {
    for (const extra of [{ voiceIds: [] }, { voiceIds: ["English_expressive_narrator"] }]) {
      expectPolicyError(await rejection(authorizeMinimaxVoices(base({ owner, ...extra }))), 403);
    }
    expect(m.epoch).not.toHaveBeenCalled();
    expect(m.readOwner).not.toHaveBeenCalled();
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("empty references still fence the epoch", async () => {
    await expect(authorizeMinimaxVoices(base({ voiceIds: [] }))).resolves.toEqual({ voiceIds: [], ownedVoiceIds: [], systemVoiceIds: [] });
    expectPolicyError(await rejection(authorizeMinimaxVoices(base({ voiceIds: [], billingEpoch: "e0" }))), 403);
    expectPolicyError(await rejection(authorizeMinimaxVoices(base({ body: "{}", billingEpoch: null }))), 403);
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("the owner may use their own recorded voice without any catalog request", async () => {
    own("custom-a", "key-a");
    const body = '{"text":"hi","voice_setting":{"voice_id":"custom-a"},"timber_weights":[{"voice_id":"custom-a"}]}';
    await expect(authorizeMinimaxVoices(base({ body }))).resolves.toEqual({ voiceIds: ["custom-a"], ownedVoiceIds: ["custom-a"], systemVoiceIds: [] });
    expect(m.readOwner).toHaveBeenCalledWith("minimax", "conn-1", "custom-a");
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("another caller's voice on the shared account fails 403 before any fetch", async () => {
    own("custom-b", "key-b");
    // Duplicate key: JSON.parse would only see the system voice.
    const body = '{"voice_setting":{"voice_id":"custom-b","voice_id":"English_expressive_narrator"}}';
    expectPolicyError(await rejection(authorizeMinimaxVoices(base({ body }))), 403);
    expectPolicyError(await rejection(authorizeMinimaxVoices(base({ body: { timber_weights: [[{ voice_id: "custom-b" }]] } }))), 403);
    expect(m.fetch).not.toHaveBeenCalled();
    await expect(authorizeMinimaxVoices(base({ owner: keyB, voiceIds: ["custom-b"] }))).resolves.toMatchObject({ ownedVoiceIds: ["custom-b"] });
    await expect(authorizeMinimaxVoices(base({ owner: operator, voiceIds: ["custom-b"] }))).resolves.toMatchObject({ ownedVoiceIds: ["custom-b"] });
  });

  it("records from another account, provider or epoch do not authorize a voice", async () => {
    m.readOwner.mockImplementation(async (_provider, _connectionId, resourceId) => ({
      "other-account": record("other-account", "key-a", { connectionId: "conn-2" }),
      "other-provider": record("other-provider", "key-a", { provider: "minimax-cn" }),
      "other-epoch": record("other-epoch", "key-a", { billingEpoch: "e0" }),
      "other-resource": record("renamed", "key-a"),
    })[resourceId] ?? null);
    for (const voiceId of ["other-account", "other-provider", "other-epoch", "other-resource"]) {
      const error = await rejection(authorizeMinimaxVoices(base({ voiceIds: [voiceId] })));
      expectPolicyError(error, 403);
      expect(error.message).toBe("Unknown native resource owner");
    }
    expect(fetchedUrls().every((url) => url === "https://api.minimax.io/v1/get_voice")).toBe(true);
  });

  it("unsupported provider or missing account is caller misuse, not a lookup", async () => {
    expectPolicyError(await rejection(authorizeMinimaxVoices(base({ provider: "openai", voiceIds: ["x"] }))), 500);
    expectPolicyError(await rejection(authorizeMinimaxVoices(base({ connectionId: "", voiceIds: ["x"] }))), 500);
    expect(m.readOwner).not.toHaveBeenCalled();
  });

  it("an unknown custom voice fails 403 after the fixed catalog proves it is not a system voice", async () => {
    const error = await rejection(authorizeMinimaxVoices(base({ voiceIds: ["ghost-voice"] })));
    expectPolicyError(error, 403);
    expect(fetchedUrls()).toEqual(["https://api.minimax.io/v1/get_voice"]);
  });

  it("system voices pass through the selected credential, proxy and signal", async () => {
    const controller = new AbortController();
    own("custom-a", "key-a");
    const result = await authorizeMinimaxVoices(base({ voiceIds: ["custom-a", "Wise_Woman"], signal: controller.signal }));
    expect(result).toEqual({ voiceIds: ["custom-a", "Wise_Woman"], ownedVoiceIds: ["custom-a"], systemVoiceIds: ["Wise_Woman"] });
    expect(m.fetch).toHaveBeenCalledTimes(1);
    const [url, init, proxyOptions] = m.fetch.mock.calls[0];
    expect(String(url)).toBe("https://api.minimax.io/v1/get_voice");
    expect(init).toMatchObject({ method: "POST", signal: controller.signal, redirect: "error" });
    expect(JSON.parse(init.body)).toEqual({ voice_type: "all" });
    expect(init.headers.get("authorization")).toBe(`Bearer ${SECRET}`);
    expect(proxyOptions).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL });

    m.fetch.mockClear();
    await authorizeMinimaxVoices(base({ provider: "minimax-cn", credentials: { accessToken: "oauth-token" }, voiceIds: ["Wise_Woman"] }));
    expect(String(m.fetch.mock.calls[0][0])).toBe("https://api.minimax.cn/v1/get_voice");
    expect(m.fetch.mock.calls[0][1].headers.get("authorization")).toBe("Bearer oauth-token");
  });

  it("invalid, nested and too many references fail 400 before any owner read", async () => {
    for (const extra of [{ body: '{"voice_id":5}' }, { body: { a: [{ voice_id: "" }] } }, { voiceIds: ["ok", 3] }, { voiceIds: "x" },
      { voiceIds: Array.from({ length: 17 }, (_, index) => `v${index}`) }]) {
      expectPolicyError(await rejection(authorizeMinimaxVoices(base(extra))), 400);
    }
    // Duplicates count once toward the reference cap.
    await expect(authorizeMinimaxVoices(base({ voiceIds: Array.from({ length: 40 }, () => "Wise_Woman") }))).resolves.toMatchObject({ systemVoiceIds: ["Wise_Woman"] });
    expect(m.readOwner).toHaveBeenCalledTimes(1);
  });

  it("catalog transport failures fail closed without leaking the secret or proxy", async () => {
    const failures = [
      async () => { throw new Error(`connect ${PROXY_URL} with ${SECRET}`); },
      async () => catalogResponse({ message: SECRET }, { status: 401 }),
      async () => new Response("not json"),
      async () => catalogResponse({ base_resp: { status_code: 1004, status_msg: SECRET }, system_voice: [] }),
      async () => catalogResponse({ base_resp: { status_code: 0 } }),
      async () => catalogResponse([{ voice_id: "Wise_Woman" }]),
    ];
    for (const failure of failures) {
      m.fetch.mockImplementationOnce(failure);
      const error = await rejection(authorizeMinimaxVoices(base({ voiceIds: ["Wise_Woman"] })));
      expectPolicyError(error, 502);
      expect(error.message).toBe("Native voice catalog unavailable");
    }
  });

  it("a non-ok catalog response body is cancelled", async () => {
    const cancel = vi.fn(async () => {});
    m.fetch.mockResolvedValueOnce({ ok: false, status: 500, body: { cancel } });
    expectPolicyError(await rejection(authorizeMinimaxVoices(base({ voiceIds: ["Wise_Woman"] }))), 502);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("cancellation during the catalog read fails 499", async () => {
    const controller = new AbortController();
    m.fetch.mockImplementationOnce(async (_url, init) => {
      controller.abort();
      throw init.signal.reason;
    });
    expectPolicyError(await rejection(authorizeMinimaxVoices(base({ voiceIds: ["Wise_Woman"], signal: controller.signal }))), 499);
    const aborted = new AbortController();
    aborted.abort();
    expectPolicyError(await rejection(authorizeMinimaxVoices(base({ voiceIds: ["Wise_Woman"], signal: aborted.signal }))), 499);
    expect(m.fetch).toHaveBeenCalledTimes(1);
  });

  it("a stale or null epoch fails before owner reads", async () => {
    own("custom-a", "key-a");
    for (const billingEpoch of ["e0", null]) {
      expectPolicyError(await rejection(authorizeMinimaxVoices(base({ billingEpoch, voiceIds: ["custom-a"] }))), 403);
    }
    expectPolicyError(await rejection(authorizeMinimaxVoices({ ...base({ voiceIds: ["custom-a"] }), billingEpoch: undefined })), 403);
    expect(m.readOwner).not.toHaveBeenCalled();
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("an epoch retired during the owner read fails before the catalog", async () => {
    own("custom-a", "key-a");
    m.readOwner.mockImplementationOnce(async (...args) => {
      m.epoch.mockResolvedValue("e2");
      return records.get(args.join("|"));
    });
    expectPolicyError(await rejection(authorizeMinimaxVoices(base({ voiceIds: ["custom-a", "Wise_Woman"] }))), 403);
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("an epoch retired while the catalog is pending fails even for a known system voice", async () => {
    let release;
    m.fetch.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const pending = rejection(authorizeMinimaxVoices(base({ voiceIds: ["Wise_Woman"] })));
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    m.epoch.mockResolvedValue("e2");
    release(catalogResponse(systemCatalog()));
    const error = await pending;
    expectPolicyError(error, 403);
    expect(error.message).toBe("Stale or missing billing epoch");
    expect(fetchedUrls()).toEqual(["https://api.minimax.io/v1/get_voice"]);
  });
});

describe("filterMinimaxVoiceCatalog", () => {
  const upstream = () => ({
    base_resp: { status_code: 0, status_msg: "success" },
    system_voice: [{ voice_id: "Wise_Woman" }],
    voice_cloning: [{ voice_id: "clone-a" }, { voice_id: "clone-b" }, { voice_id: "clone-unknown" }, { voice_id: 4 }, null, "clone-a"],
    voice_generation: [{ voice_id: "design-a" }, { voice_id: "design-other-account" }, { voice_id: "clone-a" }],
    music_generation: [{ voice_id: "music-unknown" }],
    total: 7,
    nested_record: { voice_id: "clone-b" },
  });
  beforeEach(() => {
    own("clone-a", "key-a");
    own("design-a", "key-a");
    own("clone-b", "key-b");
    own("design-other-account", "key-a", { connectionId: "conn-2" });
  });

  it("a caller sees system voices and only their own recorded private voices", async () => {
    const catalog = upstream();
    const snapshot = structuredClone(catalog);
    const visible = await filterMinimaxVoiceCatalog(catalog, base());
    expect(visible).toEqual({
      base_resp: { status_code: 0, status_msg: "success" },
      system_voice: [{ voice_id: "Wise_Woman" }],
      voice_cloning: [{ voice_id: "clone-a" }],
      voice_generation: [{ voice_id: "design-a" }, { voice_id: "clone-a" }],
      music_generation: [],
      total: 7,
    });
    expect(catalog).toEqual(snapshot);
    expect((await filterMinimaxVoiceCatalog(upstream(), base({ owner: keyB }))).voice_cloning).toEqual([{ voice_id: "clone-b" }]);
    expect(m.fetch).not.toHaveBeenCalled();
    // Each private ID is looked up once per catalog.
    expect(m.readOwner.mock.calls.filter(([, , id]) => id === "clone-a")).toHaveLength(2);
  });

  it("the operator sees every recorded voice but not unrecorded ones by default", async () => {
    const visible = await filterMinimaxVoiceCatalog(upstream(), base({ owner: operator }));
    expect(visible.voice_cloning).toEqual([{ voice_id: "clone-a" }, { voice_id: "clone-b" }]);
    expect(visible.music_generation).toEqual([]);
    expect(visible.voice_generation).toEqual([{ voice_id: "design-a" }, { voice_id: "clone-a" }]);
  });

  it("allowUnrecordedCatalog only widens the operator view", async () => {
    const operatorView = await filterMinimaxVoiceCatalog(upstream(), base({ owner: operator, allowUnrecordedCatalog: true }));
    expect(operatorView.voice_cloning).toEqual([{ voice_id: "clone-a" }, { voice_id: "clone-b" }, { voice_id: "clone-unknown" }]);
    expect(operatorView.music_generation).toEqual([{ voice_id: "music-unknown" }]);
    // Another account's record is not current here, so it counts as unrecorded for the operator view.
    expect(operatorView.voice_generation).toEqual([{ voice_id: "design-a" }, { voice_id: "design-other-account" }, { voice_id: "clone-a" }]);
    for (const owner of [keyA, { ...keyA, allowAllOwners: "true" }]) {
      const view = await filterMinimaxVoiceCatalog(upstream(), base({ owner, allowUnrecordedCatalog: true }));
      expect(view.voice_cloning).toEqual([{ voice_id: "clone-a" }]);
      expect(view.music_generation).toEqual([]);
      expect(view.voice_generation).toEqual([{ voice_id: "design-a" }, { voice_id: "clone-a" }]);
    }
  });

  it("missing or malformed catalogs fail 502 and invalid owners 403", async () => {
    for (const catalog of [null, undefined, [], "x", { system_voice: {} }, { base_resp: { status_code: 2013 }, system_voice: [] }, { base_resp: "bad", system_voice: [] }]) {
      expectPolicyError(await rejection(filterMinimaxVoiceCatalog(catalog, base())), 502);
    }
    expectPolicyError(await rejection(filterMinimaxVoiceCatalog(upstream(), base({ owner: { authorized: true, ownerId: "" } }))), 403);
    expectPolicyError(await rejection(filterMinimaxVoiceCatalog(upstream(), base({ owner: { authorized: false, ownerId: "operator", allowAllOwners: true } }))), 403);
  });

  it("stale epochs fail before and during owner reads; aborts fail 499", async () => {
    expectPolicyError(await rejection(filterMinimaxVoiceCatalog(upstream(), base({ billingEpoch: null }))), 403);
    expect(m.readOwner).not.toHaveBeenCalled();
    m.readOwner.mockImplementationOnce(async (...args) => {
      m.epoch.mockResolvedValue("e2");
      return records.get(args.join("|"));
    });
    expectPolicyError(await rejection(filterMinimaxVoiceCatalog(upstream(), base({ owner: operator }))), 403);
    m.epoch.mockResolvedValue("e1");
    const controller = new AbortController();
    m.readOwner.mockImplementationOnce(async (...args) => {
      controller.abort();
      return records.get(args.join("|"));
    });
    expectPolicyError(await rejection(filterMinimaxVoiceCatalog(upstream(), base({ signal: controller.signal }))), 499);
  });
});
