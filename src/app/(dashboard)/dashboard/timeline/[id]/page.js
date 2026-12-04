"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import KeyValue from "@/shared/ui/components/KeyValue.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import { buildConnectionNameMap, connectionDisplayName } from "@/shared/utils/connectionDisplay.js";
import { statusTone } from "../timelineStatus.js";
import EventRow from "./components/EventRow.jsx";
import TraceWaterfall from "./components/TraceWaterfall.jsx";
import TimelineDetailSkeleton from "./TimelineDetailSkeleton.jsx";
import { get } from "@/shared/utils/api.js";

function groupEvents(events) {
  const groups = [];
  for (const event of events || []) {
    const last = groups[groups.length - 1];
    if (event.type === "sse_chunk" && last?.type === "sse_chunk") last.events.push(event);
    else groups.push({ type: event.type, events: [event] });
  }
  return groups;
}

function EventGroup({ group, index, open, onToggle }) {
  const chunked = group.type === "sse_chunk" && group.events.length > 1;
  if (chunked && !open) {
    return (
      <li className="px-4 py-2.5 text-[13px]">
        <button
          type="button"
          onClick={() => onToggle(index, true)}
          className="inline-flex min-h-11 items-center rounded-dd px-1 text-dd-accent outline-none hover:underline focus-visible:shadow-dd-focus"
        >
          {group.events.length} chunks
        </button>
      </li>
    );
  }
  return (
    <li className="px-4 py-2.5 text-[13px]">
      {chunked ? (
        <button
          type="button"
          onClick={() => onToggle(index, false)}
          className="mb-1 inline-flex min-h-11 items-center rounded-dd px-1 text-dd-accent outline-none hover:underline focus-visible:shadow-dd-focus"
        >
          Collapse {group.events.length} chunks
        </button>
      ) : null}
      {group.events.map((event) => <EventRow key={`${event.seq}-${event.type}`} event={event} />)}
    </li>
  );
}

export default function TimelineDetailPage() {
  const { id } = useParams();
  const [row, setRow] = useState(null);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState({});
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [connectionNames, setConnectionNames] = useState({});

  useEffect(() => {
    let cancelled = false;
    get("/api/providers", { cache: "no-store", skipErrorBody: true })
      .then((body) => { if (!cancelled && body) setConnectionNames(buildConnectionNameMap(body.connections)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Bare read. A success body must parse, including an empty 204/205;
        // an HTTP failure is labelled by status without reading its body.
        const body = await get(`/api/timeline/${encodeURIComponent(id)}`, {
          cache: "no-store",
          defaultHeaders: false,
          parseEmptyJson: true,
          strictSuccessJson: true,
          skipErrorBody: true,
        });
        if (!cancelled) setRow(body);
      } catch (err) {
        if (cancelled) return;
        // The client sets status only on HTTP failures; network and parse errors keep their message.
        if (err?.status === undefined) setError(err?.message || "Failed to load trace");
        else setError(err.status === 404 ? "Trace not found" : "Failed to load trace");
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  const groups = useMemo(() => groupEvents(row?.events), [row]);

  if (error) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <Link href="/dashboard/timeline" className="inline-flex w-fit min-h-11 items-center text-[13px] text-dd-accent outline-none hover:underline focus-visible:shadow-dd-focus">Back to Timeline</Link>
        <p role="alert" className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger">{error}</p>
      </div>
    );
  }
  if (!row) return <TimelineDetailSkeleton />;

  // Await the write so the button reports what actually happened: a denied
  // permission or insecure context must not show "Copied" for a clipboard
  // that was never written.
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(row, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopyFailed(true);
      setTimeout(() => setCopyFailed(false), 1500);
    }
  };
  const trace = row.trace || {};
  let durationSummary = "Duration unavailable";
  if (trace.total_ms != null) durationSummary = `${trace.total_ms} ms total`;
  else if (trace.status === "running") durationSummary = <span role="status">Trace still running</span>;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <PageHeader
        icon="timeline"
        title="Trace detail"
        subtitle={trace.started_at || "Redacted sidecar trace"}
        actions={<Button variant="secondary" icon={copyFailed ? "error" : "content_copy"} onClick={copy}>{copyFailed ? "Copy failed" : copied ? "Copied" : "Copy as JSON"}</Button>}
      />
      <Link href="/dashboard/timeline" className="inline-flex w-fit min-h-11 items-center text-[13px] text-dd-accent outline-none hover:underline focus-visible:shadow-dd-focus">Back to Timeline</Link>
      <Card padding={false}>
        <CardHeader icon="info" title="Trace summary" actions={<Badge tone={statusTone(trace.status || "running")} size="sm">{trace.status || "running"}</Badge>} />
        <CardContent>
          <KeyValue items={[
            { label: "Provider", value: trace.provider || "—" },
            { label: "Model", value: trace.model || "—", mono: true },
            { label: "Started", value: trace.started_at || "—", mono: true },
            { label: "Connection", value: connectionDisplayName(trace.connection_id, connectionNames), mono: true },
          ]} />
        </CardContent>
      </Card>
      {row.events?.length ? (
        <Card padding={false}>
          <CardHeader icon="waterfall_chart" title="Waterfall" subtitle={durationSummary} />
          <CardContent>
            <TraceWaterfall trace={trace} events={row.events} />
          </CardContent>
        </Card>
      ) : null}
      <Card padding={false}>
        <CardHeader icon="list_alt" title="Events" subtitle={`${groups.length} event group${groups.length === 1 ? "" : "s"}`} />
        {groups.length === 0 ? (
          <CardContent><p className="text-[13px] text-dd-muted">No events recorded for this trace.</p></CardContent>
        ) : (
          <ol className="divide-y divide-dd-border-subtle">
            {groups.map((group, index) => (
              <EventGroup
                key={`${group.type}-${index}`}
                group={group}
                index={index}
                open={expanded[index] === true}
                onToggle={(i, value) => setExpanded((prev) => ({ ...prev, [i]: value }))}
              />
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
