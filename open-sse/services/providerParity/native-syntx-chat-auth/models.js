// SYNTX chat model catalog, staged and not registered (#1234, #2034).
// Port of OmniRoute c71f0065 open-sse/services/syntxModels.ts: the seed
// fallback list, prefix stripping, `ai_name` inference and the live
// `GET /api/v1/llm/models?enabled_only=true&lang=en` discovery parser.
// Fork deviation: the discovery cache is keyed by a SHA-256 of the account
// token (the source used the token's last 16 characters) and held per
// catalog instance, so two accounts never share a model list.
// Server-only (node:crypto). The seed and registry rows live in
// ./modelCatalog.js, which browser-reachable code imports instead.
import { createHash } from "node:crypto";
import { isNumber, isRecord, isString } from "../../../../src/shared/utils/typeChecks.js";
import { SYNTX_API_BASE, SYNTX_MODELS_TTL_MS, SYNTX_PROVIDER_ALIAS, SYNTX_PROVIDER_ID } from "./config.js";
import { SYNTX_FALLBACK_MODELS, SYNTX_REGISTRY_MODELS } from "./modelCatalog.js";

export const SYNTX_MODELS_URL = `${SYNTX_API_BASE}/api/v1/llm/models?enabled_only=true&lang=en`;
export const SYNTX_DEFAULT_MODEL = "gpt-5-nano-2025-08-07";
export { SYNTX_FALLBACK_MODELS, SYNTX_REGISTRY_MODELS };

const FALLBACK_BY_ID = new Map(SYNTX_FALLBACK_MODELS.map((model) => [model.id, model]));

/** Source stripSyntxModelPrefix: `syntx/` and `stx/` prefixes; empty -> default model. */
export function stripSyntxModelPrefix(model) {
  const raw = (isString(model) ? model : "").trim();
  if (raw.startsWith(`${SYNTX_PROVIDER_ID}/`)) return raw.slice(SYNTX_PROVIDER_ID.length + 1) || SYNTX_DEFAULT_MODEL;
  if (raw.startsWith(`${SYNTX_PROVIDER_ALIAS}/`)) return raw.slice(SYNTX_PROVIDER_ALIAS.length + 1) || SYNTX_DEFAULT_MODEL;
  return raw || SYNTX_DEFAULT_MODEL;
}

/** Source mapSyntxModel: `auto` / `default` -> the default model; other ids pass through. */
export function mapSyntxModel(model) {
  const stripped = stripSyntxModelPrefix(model);
  if (!stripped || stripped === "auto" || stripped === "default") return SYNTX_DEFAULT_MODEL;
  return stripped;
}

/** Source inferSyntxAiName: the `?ai_name=` query of POST /api/v1/llm/generate. */
export function inferSyntxAiName(modelId, catalog) {
  const bare = stripSyntxModelPrefix(modelId);
  const id = bare.toLowerCase();
  const hit = catalog?.get?.(bare) || FALLBACK_BY_ID.get(bare);
  if (hit?.aiName) return hit.aiName;
  if (id.startsWith("claude")) return "claude";
  if (id.startsWith("gemini")) return "gemini";
  if (id.startsWith("qwen")) return "qwen";
  if (id.startsWith("deepseek")) return "deepseek";
  if (id.startsWith("grok")) return "grok";
  if (id.startsWith("glm") || id.startsWith("zai")) return "zai";
  if (id === "sonar" || id.includes("perplexity") || id.startsWith("pplx")) return "perplexity";
  return "chatgpt";
}

const stringField = (rec, key) => (isString(rec[key]) ? rec[key].trim() : "");

function parseOneChatModel(row, seen) {
  if (!isRecord(row)) return null;
  const id = stringField(row, "id");
  if (!id || seen.has(id)) return null;
  seen.add(id);
  const caps = isRecord(row.capabilities) ? row.capabilities : {};
  return {
    id,
    name: stringField(row, "label") || id,
    aiName: stringField(row, "ai_name") || inferSyntxAiName(id),
    vision: caps.images === true,
    thinking: caps.thinking === true,
    contextLength: isNumber(row.context_window) ? row.context_window : undefined,
    maxOutputTokens: isNumber(row.default_max_tokens) ? row.default_max_tokens : undefined,
  };
}

/** Source parseSyntxModelsCatalog: `{ models: [...] }` or a bare array. */
export function parseSyntxModelsCatalog(json) {
  const rows = isRecord(json) && Array.isArray(json.models) ? json.models : Array.isArray(json) ? json : [];
  const seen = new Set();
  const models = [];
  for (const row of rows) {
    const model = parseOneChatModel(row, seen);
    if (model) models.push(model);
  }
  return models;
}

const accountKey = (token) => createHash("sha256").update(`syntx-models\0${token}`).digest("hex");

/**
 * Source discoverSyntxModels / getSyntxCatalogMap with a per-instance,
 * account-keyed cache. `request(url, init)` is the caller's bounded fetch;
 * it receives the account's Bearer headers and must not follow redirects.
 */
export function createSyntxModelCatalog({ ttlMs = SYNTX_MODELS_TTL_MS, now = Date.now } = {}) {
  const cache = new Map();
  async function discover({ token, request, headers }) {
    const response = await request(SYNTX_MODELS_URL, { method: "GET", headers });
    if (!response.ok) {
      const error = new Error(`SYNTX models HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    const models = parseSyntxModelsCatalog(await response.json());
    if (models.length === 0) throw new Error("SYNTX models catalog was empty");
    cache.set(accountKey(token), { models, byId: new Map(models.map((model) => [model.id, model])), ts: now() });
    return models;
  }
  async function catalogMap(options) {
    const cached = cache.get(accountKey(options.token));
    if (cached && now() - cached.ts < ttlMs) return cached.byId;
    try {
      const models = await discover(options);
      return new Map(models.map((model) => [model.id, model]));
    } catch {
      return new Map(SYNTX_FALLBACK_MODELS.map((model) => [model.id, { ...model }]));
    }
  }
  return { discover, catalogMap, clear: () => cache.clear() };
}
