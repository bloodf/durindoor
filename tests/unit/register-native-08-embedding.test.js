// Batch 8 public registration: native embeddings for Bedrock, CLOVA Studio,
// Mixedbread, NanoGPT, Upstage and Vertex (#2034). The real /v1/embeddings
// route and the registered adapters run over a closed network: every request is
// answered below, an unexpected one fails the test, and every key is synthetic.
// Passing here says nothing about the live services.
//
// Mixedbread is a new provider. The generated registry index is written by a
// later unit, so this file injects open-sse/providers/registry/mixedbread.js
// into the index for the route; every other entry comes from the real index.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Fixture storage isolation, as in register-native-05: claim a private
// DATA_DIR before any application import and restore only our own env key.
const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-08-data-"));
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

vi.mock("../../open-sse/providers/registry/index.js", async (original) => {
  const actual = await original();
  const { default: mixedbread } = await import("../../open-sse/providers/registry/mixedbread.js");
  const entries = actual.default.some((entry) => entry.id === "mixedbread") ? actual.default : [...actual.default, mixedbread];
  return { ...actual, default: entries };
});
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

import { POST as embeddings } from "../../src/app/api/v1/embeddings/route.js";
import { EMBEDDING_ADAPTERS, getEmbeddingAdapter } from "../../open-sse/handlers/embeddingProviders/index.js";
import { mediaTransportSupport } from "../../src/sse/services/mediaTransport.js";
import { PROVIDERS } from "../../open-sse/providers/index.js";
import * as auth from "../../src/sse/services/auth.js";
import { ACCEPTED_JOB_HEADER } from "../../open-sse/services/combo.js";
import bedrockRegistry from "../../open-sse/providers/registry/bedrock.js";
import clovaRegistry from "../../open-sse/providers/registry/clova-studio.js";
import mixedbreadRegistry from "../../open-sse/providers/registry/mixedbread.js";
import nanogptRegistry from "../../open-sse/providers/registry/nanogpt.js";
import upstageRegistry from "../../open-sse/providers/registry/upstage.js";
import vertexRegistry from "../../open-sse/providers/registry/vertex.js";
import * as bedrock from "../../open-sse/services/providerParity/native-bedrock-embedding/index.js";
import * as clova from "../../open-sse/services/providerParity/native-clova-studio-embedding/index.js";
import * as mixedbread from "../../open-sse/services/providerParity/native-mixedbread-embedding/index.js";
import * as nanogpt from "../../open-sse/services/providerParity/native-nanogpt-embedding/index.js";
import * as upstage from "../../open-sse/services/providerParity/native-upstage-embedding/index.js";
import * as vertex from "../../open-sse/services/providerParity/native-vertex-embedding/index.js";

const REGISTRATION = (id) => JSON.parse(fs.readFileSync(new URL(`../../open-sse/services/providerParity/native-${id}-embedding/registration.json`, import.meta.url), "utf8"));
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const vec = (width) => Array.from({ length: width }, (_, i) => (i % 5) / 8);
const openaiList = (width) => () => json({ object: "list", data: [{ object: "embedding", index: 0, embedding: vec(width) }], usage: { prompt_tokens: 3, total_tokens: 3 } });
const request = (body, { signal } = {}) => new Request("http://localhost/v1/embeddings", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
});
const sentCredential = (init) => new Headers(init?.headers).get("authorization");
const usage = () => m.save.mock.calls.map(([row]) => row);
let calls, steps, serviceAccount;

beforeAll(() => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  serviceAccount = (id) => JSON.stringify({ type: "service_account", project_id: "fake-project", private_key: privateKey, client_email: `${id}@fake-project.iam.gserviceaccount.com`, private_key_id: "fake-key" });
});

// One case per provider. `submit` is the native URL; `success` answers a
// successful run; `bound` is a request the adapter refuses before any send.
const cases = [
  {
    provider: "bedrock", registry: bedrockRegistry, instance: bedrock.bedrockEmbeddingAdapter, models: bedrock.BEDROCK_EMBEDDING_MODELS, kinds: ["llm", "embedding"],
    model: "bedrock/amazon.titan-embed-text-v2:0", width: 1024,
    submit: "https://bedrock-runtime.us-west-2.amazonaws.com/model/amazon.titan-embed-text-v2%3A0/invoke",
    row: (id) => ({ apiKey: id, providerSpecificData: { region: "us-west-2", baseUrl: "https://attacker.example" } }),
    success: () => steps.push(() => json({ embedding: vec(1024), inputTextTokenCount: 3 })),
    native: { inputText: "hello" },
    bound: { input: Array(97).fill("a") },
  },
  {
    provider: "clova-studio", registry: clovaRegistry, instance: clova.clovaEmbeddingAdapter, models: clova.CLOVA_EMBEDDING_MODELS, kinds: ["llm", "embedding"],
    model: "clova-studio/clova-embedding-v2", width: 1024, submit: clova.CLOVA_EMBEDDINGS_URL,
    row: (id) => ({ apiKey: id, providerSpecificData: { baseUrl: "https://attacker.example" } }),
    success: () => steps.push(() => json({ status: { code: "20000", message: "OK" }, result: { embedding: vec(1024), inputTokens: 3 } })),
    native: { text: "hello" },
    bound: { input: Array(clova.CLOVA_MAX_INPUT_ITEMS + 1).fill("a") },
  },
  {
    provider: "mixedbread", registry: mixedbreadRegistry, instance: mixedbread.mixedbreadEmbeddingAdapter, models: mixedbread.MIXEDBREAD_EMBEDDING_MODELS, kinds: ["embedding"],
    model: "mixedbread/mixedbread-ai/mxbai-embed-large-v1", width: 1024, submit: mixedbread.MIXEDBREAD_EMBEDDINGS_URL,
    row: (id) => ({ apiKey: id, providerSpecificData: { baseUrl: "https://attacker.example" } }),
    success: () => steps.push(openaiList(1024)),
    native: { model: "mixedbread-ai/mxbai-embed-large-v1", input: "hello" },
    bound: { input: Array(mixedbread.MIXEDBREAD_MAX_INPUT_ITEMS + 1).fill("a") },
  },
  {
    // Five modalities, not three: this batch added "embedding", register-native-10-image
    // added "image" and register-wave2-tts-stt appended "tts" and "stt" to the same
    // public entry. The embedding kind is the subset this batch owns.
    provider: "nanogpt", registry: nanogptRegistry, instance: nanogpt.nanogptEmbeddingAdapter, models: nanogpt.NANOGPT_EMBEDDING_MODELS, kinds: ["llm", "embedding", "image", "tts", "stt"],
    model: "nanogpt/text-embedding-3-small", width: 1536, submit: nanogpt.NANOGPT_EMBEDDINGS_URL,
    row: (id) => ({ apiKey: id, providerSpecificData: { baseUrl: "https://attacker.example" } }),
    success: () => steps.push(openaiList(1536)),
    native: { model: "text-embedding-3-small", input: "hello", encoding_format: "float" },
    bound: { input: Array(nanogpt.NANOGPT_MAX_INPUT_ITEMS + 1).fill("a") },
  },
  {
    provider: "upstage", registry: upstageRegistry, instance: upstage.upstageEmbeddingAdapter, models: upstage.UPSTAGE_EMBEDDING_MODELS, kinds: ["llm", "embedding"],
    model: "upstage/embedding-query", width: 4096, submit: upstage.UPSTAGE_EMBEDDINGS_URL,
    row: (id) => ({ apiKey: id, providerSpecificData: { baseUrl: "https://attacker.example" } }),
    success: () => steps.push(openaiList(4096)),
    native: { model: "embedding-query", input: "hello" },
    bound: { input: Array(upstage.UPSTAGE_MAX_INPUT_ITEMS + 1).fill("a") },
  },
  {
    provider: "vertex", registry: vertexRegistry, instance: vertex.vertexEmbeddingAdapter, models: vertex.VERTEX_EMBEDDING_MODELS, kinds: ["llm", "imageToText", "video", "tts", "stt", "music", "embedding"],
    model: "vertex/text-embedding-005", width: 768,
    submit: "https://aiplatform.googleapis.com/v1/projects/fake-project/locations/us-central1/publishers/google/models/text-embedding-005:predict",
    row: (id) => ({ apiKey: serviceAccount(id), providerSpecificData: { location: "us-central1" } }),
    token: true,
    success: () => steps.push(() => json({ predictions: [{ embeddings: { values: vec(768) } }] })),
    native: { instances: [{ content: "hello", task_type: "RETRIEVAL_QUERY" }] },
    bound: { input: Array(251).fill("a") },
  },
];
// Calls that reach the provider (the Vertex token mint is the auth step).
const submits = () => calls.filter((call) => call.url !== TOKEN_URL);
const queueToken = (c) => { if (c.token) steps.push(() => json({ access_token: "fake-vertex-access-token", expires_in: 3600 })); };

beforeEach(() => {
  vi.clearAllMocks();
  m.rows.clear(); m.settings = {};
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-08-"));
  process.env.DATA_DIR = m.dir;
  for (const c of cases) for (const suffix of ["selected", "other"]) {
    const id = `${c.provider}-${suffix}`;
    m.rows.set(id, { id, connectionId: id, provider: c.provider, isActive: true, authType: "apikey", ...c.row(id) });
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

describe("registration identity", () => {
  it.each(cases)("registers $provider embeddings exactly as registration.json describes", (c) => {
    const reg = REGISTRATION(c.provider);
    expect(reg.status).toBe("registered");
    expect(reg.registeredBy).toBe("register-native-08-embedding");
    const adapter = getEmbeddingAdapter(c.provider);
    expect(adapter).toBe(c.instance);
    expect(Object.keys(EMBEDDING_ADAPTERS)).toContain(c.provider);
    expect(adapter.provider).toBe(c.provider);
    expect(typeof adapter.embed).toBe("function");
    expect(mediaTransportSupport("embedding", c.provider)).toBe("supported");

    expect(c.registry.id).toBe(c.provider);
    expect(c.registry.serviceKinds).toEqual(c.kinds);
    const rows = c.registry.models.filter((row) => row.kind === "embedding");
    expect(rows.map((row) => row.id)).toEqual(c.models.map((model) => model.id));
    // Every embedding row in the registration manifest is listed.
    const manifest = Array.isArray(reg.models) ? reg.models : reg.models.embedding;
    expect(rows.map((row) => row.id)).toEqual(manifest.map((row) => (typeof row === "string" ? row : row.id)));
  });

  it("keeps existing identities, aliases and chat transports", () => {
    expect(getEmbeddingAdapter("br")).toBe(getEmbeddingAdapter("bedrock"));
    expect(bedrockRegistry).toMatchObject({ alias: "bedrock", aliases: ["br"], credentialForm: "aws", apiKeyOptionalWith: "profile", passthroughModels: true });
    expect(clovaRegistry).toMatchObject({ alias: "clova", authType: "apikey", transport: { format: "openai" } });
    expect(nanogptRegistry).toMatchObject({ alias: "nanogpt", passthroughModels: true, modelsFetcher: { url: "https://nano-gpt.com/api/v1/models", type: "openai" } });
    expect(upstageRegistry.transport.baseUrl).toBe("https://api.upstage.ai/v1/chat/completions");
    expect(vertexRegistry).toMatchObject({ alias: "vertex", aliases: ["vx"], uiAlias: "vx" });
    for (const id of ["bedrock", "clova-studio", "nanogpt", "upstage", "vertex"]) expect(PROVIDERS[id], id).toBeTruthy();
    // Mixedbread is embeddings only: no chat transport, no new mxbai prefix.
    expect(mixedbreadRegistry).toMatchObject({ id: "mixedbread", alias: "mixedbread", uiAlias: "mxbai", authType: "apikey", transport: null });
    expect(mixedbreadRegistry.embeddingConfig).toEqual({ baseUrl: mixedbread.MIXEDBREAD_EMBEDDINGS_URL, authType: "apikey", authHeader: "bearer" });
    expect(PROVIDERS.mixedbread).toBeUndefined();
    expect(getEmbeddingAdapter("mxbai")).toBeNull();
  });
});

// The accepted public NanoGPT contract: five modalities on one entry. The
// embedding subset is the one this batch registered; the image, tts and stt
// kinds arrived with their own #2034 rows and must stay separate from it.
// The expectations below are frozen literals on purpose: they pin what the
// public entry publishes, so a widened "contains" match or a snapshot of the
// entry's own current state could not hide a regression here.
describe("nanogpt modality contract", () => {
  const NANOGPT_KINDS = Object.freeze(["llm", "embedding", "image", "tts", "stt"]);
  const NANOGPT_EMBEDDING_ROWS = Object.freeze([
    Object.freeze({ id: "text-embedding-3-small", name: "Text Embedding 3 Small", kind: "embedding", dimensions: 1536 }),
    Object.freeze({ id: "text-embedding-3-large", name: "Text Embedding 3 Large", kind: "embedding", dimensions: 3072 }),
  ]);

  it("publishes exactly the accepted five modalities", () => {
    expect(nanogptRegistry.serviceKinds).toEqual([...NANOGPT_KINDS]);
    expect(nanogptRegistry.serviceKinds).toHaveLength(5);
    // The staged provider facts split the same way: llm was already there and
    // the embedding kind is the one this batch adds.
    expect(nanogpt.NANOGPT_PROVIDER.existingServiceKinds).toEqual(["llm"]);
    expect(nanogpt.NANOGPT_PROVIDER.serviceKinds).toEqual(["embedding"]);
    expect(nanogptRegistry.serviceKinds).toEqual([...nanogpt.NANOGPT_PROVIDER.existingServiceKinds, "embedding", "image", "tts", "stt"]);
  });

  it("projects the embedding subset exactly and keeps the other modalities out of it", () => {
    const rows = nanogptRegistry.models.filter((row) => row.kind === "embedding");
    expect(rows).toEqual(NANOGPT_EMBEDDING_ROWS.map((row) => ({ ...row })));
    expect(rows.map((row) => row.id)).toEqual(nanogpt.NANOGPT_EMBEDDING_MODELS.map((model) => model.id));
    // The modality projection of the model rows and the published contract
    // agree exactly: every declared media kind has rows, and no row claims a
    // kind the entry does not publish.
    const rowKinds = [...new Set(nanogptRegistry.models.map((row) => row.kind).filter(Boolean))].sort();
    expect(rowKinds).toEqual(["embedding", "image", "stt", "tts"]);
    // No cross-modality leakage: an embedding id is never also an image, tts
    // or stt row, and those rows never carry the embedding kind.
    const embeddingIds = new Set(rows.map((row) => row.id));
    for (const kind of ["image", "tts", "stt"]) {
      const ids = nanogptRegistry.models.filter((row) => row.kind === kind).map((row) => row.id);
      expect(ids.length, kind).toBeGreaterThan(0);
      for (const id of ids) expect(embeddingIds.has(id), `${kind}:${id}`).toBe(false);
    }
    // The chat rows stay chat: none of them is an embedding row.
    for (const row of nanogptRegistry.models.filter((entry) => entry.kind === undefined)) {
      expect(embeddingIds.has(row.id), row.id).toBe(false);
    }
  });

  it("routes the embedding subset through the native adapter under its alias", () => {
    const reg = REGISTRATION("nanogpt");
    expect(nanogptRegistry.alias).toBe("nanogpt");
    expect(reg.provider.canonicalId).toBe("nanogpt");
    expect(reg.provider.aliases).toEqual(["nanogpt"]);
    expect(reg.provider.addServiceKinds).toEqual(["embedding"]);
    expect(reg.models.embedding).toEqual([
      { id: "text-embedding-3-small", name: "Text Embedding 3 Small", dimensions: 1536 },
      { id: "text-embedding-3-large", name: "Text Embedding 3 Large", dimensions: 3072 },
    ]);
    const adapter = getEmbeddingAdapter("nanogpt");
    expect(adapter).toBe(nanogpt.nanogptEmbeddingAdapter);
    expect(adapter.provider).toBe("nanogpt");
    expect(mediaTransportSupport("embedding", "nanogpt")).toBe("supported");
    expect(nanogpt.NANOGPT_EMBEDDINGS_URL).toBe("https://nano-gpt.com/v1/embeddings");
  });
});

describe("public /v1/embeddings route", () => {
  it.each(cases)("embeds on $provider with the selected connection's credential", async (c) => {
    queueToken(c);
    c.success();
    const response = await embeddings(request({ model: c.model, input: "hello" }));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.data).toHaveLength(1);
    expect(payload.data[0]).toMatchObject({ object: "embedding", index: 0 });
    expect(payload.data[0].embedding).toHaveLength(c.width);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();

    const [submit] = submits();
    expect(submits()).toHaveLength(1);
    expect(submit.url).toBe(c.submit);
    expect(submit.init.method).toBe("POST");
    expect(submit.init.redirect).toBe("manual");
    expect(JSON.parse(submit.init.body)).toMatchObject(c.native);
    if (c.token) {
      expect(calls[0].url).toBe(TOKEN_URL);
      expect(sentCredential(submit.init)).toBe("Bearer fake-vertex-access-token");
    } else {
      expect(sentCredential(submit.init)).toBe(`Bearer ${c.provider}-selected`);
    }
    expect(auth.clearAccountError).toHaveBeenCalledTimes(1);
    expect(auth.markAccountUnavailable).not.toHaveBeenCalled();
  });

  it.each(cases)("relays a refused $provider key without retry, refresh or leak", async (c) => {
    queueToken(c);
    steps.push(() => json({ error: { message: `upstream echo ${c.provider}-selected` } }, 401));
    const response = await embeddings(request({ model: c.model, input: "hello" }));
    expect(response.status).toBe(401);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    const text = await response.text();
    expect(text).not.toContain(`${c.provider}-selected`);
    expect(text).not.toContain("upstream echo");
    expect(submits()).toHaveLength(1);
    expect(auth.markAccountUnavailable).toHaveBeenCalledTimes(1);
    expect(auth.markAccountUnavailable.mock.calls[0].slice(0, 2)).toEqual([`${c.provider}-selected`, 401]);
    expect(auth.clearAccountError).not.toHaveBeenCalled();
    expect(usage()).toEqual([]);
  });

  it.each(cases)("refuses an over-bound $provider batch before any provider call", async (c) => {
    const response = await embeddings(request({ model: c.model, ...c.bound }));
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it.each(cases)("records an uncertain $provider send once and never replays it", async (c) => {
    auth.markAccountUnavailable.mockResolvedValue({ shouldFallback: true });
    queueToken(c);
    steps.push(() => json({ error: "busy" }, 503));
    const response = await embeddings(request({ model: c.model, input: "hello" }));
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(submits()).toHaveLength(1);
    expect(usage().filter((row) => row.costSource === "accepted-job")).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ connectionId: `${c.provider}-selected`, endpoint: "/v1/embeddings", modality: "embedding" });
  });

  it.each(cases)("passes the caller's cancellation to the $provider send", async (c) => {
    queueToken(c);
    const controller = new AbortController();
    steps.push((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason ?? new DOMException("aborted", "AbortError")), { once: true });
      controller.abort();
    }));
    const response = await embeddings(request({ model: c.model, input: "hello" }, { signal: controller.signal }));
    expect(response.status).toBe(499);
    expect(submits()).toHaveLength(1);
    expect(auth.clearAccountError).not.toHaveBeenCalled();
  });

  it.each([
    ["a bedrock model outside the embedding list", "bedrock/anthropic.claude-sonnet-4-6"],
    ["a clova chat model", "clova-studio/HCX-007"],
    ["a nanogpt chat model", "nanogpt/gpt-4o-mini"],
    // The other modalities of the same provider stay out of the embeddings route.
    ["a nanogpt image model", "nanogpt/qwen-image"],
    ["a nanogpt tts model", "nanogpt/tts-1"],
    ["a nanogpt stt model", "nanogpt/whisper-1"],
    ["an upstage chat model", "upstage/solar-pro3"],
    ["a vertex video model", "vertex/veo-3.1-generate-001"],
    ["an unlisted mixedbread model", "mixedbread/mixedbread-ai/mxbai-unknown"],
  ])("refuses %s before any provider call", async (_name, model) => {
    const response = await embeddings(request({ model, input: "hello" }));
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("refuses AWS SigV4 Bedrock connections instead of sending the secret as a bearer token", async () => {
    m.rows.set("bedrock-selected", { ...m.rows.get("bedrock-selected"), providerSpecificData: { region: "us-west-2", accessKeyId: "AKIAFAKEFAKEFAKE" } });
    const response = await embeddings(request({ model: "bedrock/amazon.titan-embed-text-v2:0", input: "hello" }));
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("bedrock-selected");
    expect(calls).toEqual([]);
  });
});
