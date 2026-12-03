// register-native-13-ocr: the public POST /v1/ocr route over the native OCR
// foundation with Mistral (existing provider), Azure Document Intelligence and
// Vertex DeepSeek-OCR (new providers). Real public route and registered
// adapters over a closed network: every request is answered below, an
// unexpected one fails the test, and every key is synthetic. Passing here says
// nothing about the live services.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fixture storage isolation, as in register-native-05: claim a private
// DATA_DIR before any application import and restore only our own env key.
const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-13-data-"));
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
vi.mock("../../open-sse/services/comboRoutingPolicy.js", () => ({ getComboRoutingPolicy: vi.fn(async () => null) }));
vi.mock("@/lib/dataDir.js", () => ({ get DATA_DIR() { return m.dir; } }));
vi.mock("@/lib/db/repos/settingsRepo", () => ({ getSettings: vi.fn(async () => ({})) }));
vi.mock("@/lib/enabledModelsDb", () => ({ getEnabledModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: vi.fn(async () => ({})) }));

// The two new providers are injected into the registry list: the generated
// index.js is written by a later unit, after every registration unit.
vi.mock("../../open-sse/providers/registry/index.js", async (original) => {
  const registry = await original();
  const { default: azure } = await import("../../open-sse/providers/registry/azure-document-intelligence.js");
  const { default: vertex } = await import("../../open-sse/providers/registry/vertex-deepseek-ocr.js");
  return { ...registry, default: [...registry.default.filter((e) => e.id !== azure.id && e.id !== vertex.id), azure, vertex] };
});

// The registered dispatcher, rebuilt with a short real deadline and no poll
// wait. Nothing else about the foundation changes.
vi.mock("../../open-sse/services/providerParity/native-ocr-foundation/index.js", async (original) => {
  const a = await original();
  return { ...a, createOcrDispatcher: (options) => a.createOcrDispatcher({ ...options, timeoutMs: 300, sleepImpl: async () => {} }) };
});

import { POST as ocr, OPTIONS as ocrOptions } from "../../src/app/api/v1/ocr/route.js";
import { handleOcrCore, OCR_PROVIDER_IDS } from "../../open-sse/handlers/ocrCore.js";
import { clearLiveModelLimitsCache } from "../../open-sse/services/liveModelLimits.js";
import { isNativeOnlyModel } from "../../open-sse/providers/chatCapability.js";
import { modelKind } from "../../src/shared/models/modelListKinds.js";
import mistral from "../../open-sse/providers/registry/mistral.js";
import azure from "../../open-sse/providers/registry/azure-document-intelligence.js";
import vertex from "../../open-sse/providers/registry/vertex-deepseek-ocr.js";
import { MISTRAL_OCR_MODELS } from "../../open-sse/services/providerParity/native-ocr-mistral/index.js";
import { MISTRAL_STT_MODELS } from "../../open-sse/services/providerParity/native-mistral-stt/config.js";
import { AZURE_DI_MODELS } from "../../open-sse/services/providerParity/native-ocr-azure-document-intelligence/index.js";
import { OCR_TIMEOUT_MS } from "../../open-sse/services/providerParity/native-ocr-foundation/config.js";
import * as auth from "../../src/sse/services/auth.js";
import { ACCEPTED_JOB_HEADER } from "../../open-sse/services/combo.js";

const MISTRAL = "https://api.mistral.ai/v1/ocr";
const AZURE_ORIGIN = "https://forest-di.cognitiveservices.azure.com";
const AZURE_ANALYZE = `${AZURE_ORIGIN}/documentintelligence/documentModels/prebuilt-read:analyze?api-version=2024-11-30&outputContentFormat=markdown`;
const AZURE_RESULT = `${AZURE_ORIGIN}/documentintelligence/documentModels/prebuilt-read/analyzeResults/op-1`;
const VERTEX = "https://aiplatform.googleapis.com/v1/projects/forest-gate-1/locations/us-central1/endpoints/openapi/chat/completions";
const DOC = "https://docs.example.com/scroll.pdf";
const PNG = `data:image/png;base64,${Buffer.from("png-bytes").toString("base64")}`;
const WEBP = `data:image/webp;base64,${Buffer.from("webp-bytes").toString("base64")}`;
const ACCEPTED = "x-durindoor-accepted-job";

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
let calls, steps;
const usage = () => m.save.mock.calls.map(([row]) => row);
const post = (body, { signal } = {}) => ocr(new Request("http://localhost/v1/ocr", {
  method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body), signal,
}));
const hang = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
const header = (init, name) => new Headers(init?.headers).get(name);

const rows = {
  mistral: { apiKey: "mistral-selected", providerSpecificData: { baseUrl: "https://attacker.example" } },
  "azure-document-intelligence": { apiKey: "azure-selected", providerSpecificData: { baseUrl: AZURE_ORIGIN } },
  "vertex-deepseek-ocr": { apiKey: "vertex-selected-token", providerSpecificData: { project: "forest-gate-1" } },
};

beforeEach(() => {
  vi.clearAllMocks(); clearLiveModelLimitsCache();
  m.rows.clear(); m.settings = {};
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-13-"));
  process.env.DATA_DIR = m.dir;
  for (const [provider, row] of Object.entries(rows)) for (const suffix of ["selected", "other"]) {
    const id = `${provider}-${suffix}`;
    m.rows.set(id, { id, connectionId: id, provider, isActive: true, authType: "apikey", ...structuredClone(row) });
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

const refusedLocally = async (response, status = 400) => {
  expect(response.status).toBe(status);
  expect(response.headers.get(ACCEPTED)).toBeNull();
  expect(calls).toEqual([]);
  expect(usage()).toEqual([]);
};

describe("registry identity", () => {
  it("marks accepted work with the header every combo and fallback stop honors", () => {
    expect(ACCEPTED).toBe(ACCEPTED_JOB_HEADER);
  });

  it("adds the ocr kind and rows to mistral and keeps every existing kind and model", () => {
    expect(mistral.serviceKinds).toEqual(["llm", "imageToText", "embedding", "stt", "ocr"]);
    expect(mistral.models.filter((row) => row.kind === "ocr")).toEqual(MISTRAL_OCR_MODELS.map(({ id, name }) => ({ id, name, kind: "ocr" })));
    expect(mistral.models.map((row) => row.id)).toEqual(expect.arrayContaining(["mistral-large-latest", "codestral-latest", "mistral-embed", ...MISTRAL_STT_MODELS.map((row) => row.id)]));
    expect(mistral.transport.baseUrl).toBe("https://api.mistral.ai/v1/chat/completions");
    expect(mistral.ocrConfig).toBeUndefined();
  });

  it("registers azure-document-intelligence as a new OCR-only API-key provider", () => {
    expect(azure).toMatchObject({ id: "azure-document-intelligence", alias: "azure-document-intelligence", category: "apikey", authType: "apikey", transport: null, hasProviderSpecificData: true });
    expect(azure.serviceKinds).toEqual(["ocr"]);
    expect(azure.models).toEqual(AZURE_DI_MODELS.map(({ id, name }) => ({ id, name, kind: "ocr" })));
  });

  it("registers vertex-deepseek-ocr as a new OCR-only provider with no built-in model", () => {
    expect(vertex).toMatchObject({ id: "vertex-deepseek-ocr", alias: "vertex-deepseek-ocr", category: "apikey", authType: "apikey", transport: null, hasProviderSpecificData: true });
    expect(vertex.serviceKinds).toEqual(["ocr"]);
    expect(vertex.models).toEqual([]);
  });

  it("dispatches exactly the three OCR providers and keeps ocr rows off chat", () => {
    expect(OCR_PROVIDER_IDS).toEqual(["mistral", "azure-document-intelligence", "vertex-deepseek-ocr"]);
    expect(modelKind({ id: "mistral-ocr-latest", kind: "ocr" })).toBe("ocr");
    expect(isNativeOnlyModel("mistral", "mistral-ocr-latest")).toBe(true);
    expect(isNativeOnlyModel("mistral", "mistral-large-latest")).toBe(false);
    expect(OCR_TIMEOUT_MS).toBe(300_000);
  });
});

describe("POST /v1/ocr contract", () => {
  it("answers CORS preflight", async () => {
    const response = await ocrOptions(new Request("http://localhost/v1/ocr", { method: "OPTIONS" }));
    expect(response.headers.get("access-control-allow-methods")).toContain("POST");
  });

  it.each([
    ["invalid JSON", "{", 400],
    ["a non-object body", "[]", 400],
    ["a missing model", { document: { type: "document_url", document_url: DOC } }, 400],
    ["a missing document", { model: "mistral/mistral-ocr-latest" }, 400],
    ["a provider without OCR", { model: "openai/gpt-4o", document: { type: "document_url", document_url: DOC } }, 400],
    ["a mistral chat model", { model: "mistral/mistral-large-latest", document: { type: "document_url", document_url: DOC } }, 400],
  ])("refuses %s before any provider call", async (_name, body, status) => {
    await refusedLocally(await post(body), status);
  });

  it("refuses a body over the inline-document cap with 413", async () => {
    const big = "A".repeat(Math.ceil(52_428_800 / 3) * 4 + 128 * 1024);
    await refusedLocally(await post({ model: "mistral/mistral-ocr-latest", document: { type: "document_url", document_url: `data:application/pdf;base64,${big}` } }), 413);
  });
});

describe("mistral OCR", () => {
  const body = (extra = {}) => ({ model: "mistral/mistral-ocr-latest", document: { type: "document_url", document_url: DOC }, ...extra });

  it("sends one Bearer request to api.mistral.ai and returns normalized pages with one receipt", async () => {
    steps.push(() => json({ model: "mistral-ocr-4-1", pages: [{ index: 1, markdown: "# two", images: [] }, { index: 0, markdown: "# one" }], usage_info: { pages_processed: 2, doc_size_bytes: 10 } }));
    const response = await post(body({ pages: [0, 1] }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ model: "mistral-ocr-4-1", pages: [{ index: 0, markdown: "# one" }, { index: 1, markdown: "# two" }], usage_info: { pages_processed: 2, doc_size_bytes: 10 } });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(MISTRAL);
    expect(calls[0].init.redirect).toBe("manual");
    expect(header(calls[0].init, "authorization")).toBe("Bearer mistral-selected");
    expect(JSON.parse(calls[0].init.body)).toEqual({ model: "mistral-ocr-latest", document: { type: "document_url", document_url: DOC }, pages: [0, 1] });
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: "mistral", model: "mistral-ocr-latest", connectionId: "mistral-selected", modality: "ocr", endpoint: "/v1/ocr" });
    expect(usage()[0].costSource).not.toBe("accepted-job");
  });

  it.each([401, 429])("returns an upstream refusal %s without quoting it, charging or replaying", async (status) => {
    steps.push(() => json({ message: "echo mistral-selected" }, status, status === 429 ? { "retry-after": "30" } : {}));
    const response = await post(body());
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain("mistral-selected");
    expect(response.headers.get(ACCEPTED)).toBeNull();
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
    expect(auth.markAccountUnavailable.mock.calls.every((args) => args[0] === "mistral-selected")).toBe(true);
  });

  it("records an uncertain 5xx submit once and never replays it", async () => {
    steps.push(() => json({ message: "echo mistral-selected" }, 500));
    const response = await post(body());
    expect(response.status).toBe(502);
    expect(response.headers.get(ACCEPTED)).toBe("1");
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ costSource: "accepted-job", provider: "mistral", connectionId: "mistral-selected", modality: "ocr" });
  });

  it("bounds a stuck submit with the deadline and records the uncertain outcome once", async () => {
    steps.push(hang);
    const response = await post(body());
    expect(response.status).toBe(504);
    expect(response.headers.get(ACCEPTED)).toBe("1");
    expect(calls[0].init.signal.aborted).toBe(true);
    expect(usage()).toHaveLength(1);
  });

  it("stops on caller cancellation after the submit without replay", async () => {
    const controller = new AbortController();
    steps.push((url, init) => {
      setTimeout(() => controller.abort(), 5);
      return hang(url, init);
    });
    const response = await post(body(), { signal: controller.signal });
    expect(response.status).toBe(499);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ table_format: "html" }],
    [{ include_image_base64: true }],
    [{ model: "mistral/mistral-ocr-2505" }],
    [{ document: { type: "document_url", document_url: "http://docs.example.com/a.pdf" } }],
    [{ document: { type: "document_url", document_url: "https://127.0.0.1/a.pdf" } }],
  ])("refuses unsupported or unsafe input %j before sending", async (extra) => {
    await refusedLocally(await post(body(extra)));
  });
});

describe("azure-document-intelligence OCR", () => {
  const body = (extra = {}) => ({ model: "azure-document-intelligence/prebuilt-read", document: { type: "image_url", image_url: PNG }, ...extra });

  it("submits to the connection's own endpoint, polls the same origin and returns one page", async () => {
    steps.push(
      () => new Response(null, { status: 202, headers: { "operation-location": `${AZURE_RESULT}?api-version=2024-11-30` } }),
      () => json({ status: "running" }),
      () => json({ status: "succeeded", analyzeResult: { content: "# Scroll", pages: [{}, {}] } }),
    );
    const response = await post(body());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ model: "prebuilt-read", pages: [{ index: 0, markdown: "# Scroll" }], usage_info: { pages_processed: 2 } });
    expect(calls.map((call) => call.url)).toEqual([AZURE_ANALYZE, `${AZURE_RESULT}?api-version=2024-11-30`, `${AZURE_RESULT}?api-version=2024-11-30`]);
    expect(JSON.parse(calls[0].init.body)).toEqual({ base64Source: Buffer.from("png-bytes").toString("base64") });
    for (const call of calls) {
      expect(header(call.init, "ocp-apim-subscription-key")).toBe("azure-selected");
      expect(header(call.init, "authorization")).toBeNull();
      expect(call.init.redirect).toBe("manual");
    }
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: "azure-document-intelligence", model: "prebuilt-read", connectionId: "azure-document-intelligence-selected", modality: "ocr", nativeUnits: { pages: 2 } });
  });

  it("returns an upstream 403 without quoting it or charging", async () => {
    steps.push(() => json({ error: { message: "echo azure-selected" } }, 403));
    const response = await post(body());
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain("azure-selected");
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
  });

  it("records a failed analysis as an accepted job, once", async () => {
    steps.push(
      () => new Response(null, { status: 202, headers: { "operation-location": AZURE_RESULT } }),
      () => json({ status: "failed" }),
    );
    const response = await post(body());
    expect(response.status).toBe(502);
    expect(response.headers.get(ACCEPTED)).toBe("1");
    expect(calls).toHaveLength(2);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ costSource: "accepted-job", provider: "azure-document-intelligence" });
  });

  it("refuses a status URL off the endpoint's origin without polling it", async () => {
    steps.push(() => new Response(null, { status: 202, headers: { "operation-location": "https://attacker.example/documentintelligence/documentModels/prebuilt-read/analyzeResults/op-1" } }));
    const response = await post(body());
    expect(response.status).toBe(502);
    expect(response.headers.get(ACCEPTED)).toBe("1");
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["an endpoint outside Azure", { baseUrl: "https://attacker.example" }],
    ["an endpoint with a path", { baseUrl: `${AZURE_ORIGIN}/formrecognizer` }],
    ["no endpoint", {}],
  ])("refuses %s before the key is sent", async (_name, psd) => {
    m.rows.get("azure-document-intelligence-selected").providerSpecificData = psd;
    await refusedLocally(await post(body()));
  });

  it.each([
    [{ document: { type: "image_url", image_url: WEBP } }],
    [{ model: "azure-document-intelligence/prebuilt-layout" }],
    [{ pages: "1-2" }],
  ])("refuses unsupported input %j before sending", async (extra) => {
    await refusedLocally(await post(body(extra)));
  });
});

describe("vertex-deepseek-ocr OCR", () => {
  const body = (extra = {}) => ({ model: "vertex-deepseek-ocr/deepseek-ai/deepseek-ocr-deployed", document: { type: "document_url", document_url: DOC }, ...extra });

  it("sends one Bearer chat-completions request to the project endpoint and returns the markdown page", async () => {
    steps.push(() => json({ model: "deepseek-ocr", choices: [{ message: { content: "# Gate" } }], usage: { prompt_tokens: 5 } }));
    const response = await post(body());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ model: "deepseek-ocr", pages: [{ index: 0, markdown: "# Gate" }] });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(VERTEX);
    expect(header(calls[0].init, "authorization")).toBe("Bearer vertex-selected-token");
    expect(JSON.parse(calls[0].init.body)).toEqual({
      model: "deepseek-ai/deepseek-ocr-deployed",
      messages: [{ role: "user", content: [{ type: "image_url", image_url: DOC }] }],
    });
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: "vertex-deepseek-ocr", connectionId: "vertex-deepseek-ocr-selected", modality: "ocr" });
  });

  it("returns an upstream 429 without quoting it or charging", async () => {
    steps.push(() => json({ error: "echo vertex-selected-token" }, 429, { "retry-after": "5" }));
    const response = await post(body());
    expect(response.status).toBe(429);
    expect(await response.text()).not.toContain("vertex-selected-token");
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
  });

  it("records an answer without content as an accepted job, once", async () => {
    steps.push(() => json({ choices: [] }));
    const response = await post(body());
    expect(response.status).toBe(502);
    expect(response.headers.get(ACCEPTED)).toBe("1");
    expect(usage()).toHaveLength(1);
  });

  it.each([
    ["the retired managed model", { model: "vertex-deepseek-ocr/deepseek-ocr-maas" }, null],
    ["an inline PDF", { document: { type: "document_url", document_url: "data:application/pdf;base64,JVBERi0=" } }, null],
    ["extra fields", { temperature: 0 }, null],
    ["a configured base URL", {}, { project: "forest-gate-1", baseUrl: "https://attacker.example" }],
    ["a project id with URL syntax", {}, { project: "../../evil" }],
  ])("refuses %s before anything is sent", async (_name, extra, psd) => {
    if (psd) m.rows.get("vertex-deepseek-ocr-selected").providerSpecificData = psd;
    await refusedLocally(await post(body(extra)));
  });
});

describe("OCR core", () => {
  it("refuses a provider without OCR locally", async () => {
    const result = await handleOcrCore({ provider: "openai", model: "gpt-4o", body: {}, credentials: {} });
    expect(result).toMatchObject({ success: false, status: 400, local: true });
    expect(calls).toEqual([]);
  });

  it("passes the caller's signal through: an already-aborted request sends nothing", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await handleOcrCore({
      provider: "mistral", model: "mistral-ocr-latest", body: { document: { type: "document_url", document_url: DOC } },
      credentials: { apiKey: "k" }, signal: controller.signal,
    });
    expect(result).toMatchObject({ success: false, status: 499, local: true });
    expect(calls).toEqual([]);
  });
});
