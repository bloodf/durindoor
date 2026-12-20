"use client";

import { requestSettings } from "@/store/settingsStore";
import { REQUEST_DETAILS_TITLE } from "@/i18n/keyedMessages";
import { useKeyedMessage } from "@/i18n/useKeyedMessage";
import { get } from "@/shared/utils/api.js";

import { getCacheCreationTokens, getOutputTokens } from "./tokenDisplay.js";
import { useId, useState, useEffect, useRef } from "react";
import { Card } from "@/shared/ui/components/Card.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Drawer from "@/shared/ui/components/Drawer.jsx";
import Pagination from "@/shared/ui/components/Pagination.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import { AI_PROVIDERS, getProviderByAlias } from "@/shared/constants/providers";
import { isObject, isRecord, isString } from "../../../../../shared/utils/typeChecks.js";

const REQUEST_DETAIL_ROWS_PER_PAGE_OPTIONS = [10, 20, 50, 100, "all"];
const REQUEST_DETAIL_MAX_PAGE_SIZE = 100;
const REQUEST_DETAIL_PAGE_SIZE = 20;

// A received HTTP failure is shown inline. Fetch and JSON exceptions also need diagnostics.
class RequestDetailsHttpError extends Error {}

/**
 * Every read parses JSON strictly, 204/205 included, so a missing or malformed body is a failure,
 * and sends no default headers. Metadata reads parse on every status. Request pages reject an
 * HTTP failure before reading its body.
 */
const STRICT_JSON_READ = { strictJson: true, parseEmptyJson: true, defaultHeaders: false };

// The client's HTTP errors carry `status` and `body`; network and parse exceptions do not.
const isHttpError = (error) => error instanceof Error && Object.hasOwn(error, "status") && Object.hasOwn(error, "body");

/** Metadata reads accept the JSON body of an HTTP failure, literal null included, as the result. */
function acceptHttpErrorBody(error) {
  if (isHttpError(error)) return error.body;
  throw error;
}

const PAYLOAD_STAGES = [
  { field: "request", label: "Client request" },
  { field: "providerRequest", label: "Provider request" },
  { field: "providerResponse", label: "Provider response" },
  { field: "response", label: "Client response" },
];

// The tree and clipboard expose the entire row. Reject unexpected payload fields before storing it.
const METADATA_KEYS = new Set(["redacted", "version", "present", "type", "bytes"]);
const PAYLOAD_TYPES = new Set(["none", "string", "object", "array", "bytes", "buffer", "stream", "boolean", "number"]);

function validDetail(row) {
  if (!isRecord(row) || !(isString(row.id) || Number.isSafeInteger(row.id))) return false;
  if ([row.model, row.provider, row.status, row.timestamp, row.latency?.total, row.pxpipe?.reason,
    row.pxpipe?.savedPct, row.pxpipe?.imageCount, row.pxpipe?.durationMs].some((value) => value != null && isObject(value))) return false;
  return PAYLOAD_STAGES.every(({ field }) => {
    const value = row[field];
    return value == null || (value.redacted === true && value.version === 1 &&
      (value.present === true || value.present === false) && PAYLOAD_TYPES.has(value.type) &&
      (value.bytes === undefined || (Number.isSafeInteger(value.bytes) && value.bytes >= 0)) &&
      Object.keys(value).every((key) => METADATA_KEYS.has(key)));
  });
}

function validatePage(data, page, pageSize) {
  const meta = data?.pagination;
  if (!Array.isArray(data?.details) || !data.details.every(validDetail) ||
      (meta !== undefined && !isRecord(meta)) ||
      (meta?.page !== undefined && meta.page !== page) ||
      (page > 1 && meta?.totalPages === undefined) ||
      (data.details.length > 0 && (meta?.totalPages === 0 || meta?.totalItems === 0)) ||
      (meta?.pageSize !== undefined && meta.pageSize !== pageSize) ||
      [meta?.totalItems, meta?.totalPages].some((n) => n !== undefined && (!Number.isSafeInteger(n) || n < 0)) ||
      (meta?.totalPages !== undefined && page > Math.max(1, meta.totalPages))) {
    throw new TypeError("Invalid request details response");
  }
  return data;
}

function PayloadMetadata({ detail }) {
  return (
    <Disclosure title="Diagnostic payloads" defaultOpen={true} icon="privacy_tip">
      <div className="flex flex-col gap-0.5">
        <p className="text-[13px] font-medium text-dd-text">Payloads intentionally redacted</p>
        <p className="text-[13px] text-dd-muted">Only presence, type, and byte length are retained for diagnostics.</p>
        <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1">
          {PAYLOAD_STAGES.map(({ field, label }) => {
            const metadata = detail?.[field] || {};
            return (
              <div key={field} className="text-xs">
                <dt className="font-medium text-dd-text">{label}</dt>
                <dd className="text-dd-muted">
                  {metadata.present ? `${metadata.type || "payload"}${Number.isSafeInteger(metadata.bytes) ? ` · ${metadata.bytes} bytes` : ""}` : "Not present"}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </Disclosure>
  );
}

let providerNameCache = null;
let providerNodesCache = null;

async function fetchProviderNames() {
  if (providerNameCache && providerNodesCache) {
    return { providerNameCache, providerNodesCache };
  }
  const nodesData = await get("/api/provider-nodes", STRICT_JSON_READ).catch(acceptHttpErrorBody);
  const nodes = nodesData.nodes || [];
  providerNodesCache = {};
  for (const node of nodes) {
    providerNodesCache[node.id] = node.name;
  }
  providerNameCache = {
    ...AI_PROVIDERS,
    ...providerNodesCache,
  };
  return { providerNameCache, providerNodesCache };
}

function getProviderName(providerId, cache) {
  if (!providerId) return providerId;
  if (!cache) return providerId;
  const cached = cache[providerId];
  if (isString(cached)) return cached;
  if (cached?.name) return cached.name;
  const providerConfig = getProviderByAlias(providerId) || AI_PROVIDERS[providerId];
  return providerConfig?.name || providerId;
}

function getCachedTokens(tokens) {
  return tokens?.cached_tokens || tokens?.cache_read_input_tokens || tokens?.prompt_tokens_details?.cached_tokens || 0;
}

function getInputTokens(tokens) {
  const prompt = tokens?.prompt_tokens || tokens?.input_tokens || 0;
  const cache = getCachedTokens(tokens);
  return prompt < cache ? cache : prompt;
}

function getCacheReadTokens(tokens) {
  return tokens?.cache_read_input_tokens || tokens?.cached_tokens || tokens?.prompt_tokens_details?.cached_tokens || 0;
}

/**
 * Gateway-measured tok/s excluding TTFT (port of OmniRoute #12631), derived
 * from the same output token count and latency columns already recorded on
 * every request row — no schema change needed.
 */
function getTokensPerSecond(row) {
  const outputTokens = getOutputTokens(row.tokens);
  // A TTFT of 0 means "not measured" (non-streaming): there is no decode time to rate.
  const ttft = row.latency?.ttft || 0;
  const generationMs = (row.latency?.total || 0) - ttft;
  if (outputTokens <= 0 || !ttft || generationMs <= 0) return null;
  return outputTokens / (generationMs / 1000);
}

function formatTtft(ttft) {
  return ttft ? `${ttft}ms` : "-";
}

/** Percentage of input tokens served from cache, clamped to [0, 100]. Port of OmniRoute #11970. */
function formatCachePercentage(tokensIn, cacheRead) {
  if (!tokensIn || tokensIn <= 0) return 0;
  if (!cacheRead || cacheRead <= 0) return 0;
  return Math.min(100, Math.round((cacheRead / tokensIn) * 100));
}

/**
 * Collapsible JSON tree using native <details>/<summary> (port of OmniRoute
 * #11703, adapted to avoid the react18-json-view dependency the fork doesn't
 * carry). Payloads reaching this component are already server-redacted
 * metadata, so rendering the whole row is safe.
 */
function JsonTreeNode({ name, data }) {
  const [expanded, setExpanded] = useState(false);
  if (data === null || !isObject(data)) {
    return (
      <div className="flex gap-2 py-0.5 pl-3 text-[12px] font-mono">
        <span className="text-dd-muted">{name}:</span>
        <span className="break-all text-dd-text">{JSON.stringify(data)}</span>
      </div>
    );
  }
  const entries = Array.isArray(data) ? data.map((value, index) => [index, value]) : Object.entries(data);
  if (entries.length === 0) {
    return (
      <div className="py-0.5 pl-3 text-[12px] font-mono text-dd-muted">
        {name}: {Array.isArray(data) ? "[]" : "{}"}
      </div>
    );
  }
  return (
    <details className="pl-3" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="list-item min-h-dd-control-sm cursor-pointer py-1.5 text-[12px] font-mono text-dd-text outline-none focus-visible:rounded-dd focus-visible:shadow-dd-focus">
        {name} <span className="text-dd-muted">{Array.isArray(data) ? `[${entries.length}]` : `{${entries.length}}`}</span>
      </summary>
      {expanded && entries.map(([key, value]) => (
        <JsonTreeNode key={key} name={String(key)} data={value} />
      ))}
    </details>
  );
}

/** Scope copy feedback and its timer to the current inspector session. */
function CopyDetail({ selectedDetail }) {
  const [copiedAll, setCopiedAll] = useState(false);
  const copiedResetTimer = useRef(null);
  const isMounted = useRef(false);

  // A pending "Copied" reset must not outlive the tab (OmniRoute #21055).
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      clearTimeout(copiedResetTimer.current);
    };
  }, []);

  // Copy the whole (already-redacted) detail row as one block instead of
  // making the user copy each field. Port of OmniRoute #11083.
  const handleCopyAll = async () => {
    if (!selectedDetail) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(selectedDetail, null, 2));
      if (!isMounted.current) return;
      setCopiedAll(true);
      clearTimeout(copiedResetTimer.current);
      copiedResetTimer.current = setTimeout(() => setCopiedAll(false), 2000);
    } catch (error) {
      console.error("Failed to copy request detail:", error);
    }
  };

  return (
    <Button variant="secondary" size="sm" icon={copiedAll ? "check" : "content_copy"} onClick={handleCopyAll}>
      {copiedAll ? "Copied" : "Copy all"}
    </Button>
  );
}

function RedactedTree({ detail }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <Disclosure title="Raw detail (JSON tree)" icon="data_object" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      {expanded && Object.entries(detail).map(([key, value]) => (
        <JsonTreeNode key={key} name={key} data={value} />
      ))}
    </Disclosure>
  );
}

export default function RequestDetailsTab({ resetNonce = 0 } = {}) {
  const requestDetailsTitle = useKeyedMessage(REQUEST_DETAILS_TITLE);
  const [query, setQuery] = useState({
    page: 1, pageSize: REQUEST_DETAIL_PAGE_SIZE, resetNonce,
    filters: { provider: "", startDate: "", endDate: "" },
  });
  const { filters } = query;
  const dateFieldsId = useId();
  const [datesOpen, setDatesOpen] = useState(false);
  const datesActive = Boolean(filters.startDate || filters.endDate);
  // Only a completed query can publish rows. On failure retain the last matching
  // filter's rows together with their original page and size, including failed All reads.
  const [result, setResult] = useState(null);
  const loading = result?.query !== query;
  const fetchError = loading ? null : result.error;
  const details = loading ? [] : result.rows;
  const pagination = result?.pagination;
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [providers, setProviders] = useState([]);
  const [providerNameCache, setProviderNameCache] = useState(null);
  const [observabilityEnabled, setObservabilityEnabled] = useState(null);
  useEffect(() => {
    async function fetchProviders() {
      try {
        const data = await get("/api/usage/providers", STRICT_JSON_READ).catch(acceptHttpErrorBody);
        setProviders(data.providers || []);
        const cache = await fetchProviderNames();
        setProviderNameCache(cache.providerNameCache);
      } catch (error) {
        console.error("Failed to fetch providers:", error);
      }
    }
    fetchProviders();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    requestSettings({ signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data && !controller.signal.aborted) setObservabilityEnabled(data.enableObservability === true); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // Discard cleared history before painting, including an open inspector.
  if (query.resetNonce !== resetNonce) {
    setQuery({ ...query, resetNonce, page: 1 });
    setSelectedDetail(null);
    setResult(null);
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function fetchDetails() {
      const buildParams = (page, pageSize) => {
        const params = new URLSearchParams({ page: page.toString(), pageSize: pageSize.toString() });
        if (filters.provider) params.append("provider", filters.provider);
        if (filters.startDate) params.append("startDate", filters.startDate);
        if (filters.endDate) params.append("endDate", filters.endDate);
        return params;
      };
      const requestPage = (page, pageSize) => get(
        `/api/usage/request-details?${buildParams(page, pageSize).toString()}`,
        { ...STRICT_JSON_READ, skipErrorBody: true, signal },
      ).catch((error) => {
        if (isHttpError(error)) throw new RequestDetailsHttpError(`Request details failed: ${error.status}`);
        throw error;
      }).then((data) => validatePage(data, page, pageSize));
      const allMode = query.pageSize === "all";
      const firstPage = allMode ? 1 : query.page;
      const firstPageSize = allMode ? REQUEST_DETAIL_MAX_PAGE_SIZE : query.pageSize;
      const data = await requestPage(firstPage, firstPageSize);
      if (signal.aborted) return;
      let rows = data.details;
      const totalItems = data.pagination?.totalItems ?? rows.length;
      const totalPages = data.pagination?.totalPages ?? 1;
      if (allMode) {
        for (let page = 2; page <= totalPages && rows.length < totalItems; page += 1) {
          const next = await requestPage(page, REQUEST_DETAIL_MAX_PAGE_SIZE);
          if (signal.aborted) return;
          const chunk = next.details;
          if (chunk.length === 0) break;
          rows = rows.concat(chunk);
        }
      }
      if (!signal.aborted) {
        setResult({
          query, rows, error: null,
          pagination: { page: firstPage, pageSize: query.pageSize, totalItems, totalPages: allMode ? 1 : totalPages },
        });
      }
    }
    fetchDetails().catch((error) => {
      if (signal.aborted) return;
      const aborted = error?.name === "AbortError";
      if (!aborted && !(error instanceof RequestDetailsHttpError)) {
        console.error("Failed to fetch request details:", error);
      }
      setResult((previous) => ({
        query,
        rows: previous?.query.filters === filters && previous.query.resetNonce === query.resetNonce ? previous.rows : [],
        pagination: previous?.pagination,
        error: aborted ? null : error?.message || "Failed to fetch request details",
      }));
    });
    return () => controller.abort();
  }, [query, filters]);

  const handlePageChange = (newPage) => {
    if (!Number.isSafeInteger(newPage) || newPage < 1 || newPage > pagination.totalPages) return;
    setSelectedDetail(null);
    setQuery({ ...query, page: newPage, pageSize: pagination.pageSize });
  };

  const handlePageSizeChange = (newPageSize) => {
    const size = newPageSize === "all"
      ? "all"
      : Math.min(REQUEST_DETAIL_MAX_PAGE_SIZE, Math.max(1, Number(newPageSize) || REQUEST_DETAIL_PAGE_SIZE));
    setSelectedDetail(null);
    setQuery({ ...query, pageSize: size, page: 1 });
  };

  const updateFilters = (changes) => {
    setSelectedDetail(null);
    setQuery((prev) => ({ ...prev, filters: { ...prev.filters, ...changes }, page: 1 }));
  };

  const providerOptions = [
    { value: "", label: "All providers" },
    ...providers.map((provider) => ({ value: provider.id, label: provider.name })),
  ];

  const columns = [
    { key: "model", label: "Model / Provider", rowHeader: true, render: (row) => (
      <div className="w-40 sm:w-52">
        <span className="block truncate font-mono text-xs" title={row.model}>{row.model}</span>
        <span className="block truncate text-xs text-dd-muted">{getProviderName(row.provider, providerNameCache)}</span>
      </div>
    ) },
    { key: "action", label: "Action", align: "center", render: (row) => (
      <Button variant="secondary" size="sm" onClick={() => setSelectedDetail(row)}>Detail</Button>
    ) },
    { key: "timestamp", label: "Timestamp", render: (row) => (
      <time className="block w-28 text-xs">{new Date(row.timestamp).toLocaleString()}</time>
    ) },
    { key: "inputTokens", label: "Input", align: "right", mono: true, render: (row) => getInputTokens(row.tokens).toLocaleString() },
    { key: "cached", label: "Cached", align: "right", mono: true, render: (row) => (getCachedTokens(row.tokens) > 0 ? getCachedTokens(row.tokens).toLocaleString() : "—") },
    { key: "cacheHitPct", label: "Cache hit", align: "right", mono: true, render: (row) => {
      const pct = formatCachePercentage(getInputTokens(row.tokens), getCachedTokens(row.tokens));
      return pct > 0 ? `${pct}%` : "—";
    } },
    { key: "cacheCreation", label: "Cache creation", align: "right", mono: true, render: (row) => (getCacheCreationTokens(row.tokens) > 0 ? getCacheCreationTokens(row.tokens).toLocaleString() : "—") },
    { key: "outputTokens", label: "Output", align: "right", mono: true, render: (row) => (getOutputTokens(row.tokens).toLocaleString()) },
    { key: "latency", label: "Latency", render: (row) => {
      const tps = getTokensPerSecond(row);
      return (
        <div className="grid grid-cols-[auto_auto] gap-x-2 whitespace-nowrap text-xs text-dd-muted">
          <span>TTFT: <span className="font-mono text-dd-text">{formatTtft(row.latency?.ttft)}</span></span>
          <span>Total: <span className="font-mono text-dd-text">{row.latency?.total || 0}ms</span></span>
          {tps != null ? <span>Tok/s: <span className="font-mono text-dd-text">{tps.toFixed(1)}</span></span> : null}
        </div>
      );
    } },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-2 text-[13px]">
      <div className="grid min-w-0 grid-cols-1 items-end gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
        <Select size="sm" aria-label="Provider" options={providerOptions} value={filters.provider} onChange={(provider) => updateFilters({ provider })} />
        <div className="flex min-w-0 flex-wrap items-center gap-1 sm:contents">
          <div className="mr-auto sm:hidden">
            <Button size="sm" variant="secondary" aria-expanded={datesOpen} aria-controls={dateFieldsId}
              icon={datesOpen ? "expand_less" : "expand_more"} onClick={() => setDatesOpen((open) => !open)}>
              {datesActive ? "Date range active" : "Date range"}
            </Button>
          </div>
          {/* Keep one pair of controls mounted across breakpoints so resizing preserves edits. */}
          <div id={dateFieldsId} className={`${datesOpen ? "grid grid-cols-1 gap-2" : "hidden"} order-last w-full sm:order-none sm:contents`}>
            <Input size="sm" className="min-w-0 max-w-full" label="Start date" type="datetime-local" value={filters.startDate} onChange={(event) => updateFilters({ startDate: event.target.value })} />
            <Input size="sm" className="min-w-0 max-w-full" label="End date" type="datetime-local" value={filters.endDate} onChange={(event) => updateFilters({ endDate: event.target.value })} />
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1">
            {filters.provider || datesActive ? (
              <Button size="sm" variant="ghost" onClick={() => updateFilters({ provider: "", startDate: "", endDate: "" })}>Clear filters</Button>
            ) : null}
            <Button size="sm" variant="secondary" icon="refresh" onClick={() => setQuery({ ...query })} loading={loading} aria-label="Refresh">Refresh</Button>
          </div>
        </div>
      </div>

      {fetchError ? (
        <div role="alert" className="rounded-dd-lg border border-dd-danger bg-dd-surface-2 px-3 py-2 text-[13px] text-dd-danger">
          {fetchError}
        </div>
      ) : null}

      {/* A failed read cannot establish an empty result. Keep matching rows and their pager available. */}
      {!fetchError || details.length > 0 ? (
        <Card padding={false}>
          <DataTable
            framed={false}
            columns={columns}
            rows={details}
            keyFn={(row) => row.id}
            density="compact"
            loading={loading}
            emptyState={observabilityEnabled === false
              ? {
                  icon: "visibility_off",
                  title: "Request details logging is turned off",
                  message: "Enable Observability in Settings to start recording every request here.",
                  action: { label: "Open Settings", icon: "settings", href: "/dashboard/profile" },
                }
              : { icon: "inbox", title: "No request details found" }}
          />
          {!loading && details.length > 0 ? (
            <div className="border-t border-dd-border-subtle px-3 py-2">
              <Pagination
                page={pagination.page}
                pageCount={Math.max(1, pagination.totalPages)}
                total={pagination.totalItems}
                rowsPerPage={pagination.pageSize}
                rowsPerPageOptions={REQUEST_DETAIL_ROWS_PER_PAGE_OPTIONS}
                onPage={handlePageChange}
                onRowsPerPageChange={handlePageSizeChange}
              />
            </div>
          ) : null}
        </Card>
      ) : null}

      <Drawer
        open={Boolean(selectedDetail)}
        onClose={() => setSelectedDetail(null)}
        title={<span data-i18n-skip="true">{requestDetailsTitle}</span>}
        width={520}
      >
        {selectedDetail ? (
          <div key={selectedDetail.id} className="min-w-0 divide-y divide-dd-border-subtle [overflow-wrap:anywhere]">
            <div className="flex items-center justify-between gap-2 pb-2">
              <Badge tone={selectedDetail.status === "success" ? "success" : "danger"} size="sm">{selectedDetail.status}</Badge>
              <CopyDetail selectedDetail={selectedDetail} />
            </div>
            <Disclosure title="Summary" defaultOpen={true} icon="info">
              <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <div className="flex flex-col gap-0.5">
                  <span className="text-dd-muted">ID</span>
                  <span className="break-all font-mono text-dd-text" data-i18n-skip="true">{selectedDetail.id}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-dd-muted">Timestamp</span>
                  <span className="text-dd-text">{new Date(selectedDetail.timestamp).toLocaleString()}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-dd-muted">Provider</span>
                  <span className="font-medium text-dd-text">{getProviderName(selectedDetail.provider, providerNameCache)}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-dd-muted">Model</span>
                  <span className="font-mono text-dd-text" data-i18n-skip="true">{selectedDetail.model}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-dd-muted">Latency</span>
                  <span className="font-mono text-dd-text">
                    TTFT {formatTtft(selectedDetail.latency?.ttft)} / Total {selectedDetail.latency?.total || 0}ms
                    {getTokensPerSecond(selectedDetail) != null ? ` / ${getTokensPerSecond(selectedDetail).toFixed(1)} tok/s` : ""}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-dd-muted">Input tokens</span>
                  <span className="font-mono text-dd-text">{getInputTokens(selectedDetail.tokens).toLocaleString()}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-dd-muted">Output tokens</span>
                  <span className="font-mono text-dd-text">{getOutputTokens(selectedDetail.tokens).toLocaleString()}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-dd-muted">Cache creation</span>
                  <span className="font-mono text-dd-text">{getCacheCreationTokens(selectedDetail.tokens).toLocaleString()}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-dd-muted">Cached</span>
                  <span className="font-mono text-dd-text">{getCacheReadTokens(selectedDetail.tokens).toLocaleString()}</span>
                </div>
              </div>
            </Disclosure>

            {selectedDetail.pxpipe ? (
              <div className="py-2">
                <div className="mb-3 flex items-center gap-2">
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-dd-muted">image</span>
                  <span className="text-[13px] font-semibold text-dd-text">PXPIPE</span>
                  <Badge tone={selectedDetail.pxpipe.applied ? "success" : "warning"} size="sm">{selectedDetail.pxpipe.applied ? "Activated" : "Skipped"}</Badge>
                </div>
                {selectedDetail.pxpipe.applied ? (
                  <div className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-dd-muted">Original (est.)</span>
                      <span className="font-mono text-dd-text">{(selectedDetail.pxpipe.tokensBeforeEst || 0).toLocaleString()} tokens</span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-dd-muted">Compressed (est.)</span>
                      <span className="font-mono text-dd-text">{(selectedDetail.pxpipe.tokensAfterEst || 0).toLocaleString()} tokens</span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-dd-muted">Saved</span>
                      <span className="font-mono text-dd-success">{selectedDetail.pxpipe.savedPct || 0}%</span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-dd-muted">Images</span>
                      <span className="font-mono text-dd-text">{selectedDetail.pxpipe.imageCount || 0} ({selectedDetail.pxpipe.durationMs || 0}ms)</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-[13px] text-dd-muted">
                    Reason: <span className="font-mono">{selectedDetail.pxpipe.reason}</span>
                    {selectedDetail.pxpipe.detail ? ` — ${selectedDetail.pxpipe.detail}` : ""}
                  </p>
                )}
              </div>
            ) : null}

            <PayloadMetadata detail={selectedDetail} />
            <RedactedTree detail={selectedDetail} />
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
