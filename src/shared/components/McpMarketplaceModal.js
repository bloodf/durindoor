"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Modal from "@/shared/ui/components/Modal.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Checkbox from "@/shared/ui/components/Checkbox.jsx";
import { Chip } from "@/shared/ui/components/Chip.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { get, post } from "@/shared/utils/api";
import { isNumber, isRecord, isString } from "../utils/typeChecks.js";

const REGISTRY_ENDPOINT = "/api/cli-tools/cowork-mcp-registry";
const TOOLS_ENDPOINT = "/api/cli-tools/cowork-mcp-tools";
const FILTER_OPTIONS = [
  { value: "all", label: "All" },
  { value: "authless", label: "Authless" },
  { value: "oauth", label: "OAuth" },
];
// The registry and probe flows parse the body on every status; malformed and empty (204/205 too) bodies reject.
const STRICT_BODY = { strictJson: true, parseEmptyJson: true };

/**
 * Both endpoints report failures inside the JSON body, so an HTTP rejection resolves to its parsed
 * body (a literal `null` stays `null`). Network, abort and parse errors carry no `body` and rethrow.
 */
async function bodyOnAnyStatus(pending) {
  try {
    return await pending;
  } catch (error) {
    if (!Object.hasOwn(error, "body")) throw error;
    return error.body;
  }
}

const hasText = (value) => isString(value) && value.trim().length > 0;
const errorText = (value, fallback) => hasText(value) ? value : fallback;

// The URL identifies both the row and its probe. Keep the first usable entry per URL.
function registryRows(rows) {
  if (!Array.isArray(rows)) throw new Error("Invalid registry response.");
  const seen = new Set();
  const servers = [];
  for (const row of rows) {
    if (!isRecord(row) || !hasText(row.url) || seen.has(row.url)) continue;
    const name = hasText(row.name) ? row.name : row.slug;
    if (!hasText(name)) continue;
    seen.add(row.url);
    servers.push({
      name,
      slug: hasText(row.slug) ? row.slug : name,
      title: hasText(row.title) ? row.title : name,
      description: isString(row.description) ? row.description : "",
      url: row.url,
      transport: hasText(row.transport) ? row.transport : undefined,
      oauth: row.oauth === true,
      iconUrl: hasText(row.iconUrl) ? row.iconUrl : null,
      toolCount: isNumber(row.toolCount) || isString(row.toolCount) ? Number(row.toolCount) : 0,
      toolNames: Array.isArray(row.toolNames) ? row.toolNames.filter(hasText) : [],
    });
  }
  if (rows.length && !servers.length) throw new Error("Invalid registry entries.");
  return servers;
}

export default function McpMarketplaceModal({ isOpen, onClose, onAdd, addedNames = [] }) {
  const [servers, setServers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [expandedUrl, setExpandedUrl] = useState(null);
  const [toolsCache, setToolsCache] = useState({});
  const [toolsLoading, setToolsLoading] = useState({});
  const [toolSelection, setToolSelection] = useState({});

  // Collapse keeps a probe alive. Closing retires the entire set, including late completions.
  const probes = useRef(new Set());
  useEffect(() => {
    if (!isOpen) return;
    return () => {
      probes.current = new Set();
      setExpandedUrl(null);
      setToolsLoading({});
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (servers.length > 0) return;
    let active = true;
    // Skip a mount that was already discarded. Accept rows and settle the
    // loading indicator together before the changed list retires this effect.
    queueMicrotask(async () => {
      if (!active) return;
      setLoading(true);
      setError(null);
      try {
        const data = await bodyOnAnyStatus(get(REGISTRY_ENDPOINT, { ...STRICT_BODY, defaultHeaders: false }));
        if (!active) return;
        if (data.error) setError(errorText(data.error, "Registry unavailable."));
        else setServers(registryRows(data.servers));
      } catch (loadError) {
        if (active) setError(errorText(loadError?.message, "Registry unavailable."));
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => { active = false; };
  }, [isOpen, servers.length, reloadToken]);

  const retryRegistry = () => {
    setServers([]);
    setLoading(true);
    setError(null);
    setReloadToken((token) => token + 1);
  };

  const addedSet = useMemo(() => new Set(addedNames), [addedNames]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return servers.filter((server) => {
      if (filter === "authless" && server.oauth) return false;
      if (filter === "oauth" && !server.oauth) return false;
      if (!query) return true;
      return (
        (server.title || "").toLowerCase().includes(query) ||
        (server.description || "").toLowerCase().includes(query) ||
        (server.name || "").toLowerCase().includes(query)
      );
    });
  }, [servers, search, filter]);

  const fetchTools = async ({ url, toolNames }, retry = false) => {
    const pending = probes.current;
    if (pending.has(url) || (!retry && Object.hasOwn(toolsCache, url))) return;
    pending.add(url);
    setToolsLoading((prev) => ({ ...prev, [url]: true }));
    try {
      const data = await bodyOnAnyStatus(post(TOOLS_ENDPOINT, { url }, STRICT_BODY));
      if (pending !== probes.current) return;
      const tools = data.tools;
      const requiresAuth = data.requiresAuth === true;
      const names = Array.isArray(tools) ? tools.map((tool) => tool?.name).filter(hasText) : [];
      const malformed = !Array.isArray(tools) ? !requiresAuth && !data.error : tools.length !== names.length;
      const error = data.error || malformed ? errorText(data.error, "Invalid tool list.") : null;
      setToolsCache((prev) => ({ ...prev, [url]: { requiresAuth, error } }));
      // Parsed replies may advertise fallback tools. A retry keeps choices for matching names.
      setToolSelection((prev) => {
        const existing = prev[url] || {};
        const failed = error && !requiresAuth;
        if (failed && !names.length && Object.keys(existing).length) return prev;
        const available = names.length ? names : toolNames;
        const selection = Object.fromEntries(available.map((name) => [
          name, Object.hasOwn(existing, name) ? existing[name] : true,
        ]));
        return { ...prev, [url]: failed ? { ...existing, ...selection } : selection };
      });
    } catch (toolError) {
      if (pending !== probes.current) return;
      const error = errorText(toolError?.message, "Tool probe failed.");
      setToolsCache((prev) => ({ ...prev, [url]: { error } }));
    } finally {
      pending.delete(url);
      if (pending === probes.current) setToolsLoading((prev) => ({ ...prev, [url]: false }));
    }
  };

  const expandServer = (server) => {
    if (expandedUrl === server.url) {
      setExpandedUrl(null);
      return;
    }
    setExpandedUrl(server.url);
    fetchTools(server);
  };

  const toggleTool = (url, tool) => {
    setToolSelection((prev) => ({ ...prev, [url]: { ...prev[url], [tool]: !prev[url]?.[tool] } }));
  };

  const setAllTools = (url, value) => {
    const sel = toolSelection[url] || {};
    setToolSelection((prev) => ({ ...prev, [url]: Object.fromEntries(Object.keys(sel).map((name) => [name, value])) }));
  };

  const confirmAdd = (server) => {
    const sel = toolSelection[server.url] || {};
    const enabled = Object.keys(sel).filter((name) => sel[name]);
    onAdd?.({
      name: server.slug || server.name,
      title: server.title,
      description: server.description,
      url: server.url,
      transport: server.transport,
      oauth: server.oauth,
      toolNames: enabled,
    });
    setExpandedUrl(null);
  };

  return (
    <Modal open={isOpen} onClose={onClose} title="Browse MCP Marketplace" size="lg" footer={<>
      <span className="text-xs text-dd-muted dd-tnum">{filtered.length} of {servers.length} servers</span>
      <Button variant="ghost" onClick={onClose} className="ml-auto">Close</Button>
    </>}>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-[2_1_14rem]">
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name or description" size="sm" icon="search" className="min-w-0 flex-1" aria-label="Search marketplace" />
          </div>
          <Select value={filter} onChange={(value) => setFilter(value)} options={FILTER_OPTIONS} size="sm" className="min-w-0 flex-[1_1_8rem]" aria-label="Filter by auth" />
        </div>
        {error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger">
            <span className="flex min-w-0 items-start gap-2 [overflow-wrap:anywhere]">
              <MotionIcon name="error" size={16} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </span>
            <Button variant="secondary" size="sm" icon="refresh" onClick={retryRegistry} disabled={loading}>
              Retry
            </Button>
          </div>
        ) : null}
        {loading ? (
          <div role="status" aria-live="polite" className="flex min-w-0 items-center gap-2 px-3 py-6 text-xs text-dd-muted">
            <MotionIcon name="progress_activity" size={18} className="animate-spin text-dd-muted" />
            <span>Loading registry…</span>
          </div>
        ) : error ? null : filtered.length === 0 ? (
          <EmptyState icon="extension_off" title="No servers match filter" message="Try a different search or clear the auth filter to see all entries." />
        ) : (
          <ul className="flex max-h-[60vh] min-w-0 flex-col gap-1 overflow-y-auto" aria-label="MCP servers">
            {filtered.map((server) => {
              const added = addedSet.has(server.slug || server.name);
              const expanded = expandedUrl === server.url;
              const cache = toolsCache[server.url];
              const isLoadingTools = toolsLoading[server.url];
              const sel = toolSelection[server.url] || {};
              const toolKeys = Object.keys(sel);
              const selectedCount = Object.values(sel).filter(Boolean).length;
              return (
                <li key={server.url} className={["min-w-0 shrink-0 rounded-dd-lg border bg-dd-surface transition-colors", expanded ? "border-dd-border" : "border-dd-border-subtle hover:border-dd-border"].join(" ")}>
                  <div className="flex flex-wrap items-start gap-2 px-2 py-1.5">
                    {server.iconUrl ? <Image unoptimized width={24} height={24} src={server.iconUrl} alt="" className="size-6 shrink-0 rounded-dd object-contain" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : null}
                    <div className="flex min-w-0 flex-[1_1_9rem] flex-col gap-0.5 [overflow-wrap:anywhere]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13px] font-medium text-dd-text">{server.title}</span>
                        <Badge tone={server.oauth ? "warning" : "success"} size="sm">{server.oauth ? "OAuth" : "Authless"}</Badge>
                        {Number(server.toolCount) > 0 ? <span className="text-xs text-dd-muted dd-tnum">{server.toolCount} tools</span> : null}
                      </div>
                      {server.description ? <p className="line-clamp-2 text-xs text-dd-muted">{server.description}</p> : null}
                    </div>
                    <Button
                      className="ml-auto"
                      aria-expanded={expanded}
                      variant={expanded ? "ghost" : "secondary"}
                      size="sm"
                      onClick={() => (added ? null : expandServer(server))}
                      disabled={added}
                      icon={added ? "check" : expanded ? "close" : "add"}
                    >{added ? "Added" : expanded ? "Cancel" : "Add"}</Button>
                  </div>
                  {expanded ? (
                    <div className="flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere] border-t border-dd-border-subtle bg-dd-surface-2 px-3 py-2">
                      {isLoadingTools ? (
                        <div className="flex items-center gap-2 text-xs text-dd-muted">
                          <MotionIcon name="progress_activity" size={14} className="animate-spin text-dd-muted" />
                          <span>Probing server for tools…</span>
                        </div>
                      ) : null}
                      {!isLoadingTools && cache?.requiresAuth ? (
                        <p role="status" className="rounded-dd border border-dd-warning/30 bg-dd-warning/10 px-2 py-1 text-xs text-dd-warning"><span aria-hidden="true" className="material-symbols-outlined mr-1 align-middle text-[14px] leading-none">lock</span>OAuth required. Add now and authenticate after Apply; tool list will be discovered after first connect.</p>
                      ) : null}
                      {!isLoadingTools && cache?.error && !cache?.requiresAuth ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <p role="alert" className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-2 py-1 text-xs text-dd-danger">Probe failed: {cache.error}</p>
                          <Button variant="secondary" size="sm" icon="refresh" onClick={() => fetchTools(server, true)}>Retry tools</Button>
                        </div>
                      ) : null}
                      {!isLoadingTools && toolKeys.length === 0 && !cache?.requiresAuth && !cache?.error ? <p className="text-xs text-dd-muted">No tools advertised by server.</p> : null}
                      {!isLoadingTools && toolKeys.length > 0 ? (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="text-xs text-dd-muted dd-tnum">{selectedCount}/{toolKeys.length} tools enabled</span>
                            <div className="flex items-center gap-2">
                              <Button variant="ghost" size="sm" onClick={() => setAllTools(server.url, true)}>All</Button>
                              <Button variant="ghost" size="sm" onClick={() => setAllTools(server.url, false)}>None</Button>
                            </div>
                          </div>
                          <ul className="grid max-h-40 grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-1 overflow-y-auto">
                            {toolKeys.map((tool) => <li key={tool} className="min-w-0"><Checkbox checked={!!sel[tool]} onChange={() => toggleTool(server.url, tool)} label={tool} /></li>)}
                          </ul>
                        </>
                      ) : null}
                      <div className="flex justify-end">
                        <Button variant="primary" size="sm" icon="check" onClick={() => confirmAdd(server)}>Confirm add</Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {expandedUrl ? <Chip label={`Tools from ${filtered.find((item) => item.url === expandedUrl)?.title || "server"}`} onRemove={() => setExpandedUrl(null)} size="sm" /> : null}
        </div>
      </div>
    </Modal>
  );
}
