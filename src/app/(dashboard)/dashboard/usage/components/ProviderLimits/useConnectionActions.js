import { useState, useCallback, useRef } from "react";
import api from "@/shared/utils/api";
import { isBrowser } from "../../../../../../shared/utils/typeChecks.js";
import { getQuotaCache, QUOTA_CACHE_KEY, reconcileConnectionsPage } from "./utils";

/**
 * Row actions: limit resets, reset-credit details, delete, enable/disable, credential refresh and Ultrafast.
 *
 * Transport uses the shared JSON client, except limit resets (see handleResetLimit). It rejects HTTP
 * failures with `error.body` set (possibly null); transport failures have no `error.body`. Each action
 * keeps its own message priority on top of that. Bodiless requests pass `defaultHeaders: false`, so they
 * send no Content-Type.
 */
export function useConnectionActions({
  fetchConnections,
  fetchQuota,
  refreshProvider,
  page,
  setQuotaData,
  setLoading,
  setErrors,
  setLastUpdated,
  setConnectionsError
}) {
  const [deletingId, setDeletingId] = useState(null);
  const [togglingId, setTogglingId] = useState(null);
  const [resettingLimitId, setResettingLimitId] = useState(null);
  const [refreshingTokenId, setRefreshingTokenId] = useState(null);
  const [resetCreditsState, setResetCreditsStateInternal] = useState(null);
  const modalGeneration = useRef(0);
  const setResetCreditsState = useCallback((next) => {
    modalGeneration.current += 1;
    setResetCreditsStateInternal(next);
  }, []);

  const handleResetLimit = useCallback(
    async (connectionId, provider, grantId) => {
      if ((provider !== "codex" && provider !== "claude") || resettingLimitId) return;

      setResettingLimitId(connectionId);
      setErrors((prev) => ({ ...prev, [connectionId]: null }));

      try {
        // Raw fetch on purpose: an unreadable body falls back to {} (generic label), while a JSON null
        // error body fails on property access and surfaces that TypeError. The shared client's mutation
        // verbs parse both to null and have no parse fallback option, so they cannot keep this split.
        const response = provider === "claude" ?
        await fetch(`/api/usage/${connectionId}/claude-reset`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ grantId })
        }) :
        await fetch(`/api/usage/${connectionId}/codex-reset-credits`, { method: "POST" });
        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(result.message || result.error || result.code || "Failed to reset limit");
        }

        await fetchQuota(connectionId, provider, { force: true });
        setLastUpdated(new Date());
      } catch (error) {
        setErrors((prev) => ({ ...prev, [connectionId]: error.message || "Failed to reset limit" }));
      } finally {
        setResettingLimitId(null);
      }
    },
    [fetchQuota, resettingLimitId, setErrors, setLastUpdated]
  );

  const handleViewCodexResetCredits = useCallback(async (connection) => {
    setResetCreditsState({ connection, loading: true, error: null, data: null });
    const generation = modalGeneration.current;
    try {
      // Only parse failures (including empty 204/205 bodies) fall back to {}. A JSON null body stays
      // null, so reading it below fails into the error state, as with the original raw fetch.
      let result;
      try {
        result = await api.get(`/api/usage/${connection.id}/codex-reset-credits`, {
          cache: "no-store", defaultHeaders: false, parseEmptyJson: true, jsonParseFallback: {}
        });
      } catch (error) {
        if (error.body === undefined) throw error;
        throw new Error(error.body.error || error.body.message || "Failed to load Codex reset credits");
      }
      const credits = Array.isArray(result.credits) ? [...result.credits] : [];
      credits.sort((a, b) => {
        const aTime = a.expiresAt ? new Date(a.expiresAt).getTime() : Number.POSITIVE_INFINITY;
        const bTime = b.expiresAt ? new Date(b.expiresAt).getTime() : Number.POSITIVE_INFINITY;
        return aTime - bTime;
      });
      if (generation !== modalGeneration.current) return;
      setResetCreditsState({ connection, loading: false, error: null, data: { kind: "codex", ...result, credits } });
    } catch (error) {
      if (generation !== modalGeneration.current) return;
      setResetCreditsState({ connection, loading: false, error: error.message || "Failed to load Codex reset credits", data: null });
    }
  }, [setResetCreditsState]);

  const handleViewGlmResetCards = useCallback((connection) => {
    setResetCreditsState({ connection, data: { kind: "glm" } });
  }, [setResetCreditsState]);
  const handleGlmResetRefresh = useCallback(async (connection) => {
    await fetchQuota(connection.id, "glm", { force: true });
    setLastUpdated(new Date());
  }, [fetchQuota, setLastUpdated]);

  // Claude grants arrive already parsed with the usage poll; no extra fetch needed.
  const handleViewClaudeResets = useCallback((connection, resetCredits) => {
    setResetCreditsState({ connection, loading: false, error: null, data: { kind: "claude", ...resetCredits } });
  }, [setResetCreditsState]);

  const handleDeleteConnection = useCallback(
    async (id) => {
      setDeletingId(id);
      try {
        try {
          await api.del(`/api/providers/${id}`, { defaultHeaders: false });
        } catch (error) {
          // An HTTP refusal leaves local state and cache untouched.
          if (error.body !== undefined) return;
          throw error;
        }
        setQuotaData((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setLoading((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setErrors((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });

        if (isBrowser()) {
          try {
            const cache = getQuotaCache();
            if (cache[id]) {
              delete cache[id];
              window.localStorage.setItem(
                QUOTA_CACHE_KEY,
                JSON.stringify(cache)
              );
            }
          } catch (e) {
            console.error("Error deleting cache entry:", e);
          }
        }

        await reconcileConnectionsPage(fetchConnections, page);
      } catch (error) {
        console.error("Error deleting connection:", error);
      } finally {
        setDeletingId(null);
      }
    },
    [fetchConnections, page, setErrors, setLoading, setQuotaData]
  );

  const handleToggleConnectionActive = useCallback(
    async (id, isActive) => {
      setTogglingId(id);
      try {
        try {
          await api.put(`/api/providers/${id}`, { isActive });
        } catch (error) {
          if (error.body !== undefined) return;
          throw error;
        }
        setQuotaData((prev) => {
          const next = { ...prev };
          return next;
        });
        await reconcileConnectionsPage(fetchConnections, page);
      } catch (error) {
        console.error("Error updating connection status:", error);
      } finally {
        setTogglingId(null);
      }
    },
    [fetchConnections, page, setQuotaData]
  );

  const handleRefreshToken = useCallback(async (conn) => {
    setRefreshingTokenId(conn.id);
    setErrors((prev) => ({ ...prev, [conn.id]: null }));
    try {
      try {
        await api.post(`/api/providers/${encodeURIComponent(conn.id)}/refresh-token`, undefined, { defaultHeaders: false });
      } catch (error) {
        if (error.body !== undefined) throw new Error("Could not refresh the Codex credential.");
        throw error;
      }
      await refreshProvider(conn.id, conn.provider);
    } catch (error) {
      setErrors((prev) => ({ ...prev, [conn.id]: error.message }));
    } finally {
      setRefreshingTokenId(null);
    }
  }, [refreshProvider, setErrors]);

  const handleUltrafast = useCallback(async (conn) => {
    setTogglingId(conn.id);
    try {
      const enabled = conn.providerSpecificData?.codexUltrafastMode !== true;
      try {
        await api.put(`/api/providers/${conn.id}`, { providerSpecificData: { codexUltrafastMode: enabled } });
      } catch (error) {
        if (error.body !== undefined) throw new Error("Could not save Ultrafast setting");
        throw error;
      }
      await reconcileConnectionsPage(fetchConnections, page);
    } catch (error) {
      setConnectionsError(error.message || "Could not save Ultrafast setting");
    } finally {
      setTogglingId(null);
    }
  }, [fetchConnections, page, setConnectionsError]);

  return {
    deletingId,
    togglingId,
    resettingLimitId,
    refreshingTokenId,
    resetCreditsState,
    setResetCreditsState,
    handleResetLimit,
    handleViewCodexResetCredits,
    handleViewClaudeResets,
    handleViewGlmResetCards,
    handleGlmResetRefresh,
    handleDeleteConnection,
    handleToggleConnectionActive,
    handleRefreshToken,
    handleUltrafast
  };
}
