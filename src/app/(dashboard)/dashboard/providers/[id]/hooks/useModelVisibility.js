"use client";

import { useCallback, useEffect, useRef } from "react";
import { useNotificationStore } from "@/store/notificationStore";
import { loadModelAliases } from "@/shared/utils/modelAliases";
import { isRecord, isString } from "@/shared/utils/typeChecks.js";
import { dashboardRequest } from "../dashboardRequest";

const isModelId = (id) => isString(id) && id.trim().length > 0;
const isCustomModel = (model) => isRecord(model) && isModelId(model.id) && isModelId(model.providerAlias);

/** Only the latest read per list can replace good data, including after StrictMode effect replay. */
export default function useModelVisibility({ currentProviderIdRef, providerId, providerStorageAlias, setConfirmState, setCustomModels, setDisabledModelIds, setEnabledModelIds, setModelAliases }) {
  const scope = useRef(null);
  useEffect(() => {
    scope.current = { providerId, providerStorageAlias, reads: new Map(), writes: new Set() };
    return () => { scope.current = null; };
  }, [providerId, providerStorageAlias]);

  const currentScope = useCallback(() => {
    const active = scope.current;
    if (currentProviderIdRef.current === providerId && active?.providerId === providerId &&
        active?.providerStorageAlias === providerStorageAlias) return active;
    return null;
  }, [currentProviderIdRef, providerId, providerStorageAlias]);

  const alias = encodeURIComponent(providerStorageAlias);
  const disabledUrl = `/api/models/disabled?providerAlias=${alias}`;
  const latestSetter = useCallback((key, apply) => {
    const active = currentScope();
    if (!active) return;
    const request = Symbol();
    active.reads.set(key, request);
    return (value) => {
      if (active === currentScope() && active.reads.get(key) === request) apply(value);
    };
  }, [currentScope]);

  const readList = useCallback(async (url, field, valid, apply) => {
    const commit = latestSetter(url, apply);
    if (!commit) return;
    try {
      const res = await dashboardRequest(url, { cache: "no-store" });
      if (!res.ok) return;
      const list = (await res.json())?.[field];
      if (Array.isArray(list) && list.every(valid)) commit(list);
    } catch (error) {
      console.log("Error fetching model preferences:", error);
    }
  }, [latestSetter]);

  const fetchDisabledModels = useCallback(() =>
    readList(disabledUrl, "ids", isModelId, setDisabledModelIds),
  [disabledUrl, readList, setDisabledModelIds]);

  // An empty allowlist means no restriction.
  const fetchEnabledModels = useCallback(() =>
    readList(`/api/models/enabled?providerAlias=${alias}`, "ids", isModelId, setEnabledModelIds),
  [alias, readList, setEnabledModelIds]);

  const fetchCustomModels = useCallback(() =>
    readList("/api/models/custom", "models", isCustomModel, setCustomModels),
  [readList, setCustomModels]);

  const fetchAliases = useCallback(() => {
    const commit = latestSetter("aliases", setModelAliases);
    if (!commit) return;
    return loadModelAliases((aliases) => {
      if (isRecord(aliases)) commit(aliases);
    }, "Error fetching aliases:");
  }, [latestSetter, setModelAliases]);

  const writeVisibility = async (url, options) => {
    const active = currentScope();
    const key = JSON.stringify([url, options.method, options.body]);
    if (!active || active.writes.has(key)) return;
    active.writes.add(key);
    try {
      const res = await dashboardRequest(url, options);
      if (active !== currentScope()) return;
      if (!res.ok) throw new Error("Visibility update rejected");
      await fetchDisabledModels();
    } catch {
      if (active === currentScope()) useNotificationStore.getState().error("Could not update model visibility.");
    } finally {
      active.writes.delete(key);
    }
  };

  const disableModels = (ids) => writeVisibility("/api/models/disabled", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ providerAlias: providerStorageAlias, ids })
  });
  const handleDisableModel = (modelId) => disableModels([modelId]);
  const handleEnableModel = (modelId) => writeVisibility(`${disabledUrl}&id=${encodeURIComponent(modelId)}`, { method: "DELETE" });
  const handleEnableAll = () => writeVisibility(disabledUrl, { method: "DELETE" });

  const handleDisableAll = async (ids) => {
    if (!ids.length || !currentScope()) return;
    setConfirmState({
      title: "Disable All Models",
      message: `Disable all ${ids.length} model(s)?`,
      onConfirm: async () => {
        setConfirmState(null);
        await disableModels(ids);
      }
    });
  };

  return { fetchAliases, fetchCustomModels, fetchDisabledModels, fetchEnabledModels, handleDisableAll, handleDisableModel, handleEnableAll, handleEnableModel };
}
