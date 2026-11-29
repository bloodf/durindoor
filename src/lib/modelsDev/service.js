import REGISTRY from "open-sse/providers/registry/index.js";
import { proxyAwareFetch } from "open-sse/utils/proxyFetch.js";
import { readBoundedResponseText } from "open-sse/utils/error.js";
import { getSettings } from "../db/repos/settingsRepo.js";
import { getProviderNodes } from "../db/repos/nodesRepo.js";
import { getAdapter } from "../db/driver.js";
import { writeImportedModelMetadata } from "../db/repos/modelCapabilityOverridesRepo.js";
import { writeImportedPricing, invalidatePricingCache } from "../db/repos/pricingRepo.js";
import { isRecord, isString } from "../../shared/utils/typeChecks.js";
import { normalizeProviderModels } from "./index.js";

const SOURCE = "https://models.dev/api.json";
const TTL = 24 * 60 * 60 * 1000;
const MAX_BYTES = 16 * 1024 * 1024;
let snapshot = null;
let pending = null;

export function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

export function validId(value, max = 512) {
  return isString(value) && value.trim() === value && value.length > 0 && value.length <= max &&
    !/[|\u0000-\u001f]/.test(value) && !["__proto__", "constructor", "prototype"].includes(value);
}

/** Fixed source, server settings only. A configured proxy must never fall back. */
async function download() {
  const settings = await getSettings();
  const enabled = settings.outboundProxyEnabled === true;
  const proxyOptions = { connectionProxyEnabled: enabled, connectionProxyUrl: settings.outboundProxyUrl || "",
    connectionNoProxy: "", strictProxy: enabled, disableEnvProxy: true };
  if (enabled && !proxyOptions.connectionProxyUrl) throw invalid("Configured proxy unavailable", 502);
  const response = await proxyAwareFetch(SOURCE, { redirect: "manual", headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(5000) }, proxyOptions);
  if (!response.ok || response.redirected || response.status >= 300 || (response.url && response.url !== SOURCE)) {
    await response.body?.cancel();
    throw invalid("Catalog fetch failed", 502);
  }
  const length = Number(response.headers.get("content-length"));
  if (length > MAX_BYTES) { await response.body?.cancel(); throw invalid("Catalog too large", 502); }
  const text = await readBoundedResponseText(response, { maxBytes: MAX_BYTES, timeoutMs: 5000 });
  const catalog = JSON.parse(text);
  if (!isRecord(catalog) || !Object.keys(catalog).length || Object.keys(catalog).length > 1000) throw invalid("Invalid catalog", 502);
  let count = 0;
  for (const [provider, entry] of Object.entries(catalog)) {
    if (!validId(provider, 256) || !isRecord(entry) || !isRecord(entry.models)) throw invalid("Invalid catalog provider", 502);
    for (const [id, model] of Object.entries(entry.models)) {
      if (++count > 100000 || !validId(id) || !isRecord(model) || (model.id !== undefined && !validId(model.id))) {
        throw invalid("Invalid catalog model", 502);
      }
      for (const field of ["cost", "limit", "modalities"]) {
        if (model[field] !== undefined && !isRecord(model[field])) throw invalid("Invalid catalog metadata", 502);
      }
      if (model.tool_call !== undefined && ![true, false].includes(model.tool_call)) throw invalid("Invalid tool support", 502);
      for (const field of ["input", "output", "cache_read", "cache_write"]) {
        const value = model.cost?.[field];
        if (value !== undefined && (!Number.isFinite(value) || value < 0)) throw invalid("Invalid catalog price", 502);
      }
      for (const field of ["context", "output"]) {
        const value = model.limit?.[field];
        if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) throw invalid("Invalid catalog limit", 502);
      }
      for (const field of ["input", "output"]) {
        const value = model.modalities?.[field];
        if (value !== undefined && (!Array.isArray(value) || value.some((item) => !isString(item)))) throw invalid("Invalid catalog modalities", 502);
      }
    }
  }
  return { catalog, fetchedAt: Date.now(), stale: false };
}

/** No startup download. Bounded process cache retains the last valid snapshot. */
export async function getCatalog({ forceRefresh = false } = {}) {
  if (!forceRefresh && snapshot && Date.now() - snapshot.fetchedAt < TTL) return snapshot;
  if (!pending) pending = download().then((fresh) => { snapshot = fresh; return fresh; }).finally(() => { pending = null; });
  try { return await pending; }
  catch {
    if (!forceRefresh && snapshot) return { ...snapshot, stale: true };
    throw invalid("Failed to refresh models.dev catalog", 502);
  }
}

export async function resolveTarget(provider) {
  if (!validId(provider, 256)) throw invalid("provider required");
  const registered = REGISTRY.find((row) => [row.id, row.alias, row.uiAlias, ...(row.aliases || [])].includes(provider));
  if (registered) return { id: registered.id, alias: registered.uiAlias || registered.alias || registered.id, source: registered.id, custom: false };
  const nodes = await getProviderNodes();
  const node = nodes.find((row) => row.id === provider || row.prefix === provider);
  if (!node || !["openai-compatible", "anthropic-compatible"].includes(node.type)) throw invalid("Unknown provider");
  return { id: node.id, alias: node.id, source: node.type === "anthropic-compatible" ? "anthropic" : "openai", custom: true };
}

export async function getProviderModels(provider) {
  const keys = Array.isArray(provider) ? provider : [provider];
  let target = null;
  for (const key of keys) {
    try { target = await resolveTarget(key); break; }
    catch (error) { if (error.status !== 400) throw error; }
  }
  if (!target) throw invalid("Unknown provider");
  const { catalog, fetchedAt, stale } = await getCatalog();
  const normalized = normalizeProviderModels(catalog, [target.source, target.alias]);
  if (!normalized.modelsDevId) throw invalid("Provider unavailable on models.dev", 404);
  return { ...normalized, fetchedAt, stale, provider: target.alias, target };
}

/** Selection is mandatory. Metadata import never creates a custom-model row. */
export async function importModels(body) {
  if (!isRecord(body) || Object.keys(body).some((key) => !["provider", "ids", "targets"].includes(key))) throw invalid("Invalid import body");
  if (!validId(body.provider, 256)) throw invalid("provider required");
  if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 500 || body.ids.some((id) => !validId(id))) throw invalid("ids must select 1 to 500 models");
  const targets = body.targets ?? ["pricing", "caps"];
  if (!Array.isArray(targets) || !targets.length || targets.some((key) => !["pricing", "caps"].includes(key))) throw invalid("Invalid targets");
  const result = await getProviderModels(body.provider);
  const ids = [...new Set(body.ids)];
  if (ids.some((id) => !Object.hasOwn(result.models, id))) throw invalid("Unknown selected model");
  const models = ids.map((id) => result.models[id]);
  const db = await getAdapter();
  db.transaction(() => {
    if (targets.includes("caps")) for (const model of models) {
      writeImportedModelMetadata(db, result.target.id, model.id, { caps: model.caps,
        source: SOURCE, name: model.name, family: model.family, releaseDate: model.releaseDate,
        lastUpdated: model.lastUpdated, fetchedAt: result.fetchedAt });
    }
    if (targets.includes("pricing")) writeImportedPricing(db, result.provider, models);
  });
  invalidatePricingCache();
  const response = { success: true, provider: result.provider, modelsDevId: result.modelsDevId, fetchedAt: result.fetchedAt, stale: result.stale };
  if (targets.includes("caps")) response.caps = { imported: ids.length };
  if (targets.includes("pricing")) response.pricing = { imported: models.filter((model) => model.pricing).length };
  return response;
}

/** Bound incoming JSON before parsing; shared reader cancels oversized streams. */
export async function readImportBody(request) {
  const text = await readBoundedResponseText(request, { maxBytes: 300000, timeoutMs: 5000 });
  if (!text) throw invalid("Invalid or oversized body", 413);
  return JSON.parse(text);
}
