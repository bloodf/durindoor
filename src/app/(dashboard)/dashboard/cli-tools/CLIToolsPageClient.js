"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { CardSkeleton } from "@/shared/components";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
import { CLI_TOOLS, MITM_TOOLS } from "@/shared/constants/cliTools";
import { MitmLinkCard } from "./components";
import ToolSummaryCard from "./components/ToolSummaryCard";
import { get } from "@/shared/utils/api";

const ALL_STATUSES_URL = "/api/cli-tools/all-statuses";
const LOAD_ERROR = "Could not load tool statuses.";
// Bare GET: a non-OK body is never read; an OK body, including 204/205, must parse as JSON.
const STATUS_READ_OPTIONS = { defaultHeaders: false, skipErrorBody: true, strictSuccessJson: true, parseEmptyJson: true };

export default function CLIToolsPageClient({ machineId }) {
  const v5 = useUiV5();
  const [loading, setLoading] = useState(true);
  const [toolStatuses, setToolStatuses] = useState({});
  const [loadError, setLoadError] = useState(null);
  const mountedRef = useRef(true);

  const loadStatuses = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await get(ALL_STATUSES_URL, STATUS_READ_OPTIONS);
      if (mountedRef.current) setToolStatuses(data);
    } catch (error) {
      // Only HTTP errors carry a status; they get the fixed label. Network and parse errors keep their own.
      const failure = error?.status === undefined ? error : new Error(LOAD_ERROR);
      console.log("Error fetching tool statuses:", failure);
      if (mountedRef.current) setLoadError(failure?.message || LOAD_ERROR);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadStatuses();
    return () => { mountedRef.current = false; };
  }, [loadStatuses]);

  if (loading) {
    return (
      <div className={v5 ? "v5-dashboard-page grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"} role={v5 ? "status" : undefined} aria-label={v5 ? "Loading CLI tools" : undefined}>
        <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
      </div>
    );
  }

  const regularTools = Object.entries(CLI_TOOLS);
  const mitmTools = Object.entries(MITM_TOOLS);

  return (
    <div className={v5 ? "v5-dashboard-page mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-8 text-[13px] text-dd-text" : "mx-auto flex w-full max-w-7xl flex-col gap-8 text-[13px]"}>
      <PageHeader icon="code" title="CLI Tools" subtitle="Configure CLI tools" />

      {loadError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-4 py-3 text-dd-danger">
          {v5 ? <MotionIcon name="error" size={18} className="text-dd-danger" /> : null}
          <span>{loadError}</span>
          <Button variant="secondary" size="sm" onClick={loadStatuses}>Retry</Button>
        </div>
      ) : null}

      <section aria-label="CLI tools" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {regularTools.map(([toolId, tool]) => <ToolSummaryCard key={toolId} toolId={toolId} tool={tool} status={toolStatuses[toolId]} />)}
      </section>

      <section aria-labelledby="mitm-tools-title" className="flex flex-col gap-3">
        <div>
          <h2 id="mitm-tools-title" className="text-sm font-semibold text-dd-text">MITM Tools</h2>
          <p className="mt-0.5 text-xs text-dd-muted">Configure local traffic interception tools.</p>
        </div>
        <div aria-label="MITM tools" role="region" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {mitmTools.map(([toolId, tool]) => <MitmLinkCard key={toolId} tool={tool} />)}
        </div>
      </section>
    </div>
  );
}
