import { useCallback, useEffect, useRef, useState } from "react";
import { useHydrated } from "@/shared/hooks/useHydrated.js";
import { useLocalPreference } from "../../../../../../shared/hooks/useLocalPreference.js";
import { isFunction } from "@/shared/utils/typeChecks.js";
import { REFRESH_INTERVAL_MS, AUTO_REFRESH_STORAGE_KEY, createAutoRefreshScheduler } from "./utils";

export const REFRESH_INTERVAL_S = REFRESH_INTERVAL_MS / 1000;

/** Only user changes persist. The server's missing preference must never start a timer. */
export function useAutoRefresh(refreshAllRef) {
  const [stored, save] = useLocalPreference(AUTO_REFRESH_STORAGE_KEY);
  const hydrated = useHydrated();
  const autoRefresh = stored === null || stored === "true";
  const [countdown, setCountdown] = useState(REFRESH_INTERVAL_S);
  const schedulerRef = useRef(null);

  // Compose functional toggles even when React batches multiple clicks.
  const latest = useRef(autoRefresh);
  useEffect(() => {
    latest.current = autoRefresh;
  }, [autoRefresh]);
  const setAutoRefresh = useCallback((update) => {
    const next = isFunction(update) ? update(latest.current) : update;
    latest.current = next;
    save(String(next));
  }, [save]);

  useEffect(() => {
    if (!hydrated || !autoRefresh) return;

    const scheduler = createAutoRefreshScheduler({
      intervalMs: REFRESH_INTERVAL_MS,
      onRefresh: (force) => refreshAllRef.current?.(force),
      onCountdown: setCountdown
    });

    // First visibility starts a full interval. Later resumes keep the original deadline.
    const handleVisibilityChange = () => {
      if (document.hidden) {
        schedulerRef.current?.pause();
      } else if (schedulerRef.current) {
        void scheduler.resume();
      } else {
        schedulerRef.current = scheduler;
        scheduler.start();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    handleVisibilityChange();

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      scheduler.stop();
      schedulerRef.current = null;
    };
  }, [autoRefresh, hydrated, refreshAllRef]);

  return {
    autoRefresh, setAutoRefresh, countdown: autoRefresh ? countdown : REFRESH_INTERVAL_S,
    setCountdown, schedulerRef
  };
}
