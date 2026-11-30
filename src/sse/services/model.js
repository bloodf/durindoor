import { getImportedModelMetadata } from "@/lib/db/repos/modelCapabilityOverridesRepo.js";
import { createModelVisibilityLookup, getRequestVisibilitySnapshot } from "./hiddenModelLookup.js";
import { filterCombosOnlyCandidates } from "open-sse/services/autoCombo/combosOnlyFilter.js";
import { stripRecognizedContextSuffix } from "open-sse/services/contextSuffix.js";
import { capabilitiesFromServiceKind, enforceCursorCapabilities, getCapabilitiesForModel } from "open-sse/providers/capabilities.js";
import { extractApiCapabilities } from "open-sse/services/modelMetadata.js";
import { getOpenRouterModelCapabilities } from "open-sse/services/catalogs/openrouterCatalog.js";
import { effectiveSyncedModels, isModelAutoSyncEnabled, materializeSyncedModel } from "@/lib/modelAutoSync/catalog.js";
import { getThinkingLevelsFromCapabilities } from "open-sse/providers/thinkingLevels.js";
import { getSharedModelMetadata } from "@/lib/modelAutoSync/sharedMetadata.js";
import { isDevinBinAvailable } from "open-sse/executors/devin-acp-stdio.js";

import { parseSuffix } from "open-sse/translator/concerns/thinkingSuffix.js";
import { PROVIDER_ID_TO_ALIAS } from "open-sse/config/providerModels.js";
import { isObject, isString } from "../../shared/utils/typeChecks.js";
import { isCustomProviderId } from "../../shared/utils/providerPrefix.js";

export function resolveCustomCapabilities(provider, model, requestPrefix, customModels, inheritedCaps = null, kind = "llm") {
  if (!Array.isArray(customModels) || !model) return null;
  // Provider-scoped: a custom model id that ends in a tier-shaped suffix keeps
  // that suffix on providers without tier support, so the row is matched by the
  // id the operator stored.
  const { cleanModel } = parseSuffix(model, provider);
  const cleanModelId = String(cleanModel).replace(/^\//, "");
  const registeredProvider = REGISTRY.find((entry) => entry.id === provider || entry.alias === provider || entry.uiAlias === provider || entry.aliases?.includes(provider));
  const canonicalAlias = registeredProvider?.alias || PROVIDER_ID_TO_ALIAS[provider] || provider;
  const registeredModel = registeredProvider?.models?.find((entry) =>
    (entry.id === cleanModelId || entry.aliases?.includes(cleanModelId)) &&
    (entry.kind || entry.type || "llm") === kind
  );
  // A caller-supplied prefix cannot borrow another registered provider's row.
  const prefixProvider = REGISTRY.find((entry) => entry.id === requestPrefix || entry.alias === requestPrefix || entry.uiAlias === requestPrefix || entry.aliases?.includes(requestPrefix));
  const scopedPrefix = (!registeredProvider && !prefixProvider || prefixProvider === registeredProvider) ? requestPrefix : null;
  for (const m of customModels) {
    if (!m?.id || !m.providerAlias) continue;
    // Duplicate ids across endpoint kinds must not overlay each other's flags.
    if ((m.kind || m.type || "llm") !== kind) continue;
    const storedId = String(m.id).replace(/^\//, "");
    if (storedId !== cleanModelId && storedId !== registeredModel?.id) continue;
    const alias = m.providerAlias;
    if (alias === provider || alias === scopedPrefix || alias === canonicalAlias || alias === registeredProvider?.id) {
      const staticCaps = inheritedCaps || materializeRequestModel(provider, { id: cleanModelId, kind }).capabilities;
      const caps = m.capabilities;
      const hasCaps = caps && isObject(caps) && !Array.isArray(caps) && Object.keys(caps).length > 0;
      const merged = enforceCursorCapabilities(provider, hasCaps ? { ...staticCaps, ...caps } : { ...staticCaps });
      // Only persisted operator keys override inherited/live metadata.
      // The resolved capacities themselves remain usable without this marker.
      Object.defineProperty(merged, "customKeys", {
        value: new Set(hasCaps ? Object.keys(caps) : []),
        enumerable: false
      });
      return merged;
    }
  }
  return null;
}

async function readOptionalMetadata(read, fallback) {
  try {
    return await read();
  } catch {
    return fallback;
  }
}

/**
 * One cache-only snapshot per request/list, never provider discovery. Each
 * optional source fails independently so a custom-row DB failure cannot erase
 * usable synced/shared metadata (or vice versa). Single-model reads are scoped.
 */
export async function loadModelMetadataSnapshot(provider = null) {
  const registered = provider && REGISTRY.find((entry) => entry.id === provider || entry.alias === provider || entry.uiAlias === provider || entry.aliases?.includes(provider));
  const providerId = registered?.id || provider;
  const [customModels, catalogs, sharedMetadata] = await Promise.all([
    readOptionalMetadata(() => getCustomModels(), []),
    provider && !registered ? null : readOptionalMetadata(
      () => provider ? getSyncedModelCatalog(providerId) : getSyncedModelCatalogs(), null
    ),
    provider && !registered ? null : readOptionalMetadata(() => getSharedModelMetadata(), null),
  ]);
  return {
    customModels: Array.isArray(customModels) ? customModels : [],
    syncedCatalogs: provider ? { [providerId]: catalogs } : catalogs || {},
    sharedMetadata,
    importedMetadata: await readOptionalMetadata(() => getImportedModelMetadata(), {}),
  };
}

/**
 * Share the catalog's curated/shared/live precedence with requests and info.
 * Only actual operator keys receive the non-enumerable customKeys marker;
 * missing limits overwrite the runtime floor rather than publishing it.
 */
export function materializeRequestModel(provider, model, requestPrefix = null, snapshot = {}) {
  const enriched = materializeSyncedModel(provider, model, snapshot.sharedMetadata);
  const kind = model.kind || model.type || enriched.kind;
  // A single wire id can exist on both chat and media endpoints. If the
  // catalog selected its chat sibling, keep only the selected service semantics
  // and this row's live declarations, never the sibling's chat token limits.
  const kindCaps = enriched.kind !== kind ? capabilitiesFromServiceKind(kind) : null;
  const caps = {
    ...getCapabilitiesForModel(provider, model.id),
    ...enriched.capabilities,
    contextWindow: enriched.capabilities.contextWindow,
    maxOutput: enriched.capabilities.maxOutput,
    maxInput: enriched.capabilities.maxInput,
    defaultOutput: enriched.capabilities.defaultOutput,
    ...(kindCaps ? { ...kindCaps, maxInput: undefined, defaultOutput: undefined,
      ...extractApiCapabilities(model.discoveredCapabilities || model.capabilities) } : null),
  };
  const imported = kind === "llm" ? snapshot.importedMetadata?.[provider]?.[model.id]?.caps : null;
  if (imported) Object.assign(caps, imported);
  const custom = resolveCustomCapabilities(provider, model.id, requestPrefix, snapshot.customModels, caps, kind);
  if (imported && custom) for (const key of Object.keys(imported)) custom.customKeys.add(key);
  if (!custom) Object.defineProperty(caps, "customKeys", { value: new Set(Object.keys(imported || {})), enumerable: false });
  return { ...enriched, kind, capabilities: enforceCursorCapabilities(provider, custom || caps) };
}

// Cache-only metadata is enrichment, not a new model-access/routability check.
export async function loadCustomCapabilities(provider, model, requestPrefix) {
  if (!isString(model) || !model) return null;
  const { cleanModel } = parseSuffix(model, provider);
  const modelId = String(cleanModel).replace(/^\//, "");
  const registered = REGISTRY.find((entry) => entry.id === provider || entry.alias === provider || entry.uiAlias === provider || entry.aliases?.includes(provider));
  const providerId = registered?.id || provider;
  const snapshot = await loadModelMetadataSnapshot(providerId);
  let custom = resolveCustomCapabilities(providerId, modelId, requestPrefix, snapshot.customModels);
  // Compatible nodes persist rows under their prefix, not the internal node id.
  if (!custom && provider && (provider.startsWith("openai-compatible") || provider.startsWith("anthropic-compatible") || provider.startsWith("systemone-compatible") || /^[0-9a-f-]{16,}$/i.test(provider))) {
    const nodes = await Promise.all(["openai-compatible", "anthropic-compatible", "systemone-compatible"].map(
      (type) => readOptionalMetadata(() => getProviderNodes({ type }), [])
    ));
    const node = nodes.flat().find((entry) => entry?.id === provider);
    if (node?.prefix && node.prefix !== requestPrefix) {
      custom = resolveCustomCapabilities(provider, modelId, node.prefix, snapshot.customModels);
    }
  }
  const effective = effectiveSyncedModels(snapshot.syncedCatalogs[providerId], registered?.models || []);
  const registryModel = registered?.models?.find((entry) =>
    (entry.id === modelId || entry.aliases?.includes(modelId)) &&
    (entry.kind || entry.type || "llm") === "llm"
  );
  const synced = effective?.find((entry) =>
    (entry.id === modelId || entry.id === registryModel?.id || entry.aliases?.includes(modelId)) &&
    (entry.kind || entry.type || "llm") === "llm"
  );
  const shared = snapshot.sharedMetadata?.providers?.[providerId];
  const hasShared = shared?.[modelId] || shared?.[registryModel?.id];
  const hasImported = snapshot.importedMetadata?.[providerId]?.[modelId];
  if (synced || (hasShared || hasImported) && (registryModel || custom)) {
    const inherited = materializeRequestModel(providerId, synced || { id: modelId, kind: "llm" }, requestPrefix, snapshot).capabilities;
    const keys = custom?.customKeys || new Set();
    const operator = Object.fromEntries([...keys].map((key) => [key, custom[key]]));
    const merged = { ...inherited, ...operator };
    Object.defineProperty(merged, "customKeys", { value: new Set(keys), enumerable: false });
    custom = merged;
  }
  return enforceCursorCapabilities(providerId, resolveOpenRouterCapabilities(providerId, modelId, custom));
}

/** Cached OpenRouter flags/limits participate without starting chat-path I/O. */
function resolveOpenRouterCapabilities(provider, model, custom) {
  if (provider !== "openrouter" || !isString(model)) return custom;
  const { cleanModel } = parseSuffix(model, provider);
  const live = getOpenRouterModelCapabilities(String(cleanModel));
  if (!live) return custom;
  const keys = custom?.customKeys instanceof Set ? custom.customKeys : new Set();
  const operator = Object.fromEntries([...keys].map((key) => [key, custom[key]]));
  const merged = {
    ...materializeRequestModel(provider, { id: String(cleanModel), kind: "llm", capabilities: live }).capabilities,
    ...operator,
  };
  Object.defineProperty(merged, "customKeys", { value: new Set(keys), enumerable: false });
  return merged;
}

// Re-export from open-sse with localDb integration
import { isFreeNoAuthProviderDisabled } from "@/sse/services/freeProviderGate.js";
import {
  getModelAliases,
  getCombos,
  getComboForModel,
  getProviderNodes,
  getProviderConnections,
  getCustomModels,
  getSyncedModelCatalog,
  getSyncedModelCatalogs,
  getSettings } from
"@/lib/localDb";
import { parseModel as parseModelCore, normalizeModelReference, resolveModelAliasFromMap, getModelInfoCore, stripRedundantNodePrefix, resolveProviderModelAlias } from "open-sse/services/model.js";
import { filterPaidModels } from "open-sse/providers/pricing.js";
import { filterExposedModels } from "@/shared/utils/modelExposureList.js";
import { isAutoComboId, familyOfAutoId, resolveAutoCombo } from "open-sse/services/autoComboResolver.js";
import { applyNoAuthAutoComboGate } from "open-sse/services/combo.js";
import { NOAUTH_PROVIDERS } from "open-sse/config/providers.js";
import REGISTRY from "open-sse/providers/registry/index.js";
import { PROVIDER_MODELS } from "open-sse/providers/index.js";
import { getDisabledModels } from "@/lib/disabledModelsDb";

// Local provider alias overrides (HMR-friendly, applied on top of open-sse map)
const LOCAL_PROVIDER_ALIASES = {
  xmtp: "xiaomi-tokenplan",
  "xiaomi-tokenplan": "xiaomi-tokenplan"
};

const RESERVED_PROVIDER_PREFIXES = new Set(Object.keys(LOCAL_PROVIDER_ALIASES));
for (const entry of REGISTRY) {
  RESERVED_PROVIDER_PREFIXES.add(entry.id);
  if (entry.alias) RESERVED_PROVIDER_PREFIXES.add(entry.alias);
  if (entry.uiAlias) RESERVED_PROVIDER_PREFIXES.add(entry.uiAlias);
  for (const alias of entry.aliases || []) RESERVED_PROVIDER_PREFIXES.add(alias);
}

export function parseModel(modelStr) {
  const parsed = parseModelCore(modelStr);
  if (parsed?.providerAlias && LOCAL_PROVIDER_ALIASES[parsed.providerAlias]) {
    return { ...parsed, provider: LOCAL_PROVIDER_ALIASES[parsed.providerAlias] };
  }
  return parsed;
}

/**
 * Resolve model alias from localDb
 */
export async function resolveModelAlias(alias) {
  const aliases = await getModelAliases();
  return resolveModelAliasFromMap(alias, aliases);
}

const DOCUMENTED_BRACKET_MODEL = /^glm-5\.3\[1m\]$/i;

function registryHasModel(modelStr) {
  const parsed = parseModel(modelStr);
  if (!parsed.providerAlias || !parsed.model) return false;
  const registry = REGISTRY.find((entry) =>
    entry.id === parsed.provider || entry.alias === parsed.providerAlias ||
    entry.uiAlias === parsed.providerAlias || entry.aliases?.includes(parsed.providerAlias));
  if (!registry) return false;
  const requested = DOCUMENTED_BRACKET_MODEL.test(parsed.model)
    ? parsed.model.replace(/\[1m\]$/i, "")
    : parsed.model;
  return registry.models?.some((model) =>
    (model.id === requested && (requested === parsed.model || DOCUMENTED_BRACKET_MODEL.test(parsed.model))) ||
    model.aliases?.includes(parsed.model)) === true;
}

// Effort words a generated Claude variant ID may end in. `none`/`minimal` are
// excluded on purpose: `-none` reads as "no thinking" and is never an advertised
// Claude effort spelling, so it stays part of the opaque model ID.
const CLAUDE_EFFORT_ID_SUFFIX = /^(claude-.+)-(low|medium|high|xhigh|max)$/;
// Providers whose executors already read `-<effort>` model suffixes themselves.
const EXECUTOR_EFFORT_SUFFIX_PROVIDERS = new Set(["codex", "cursor"]);

/**
 * Port of OmniRoute #21347 (DurinDoor #2640): resolve `<claude-base>-<effort>`
 * against a provider's synced live catalog.
 *
 * `/v1/models` lists a synced Claude row with the `thinking_levels` it supports,
 * and clients spell a chosen level as a `-<effort>` model suffix. Without this
 * step the suffixed ID is sent upstream verbatim and the provider rejects an
 * unknown model. Every guard below must hold, otherwise the ID stays literal:
 * - auto-sync is on for the provider and its synced catalog lists the base row;
 * - nothing already owns the suffixed ID literally (synced row, registry row or
 *   alias, operator custom model), so real models such as `claude-opus-5-5-high`
 *   keep their own identity;
 * - the effort is one of the levels the catalog advertises for that base
 *   (provider capability restrictions apply through the same derivation);
 * - the provider does not already interpret effort suffixes in its executor.
 * The returned effort is a default only: chatCore applies it when the request
 * itself carries no thinking or reasoning setting (see `catalogEffortIntent`).
 *
 * @returns {Promise<{ model: string, resolvedThinkingEffort: string } | null>}
 */
export async function resolveSyncedClaudeEffortVariant(provider, model) {
  if (!isString(provider) || !isString(model) || EXECUTOR_EFFORT_SUFFIX_PROVIDERS.has(provider)) return null;
  const match = model.match(CLAUDE_EFFORT_ID_SUFFIX);
  if (!match) return null;
  const [, baseId, effort] = match;
  const registered = REGISTRY.find((entry) => entry.id === provider);
  if (!registered) return null;
  if (registered.models?.some((row) => row.id === model || row.aliases?.includes(model))) return null;

  const settings = await getSettings().catch(() => null);
  if (!isModelAutoSyncEnabled(provider, settings)) return null;
  const snapshot = await loadModelMetadataSnapshot(provider);
  const synced = effectiveSyncedModels(snapshot.syncedCatalogs[provider], registered.models || []);
  if (!synced || synced.some((row) => row.id === model)) return null;
  const providerAliases = new Set([provider, registered.alias, registered.uiAlias, ...(registered.aliases || [])].filter(Boolean));
  if (snapshot.customModels.some((row) => row?.id === model && providerAliases.has(row.providerAlias))) return null;

  const base = synced.find((row) => row.id === baseId && (row.kind || row.type || "llm") === "llm");
  if (!base) return null;
  const caps = materializeRequestModel(provider, base, null, snapshot).capabilities;
  const levels = getThinkingLevelsFromCapabilities(caps, provider, baseId);
  return levels?.includes(effort) ? { model: baseId, resolvedThinkingEffort: effort } : null;
}

/** Build one request-scoped routability checker over one snapshot of DB sources. */
export function createRoutableModelIdChecker() {
  let sourcesPromise;
  const loadSources = () => sourcesPromise ||= Promise.all([
    getCombos(),
    getModelAliases(),
    getProviderNodes({ type: "openai-compatible" }),
    getProviderNodes({ type: "anthropic-compatible" }),
    getProviderNodes({ type: "systemone-compatible" }),
    getCustomModels(),
  ]);

  return async (modelStr) => {
    if (!modelStr) return false;
    if (registryHasModel(modelStr)) return true;

    const [combos, aliases, openaiNodes, anthropicNodes, systemoneNodes, customModels] = await loadSources();
    if (combos.some((combo) => combo.name?.toLowerCase() === modelStr.toLowerCase())) return true;
    if (resolveModelAliasFromMap(modelStr, aliases)) return true;

    const parsed = parseModel(modelStr);
    if (!parsed.providerAlias || !parsed.model) return false;
    if ([...openaiNodes, ...anthropicNodes].some((node) =>
      node.id === parsed.providerAlias || node.prefix === parsed.providerAlias)) return true;
    const systemoneNode = systemoneNodes.find((node) => node.id === parsed.providerAlias || node.prefix === parsed.providerAlias);
    if (systemoneNode) {
      return customModels.some((model) =>
        (model.providerAlias === systemoneNode.prefix || model.providerAlias === systemoneNode.id) &&
        model.id === parsed.model && (model.kind || model.type) === "systemone");
    }
    return customModels.some((model) =>
      model.providerAlias === parsed.providerAlias && model.id === parsed.model);
  };
}

// A configured node prefix is public only when this request matched that
// prefix. A raw node id, a pin, or a prefix that is itself a node id is not.
function configuredPublicPrefix(node, requestedAlias) {
  const prefix = node?.prefix;
  if (!isString(prefix) || prefix !== requestedAlias || !prefix) return undefined;
  if (prefix === node.id || isCustomProviderId(prefix)) return undefined;
  if (prefix.includes("/") || prefix.includes("|fp|")) return undefined;
  return prefix;
}

function compatibleNodeResolution(node, model, requestedAlias, proven) {
  const prefix = configuredPublicPrefix(node, requestedAlias)
    || (proven?.provider === node.id && proven.publicProvider === node.prefix
      ? configuredPublicPrefix(node, node.prefix)
      : undefined);
  return prefix
    ? { provider: node.id, model, publicProvider: prefix }
    : { provider: node.id, model };
}

/**
 * Get full model info (parse or resolve). Shared/media callers retain the
 * OpenAI passthrough for unknown bare names; inference explicitly rejects them.
 * Optional custom metadata may enrich resolution but its failure is not a
 * routing-store failure. Alias, combo, node and connection errors still throw.
 * @param {string} modelStr
 * @param {{ rejectUnknownBare?: boolean }} [options]
 */
export async function getModelInfo(modelStr, { rejectUnknownBare = false } = {}) {
  modelStr = normalizeModelReference(modelStr);
  let parsed = parseModel(modelStr);
  let provenPrefix;
  if (parsed.isAlias) {
    const combo = await getComboForModel(parsed.model);
    if (combo) return { provider: null, model: combo.name };
    let resolved = await getModelInfoCore(modelStr, getModelAliases, { rejectUnknownBare: true });
    if (resolved.errorType === "model_not_found") {
      // Only unresolved bare ids consult operator rows. Aliases and existing
      // prefix inference retain precedence; duplicate custom ids need a prefix.
      const rows = (await readOptionalMetadata(() => getCustomModels(), [])).filter((row) => row.id === modelStr);
      const targets = new Map();
      for (const row of rows) {
        const target = await getModelInfo(`${row.providerAlias}/${row.id}`);
        if (target?.provider) targets.set(`${target.provider}/${target.model}`, target);
      }
      if (targets.size > 1) return { provider: null, model: modelStr, errorType: "ambiguous_model" };
      if (targets.size === 1) resolved = targets.values().next().value;
      if (resolved.errorType === "model_not_found" && !rejectUnknownBare) {
        resolved = { provider: "openai", model: modelStr };
      }
    }
    if (!resolved.provider || !resolved.model) return resolved;
    // Only inferred, bare Claude identifiers may use an OAuth connection.
    if (resolved.provider === "anthropic" && /^claude-/.test(modelStr) &&
      resolved.model === modelStr && !modelStr.includes("/")) {
      const anthropic = await getProviderConnections({ provider: "anthropic", isActive: true });
      if (!anthropic?.length) {
        const claude = await getProviderConnections({ provider: "claude", isActive: true });
        if (claude?.some((connection) => connection.authType === "oauth")) {
          return { ...resolved, provider: "claude" };
        }
      }
    }
    if (isString(resolved.publicProvider)) {
      provenPrefix = { provider: resolved.provider, publicProvider: resolved.publicProvider };
    }
    parsed = parseModel(`${resolved.provider}/${resolved.model}`);
  }

  if (!parsed.isAlias) {
    // Provider-node prefixes are user-defined. They must not override built-in
    // provider ids/aliases such as `cf`, `cloudflare-ai`, `openai`, or `hf`.
    if (!RESERVED_PROVIDER_PREFIXES.has(parsed.providerAlias)) {
      // Custom nodes can be addressed by alias (node.prefix) OR by raw
      // internal node.id (e.g. a combo step `<connId>/<model>`). The id form
      // never split parsed.model on the node's prefix, so a naive
      // `owned_by`+id concat (`<connId>/<prefix>/<rawModelId>`) would 400
      // upstream double-namespaced. Port of OmniRoute #6890: match both
      // addressing forms and strip one redundant leading `<prefix>/`.
      const openaiNodes = await getProviderNodes({ type: "openai-compatible" });
      const matchedOpenAI = openaiNodes.find((node) => node.prefix === parsed.providerAlias || node.id === parsed.providerAlias);
      if (matchedOpenAI) {
        return compatibleNodeResolution(matchedOpenAI, stripRedundantNodePrefix(parsed.model, matchedOpenAI.prefix), parsed.providerAlias, provenPrefix);
      }

      const anthropicNodes = await getProviderNodes({ type: "anthropic-compatible" });
      const matchedAnthropic = anthropicNodes.find((node) => node.prefix === parsed.providerAlias || node.id === parsed.providerAlias);
      if (matchedAnthropic) {
        return compatibleNodeResolution(matchedAnthropic, stripRedundantNodePrefix(parsed.model, matchedAnthropic.prefix), parsed.providerAlias, provenPrefix);
      }

      const embeddingNodes = await getProviderNodes({ type: "custom-embedding" });
      const matchedEmbedding = embeddingNodes.find((node) => node.prefix === parsed.providerAlias);
      if (matchedEmbedding) {
        return compatibleNodeResolution(matchedEmbedding, parsed.model, parsed.providerAlias, provenPrefix);
      }

      const systemoneNodes = await getProviderNodes({ type: "systemone-compatible" });
      const matchedSystemone = systemoneNodes.find((node) => node.prefix === parsed.providerAlias || node.id === parsed.providerAlias);
      if (matchedSystemone) {
        const model = stripRedundantNodePrefix(parsed.model, matchedSystemone.prefix);
        const customModels = await getCustomModels();
        const registered = customModels.some((row) =>
          (row.providerAlias === matchedSystemone.prefix || row.providerAlias === matchedSystemone.id) &&
          row.id === model && (row.kind || row.type) === "systemone");
        return registered
          ? compatibleNodeResolution(matchedSystemone, model, parsed.providerAlias, provenPrefix)
          : { provider: null, model: null };
      }
    }
    const model = resolveProviderModelAlias(parsed.provider, parsed.model);
    const effortVariant = await resolveSyncedClaudeEffortVariant(parsed.provider, model);
    if (effortVariant) return { provider: parsed.provider, ...effortVariant };
    return { provider: parsed.provider, model };
  }

}

/**
 * Build the auto-combo catalog: the subset of PROVIDER_MODELS served by
 * currently-active provider connections. Auto-combo pools span whatever is
 * actually connected — never the full bundled registry (which lists every
 * provider we support, connected or not).
 *
 * Connection rows carry `provider` (registry id) + `isActive`. PROVIDER_MODELS
 * is keyed by registry alias/id. We map active connection provider ids through
 * the registry so ids and aliases both resolve, then intersect.
 *
 * @returns {Promise<Object>} PROVIDER_MODELS-shaped map { [alias]: Array<{id}> }
 */
export async function getAutoComboCatalog() {
  // DB errors propagate: a connection-store failure must not masquerade as an
  // empty auto-combo pool (which would fail a request the caller might have
  // served). Callers handle/report the error at their layer.
  const connections = (await getProviderConnections()) || [];
  // Registry id → alias used as PROVIDER_MODELS key.
  const idToKey = new Map();
  for (const entry of REGISTRY) {
    const key = entry.alias || entry.id;
    idToKey.set(entry.id, key);
    if (entry.alias) idToKey.set(entry.alias, key);
  }
  // Chat-eligible no-auth entries come from the canonical config (registry
  // derived — never a hardcoded provider list). Drop any disabled by the
  // free-provider enable toggle.
  const settings = await getSettings().catch(() => null);
  const noAuthEntries = Object.values(NOAUTH_PROVIDERS).filter(
    (entry) => !isFreeNoAuthProviderDisabled(entry.id, settings)
  );
  const getModels = (key) => PROVIDER_MODELS[key];
  const catalog = {};
  const inactiveKeys = new Set();
  for (const conn of connections) {
    if (!conn) continue;
    const key = idToKey.get(conn.provider) || conn.provider;
    const models = PROVIDER_MODELS[key];
    if (!Array.isArray(models) || models.length === 0) continue;
    if (conn.isActive === false) {
      // #6557: remember a fully-disabled provider so its default no-auth seat
      // is suppressed below; an active row for the same provider still wins
      // (seated by the active-row path later in this loop).
      inactiveKeys.add(key);
      continue;
    }
    if (!catalog[key]) catalog[key] = models;
  }
  // #6557 / OmniRoute #6889: no-auth providers enter the pool by DEFAULT
  // (zero-row synthetic seat); the gate drops only those explicitly disabled
  // via their own connection row's isActive=false. Active rows are already
  // seated in the loop above, so an enabled provider-account still wins.
  for (const key of applyNoAuthAutoComboGate({ idToKey, noAuthEntries, getModels, inactiveKeys })) {
    if (!catalog[key]) catalog[key] = PROVIDER_MODELS[key];
  }
  // Host readiness is advisory and must never change connection health. Direct
  // and saved-combo requests retain the executor's own diagnostic errors.
  for (const [id, agentic] of [["devin-cli", false], ["devin-cli-agentic", true]]) {
    const key = idToKey.get(id) || id;
    if (catalog[key] && !isDevinBinAvailable({ agentic })) delete catalog[key];
  }
  return catalog;
}


/**
 * Check if model is a combo and get models list.
 *
 * `auto/<family>` ids (F-2 auto-combo) resolve BEFORE the slash guard and DB
 * lookup: virtual combos materialized from the active-connections catalog. A
 * recognized auto id always returns an array (possibly empty) — never null — so
 * callers enter the combo path and fail fast on an empty pool rather than
 * falling through to a literal "auto" provider or a DB miss. `resolveAutoCombo`
 * is pure over the catalog (settings ignored), so the second argument stays the
 * F-4 boolean.
 *

 * When `hidePaidModels` is true (#6495 / F-4), paid members of a SAVED combo are
 * filtered out via pricing.js so chat/image/TTS combo routing honor the toggle.
 * The saved combo object is never mutated. Default `false` keeps ACL existence
 * checks (which must see the real combo) and any caller that did not load
 * settings a passthrough with NO settings DB read. Routing handlers already hold
 * `settings` and pass `settings.hidePaidModels === true`. Toggle off returns the
 * original array reference so identity-sensitive callers and the "off === full
 * list" contract hold.
 *
 * @param {string} modelStr
 * @param {boolean} [hidePaidModels=false]
 * @returns {Promise<string[]|null>} Array of models (empty for empty auto pool), or null if not a combo
 */
function buildDisabledComboMemberMatcher(disabledByProvider, aliases, nodes) {
  const nodeRows = Array.isArray(nodes) ? nodes : [];

  return (member) => {
    if (!isString(member)) return false;
    let parsed = parseModel(member);
    if (parsed.isAlias) {
      const resolved = resolveModelAliasFromMap(member, aliases);
      if (!resolved) return false;
      parsed = { ...resolved, providerAlias: resolved.provider };
    }
    if (!parsed.providerAlias || !parsed.model) return false;

    const candidates = new Set([parsed.providerAlias]);
    const owner = REGISTRY.find((entry) => entry.id === parsed.provider) || REGISTRY.find((entry) =>
      entry.alias === parsed.providerAlias || entry.uiAlias === parsed.providerAlias || entry.aliases?.includes(parsed.providerAlias));
    if (owner?.id) candidates.add(owner.id);
    if (owner?.alias) candidates.add(owner.alias);
    if (owner?.uiAlias) candidates.add(owner.uiAlias);
    for (const alias of owner?.aliases || []) candidates.add(alias);

    const node = !RESERVED_PROVIDER_PREFIXES.has(parsed.providerAlias) && nodeRows.find((entry) =>
      entry.id === parsed.providerAlias || entry.prefix === parsed.providerAlias);
    if (node) {
      candidates.add(node.id);
      candidates.add(node.prefix);
    }
    return [...candidates].some((provider) => disabledByProvider?.[provider]?.includes(parsed.model));
  };
}

// Exact combo name first; retry without a Claude context-window suffix
// ("[1m]"/"-1m") only when the name actually carries one, so plain names are
// looked up exactly once (9router #2780).
async function getComboWithSuffixFallback(modelStr) {
  const combo = await getComboForModel(modelStr);
  if (combo) return combo;
  const stripped = stripRecognizedContextSuffix(modelStr);
  return stripped !== modelStr ? getComboForModel(stripped) : null;
}

// Provider-only web members refer to the endpoint model (search or fetch).
// A disabled model from another endpoint must not disable the whole provider.
export async function filterDisabledComboModels(models, providerModel = null) {
  if (!Array.isArray(models)) return models;
  const disabledByProvider = await getDisabledModels().catch(() => ({}));
  if (!Object.values(disabledByProvider || {}).some((ids) => Array.isArray(ids) && ids.length)) return models;
  const [aliases, openaiNodes, anthropicNodes] = await Promise.all([
    getModelAliases().catch(() => ({})),
    getProviderNodes({ type: "openai-compatible" }).catch(() => []),
    getProviderNodes({ type: "anthropic-compatible" }).catch(() => []),
  ]);
  const isDisabled = buildDisabledComboMemberMatcher(disabledByProvider, aliases, [...openaiNodes, ...anthropicNodes]);
  const enabled = models.filter((member) => {
    const target = providerModel && isString(member) && !member.includes("/") && !aliases?.[member]
      ? `${member}/${providerModel}` : member;
    return !isDisabled(target);
  });
  return enabled.length === models.length ? models : enabled;
}

export async function getComboModels(modelStr, hidePaidModels = false, exposureSettings = null, visibilitySnapshot = null) {
  if (isAutoComboId(modelStr)) {
    const family = familyOfAutoId(modelStr);
    const catalog = await getAutoComboCatalog();
    // F-4 #6495: filter paid auto-combo members through the same toggle as saved
    // combos so chat/image/TTS routing honors `hidePaidModels` uniformly.
    // OmniRoute #11481 (port(omniroute)): mirror the catalog's model exposure
    // allow/deny list into the auto/* candidate pool — the same trap #6495
    // fixed once for hidePaidModels (a denied model stayed reachable through
    // an auto combo even after being hidden from GET /v1/models).
    const exposed = filterExposedModels(
      filterPaidModels(await filterDisabledComboModels(resolveAutoCombo(family, catalog)), hidePaidModels === true),
      exposureSettings
    );
    const snapshot = await (visibilitySnapshot || getRequestVisibilitySnapshot(null, exposureSettings));
    return filterCombosOnlyCandidates(exposed, createModelVisibilityLookup(snapshot), getModelInfo);
  }
  // Resolve a combo by its stored name only. A request containing a slash is
  // a real provider/model call — slash-basename lookup previously shadowed
  // genuine `provider/model` routing whenever a saved combo happened to share
  // the basename. Callers that still want provider-prefixed combo resolution
  // must save the combo under the full `provider/name` form.
  const combo = await getComboWithSuffixFallback(modelStr);
  if (!combo || !Array.isArray(combo.models)) return null;
  const enabledMembers = await filterDisabledComboModels(combo.models);
  return filterPaidModels(enabledMembers, hidePaidModels === true);
}

// Canonical stored combo name for a request string, so ACL checks, per-combo
// strategy lookups, and rotation/scoring keys use the persisted spelling
// instead of whatever casing the client sent. Auto-combo ids (#F-2) are
// virtual — never stored — so they pass through unchanged. Returns null when
// `modelStr` is not a combo at all. Mirrors `getComboModels` above: a request
// with a slash is treated as a provider/model call, never a basename lookup.
export async function getComboCanonicalName(modelStr) {
  if (isAutoComboId(modelStr)) return modelStr;
  const combo = await getComboWithSuffixFallback(modelStr);
  return combo ? combo.name : null;
}
