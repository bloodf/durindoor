// Batch 9 public registration: native rerank for SiliconFlow and Together AI
// on their existing provider entries. Real public route (/v1/rerank) and the
// registered native services over a closed network: every request is answered
// below, an unexpected one fails the test, and every key is synthetic. Passing
// here says nothing about the live services.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fixture storage isolation, as in register-native-04: claim a private
// DATA_DIR before any application import and restore only our own env key.
const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-09-data-"));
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

// The registered native services, run with a short real deadline. Nothing
// else about them changes.
vi.mock("../../open-sse/services/providerParity/native-siliconflow-rerank/index.js", async (original) => {
  const a = await original();
  return { ...a, handleSiliconflowRerankNative: (options) => a.handleSiliconflowRerankNative({ ...options, timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-together-rerank/index.js", async (original) => {
  const a = await original();
  return { ...a, handleTogetherRerankNative: (options) => a.handleTogetherRerankNative({ ...options, timeoutMs: 300 }) };
});

import { POST as rerank } from "../../src/app/api/v1/rerank/route.js";
import { GET as typedModels } from "../../src/app/api/v1/models/[...model]/route.js";
import { clearLiveModelLimitsCache } from "../../open-sse/services/liveModelLimits.js";
import { deriveRerankUrl } from "../../open-sse/handlers/rerankCore.js";
import { PROVIDER_MEDIA } from "../../open-sse/providers/index.js";
import siliconflow from "../../open-sse/providers/registry/siliconflow.js";
import together from "../../open-sse/providers/registry/together.js";
import * as auth from "../../src/sse/services/auth.js";
import { ACCEPTED_JOB_HEADER } from "../../open-sse/services/combo.js";
import { rerankModels as SILICONFLOW_MODELS, rerankConfig as SILICONFLOW_CONFIG } from "../../open-sse/services/providerParity/native-siliconflow-rerank/index.js";
import { rerankModels as TOGETHER_MODELS, rerankConfig as TOGETHER_CONFIG } from "../../open-sse/services/providerParity/native-together-rerank/index.js";

const ACCEPTED = "x-durindoor-accepted-job";
const readJson = (rel) => JSON.parse(fs.readFileSync(new URL(rel, import.meta.url), "utf8"));
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
let calls, steps;
const usage = () => m.save.mock.calls.map(([row]) => row);
const request = (body, { signal } = {}) => new Request("http://localhost/v1/rerank", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
});
const hang = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
const sentAuth = (init) => new Headers(init?.headers).get("authorization");
const invoke = (model, extra = {}, signal) => rerank(request({ model, query: "boat", documents: ["lake", { text: "sea" }], ...extra }, { signal }));
const modelId = (publicId) => publicId.split("/").slice(1).join("/");

// One case per registered module.
const cases = [
  {
    name: "siliconflow", provider: "siliconflow", entry: siliconflow, staged: SILICONFLOW_MODELS, config: SILICONFLOW_CONFIG,
    registration: "../../open-sse/services/providerParity/native-siliconflow-rerank/registration.json",
    serviceKinds: ["llm", "rerank"],
    submit: "https://api.siliconflow.com/v1/rerank",
    models: ["siliconflow/Qwen/Qwen3-Reranker-8B", "siliconflow/Qwen/Qwen3-Reranker-0.6B", "siliconflow/BAAI/bge-reranker-v2-m3"],
    custom: "siliconflow/netease-youdao/bce-reranker-base_v1",
    wrongKind: "siliconflow/deepseek-ai/DeepSeek-V3.2",
    refusals: [{ top_n: 3 }, { top_n: 0 }, { return_documents: "yes" }, { documents: [] }, { documents: [{ image: "https://images.example.com/a.png" }] },
      { documents: [{ text: "a", title: "b" }] }, { rank_fields: ["text"] }, { instruction: "be brief" }, { max_chunks_per_doc: 2 }, { stream: true },
      { query: "x".repeat(20_001) }, { documents: Array.from({ length: 1025 }, () => "d") }],
  },
  {
    name: "together", provider: "together", entry: together, staged: TOGETHER_MODELS, config: TOGETHER_CONFIG,
    registration: "../../open-sse/services/providerParity/native-together-rerank/registration.json",
    serviceKinds: ["llm", "imageToText", "image", "video", "tts", "stt", "rerank"],
    submit: "https://api.together.xyz/v1/rerank",
    models: ["together/Salesforce/Llama-Rank-V2"],
    custom: "together/mixedbread-ai/Mxbai-Rerank-Large-V2",
    wrongKind: "together/black-forest-labs/FLUX.2-pro",
    refusals: [{ top_n: 3 }, { top_n: 0 }, { return_documents: "yes" }, { documents: [] }, { documents: [{ image: "https://images.example.com/a.png" }] },
      { documents: [{ text: "a", title: "b" }] }, { rank_fields: ["text"] }, { stream: true },
      { query: "x".repeat(20_001) }, { documents: Array.from({ length: 1025 }, () => "d") }],
  },
];

beforeEach(() => {
  vi.clearAllMocks(); clearLiveModelLimitsCache();
  m.rows.clear(); m.settings = {};
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-09-"));
  process.env.DATA_DIR = m.dir;
  for (const { provider } of cases) for (const suffix of ["selected", "other"]) {
    const id = `${provider}-${suffix}`;
    m.rows.set(id, { id, connectionId: id, provider, apiKey: id, isActive: true, authType: "apikey", providerSpecificData: { baseUrl: "https://attacker.example" } });
  }
  m.credentials = vi.fn(async (provider, excluded) => {
    const row = m.rows.get(`${provider}-selected`);
    return row && !excluded?.has?.(row.id) ? { ...row, _connection: { ...row } } : null;
  });
  m.save = vi.fn(async () => true);
  calls = []; steps = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const step = steps.shift();
    if (!step) throw new Error(`closed network: ${url}`);
    return step(String(url), init);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); fs.rmSync(m.dir, { recursive: true, force: true }); });
afterAll(async () => {
  const db = globalThis._dbAdapter;
  const owned = [isolated.dir, m.dir].filter(Boolean).map((dir) => dir + path.sep);
  if (db?.file && owned.some((prefix) => db.file.startsWith(prefix))) {
    try { await db.instance?.close?.(); } catch { /* already closed */ }
    Object.assign(db, { instance: null, initPromise: null, file: null, cacheKey: null });
  }
  if (isolated.had) process.env.DATA_DIR = isolated.previous;
  else delete process.env.DATA_DIR;
  fs.rmSync(isolated.dir, { recursive: true, force: true });
});

describe("batch identity and discovery", () => {
  it("marks uncertain work with the header every combo and fallback stop honors", () => {
    expect(ACCEPTED).toBe(ACCEPTED_JOB_HEADER);
  });

  it.each(cases)("registers $name rerank on its existing registry entry", (c) => {
    const { entry } = c;
    expect(entry.id).toBe(c.provider);
    expect(entry.alias).toBe(c.provider);
    expect(entry.serviceKinds).toEqual(c.serviceKinds);
    const rows = entry.models.filter((row) => row.kind === "rerank");
    expect(rows).toEqual(c.staged.map(({ id, name }) => ({ id, name, kind: "rerank" })));
    expect(entry.rerankConfig).toEqual({ ...c.config, models: c.staged });
    expect(entry.rerankConfig.baseUrl).toBe(c.submit);
    // Existing transport and discovery stay.
    expect(entry.transport.baseUrl).toBe(`${new URL(c.submit).origin}/v1/chat/completions`);
    expect(entry.transport.validateUrl).toBe(`${new URL(c.submit).origin}/v1/models`);
    expect(new Set(entry.models.map((row) => row.id)).size).toBe(entry.models.length);
    expect(PROVIDER_MEDIA[c.provider].rerankConfig.baseUrl).toBe(c.submit);
    expect(deriveRerankUrl(null, PROVIDER_MEDIA[c.provider])).toBe(c.submit);
    expect(readJson(c.registration)).toMatchObject({ registered: true, status: "registered", registeredBy: "register-native-09-rerank", canonicalId: c.provider, serviceKinds: ["rerank"] });
  });

  it("keeps the other identity fields of each entry", () => {
    expect(siliconflow.modelsFetcher).toEqual({ url: "https://api.siliconflow.com/v1/models", type: "openai" });
    expect(siliconflow.passthroughModels).toBe(true);
    expect(siliconflow.models.filter((row) => !row.kind)).toHaveLength(71);
    expect(together.authType).toBe("apikey");
    expect(together.imageConfig).toEqual({ baseUrl: "https://api.together.ai/v1/images/generations" });
    expect(together.videoConfig).toMatchObject({ format: "together", createUrl: "https://api.together.ai/v2/videos" });
    expect(together.ttsConfig).toMatchObject({ baseUrl: "https://api.together.ai/v1/audio/speech", format: "openai" });
    expect(together.sttConfig).toMatchObject({ baseUrl: "https://api.together.ai/v1/audio/transcriptions", format: "openai" });
  });

  it("lists the registered rerank models on /v1/models/rerank", async () => {
    // Existing chat validation lists may run; they must not feed rerank.
    steps.push(...Array.from({ length: 40 }, () => () => json({ data: [{ id: "chat-model" }] })));
    const response = await typedModels(new Request("http://localhost/v1/models/rerank"), { params: Promise.resolve({ model: ["rerank"] }) });
    expect(response.status).toBe(200);
    const rows = (await response.json()).data;
    for (const c of cases) {
      const ids = rows.filter((row) => row.owned_by === c.provider).map((row) => modelId(row.id));
      expect(ids.sort()).toEqual(c.staged.map((row) => row.id).sort());
    }
    expect(calls.filter((call) => /\/v1\/rerank$/.test(call.url))).toEqual([]);
  });
});

for (const c of cases) describe(`${c.name} rerank`, () => {
  it.each(c.models)("dispatches %s with the selected credential, native body and one receipt", async (model) => {
    steps.push(() => json({ id: "rr-1", results: [{ index: 0, relevance_score: 0.2, document: { text: "upstream-echo" } }, { index: 1, relevance_score: 0.9 }], usage: { total_tokens: 7 } }));
    const response = await invoke(model);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      id: "rr-1", model: modelId(model),
      results: [{ index: 1, relevance_score: 0.9, document: { text: "sea" } }, { index: 0, relevance_score: 0.2, document: { text: "lake" } }],
      usage: { total_tokens: 7 },
    });
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.url).toBe(c.submit);
    expect(call.init.method).toBe("POST");
    expect(call.init.redirect).toBe("manual");
    expect(JSON.parse(call.init.body)).toEqual({ model: modelId(model), query: "boat", documents: ["lake", { text: "sea" }], top_n: 2, return_documents: true });
    expect(sentAuth(call.init)).toBe(`Bearer ${c.provider}-selected`);
    expect(JSON.stringify(call.init.headers)).not.toContain("other");
    expect(call.url).not.toContain("attacker");
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: c.provider, model: modelId(model), connectionId: `${c.provider}-selected`, modality: "rerank", endpoint: "/v1/rerank" });
    expect(usage()[0].costSource).not.toBe("accepted-job");
    expect(auth.clearAccountError).toHaveBeenCalledTimes(1);
  });

  it("sends a custom model id as given, without claiming its kind", async () => {
    steps.push(() => json({ results: [{ index: 0, relevance_score: 1 }] }));
    const response = await invoke(c.custom, { top_n: 1, return_documents: false });
    expect(response.status).toBe(200);
    expect((await response.json()).results).toEqual([{ index: 0, relevance_score: 1 }]);
    expect(JSON.parse(calls[0].init.body)).toMatchObject({ model: modelId(c.custom), top_n: 1, return_documents: false });
  });

  it.each([401, 402, 429])("returns an upstream refusal %s without leaking the key or upstream text, and charges nothing", async (status) => {
    steps.push(() => json({ error: { code: status === 402 ? "insufficient_quota" : "denied", message: `echo ${c.provider}-selected` } }, status, status === 429 ? { "retry-after": "30" } : {}));
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(status);
    const text = await response.text();
    expect(text).not.toContain(`${c.provider}-selected`);
    expect(text).not.toContain("echo");
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
    expect(response.headers.get(ACCEPTED)).toBeNull();
    expect(auth.markAccountUnavailable.mock.calls.every((args) => args[0] === `${c.provider}-selected`)).toBe(true);
  });

  it("does not refresh, resend or rewrite a refused credential", async () => {
    const { updateProviderCredentials, checkAndRefreshToken } = await import("../../src/sse/services/tokenRefresh.js");
    steps.push(() => json({ error: "denied" }, 401));
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(1);
    expect(checkAndRefreshToken).toHaveBeenCalledTimes(1);
    expect(updateProviderCredentials).not.toHaveBeenCalled();
  });

  it("never replays an uncertain 500 and records it once", async () => {
    steps.push(() => json({ error: `echo ${c.provider}-selected` }, 500));
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(502);
    expect(response.headers.get(ACCEPTED)).toBe("1");
    expect(await response.text()).not.toContain(`${c.provider}-selected`);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ costSource: "accepted-job", connectionId: `${c.provider}-selected`, provider: c.provider, modality: "rerank" });
  });

  it("does not replay an uncertain submit on a configured fallback model", async () => {
    m.settings = { modelFallbacks: { [c.models[0]]: { fallbacks: [c.custom] } } };
    steps.push(() => json({ error: "busy" }, 503));
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(502);
    expect(response.headers.get(ACCEPTED)).toBe("1");
    expect(calls).toHaveLength(1);
    expect(usage()).toHaveLength(1);
  });

  it("refuses an unusable success and records it once as possibly billed", async () => {
    steps.push(() => json({ results: [{ index: 9, relevance_score: 1 }] }));
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(502);
    expect(response.headers.get(ACCEPTED)).toBe("1");
    expect(usage()).toHaveLength(1);
    expect(usage()[0].costSource).toBe("accepted-job");
  });

  it("refuses a redirect without following it", async () => {
    steps.push(() => new Response(null, { status: 307, headers: { location: "http://127.0.0.1/x" } }));
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(502);
    expect(calls).toHaveLength(1);
    expect(calls[0].init.redirect).toBe("manual");
  });

  it.each(c.refusals.map((extra) => [JSON.stringify(extra).slice(0, 80), extra]))("refuses unsupported input %s before any network call", async (_label, extra) => {
    const response = await invoke(c.models[0], extra);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it(`refuses the non-rerank model ${c.wrongKind} before any network call`, async () => {
    const response = await invoke(c.wrongKind);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("bounds a stuck submission and records the uncertain outcome once", async () => {
    steps.push(hang);
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(504);
    expect(response.headers.get(ACCEPTED)).toBe("1");
    expect(calls[0].init.signal.aborted).toBe(true);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0].costSource).toBe("accepted-job");
  });

  it("cancels without replay and records the uncertain submission once", async () => {
    steps.push(hang);
    const controller = new AbortController();
    const pending = invoke(c.models[0], {}, controller.signal);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    controller.abort();
    expect((await pending).status).toBe(499);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0].costSource).toBe("accepted-job");
  });

  it("falls back to another account after a quota refusal", async () => {
    auth.markAccountUnavailable.mockResolvedValue({ shouldFallback: true });
    m.credentials = vi.fn(async (provider, excluded) => {
      const id = excluded?.has?.(`${provider}-selected`) ? `${provider}-other` : `${provider}-selected`;
      const row = m.rows.get(id);
      return excluded?.has?.(id) ? null : { ...row, _connection: { ...row } };
    });
    steps.push(() => json({ error: { code: "insufficient_quota" } }, 402), () => json({ results: [{ index: 0, relevance_score: 1 }] }));
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(200);
    expect(calls.map((call) => sentAuth(call.init))).toEqual([`Bearer ${c.provider}-selected`, `Bearer ${c.provider}-other`]);
    const [connectionId, status, , provider, , , context] = auth.markAccountUnavailable.mock.calls[0];
    expect([connectionId, status, provider]).toEqual([`${c.provider}-selected`, 402, c.provider]);
    expect(context).toMatchObject({ quotaExhausted: true });
    expect(usage()).toHaveLength(1);
    expect(usage()[0].connectionId).toBe(`${c.provider}-other`);
  });

  it("fails closed on an unavailable strict connection proxy without recording possibly billed work", async () => {
    const row = m.rows.get(`${c.provider}-selected`);
    m.rows.set(row.id, { ...row, providerSpecificData: { oauthProxy: { mode: "strict-pool", poolId: "missing-pool" } } });
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(502);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });
});
