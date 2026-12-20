"use client";

import { requestSettings } from "@/store/settingsStore";
import api from "@/shared/utils/api";

import { useState, useEffect, useEffectEvent, useMemo, useCallback, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { USAGE_PERIOD_OPTIONS } from "@/lib/usagePeriods.js";
import { createLatestRequestGuard, mergeUsageResponse } from "@/shared/utils/requestFreshness";
import { allocateUsageCost } from "@/shared/utils/usageCostAllocation";
import { buildUsageProviders } from "@/shared/utils/usageProviders";
import { disambiguateApiKeyNames } from "@/shared/utils/usageApiKeyNames.js";

import Button from "@/shared/ui/components/Button.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import OverviewCards from "@/app/(dashboard)/dashboard/usage/components/OverviewCards";
import UsageTable, { fmt, fmtTime } from "@/app/(dashboard)/dashboard/usage/components/UsageTable";
import { formatCompactToken } from "@/shared/utils/formatCompact";
import dynamic from "next/dynamic";
// Lazy-load: keeps @xyflow/react out of the shared bundle until topology renders
import { isRecord, isString } from "../utils/typeChecks.js";
const ProviderTopology = dynamic(() => import("@/app/(dashboard)/dashboard/usage/components/ProviderTopology"), { ssr: false });
import UsageChart from "@/app/(dashboard)/dashboard/usage/components/UsageChart";
import RequestsPanel from "@/app/(dashboard)/dashboard/usage/components/RequestsPanel";


function sortData(dataMap, pendingMap = {}, sortBy, sortOrder) {
  return Object.entries(dataMap || {}).
  map(([key, data]) => {
    const totalTokens = (data.promptTokens || 0) + (data.completionTokens || 0);
    const totalCost = data.cost || 0;
    // Cost categories are priced at their own rates server-side, where pricing
    // lives; allocateUsageCost falls back to a token-share split only for
    // buckets whose model has no pricing entry.
    const allocation = allocateUsageCost(data);
    return { ...data, key, totalTokens, totalCost, ...allocation, pending: pendingMap[key] || 0 };
  }).
  sort((a, b) => {
    let valA = a[sortBy];
    let valB = b[sortBy];
    if (isString(valA)) valA = valA.toLowerCase();
    if (isString(valB)) valB = valB.toLowerCase();
    if (valA < valB) return sortOrder === "asc" ? -1 : 1;
    if (valA > valB) return sortOrder === "asc" ? 1 : -1;
    return 0;
  });
}

function getGroupKey(item, keyField) {
  switch (keyField) {
    case "rawModel":return item.rawModel || "Unknown Model";
    case "accountName":return item.accountName || (item.connectionId ? `Account ${item.connectionId.slice(0, 8)}...` : "Unknown Account");
    case "keyName":return item.keyName || "Unknown Key";
    case "endpoint":return item.endpoint || "Unknown Endpoint";
    default:return item[keyField] || "Unknown";
  }
}

function groupDataByKey(dataMap, pendingMap, keyField, sortBy, sortOrder) {
  const data = sortData(dataMap, pendingMap, sortBy, sortOrder);
  const groups = Object.create(null);
  data.forEach((item) => {
    const gk = getGroupKey(item, keyField);
    if (!groups[gk]) {
      groups[gk] = {
        groupKey: gk,
        summary: { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, totalTokens: 0, cost: 0, inputCost: 0, cachedCost: 0, cacheCreationCost: 0, outputCost: 0, reasoningCost: 0, unsplitCost: 0, lastUsed: null, pending: 0 },
        items: []
      };
    }
    const s = groups[gk].summary;
    s.requests += item.requests || 0;
    s.promptTokens += item.promptTokens || 0;
    s.completionTokens += item.completionTokens || 0;
    s.cachedTokens += item.cachedTokens || 0;
    s.reasoningTokens += item.reasoningTokens || 0;
    s.cacheCreationTokens += item.cacheCreationTokens || 0;
    s.totalTokens += item.totalTokens || 0;
    s.cost += item.cost || 0;
    s.inputCost += item.inputCost || 0;
    s.cachedCost += item.cachedCost || 0;
    s.cacheCreationCost += item.cacheCreationCost || 0;
    s.outputCost += item.outputCost || 0;
    s.reasoningCost += item.reasoningCost || 0;
    s.unsplitCost += item.unsplitCost || 0;
    s.pending += item.pending || 0;
    if (item.lastUsed && (!s.lastUsed || new Date(item.lastUsed) > new Date(s.lastUsed))) {
      s.lastUsed = item.lastUsed;
    }
    groups[gk].items.push(item);
  });
  const rows = Object.values(groups);
  // The order of the largest individual request need not match the totals.
  // Group-level numeric columns sort by the number actually shown.
  if (rows.length && Object.hasOwn(rows[0].summary, sortBy)) {
    const sign = sortOrder === "desc" ? -1 : 1;
    const displayed = (row) => sortBy === "lastUsed"
      ? Date.parse(row.summary.lastUsed) || 0
      : row.summary[sortBy];
    rows.sort((a, b) => sign * (displayed(a) - displayed(b)));
  }
  return rows;
}

/** Return metadata only when a collapsed group represents one usage record. */
function getSingleGroupItem(group) {
  return group.items.length === 1 ? group.items[0] : null;
}



const TABLE_OPTIONS = [
{ value: "model", label: "Usage by Model" },
{ value: "provider", label: "Usage by Provider" },
{ value: "account", label: "Usage by Account" },
{ value: "apiKey", label: "Usage by API Key" },
{ value: "endpoint", label: "Usage by Endpoint" }];


const PERIODS = USAGE_PERIOD_OPTIONS;

/**
 * Bare same-origin JSON reads: HTTP failures reject without reading the body,
 * while every OK response (including 204/205) must contain valid JSON.
 */
const JSON_READ = { defaultHeaders: false, skipErrorBody: true, strictSuccessJson: true, parseEmptyJson: true };

// A failed stream frame must never cancel a good HTTP read or replace the
// last usable snapshot with an error object.
function isUsageSnapshot(value) {
  if (!isRecord(value) || !Number.isFinite(value.totalRequests)) return false;
  for (const key of ["activeRequests", "activeSessions", "recentRequests"]) {
    const items = value[key];
    if (items != null && (!Array.isArray(items) || !items.every((item) =>
      isRecord(item) && (item.provider == null || isString(item.provider)) &&
      (item.model == null || isString(item.model))))) return false;
  }
  for (const key of ["byModel", "byAccount", "byApiKey", "byEndpoint", "byProvider"]) {
    const group = value[key];
    if (group != null && (!isRecord(group) || !Object.values(group).every(isRecord))) return false;
  }
  return true;
}

export default function UsageStats({ period: periodProp, setPeriod: setPeriodProp, customRange = null, isCustomRange = false, hidePeriodSelector = false, resetNonce = 0, renderSections = null } = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const sortBy = searchParams.get("sortBy") || "rawModel";
  const sortOrder = searchParams.get("sortOrder") || "asc";

  const [stats, setStats] = useState(null);
  const [result, setResult] = useState(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [snapshot, setSnapshot] = useState(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [tableView, setTableView] = useState("model");
  const [viewMode, setViewMode] = useState("costs");
  const [{ providers, connections, knownEmpty }, setCatalog] = useState({ providers: [], connections: [], knownEmpty: false });
  const [periodLocal, setPeriodLocal] = useState("today");
  const [statsRequestGuard] = useState(createLatestRequestGuard);
  const liveOverlayRef = useRef({});
  const statsFetchAbortRef = useRef(null);
  const period = periodProp ?? periodLocal;
  const setPeriod = setPeriodProp ?? setPeriodLocal;

  // Preset SSE snapshots are period-keyed; only custom selections have date identity.
  const snapshotKey = JSON.stringify([period, isCustomRange ? customRange?.startDate || "" : "", isCustomRange ? customRange?.endDate || "" : ""]);
  const periodLabel = isCustomRange && customRange?.startDate && customRange?.endDate
    ? `${customRange.startDate} to ${customRange.endDate}`
    : PERIODS.find((option) => option.value === period)?.label || period;
  const request = useMemo(() => ({ snapshotKey, resetNonce, retryNonce }), [snapshotKey, resetNonce, retryNonce]);
  const pending = result?.request !== request;
  const loading = !stats && pending;
  const fetching = Boolean(stats) && pending;
  const requestError = pending ? "" : result.error;

  // Fetch connected providers once, deduplicate by provider type
  // Always include noAuth free providers (e.g. opencode) regardless of connections
  useEffect(() => {
    const controller = new AbortController();
    // An HTTP failure only blanks its own source; parse, network and abort errors
    // reject the whole load so a partial provider list is never published.
    const readOptional = (url) => api.get(url, { ...JSON_READ, signal: controller.signal }).catch((error) => {
      if (Object.hasOwn(error, "status")) return null;
      throw error;
    });
    Promise.all([
    readOptional("/api/providers"),
    readOptional("/api/provider-nodes"),
    // Not a raw fetch: settings stay behind the store's revision guard.
    requestSettings({ signal: controller.signal }).then((r) => r.ok ? r.json() : null)]
    ).
    then(([d, nodesData, settings]) => {
      const connections = Array.isArray(d?.connections) ? d.connections.filter((item) => isString(item?.provider)) : [];
      const providers = buildUsageProviders(
        connections,
        nodesData?.nodes || [],
        settings?.disabledFreeProviders || []
      );
      if (!controller.signal.aborted) setCatalog({
        providers, connections,
        knownEmpty: Array.isArray(d?.connections) && d.connections.length === 0,
      });
    }).
    catch(() => {});
    return () => controller.abort();
  }, []);

  /** Keep failed filtered reads distinct from successful empty snapshots; retry the current filter. */
  useEffect(() => {
    const controller = new AbortController();
    statsFetchAbortRef.current = controller;
    const requestToken = statsRequestGuard.begin();

    const rangeParams = isCustomRange && customRange?.startDate && customRange?.endDate ?
    `&startDate=${encodeURIComponent(customRange.startDate)}&endDate=${encodeURIComponent(customRange.endDate)}` :
    "";
    api.get(`/api/usage/stats?period=${encodeURIComponent(period)}${rangeParams}`, { ...JSON_READ, signal: controller.signal }).
    then((data) => {
      if (!isUsageSnapshot(data)) throw new Error("Usage statistics could not be refreshed.");
      if (!controller.signal.aborted && requestToken.isCurrent()) {
        // Never carry fields across completed reads, particularly after a reset.
        setStats(isCustomRange ? mergeUsageResponse(null, data, liveOverlayRef.current) : data);
        setSnapshot({ key: snapshotKey, label: periodLabel });
        setResult({ request, error: "" });
      }
    }).
    catch((error) => {
      if (controller.signal.aborted || !requestToken.isCurrent()) return;
      setResult({ request, error: "Usage statistics could not be refreshed." });
      if (error?.name !== "AbortError") console.error("Failed to fetch usage stats:", error);
    }).
    finally(() => {
      if (statsFetchAbortRef.current === controller) statsFetchAbortRef.current = null;
    });
    return () => {
      controller.abort();
      if (statsFetchAbortRef.current === controller) statsFetchAbortRef.current = null;
      requestToken.cancel();
    };
  }, [period, isCustomRange, customRange?.startDate, customRange?.endDate, statsRequestGuard, request, snapshotKey, periodLabel]);

  // Reuse the stream across retries. A current preset snapshot settles the
  // latest read, while a custom range still needs its own REST totals.
  const acceptLiveSnapshot = useEffectEvent((data) => {
    if (!isUsageSnapshot(data)) return;
    if (isCustomRange) {
      const overlay = {};
      for (const field of ["activeRequests", "activeSessions", "recentRequests", "errorProvider", "pending"]) {
        if (Object.hasOwn(data, field)) overlay[field] = data[field];
      }
      liveOverlayRef.current = overlay;
      setStats((previous) => previous && mergeUsageResponse(previous, previous, overlay));
      return;
    }
    statsFetchAbortRef.current?.abort();
    statsFetchAbortRef.current = null;
    setStats(data);
    setSnapshot({ key: snapshotKey, label: periodLabel });
    setResult({ request, error: "" });
  });

  /**
   * Upstream #3388: period-keyed SSE owns preset snapshots, while custom-range
   * REST totals stay authoritative because the stream cannot express dates.
   */
  useEffect(() => {
    let closed = false;
    liveOverlayRef.current = {};
    // Streaming stays on EventSource; the JSON client cannot consume it.
    const es = new EventSource(`/api/usage/stream?period=${encodeURIComponent(period)}`);

    es.onmessage = (e) => {
      if (closed) return;
      try {
        acceptLiveSnapshot(JSON.parse(e.data));
      } catch (err) {
        console.error("[SSE CLIENT] parse error:", err);
      }
    };

    return () => { closed = true; es.close(); };
  }, [period, isCustomRange, resetNonce]);

  const toggleSort = useCallback((tableType, field) => {
    const params = new URLSearchParams(searchParams.toString());
    if (params.get("sortBy") === field) {
      params.set("sortOrder", params.get("sortOrder") === "asc" ? "desc" : "asc");
    } else {
      params.set("sortBy", field);
      params.set("sortOrder", "asc");
    }
    router.replace(`?${params.toString()}`, { scroll: false });
  }, [searchParams, router]);

  // Compute active table data
  const activeTableConfig = useMemo(() => {
    if (!stats) return null;
    const providerBadge = (item) => <Badge tone={item.pending > 0 ? "accent" : "neutral"} size="sm">{item.provider || "—"}</Badge>;
    const neutralProviderBadge = (item) => <Badge tone="neutral" size="sm">{item.provider || "—"}</Badge>;
    switch (tableView) {
      case "model":{
          const pendingMap = stats.pending?.byModel || {};
          return {
            groupedData: groupDataByKey(stats.byModel, pendingMap, "rawModel", sortBy, sortOrder),
            storageKey: "usage-stats:expanded-models",
            emptyMessage: "No usage recorded yet.",
            groupColumns: [
              { key: "provider", label: "Provider", render: (group) => {
                const item = getSingleGroupItem(group);
                return item ? providerBadge(item) : <span className="text-dd-muted">—</span>;
              } },
              { key: "requests", label: "Requests", align: "right", render: (group) => fmt(group.summary.requests) },
              { key: "lastUsed", label: "Last Used", align: "right", render: (group) => <span className="whitespace-nowrap text-dd-muted">{fmtTime(group.summary.lastUsed)}</span> },
            ],
            detailColumns: [
              { key: "rawModel", label: "Model", render: (item) => <span className={`font-medium transition-colors ${item.pending > 0 ? "text-dd-accent" : ""}`}>{item.rawModel}</span> },
              { key: "provider", label: "Provider", render: (item) => providerBadge(item) },
              { key: "requests", label: "Requests", align: "right", render: (item) => fmt(item.requests) },
              { key: "lastUsed", label: "Last Used", align: "right", render: (item) => <span className="whitespace-nowrap text-dd-muted">{fmtTime(item.lastUsed)}</span> },
            ],
          };
        }
      case "provider":{
          return {
            groupedData: groupDataByKey(stats.byProvider, {}, "key", sortBy, sortOrder),
            storageKey: "usage-stats:expanded-providers",
            emptyMessage: "No provider usage recorded yet.",
            groupColumns: [
              { key: "requests", label: "Requests", align: "right", render: (group) => fmt(group.summary.requests) },
            ],
            detailColumns: [
              { key: "requests", label: "Requests", align: "right", render: (item) => fmt(item.requests) },
            ],
          };
        }
      case "account":{
          const pendingMap = {};
          if (stats?.pending?.byAccount) {
            Object.entries(stats.byAccount || {}).forEach(([accountKey, data]) => {
              const connPending = stats.pending.byAccount[data.connectionId];
              if (connPending) {
                const rawProvider = data.rawProvider || data.provider;
                const modelKey = rawProvider ? `${data.rawModel} (${rawProvider})` : data.rawModel;
                pendingMap[accountKey] = connPending[modelKey] || 0;
              }
            });
          }
          return {
            groupedData: groupDataByKey(stats.byAccount, pendingMap, "accountName", sortBy, sortOrder),
            storageKey: "usage-stats:expanded-accounts",
            emptyMessage: "No account-specific usage recorded yet.",
            groupColumns: [
              { key: "rawModel", label: "Model", render: (group) => {
                const item = getSingleGroupItem(group);
                return item?.rawModel || <span className="text-dd-muted">—</span>;
              } },
              { key: "provider", label: "Provider", render: (group) => {
                const item = getSingleGroupItem(group);
                return item ? providerBadge(item) : <span className="text-dd-muted">—</span>;
              } },
              { key: "requests", label: "Requests", align: "right", render: (group) => fmt(group.summary.requests) },
              { key: "lastUsed", label: "Last Used", align: "right", render: (group) => <span className="whitespace-nowrap text-dd-muted">{fmtTime(group.summary.lastUsed)}</span> },
            ],
            detailColumns: [
              { key: "accountName", label: "Account", render: (item) => <span className={`font-medium transition-colors ${item.pending > 0 ? "text-dd-accent" : ""}`}>{item.accountName || `Account ${item.connectionId?.slice(0, 8)}...`}</span> },
              { key: "rawModel", label: "Model", render: (item) => <span className={`font-medium transition-colors ${item.pending > 0 ? "text-dd-accent" : ""}`}>{item.rawModel}</span> },
              { key: "provider", label: "Provider", render: (item) => providerBadge(item) },
              { key: "requests", label: "Requests", align: "right", render: (item) => fmt(item.requests) },
              { key: "lastUsed", label: "Last Used", align: "right", render: (item) => <span className="whitespace-nowrap text-dd-muted">{fmtTime(item.lastUsed)}</span> },
            ],
          };
        }
      case "apiKey":{
          return {
            groupedData: groupDataByKey(disambiguateApiKeyNames(stats.byApiKey), {}, "keyName", sortBy, sortOrder),
            storageKey: "usage-stats:expanded-apikeys",
            emptyMessage: "No API key usage recorded yet.",
            groupColumns: [
              { key: "rawModel", label: "Model", render: (group) => {
                const item = getSingleGroupItem(group);
                return item?.rawModel || <span className="text-dd-muted">—</span>;
              } },
              { key: "provider", label: "Provider", render: (group) => {
                const item = getSingleGroupItem(group);
                return item ? neutralProviderBadge(item) : <span className="text-dd-muted">—</span>;
              } },
              { key: "requests", label: "Requests", align: "right", render: (group) => fmt(group.summary.requests) },
              { key: "lastUsed", label: "Last Used", align: "right", render: (group) => <span className="whitespace-nowrap text-dd-muted">{fmtTime(group.summary.lastUsed)}</span> },
            ],
            detailColumns: [
              { key: "keyName", label: "API Key Name", render: (item) => <span className="font-medium">{item.keyName}</span> },
              { key: "rawModel", label: "Model", render: (item) => item.rawModel },
              { key: "provider", label: "Provider", render: (item) => neutralProviderBadge(item) },
              { key: "requests", label: "Requests", align: "right", render: (item) => fmt(item.requests) },
              { key: "lastUsed", label: "Last Used", align: "right", render: (item) => <span className="whitespace-nowrap text-dd-muted">{fmtTime(item.lastUsed)}</span> },
            ],
          };
        }
      case "endpoint":
      default:{
          return {
            groupedData: groupDataByKey(stats.byEndpoint, {}, "endpoint", sortBy, sortOrder),
            storageKey: "usage-stats:expanded-endpoints",
            emptyMessage: "No endpoint usage recorded yet.",
            groupColumns: [
              { key: "rawModel", label: "Model", render: (group) => {
                const item = getSingleGroupItem(group);
                return item?.rawModel || <span className="text-dd-muted">—</span>;
              } },
              { key: "provider", label: "Provider", render: (group) => {
                const item = getSingleGroupItem(group);
                return item ? neutralProviderBadge(item) : <span className="text-dd-muted">—</span>;
              } },
              { key: "requests", label: "Requests", align: "right", render: (group) => fmt(group.summary.requests) },
              { key: "lastUsed", label: "Last Used", align: "right", render: (group) => <span className="whitespace-nowrap text-dd-muted">{fmtTime(group.summary.lastUsed)}</span> },
            ],
            detailColumns: [
              { key: "endpoint", label: "Endpoint", mono: true, render: (item) => <span className="font-mono text-xs">{item.endpoint}</span> },
              { key: "rawModel", label: "Model", render: (item) => item.rawModel },
              { key: "provider", label: "Provider", render: (item) => neutralProviderBadge(item) },
              { key: "requests", label: "Requests", align: "right", render: (item) => fmt(item.requests) },
              { key: "lastUsed", label: "Last Used", align: "right", render: (item) => <span className="whitespace-nowrap text-dd-muted">{fmtTime(item.lastUsed)}</span> },
            ],
          };
        }
    }
  }, [stats, tableView, sortBy, sortOrder]);

  const readFailure = <div className="flex flex-wrap items-center justify-between gap-2 rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger" role="alert">
    <p>{stats ? requestError : "Failed to load usage statistics."}{stats ? " Last received usage remains visible." : ""}</p>
    <Button variant="secondary" size="sm" disabled={fetching} onClick={() => setRetryNonce((value) => value + 1)}>Retry usage</Button>
  </div>;
  // The V5 usage page passes `renderSections` to place each report in the widget layout.
  // Without it the original single-column composition below is rendered unchanged.

  const spinner =
  <div className="flex items-center justify-center gap-2 py-6 text-dd-muted" role="status">
      <span aria-hidden="true" className="material-symbols-outlined text-[20px] animate-spin">progress_activity</span>
      <span className="text-[13px]">Loading usage statistics</span>
    </div>;

  if (!stats && !renderSections) return <div>{loading ? spinner : readFailure}</div>;

  // A request can arrive before the provider catalog, or use a provider
  // outside the configured list. Its activity must still appear on the map.
  const activeProviders = new Set((stats?.activeRequests || []).map((request) => request.provider?.toLowerCase()).filter(Boolean));
  const listed = new Set(providers.map((item) => item.provider?.toLowerCase()));
  const mapProviders = [...providers, ...[...activeProviders].filter((id) => !listed.has(id)).map((provider) => ({ provider }))];
  const topology = stats ? (
    <ProviderTopology
      providers={mapProviders}
      activeRequests={stats.activeRequests || []}
      lastProvider={stats.recentRequests?.[0]?.provider || ""}
      errorProvider={stats.errorProvider || ""}
    />
  ) : null;
  const requestsPanel = stats ? <RequestsPanel recentRequests={stats.recentRequests || []} activeSessions={stats.activeSessions || []} formatToken={formatCompactToken} /> : null;

  // Token / Cost chart — preset ranges only. On a custom calendar range the
  // chart endpoint has no matching window, so show an honest note instead
  // of a graph that disagrees with the cards/table above. Request count is
  // stable but can miss a 24h refresh when one request enters as another
  // ages out.
  const gettingStarted = knownEmpty && period === "today" && !isCustomRange &&
    stats?.totalRequests === 0 && snapshot?.key === snapshotKey && !requestError &&
    !stats?.recentRequests?.length && !stats?.activeRequests?.length;
  const chart = isCustomRange ?
  <div className="flex items-center gap-2 rounded-dd-lg border border-dd-border bg-dd-surface p-4 text-[13px] text-dd-muted">
      Chart shows preset ranges only — pick a preset to view graph.
    </div> :
  <UsageChart period={period} refreshKey={stats?.totalRequests} gettingStarted={gettingStarted} />;

  const breakdown =
  <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select aria-label="Usage grouping" options={TABLE_OPTIONS} value={tableView} onChange={setTableView} size="sm" fullWidth={false} className="w-44 max-w-full" />
        <SegmentedControl aria-label="Usage value type" options={[{ value: "costs", label: "Costs" }, { value: "tokens", label: "Tokens" }]} value={viewMode} onChange={setViewMode} size="sm" />
      </div>
      {loading ? spinner : activeTableConfig &&
    <UsageTable
      title=""
      groupedData={activeTableConfig.groupedData}
      groupColumns={activeTableConfig.groupColumns}
      detailColumns={activeTableConfig.detailColumns}
      tableType={tableView}
      sortBy={sortBy}
      sortOrder={sortOrder}
      onToggleSort={toggleSort}
      valueMode={viewMode}
      storageKey={activeTableConfig.storageKey}
      emptyMessage={activeTableConfig.emptyMessage} />

    }
    </div>;

  const periodSelector = !hidePeriodSelector &&
  <div className="flex w-full items-center gap-2 sm:w-auto sm:self-end">
      <SegmentedControl aria-label="Usage period" options={PERIODS} value={period} onChange={setPeriod} disabled={fetching} size="sm" />
      {fetching && <span aria-hidden="true" className="material-symbols-outlined text-[16px] text-dd-muted animate-spin">progress_activity</span>}
    </div>;
  const periodStatus = snapshot && snapshot.key !== snapshotKey ? <p role="status">Showing previous {snapshot.label} usage. {fetching ? "Updating selected period…" : "Waiting for the selected period."}</p> : fetching && stats ? <p role="status">Updating usage…</p> : null;

  if (renderSections) {
    // One status for the shared read. Independent reports stay available
    // and the toolbar remains usable while this snapshot is unavailable.
    const ready = stats && !loading;
    const status = (
      <>
        {periodSelector}
        {periodStatus}
        {!stats && (loading || fetching) ? spinner : null}
        {(!stats && !loading && !fetching) || (stats && requestError) ? readFailure : null}
      </>
    );
    return renderSections({
      overview: ready ? <OverviewCards stats={stats} /> : null,
      topology: ready ? (
        <Disclosure
          title="Provider connections"
          icon="hub"
          className="rounded-dd-lg border border-dd-border bg-dd-surface px-3 py-1"
          summary={`${mapProviders.length} available · ${activeProviders.size} active`}
          onToggle={(event) => setMapOpen(event.currentTarget.open)}
        >
          {mapOpen ? topology : null}
        </Disclosure>
      ) : null,
      requests: ready ? requestsPanel : null,
      chart: ready ? chart : null,
      breakdown: ready && !gettingStarted ? breakdown : null,
    }, status, connections);

  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {/* Period selector (hidden when controlled by parent) */}
      {periodSelector}

      {periodStatus}
      {stats && requestError ? readFailure : null}

      {/* Overview cards */}
      {loading ? spinner : <OverviewCards stats={stats} />}

      {/* Provider topology + tabbed requests panel */}
      {loading ? spinner :
      <div className="grid min-w-0 grid-cols-1 items-stretch gap-2 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
          {topology}
          {requestsPanel}
        </div>
      }

      {loading ? spinner : chart}

      {/* Table with dropdown selector */}
      {breakdown}
    </div>);

}
