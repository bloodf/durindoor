"use client";

import { useRef } from "react";
import { dashboardRequest } from "../dashboardRequest";
import { requestSettings } from "@/store/settingsStore";
import { MAX_PROVIDER_RPM } from "@/shared/constants/providers";
import { isRecord } from "@/shared/utils/typeChecks.js";

const AUTO_PING_SETTINGS_KEYS = {
  claude: "claudeAutoPing",
  codex: "codexAutoPing",
};

/**
 * Settings PATCH replaces each complete map. A failed or malformed read must
 * never turn into a one-provider replacement. Keep writes in order, and only
 * restore a rejected field if the operator hasn't already edited it again.
 */
export default function useProviderSettings({
  autoPingQueue, notify, providerId, providerStickyLimit, confirmedSettings, setAutoPing, setConcurrencyLimit,
  setEgressBucketed, setErrorRules, setProviderStickyLimit, setProviderStrategy, setRetryDelay, setRpmLimit, setThinkingMode,
}) {
  const queue = useRef(Promise.resolve());
  const latest = useRef(new Map());

  const save = (key, value, rollback) => {
    const write = async () => {
      const read = await requestSettings({ cache: "no-store" });
      if (!read.ok) throw new Error("Could not read existing settings.");
      const settings = await read.json();
      const isList = key === "egressBucketedProviders";
      const current = settings?.[key] ?? (isList ? [] : {});
      if (!isRecord(settings) || !(isList ? Array.isArray(current) : isRecord(current))) {
        throw new Error("Could not read existing settings.");
      }
      confirmedSettings.current[key] = current;
      let updated;
      if (isList) {
        const ids = new Set(current);
        if (value) ids.add(providerId);
        else ids.delete(providerId);
        updated = Array.from(ids);
      } else {
        updated = { ...current };
        if (value == null) delete updated[providerId];
        else updated[providerId] = value;
      }

      const response = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: updated }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body?.error || "Failed to save provider settings");
      }
      confirmedSettings.current[key] = updated;
    };
    const request = queue.current.then(write);
    latest.current.set(key, request);
    queue.current = request.catch(() => {
      if (latest.current.get(key) !== request || !rollback) return;
      const saved = confirmedSettings.current[key];
      rollback(key === "egressBucketedProviders" ? saved?.includes(providerId) : saved?.[providerId]);
      notify.error("Could not save provider settings. The last confirmed value was restored.");
    });
    return request;
  };

  const saveProviderStrategy = (strategy, stickyLimit) => {
    const override = strategy ? { fallbackStrategy: strategy } : null;
    if (strategy === "round-robin" && stickyLimit !== "") {
      const limit = Number(stickyLimit);
      override.stickyRoundRobinLimit = limit >= 0 ? limit : 3;
    }
    save("providerStrategies", override, (saved) => {
      setProviderStrategy(saved?.fallbackStrategy || null);
      setProviderStickyLimit(String(saved?.stickyRoundRobinLimit ?? 1));
    });
  };

  const handleRoundRobinToggle = (enabled) => {
    const strategy = enabled ? "round-robin" : null;
    const sticky = enabled ? providerStickyLimit || "1" : providerStickyLimit;
    if (enabled && !providerStickyLimit) setProviderStickyLimit("1");
    setProviderStrategy(strategy);
    saveProviderStrategy(strategy, sticky);
  };

  const handleStickyLimitChange = (value) => {
    setProviderStickyLimit(value);
    saveProviderStrategy("round-robin", value);
  };

  const handleCacheAffinityToggle = (enabled) => {
    const strategy = enabled ? "cache-affinity" : null;
    setProviderStrategy(strategy);
    saveProviderStrategy(strategy, providerStickyLimit);
  };

  const handleEarliestResetToggle = (enabled) => {
    const strategy = enabled ? "earliest-reset" : null;
    setProviderStrategy(strategy);
    saveProviderStrategy(strategy, providerStickyLimit);
  };

  const handleThinkingModeChange = (mode) => {
    setThinkingMode(mode);
    save("providerThinking", mode && mode !== "auto" ? { mode } : null, (saved) => setThinkingMode(saved?.mode || "auto"));
  };

  const handleConcurrencyLimitChange = (value) => {
    setConcurrencyLimit(value);
    const limit = Number.parseInt(value, 10);
    save("providerConcurrencyLimits", limit > 0 ? limit : null, (saved) => setConcurrencyLimit(String(saved ?? "")));
  };

  const handleRetryDelayChange = (value) => {
    setRetryDelay(value);
    save("retryDelayByProvider", value === "auto" ? null : Number(value), (saved) => setRetryDelay(String(saved ?? "auto")));
  };

  /** Blank restores the provider default. Zero disables the per-account RPM limit. */
  const saveRpmLimit = (value) => {
    const trimmed = String(value ?? "").trim();
    const limit = trimmed ? Math.min(MAX_PROVIDER_RPM, Math.max(0, Number.parseInt(trimmed, 10) || 0)) : null;
    setRpmLimit(String(limit ?? ""));
    save("rpmByProvider", limit, (saved) => setRpmLimit(String(saved ?? "")));
  };

  const handleEgressBucketedChange = (checked) => {
    setEgressBucketed(checked);
    save("egressBucketedProviders", checked, (saved) => setEgressBucketed(saved === true));
  };

  /** The modal keeps the draft and displays the server's validation error on failure. */
  const saveErrorRules = async (rules) => {
    await save("providerErrorRules", rules.length ? rules : null);
    setErrorRules(rules);
  };

  const handleAutoPingConnection = (connectionId, on) => {
    if (!AUTO_PING_SETTINGS_KEYS[providerId]) return;
    autoPingQueue.enqueue(`${providerId}:${connectionId}`, on, { connectionId });
  };

  // Schedule-only write: omits `enabled` so the reactive toggle queue keeps
  // sole ownership of that flag.
  const handleSaveAutoPingSchedule = async (connectionId, schedule) => {
    const response = await dashboardRequest(`/api/providers/${encodeURIComponent(connectionId)}/auto-ping`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ schedule })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Auto-ping schedule update failed (${response.status})`);
    setAutoPing((current) => ({ ...current, schedules: { ...current.schedules, [connectionId]: data.schedule || undefined } }));
  };

  return { handleAutoPingConnection, handleCacheAffinityToggle, handleConcurrencyLimitChange, handleEarliestResetToggle, handleEgressBucketedChange, handleRetryDelayChange, handleRoundRobinToggle, handleSaveAutoPingSchedule, handleStickyLimitChange, handleThinkingModeChange, saveErrorRules, saveRpmLimit };
}
