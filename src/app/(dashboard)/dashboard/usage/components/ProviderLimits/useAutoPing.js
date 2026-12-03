import { useState, useEffect, useCallback } from "react";
import { requestSettings } from "@/store/settingsStore";
import { patch } from "@/shared/utils/api";
import { createLatestIntentQueue } from "@/shared/utils/latestIntentQueue";
import { AUTO_PING_SETTINGS_KEYS } from "./connectionDisplay";

/** Per-connection auto-ping toggles; the settings load also hydrates quota visibility. */
export function useAutoPing(setQuotaVisibility) {
  const [autoPingMaps, setAutoPingMaps] = useState({ claude: {}, codex: {} });
  const [autoPingQueue] = useState(() => createLatestIntentQueue({
    // The shared client formerly could not express this write: success JSON must be strict
    // (204/205 included, a parsed null stays valid) while a bad HTTP error body must not
    // replace the status. strictSuccessJson + parseEmptyJson now provide that policy.
    write: async (_key, enabled, { connectionId }) => {
      try {
        return await patch(`/api/providers/${encodeURIComponent(connectionId)}/auto-ping`, { enabled },
          { strictSuccessJson: true, parseEmptyJson: true });
      } catch (error) {
        // Only HTTP failures carry a status; fetch and success-parse errors pass through.
        if (error?.status !== undefined) throw new Error(`Auto-ping update failed (${error.status})`);
        throw error;
      }
    },
    onOptimistic: (_key, enabled, { connectionId, provider }) => setAutoPingMaps((current) => ({
      ...current,
      [provider]: { ...(current[provider] || {}), [connectionId]: enabled }
    })),
    onConfirmed: (_key, enabled, { connectionId, provider }) => setAutoPingMaps((current) => ({
      ...current,
      [provider]: { ...(current[provider] || {}), [connectionId]: enabled }
    })),
    onRollback: (_key, enabled, { connectionId, provider }) => setAutoPingMaps((current) => ({
      ...current,
      [provider]: { ...(current[provider] || {}), [connectionId]: enabled }
    }))
  }));

  // Load auto-ping per-connection maps
  useEffect(() => {
    requestSettings({ cache: "no-store" }).
    then((r) => r.ok ? r.json() : {}).
    then((s) => {
      const maps = {
        claude: s?.claudeAutoPing?.connections || {},
        codex: s?.codexAutoPing?.connections || {}
      };
      autoPingQueue.hydrate(Object.entries(maps).flatMap(([provider, connectionsMap]) =>
      Object.entries(connectionsMap).map(([id, enabled]) => [`${provider}:${id}`, enabled])
      ));
      setAutoPingMaps(maps);
      setQuotaVisibility(s?.quotaVisibility || {});
    }).
    catch(() => {});
  }, [autoPingQueue, setQuotaVisibility]);

  const toggleAutoPing = useCallback(async (connectionId, provider, on) => {
    const settingsKey = AUTO_PING_SETTINGS_KEYS[provider];
    if (!settingsKey) return;
    await autoPingQueue.enqueue(`${provider}:${connectionId}`, on, { connectionId, provider });
  }, [autoPingQueue]);

  return { autoPingMaps, toggleAutoPing };
}
