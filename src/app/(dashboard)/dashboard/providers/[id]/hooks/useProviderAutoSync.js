"use client";

import { dashboardRequest } from "../dashboardRequest";

/** Keeps ProviderAutoSync requests and handlers together. */
export default function useProviderAutoSync({ connections, notify, providerGenerationRef, setCatalogEvidence, setModelsFetchedAt, setSuggestedModels, setSyncingModels }) {
  const handleSyncModels = async () => {
    const requestGeneration = providerGenerationRef.current;
    const connection = connections.find((item) => item.isActive !== false);
    if (!connection?.id) return;

    setSyncingModels(true);
    try {
      const response = await dashboardRequest(`/api/providers/${encodeURIComponent(connection.id)}/models?refresh=1`, {
        cache: "no-store"
      });
      const data = await response.json();
      if (providerGenerationRef.current !== requestGeneration) return;
      if (!response.ok || !Array.isArray(data?.models)) throw new Error("Invalid model list");
      setSuggestedModels(data.models);
      setCatalogEvidence(data ? { source: data.source, degraded: data.degraded } : null);
      setModelsFetchedAt(new Date());
    } catch {
      if (providerGenerationRef.current === requestGeneration) {
        notify.error("Could not refresh provider models. Your previous model list is unchanged.");
      }
    } finally {
      if (providerGenerationRef.current === requestGeneration) setSyncingModels(false);
    }
  };

  return { handleSyncModels };
}
