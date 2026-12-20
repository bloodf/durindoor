"use client";

import api from "@/shared/utils/api";

import Link from "next/link";
import { requestSettings } from "@/store/settingsStore";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { CardSkeleton, Button, Select } from "@/shared/components";
import Modal from "@/shared/ui/components/Modal.jsx";
import { OAUTH_PROVIDERS, APIKEY_PROVIDERS } from "@/shared/constants/config";
import {
  FREE_PROVIDERS, FREE_TIER_PROVIDERS, WEB_COOKIE_PROVIDERS,
  isOpenAICompatibleProvider, isAnthropicCompatibleProvider,
} from "@/shared/constants/providers";
import { getEarliestActiveModelLock, hasModelLock } from "@/shared/utils/modelLockCountdown.js";
import { getErrorCode, getRelativeTime } from "@/shared/utils";
import { useNotificationStore } from "@/store/notificationStore";
import { isRecord } from "@/shared/utils/typeChecks.js";
import { useHeaderSearchStore } from "@/store/headerSearchStore";
import { getModelsByProviderId } from "@/shared/constants/models";
import ModelAvailabilityBadge from "./components/ModelAvailabilityBadge";
import AddCompatibleModal from "./components/AddCompatibleModal";
import LanDiscoveryPanel from "./components/LanDiscoveryPanel";
import ProviderCard from "./components/ProviderCard";
import ApiKeyProviderCard from "./components/ApiKeyProviderCard";
import ProviderTestResultsView from "./components/ProviderTestResultsView";
import { getProviderStatus, getFreeAuthTypes, getKeyCardAuthTypes, matchesProviderSearch, matchesProviderStatus, OAUTH_STATUS_AUTH_TYPES } from "./providerFilters";
import { testSummaryToast } from "./testSummaryToast";
import { resolveProviderNodeIcon } from "@/shared/utils/providerNodeIcon.js";

import { requestCollection, updateProviderConnections } from "./workflowRequests.js";

function getConnectionErrorTag(connection) {
  if (!connection) return null;

  const explicitType = connection.lastErrorType;
  if (explicitType === "runtime_error") return "RUNTIME";
  if (
  explicitType === "upstream_auth_error" ||
  explicitType === "auth_missing" ||
  explicitType === "token_refresh_failed" ||
  explicitType === "token_expired")

  return "AUTH";
  if (explicitType === "upstream_rate_limited") return "429";
  if (explicitType === "upstream_unavailable") return "5XX";
  if (explicitType === "network_error") return "NET";

  const numericCode = Number(connection.errorCode);
  if (Number.isFinite(numericCode) && numericCode >= 400)
  return String(numericCode);

  const fromMessage = getErrorCode(connection.lastError);
  if (fromMessage === "401" || fromMessage === "403") return "AUTH";
  if (fromMessage && fromMessage !== "ERR") return fromMessage;

  const msg = (connection.lastError || "").toLowerCase();
  if (
  msg.includes("runtime") ||
  msg.includes("not runnable") ||
  msg.includes("not installed"))

  return "RUNTIME";
  if (
  msg.includes("invalid api key") ||
  msg.includes("token invalid") ||
  msg.includes("revoked") ||
  msg.includes("unauthorized"))

  return "AUTH";

  return "ERR";
}

const GROUP_PREVIEW = 12;
const STATUS_OPTIONS = [
  { value: "all", label: "All" },
  { value: "active", label: "Active only" },
  { value: "deactivated", label: "Deactivated" },
  { value: "not-configured", label: "Not configured" },
];

// test-batch selects all active connections by registry group before credential
// type. Custom keys participate even when the API keys section has no cards.
function batchMode({ provider, authType }) {
  if (FREE_PROVIDERS[provider] || FREE_TIER_PROVIDERS[provider]) return "free";
  if (OAUTH_PROVIDERS[provider]) return "oauth";
  if (authType) return ["auth_token", "api_key"].includes(authType) ? "apikey" : authType;
  if (!APIKEY_PROVIDERS[provider] && (isOpenAICompatibleProvider(provider) || isAnthropicCompatibleProvider(provider))) return null;
  return "apikey";
}

const BATCH_ACTIONS = [
  ["oauth", "Test all OAuth connections"],
  ["apikey", "Test all API Key connections"],
  ["free", "Test all Free provider connections"],
];

function ProviderGroup({ title, entries, preview, children }) {
  const [expanded, setExpanded] = useState(false);
  if (!entries.length) return null;
  const canExpand = preview && entries.length > GROUP_PREVIEW;
  const visible = canExpand && !expanded ? entries.slice(0, GROUP_PREVIEW) : entries;
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-baseline gap-2 text-sm font-semibold text-dd-text">
          {title}
          <span className="text-xs font-normal tabular-nums text-dd-muted">{entries.length}</span>
        </h2>
        <div className="flex flex-wrap items-center gap-1">
          {canExpand && (
            <Button size="sm" variant="ghost" aria-expanded={expanded}
              onClick={() => setExpanded((current) => !current)} iconRight={expanded ? "expand_less" : "expand_more"}>
              {expanded ? "Show fewer" : `Show all ${entries.length}`}
            </Button>
          )}
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-2">
        {visible.map(children)}
      </div>
    </section>
  );
}

export default function ProvidersPage() {
  const [loadError, setLoadError] = useState("");
  const [toggleErrors, setToggleErrors] = useState([]);
  const pendingProviders = useRef(new Set());
  const [savingProviders, setSavingProviders] = useState([]);
  const [connections, setConnections] = useState([]);
  const [providerNodes, setProviderNodes] = useState([]);
  const [disabledFreeProviders, setDisabledFreeProviders] = useState([]);
  const [savingFreeProviders, setSavingFreeProviders] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [addingType, setAddingType] = useState(null);
  const [testingMode, setTestingMode] = useState(null);
  const [testResults, setTestResults] = useState(null);
  const [selectedStatus, setSelectedStatus] = useState(null);
  const notify = useNotificationStore();
  const searchQuery = useHeaderSearchStore((s) => s.query);
  const setSearchQuery = useHeaderSearchStore((s) => s.setQuery);
  const searching = Boolean(searchQuery.trim());
  // Start with configured accounts. A new installation or a search needs the
  // whole catalog unless the operator has deliberately picked a status.
  const providerFilter = selectedStatus ?? (searching || !connections.some((row) => row.isActive !== false) ? "all" : "active");
  const preview = providerFilter !== "active" && !searching;
  const registerSearch = useHeaderSearchStore((s) => s.register);
  const unregisterSearch = useHeaderSearchStore((s) => s.unregister);

  useEffect(() => {
    registerSearch("Find a provider or model…");
    return () => unregisterSearch();
  }, [registerSearch, unregisterSearch]);

  const connectionsByProvider = useMemo(() => {
    const byProvider = new Map();
    for (const connection of connections) {
      const rows = byProvider.get(connection.provider) || [];
      rows.push(connection);
      byProvider.set(connection.provider, rows);
    }
    return byProvider;
  }, [connections]);

  const matchSearch = (name, providerId) => !searching ||
    matchesProviderSearch(name, searchQuery, providerId, getModelsByProviderId(providerId));

  const sortByPriority = (entries, authType) =>
    [...entries].sort(([ka, a], [kb, b]) => {
      const priority = (a.priority ?? 999) - (b.priority ?? 999);
      if (priority !== 0) return priority;
      const hasConnection = (key) => Number(getProviderStats(key, authType).total > 0);
      return hasConnection(kb) - hasConnection(ka) || (a.name || "").localeCompare(b.name || "");
    });

  const fetchData = useCallback(async ({ background = false } = {}) => {
    if (!background) setLoading(true);
    try {
      const [loadedConnections, nodes, settings] = await Promise.all([
        requestCollection("/api/providers", "connections"),
        requestCollection("/api/provider-nodes", "nodes"),
        requestSettings().then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.error || "Failed to load settings"); return body; }),
      ]);
      if (!loadedConnections.every(isRecord) || !nodes.every(isRecord) || !isRecord(settings)) {
        throw new Error("Incomplete provider configuration.");
      }
      setConnections(loadedConnections);
      setProviderNodes(nodes);
      setDisabledFreeProviders(Array.isArray(settings.disabledFreeProviders) ? settings.disabledFreeProviders : []);
      setLoaded(true);
      setLoadError("");
      setToggleErrors([]);
    } catch (error) { setLoadError(error.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { Promise.resolve().then(fetchData); }, [fetchData]);

  const getProviderStats = (providerId, authType) => {
    const authTypes = Array.isArray(authType) ? authType : [authType];
    const providerConnections = (connectionsByProvider.get(providerId) || []).filter(
      (connection) => authTypes.includes(connection.authType)
    );
    const enabled = providerConnections.filter((connection) => connection.isActive !== false);
    const getEffectiveStatus = (connection) => (
      connection.testStatus === "unavailable" && hasModelLock(connection) && !getEarliestActiveModelLock(connection)
        ? "active"
        : connection.testStatus
    );
    const connected = enabled.filter((connection) => ["active", "success"].includes(getEffectiveStatus(connection))).length;
    const errorConns = enabled.filter((connection) =>
      ["error", "expired", "reauth_required", "unavailable"].includes(getEffectiveStatus(connection))
    );

    const error = errorConns.length;
    const total = providerConnections.length;
    const allDisabled = total > 0 && enabled.length === 0;

    const latestError = errorConns.sort(
      (a, b) => new Date(b.lastErrorAt || 0) - new Date(a.lastErrorAt || 0)
    )[0];
    const errorCode = latestError ? getConnectionErrorTag(latestError) : null;
    const errorTime = latestError?.lastErrorAt ?
    getRelativeTime(latestError.lastErrorAt) :
    null;

    return { connected, error, total, errorCode, errorTime, allDisabled };
  };

  // Toggle all connections for a provider on/off. authType may be a single
  // string or an array (kiro counts oauth + api_key/apikey together).
  const handleToggleProvider = async (providerId, authType, newActive, retryRows) => {
    if (pendingProviders.current.has(providerId)) return;
    pendingProviders.current.add(providerId);
    setSavingProviders([...pendingProviders.current]);
    const authTypes = Array.isArray(authType) ? authType : [authType];
    const matches = (c) => c.provider === providerId && authTypes.includes(c.authType);
    const providerConns = retryRows ?? connections.filter(matches);
    const report = (error) => setToggleErrors((previous) => {
      const others = previous.filter((item) => item.providerId !== providerId);
      return error ? [...others, { ...error, providerId }] : others;
    });
    try {
      const { accepted, failed } = await updateProviderConnections(providerConns, newActive);
      setConnections((prev) => prev.map((c) => accepted.includes(c.id) ? { ...c, isActive: newActive } : c));
      report(failed.length ? {
        message: `${failed.length} of ${providerConns.length} connections could not be ${newActive ? "enabled" : "disabled"}. Their previous state is retained.`,
        retry: () => handleToggleProvider(providerId, authType, newActive, failed),
      } : null);
      try {
        const verified = await requestCollection("/api/providers", "connections");
        // Different providers can save at once. A slower verification may
        // predate a later write, so reconcile only this switch’s accounts.
        const rows = verified.filter(matches);
        setConnections((prev) => [...prev.filter((row) => !matches(row)), ...rows]);
      } catch (error) {
        report({ message: `Connection state could not be verified after the write. ${error.message}`, retry: fetchData });
      }
    } finally {
      pendingProviders.current.delete(providerId);
      setSavingProviders([...pendingProviders.current]);
    }
  };

  const handleToggleFreeNoAuth = async (providerId, enabled) => {
    if (savingFreeProviders) return;
    setSavingFreeProviders(true);
    const previous = disabledFreeProviders;
    const next = enabled ?
    previous.filter((id) => id !== providerId) :
    Array.from(new Set([...previous, providerId]));

    setDisabledFreeProviders(next);
    try {
      const res = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ disabledFreeProviders: next })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      setDisabledFreeProviders(
        Array.isArray(data.disabledFreeProviders) ?
        data.disabledFreeProviders :
        next
      );
      notify.success(`${enabled ? "Enabled" : "Disabled"} ${providerId}`);
    } catch (error) {
      setDisabledFreeProviders(previous);
      console.error("Error saving free provider toggle:", error);
      notify.error(error.message || "Failed to save provider toggle");
    } finally {
      setSavingFreeProviders(false);
    }
  };

  const isFreeNoAuthEnabled = (providerId) => {
    return !disabledFreeProviders.includes(providerId);
  };

  const handleBatchTest = async (mode, providerId = null) => {
    if (testingMode) return;
    setTestingMode(mode === "provider" ? providerId : mode);
    setTestResults(null);
    try {
      const data = await api.post("/api/providers/test-batch", { mode, providerId }).catch((error) => {
        if (error.body) return error.body;
        throw error;
      });
      setTestResults(data);
      if (data.summary) {
        const { level, message } = testSummaryToast(data.summary);
        notify[level](message);
      }
    } catch (error) {
      setTestResults({ error: "Test request failed" });
      notify.error("Provider test failed");
    } finally {
      setTestingMode(null);
    }
  };

  const matchStatus = (key, authTypes, noAuth = false) =>
  providerFilter === "all" ||
  matchesProviderStatus(
    providerFilter,
    getProviderStatus(
      connectionsByProvider.get(key) || [],
      key,
      authTypes,
      noAuth,
      disabledFreeProviders
    )
  );

  const customNodes = providerNodes.filter((node) =>
    node.type === "openai-compatible" || node.type === "anthropic-compatible"
  );
  const compatibleNodes = customNodes
    .filter((node) => (matchSearch(node.name, node.id) || matchesProviderSearch(node.prefix, searchQuery)) && matchStatus(node.id, "apikey"))
    .map((node) => ({
      id: node.id,
      name: node.name || (node.type === "anthropic-compatible" ? "Anthropic Compatible" : "OpenAI Compatible"),
      ...resolveProviderNodeIcon(node),
      apiType: node.apiType,
      iconUrl: node.iconUrl,
    }));

  const oauthEntries = sortByPriority(
    Object.entries(OAUTH_PROVIDERS).filter(
      ([key, info]) =>
      !info.hidden &&
      matchSearch(info.name, key) &&
      matchStatus(key, OAUTH_STATUS_AUTH_TYPES, info.noAuth)
    ),
    OAUTH_STATUS_AUTH_TYPES
  );
  const freeEntries = Object.entries(FREE_PROVIDERS).
  filter(
    ([key, info]) =>
    !info.hidden &&
    matchSearch(info.name, key) &&
    matchStatus(key, getFreeAuthTypes(key, info), info.noAuth)
  ).
  sort(([, a], [, b]) => (b.noAuth ? 1 : 0) - (a.noAuth ? 1 : 0));
  const freeTierEntries = sortByPriority(
    Object.entries(FREE_TIER_PROVIDERS).filter(
      ([key, info]) =>
      !info.hidden &&
      matchSearch(info.name, key) &&
      (info.serviceKinds ?? ["llm"]).includes("llm") &&
      matchStatus(key, getKeyCardAuthTypes(info.authType ?? "apikey"), info.noAuth)
    ),
    getKeyCardAuthTypes("apikey")
  ).sort(([, a], [, b]) => (b.noAuth ? 1 : 0) - (a.noAuth ? 1 : 0));
  // Web Cookie Providers: filter with search and sort by priority
  const webCookieEntries = sortByPriority(
    Object.entries(WEB_COOKIE_PROVIDERS).filter(
      ([key, info]) => !info.hidden && matchSearch(info.name, key) && matchStatus(key, "cookie", info.noAuth)
    ),
    "cookie"
  );
  // API Key: connected providers first, then alphabetical by name.
  // Agent-only providers (e.g. Devin) are shown once an account is connected
  // even though they are not LLM chat providers.
  // NOTE: pass noAuth=false here on purpose. Local no-auth infra in the apikey
  // category (lm-studio, llama-cpp, docker-model-runner, 9router, ...) must NOT
  // be reported as "active" until it actually has a connection — otherwise the
  // default "Active only" view lists a wall of unconnected local providers.
  // Genuine free no-auth CLOUD providers live in the free/freeTier categories,
  // which keep their own noAuth-active behavior above.
  const browserEntries = Object.entries(APIKEY_PROVIDERS).filter(([key, info]) => key === "adobe-firefly-web" && matchSearch(info.name, key) && matchStatus(key, "none"));
  const keyAuthTypes = getKeyCardAuthTypes("apikey");
  const apikeyEntries = Object.entries(APIKEY_PROVIDERS).
  filter(
    ([key, info]) =>
    !info.hidden && key !== "adobe-firefly-web" && (
    (info.serviceKinds ?? ["llm"]).includes("llm") ||
    getProviderStats(key, keyAuthTypes).total > 0) &&
    matchSearch(info.name, key) &&
    matchStatus(key, keyAuthTypes)
  ).
  sort(([ka, a], [kb, b]) => {
    const ca = getProviderStats(ka, keyAuthTypes).total > 0 ? 0 : 1;
    const cb = getProviderStats(kb, keyAuthTypes).total > 0 ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return (a.name || "").localeCompare(b.name || "");
  });

  const freeProviders = [...freeEntries, ...freeTierEntries.filter(([key]) => !Object.hasOwn(FREE_PROVIDERS, key))];
  const resultCount = compatibleNodes.length + oauthEntries.length + freeProviders.length +
    apikeyEntries.length + browserEntries.length + webCookieEntries.length;

  const resetFilters = () => {
    setSelectedStatus("all");
    setSearchQuery("");
  };
  const onCreated = (node) => {
    setProviderNodes((previous) => [node, ...previous]);
    setAddingType(null);
    // A new node has no connection, so "Active only" would hide it.
    resetFilters();
  };

  const batchActions = !searching && ["active", "all"].includes(providerFilter)
    ? BATCH_ACTIONS.filter(([mode]) => connections.some((row) => row.isActive && batchMode(row) === mode))
    : [];
  const renderKeyCard = (key, info, authType = "apikey") => {
    const scope = authType === "compatible" ? "apikey" : getKeyCardAuthTypes(authType);
    return (
      <ApiKeyProviderCard
        key={key}
        providerId={key}
        saving={savingProviders.includes(key)}
        provider={info}
        stats={getProviderStats(key, scope)}
        authType={authType}
        onToggle={(active) => handleToggleProvider(key, scope, active)}
      />
    );
  };

  if (loading) {
    return <div className="flex flex-col gap-4"><CardSkeleton /><CardSkeleton /></div>;
  }

  return (
    <div className="flex min-w-0 flex-col gap-4 text-dd-text">
      <h1 className="sr-only">Providers</h1>
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger">
          {loaded ? "Showing last confirmed configuration." : "Provider configuration could not be loaded."} {loadError}
          <Button size="sm" icon="refresh" onClick={() => fetchData()}>Retry</Button>
        </div>
      )}
      {toggleErrors.map(({ providerId, message, retry }) => (
        <div key={providerId} role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger">
          <span className="min-w-0 flex-1 basis-48 break-words"><strong>{providerId}</strong> · {message}</span>
          <Button size="sm" icon="refresh" disabled={savingProviders.includes(providerId)} onClick={retry}>Retry</Button>
        </div>
      ))}
      {loaded && <>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Select
            aria-label="Provider status"
            value={providerFilter}
            onChange={(event) => setSelectedStatus(event.target.value)}
            options={STATUS_OPTIONS}
            className="w-44 max-w-full"
          />
          <span className="text-xs tabular-nums text-dd-muted" role="status" title="Connection status does not verify inference.">
            {resultCount} {resultCount === 1 ? "provider" : "providers"}
          </span>
          <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-2">
            <span className="text-xs text-dd-muted">Add custom</span>
            <Button size="sm" icon="add" variant="secondary" aria-label="Add OpenAI Compatible" onClick={() => setAddingType("openai")}>
              OpenAI
            </Button>
            <Button size="sm" icon="add" variant="secondary" aria-label="Add Anthropic Compatible" onClick={() => setAddingType("anthropic")}>
              Anthropic
            </Button>
            {connections.length > 0 && <ModelAvailabilityBadge />}
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          {!customNodes.length && !searching && !connections.length && (
            <p className="text-xs text-dd-muted">No custom providers yet. Choose an API format above or discover a local server.</p>
          )}
          <LanDiscoveryPanel defaultOpen={false} onAdded={() => { resetFilters(); fetchData({ background: true }); }} />
        </div>

        {batchActions.length > 0 && (
          <div role="group" aria-label="Test active connections" className="flex flex-wrap items-center gap-1">
            {batchActions.map(([mode, label]) => (
              <Button key={mode} size="sm" variant="ghost" icon="play_arrow"
                disabled={!!testingMode} loading={testingMode === mode}
                title={label} aria-label={label} onClick={() => handleBatchTest(mode)}>
                {testingMode === mode ? "Testing…" : label}
              </Button>
            ))}
          </div>
        )}

        {!resultCount && (
          <div className="flex flex-wrap items-center justify-center gap-3 rounded-dd border border-dashed border-dd-border p-4">
            <p className="text-sm text-dd-muted">No providers match current filters</p>
            <Button size="sm" variant="secondary" onClick={resetFilters}>Show all providers</Button>
          </div>
        )}

        <ProviderGroup title="Custom providers" entries={compatibleNodes}>
          {(info) => renderKeyCard(info.id, info, "compatible")}
        </ProviderGroup>
        <ProviderGroup title="OAuth" entries={oauthEntries} preview={preview}>
          {([key, info]) => (
            <ProviderCard
              key={key}
              providerId={key}
              saving={savingProviders.includes(key)}
              provider={info}
              stats={getProviderStats(key, OAUTH_STATUS_AUTH_TYPES)}
              authType="oauth"
              onToggle={(active) => handleToggleProvider(key, OAUTH_STATUS_AUTH_TYPES, active)}
            />
          )}
        </ProviderGroup>
        <ProviderGroup title="API keys" entries={apikeyEntries} preview={preview}>
          {([key, info]) => renderKeyCard(key, info)}
        </ProviderGroup>
        <ProviderGroup title="Free tier" entries={freeProviders} preview={preview}>
          {([key, info]) => {
            if (!Object.hasOwn(FREE_PROVIDERS, key)) return renderKeyCard(key, info, info.authType ?? "apikey");
            const authTypes = getFreeAuthTypes(key, info);
            return (
              <ProviderCard
                key={key}
                providerId={key}
                saving={savingProviders.includes(key)}
                provider={info}
                stats={getProviderStats(key, authTypes)}
                authType="free"
                noAuthEnabled={isFreeNoAuthEnabled(key)}
                savingNoAuth={savingFreeProviders}
                onToggle={(active) => handleToggleProvider(key, authTypes, active)}
                onToggleNoAuth={(enabled) => handleToggleFreeNoAuth(key, enabled)}
              />
            );
          }}
        </ProviderGroup>
        {browserEntries.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">Operator browser profiles</h2>
            {browserEntries.map(([key, info]) => (
              <Link key={key} href={`/dashboard/providers/${key}`} className="rounded-dd border border-dd-border bg-dd-surface p-3 hover:border-dd-accent">
                <h3 className="text-sm font-semibold">{info.name}</h3>
                <p className="mt-1 text-xs text-dd-muted">Experimental, operator-mapped image/video. Disabled until explicitly enabled on a private connection. Setup opens on this host and requires a display. Live compatibility and entitlement are unknown.</p>
              </Link>
            ))}
          </section>
        )}
        <ProviderGroup title="Web cookies" entries={webCookieEntries} preview={preview}>
          {([key, info]) => renderKeyCard(key, info, "cookie")}
        </ProviderGroup>
      </>}

      {addingType && (
        <AddCompatibleModal variant={addingType} isOpen onClose={() => setAddingType(null)} onCreated={onCreated} />
      )}
      <Modal open={!!testResults} title="Test Results" onClose={() => setTestResults(null)} size="lg">
        {testResults && <ProviderTestResultsView results={testResults} />}
      </Modal>
    </div>
  );
}
