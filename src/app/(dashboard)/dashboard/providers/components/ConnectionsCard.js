"use client";

import api from "@/shared/utils/api.js";
import { isBoolean, isRecord, isString } from "@/shared/utils/typeChecks.js";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import { requestSettings } from "@/store/settingsStore";

import { useState, useEffect, useCallback, useRef } from "react";
import { getConnectionErrorDisplay, getStatusVariant as getConnectionStatusVariant, replaceUpdatedConnections } from "@/shared/utils/connectionStatus";
import { sortConnectionsByAvailability, persistConnectionOrder } from "@/shared/utils/connectionReorder";
import { providerValidationOutcome } from "@/shared/utils/providerValidationOutcome";
import { isGooglePseProvider, isGooglePseReadyForSave, buildGooglePseProviderSpecificData, buildGooglePseValidationPayload } from "@/shared/utils/googlePseProviderSpecificData.js";
import PropTypes from "prop-types";
import { Card, Badge, Button, Modal, Select, Toggle, EditConnectionModal, ConfirmModal } from "@/shared/components";
import { isSystemoneCompatibleProvider } from "@/shared/constants/providers";
import HostAwareAddApiKeyModal from "../[id]/AddApiKeyModal";
import { getEarliestActiveModelLock, hasModelLock } from "@/shared/utils/modelLockCountdown.js";


// ── CooldownTimer ──────────────────────────────────────────────
function CooldownTimer({ until }) {
  const [remaining, setRemaining] = useState("");

  useEffect(() => {
    const update = () => {
      const diff = new Date(until).getTime() - Date.now();
      if (diff <= 0) {setRemaining("");return;}
      const s = Math.floor(diff / 1000);
      if (s < 60) setRemaining(`${s}s`);else
      if (s < 3600) setRemaining(`${Math.floor(s / 60)}m ${s % 60}s`);else
      setRemaining(`${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m`);
    };
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [until]);

  if (!remaining) return null;
  return <span className="text-xs text-dd-warning font-mono">⏱ {remaining}</span>;
}

CooldownTimer.propTypes = { until: PropTypes.string.isRequired };

// ── ConnectionRow ──────────────────────────────────────────────
function ConnectionRow({ connection, proxyPools, isOAuth, isFirst, isLast, onMoveUp, onMoveDown, onToggleActive, onUpdateProxy, onEdit, onDelete }) {
  const [showProxyDropdown, setShowProxyDropdown] = useState(false);
  const [updatingProxy, setUpdatingProxy] = useState(false);
  const [modelLockUntil, setModelLockUntil] = useState(null);
  const isCooldown = modelLockUntil !== null;
  const proxyDropdownRef = useRef(null);

  const proxyPoolMap = new Map((proxyPools || []).map((p) => [p.id, p]));
  const boundProxyPoolId = connection.providerSpecificData?.proxyPoolId || null;
  const boundProxyPool = boundProxyPoolId ? proxyPoolMap.get(boundProxyPoolId) : null;
  const hasLegacyProxy = connection.providerSpecificData?.connectionProxyEnabled === true && !!connection.providerSpecificData?.connectionProxyUrl;
  const hasAnyProxy = !!boundProxyPoolId || hasLegacyProxy;

  const proxyDisplayText = boundProxyPool
    ? `Pool: ${boundProxyPool.name}`
    : boundProxyPoolId ? `Pool: ${boundProxyPoolId} (inactive/missing)`
      : hasLegacyProxy ? "Legacy proxy" : "";

  let maskedProxyUrl = "";
  const rawProxyUrl = boundProxyPool?.proxyUrl || connection.providerSpecificData?.connectionProxyUrl;
  if (rawProxyUrl) {
    try {
      const proxy = new URL(rawProxyUrl);
      if (proxy.host) maskedProxyUrl = `${proxy.protocol}//${proxy.host}`;
    } catch { /* Omit unparseable values from the summary. */ }
  }

  const noProxyText = boundProxyPool?.noProxy || connection.providerSpecificData?.connectionNoProxy || "";
  const proxyBadgeVariant = boundProxyPool?.isActive === true ? "success" : boundProxyPoolId || hasLegacyProxy ? "error" : "default";

  useEffect(() => {
    const check = () => setModelLockUntil(getEarliestActiveModelLock(connection));
    check();
    const t = hasModelLock(connection) ? setInterval(check, 1000) : null;
    return () => {if (t) clearInterval(t);};
  }, [connection]);

  useEffect(() => {
    if (!showProxyDropdown) return;
    const handler = (e) => {
      if (proxyDropdownRef.current && !proxyDropdownRef.current.contains(e.target))
      setShowProxyDropdown(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showProxyDropdown]);

  const effectiveStatus = connection.testStatus === "unavailable" && !isCooldown ? "active" : connection.testStatus;

  const getStatusVariant = () => getConnectionStatusVariant(connection.isActive, effectiveStatus);
  const errorDisplay = getConnectionErrorDisplay(connection);

  const displayName = connection.name || (isOAuth && (connection.email || connection.displayName))
    || connection.id || "Connection";

  const handleSelectProxy = async (poolId) => {
    setUpdatingProxy(true);
    try {await onUpdateProxy(poolId === "__none__" ? null : poolId);} finally
    {setUpdatingProxy(false);setShowProxyDropdown(false);}
  };

  return (
    <div className="group grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 py-2 @xl:grid-cols-[minmax(0,1fr)_auto_auto]">
      <div className="flex min-w-0 items-start gap-2">
        <span aria-hidden="true" className="material-symbols-outlined text-base text-dd-muted">{isOAuth ? "lock" : "key"}</span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <p className="max-w-full truncate text-sm font-medium" title={displayName}>{displayName}</p>
            <Badge variant={getStatusVariant()} size="sm" dot>
              {connection.isActive === false ? "disabled" : effectiveStatus || "Unknown"}
            </Badge>
            {connection.priority != null && !(isFirst && isLast) && <span className="text-xs text-dd-muted">#{connection.priority}</span>}
            {isCooldown && connection.isActive !== false && <CooldownTimer until={modelLockUntil} />}
          </div>
          {errorDisplay && (
            <p className="mt-1 break-words text-xs text-dd-danger">
              {errorDisplay.reason}{errorDisplay.time ? ` · ${errorDisplay.time}` : ""}
            </p>
          )}
          {hasAnyProxy && (
            <details className="mt-1 min-w-0 text-xs text-dd-muted">
              <summary className="cursor-pointer break-words">
                <Badge variant={proxyBadgeVariant} size="sm">Proxy</Badge> {proxyDisplayText}
              </summary>
              {maskedProxyUrl && <code className="block break-all">{maskedProxyUrl}</code>}
              {noProxyText && <p className="break-words">no_proxy: {noProxyText}</p>}
            </details>
          )}
        </div>
      </div>
      <div className="col-span-2 row-start-2 flex min-w-0 flex-wrap items-center justify-end @xl:col-span-1 @xl:col-start-2 @xl:row-start-1">
        {!(isFirst && isLast) && (
          <>
            <IconButton size="sm" label={`Move ${displayName} up`} icon="keyboard_arrow_up" onClick={onMoveUp} disabled={isFirst} />
            <IconButton size="sm" label={`Move ${displayName} down`} icon="keyboard_arrow_down" onClick={onMoveDown} disabled={isLast} />
          </>
        )}
        {proxyPools.length > 0 && (
          <div className="relative" ref={proxyDropdownRef}>
            <IconButton size="sm" icon={updatingProxy ? "progress_activity" : "lan"} label={`Proxy for ${displayName}`}
              aria-expanded={showProxyDropdown} className={hasAnyProxy ? "text-dd-accent" : ""}
              onClick={() => setShowProxyDropdown((visible) => !visible)} disabled={updatingProxy} />
            {showProxyDropdown && (
              <div className="absolute right-0 top-full z-50 mt-1 max-h-60 w-32 overflow-auto rounded-dd border border-dd-border bg-dd-surface py-1 shadow-lg">
                <button type="button" disabled={updatingProxy} onClick={() => handleSelectProxy("__none__")}
                  className={`w-full px-3 py-1.5 text-left text-xs hover:bg-dd-surface-2 ${!boundProxyPoolId ? "font-medium text-dd-accent" : "text-dd-text"}`}>None</button>
                {proxyPools.map((pool) => (
                  <button key={pool.id} type="button" disabled={updatingProxy} onClick={() => handleSelectProxy(pool.id)}
                    className={`w-full break-words px-3 py-1.5 text-left text-xs hover:bg-dd-surface-2 ${boundProxyPoolId === pool.id ? "font-medium text-dd-accent" : "text-dd-text"}`}>{pool.name}</button>
                ))}
              </div>
            )}
          </div>
        )}
        <IconButton size="sm" label={`Edit ${displayName}`} icon="edit" onClick={onEdit} />
        <IconButton size="sm" label={`Delete ${displayName}`} icon="delete" onClick={onDelete} className="hover:text-dd-danger" />
      </div>
      <div className="col-start-2 row-start-1 @xl:col-start-3">
        <Toggle size="sm" checked={connection.isActive ?? true} onChange={onToggleActive}
          ariaLabel={`${connection.isActive ?? true ? "Disable" : "Enable"} ${displayName}`} title={connection.isActive === false ? "Enable" : "Disable"} />
      </div>
    </div>
  );

}

ConnectionRow.propTypes = {
  connection: PropTypes['shape']({
    id: PropTypes.string,
    name: PropTypes.string,
    email: PropTypes.string,
    displayName: PropTypes.string,
    testStatus: PropTypes.string,
    isActive: PropTypes.bool,
    lastError: PropTypes.string,
    autoDisabledReason: PropTypes.string,
    autoDisabledAt: PropTypes.string,
    priority: PropTypes.number
  }).isRequired,
  proxyPools: PropTypes.array,
  isOAuth: PropTypes.bool.isRequired,
  isFirst: PropTypes.bool.isRequired,
  isLast: PropTypes.bool.isRequired,
  onMoveUp: PropTypes.func.isRequired,
  onMoveDown: PropTypes.func.isRequired,
  onToggleActive: PropTypes.func.isRequired,
  onUpdateProxy: PropTypes.func,
  onEdit: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired
};

// ── AddApiKeyModal ─────────────────────────────────────────────
function AddApiKeyModal({ isOpen, provider, providerName, credentialOptional = false, proxyPools, error, onSave, onClose }) {
  const NONE = "__none__";
  const [formData, setFormData] = useState({ name: "", apiKey: "", priority: 1, proxyPoolId: NONE, cx: "" });
  const credentialLabel = credentialOptional ? "API Key (optional)" : "API Key";

  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState(null);
  const [saving, setSaving] = useState(false);

  const handleValidate = async () => {
    if ((!credentialOptional && !formData.apiKey) || !isGooglePseReadyForSave(provider, formData.cx)) return;
    setValidating(true);
    try {
      const data = await api.post("/api/providers/validate", buildGooglePseValidationPayload(provider, formData.apiKey, formData.cx));
      setValidationResult(providerValidationOutcome(data));
    } catch (error) {setValidationResult(error.status && error.body ? providerValidationOutcome(error.body) : "failed");} finally
    {setValidating(false);}
  };

  const handleSubmit = async () => {
    if (!provider || (!credentialOptional && !formData.apiKey) || !isGooglePseReadyForSave(provider, formData.cx)) return;
    setSaving(true);
    try {
      let isValid = false;
      try {
        setValidating(true);setValidationResult(null);
        const data = await api.post("/api/providers/validate", buildGooglePseValidationPayload(provider, formData.apiKey, formData.cx));
        isValid = !!data?.valid && !data?.skipped;
        setValidationResult(providerValidationOutcome(data));
      } catch (error) {
        isValid = !!error.body?.valid;
        setValidationResult(error.status && error.body ? providerValidationOutcome(error.body) : "failed");
      } finally {setValidating(false);}
      const providerSpecificData = isGooglePseProvider(provider) ? buildGooglePseProviderSpecificData(formData.cx) : undefined;
      await onSave({
        name: formData.name,
        apiKey: formData.apiKey,
        priority: formData.priority,
        proxyPoolId: formData.proxyPoolId === NONE ? null : formData.proxyPoolId,
        testStatus: isValid ? "active" : "unknown",
        ...(providerSpecificData ? { providerSpecificData } : null)
      });
    } finally {setSaving(false);}
  };

  if (!provider) return null;

  return (
    <Modal isOpen={isOpen} title={credentialOptional ? `Add ${providerName || provider} Connection` : `Add ${providerName || provider} API Key`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {error && <p role="alert" className="text-sm text-dd-danger">{error}</p>}
        {credentialOptional && <p className="text-sm text-dd-muted">Guarded System One server URLs use direct egress. Outbound proxy pools are unsupported.</p>}
        <div>
          <label htmlFor="connection-name" className="text-xs text-dd-muted mb-1 block">Name</label>
          <input id="connection-name" className="w-full px-3 py-2 text-sm border border-dd-border rounded-lg bg-dd-surface focus:outline-none focus:border-dd-accent" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} placeholder="Production Key" />
        </div>
        <div className="flex gap-2">
          <div className="flex-1">
            <label htmlFor="connection-credential" className="text-xs text-dd-muted mb-1 block">{credentialLabel}</label>
            <input id="connection-credential" type="password" className="w-full px-3 py-2 text-sm border border-dd-border rounded-lg bg-dd-surface focus:outline-none focus:border-dd-accent" value={formData.apiKey} onChange={(e) => setFormData({ ...formData, apiKey: e.target.value })} />
          </div>
          <div className="pt-6">
            <Button onClick={handleValidate} disabled={(!credentialOptional && !formData.apiKey) || !isGooglePseReadyForSave(provider, formData.cx) || validating || saving} variant="secondary">
              {validating ? "Checking..." : "Check"}
            </Button>
          </div>
        </div>
        {isGooglePseProvider(provider) &&
        <div>
            <label htmlFor="connection-search-engine-id" className="text-xs text-dd-muted mb-1 block">Search Engine ID (cx)</label>
            <input id="connection-search-engine-id" className="w-full px-3 py-2 text-sm border border-dd-border rounded-lg bg-dd-surface focus:outline-none focus:border-dd-accent" value={formData.cx} onChange={(e) => setFormData({ ...formData, cx: e.target.value })} placeholder="e.g. 0123456789:abcdefg" />
          </div>
        }
        {validationResult &&
        <Badge variant={validationResult === "success" ? "success" : validationResult === "skipped" || validationResult === "unavailable" ? "default" : "error"}>
            {validationResult === "success" ? "Valid" : validationResult === "skipped" ? "Skipped — unverified" : validationResult === "unavailable" ? "Unavailable" : "Invalid"}
          </Badge>
        }
        {validationResult === "skipped" ? <p role="status" className="text-xs text-dd-muted">You can save this credential without verification.</p> : null}
        <div>
          <label htmlFor="connection-priority" className="text-xs text-dd-muted mb-1 block">Priority</label>
          <input id="connection-priority" type="number" min="1" className="w-full px-3 py-2 text-sm border border-dd-border rounded-lg bg-dd-surface focus:outline-none focus:border-dd-accent" value={formData.priority} onChange={(e) => setFormData({ ...formData, priority: e.target.value === "" ? "" : Number.parseInt(e.target.value, 10) })} onBlur={() => setFormData((prev) => ({ ...prev, priority: Number.isInteger(prev.priority) && prev.priority > 0 ? prev.priority : 1 }))} />
        </div>
        <Select label="Proxy Pool" disabled={credentialOptional} value={formData.proxyPoolId} onChange={(e) => setFormData({ ...formData, proxyPoolId: e.target.value })}
        options={[{ value: NONE, label: "None" }, ...(credentialOptional ? [] : proxyPools || []).map((p) => ({ value: p.id, label: p.name }))]} />
        <div className="flex gap-2">
          <Button onClick={handleSubmit} fullWidth disabled={!formData.name || (!credentialOptional && !formData.apiKey) || !isGooglePseReadyForSave(provider, formData.cx) || saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
          <Button onClick={onClose} variant="ghost" fullWidth>Cancel</Button>
        </div>
      </div>
    </Modal>);

}

AddApiKeyModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  provider: PropTypes.string,
  providerName: PropTypes.string,
  credentialOptional: PropTypes.bool,
  proxyPools: PropTypes.array,
  error: PropTypes.string,
  onSave: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired
};

// ── ConnectionsCard ────────────────────────────────────────────
// Self-contained card: fetches, displays and manages all connections for a provider.
export default function ConnectionsCard({ providerId, isOAuth, onAccountsChange }) {
  const [confirmed, setConnections] = useState(null);
  const connections = confirmed ?? [];
  const pendingRead = useRef(null);
  const [readErrors, setReadErrors] = useState([]);
  const [actionError, setActionError] = useState("");
  const [proxyPools, setProxyPools] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [addError, setAddError] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedConnection, setSelectedConnection] = useState(null);
  const [providerStrategy, setProviderStrategy] = useState(null);
  const [providerStickyLimit, setProviderStickyLimit] = useState("1");
  const [confirmState, setConfirmState] = useState(null);

  // Model tests need the current account choices, never the rest of the
  // connection record. Edits, toggles and removals update both cards together.
  useEffect(() => {
    onAccountsChange?.(confirmed?.filter((item) => item.provider === providerId)
      .map(({ id, name, provider, isActive }) => ({ id, name, provider, isActive })) ?? null);
  }, [onAccountsChange, confirmed, providerId]);

  // Fail each read independently. Missing optional settings or pools must not
  // turn a confirmed account list into an empty state.
  const fetch_ = useCallback(async () => {
    pendingRead.current?.abort();
    const controller = new AbortController();
    pendingRead.current = controller;
    const { signal } = controller;
    const options = { cache: "no-store", signal, defaultHeaders: false };
    const failed = [];
    const [accounts, pools, settings] = await Promise.allSettled([
      api.get("/api/providers", options),
      api.get("/api/proxy-pools?isActive=true", options),
      requestSettings({ cache: "no-store", signal }).then((res) => res.ok ? res.json() : null),
    ]);
    if (signal.aborted) return;
    const rows = accounts.status === "fulfilled" && accounts.value?.connections;
    if (Array.isArray(rows)) {
      const valid = rows.filter((item) => isRecord(item) && isString(item.id) && item.id.trim() &&
        isString(item.provider) && (item.name == null || isString(item.name)) &&
        (item.isActive === undefined || isBoolean(item.isActive)));
      const current = valid.filter((item) => item.provider === providerId);
      if (valid.length === rows.length) setConnections(current);
      else {
        if (current.length) setConnections((previous) => previous ?? current);
        failed.push("accounts");
      }
    } else failed.push("accounts");
    const available = pools.status === "fulfilled" && pools.value?.proxyPools;
    if (Array.isArray(available) && available.every((pool) => isRecord(pool) && isString(pool.id) && isString(pool.name))) {
      setProxyPools(available);
    } else failed.push("proxy pools");
    const data = settings.status === "fulfilled" ? settings.value : null;
    const override = data?.providerStrategies?.[providerId] ?? {};
    if (isRecord(data) && (data.providerStrategies == null || isRecord(data.providerStrategies)) && isRecord(override)) {
      setProviderStrategy(override.fallbackStrategy || null);
      setProviderStickyLimit(override.stickyRoundRobinLimit != null ? String(override.stickyRoundRobinLimit) : "1");
    } else failed.push("routing settings");
    setReadErrors(failed);
    setLoading(false);
    pendingRead.current = null;
  }, [providerId]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) fetch_(); });
    return () => {
      cancelled = true;
      pendingRead.current?.abort();
    };
  }, [fetch_]);

  // Serialize edits and re-read the saved provider map before changing one
  // entry. A failed read cannot safely supply a replacement map.
  const strategyQueue = useRef(Promise.resolve());
  const saveStrategy = (strategy, stickyLimit) => {
    setActionError("");
    strategyQueue.current = strategyQueue.current.then(async () => {
      const res = await requestSettings({ cache: "no-store" });
      if (!res.ok) throw new Error("Settings unavailable");
      const data = await res.json();
      if (!isRecord(data) || (data.providerStrategies != null && !isRecord(data.providerStrategies))) {
        throw new Error("Invalid settings");
      }
      const updated = { ...data.providerStrategies };
      if (strategy) {
        updated[providerId] = { ...updated[providerId], fallbackStrategy: strategy };
        if (stickyLimit !== "") updated[providerId].stickyRoundRobinLimit = Math.max(0, Number(stickyLimit));
      } else {
        delete updated[providerId];
      }
      const saved = await requestSettings({ method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ providerStrategies: updated }) });
      if (!saved.ok) throw new Error("Settings rejected");
      setActionError("");
    }).catch(() => {
      setActionError("Could not save routing settings. Check the saved settings and try again.");
    });
  };

  const handleSwapPriority = async (i1, i2) => {
    const next = [...connections];
    [next[i1], next[i2]] = [next[i2], next[i1]];
    setConnections(next);
    try {
      await persistConnectionOrder(providerId, next);
    } catch {await fetch_();}
  };

  const handleReorderByStatus = async () => {
    const sorted = sortConnectionsByAvailability(connections);
    setConnections(sorted);

    try {
      await persistConnectionOrder(providerId, sorted);
    } catch {
      await fetch_();
    }
  };

  const handleDelete = (id) => {
    setActionError("");
    setConfirmState({
      title: "Delete Connection",
      message: "Delete this connection?",
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await api.del(`/api/providers/${id}`, { defaultHeaders: false });
          setConnections((prev) => prev.filter((c) => c.id !== id));
        } catch { setActionError("Could not delete the connection. Try again."); }
      }
    });
  };

  const pendingUpdates = useRef(new Set());
  const updateConnection = async (id, change, message) => {
    if (pendingUpdates.current.has(id)) return;
    setActionError("");
    pendingUpdates.current.add(id);
    try {
      const data = await api.put(`/api/providers/${id}`, change);
      if (data?.connection?.id === id && data.connection.provider === providerId) {
        setConnections((prev) => replaceUpdatedConnections(prev, [data.connection]));
      } else await fetch_();
    } catch { setActionError(message); }
    finally { pendingUpdates.current.delete(id); }
  };

  const handleToggleActive = (id, isActive) =>
    updateConnection(id, { isActive }, "Could not change the account status. Try again.");
  const handleUpdateProxy = (id, proxyPoolId) =>
    updateConnection(id, { proxyPoolId: proxyPoolId || null }, "Could not change the proxy. Try again.");

  const handleSaveApiKey = async (formData) => {
    setAddError(null);
    try {
      await api.post("/api/providers", { provider: providerId, ...formData });
      await fetch_();setShowAddModal(false);
    } catch (e) {console.log("save apikey error:", e);setAddError(e.status ? e.body?.error || `Save failed (${e.status})` : "Save failed");}
  };

  const handleUpdateConnection = async (formData) => {
    try {
      await api.put(`/api/providers/${selectedConnection.id}`, formData);
      await fetch_();setShowEditModal(false);
    } catch (e) {if (e.status) throw new Error("Failed to save connection"); throw e;}
  };

  if (loading) return <Card><div className="h-20 animate-pulse bg-dd-text/5 rounded-lg" /></Card>;

  return (
    <>
      <Card>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Connections</h2>
          <div className="ms-auto flex flex-wrap items-center gap-1">
            {connections.length > 1 && (
              <IconButton size="sm" icon="swap_vert" label="Reorder by availability status" onClick={handleReorderByStatus} />
            )}
            {confirmed && (
              <Button size="sm" variant="secondary" icon="add" onClick={() => setShowAddModal(true)}>
                {connections.length ? "Add" : "Add Connection"}
              </Button>
            )}
          </div>
        </div>
        {readErrors.length > 0 && (
          <p role="alert" className="mb-2 text-xs text-dd-danger">
            Could not load {readErrors.join(", ")}.{" "}
            <button type="button" className="underline" onClick={fetch_}>Retry</button>
          </p>
        )}
        {actionError && (
          <p role="alert" className="mb-2 text-xs text-dd-danger">
            {actionError}{" "}
            <button type="button" className="underline" onClick={() => { setActionError(""); fetch_(); }}>Reload</button>
          </p>
        )}
        {(connections.length > 1 || providerStrategy === "round-robin") && (
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-dd-muted">
            <span>Round Robin</span>
            <Toggle size="sm" ariaLabel="Round Robin" checked={providerStrategy === "round-robin"}
              disabled={readErrors.includes("routing settings")}
              onChange={(enabled) => {
                const strategy = enabled ? "round-robin" : null;
                setProviderStrategy(strategy);
                if (enabled && !providerStickyLimit) setProviderStickyLimit("1");
                saveStrategy(strategy, enabled ? providerStickyLimit || "1" : providerStickyLimit);
              }} />
            {providerStrategy === "round-robin" && (
              <label className="flex items-center gap-1.5">
                Sticky
                <input type="number" min={0} title="0 keeps one account until it is unavailable" value={providerStickyLimit}
                  disabled={readErrors.includes("routing settings")}
                  onChange={(event) => {
                    const value = event.target.value;
                    setProviderStickyLimit(value);
                    if (value && event.target.validity.valid) saveStrategy("round-robin", value);
                  }}
                  className="w-16 rounded-dd border border-dd-border bg-dd-surface px-2 py-1 text-xs focus:border-dd-accent focus:outline-none" />
              </label>
            )}
          </div>
        )}
        {connections.length === 0 ?
          (confirmed && <p className="text-xs text-dd-muted">No connections yet</p>) :
          <>
            <div role="region" aria-label="Connections" tabIndex={0} className="@container flex max-h-[500px] flex-col divide-y divide-dd-border overflow-y-auto pr-1">
              {connections.map((conn, idx) =>
            <ConnectionRow
              key={conn.id}
              connection={conn}
              proxyPools={proxyPools}
              isOAuth={isOAuth}
              isFirst={idx === 0}
              isLast={idx === connections.length - 1}
              onMoveUp={() => handleSwapPriority(idx, idx - 1)}
              onMoveDown={() => handleSwapPriority(idx, idx + 1)}
              onToggleActive={(isActive) => handleToggleActive(conn.id, isActive)}
              onUpdateProxy={(poolId) => handleUpdateProxy(conn.id, poolId)}
              onEdit={() => {setSelectedConnection(conn);setShowEditModal(true);}}
              onDelete={() => handleDelete(conn.id)} />

            )}
            </div>
          </>
        }
      </Card>

      {/* Laya needs a server URL and an optional key; the provider page's modal handles both. */}
      {providerId === "laya" ?
      <HostAwareAddApiKeyModal
        key={showAddModal ? "add-api-key-open" : "add-api-key-closed"}
        isOpen={showAddModal}
        provider={providerId}
        providerName="Laya (local)"
        proxyPools={proxyPools}
        existingConnectionNames={connections.map((c) => c.name).filter(Boolean)}
        error={addError}
        onSave={handleSaveApiKey}
        onClose={() => {setShowAddModal(false);setAddError(null);}} /> :

      <AddApiKeyModal
        isOpen={showAddModal}
        provider={providerId}
        credentialOptional={isSystemoneCompatibleProvider(providerId)}
        proxyPools={proxyPools}
        error={addError}
        onSave={handleSaveApiKey}
        onClose={() => {setShowAddModal(false);setAddError(null);}} />
      }
      
      <EditConnectionModal
        isOpen={showEditModal}
        connection={selectedConnection}
        proxyPools={proxyPools}
        onSave={handleUpdateConnection}
        onClose={() => setShowEditModal(false)} />
      

      {/* Confirm Modal */}
      <ConfirmModal
        isOpen={!!confirmState}
        onClose={() => setConfirmState(null)}
        onConfirm={confirmState?.onConfirm}
        title={confirmState?.title || "Confirm"}
        message={confirmState?.message}
        variant="danger" />
      
    </>);

}

ConnectionsCard.propTypes = {
  providerId: PropTypes.string.isRequired,
  onAccountsChange: PropTypes.func,
  isOAuth: PropTypes.bool
};
