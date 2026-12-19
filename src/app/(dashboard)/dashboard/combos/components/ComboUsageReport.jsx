"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, CardHeader, CardContent } from "@/shared/ui/components/Card.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import { buildConnectionNameMap, connectionDisplayName } from "@/shared/utils/connectionDisplay.js";
import { get } from "@/shared/utils/api.js";
import { isRecord, isString } from "@/shared/utils/typeChecks.js";
import { formatUsageCost as money } from "@/shared/utils/formatCompact.js";

const fmt = (value) => new Intl.NumberFormat().format(value || 0);

function isUsageRow(row) {
  return isRecord(row) &&
    [row.comboName, row.provider, row.model].every((value) => value == null || isString(value)) &&
    [row.requests, row.promptTokens, row.completionTokens, row.cost, row.share]
      .every((value) => value == null || Number.isFinite(value));
}

function isReport(data) {
  return Array.isArray(data?.rows) && data.rows.every(isUsageRow) &&
    (data.modelBreakdown == null || (Array.isArray(data.modelBreakdown) && data.modelBreakdown.every(isUsageRow))) &&
    (data.unattributed == null || isUsageRow(data.unattributed)) &&
    (data.boundary == null || isString(data.boundary));
}

// One lookup per row. Named properties distinguish missing fields from
// explicit nulls and keep renamed combos separate on the same connection.
function groupKey({ comboId, comboName, connectionId }) {
  return JSON.stringify({ comboId, comboName, connectionId });
}

function indexModels(models) {
  const groups = new Map();
  for (const model of models) {
    const key = groupKey(model);
    const entries = groups.get(key);
    if (entries) entries.push(model);
    else groups.set(key, [model]);
  }
  return groups;
}

const buildColumns = (connectionNames, models) => [
  { key: "comboName", label: "Combo", render: (row) => <span className="font-medium text-dd-text">{row.comboName}</span> },
  { key: "connectionId", label: "Connection", mono: true, render: (row) => row.connectionId ? connectionDisplayName(row.connectionId, connectionNames) : <span className="text-dd-muted">No connection recorded</span> },
  { key: "models", label: "Model served", render: (row) => {
    const entries = models.get(groupKey(row)) ?? [];
    return entries.length ? entries.map((model) => <div key={JSON.stringify([model.provider, model.model])}>{model.provider} / {model.model}: {fmt(model.requests)} ({model.share}% of combo)</div>) : <span className="text-dd-muted">Not recorded</span>;
  } },
  { key: "requests", label: "Requests", align: "right", mono: true, render: (row) => fmt(row.requests) },
  { key: "promptTokens", label: "Input", align: "right", mono: true, render: (row) => fmt(row.promptTokens) },
  { key: "completionTokens", label: "Output", align: "right", mono: true, render: (row) => fmt(row.completionTokens) },
  { key: "cost", label: "Est. cost", align: "right", mono: true, render: (row) => <span className="text-dd-warning">{money(row.cost)}</span> },
];

export default function ComboUsageReport({ period, customRange, resetNonce, connections, periodLabel, title = "Combo connection usage", hideWhenEmpty = false }) {
  const [result, setResult] = useState(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [connectionNames, setConnectionNames] = useState({});
  const startDate = customRange?.startDate;
  const endDate = customRange?.endDate;
  const request = useMemo(() => {
    const value = new URLSearchParams({ period });
    if (startDate && endDate) {
      value.set("startDate", startDate);
      value.set("endDate", endDate);
    }
    return { params: value.toString(), resetNonce, retryNonce };
  }, [period, startDate, endDate, resetNonce, retryNonce]);
  const loading = result?.request !== request;
  const error = loading ? null : result.error;
  const report = result?.report;

  useEffect(() => {
    const controller = new AbortController();
    // strictJson + parseEmptyJson surface parse errors, empty 204/205 included,
    // instead of returning a null that would clear the report; literal JSON null
    // still does. skipErrorBody decides HTTP failures by status, body unread.
    get(`/api/usage/combos?${request.params}`, {
      signal: controller.signal, defaultHeaders: false,
      strictJson: true, parseEmptyJson: true, skipErrorBody: true,
    })
      .catch((err) => {
        // Only the helper's HTTP errors carry a status; keep this report's wording.
        if (err?.status !== undefined) throw new Error(`Combo usage request failed: ${err.status}`);
        throw err;
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          if (data != null && !isReport(data)) {
            throw new Error("Invalid combo usage report.");
          }
          setResult({ request, report: data, error: null });
          setPage(1);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted && err?.name !== "AbortError") {
          console.error("Failed to fetch combo usage report:", err);
          setResult((previous) => ({
            request,
            report: previous?.report,
            error: err.message || "Failed to fetch combo usage report",
          }));
        }
      });
    return () => controller.abort();
  }, [request]);

  // The Combos page already owns this catalog. Standalone usage widgets load it once.
  useEffect(() => {
    if (connections) return;
    let cancelled = false;
    get("/api/providers", { cache: "no-store", skipErrorBody: true })
      .then((body) => { if (!cancelled && body) setConnectionNames(buildConnectionNameMap(body.connections)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [connections]);

  const models = useMemo(() => indexModels(report?.modelBreakdown ?? []), [report?.modelBreakdown]);
  const columns = useMemo(() => buildColumns(connections ? buildConnectionNameMap(connections) : connectionNames, models), [connections, connectionNames, models]);

  const rows = report?.rows || [];
  const pageCount = rowsPerPage === "all" ? 1 : Math.max(1, Math.ceil(rows.length / rowsPerPage));
  const visibleRows = rowsPerPage === "all" ? rows : rows.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const unattributed = report?.unattributed;

  // The overview already explains an empty range. Keep the dedicated report,
  // direct requests and failures visible even without attributed rows.
  if (hideWhenEmpty && !error && !rows.length && !unattributed?.requests &&
    !unattributed?.promptTokens && !unattributed?.completionTokens && !unattributed?.cost) return null;

  return (
    <Card padding={false} className="flex min-w-0 flex-col gap-0">
      <CardHeader
        icon="account_tree"
        title={title}
        subtitle={periodLabel}
        actions={report?.boundary && <details className="max-w-full text-xs text-dd-muted">
          <summary className="cursor-pointer font-medium text-dd-accent">About this data</summary>
          <p className="mt-1 max-w-md">{report.boundary}</p>
        </details>}
      />
      <CardContent padding={false}>
        <DataTable
          framed={false}
          columns={columns}
          rows={visibleRows}
          keyFn={groupKey}
          density="compact"
          loading={loading}
          emptyState={{ icon: "account_tree", title: error ? "Report unavailable" : "No attributed combo usage in this range" }}
          pagination={rows.length > 25 || rowsPerPage !== 25 ? {
            page,
            pageCount,
            total: rows.length,
            onPage: setPage,
            rowsPerPage,
            onRowsPerPageChange: (value) => {
              setRowsPerPage(value);
              setPage(1);
            },
          } : undefined}
        />
      </CardContent>
      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dd-danger bg-dd-surface-2 p-3 text-[13px] text-dd-danger">
          <div><p role="alert">{error}</p>{report ? <p className="text-dd-muted">Showing the last loaded report.</p> : null}</div>
          <Button size="sm" variant="secondary" onClick={() => setRetryNonce((value) => value + 1)}>Retry report</Button>
        </div>
      ) : null}
      {unattributed ? (
        <div className="border-t border-dd-border-subtle p-3 text-[13px] text-dd-muted">
          <strong className="text-dd-text">Not attributed to a combo:</strong> {fmt(unattributed.requests)} requests, {fmt(unattributed.promptTokens)} input tokens, {fmt(unattributed.completionTokens)} output tokens, {money(unattributed.cost)}. Includes history recorded before combo attribution and direct requests in selected range.
        </div>
      ) : null}
    </Card>
  );
}
