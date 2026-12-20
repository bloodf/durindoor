"use client";

import { useRef, useState } from "react";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent } from "@/shared/ui/components/Card.jsx";
import Checkbox from "@/shared/ui/components/Checkbox.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import SetupDiagnosticCard from "@/shared/components/SetupDiagnosticCard";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import api from "@/shared/utils/api.js";
import { serviceStatus } from "./autoConfigureStatus.js";
import { isRecord, isString } from "../../../../shared/utils/typeChecks.js";

const SERVICE_META = {
  headroom: { label: "Headroom", icon: "compress" },
  pxpipe: { label: "PxPipe", icon: "token" },
  firecrawl: { label: "Firecrawl", icon: "travel_explore" },
  toggles: { label: "Toggles", icon: "toggle_on" },
};
const STATUS_TONE = { default: "neutral", success: "success", warning: "warning", error: "danger" };
const ENDPOINT = "/api/settings/auto-configure";
/** Both flows parse every response, so an empty (including 204/205) or malformed body is an error. */
const STRICT_JSON = { strictJson: true, parseEmptyJson: true };

/**
 * Rethrow an HTTP failure under this page's own label instead of the client's statusText message.
 * Transport and parse errors pass through. A JSON null response uses the same fallback as a missing message.
 */
function throwRequestError(caught, fallback) {
  if (caught?.body === undefined) throw caught;
  throw new Error(caught.body?.error || fallback);
}

function isCommandAction(action) {
  // A status sentence mentioning a filesystem path is not a command.
  return /^(?:\$\s+|(?:npm|pip|uv|python|node|export|set)\b|[A-Za-z_][A-Za-z0-9_]*=|(?:\.?\.?\/|\/)[^\s]+)/.test(action);
}

function ActionEntry({ action, logIndex = -1, revealCommand }) {
  const { copy, copied } = useCopyToClipboard();
  const diagnostic = action?.diagnostic || (action?.summary && action?.fixes ? action : null);
  if (diagnostic) return <SetupDiagnosticCard diagnostic={diagnostic} />;
  if (!isString(action)) return null;
  if (!isCommandAction(action)) return <span className="whitespace-pre-wrap text-xs text-dd-muted [overflow-wrap:anywhere]">{action}</span>;
  // Keep service order and context, but display shared commands only in the full log.
  if (logIndex >= 0) {
    return (
      <button type="button" className="cursor-pointer py-1 text-xs text-dd-accent hover:underline" onClick={() => revealCommand(logIndex)}>
        View command in action log (#{logIndex + 1})
      </button>
    );
  }
  // Soft wrapping leaves manual selection and clipboard text identical.
  const command = action.replace(/^\$\s+/, "");
  return (
    <div className="min-w-0 rounded-dd bg-dd-surface-2 px-2 pb-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-dd-muted">Command</span>
        <Button variant="ghost" size="sm" onClick={() => copy(command, action)} icon="content_copy">
          {copied === action ? "Copied" : "Copy"}
        </Button>
      </div>
      <code tabIndex={0} aria-label="Configuration command" role="region" className="block whitespace-pre-wrap font-mono text-xs text-dd-text [overflow-wrap:anywhere]">
        {command}
      </code>
    </div>
  );
}

function ServiceRow({ name, svc, dryRun, log, revealCommand }) {
  const meta = SERVICE_META[name] || { label: name, icon: "settings" };
  const status = serviceStatus(svc, dryRun);
  const actions = Array.isArray(svc?.actions) ? svc.actions : [];
  const entries = (
    <ul className="min-w-0 space-y-1">
      {actions.map((action, index) => (
        <li key={index}><ActionEntry action={action} logIndex={log.indexOf(action)} revealCommand={revealCommand} /></li>
      ))}
    </ul>
  );

  return (
    <div className="flex min-w-0 flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <MotionIcon name={meta.icon} size={18} className="text-dd-subtle" />
          <span className="text-[13px] font-medium text-dd-text">{meta.label}</span>
        </div>
        <Badge tone={STATUS_TONE[status.variant] || "neutral"} size="sm">{status.label}</Badge>
      </div>
      {actions.length > 1 && status.variant === "success" ? (
        <details>
          <summary className="cursor-pointer text-xs text-dd-muted hover:text-dd-text">{actions.length} checks</summary>
          {entries}
        </details>
      ) : actions.length > 0 ? entries : null}
    </div>
  );
}

function ResultSummary({ title, services, actions, dryRun, changed }) {
  const entries = Object.entries(services || {});
  const log = Array.isArray(actions) ? actions : [];
  const logRef = useRef(null);
  function revealCommand(index) {
    const details = logRef.current;
    details.open = true;
    details.querySelector(`[data-action-index="${index}"] code`).focus();
  }
  const headline = dryRun ? `Preview — ${changed ? "would apply changes" : "nothing to change"}` : null;
  return (
    <Card padding={false}>
      <div className="flex flex-wrap items-center gap-2 border-b border-dd-border-subtle px-4 py-3">
        <h2 className="text-sm font-semibold text-dd-text">{title}</h2>
        {headline ? <Badge tone={changed ? "warning" : "success"} size="sm">{headline}</Badge> : null}
      </div>
      <CardContent className="divide-y divide-dd-border-subtle !py-1">
        {entries.length ? entries.map(([name, svc]) => (
          <ServiceRow key={name} name={name} svc={svc} dryRun={dryRun} log={log} revealCommand={revealCommand} />
        )) : <p className="py-3 text-xs text-dd-muted">No services reported.</p>}
        {log.length > 0 ? (
          <details ref={logRef} className="min-w-0 py-2">
            <summary className="cursor-pointer py-1 text-xs font-medium text-dd-muted hover:text-dd-text">
              Action log ({log.length})
            </summary>
            <ol className="mt-2 list-decimal space-y-2 pl-5 text-xs text-dd-muted">
              {log.map((action, index) => <li key={index} data-action-index={index}><ActionEntry action={action} /></li>)}
            </ol>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}

export default function AutoConfigureClient({ status: initialStatus, initialError = "" }) {
  const runLock = useRef(false);
  const [status, setStatus] = useState(initialStatus);
  const [statusError, setStatusError] = useState(initialError);
  const [statusLoading, setStatusLoading] = useState(false);
  async function retryStatus() {
    if (runLock.current) return;
    runLock.current = true;
    setStatusLoading(true);
    try {
      const fallback = "Configuration status could not be loaded.";
      const data = await api.get(ENDPOINT, { ...STRICT_JSON, defaultHeaders: false }).catch((caught) => throwRequestError(caught, fallback));
      if (!isRecord(data?.services)) throw new Error(data?.error || fallback);
      setStatus(data); setStatusError(""); setError(null);
    } catch (caught) { setStatusError(caught.message); }
    finally { runLock.current = false; setStatusLoading(false); }
  }
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [dryRun, setDryRun] = useState(false);
  const [error, setError] = useState(null);
  async function run() {
    if (runLock.current) return;
    runLock.current = true;
    setLoading(true);
    setError(null);
    try {
      const data = await api.post(ENDPOINT, { dryRun }, { ...STRICT_JSON, headers: { "content-type": "application/json" } })
        .catch((caught) => throwRequestError(caught, `HTTP ${caught?.status}`));
      if (!isRecord(data?.report?.services)) throw new Error(data?.error || "No configuration report was returned. Check the service status before trying again.");
      setStatusError("");
      setReport(data.report);
    } catch (caught) {
      setError(caught.message || String(caught));
    } finally {
      runLock.current = false;
      setLoading(false);
    }
  }
  const summary = report || status;
  const preview = report ? report.dryRun : true;
  // A retry may fail after an apply reached the server. Keep the snapshot explicitly historical.
  const previous = loading || statusLoading || statusError || error;
  const title = report ? preview ? "Dry run result" : "Result" : "Status";
  return (
    <div className="v5-dashboard-page mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-4 text-dd-text">
      <PageHeader icon="auto_fix_high" title="Auto-configure" subtitle="Review Headroom, PxPipe, Firecrawl and token saver settings." />
      {statusError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-dd border border-dd-danger/30 p-3 text-dd-danger">
          <MotionIcon name="error" size={18} className="text-dd-danger" />
          <p className="min-w-0 flex-1 text-[13px] [overflow-wrap:anywhere]">{statusError}</p>
          <Button icon="refresh" loading={statusLoading} disabled={loading} onClick={retryStatus}>Retry status</Button>
        </div>
      ) : null}
      {error ? (
        <div className="flex items-start gap-2 rounded-dd border border-dd-danger/30 bg-dd-danger/10 p-3 text-[13px] text-dd-danger" role="alert">
          <MotionIcon name="error" size={18} className="text-dd-danger" />
          <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{error}</span>
        </div>
      ) : null}
      {summary ? (
        <div role="status">
          <ResultSummary
            title={previous ? `Previous ${title.toLowerCase()}` : title}
            services={summary.services}
            actions={summary.actions}
            dryRun={preview}
            changed={preview ? summary.wouldChange : summary.changed}
          />
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Checkbox
          checked={dryRun}
          disabled={loading || statusLoading}
          onChange={setDryRun}
          label="Dry run (preview only)"
          hint={dryRun ? "Check for changes without applying them." : "Running applies changes and may install or start services."}
        />
        <Button variant="primary" onClick={run} loading={loading} disabled={loading || statusLoading} icon="auto_fix_high">
          {loading ? "Running…" : dryRun ? "Run auto-configure preview" : "Run auto-configure and apply"}
        </Button>
      </div>
    </div>
  );
}
