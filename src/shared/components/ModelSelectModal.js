"use client";

import { requestSettings } from "@/store/settingsStore";
import api from "@/shared/utils/api";

import { useState, useMemo, useEffect, useRef } from "react";
import PropTypes from "prop-types";
import CapabilityIcons from "@/shared/ui/v5/combos/CapabilityIcons.jsx";
import "@/shared/ui/v5/combos/combos.css";
import "./ModelSelectModal.css";
import Modal from "@/shared/ui/components/Modal.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import { ProviderLogo } from "@/shared/ui/components/ProviderLogo.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import { passthroughAliasModels } from "../utils/passthroughAliasModels.js";
import { getCircularComboNames } from "../utils/circularCombos.js";
import { useModelCaps } from "@/shared/hooks/useModelCaps";
import { useOrcaRouterCatalog } from "@/shared/hooks/useOrcaRouterCatalog";
import { getModelsByProviderId, getModelKind } from "@/shared/constants/models";
import { OAUTH_PROVIDERS, APIKEY_PROVIDERS, FREE_PROVIDERS, FREE_TIER_PROVIDERS, AI_PROVIDERS, isHiddenProvider, isOpenAICompatibleProvider, isAnthropicCompatibleProvider, getProviderAlias, LIVE_CATALOG_PROVIDERS } from "@/shared/constants/providers";
import { mergeLiveCatalogs, liveCatalogModelEntries } from "@/shared/utils/liveCatalogModels";
import { resolveProviderPrefix } from "@/shared/utils/providerPrefix";

// Provider order: OAuth first, then Free Tier, then API Key (matches dashboard/providers)
import { isString } from "../utils/typeChecks.js";
const PROVIDER_ORDER = [
...Object.keys(OAUTH_PROVIDERS),
...Object.keys(FREE_PROVIDERS),
...Object.keys(FREE_TIER_PROVIDERS),
...Object.keys(APIKEY_PROVIDERS)];


/**
 * No-auth, non-hidden providers from both free categories, deduplicated for combo pickers.
 * Includes runtime-configured entries such as SearXNG without claiming reachability.
 * Reuses the registry-backed generic-selection predicate; ported from upstream PR #3280.
 */
export const NO_AUTH_PROVIDER_IDS = [...new Set([
...Object.keys(FREE_PROVIDERS).filter((id) => FREE_PROVIDERS[id].noAuth && !isHiddenProvider(id)),
...Object.keys(FREE_TIER_PROVIDERS).filter((id) => FREE_TIER_PROVIDERS[id].noAuth && !isHiddenProvider(id))]
)];

/**
 * Drop no-auth providers the operator disabled (settings.disabledFreeProviders).
 * Ported from upstream PR #2650 (picker half); server gates already live in
 * freeProviderGate.js.
 */
export function filterEnabledNoAuthIds(ids, disabledFreeProviders) {
  const disabled = new Set(Array.isArray(disabledFreeProviders) ? disabledFreeProviders : []);
  return ids.filter((id) => !disabled.has(id));
}

// kindFilter (UI service kind) → /api/v1/models slug. webSearch/webFetch share
// the `web` slug server-side. null/absent → root LLM list.
const KIND_TO_SLUG = {
  image: "image",
  tts: "tts",
  stt: "stt",
  video: "video",
  music: "music",
  embedding: "embedding",
  imageToText: "image-to-text",
  systemone: "systemone",
  webSearch: "web",
  webFetch: "web"
};

// Web provider-as-model rows are routed by providerId but cataloged as
// `<alias>/search` and `<alias>/fetch`; map the UI kind to its catalog suffix.
const WEB_KIND_SUFFIX = { webSearch: "search", webFetch: "fetch" };

/**
 * Read one same-origin dashboard JSON endpoint through the shared client.
 * The request stays bare (no default Content-Type). A non-OK status rejects
 * before its body is read, as an Error that keeps `status` and is labelled
 * `${httpLabel}${status}`. Every 2xx body, 204/205 included, must parse: an
 * empty or malformed reply rejects, while a literal JSON null is returned as is.
 * Network, abort and parse errors propagate unchanged and carry no `status`.
 * Settings are not read here; they stay on the shared `requestSettings` store.
 */
async function readJson(url, httpLabel, options) {
  try {
    return await api.get(url, { ...options, defaultHeaders: false, skipErrorBody: true, strictSuccessJson: true, parseEmptyJson: true });
  } catch (error) {
    if (!error?.status) throw error;
    throw Object.assign(new Error(`${httpLabel}${error.status}`), { status: error.status });
  }
}

const EMPTY_LIST = [];
const EMPTY_ALIASES = {};

/**
 * Only the synced registry survives dismissal (network errors keep the last list).
 * Each open/kind owns its search, transient credentials and bare JSON reads, so
 * late replies from a dismissed picker cannot change the next selection.
 */
export default function ModelSelectModal({ isOpen, kindFilter = null, ...props }) {
  const [syncedModelLists, setSyncedModelLists] = useState({});
  useEffect(() => {
    if (!isOpen) return;
    let ignore = false;
    // An HTTP failure clears the synced lists; a network or parse failure keeps them.
    readJson("/api/models/auto-sync", "auto-sync ", { cache: "no-store" }).
    catch((error) => {
      if (!error?.status) throw error;
      return null;
    }).
    then((data) => {
      if (ignore) return;
      const lists = {};
      for (const [providerId, status] of Object.entries(data?.providers || {})) {
        if (Array.isArray(status?.models)) lists[providerId] = status.models;
      }
      setSyncedModelLists(lists);
    }).
    catch(() => {});
    return () => {
      ignore = true;
    };
  }, [isOpen]);

  return isOpen ? (
    <PickerSession key={kindFilter ?? "default"} {...props} isOpen={isOpen}
      kindFilter={kindFilter} syncedModelLists={syncedModelLists} />
  ) : null;
}

function PickerSession({
  isOpen,
  syncedModelLists,
  onClose,
  onSelect,
  onDeselect,
  selectedModel,
  activeProviders = EMPTY_LIST,
  title = "Select Model",
  modelAliases = EMPTY_ALIASES,
  kindFilter = null,
  addedModelValues = EMPTY_LIST,
  closeOnSelect = true,
  comboContext = null
}) {
  // Filter activeProviders by active state and serviceKinds when kindFilter set (e.g. "webSearch", "webFetch")
  const filteredActiveProviders = useMemo(() => {
    const activeOnly = (activeProviders || []).filter((p) => p && p.isActive !== false);
    if (!kindFilter) return activeOnly;
    return activeOnly.filter((p) => {
      const info = AI_PROVIDERS[p.provider];
      const kinds = info?.serviceKinds || ["llm"];
      return kinds.includes(kindFilter);
    });
  }, [activeProviders, kindFilter]);
  const { getCaps } = useModelCaps(isOpen);
  // OrcaRouter: capability-scoped live catalog. `kindFilter` selects the entry
  // point, so the model list is recomputed whenever the selector changes kind.
  const orcaCapability = kindFilter === "embedding" ? "embedding" :
  kindFilter === "image" ? "image" :
  kindFilter === "video" ? "video" :
  "chat";
  const orcaConnectionIds = useMemo(
    () => filteredActiveProviders.filter((p) => p.provider === "orcarouter" && p.id).map((p) => p.id),
    [filteredActiveProviders]
  );
  const orcaCatalog = useOrcaRouterCatalog(isOpen, orcaConnectionIds, orcaCapability, null);
  const [providerFilter, setProviderFilter] = useState("all");
  const [discoveryPending, setDiscoveryPending] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [planKey, setPlanKey] = useState("");
  const [planConnection, setPlanConnection] = useState("");
  const [planStatus, setPlanStatus] = useState("");
  const planRequestVersion = useRef(0);
  const [combos, setCombos] = useState([]);
  const [providerNodes, setProviderNodes] = useState([]);
  const [customModels, setCustomModels] = useState([]);
  const [disabledModels, setDisabledModels] = useState({});
  const [visibilityError, setVisibilityError] = useState(false);
  useEffect(() => () => { planRequestVersion.current++; }, []);
  // #6495 / F-4: ids the server catalog currently exposes. /api/v1/models is
  // already filtered by the hide-paid toggle server-side, so intersecting the
  // modal's locally-built entries with this set enforces the toggle without
  // bundling the pricing catalog into the dashboard chunk. A null set means
  // "toggle off / not yet checked" → no client filtering. Once the toggle is
  // confirmed ON the set is seeded EMPTY (fail-closed) and only replaced with
  // real ids after a valid catalog fetch, so a fetch error or malformed body
  // hides paid models rather than leaking them. When the toggle is off the
  // server returns the full catalog and the intersection is a no-op for known
  // models while still keeping custom/unknown entries visible.
  const [visibleModelIds, setVisibleModelIds] = useState(null);
  const [visibleCatalogReady, setVisibleCatalogReady] = useState(false);
  const [disabledFreeProviders, setDisabledFreeProviders] = useState([]);

  useEffect(() => {
    if (!isOpen) return;
    let ignore = false;
    const controller = new AbortController();
    (async () => {
      try {
        const settingsRes = await requestSettings({ signal: controller.signal });
        if (!settingsRes.ok) throw new Error(`settings ${settingsRes.status}`);
        const settingsData = await settingsRes.json();
        if (ignore) return;
        setDisabledFreeProviders(Array.isArray(settingsData?.disabledFreeProviders) ? settingsData.disabledFreeProviders : []);
        if (settingsData?.hidePaidModels !== true) {
          setVisibleCatalogReady(true);
          return;
        }
        // Fail-closed: from this point the toggle is confirmed ON. Hide
        // everything until a VALID catalog response replaces this set — non-OK
        // status, thrown fetch, or a malformed `data` payload must NOT fall
        // back to showing paid ids (A200 leakage fix).
        setVisibleModelIds(new Set());
        const slug = kindFilter ? KIND_TO_SLUG[kindFilter] : null;
        const url = slug ? `/api/v1/models/${slug}` : "/api/v1/models";
        const modelsData = await readJson(url, "models ", { signal: controller.signal });
        if (ignore) return;
        if (!Array.isArray(modelsData?.data)) {
          setVisibilityError(true);
          return;
        }
        const ids = modelsData.data.
        map((m) => m.id).
        filter((id) => isString(id));
        setVisibleModelIds(new Set(ids));
        setVisibleCatalogReady(true);
      } catch (error) {
        if (ignore || error?.name === "AbortError") return;
        setVisibilityError(true);
        console.error("Error fetching visible model ids:", error);
      }
    })();
    return () => {
      ignore = true;
      controller.abort();
    };
  }, [isOpen, kindFilter]);

  useEffect(() => {
    let ignore = false;
    async function load(url, label, field, apply) {
      try {
        const data = await readJson(url, `Failed to fetch ${label}: `);
        if (!ignore) apply(data[field]);
      } catch (error) {
        if (ignore) return;
        console.error(`Error fetching ${label}:`, error);
        if (field === "nodes") setCatalogError("Provider details could not load. Reopen to retry.");
      }
    }
    Promise.all([
      !kindFilter && load("/api/combos", "combos", "combos", (items) => setCombos(items || [])),
      load("/api/provider-nodes", "provider nodes", "nodes", (items) => setProviderNodes(items || [])),
      load("/api/models/custom", "custom models", "models", (items) => setCustomModels(items || [])),
      load("/api/models/disabled", "disabled models", "disabled", (items) => setDisabledModels(items || {})),
    ]).then(() => { if (!ignore) setDiscoveryPending(false); });
    return () => { ignore = true; };
  }, [kindFilter]);

  // Selection changes can recreate the parent's connection array. Share each
  // active account's in-flight/successful read within this session, retry errors.
  const accountReads = useRef(new Map());
  const sources = useMemo(() => {
    const byProvider = new Map();
    for (const { provider, id } of filteredActiveProviders) {
      if (!id) continue;
      const live = LIVE_CATALOG_PROVIDERS.includes(provider);
      if (!live && !isOpenAICompatibleProvider(provider) && !isAnthropicCompatibleProvider(provider) && provider !== "hcnsec") continue;
      if (!byProvider.has(provider)) byProvider.set(provider, new Set());
      const ids = byProvider.get(provider);
      if (live || !ids.size) ids.add(id);
    }
    return Array.from(byProvider, ([provider, ids]) => [provider, [...ids]]);
  }, [filteredActiveProviders]);
  const sourceKey = JSON.stringify(sources);
  const [catalog, setCatalog] = useState(null);
  useEffect(() => {
    if (!sources.length) {
      accountReads.current.clear();
      return;
    }
    let ignore = false;
    const reads = accountReads.current;
    const activeIds = new Set(sources.flatMap(([, ids]) => ids));
    for (const id of reads.keys()) if (!activeIds.has(id)) reads.delete(id);

    function fetchLiveCatalogModels(provider, id) {
      if (!reads.has(id)) {
        const request = readJson(`/api/providers/${id}/models`, "models ")
          .then((data) => Array.isArray(data.models) ? data.models : [])
          .catch((error) => {
            if (reads.get(id) === request) reads.delete(id);
            const noun = LIVE_CATALOG_PROVIDERS.includes(provider) ? "live models" : "models";
            if (error?.status) console.log(`Failed to fetch ${noun} for ${provider}:`, error.status);
            else console.error(`Error fetching ${noun} for ${provider}:`, error);
            return [];
          });
        reads.set(id, request);
      }
      return reads.get(id);
    }

    Promise.all(sources.map(async ([provider, ids]) => {
      const lists = await Promise.all(ids.map((id) => fetchLiveCatalogModels(provider, id)));
      return [provider, LIVE_CATALOG_PROVIDERS.includes(provider) ? mergeLiveCatalogs(lists) : lists[0]];
    })).then((entries) => {
      if (!ignore) setCatalog({ sourceKey, models: Object.fromEntries(entries) });
    });
    return () => { ignore = true; };
  }, [sources, sourceKey]);

  const planConnections = useMemo(() => filteredActiveProviders.filter((p) => p.provider === "chatgpt-plan" && p.id), [filteredActiveProviders]);
  const planActive = planConnections.some((p) => p.id === planConnection);
  const [planModels, setPlanModels] = useState([]);
  const fetchedModels = useMemo(() => {
    const models = catalog?.sourceKey === sourceKey ? { ...catalog.models } : {};
    models["chatgpt-plan"] = planActive ? planModels : [];
    return models;
  }, [catalog, sourceKey, planActive, planModels]);

  const allProviders = useMemo(() => ({ ...OAUTH_PROVIDERS, ...FREE_PROVIDERS, ...FREE_TIER_PROVIDERS, ...APIKEY_PROVIDERS }), []);

  // Group models by provider with priority order
  const groupedModels = useMemo(() => {
    const groups = {};

    // Kinds where the provider IS the model (no per-model selection needed)
    const PROVIDER_AS_MODEL_KINDS = new Set(["webSearch", "webFetch"]);
    // Media pickers must use their own model kind, including passthrough catalogs.
    const TYPED_KINDS = new Set(["image", "tts", "stt", "embedding", "imageToText", "video", "music", "systemone"]);
    // For these kinds, providers without hardcoded models can still be picked (provider-as-model fallback)
    const ALLOW_PROVIDER_FALLBACK_KINDS = new Set(["tts", "image", "webFetch"]);

    // Filter a models[] array by kindFilter (keep only matching kind)
    const filterByKind = (models) => {
      // No kindFilter means the LLM selector. Keep custom models visible because
      // user-added models may have typed capabilities (for example imageToText)
      // while still being valid chat/combo targets.
      if (!kindFilter) return models.filter((m) => m.isPlaceholder || m.isCustom || !getModelKind(m) || getModelKind(m) === "llm");
      if (!TYPED_KINDS.has(kindFilter)) return models;
      return models.filter((m) => m.isPlaceholder || getModelKind(m) === kindFilter);
    };

    // Get all active provider IDs from connections (filtered by kindFilter if set)
    const activeConnectionIds = filteredActiveProviders.map((p) => p.provider);

    // No-auth providers: filter by kindFilter as well
    const enabledNoAuthIds = filterEnabledNoAuthIds(NO_AUTH_PROVIDER_IDS, disabledFreeProviders);
    const noAuthIds = kindFilter ?
    enabledNoAuthIds.filter((id) => (AI_PROVIDERS[id]?.serviceKinds || ["llm"]).includes(kindFilter)) :
    enabledNoAuthIds;

    // Show connected providers and no-auth providers. Custom compatible-provider
    // nodes are covered by activeConnectionIds (connection.provider === node id),
    // so they appear only with a non-disabled connection — the parent already
    // filtered disabled connections out of activeProviders (DurinDoor #2526).
    const providerIdsToShow = new Set([
    ...activeConnectionIds, // Connected providers (incl. active custom nodes)
    ...noAuthIds // No-auth providers (kind-filtered)
    ]);

    // Sort by PROVIDER_ORDER
    const sortedProviderIds = [...providerIdsToShow].sort((a, b) => {
      const indexA = PROVIDER_ORDER.indexOf(a);
      const indexB = PROVIDER_ORDER.indexOf(b);
      return (indexA === -1 ? 999 : indexA) - (indexB === -1 ? 999 : indexB);
    });

    sortedProviderIds.forEach((providerId) => {
      const alias = getProviderAlias(providerId);
      const providerInfo = allProviders[providerId] || { name: providerId };
      const isCustomProvider = isOpenAICompatibleProvider(providerId) || isAnthropicCompatibleProvider(providerId);

      // For provider-as-model kinds (webSearch/webFetch): emit a single entry where value === providerId
      if (kindFilter && PROVIDER_AS_MODEL_KINDS.has(kindFilter)) {
        groups[providerId] = {
          name: providerInfo.name,
          alias,
          models: [{ id: providerId, name: providerInfo.name, value: providerId }]
        };
        return;
      }

      // OrcaRouter resolves first: its capability-filtered live catalog is
      // authoritative and must win over the passthrough branch below, which only
      // knows locally-registered aliases. An empty slice exposes no options at
      // all rather than degrading to free text.
      if (providerId === "orcarouter") {
        const live = orcaCatalog.models;
        if (live.length > 0) {
          groups[providerId] = {
            name: providerInfo.name,
            alias,
            color: providerInfo.color,
            models: live.map((m) => ({
              id: m.id,
              name: m.name || m.id,
              value: `${alias}/${m.id}`
            }))
          };
        }
        return;
      }

      if (providerInfo.passthroughModels) {
        const aliasModels = passthroughAliasModels(modelAliases, providerId, alias);
        const customRegisteredModels = customModels.
        filter((m) => m.providerAlias === alias).
        map((m) => ({
          id: m.id,
          name: m.name || m.id,
          value: `${alias}/${m.id}`,
          kind: getModelKind(m),
          isCustom: true
        }));

        // For typed kinds, only include hardcoded typed models (aliases are typically LLM-only and lack type info)
        let combined = aliasModels;
        if (kindFilter && TYPED_KINDS.has(kindFilter)) {
          const registeredTyped = customRegisteredModels.filter((m) => getModelKind(m) === kindFilter);
          combined = [
          ...registeredTyped,
          ...getModelsByProviderId(providerId).
          filter((m) => getModelKind(m) === kindFilter).
          map((m) => ({ id: m.id, name: m.name, value: `${alias}/${m.id}`, kind: getModelKind(m) })).
          filter((m) => !registeredTyped.some((registered) => registered.value === m.value))];

          // Fallback: provider-as-model when no hardcoded models match (tts/image/webFetch only)
          if (combined.length === 0 && ALLOW_PROVIDER_FALLBACK_KINDS.has(kindFilter)) {
            const supports = (providerInfo.serviceKinds || ["llm"]).includes(kindFilter);
            if (supports) combined = [{ id: providerId, name: providerInfo.name, value: alias }];
          }
          // Augment with live-fetched models of the same kind when available
          const dynamicModels = fetchedModels[providerId] || [];
          const dynamicModelEntries = dynamicModels.
          map((m) => ({
            id: m.id || m.slug || m.model || m.name,
            name: m.name || m.displayName || m.id,
            value: `${alias}/${m.id || m.slug || m.model || m.name}`,
            kind: getModelKind(m)
          })).
          filter((m) => m.id && getModelKind(m) === kindFilter && !combined.some((existing) => existing.value === m.value));
          combined = [...combined, ...dynamicModelEntries];
        } else {
          // LLM/null kind: merge hardcoded models (e.g. mimo-free → mimo-auto) with user-added models
          const registeredLlms = customRegisteredModels.filter((m) => !getModelKind(m) || getModelKind(m) === "llm");
          const seen = new Set([...aliasModels, ...registeredLlms].map((m) => m.value));
          // Account catalogs replace the fallback list when available (#5877).
          const liveModels = LIVE_CATALOG_PROVIDERS.includes(providerId) ? fetchedModels[providerId] || [] : [];
          const hardcoded = (liveModels.length ? liveModels : getModelsByProviderId(providerId)).
          filter((m) => !getModelKind(m) || getModelKind(m) === "llm").
          map((m) => ({ id: m.id, name: m.name, value: `${alias}/${m.id}`, kind: getModelKind(m), capabilities: m.capabilities })).
          filter((m) => !seen.has(m.value));
          combined = [...registeredLlms, ...aliasModels.filter((m) => !registeredLlms.some((registered) => registered.value === m.value)), ...hardcoded];
          // Augment with live-fetched LLM models when available
          const dynamicModels = fetchedModels[providerId] || [];
          const dynamicModelEntries = dynamicModels.
          map((m) => ({
            id: m.id || m.slug || m.model || m.name,
            name: m.name || m.displayName || m.id,
            value: `${alias}/${m.id || m.slug || m.model || m.name}`,
            kind: getModelKind(m)
          })).
          filter((m) => {
            if (!m.id) return false;
            if (getModelKind(m) && getModelKind(m) !== "llm") return false;
            return !combined.some((existing) => existing.value === m.value);
          });
          combined = [...combined, ...dynamicModelEntries];
        }

        if (combined.length > 0) {
          // Check for custom name from providerNodes (for compatible providers)
          const matchedNode = providerNodes.find((node) => node.id === providerId);
          const displayName = matchedNode?.name || providerInfo.name;

          groups[providerId] = {
            name: displayName,
            alias: alias,
            models: combined
          };
        }
      } else if (isCustomProvider) {
        // Custom (openai/anthropic-compatible) providers are LLM-only — skip for typed media kinds
        if (kindFilter && TYPED_KINDS.has(kindFilter)) return;
        // Find connection object to get prefix synchronously without waiting for providerNodes fetch
        const connection = filteredActiveProviders.find((p) => p.provider === providerId);
        const matchedNode = providerNodes.find((node) => node.id === providerId);
        const displayName = matchedNode?.name || connection?.name || providerInfo.name;
        // The published prefix is the operator's configured prefix. Only
        // provider nodes are remapped, so a stray `prefix` on a built-in
        // connection never renames that provider's models.
        const nodePrefix = resolveProviderPrefix({
          providerId,
          providerSpecificData: connection?.providerSpecificData,
          node: matchedNode
        });

        // Aliases are stored using the raw providerId as key (e.g. "openai-compatible-chat-<uuid>/glm-4.7"),
        // so we must filter by providerId, not by the display prefix.
        const nodeModels = Object.entries(modelAliases).
        filter(([, fullModel]) => isString(fullModel) && fullModel.startsWith(`${providerId}/`)).
        map(([aliasName, fullModel]) => ({
          id: fullModel.replace(`${providerId}/`, ""),
          name: aliasName,
          value: `${nodePrefix}/${fullModel.replace(`${providerId}/`, "")}`
        }));

        // Fetch models dynamically from the provider's upstream API
        const dynamicModels = fetchedModels[providerId] || [];
        const dynamicModelEntries = dynamicModels.map((m) => ({
          id: m.id || m.slug || m.model || m.name,
          name: m.name || m.displayName || m.id,
          value: `${nodePrefix}/${m.id || m.slug || m.model || m.name}`,
          capabilities: m.capabilities,
          isFetched: true
        }));

        // Merge custom models registered via /api/models/custom for this provider
        // providerAlias in DB uses the raw providerId, not the display prefix
        const registeredCustom = customModels.
        filter((m) => m.providerAlias === providerId).
        map((m) => ({
          id: m.id,
          name: m.name || m.id,
          value: `${nodePrefix}/${m.id}`,
          capabilities: m.capabilities,
          isCustom: true
        }));

        const seenValues = new Set(nodeModels.map((m) => m.value));
        const mergedCustom = registeredCustom.filter((m) => {
          if (seenValues.has(m.value)) return false;
          seenValues.add(m.value);
          return true;
        });

        const mergedDynamic = dynamicModelEntries.filter((m) => {
          if (seenValues.has(m.value)) return false;
          seenValues.add(m.value);
          return true;
        });

        const mergedModels = [...nodeModels, ...mergedCustom, ...mergedDynamic];

        // Always show compatible providers that are connected, even with no aliases or fetched models.
        // When no models exist, show a placeholder so users know it's available.
        const modelsToShow = mergedModels.length > 0 ? mergedModels : [{
          id: `__placeholder__${providerId}`,
          name: `${nodePrefix}/model-id`,
          value: `${nodePrefix}/model-id`,
          isPlaceholder: true
        }];

        groups[providerId] = {
          name: displayName,
          alias: nodePrefix,
          models: modelsToShow,
          isCustom: true,
          hasModels: mergedModels.length > 0
        };
      } else {
        // A typed picker dedupes only against rows of its own kind, so a chat
        // model or alias sharing an ID cannot hide the requested registration.
        const typed = TYPED_KINDS.has(kindFilter);
        const catalogModels = syncedModelLists[providerId] || getModelsByProviderId(providerId);
        const hardcodedModels = typed ? catalogModels.filter((m) => getModelKind(m) === kindFilter) : catalogModels;
        const hardcodedIds = new Set(hardcodedModels.map((m) => m.id));

        // Custom models: if no hardcoded models (e.g. openrouter), show all aliases for this provider
        // Otherwise only show aliases where aliasName === modelId ("Add Model" button pattern)
        const hasHardcoded = hardcodedModels.length > 0;
        // Aliases carry no kind, so they belong to the chat picker only.
        const customAliasModels = (typed ? [] : Object.entries(modelAliases)).
        filter(([aliasName, fullModel]) =>
        isString(fullModel) &&
        fullModel.startsWith(`${alias}/`) && (
        hasHardcoded ? aliasName === fullModel.replace(`${alias}/`, "") : true) &&
        !hardcodedIds.has(fullModel.replace(`${alias}/`, ""))
        ).
        map(([aliasName, fullModel]) => {
          const modelId = fullModel.replace(`${alias}/`, "");
          return { id: modelId, name: aliasName, value: fullModel, isCustom: true };
        });

        // Custom models registered via /api/models/custom (provider "Add Model" button)
        const customAliasIds = new Set(customAliasModels.map((m) => m.id));
        const customRegisteredModels = customModels.
        filter((m) => m.providerAlias === alias && !hardcodedIds.has(m.id) && !customAliasIds.has(m.id)).
        filter((m) => !typed || getModelKind(m) === kindFilter).
        map((m) => ({ id: m.id, name: m.name || m.id, value: `${alias}/${m.id}`, kind: getModelKind(m), capabilities: m.capabilities, isCustom: true }));

        const merged = [
        ...hardcodedModels.map((m) => ({ id: m.id, name: m.name, value: `${alias}/${m.id}`, kind: getModelKind(m), capabilities: m.capabilities })),
        ...customAliasModels,
        ...customRegisteredModels,
        // The account's live catalog is offered next to the static registry: a
        // model the connected account can actually use must be selectable even
        // when the registry does not list it.
        ...liveCatalogModelEntries(alias, fetchedModels[providerId] || []).
        filter((m) => !hardcodedIds.has(m.id) && !customAliasIds.has(m.id))];

        // Dedupe by value (alias may equal hardcoded id, causing React key collision)
        const seen = new Set();
        let allModels = filterByKind(merged.filter((m) => {
          if (seen.has(m.value)) return false;
          seen.add(m.value);
          return true;
        }));

        // Provider-as-model fallback: providers that support the kind but have no hardcoded models
        // can still be picked (value = providerAlias). Skips embedding (always needs model).
        if (allModels.length === 0 && kindFilter && ALLOW_PROVIDER_FALLBACK_KINDS.has(kindFilter)) {
          const supports = (providerInfo.serviceKinds || ["llm"]).includes(kindFilter);
          if (supports) {
            allModels = [{ id: providerId, name: providerInfo.name, value: alias }];
          }
        }

        if (allModels.length > 0) {
          groups[providerId] = {
            name: providerInfo.name,
            alias: alias,
            models: allModels
          };
        }
      }
    });

    // Filter out disabled models per provider (disabled keyed by storage alias OR providerId)
    Object.entries(groups).forEach(([providerId, group]) => {
      const aliasKey = getProviderAlias(providerId);
      const disabledIds = new Set([
      ...(disabledModels[aliasKey] || []),
      ...(disabledModels[providerId] || [])]
      );
      if (disabledIds.size === 0) return;
      group.models = group.models.filter((m) => !disabledIds.has(m.id));
      if (group.models.length === 0) delete groups[providerId];
    });

    // #6495 / F-4: intersect with the server catalog's visible ids so the
    // hide-paid toggle (applied server-side) propagates to every picker. A null
    // set = not loaded / fetch failed → fail open (no filtering). The fetched
    // catalog matches the current kindFilter (root LLM list for the default
    // selector, /api/v1/models/{kind} for typed pickers). Synthetic
    // placeholders are not catalog rows and not evidence of paid status, so
    // they stay visible. Web provider-as-model rows are routed by providerId
    // but cataloged as `<alias>/search` / `<alias>/fetch`, so they match
    // against the cataloged id, not `m.value`.
    if (visibleModelIds) {
      const webSuffix = WEB_KIND_SUFFIX[kindFilter];
      Object.entries(groups).forEach(([providerId, group]) => {
        group.models = group.models.filter((m) => {
          if (m.isPlaceholder) return true;
          if (webSuffix) return visibleModelIds.has(`${group.alias}/${webSuffix}`);
          return visibleModelIds.has(m.value);
        });
        if (group.models.length === 0) delete groups[providerId];
      });
    }

    return groups;
  }, [filteredActiveProviders, modelAliases, allProviders, providerNodes, customModels, disabledModels, kindFilter, disabledFreeProviders, fetchedModels, visibleModelIds, orcaCatalog.models, syncedModelLists]);

  // Filter combos by search query (and hide combos when kindFilter is set — combos are LLM-only by design)
  const filteredCombos = useMemo(() => {
    if (kindFilter) return [];
    // #6495 / F-4: intersect with the server catalog's visible ids. The catalog
    // already omits all-paid combos and keeps mixed ones (with paid members
    // filtered), so a combo name present in the set is a visible combo. A null
    // set = not loaded / fetch failed → fail open (no filtering).
    let list = combos;
    if (visibleModelIds) list = list.filter((c) => visibleModelIds.has(c.name));
    if (!searchQuery.trim()) return list;
    const query = searchQuery.trim().toLowerCase();
    return list.filter((c) => c.name.toLowerCase().includes(query));
  }, [combos, searchQuery, kindFilter, visibleModelIds]);

  const added = useMemo(() => new Set(addedModelValues), [addedModelValues]);
  const isSelected = (value) => added.has(value) || (closeOnSelect && selectedModel === value);
  const circularCombos = useMemo(() => getCircularComboNames(combos, comboContext), [combos, comboContext]);
  const currentFilter = providerFilter === "combos" || groupedModels[providerFilter] ? providerFilter : "all";
  const showCombos = currentFilter === "all" || currentFilter === "combos";
  const filteredGroups = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const groups = [];
    for (const [id, group] of Object.entries(groupedModels)) {
      if (currentFilter !== "all" && currentFilter !== id) continue;
      const providerMatches = [id, group.name, group.alias].some((label) => label?.toLowerCase().includes(query));
      const models = group.models.filter((model) => providerMatches ||
        [model.name, model.id, model.value].some((label) => label?.toLowerCase().includes(query)));
      if (!models.length) continue;
      models.sort((a, b) => Number(added.has(b.value)) - Number(added.has(a.value)) ||
        (a.name || a.id).localeCompare(b.name || b.id));
      groups.push([id, { ...group, models }]);
    }
    return groups;
  }, [groupedModels, currentFilter, searchQuery, added]);

  const resultCount = filteredGroups.reduce((count, [, group]) => count + group.models.length,
    showCombos ? filteredCombos.length : 0);
  const pending = discoveryPending || !visibleCatalogReady || (sources.length > 0 && catalog?.sourceKey !== sourceKey);
  const customCaps = useMemo(() => new Map(customModels.map((model) =>
    [`${model.providerAlias}/${model.id}`, model.capabilities])), [customModels]);

  const loadPlanModels = async () => {
    if (!planActive || !planKey) return;
    const version = ++planRequestVersion.current;
    setPlanStatus("Loading models…");
    try {
      // The typed key travels only in this header; failures never read or surface the error body.
      const data = await readJson(`/api/providers/${encodeURIComponent(planConnection)}/models`, "Unavailable ", {
        headers: { Authorization: `Bearer ${planKey}` }, cache: "no-store",
      });
      if (version !== planRequestVersion.current) return;
      // Read here, not in the updater: a JSON null reply must reach this catch instead of crashing render.
      const models = data.models || [];
      setPlanModels(models);
      setPlanStatus("Models loaded for the selected connection.");
    } catch {
      if (version !== planRequestVersion.current) return;
      setPlanModels([]);
      setPlanStatus("Could not load models. Check the key and connection scope.");
    } finally {
      if (version === planRequestVersion.current) setPlanKey("");
    }
  };

  const handleSelect = (model) => {
    const value = model?.value || model?.name || model;
    const isAdded = added.has(value);

    if (isAdded && onDeselect) {
      onDeselect(model);
    } else {
      onSelect(model);
    }

    if (closeOnSelect) {
      planRequestVersion.current++;
      setPlanKey("");
      setPlanModels([]);
      onClose();
      setSearchQuery("");
    }
  };

  return (
    <Modal
      open={isOpen}
      onClose={() => {
        planRequestVersion.current++;
        onClose();
        setSearchQuery("");
        setPlanKey("");
        setPlanStatus("");
        setPlanModels([]);
      }}
      title={title}
      initialFocus='input[aria-label="Search models"]'
      size="xl"
      surfaceClassName="v5-model-picker"
      className="p-0!"
      footer={null}
    >
      <div className="dd-picker">
        {catalogError ? <p role="alert">{catalogError}</p> : null}
        {visibilityError ? <p role="alert">Model visibility could not load. Reopen to retry.</p> : null}
        {planConnections.length > 0 && (!kindFilter || kindFilter === "llm") && (
          <div className="dd-picker-plan">
            <label htmlFor="plan-connection">ChatGPT plan connection</label>
            <select id="plan-connection" value={planConnection} onChange={(event) => { planRequestVersion.current++; setPlanStatus(""); setPlanKey(""); setPlanConnection(event.target.value); setPlanModels([]); }}>
              <option value="">Select a connection</option>
              {planConnections.map((connection) => <option key={connection.id} value={connection.id}>{connection.name || connection.id}</option>)}
            </select>
            <label htmlFor="plan-key">Gateway API key scoped to this connection</label>
            <input id="plan-key" type="password" autoComplete="off" value={planKey} onChange={(event) => setPlanKey(event.target.value)} />
            <button type="button" onClick={loadPlanModels} disabled={!planActive || !planKey}>Load plan models</button>
            <span role="status">{planStatus}</span>
          </div>
        )}
        {/* A degraded (fallback) OrcaRouter list is labelled rather than presented
            as live discovery. */}
        {orcaCatalog.models.length > 0 && orcaCatalog.degraded ? (
          <div
            role="status"
            data-testid="orca-catalog-degraded"
            className="flex items-center gap-2 rounded-dd-lg border border-dd-warning/30 bg-dd-surface-2 px-3 py-2 text-xs text-dd-muted"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[14px] text-dd-warning">cloud_off</span>
            <span>OrcaRouter live catalog unavailable, showing a verified offline list. Reopen to retry.</span>
          </div>
        ) : null}
        <div className="v5-model-picker-filters">
          <Input
            size="sm"
            icon="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search by model, ID or provider"
            aria-label="Search models"
          />
          <select aria-label="Filter provider" value={currentFilter} onChange={(event) => setProviderFilter(event.target.value)}>
            <option value="all">All providers</option>
            {!kindFilter && <option value="combos">Nested combos</option>}
            {Object.entries(groupedModels).map(([id, group]) => <option key={id} value={id}>{group.name}</option>)}
          </select>
        </div>
        <div className="v5-model-picker-results" role="status">
          <span>{visibilityError ? "Catalog unavailable" : pending ? "Loading models…" : `${resultCount} ${resultCount === 1 ? "result" : "results"}`}</span>
          {!closeOnSelect && <span>{addedModelValues.length} selected</span>}
        </div>
        <div className={`v5-model-picker-layout ${closeOnSelect ? "v5-model-picker-single" : ""}`}>
          <div className="v5-model-picker-catalog" role="region" aria-label="Available model catalog" tabIndex={0}>
            {showCombos && filteredCombos.length > 0 && (
              <section aria-label="Combos">
                <h3>Nested combos <span>{filteredCombos.length}</span></h3>
                {filteredCombos.map(({ id, name }) => {
                  const circular = circularCombos.has(name) && !added.has(name);
                  return (
                    <button key={id || name} type="button" className="v5-model-picker-row disabled:cursor-not-allowed disabled:opacity-40"
                      disabled={circular} title={circular ? "Would create a circular combo" : undefined}
                      aria-pressed={isSelected(name)} onClick={() => handleSelect({ id: name, name, value: name })}>
                      <span className="v5-model-check" aria-hidden="true" />
                      {name}
                    </button>
                  );
                })}
              </section>
            )}
            {filteredGroups.map(([id, group]) => (
              <section key={id} aria-label={group.name}>
                <h3><ProviderLogo provider={id} size={18} />{group.name}<span>{group.models.length}</span></h3>
                {group.models.map((model) => {
                  const name = model.name || model.id;
                  const caps = { ...getCaps(model.value) };
                  if (!Array.isArray(model.capabilities)) Object.assign(caps, model.capabilities);
                  Object.assign(caps, customCaps.get(`${id}/${model.id}`) || customCaps.get(`${group.alias}/${model.id}`));
                  return (
                    <button key={model.value} type="button" className="v5-model-picker-row"
                      aria-label={name === model.value ? name : `${name} (${model.value})`}
                      aria-pressed={isSelected(model.value)} onClick={() => handleSelect(model)}>
                      <span className="v5-model-check" aria-hidden="true" />
                      <span className="v5-model-picker-identity">
                        <strong>{name}</strong>
                        {model.value !== name && <code>{model.value}</code>}
                        {model.isPlaceholder && <span>Custom ID</span>}
                      </span>
                      <CapabilityIcons caps={caps} />
                    </button>
                  );
                })}
              </section>
            ))}
            <div role="status" aria-atomic="true">
              {!pending && !resultCount && <EmptyState icon="search_off" title="No models found" message="Try a different search or connect a new provider." />}
            </div>
          </div>
          {!closeOnSelect && (
            <aside className="v5-model-picker-selection" aria-label="Selected models">
              <h3>Selected <span>{addedModelValues.length}</span></h3>
              {!addedModelValues.length ? <p>Select models from the catalog.</p> : (
                <ol>
                  {addedModelValues.map((value, index) => (
                    <li key={`${value}-${index}`}>
                      <span>{index + 1}</span><code>{value}</code>
                      {onDeselect && <button type="button" aria-label={`Remove ${value} from selection`}
                        onClick={() => onDeselect({ id: value, name: value, value })}>×</button>}
                    </li>
                  ))}
                </ol>
              )}
            </aside>
          )}
        </div>
      </div>
    </Modal>);

}

ModelSelectModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSelect: PropTypes.func.isRequired,
  onDeselect: PropTypes.func,
  selectedModel: PropTypes.string,
  activeProviders: PropTypes.arrayOf(
    PropTypes['shape']({
      provider: PropTypes.string.isRequired
    })
  ),
  title: PropTypes.string,
  modelAliases: PropTypes.object,
  kindFilter: PropTypes.string,
  addedModelValues: PropTypes.arrayOf(PropTypes.string),
  closeOnSelect: PropTypes.bool,
  comboContext: PropTypes.object
};
