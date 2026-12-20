"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadModelAliases } from "@/shared/utils/modelAliases";

// Apply and Reset write the same file. Block a second action before React can
// repaint the buttons, and keep the active action's progress indicator visible.
export function useCliWrite() {
  const lock = useRef(false);
  const [action, setAction] = useState(null);
  const begin = (next) => {
    if (lock.current) return false;
    lock.current = true;
    setAction(next);
    return true;
  };
  const finish = () => {
    lock.current = false;
    setAction(null);
  };
  return { applying: action === "apply", restoring: action === "reset", begin, finish };
}

// A copied example must never include URL credentials or signed query parameters.
export function previewCliUrl(value) {
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash) return value;
  } catch { /* An unfinished custom URL is not safe to copy. */ }
  return "<ENDPOINT_URL>";
}

// Keep reads separate from edits. A newer parent snapshot retires pending reads,
// and a null response stays settled until the next expansion or explicit retry.
export function useCliStatus(initialStatus, isExpanded, read) {
  const jobs = useRef({ version: 0 });
  const [snapshot, setSnapshot] = useState({ source: initialStatus, status: initialStatus ?? null });
  const current = snapshot.source === initialStatus ? snapshot : { source: initialStatus, status: initialStatus ?? null };
  const { status, error = "" } = current;
  const load = useCallback(() => {
    const request = ++jobs.current.version;
    const finish = (data, error) => {
      if (jobs.current.version === request) {
        setSnapshot({ source: initialStatus, status: data, error, checking: false });
      }
    };
    return read().then((data) => finish(data), (error) => finish(status, error.message));
  }, [initialStatus, read, status]);

  const needsRead = isExpanded && !status;
  useEffect(() => {
    const currentJobs = jobs.current;
    const version = currentJobs.version;
    if (needsRead) queueMicrotask(() => {
      if (currentJobs.version === version) void load();
    });
    return () => { currentJobs.version++; };
  }, [needsRead, load]);

  const refresh = () => {
    setSnapshot({ ...current, checking: true });
    return load();
  };
  const update = (change) => {
    jobs.current.version++;
    setSnapshot({ source: initialStatus, status: change(status), checking: false });
  };
  return { status, checking: current.checking ?? !status, error, refresh, update };
}

/** Load once per expansion, retiring late alias responses on collapse. */
export function useCliAliases(isExpanded) {
  const [aliases, setAliases] = useState({});
  useEffect(() => {
    if (!isExpanded) return undefined;
    let active = true;
    queueMicrotask(() => {
      if (active) void loadModelAliases((next) => { if (active) setAliases(next); });
    });
    return () => { active = false; };
  }, [isExpanded]);
  return aliases;
}
