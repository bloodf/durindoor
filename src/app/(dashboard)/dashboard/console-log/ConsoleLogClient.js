"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/shared/ui/components/Card.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import { StatusDot } from "@/shared/ui/components/StatusDot.jsx";
import { CONSOLE_LOG_CONFIG } from "@/shared/constants/config";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import api from "@/shared/utils/api";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { startConsoleLogTransport } from "./transport";
import { CONSOLE_LEVELS } from "./parseConsoleLine";
import {
  EMPTY_CONSOLE_LOG,
  appendConsoleLines,
  clearConsoleEntries,
  countConsoleEntriesSince,
  reconcileConsoleSnapshot,
} from "./consoleLogEntries";
import { buildConsoleLayout, consoleWindow } from "./consoleLogWindow";

/* Windowing contract: unwrapped rows are exactly ROW_HEIGHT px (Tailwind h-6). */
const ROW_HEIGHT = 24;
const OVERSCAN_ROWS = 20;
const DEFAULT_VIEWPORT_HEIGHT = 640;
const ALL_TAGS = "*";

const LEVELS = ["all", ...CONSOLE_LEVELS];
const LEVEL_LABELS = { all: "All", error: "Error", warn: "Warn", info: "Info", debug: "Debug" };

const LEVEL_TEXT = {
  error: "text-dd-danger",
  warn: "text-dd-warning",
  info: "text-dd-info",
  debug: "text-dd-accent-2",
};

const LEVEL_CHIP_ACTIVE = {
  all: "border-dd-accent bg-dd-accent-soft text-dd-accent",
  error: "border-dd-danger bg-dd-danger/10 text-dd-danger",
  warn: "border-dd-warning bg-dd-warning/10 text-dd-warning",
  info: "border-dd-info bg-dd-info/10 text-dd-info",
  debug: "border-dd-accent-2 bg-dd-accent-2-soft text-dd-accent-2",
};

function matchesFilters(entry, tag, needle) {
  if (tag !== ALL_TAGS && entry.tag !== tag) return false;
  return !needle || entry.raw.toLowerCase().includes(needle);
}

function downloadLog(text) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `durindoor-console-${stamp}.log`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function HighlightedText({ text, needle }) {
  if (!needle) return text;
  const lower = text.toLowerCase();
  const parts = [];
  let from = 0;
  let at = lower.indexOf(needle);
  while (at !== -1) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(<mark key={at} className="rounded-sm bg-dd-warning/25 text-dd-text">{text.slice(at, at + needle.length)}</mark>);
    from = at + needle.length;
    at = lower.indexOf(needle, from);
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

function LevelChips({ value, counts, onChange }) {
  return (
    <div role="group" aria-label="Filter by log level" className="hidden flex-wrap items-center gap-1.5 @lg:flex">
      {LEVELS.map((level) => {
        const active = level === value;
        return (
          <button
            key={level}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(level)}
            className={[
              "inline-flex min-h-dd-control-sm min-w-dd-control-sm items-center gap-1.5 rounded-dd border px-2 font-mono text-xs outline-none transition-colors focus-visible:shadow-dd-focus",
              active ? LEVEL_CHIP_ACTIVE[level] : "border-dd-border-subtle bg-dd-surface-2 text-dd-muted hover:border-dd-border hover:text-dd-text",
            ].join(" ")}
          >
            <span>{LEVEL_LABELS[level]}</span>
            <span className="dd-tnum">{counts[level]}</span>
          </button>
        );
      })}
    </div>
  );
}

function LogRow({ entry, index, needle, wrap, top, onMeasure, onInspect }) {
  const rowRef = useRef(null);
  useLayoutEffect(() => {
    const element = rowRef.current;
    if (!wrap || !element) return undefined;
    const measure = () => onMeasure(entry.id, element.getBoundingClientRect().height);
    measure();
    const observer = globalThis.ResizeObserver ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [entry.id, wrap, onMeasure]);
  const [firstLine, ...moreLines] = entry.message.split("\n");
  const cache = [
    entry.completion?.cacheRead ? `↻${entry.completion.cacheRead}` : "",
    entry.completion?.cacheCreate ? `+${entry.completion.cacheCreate}` : "",
  ].filter(Boolean).join(" ");
  const reusedPercent = entry.completion?.cacheReusedPercent;
  const reused = reusedPercent === undefined ? "" : ` ${reusedPercent.toFixed(1)}% reused`;
  const summary = entry.request
    ? [
        `POST ${entry.request.model} → ${entry.request.routedModel}`,
        entry.request.format && `FMT: ${entry.request.format}`,
        entry.request.mode,
        entry.request.messages !== null && `${entry.request.messages} MSG`,
        entry.request.tools !== null && `${entry.request.tools} TOOL`,
        entry.request.thinking && `THINK:${entry.request.thinking}`,
        entry.request.account && `ACC:${entry.request.account}`,
      ].filter(Boolean).join(" · ")
    : entry.completion
      ? [
          `DONE ${entry.completion.totalMs}ms`,
          entry.completion.ttftMs !== null && `TTFT ${entry.completion.ttftMs}ms`,
          `IN ${entry.completion.inputTokens}${cache ? ` (CACHE ${cache})` : ""}${reused}`,
          `OUT ${entry.completion.outputTokens}`,
          entry.completion.routedModel,
          entry.completion.credits !== undefined && `${entry.completion.credits}cr`,
          entry.completion.sessionId !== undefined && `sid:${entry.completion.sessionId}`,
        ].filter(Boolean).join(" · ")
      : null;
  return (
    <button
      type="button"
      onClick={() => onInspect(entry.id)}
      data-console-row={entry.id}
      ref={rowRef}
      style={{ top }}
      className={[
        "absolute inset-x-0 flex w-full cursor-pointer gap-2 px-2 text-start font-mono text-xs leading-6 hover:bg-dd-accent-soft sm:gap-3 sm:px-3",
        wrap ? "min-h-6" : "h-6 overflow-hidden",
        index % 2 === 1 ? "bg-dd-surface-2" : "",
      ].join(" ")}
      title={wrap ? undefined : entry.raw}
    >
      <span className="w-20 shrink-0 text-dd-subtle dd-tnum"><HighlightedText text={entry.ts ? `[${entry.ts}]` : ""} needle={needle} /></span>
      <span className={`w-11 shrink-0 font-semibold uppercase ${LEVEL_TEXT[entry.level]}`}>{entry.level}</span>
      {wrap ? (
        <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-dd-text">
          <HighlightedText text={entry.message} needle={needle} />
        </span>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate whitespace-pre text-dd-text">
            <HighlightedText text={summary ?? firstLine} needle={needle} />
          </span>
          {moreLines.length > 0 ? <span className="shrink-0 text-dd-subtle">+{moreLines.length} lines</span> : null}
        </>
      )}
    </button>
  );
}

/**
 * Live console log viewer over the server ring (`CONSOLE_LOG_CONFIG.maxLines`).
 * Lines are parsed by `parseConsoleLine` and filtered by level, tag and search.
 * Pausing freezes the rendered list while the stream keeps filling the ring;
 * the "N new" pill counts all arrivals since pause, including evicted entries.
 * Both row modes are windowed (viewport ±20); wrapped heights are estimated
 * until measured, then positioned using measured cumulative offsets.
 */
export default function ConsoleLogClient() {
  const [transport, setTransport] = useState({ state: "connecting", error: "" });
  const [lastAt, setLastAt] = useState(null);
  const [retry, setRetry] = useState(0);
  const [inspectId, setInspectId] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState("");
  const clearPending = useRef(false);
  const clearedByStream = useRef(false);
  const [log, setLog] = useState(EMPTY_CONSOLE_LOG);
  const [frozen, setFrozen] = useState(null);
  const [level, setLevel] = useState("all");
  const [tag, setTag] = useState(ALL_TAGS);
  const [search, setSearch] = useState("");
  const [wrap, setWrap] = useState(false);
  const [following, setFollowing] = useState(true);
  const [viewport, setViewport] = useState({ top: 0, height: DEFAULT_VIEWPORT_HEIGHT });
  const [measurements, setMeasurements] = useState({ width: 0, heights: new Map() });
  const logRef = useRef(EMPTY_CONSOLE_LOG);
  const viewportRef = useRef(null);
  const transportRef = useRef(null);
  const { copied, copy } = useCopyToClipboard();

  const paused = frozen !== null;
  const shown = frozen ?? log;
  const newCount = paused ? countConsoleEntriesSince(log, frozen.nextId) : 0;
  const needle = search.trim().toLowerCase();

  const applyLog = useCallback((change) => {
    logRef.current = change(logRef.current);
    setLog(logRef.current);
  }, []);
  const clearLog = useCallback(() => {
    setInspectId(null);
    applyLog(clearConsoleEntries);
    const nextId = logRef.current.nextId;
    setFrozen((prev) => prev ? { entries: [], nextId } : prev);
  }, [applyLog]);

  useEffect(() => {
    transportRef.current = startConsoleLogTransport({
      onStatus: setTransport,
      onEvent: (msg) => {
        setLastAt(new Date());
        if (msg.type === "init") applyLog((prev) => reconcileConsoleSnapshot(prev, msg.logs));
        else if (msg.type === "line") applyLog((prev) => appendConsoleLines(prev, [msg.line]));
        else if (msg.type === "lines") applyLog((prev) => appendConsoleLines(prev, msg.lines));
        else if (msg.type === "clear") {
          // The server can announce a clear before DELETE resolves. Preserve
          // any lines arriving after that notification.
          if (clearPending.current) clearedByStream.current = true;
          clearLog();
        }
      },
      onSnapshot: (lines) => { setLastAt(new Date()); applyLog((prev) => reconcileConsoleSnapshot(prev, lines)); },
    });

    return () => {
      transportRef.current?.stop();
      transportRef.current = null;
    };
  }, [applyLog, clearLog, retry]);

  useEffect(() => {
    const element = viewportRef.current;
    const Observer = globalThis.ResizeObserver;
    if (!element || !Observer) return undefined;
    const observer = new Observer(() => {
      const height = element.clientHeight || DEFAULT_VIEWPORT_HEIGHT;
      setViewport((prev) => (prev.height === height ? prev : { ...prev, height }));
      setMeasurements((prev) => prev.width === element.clientWidth ? prev : { width: element.clientWidth, heights: new Map() });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { filtered, counts, tags } = useMemo(() => {
    const nextCounts = { all: 0, error: 0, warn: 0, info: 0, debug: 0 };
    const seenTags = new Set();
    const rows = [];
    for (const entry of shown.entries) {
      if (entry.tag) seenTags.add(entry.tag);
      if (!matchesFilters(entry, tag, needle)) continue;
      nextCounts.all += 1;
      nextCounts[entry.level] += 1;
      if (level === "all" || entry.level === level) rows.push(entry);
    }
    if (tag !== ALL_TAGS) seenTags.add(tag);
    return { filtered: rows, counts: nextCounts, tags: [...seenTags].sort() };
  }, [shown, level, tag, needle]);

  const layout = useMemo(() => buildConsoleLayout(filtered, wrap, measurements.width, measurements.heights), [filtered, wrap, measurements]);
  const measureRow = useMemo(() => (id, height) => {
    if (height < ROW_HEIGHT) return;
    setMeasurements((prev) => {
      if (prev.heights.get(id) === height) return prev;
      const heights = new Map(prev.heights);
      heights.set(id, height);
      if (heights.size > CONSOLE_LOG_CONFIG.maxLines * 2) heights.delete(heights.keys().next().value);
      return { ...prev, heights };
    });
  }, []);

  useLayoutEffect(() => {
    const element = viewportRef.current;
    if (!element || paused || !following) return;
    element.scrollTop = element.scrollHeight;
  }, [filtered, paused, following, wrap, layout]);

  const handleScroll = (event) => {
    const element = event.currentTarget;
    const height = element.clientHeight || DEFAULT_VIEWPORT_HEIGHT;
    setViewport({ top: element.scrollTop, height });
    setFollowing(element.scrollHeight - element.scrollTop - element.clientHeight <= ROW_HEIGHT);
  };

  /*
   * Only the status decides a clear: both body skips settle on headers without touching either body,
   * and the DELETE stays bare. HTTP rejections are relabelled `HTTP <status>`; transport errors have
   * no status and keep their own message. Rows are dropped only on success. The log transport
   * (transport.js) keeps raw fetch because it needs ETag, If-None-Match and 304 handling.
   */
  const handleClear = async () => {
    if (clearPending.current) return;
    clearPending.current = true;
    clearedByStream.current = false;
    setClearing(true); setClearError("");
    try {
      await api.del("/api/translator/console-logs", { defaultHeaders: false, skipSuccessBody: true, skipErrorBody: true })
        .catch((error) => {
          throw error?.status === undefined ? error : new Error(`HTTP ${error.status}`);
        });
      transportRef.current?.invalidate();
      if (!clearedByStream.current) clearLog();
    } catch (err) {
      setClearError(`Console logs were not cleared: ${err?.message || "Request failed"}. Try Clear again.`);
    } finally {
      clearPending.current = false;
      setClearing(false);
      setConfirmClear(false);
    }
  };

  const jumpToLatest = () => {
    setFrozen(null);
    setFollowing(true);
  };

  const visibleText = () => filtered.map((entry) => entry.raw).join("\n");
  const total = filtered.length;
  const transportLabels = { connecting: "Connecting", streaming: "Streaming", polling: "Polling", reconnecting: "Reconnecting", unavailable: "Unavailable" };
  const connected = transport.state === "streaming" || transport.state === "polling";
  const tailing = !paused && following;
  const scrollTop = tailing ? Math.max(0, layout.height - viewport.height) : Math.min(viewport.top, Math.max(0, layout.height - viewport.height));
  const { start, end } = consoleWindow(layout.offsets, scrollTop, viewport.height, OVERSCAN_ROWS);
  const rows = filtered.slice(start, end);
  const tagOptions = [{ value: ALL_TAGS, label: "All tags" }, ...tags.map((value) => ({ value, label: value }))];

  const inspected = inspectId == null ? null : shown.entries.find((entry) => entry.id === inspectId);
  // Reset appears only when the same normalized query used for matching is active.
  const hasFilters = Boolean(needle || tag !== ALL_TAGS || level !== "all");
  const resetFilters = () => {
    setSearch("");
    setTag(ALL_TAGS);
    setLevel("all");
  };

  return (
    <div className="min-w-0 space-y-3 text-dd-text">
      <PageHeader icon="terminal" title="Console Log" subtitle="Select a line to inspect the original message."
        actions={<>
          <StatusDot tone={paused ? "neutral" : connected ? "success" : transport.state === "unavailable" ? "danger" : "neutral"}
            pulse={!paused && connected} label={paused ? "Paused" : transportLabels[transport.state]} />
          {paused && newCount > 0 && (
            <span role="status" className="dd-tnum rounded-dd bg-dd-info/10 px-2 py-1 font-mono text-xs text-dd-info">{newCount} new</span>
          )}
          <Button size="sm" variant="secondary" icon={paused ? "play_arrow" : "pause"} aria-pressed={paused}
            onClick={() => (paused ? setFrozen(null) : setFrozen(log))}>{paused ? "Resume" : "Pause"}</Button>
          {(paused || !following) && <Button size="sm" variant="ghost" icon="vertical_align_bottom" onClick={jumpToLatest}>Jump to latest</Button>}
        </>} />
      <Card padding={false}>
        {/* Size controls to the pane. Both level controls share the same filter and live counts. */}
        <div className="@container space-y-2 border-b border-dd-border-subtle px-3 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <Input size="sm" type="search" icon="search" value={search} onChange={(event) => setSearch(event.target.value)}
                placeholder="Search logs" aria-label="Search console logs" className="font-mono" />
            </div>
            <div className="order-last grid w-full grid-cols-2 gap-2 @lg:order-none @lg:block @lg:w-40">
              <Select size="sm" value={tag} onChange={setTag} options={tagOptions} aria-label="Filter by tag" />
              <Select size="sm" className="@lg:hidden" value={level} onChange={setLevel} aria-label="Filter by log level"
                options={LEVELS.map((value) => ({ value, label: `${LEVEL_LABELS[value]} ${counts[value]}` }))} />
            </div>
            {hasFilters && <Button size="sm" variant="ghost" icon="restart_alt" title="Reset filters" onClick={resetFilters}>
              <span className="sr-only @lg:not-sr-only">Reset filters</span>
            </Button>}
            <span role="status" className="dd-tnum ms-auto text-xs text-dd-muted" aria-label={`${total} of ${shown.entries.length} log lines`}
              title={`Buffer keeps the latest ${CONSOLE_LOG_CONFIG.maxLines} lines`}>{total}/{shown.entries.length}</span>
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <LevelChips value={level} counts={counts} onChange={setLevel} />
            <div className="flex w-full items-center justify-between gap-1 @lg:w-auto">
              <Button size="sm" variant={wrap ? "secondary" : "ghost"} icon="wrap_text" title="Wrap lines" aria-pressed={wrap}
                onClick={() => setWrap((value) => !value)}><span className="sr-only @lg:not-sr-only">Wrap lines</span></Button>
              <Button size="sm" variant="ghost" title={copied === "visible" ? "Copied" : "Copy visible lines"} icon={copied === "visible" ? "check" : "content_copy"} disabled={total === 0}
                onClick={() => copy(visibleText(), "visible")}><span className="sr-only @lg:not-sr-only">{copied === "visible" ? "Copied" : "Copy visible"}</span></Button>
              <Button size="sm" variant="ghost" icon="download" disabled={total === 0} title="Download filtered lines"
                onClick={() => downloadLog(`${visibleText()}\n`)}><span className="sr-only @5xl:not-sr-only">Download .log</span></Button>
              <Button size="sm" variant="ghost" icon="delete_sweep" loading={clearing} disabled={clearing} title="Clear all server log lines"
                onClick={() => setConfirmClear(true)}><span className="sr-only @5xl:not-sr-only">Clear</span></Button>
            </div>
          </div>
        </div>
        {transport.error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-dd-border px-4 py-3 text-sm text-dd-danger"><div className="flex min-w-0 flex-1 items-start gap-2"><MotionIcon name="error" size={18} className="mt-0.5 shrink-0 text-dd-danger" /><p>Log transport unavailable. {transport.error}{lastAt ? ` Last received ${lastAt.toLocaleTimeString()}; retained logs may be stale.` : " No snapshot received."}</p></div><Button size="sm" icon="refresh" variant="secondary" onClick={() => setRetry((value) => value + 1)}>Retry log connection</Button></div> : null}
        {clearError ? <p role="alert" className="px-4 py-2 text-sm text-dd-danger">{clearError}</p> : null}
        <div ref={viewportRef} role="log" tabIndex={0} aria-label="Console log output" aria-live="polite" onScroll={handleScroll} className="h-[calc(100dvh-16rem)] min-h-64 overflow-auto rounded-b-dd-lg bg-dd-surface">
          {total === 0 ? (
            <div className="flex h-full items-center justify-center text-[13px] text-dd-muted">{shown.entries.length === 0 ? lastAt ? "No console logs yet." : transport.state === "unavailable" ? "Console logs unavailable." : "Connecting to console logs…" : "No matching console logs."}</div>
          ) : (
            <div className="relative" style={{ height: layout.height }}>
              {rows.map((entry, offset) => <LogRow key={entry.id} entry={entry} index={start + offset} needle={needle} wrap={wrap} top={layout.offsets[start + offset]} onMeasure={measureRow} onInspect={setInspectId} />)}
            </div>
          )}
        </div>
      </Card>
      <Modal open={Boolean(inspected)} title="Log entry" size="lg" onClose={() => setInspectId(null)}
        footer={<>
          <Button size="sm" variant="secondary" icon="content_copy" onClick={() => copy(inspected.raw, `line-${inspectId}`)}>
            {copied === `line-${inspectId}` ? "Copied" : "Copy line"}
          </Button>
          <Button size="sm" onClick={() => setInspectId(null)}>Close</Button>
        </>}>
        <pre className="max-h-[60dvh] overflow-auto whitespace-pre-wrap break-words rounded-dd bg-dd-surface-2 p-3 font-mono text-xs text-dd-text">
          {inspected?.raw}
        </pre>
      </Modal>
      <ConfirmDialog open={confirmClear} title="Clear console logs?" confirmLabel="Clear all logs"
        message="This clears the entire server console buffer, including lines hidden by filters or pause. You cannot undo this."
        pending={clearing} pendingLabel="Clearing…" onConfirm={handleClear} onCancel={() => setConfirmClear(false)} />
    </div>
  );
}
