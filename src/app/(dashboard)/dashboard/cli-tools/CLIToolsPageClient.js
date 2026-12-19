"use client";

import { useState, useEffect } from "react";
import { CardSkeleton } from "@/shared/components";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { CLI_TOOLS, MITM_TOOLS } from "@/shared/constants/cliTools";
import { prepareDashboardSearch } from "@/shared/utils/dashboardSearch.js";
import { MitmLinkCard } from "./components";
import ToolSummaryCard from "./components/ToolSummaryCard";
import { get } from "@/shared/utils/api";
import { isBoolean, isRecord } from "@/shared/utils/typeChecks";

const ALL_STATUSES_URL = "/api/cli-tools/all-statuses";
const LOAD_ERROR = "Could not load tool statuses.";
// Bare GET: a non-OK body is never read; an OK body, including 204/205, must parse as JSON.
const STATUS_READ_OPTIONS = { defaultHeaders: false, skipErrorBody: true, strictSuccessJson: true, parseEmptyJson: true };
const FILTERS = [
  { value: "all", label: "All" },
  { value: "installed", label: "Installed" },
  { value: "guides", label: "Guides" },
];

// The batch mixes settings responses, per-tool errors and nulls. Keep only confirmed
// flags so a failed probe cannot hide valid siblings or count as a negative result.
function readStatusFlags(data) {
  const flags = {};
  for (const [id, tool] of Object.entries(CLI_TOOLS)) {
    const status = data[id];
    if (tool.configType === "guide" || tool.unsupported || !isRecord(status) || status.error != null) continue;
    if (!isBoolean(status.installed)) continue;
    flags[id] = {
      installed: status.installed,
      has9Router: isBoolean(status.has9Router) ? status.has9Router : undefined,
    };
  }
  return flags;
}

export default function CLIToolsPageClient() {
  const [loading, setLoading] = useState(true);
  const [toolStatuses, setToolStatuses] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [refresh, setRefresh] = useState(0);

  const loadStatuses = () => {
    setLoading(true);
    setLoadError(null);
    setRefresh((previous) => previous + 1);
  };

  useEffect(() => {
    let cancelled = false;
    async function readStatuses() {
      try {
        const data = await get(ALL_STATUSES_URL, STATUS_READ_OPTIONS);
        if (!isRecord(data)) throw new Error(LOAD_ERROR);
        if (!cancelled) setToolStatuses(readStatusFlags(data));
      } catch (error) {
        // Only HTTP errors carry a status. Never show a rejected response body.
        if (!cancelled) setLoadError(error?.status === undefined ? error?.message || LOAD_ERROR : LOAD_ERROR);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void readStatuses();
    return () => { cancelled = true; };
  }, [refresh]);

  if (loading && !toolStatuses) {
    return (
      <div className="v5-dashboard-page grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Loading CLI tools">
        <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
      </div>
    );
  }

  // Surface installed tools first but keep every guide and undetected client available.
  // All filtering runs over the last confirmed snapshot, without probing a tool.
  const search = prepareDashboardSearch(query);
  const matches = ([id, tool]) => search(id, tool.name, tool.description);
  const installed = (id) => toolStatuses?.[id]?.installed === true;
  const regularTools = Object.entries(CLI_TOOLS)
    .filter(matches)
    .filter(([id, tool]) => filter === "all" || (filter === "installed" ? installed(id) : tool.configType === "guide"))
    .sort(([a], [b]) => Number(installed(b)) - Number(installed(a)));
  const mitmTools = filter === "all" ? Object.entries(MITM_TOOLS).filter(matches) : [];

  return (
    <div className="v5-dashboard-page flex w-full min-w-0 flex-col gap-4 text-[13px] text-dd-text">
      <PageHeader icon="code" title="CLI Tools" subtitle="Installed tools appear first. Choose a tool to configure it or open its guide." />

      {loadError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-4 py-3 text-dd-danger">
          <MotionIcon name="error" size={18} className="text-dd-danger" />
          <span className="min-w-0 flex-1">{loadError}{toolStatuses ? " Showing previous results." : ""}</span>
          <Button variant="secondary" size="sm" onClick={loadStatuses}>Retry</Button>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <Input type="search" icon="search" aria-label="Search tools" placeholder="Search tools and guides" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <SegmentedControl aria-label="Filter tools" size="sm" options={FILTERS} value={filter} onChange={setFilter} />
        {!loadError && (
          <IconButton label="Refresh tool statuses" title="Refresh tool statuses" icon={loading ? "progress_activity" : "refresh"} disabled={loading} onClick={loadStatuses} />
        )}
      </div>

      {regularTools.length > 0 && (
        <section aria-label="CLI tools" className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {regularTools.map(([toolId, tool]) => <ToolSummaryCard key={toolId} toolId={toolId} tool={tool} status={toolStatuses?.[toolId]} />)}
        </section>
      )}
      {mitmTools.length > 0 && (
        <section aria-labelledby="mitm-tools-title" className="flex flex-col gap-2">
          <h2 id="mitm-tools-title" className="text-sm font-semibold text-dd-text">MITM Tools</h2>
          <div aria-label="MITM tools" role="region" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {mitmTools.map(([toolId, tool]) => <MitmLinkCard key={toolId} tool={tool} />)}
          </div>
        </section>
      )}
      {!regularTools.length && !mitmTools.length && (
        <div className="flex flex-wrap items-center gap-2 text-dd-muted" role="status">
          {filter === "installed" && !Object.keys(toolStatuses ?? {}).length ? "Installation status is unavailable." : "No tools match these filters."}
          <Button variant="ghost" size="sm" onClick={() => { setFilter("all"); setQuery(""); }}>Clear filters</Button>
        </div>
      )}
    </div>
  );
}
