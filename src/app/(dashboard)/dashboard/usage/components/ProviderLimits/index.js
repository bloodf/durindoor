"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import api from "@/shared/utils/api";
import { isString } from "@/shared/utils/typeChecks.js";
import { Card } from "@/shared/ui/components/Card.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import ProviderLogo from "@/shared/ui/components/ProviderLogo.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import {
  groupConnectionsByProvider,
  isCustomNodeId,
  providerNodeLabels,
  readMergedViewMap,
  writeMergedViewPreference } from
"./grouping";
import {
  getEarliestQuotaResetTime,
  getQuotaAvailability,
  filterQuotasByVisibility,
  getHiddenQuotaRows,
  getConnectionLabel,
  sortVisibleConnections,
  buildLoadingState,
  getRefreshConnections,
  filterQuotaStateByConnections,
  getConnectionsEmptyMessage,
  getConnectionsPaginationSummary,
  getSafePagination,
  getSafeTotals,
  getPaginationPageValue,
  getProviderOptions,
  reconcileConnectionsPage,
  REFRESH_INTERVAL_MS,
  CLAUDE_REFRESH_INTERVAL_MS,
  DEPLETED_QUOTA_THRESHOLD,
  ACCOUNT_PAGE_SIZE_OPTIONS,
  ACCOUNT_FILTER_OPTIONS,
  QUOTA_SORT_OPTIONS,
  refreshProviderQuotas } from
"./utils";
import { EditConnectionModal } from "@/shared/components";
import { USAGE_SUPPORTED_PROVIDERS } from "@/shared/constants/providers";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { getClaudeWeeklyWindowNames, withClaudeWeeklyPlaceholders } from "./claudeQuotaRows";
import { formatClaudeResetClears, formatCreditDate, getCodexResetCreditCount, getConnectionSecondaryLabel } from "./connectionDisplay";
import ProviderGroupCard from "./ProviderGroupCard";
import ConnectionsPager from "./ConnectionsPager";
import ResetCreditsModal from "./ResetCreditsModal";
import { useQuotaFilters } from "./useQuotaFilters";
import { useQuotaData } from "./useQuotaData";
import { useConnectionActions } from "./useConnectionActions";
import { useQuotaVisibility } from "./useQuotaVisibility";
import { useAutoPing } from "./useAutoPing";
import { REFRESH_INTERVAL_S, useAutoRefresh } from "./useAutoRefresh";

const REVIEW_CHANGED = "Account list changed. Review the current accounts before trying again.";

// Names the origin of the active filter snapshot without revealing any saved value.
const FILTER_SOURCE_LABELS = {
  url: "the opened link",
  browser: "this browser's saved filters",
  server: "your saved preference",
  default: "the default view",
};

// Row keys, quota data and pending actions all share the connection ID.
function validAccountList(rows) {
  if (!Array.isArray(rows)) return false;
  const ids = new Set();
  for (const row of rows) {
    if (!isString(row?.id) || !row.id.trim() || !isString(row.provider) || !row.provider.trim() || ids.has(row.id)) return false;
    if ([row.name, row.email, row.displayName].some(value => value != null && !isString(value))) return false;
    ids.add(row.id);
  }
  return true;
}

function includesAccount(list, account) {
  return Boolean(account?.id && account.provider) &&
    list.some(row => row.id === account.id && row.provider === account.provider);
}

// A registry label alone is identical on every account of the same provider.
function reviewedAccountLabel(connection) {
  if (!connection) return "this account";
  const provider = getConnectionLabel(connection);
  const account = getConnectionSecondaryLabel(connection) || connection.email?.trim() || connection.displayName?.trim();
  if (provider && account && provider !== account) return `${provider} · ${account}`;
  return account || provider || "this account";
}

export default function ProviderLimits() {
  const {
    initialFilterState,
    hasHydratedSavedState,
    filterSource,
    isDefaultFilterState,
    resetFilters,
    providerFilter,
    accountFilter,
    quotaSortMode,
    expiringFirst,
    page,
    setPage,
    pageSize,
    customPageSizeModeState,
    setCustomPageSizeMode,
    customPageSizeInput,
    setCustomPageSizeInput,
    filterState,
    applyQuotaFilterState,
    updateProviderFilter,
    updateAccountFilter,
    updateQuotaSortMode,
    updateExpiringFirst,
    updatePageSize,
    updatePage
  } = useQuotaFilters();
  const { quotaVisibility, setQuotaVisibility, handleHideQuota, handleShowQuota } = useQuotaVisibility();
  const [connections, setConnections] = useState([]);
  const [providerOrder, setProviderOrder] = useState([]);
  const [orderPending, setOrderPending] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [draggedProvider, setDraggedProvider] = useState(null);
  const [keyboardProvider, setKeyboardProvider] = useState(null);
  const [connectionsError, setConnectionsError] = useState("");
  const [connectionsLoaded, setConnectionsLoaded] = useState(false);
  const connectionsSnapshot = useRef([]);
  const connectionsRequest = useRef(0);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [connectionsLoading, setConnectionsLoading] = useState(true);
  const [accountReview, setAccountReview] = useState(null);
  const resetConfirmState = accountReview?.kind === "reset" ? accountReview : null;
  const deleteConfirmState = accountReview?.kind === "delete" ? accountReview.connection : null;
  const [accountActionError, setAccountActionError] = useState("");
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedConnection, setSelectedConnection] = useState(null);
  const [proxyPools, setProxyPools] = useState([]);
  const [providerOptions, setProviderOptions] = useState([]);
  const [nodeLabels, setNodeLabels] = useState({});
  const hasCustomProvider = providerOptions.some(isCustomNodeId);
  useEffect(() => {
    if (!hasCustomProvider) return;
    let alive = true;
    // Node labels are optional; failed statuses are ignored without reading their bodies.
    api.get("/api/provider-nodes", { defaultHeaders: false, strictJson: true, skipErrorBody: true }).
    then((data) => { if (alive && data) setNodeLabels(providerNodeLabels(data.nodes)); }).
    catch(() => {/* headings fall back to the provider id */});
    return () => { alive = false; };
  }, [hasCustomProvider]);
  const [bulkAction, setBulkAction] = useState(null);
  const [bulkError, setBulkError] = useState("");
  const [bulkToggling, setBulkToggling] = useState(false);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: initialFilterState.pageSize,
    total: 0,
    totalPages: 1
  });
  const [totals, setTotals] = useState({
    eligibleConnections: 0,
    providerFilteredConnections: 0
  });
  // Per-provider merged/per-account view preference (localStorage-backed).
  const [mergedProviders, setMergedProviders] = useState(readMergedViewMap);

  const { copied, copy } = useCopyToClipboard();
  const refreshAllRef = useRef(null);
  const refreshInFlight = useRef(false);
  const tickCountRef = useRef(0);
  const { autoRefresh, setAutoRefresh, countdown, setCountdown, schedulerRef } = useAutoRefresh(refreshAllRef);

  const fetchConnections = useCallback(
    async (targetPage = page) => {
      const epoch = ++connectionsRequest.current;
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(pageSize),
          accountStatus: accountFilter,
          sort: expiringFirst ? "expiring" : "priority"
        });

        if (providerFilter !== "all") {
          params.set("provider", providerFilter);
        }

        // The shared client formerly could not express this list's policy. Status comes first
        // (failed bodies stay unread, with a fixed label), and every successful body, including
        // 204/205, must parse as JSON so an empty reply is never taken for an empty list.
        const data = await api.get(`/api/providers/client?${params.toString()}`, {
          defaultHeaders: false,
          strictJson: true,
          parseEmptyJson: true,
          skipErrorBody: true
        }).catch((error) => {
          if (error.status !== undefined) throw new Error("Failed to fetch connections");
          throw error;
        });
        if (epoch !== connectionsRequest.current) return connectionsSnapshot.current;
        if (!validAccountList(data?.connections)) throw new Error("Invalid connection list response.");
        const connectionList = data.connections;
        connectionsSnapshot.current = connectionList;
        // An account can move off this page while the dialog is open. Never revive a
        // cancelled review on a later poll or invalidate a delete during its own reload.
        setAccountReview(review => {
          if (!review?.connection || review.submitted || includesAccount(connectionList, review.connection)) return review;
          return { kind: "changed" };
        });
        setConnectionsError("");
        setConnectionsLoaded(true);
        const nextPagination = getSafePagination(data.pagination, pageSize);
        const nextTotals = getSafeTotals(data.totals, connectionList.length);

        setConnections(connectionList);
        setProviderOrder(data.providerOrder || []);
        setProviderOptions(getProviderOptions(data.providerOptions));
        setPagination(nextPagination);
        setTotals(nextTotals);
        setPage(getPaginationPageValue(data.pagination, targetPage));
        return connectionList;
      } catch (error) {
        if (epoch === connectionsRequest.current) {
          setConnectionsError(error.message || "Connection list unavailable");
          setAccountReview(review => review?.submitted ? review : null);
        }
        // A failed refresh is not a successful empty list.
        return connectionsSnapshot.current;
      }
    },
    [accountFilter, expiringFirst, page, pageSize, providerFilter, setPage]
  );

  const moveProvider = useCallback(async (provider, target) => {
    if (!target || provider === target || orderPending) return;
    setOrderPending(true);
    setOrderError("");
    try {
      // Mutations use status only; retain their fixed HTTP error labels.
      await api.patch("/api/settings/quota-provider-order", { provider, target }).catch((error) => {
        if (error.status !== undefined) throw new Error("Could not save provider order. Try again.");
        throw error;
      });
      await fetchConnections();
    } catch (error) {
      setOrderError(error.message || "Could not save provider order. Try again.");
    } finally { setOrderPending(false); }
  }, [fetchConnections, orderPending]);

  const {
    quotaData,
    setQuotaData,
    loading,
    setLoading,
    errors,
    setErrors,
    lastUpdated,
    setLastUpdated,
    fetchQuota,
    refreshProvider
  } = useQuotaData();


  const {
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
  } = useConnectionActions({
    fetchConnections,
    fetchQuota,
    refreshProvider,
    page,
    setQuotaData,
    setLoading,
    setErrors,
    setLastUpdated,
    setConnectionsError,
    setAccountActionError
  });

  const handleUpdateConnection = useCallback(
    async (formData) => {
      if (!selectedConnection?.id) return;
      const connectionId = selectedConnection.id;
      const provider = selectedConnection.provider;
      try {
        await api.put(`/api/providers/${connectionId}`, formData).catch((error) => {
          if (error.status !== undefined) throw new Error("Failed to save connection");
          throw error;
        });
        await fetchConnections();
        setShowEditModal(false);
        setSelectedConnection(null);
        if (USAGE_SUPPORTED_PROVIDERS.includes(provider)) {
          await fetchQuota(connectionId, provider);
        }
      } catch (error) {
        throw error;
      }
    },
    [selectedConnection, fetchConnections, fetchQuota]
  );

  useEffect(() => {
    if (
    providerFilter === "all" ||
    providerOptions.length === 0 ||
    providerOptions.includes(providerFilter))
    {
      return;
    }
    applyQuotaFilterState({ ...filterState, providerFilter: "all", page: 1 }, { userInitiated: false });
  }, [applyQuotaFilterState, filterState, providerFilter, providerOptions]);

  useEffect(() => {
    let cancelled = false;
    // This endpoint historically accepts JSON bodies even on an error status.
    api.get("/api/proxy-pools?isActive=true", { cache: "no-store", defaultHeaders: false, strictJson: true }).
    catch((error) => { if (error.status !== undefined) return error.body; throw error; }).
    then((data) => {
      if (!cancelled && data?.proxyPools) {
        setProxyPools(data.proxyPools);
      }
    }).
    catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshAll = useCallback(async (force = false) => {
    if (!hasHydratedSavedState || connectionsLoading || refreshInFlight.current) return;
    refreshInFlight.current = true;

    setRefreshingAll(true);
    setCountdown(REFRESH_INTERVAL_S);

    try {
      // Throttle Claude: poll its quota every Nth auto-tick (manual force bypasses)
      const tick = tickCountRef.current += 1;
      const claudeEvery = Math.round(CLAUDE_REFRESH_INTERVAL_MS / REFRESH_INTERVAL_MS);
      const request = fetchConnections(page);
      const epoch = connectionsRequest.current;
      const visibleConnections = await request;
      if (epoch !== connectionsRequest.current) return;
      const refreshConnections = getRefreshConnections(
        visibleConnections,
        force,
        tick,
        claudeEvery
      );

      setLoading(buildLoadingState(refreshConnections));
      setErrors((prev) =>
      filterQuotaStateByConnections(prev, visibleConnections)
      );
      setQuotaData((prev) =>
      filterQuotaStateByConnections(prev, visibleConnections)
      );

      await refreshProviderQuotas(refreshConnections, force, fetchQuota);

      if (epoch === connectionsRequest.current) setLastUpdated(new Date());
    } catch (error) {
      console.error("Error refreshing all providers:", error);
    } finally {
      refreshInFlight.current = false;
      setRefreshingAll(false);
    }
  }, [hasHydratedSavedState, connectionsLoading, fetchConnections, fetchQuota, page, setCountdown, setErrors, setLastUpdated, setLoading, setQuotaData]);

  // Keep a stable ref to the latest refreshAll so the scheduler effect does not
  // resubscribe on every refreshAll identity change (avoids timer churn).
  useEffect(() => {
    refreshAllRef.current = refreshAll;
    return () => { refreshAllRef.current = null; };
  }, [refreshAll]);

  useEffect(() => {
    if (!hasHydratedSavedState) return;

    let active = true;
    const initializeData = async () => {
      setConnectionsLoading(true);
      const visibleConnections = await fetchConnections(page);
      if (!active) return;
      if (initialRequestEpoch !== connectionsRequest.current) return;

      // Always fetch fresh quota on mount, no cache display
      setLoading(buildLoadingState(visibleConnections));
      setErrors((prev) =>
      filterQuotaStateByConnections(prev, visibleConnections)
      );
      setQuotaData((prev) =>
      filterQuotaStateByConnections(prev, visibleConnections)
      );

      await Promise.all(
        visibleConnections.map((conn) => fetchQuota(conn.id, conn.provider))
      );
      if (active && initialRequestEpoch === connectionsRequest.current) setLastUpdated(new Date());
    };

    // Keep the scheduler idle through the initial quota requests as well as the list.
    initializeData().finally(() => {
      if (active) setConnectionsLoading(false);
    });
    const initialRequestEpoch = connectionsRequest.current;
    return () => {
      active = false;
      // Do not cancel a newer refresh that this effect did not start.
      if (connectionsRequest.current === initialRequestEpoch) {
        connectionsRequest.current = initialRequestEpoch + 1;
      }
    };
  }, [fetchConnections, fetchQuota, hasHydratedSavedState, page, setErrors, setLastUpdated, setLoading, setQuotaData]);

  const { autoPingMaps, toggleAutoPing } = useAutoPing(setQuotaVisibility);

  const toggleMergedView = useCallback((provider, merged) => {
    setMergedProviders((prev) => {
      const next = { ...prev };
      if (merged) next[provider] = true;else delete next[provider];
      return next;
    });
    writeMergedViewPreference(provider, merged);
  }, []);

  const sortedConnections = useMemo(
    () =>
    sortVisibleConnections(
      connections,
      quotaData,
      expiringFirst,
      providerFilter,
      quotaSortMode
    ),
    [connections, quotaData, expiringFirst, providerFilter, quotaSortMode]
  );

  const connectionQuotaRows = useMemo(() => {
    const rows = {};
    const claudeWeeklyWindows = getClaudeWeeklyWindowNames(sortedConnections, quotaData);
    for (const conn of sortedConnections) {
      const rawQuotas = quotaData[conn.id]?.quotas || [];
      let visibleQuotas = filterQuotasByVisibility(
        conn.id,
        rawQuotas,
        quotaVisibility,
        conn.provider
      ).map((quota) => ({
        ...quota,
        visibilityIndex: rawQuotas.indexOf(quota)
      }));
      if (conn.provider === "claude") {
        visibleQuotas = withClaudeWeeklyPlaceholders(visibleQuotas, rawQuotas, claudeWeeklyWindows);
      }
      const hiddenQuotaRows = getHiddenQuotaRows(
        conn.id,
        rawQuotas,
        quotaVisibility,
        conn.provider
      ).map((quota) => ({
        ...quota,
        visibilityIndex: rawQuotas.indexOf(quota)
      }));
      rows[conn.id] = { rawQuotas, visibleQuotas, hiddenQuotaRows };
    }
    return rows;
  }, [sortedConnections, quotaData, quotaVisibility]);

  // One card per provider; account order inside a group follows the visible sort.
  const providerGroups = useMemo(
    () => groupConnectionsByProvider(sortedConnections),
    [sortedConnections]
  );

  // Exclude accounts without measured quota from bulk enable/disable actions (#5898).
  const depletedIds = sortedConnections
    .filter((conn) => (conn.isActive ?? true) && getQuotaAvailability(quotaData[conn.id]?.quotas, DEPLETED_QUOTA_THRESHOLD) === "depleted")
    .map((conn) => conn.id);
  const availableIds = sortedConnections
    .filter((conn) => !(conn.isActive ?? true) && getQuotaAvailability(quotaData[conn.id]?.quotas, DEPLETED_QUOTA_THRESHOLD) === "available")
    .map((conn) => conn.id);
  const hasQuotaReset = sortedConnections.some((conn) => Number.isFinite(getEarliestQuotaResetTime(quotaData[conn.id]?.quotas)));

  function reviewAccount(action) {
    setAccountActionError("");
    if (!connectionsError && includesAccount(connectionsSnapshot.current, action.connection)) {
      setAccountReview(action);
    }
  }

  // A second click before React repaints would otherwise read the same uncommitted review.
  const accountActionInFlight = useRef(false);
  async function confirmAccountAction() {
    if (accountActionInFlight.current) return;
    const connection = accountReview?.connection;
    if (!connection || accountReview.submitted) return;
    // Also check the latest accepted response if React hasn't painted the new rows yet.
    if (connectionsError || !includesAccount(connectionsSnapshot.current, connection)) {
      setAccountReview({ kind: "changed" });
      return;
    }
    if (accountReview.kind === "reset") {
      const quota = quotaData[connection.id];
      const credits = getCodexResetCreditCount(quota);
      const grantChanged = connection.provider === "claude" && quota?.raw?.resetCredits?.nextGrantId !== accountReview.grantId;
      if (credits <= 0 || credits !== accountReview.resetCreditCount || grantChanged) {
        setAccountActionError("Reset credits changed. Review the current balance before trying again.");
        setAccountReview(null);
        return;
      }
    }
    accountActionInFlight.current = true;
    setAccountReview({ ...accountReview, submitted: true });
    try {
      if (accountReview.kind === "delete") await handleDeleteConnection(connection.id);
      else await handleResetLimit(connection.id, connection.provider, accountReview.grantId);
    } finally {
      accountActionInFlight.current = false;
      setAccountReview(null);
    }
  }

  /** Confirm only the reviewed page snapshot, even if a poll changes eligibility. */
  async function confirmBulkAction() {
    if (!bulkAction || bulkToggling) return;
    const { ids, isActive } = bulkAction;
    const eligible = isActive ? availableIds : depletedIds;
    if (connectionsError || ids.some(id => !eligible.includes(id))) {
      setBulkError("Account eligibility changed. Review the current quotas before trying again.");
      setBulkAction(null);
      return;
    }
    setBulkToggling(true);
    setBulkError("");
    try {
      const outcomes = await Promise.allSettled(ids.map(id => api.put(`/api/providers/${id}`, { isActive })));
      const failures = outcomes.filter(result => result.status === "rejected");
      if (failures.length) {
        setBulkError(`Could not confirm ${failures.length} of ${ids.length} account changes. Check account status before retrying.`);
      }
      // HTTP responses and partial success warrant reloading the page. Never replay a write.
      if (outcomes.some(result => result.status === "fulfilled" || result.reason?.status !== undefined)) {
        await reconcileConnectionsPage(fetchConnections, page);
      } else {
        console.error("Error bulk toggling connections:", failures.length);
      }
    } catch {
      setBulkError("Could not verify the account changes. Refresh to check their status.");
    } finally {
      setBulkToggling(false);
      setBulkAction(null);
    }
  }

  const hasVisibleConnections = sortedConnections.length > 0;
  const emptyState = getConnectionsEmptyMessage(
    totals,
    providerFilter,
    accountFilter
  );
  const connectionsPageSummary = getConnectionsPaginationSummary(pagination);
  const isCustomPageSize = !ACCOUNT_PAGE_SIZE_OPTIONS.includes(pageSize);
  const customPageSizeMode = customPageSizeModeState || isCustomPageSize;
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Select
          aria-label="Filter quota providers"
          fullWidth={false}
          className="w-40 max-w-full flex-auto sm:flex-none"
          value={providerFilter}
          onChange={updateProviderFilter}
          options={[
            { value: "all", label: "All providers", icon: <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-dd-muted">apps</span> },
            ...providerOptions.map((provider) => ({
              value: provider,
              label: nodeLabels[provider] || provider,
              icon: <ProviderLogo provider={provider} size={20} />,
            })),
          ]}
        />
        <Select
          aria-label="Filter accounts by status"
          fullWidth={false}
          className="w-32 max-w-full flex-auto sm:flex-none"
          value={accountFilter}
          onChange={updateAccountFilter}
          options={ACCOUNT_FILTER_OPTIONS}
        />
        {providerFilter === "codex" ? (
          <Select
            aria-label="Sort Codex quotas by remaining"
            fullWidth={false}
            className="w-[9.5rem] max-w-full flex-auto sm:flex-none"
            value={quotaSortMode}
            onChange={updateQuotaSortMode}
            options={QUOTA_SORT_OPTIONS}
          />
        ) : null}
        <Button variant="secondary" size="sm" icon="hourglass_top" onClick={() => updateExpiringFirst(!expiringFirst)} disabled={!expiringFirst && !hasQuotaReset} aria-pressed={expiringFirst} className={expiringFirst ? "ring-1 ring-dd-warning" : ""}>
          <span>Expiring</span>
        </Button>
        {filterSource ? (
          <span data-filter-source={filterSource} className="text-xs text-dd-muted">
            Filters from {FILTER_SOURCE_LABELS[filterSource] || "an unknown source"}
          </span>
        ) : null}
        {isDefaultFilterState ? null : (
          <Button variant="ghost" size="sm" icon="restart_alt" onClick={() => resetFilters()}>
            <span>Reset filters</span>
          </Button>
        )}
        <div className="ms-auto flex flex-wrap items-center gap-1.5">
          {depletedIds.length > 0 && (
            <Button size="sm" icon="block" onClick={() => setBulkAction({ ids: depletedIds, isActive: false })} disabled={bulkToggling || Boolean(connectionsError)}>
              Disable empty ({depletedIds.length})
            </Button>
          )}
          {availableIds.length > 0 && (
            <Button size="sm" icon="check_circle" onClick={() => setBulkAction({ ids: availableIds, isActive: true })} disabled={bulkToggling || Boolean(connectionsError)}>
              Enable available ({availableIds.length})
            </Button>
          )}
          <Button variant="secondary" size="sm" aria-pressed={autoRefresh} icon={autoRefresh ? "toggle_on" : "toggle_off"} onClick={() => setAutoRefresh((prev) => !prev)}>
            <span>Auto-refresh</span>
            {autoRefresh ? <span className="text-[10px] text-dd-muted dd-tnum">({countdown}s)</span> : null}
          </Button>
          <IconButton
            label="Refresh all"
            icon={refreshingAll ? "progress_activity" : "refresh"}
            onClick={() => {
              if (autoRefresh && schedulerRef.current) void schedulerRef.current.refreshNow();
              else void refreshAll(true);
            }}
            disabled={refreshingAll || connectionsLoading}
            className={refreshingAll ? "[&_span]:animate-spin" : ""}
          />
        </div>
      </div>
      {bulkError && <div role="alert" className="text-[13px] text-dd-danger">{bulkError}</div>}
      {accountActionError && <div role="alert" className="text-[13px] text-dd-danger">{accountActionError}</div>}
      {accountReview?.kind === "changed" && <div role="alert" className="text-[13px] text-dd-danger">{REVIEW_CHANGED}</div>}
      {expiringFirst ? <div className="rounded-dd border border-dd-warning/30 bg-dd-warning/10 px-3 py-2 text-xs text-dd-warning">Pages follow saved token expiry and rate-limit times. Accounts remain grouped by provider; live quota resets reorder only the current page.</div> : null}

      {connectionsError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger p-3 text-sm text-dd-danger"><p>Provider connections could not be loaded. {connectionsError}{connections.length ? " Last received accounts remain visible and may be stale." : " Retry to load your connections."}</p><Button icon="refresh" variant="secondary" size="sm" disabled={refreshingAll} onClick={() => refreshAll(false)}>Retry connections</Button></div> : null}
      <div className={providerGroups.length === 1 ? "grid grid-cols-1" : "grid grid-cols-1 gap-3 md:grid-cols-2"} aria-busy={connectionsLoading || undefined}>
        {connectionsLoading && !connections.length ? <Card className="md:col-span-2"><div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-dd-muted"><span aria-hidden="true" className="material-symbols-outlined animate-spin">progress_activity</span>Loading provider limits...</div></Card> : hasVisibleConnections ? providerGroups.map((group) => <ProviderGroupCard
          key={group.provider || group.connections[0]?.id}
          group={group}
          autoPingMaps={autoPingMaps}
          connectionQuotaRows={connectionQuotaRows}
          copied={copied}
          copy={copy}
          accountsStale={Boolean(connectionsError)}
          deletingId={deletingId}
          draggedProvider={draggedProvider}
          setDraggedProvider={setDraggedProvider}
          errors={errors}
          fetchConnections={fetchConnections}
          handleHideQuota={handleHideQuota}
          handleRefreshToken={handleRefreshToken}
          handleShowQuota={handleShowQuota}
          handleToggleConnectionActive={handleToggleConnectionActive}
          handleUltrafast={handleUltrafast}
          handleViewGlmResetCards={handleViewGlmResetCards}
          handleViewClaudeResets={handleViewClaudeResets}
          handleViewCodexResetCredits={handleViewCodexResetCredits}
          keyboardProvider={keyboardProvider}
          loading={loading}
          mergedProviders={mergedProviders}
          moveProvider={moveProvider}
          nodeLabels={nodeLabels}
          orderPending={orderPending}
          providerOrder={providerGroups.length > 1 ? providerOrder : []}
          quotaData={quotaData}
          quotaSortMode={quotaSortMode}
          refreshProvider={refreshProvider}
          refreshingTokenId={refreshingTokenId}
          resettingLimitId={resettingLimitId}
          setDeleteConfirmState={connection => reviewAccount({ kind: "delete", connection })}
          setKeyboardProvider={setKeyboardProvider}
          setResetConfirmState={reset => reviewAccount({ ...reset, kind: "reset" })}
          setSelectedConnection={setSelectedConnection}
          setShowEditModal={setShowEditModal}
          toggleAutoPing={toggleAutoPing}
          toggleMergedView={toggleMergedView}
          togglingId={togglingId}
        />
        ) : connectionsError ? null : <div className="md:col-span-2"><Card><EmptyState icon={emptyState.icon} title={emptyState.title} message={emptyState.description} /></Card></div>}
      </div>
      {orderError ? <div role="alert">{orderError}</div> : null}
      {connectionsLoaded ? <ConnectionsPager
        connectionsPageSummary={connectionsPageSummary}
        customPageSizeMode={customPageSizeMode}
        pageSize={pageSize}
        setCustomPageSizeMode={setCustomPageSizeMode}
        updatePageSize={updatePageSize}
        customPageSizeInput={customPageSizeInput}
        setCustomPageSizeInput={setCustomPageSizeInput}
        pagination={pagination}
        updatePage={updatePage}
      /> : null}

      <ConfirmDialog
        open={Boolean(bulkAction)}
        title={bulkAction?.isActive ? "Enable available accounts?" : "Disable low-quota accounts?"}
        message={bulkAction?.isActive
          ? `Enable ${bulkAction.ids.length} accounts with available quota on this page for routing?`
          : `Stop routing to ${bulkAction?.ids.length} accounts on this page with at most ${DEPLETED_QUOTA_THRESHOLD}% remaining in every measured pool?`}
        confirmLabel={bulkAction?.isActive ? "Confirm enable" : "Confirm disable"}
        tone={bulkAction?.isActive ? "primary" : "danger"}
        pending={bulkToggling}
        pendingLabel="Updating…"
        onConfirm={confirmBulkAction}
        onCancel={() => { if (!bulkToggling) setBulkAction(null); }}
      />
      <ConfirmDialog
        open={Boolean(resetConfirmState)}
        onCancel={() => { if (!resettingLimitId) setAccountReview(null); }}
        onConfirm={confirmAccountAction}
        title={resetConfirmState?.connection.provider === "claude" ? "Reset Claude limits?" : "Reset Codex limit?"}
        message={resetConfirmState?.connection.provider === "claude"
          ? `Refills your ${formatClaudeResetClears(quotaData[resetConfirmState.connection.id]?.raw?.resetCredits?.clears)} now for ${reviewedAccountLabel(resetConfirmState.connection)} · your weekly reset day stays ${formatCreditDate(quotaData[resetConfirmState.connection.id]?.raw?.resetCredits?.weeklyResetsAt)}. This cannot be undone. Resets left: ${resetConfirmState.resetCreditCount ?? 0}.`
          : `Use 1 Codex reset credit for ${reviewedAccountLabel(resetConfirmState?.connection)}. This cannot be undone. Remaining credits: ${resetConfirmState?.resetCreditCount ?? 0}.`}
        confirmLabel="Reset limit"
        cancelLabel="Cancel"
        tone="danger"
        pending={Boolean(resettingLimitId)}
        pendingLabel="Resetting…"
      />
      <ConfirmDialog
        open={Boolean(deleteConfirmState)}
        onCancel={() => { if (!deletingId) setAccountReview(null); }}
        onConfirm={confirmAccountAction}
        title="Delete connection?"
        message={`Delete ${reviewedAccountLabel(deleteConfirmState)}? This cannot be undone.`}
        confirmLabel="Delete connection"
        cancelLabel="Cancel"
        tone="danger"
        pending={Boolean(deletingId)}
        pendingLabel="Deleting…"
      />

      <ResetCreditsModal onGlmRefresh={handleGlmResetRefresh} resetCreditsState={resetCreditsState} setResetCreditsState={setResetCreditsState} />

      <EditConnectionModal isOpen={showEditModal} connection={selectedConnection} proxyPools={proxyPools} onSave={handleUpdateConnection} onClose={() => { setShowEditModal(false); setSelectedConnection(null); }} />
    </div>);
}
