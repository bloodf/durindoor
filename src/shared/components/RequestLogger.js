"use client";

import { useCallback, useMemo, useState, useEffect, useRef } from "react";
import { createVisiblePoller } from "@/shared/utils/visiblePoller";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import { usePagination } from "@/shared/hooks/usePagination";
import api from "@/shared/utils/api";
import { isString } from "@/shared/utils/typeChecks";

const STATUS_TONES = {
  OK: "success",
  PENDING: "info",
  FAILED: "danger",
};

const STATUS_ICON = {
  success: "check_circle",
  info: "progress_activity",
  danger: "error",
};
// Keep status text opaque: opacity pulses drop its contrast below AA.
// Pending activity animates only the decorative icon.
const STATUS_TONE_CLASS = {
  success: "bg-dd-success/10 text-dd-success border-dd-success/20",
  info: "bg-dd-info/10 text-dd-info border-dd-info/20",
  danger: "bg-dd-danger/10 text-dd-danger border-dd-danger/20",
};

const LOG_COLUMN_DEFS = [
  { key: "datetime", label: "DateTime", align: "left" },
  { key: "model", label: "Model", align: "left" },
  { key: "provider", label: "Provider", align: "left" },
  { key: "account", label: "Account", align: "left" },
  { key: "in", label: "In", align: "right" },
  { key: "out", label: "Out", align: "right" },
  { key: "status", label: "Status", align: "left" },
];

function parseLogParts(log) {
  const parts = isString(log) ? log.split(" | ") : [];
  if (parts.length < 7) return null;
  const status = parts[6];
  const tone = status.includes("OK")
    ? STATUS_TONES.OK
    : status.includes("FAILED")
    ? STATUS_TONES.FAILED
    : status.includes("PENDING")
    ? STATUS_TONES.PENDING
    : "neutral";
  return { datetime: parts[0], model: parts[1], provider: parts[2], account: parts[3], in: parts[4], out: parts[5], status, tone };
}


const NO_LOGS = [];

export default function RequestLogger({ resetNonce = 0 } = {}) {
  const [feed, setFeed] = useState(null);
  const loading = feed?.resetNonce !== resetNonce;
  const logs = loading ? NO_LOGS : feed.logs;
  const error = loading ? null : feed.error;
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(0);
  const pending = useRef(false);

  /** Keep the bare GET and retain valid rows through failed polls. Reset
   * starts a new generation so an older response cannot restore deleted rows. */
  const fetchLogs = useCallback(() => {
    if (pending.current) return;
    const id = ++latest.current;
    pending.current = true;
    return api.get("/api/usage/request-logs", {
      defaultHeaders: false,
      skipErrorBody: true,
      strictJson: true,
      parseEmptyJson: true,
    }).then((data) => {
      if (id !== latest.current) return;
      if (!Array.isArray(data)) throw new TypeError("Expected a list of request logs.");
      setFeed({ resetNonce, logs: data, error: null });
    }).catch((error) => {
      if (id !== latest.current) return;
      if (error?.status === undefined) console.error("Failed to fetch logs:", error);
      setFeed((previous) => ({
        resetNonce,
        logs: previous?.resetNonce === resetNonce ? previous.logs : NO_LOGS,
        error: "Failed to load request logs.",
      }));
    }).finally(() => {
      if (id !== latest.current) return;
      pending.current = false;
      setRefreshing(false);
    });
  }, [resetNonce]);

  useEffect(() => {
    void fetchLogs();
    return () => {
      latest.current += 1;
      pending.current = false;
    };
  }, [fetchLogs]);

  const refresh = useCallback(() => {
    if (pending.current) return;
    setRefreshing(true);
    return fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const poller = createVisiblePoller({ callback: refresh, intervalMs: 3000, jitter: 0 });
    poller.start();
    return () => poller.stop();
  }, [autoRefresh, refresh]);

  const parsedRows = useMemo(() => logs.map(parseLogParts).filter(Boolean), [logs]);

  const {
    pageItems,
    page,
    pageSize,
    setPage,
    setPageSize,
    totalItems,
    totalPages,
  } = usePagination({
    items: parsedRows,
    pageSize: 20,
    resetKey: resetNonce,
  });

  const columns = LOG_COLUMN_DEFS.map((column) => ({
    ...column,
    key: column.key,
    mono: column.key === "in" || column.key === "out",
    rowHeader: column.key === "datetime",
    render: (row) => {
      if (column.key === "provider") return <span className="inline-flex items-center rounded-dd border border-dd-border bg-dd-surface-2 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-dd-muted">{row.provider}</span>;
      if (column.key === "in") return <span className="text-dd-accent">{row.in}</span>;
      if (column.key === "out") return <span className="text-dd-accent-2">{row.out}</span>;
      if (column.key === "datetime") return <span className="text-dd-muted">{row.datetime}</span>;
      if (column.key === "model") return <span className="font-medium text-dd-text">{row.model}</span>;
      if (column.key === "account") return <span className="block max-w-[150px] truncate" title={row.account}>{row.account}</span>;
      if (column.key === "status") return <span className={["inline-flex items-center gap-1 rounded-dd border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide", STATUS_TONE_CLASS[row.tone] || "border-dd-border bg-dd-surface-2 text-dd-muted"].join(" ")}><span aria-hidden="true" className={`material-symbols-outlined text-[12px] leading-none${row.tone === "info" ? " animate-spin motion-reduce:animate-none" : ""}`}>{STATUS_ICON[row.tone] || "circle"}</span><span className="sr-only">Status: </span>{row.status}</span>;
      return row[column.key];
    },
  }));
  const summaryText = Number.isFinite(totalItems) ? `${totalItems.toLocaleString()} log entries` : null;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select aria-label="Logs per page" size="sm" value={pageSize} onChange={setPageSize}
          options={[10, 20, 25, 50, 100, "all"].map((value) => ({ value, label: value === "all" ? "All rows" : `${value} rows` }))}
          fullWidth={false} className="w-32" />
        <div className="flex items-center gap-2">
          <Toggle aria-label="Auto refresh every 3 seconds" checked={autoRefresh} onChange={setAutoRefresh} size="sm" label="Live · 3s" />
          <IconButton icon="refresh" label="Refresh request logs" size="sm" variant="secondary"
            disabled={loading || refreshing} onClick={refresh} />
        </div>
      </div>
      {error ? <div role="alert" className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger">{error}</div> : null}
      <DataTable
        columns={columns}
        rows={pageItems}
        keyFn={(row, index) => `${page}-${index}-${row.datetime}-${row.status}`}
        caption="Request logs"
        density="compact"
        loading={loading && parsedRows.length === 0}
        emptyState={error ? { icon: "error", title: "Logs unavailable", action: { label: "Retry", onClick: refresh } } : { icon: "receipt_long", title: "No request logs yet" }}
        pagination={totalPages > 1 ? { page, pageCount: totalPages, total: totalItems, onPage: setPage, rowsLabel: summaryText } : undefined}
      />
    </div>
  );
}
