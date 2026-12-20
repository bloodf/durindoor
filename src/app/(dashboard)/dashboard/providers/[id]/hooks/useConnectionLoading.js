"use client";

import { dashboardRequest } from "../dashboardRequest";

import { requestSettings } from "@/store/settingsStore";

import { useCallback } from "react";
import { isRecord, isString } from "@/shared/utils/typeChecks.js";

import { toCodexPlanEntry, buildCodexPlanMap } from "@/shared/utils/codexPlanLabel";

import { apiKeyConnectionNames } from "../apiKeyConnectionName";

import { loadProviderTestResults } from "../components/providerTestStore";

const FETCH_CONNECTIONS_TIMEOUT_MS = 20000;

const CODEX_USAGE_FETCH_TIMEOUT_MS = 20000;

const AUTO_PING_SETTINGS_KEYS = {
  claude: "claudeAutoPing",
  codex: "codexAutoPing"
};

/**
 * Plan labels are optional. Show stored metadata while live usage refreshes,
 * without making connections wait up to 20 seconds for a slow account.
 */
async function readCodexPlans(connections) {
  const entries = await Promise.all(connections.map(async (connection) => {
    try {
      const usageRes = await dashboardRequest(`/api/usage/${connection.id}`, {
        signal: AbortSignal.timeout(CODEX_USAGE_FETCH_TIMEOUT_MS),
      });
      if (!usageRes.ok) return null;
      return toCodexPlanEntry(connection.id, await usageRes.json());
    } catch {
      return null;
    }
  }));
  return buildCodexPlanMap(entries);
}

/** Keeps ConnectionLoading requests and handlers together. */
export default function useConnectionLoading({ autoPingQueue, confirmedSettings, setConnectionLoadError, currentProviderIdRef, fetchConnectionsGenerationRef, isCompatible, providerId, setAutoPing, setCodexPlans, setConcurrencyLimit, setConnections, setEgressBucketed, setErrorRules, setLoading, setPersistedTests, setProviderApiKeyConnectionNames, setProviderNode, setProviderStickyLimit, setProviderStrategy, setProxyPools, setProxyPoolsReadyForProvider, setRetryDelay, setRpmLimit, setSelectedConnectionIds, setThinkingMode }) {
  const fetchConnections = useCallback(() => {
    const requestProviderId = providerId;
    const requestGeneration = ++fetchConnectionsGenerationRef.current;
    const isCurrentRequest = () =>
    fetchConnectionsGenerationRef.current === requestGeneration &&
    currentProviderIdRef.current === requestProviderId;
    return Promise.all([
      dashboardRequest("/api/providers", { cache: "no-store", signal: AbortSignal.timeout(FETCH_CONNECTIONS_TIMEOUT_MS) }),
      dashboardRequest("/api/provider-nodes", { cache: "no-store", signal: AbortSignal.timeout(FETCH_CONNECTIONS_TIMEOUT_MS) }),
      dashboardRequest("/api/proxy-pools?isActive=true", { cache: "no-store", signal: AbortSignal.timeout(FETCH_CONNECTIONS_TIMEOUT_MS) }),
      requestSettings({ cache: "no-store", signal: AbortSignal.timeout(FETCH_CONNECTIONS_TIMEOUT_MS) })]
      ).then(async ([connectionsRes, nodesRes, proxyPoolsRes, settingsRes]) => {
      const connectionsData = await connectionsRes.json();
      const nodesData = await nodesRes.json();
      const proxyPoolsData = await proxyPoolsRes.json();
      const settingsData = settingsRes.ok ? await settingsRes.json() : null;
      if (!isCurrentRequest()) return;
      if (!connectionsRes.ok || !Array.isArray(connectionsData?.connections)) {
        throw new Error("Connections unavailable");
      }
      if (isCompatible && (!nodesRes.ok || !Array.isArray(nodesData?.nodes))) {
        throw new Error("Provider details unavailable");
      }
      setConnectionLoadError(isRecord(settingsData) ? "" : "Provider settings could not be loaded.");
      const filtered = connectionsData.connections.filter((connection) => connection.provider === providerId);
      setConnections(filtered);
      setPersistedTests(loadProviderTestResults(filtered.map((conn) => conn.id)));
      // Prune selection with the authoritative response, in the same batch.
      setSelectedConnectionIds((prev) => prev.filter((id) => filtered.some((conn) => conn.id === id)));
      // The add dialog must not suggest a name another pasted credential already uses.
      setProviderApiKeyConnectionNames(apiKeyConnectionNames(filtered, ["apikey", "auth_token", "cookie"]));
      if (providerId === "codex" && filtered.length > 0) {
        void readCodexPlans(filtered).then((plans) => {
          if (isCurrentRequest()) setCodexPlans(plans);
        });
      } else {
        setCodexPlans({});
      }

      if (proxyPoolsRes.ok && Array.isArray(proxyPoolsData?.proxyPools)) {
        setProxyPools(proxyPoolsData.proxyPools);
      }
      if (isRecord(settingsData)) {
        // Keep confirmed maps isolated from the shared store for field-level rollbacks.
        confirmedSettings.current = { ...settingsData };
        // Load per-provider strategy override
        const override = (settingsData.providerStrategies || {})[providerId] || {};
        setProviderStrategy(isString(override.fallbackStrategy) ? override.fallbackStrategy : null);
        setProviderStickyLimit(override.stickyRoundRobinLimit != null ? String(override.stickyRoundRobinLimit) : "1");
        // Load per-provider thinking config
        const thinkingCfg = (settingsData.providerThinking || {})[providerId] || {};
        setThinkingMode(thinkingCfg.mode || "auto");
        // Load per-provider concurrency limit
        const cLimit = (settingsData.providerConcurrencyLimits || {})[providerId];
        setConcurrencyLimit(cLimit != null ? String(cLimit) : "");
        const selectedRetryDelay = (settingsData.retryDelayByProvider || {})[providerId];
        setRetryDelay(selectedRetryDelay != null ? String(selectedRetryDelay) : "auto");
        const selectedRpm = (settingsData.rpmByProvider || {})[providerId];
        setRpmLimit(selectedRpm != null ? String(selectedRpm) : "");
        // OmniRoute #10920 / #11104, adapted: egress-bucketed cooldown opt-in and
        // operator error rules for this provider.
        setEgressBucketed(Array.isArray(settingsData.egressBucketedProviders) && settingsData.egressBucketedProviders.includes(providerId));
        const rules = settingsData.providerErrorRules?.[providerId];
        setErrorRules(Array.isArray(rules) ? rules : []);
        const autoPingSettingsKey = AUTO_PING_SETTINGS_KEYS[providerId];
        const apCfg = autoPingSettingsKey ? settingsData[autoPingSettingsKey] || {} : {};
        autoPingQueue.hydrate(
          Object.entries(apCfg.connections || {}).map(([id, enabled]) => [`${providerId}:${id}`, enabled])
        );
        setAutoPing({ enabled: apCfg.enabled === true, connections: apCfg.connections || {}, schedules: apCfg.schedules || {} });
      }
      if (nodesRes.ok && Array.isArray(nodesData?.nodes)) {
        let node = nodesData.nodes.find((entry) => entry?.id === providerId) || null;

        // Newly created compatible nodes can be briefly unavailable on one worker.
        // Retry a few times before showing "Provider not found".
        if (!node && isCompatible) {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 150));
            if (!isCurrentRequest()) return;
            const retryRes = await dashboardRequest("/api/provider-nodes", {
              cache: "no-store",
              signal: AbortSignal.timeout(FETCH_CONNECTIONS_TIMEOUT_MS)
            });
            if (!retryRes.ok) continue;
            const retryData = await retryRes.json();
            node = (retryData.nodes || []).find((entry) => entry.id === providerId) || null;
            if (node) break;
          }
        }

        if (isCurrentRequest()) setProviderNode(node);
      }
    }).catch(() => {
      if (isCurrentRequest()) setConnectionLoadError("Provider connections could not be loaded.");
    }).finally(() => {
      // OAuth defaults to an explicit direct route, but must not start before
      // the selectable strict pools have either loaded or definitively failed.
      if (isCurrentRequest()) {
        setProxyPoolsReadyForProvider(requestProviderId);
        setLoading(false);
      }
    });
  }, [
    autoPingQueue, confirmedSettings, setConnectionLoadError, currentProviderIdRef, fetchConnectionsGenerationRef,
    isCompatible, providerId, setAutoPing, setCodexPlans, setConcurrencyLimit,
    setConnections, setEgressBucketed, setErrorRules, setLoading, setPersistedTests,
    setProviderApiKeyConnectionNames, setProviderNode, setProviderStickyLimit, setProviderStrategy, setProxyPools,
    setProxyPoolsReadyForProvider, setRetryDelay, setRpmLimit, setSelectedConnectionIds, setThinkingMode,
  ]);

  return { fetchConnections };
}
