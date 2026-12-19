"use client";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { isString } from "@/shared/utils/typeChecks.js";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent } from "@/shared/ui/components/Card.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import { filterProxyPools, getVisibleProxyPoolSelection, updateProxyPoolSelection } from "@/shared/utils/proxyPoolSelection.js";
import Checkbox from "@/shared/ui/components/Checkbox.jsx";
import Textarea from "@/shared/ui/components/Textarea.jsx";
import { requestCollection } from "../providers/workflowRequests.js";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import { V5NativeSelect } from "@/shared/ui/v5/NativeSelect.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { useNotificationStore } from "@/store/notificationStore";
import { del, post, put } from "@/shared/utils/api.js";

/** Bodiless api calls send no headers. */
const BARE = { defaultHeaders: false };
/**
 * Status-only writes (active switches, bulk deletes, batch import) finish at the response headers:
 * the client reads neither body, so a rejection is classified by `error.status` alone.
 */
const STATUS_ONLY = { skipSuccessBody: true, skipErrorBody: true };
/**
 * Save and single delete never read a success body, but still parse a rejection body for its message.
 * Strict parsing keeps a malformed rejection an error and `parseEmptyJson` covers an empty one.
 */
const REJECTION_BODY = { skipSuccessBody: true, strictJson: true, parseEmptyJson: true };
/** For callers that read the result: empty (including 204/205) and malformed bodies reject on any status. */
const STRICT_JSON = { strictJson: true, parseEmptyJson: true };

/**
 * Status-only active switch, decided by the status alone. Resolves `true` on success and `false` for an
 * HTTP rejection; a transport failure still rejects so callers keep the two apart.
 */
const putActive = async (id, isActive) => {
  try {
    await put(`/api/proxy-pools/${id}`, { isActive }, STATUS_ONLY);
    return true;
  } catch (error) {
    if (error?.status !== undefined) return false;
    throw error;
  }
};

/**
 * True for an HTTP rejection that carries a parsed body. Transport and parse failures have no status;
 * a malformed or JSON `null` error body arrives as `null`. Both take the caller's failure path.
 */
const hasErrorBody = (error) => error?.status !== undefined && error.body != null;

/** Delete pools one at a time by status alone, counting bound (409) pools apart from other failures. */
async function deletePools(ids) {
  let ok = 0; let blocked = 0; let failed = 0;
  for (const id of ids) {
    try {
      await del(`/api/proxy-pools/${id}`, { ...BARE, ...STATUS_ONLY });
      ok += 1;
    } catch (error) {
      if (error?.status === 409) blocked += 1;
      else failed += 1;
    }
  }
  return `Deleted ${ok}${blocked ? `, ${blocked} bound` : ""}${failed ? `, ${failed} failed` : ""}`;
}

function getStatusTone(status) {
  if (status === "active") return "success";
  if (status === "error") return "danger";
  return "neutral";
}

function formatDateTime(value) {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Never";
  return date.toLocaleString();
}

function normalizeFormData(data = {}) {
  return {
    name: data.name || "",
    proxyUrl: data.proxyUrl || "",
    noProxy: data.noProxy || "",
    isActive: data.isActive !== false,
    strictProxy: data.strictProxy === true,
  };
}

function ModalFooter({ onCancel, onSubmit, label, disabled, pending, pendingLabel = label }) {
  return <>
    <Button size="sm" variant="secondary" onClick={onCancel} disabled={pending}>Cancel</Button>
    <Button size="sm" variant="primary" onClick={onSubmit} disabled={disabled || pending} loading={pending}>
      {pending ? pendingLabel : label}
    </Button>
  </>;
}

/** Each opening owns its draft. A replaced submission cannot close or unlock the next dialog. */
function useDialogDraft(initial) {
  const [draft, setDraft] = useState(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(null);

  const open = (value = initial) => {
    inFlight.current = null;
    setPending(false);
    setDraft(value);
  };
  const close = () => {
    if (!inFlight.current) setDraft(null);
  };
  const submit = async (action) => {
    if (inFlight.current) return;
    const request = Symbol();
    inFlight.current = request;
    setPending(true);
    const current = () => inFlight.current === request;
    try {
      await action(current);
    } finally {
      if (current()) {
        inFlight.current = null;
        setPending(false);
      }
    }
  };
  return { draft: draft ?? initial, setDraft, visible: draft !== null, pending, open, close, submit };
}

export default function ProxyPoolsPage() {
  const confirmInFlight = useRef(false);
  const [proxyPools, setProxyPools] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [hasLoaded, setHasLoaded] = useState(false);
  const [showRelayMenu, setShowRelayMenu] = useState(false);
  const editor = useDialogDraft({ pool: null, fields: normalizeFormData() });
  const { pool: editingProxyPool, fields: formData, error: saveError } = editor.draft;
  const setFormData = (update) => editor.setDraft((draft) => ({ ...draft, fields: update(draft.fields), error: "" }));
  const batch = useDialogDraft("");
  const vercel = useDialogDraft({ vercelToken: "", projectName: "vercel-relay" });
  const cloudflare = useDialogDraft({ accountId: "", apiToken: "", projectName: "cloudflare-relay" });
  const { draft: batchImportText } = batch;
  const { draft: vercelForm } = vercel;
  const { draft: cloudflareForm } = cloudflare;
  const saving = editor.pending;
  const [testingId, setTestingId] = useState(null);
  const switchLocks = useRef(new Set());
  const [switching, setSwitching] = useState(new Set());
  const [toggleFailures, setToggleFailures] = useState(new Set());
  const readVersion = useRef(0);
  const [poolSelection, setSelectedIds] = useState([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const selectionAnchor = useRef(null);
  const visiblePools = useMemo(() => filterProxyPools(proxyPools, statusFilter), [proxyPools, statusFilter]);
  const selectedIds = getVisibleProxyPoolSelection(visiblePools, poolSelection);
  const [healthChecking, setHealthChecking] = useState(false);
  const [healthProgress, setHealthProgress] = useState({ current: 0, total: 0 });
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmState, setConfirmState] = useState(null);
  const [showDeleteDeadModal, setShowDeleteDeadModal] = useState(false);
  const [pendingDeleteIds, setPendingDeleteIds] = useState(new Set());
  const [confirmPending, setConfirmPending] = useState(false);
  const relayMenuRef = useRef(null);
  const notify = useNotificationStore();

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (relayMenuRef.current && !relayMenuRef.current.contains(e.target)) {
        setShowRelayMenu(false);
      }
    };
    if (showRelayMenu) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showRelayMenu]);

  const fetchProxyPools = useCallback(() => {
    const version = ++readVersion.current;
    return requestCollection("/api/proxy-pools?includeUsage=true", "proxyPools")
      .then((pools) => {
        if (version !== readVersion.current) return;
        setProxyPools(pools);
        setSelectedIds((ids) => ids.filter((id) => pools.some((pool) => pool.id === id)));
        setLoadError("");
        setHasLoaded(true);
      })
      .catch((error) => {
        if (version === readVersion.current) setLoadError(error.message);
      });
  }, []);

  useEffect(() => {
    fetchProxyPools();
    return () => { readVersion.current += 1; };
  }, [fetchProxyPools]);

  const openCreateModal = () => editor.open();
  const openEditModal = (pool) => editor.open({ pool, fields: normalizeFormData(pool) });

  const handleSave = () => editor.submit(async (current) => {
    const payload = {
      name: formData.name.trim(),
      proxyUrl: formData.proxyUrl.trim(),
      noProxy: formData.noProxy.trim(),
      isActive: formData.isActive === true,
      strictProxy: formData.strictProxy === true,
    };

    if (!payload.name || !payload.proxyUrl) return;

    try {
      const isEdit = !!editingProxyPool;
      const url = isEdit ? `/api/proxy-pools/${editingProxyPool.id}` : "/api/proxy-pools";
      await (isEdit ? put : post)(url, payload, REJECTION_BODY);

      await fetchProxyPools();
      if (!current()) return;
      editor.setDraft(null);
      notify.success(editingProxyPool ? "Proxy pool updated" : "Proxy pool created");
    } catch (error) {
      if (!current()) return;
      const message = hasErrorBody(error) && isString(error.body.error) && error.body.error.trim()
        ? error.body.error : "Failed to save proxy pool";
      // Keep save failures in the open dialog so retries replace the alert and Cancel clears it.
      editor.setDraft((draft) => ({ ...draft, error: message }));
      if (!hasErrorBody(error)) console.log("Error saving proxy pool:", error);
    }
  });

  const handleDelete = async (proxyPool) => {
    setConfirmState({
      title: "Delete Proxy Pool",
      message: `Delete proxy pool "${proxyPool.name}"?`,
      confirmLabel: "Delete proxy pool",
      onConfirm: async () => {
        try {
          await del(`/api/proxy-pools/${proxyPool.id}`, { ...BARE, ...REJECTION_BODY });
          setProxyPools((prev) => prev.filter((item) => item.id !== proxyPool.id));
          setSelectedIds((ids) => ids.filter((id) => id !== proxyPool.id));
          notify.success("Proxy pool deleted");
        } catch (error) {
          if (hasErrorBody(error)) {
            const data = error.body;
            if (error.status === 409) notify.warning(`Cannot delete: ${data.boundConnectionCount || 0} connection(s) are still using this pool.`);
            else notify.error(data.error || "Failed to delete proxy pool");
            return;
          }
          console.log("Error deleting proxy pool:", error);
          notify.error("Failed to delete proxy pool");
        }
      },
    });
  };

  const handleTest = async (proxyPoolId) => {
    setTestingId(proxyPoolId);
    try {
      const data = await post(`/api/proxy-pools/${proxyPoolId}/test`, undefined, { ...BARE, ...STRICT_JSON });

      await fetchProxyPools();
      if (data.ok) {
        notify.success("Proxy test passed");
      } else {
        notify.error("Proxy test failed");
      }
    } catch (error) {
      if (hasErrorBody(error)) {
        notify.error(error.body.error || "Failed to test proxy");
        return;
      }
      console.log("Error testing proxy pool:", error);
      notify.error("Failed to test proxy");
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleActive = async (pool) => {
    // A second toggle before the first settles could roll back a newer edit.
    if (switchLocks.current.has(pool.id)) return;
    switchLocks.current.add(pool.id);
    setSwitching(new Set(switchLocks.current));
    setToggleFailures((previous) => {
      const remaining = new Set(previous);
      remaining.delete(pool.id);
      return remaining;
    });
    const next = !pool.isActive;
    setProxyPools((prev) => prev.map((p) => p.id === pool.id ? { ...p, isActive: next } : p));
    try {
      const updated = await putActive(pool.id, next);
      if (!updated) {
        setProxyPools((prev) => prev.map((p) => p.id === pool.id ? { ...p, isActive: pool.isActive } : p));
        notify.error("Failed to update active state");
      }
    } catch (error) {
      console.log("Error toggling active:", error);
      setProxyPools((prev) => prev.map((p) => p.id === pool.id ? { ...p, isActive: pool.isActive } : p));
      setToggleFailures((previous) => new Set(previous).add(pool.id));
    } finally {
      switchLocks.current.delete(pool.id);
      setSwitching(new Set(switchLocks.current));
    }
  };

  const allSelected = visiblePools.length > 0 && selectedIds.length === visiblePools.length;

  const clearSelection = () => {
    selectionAnchor.current = null;
    setSelectedIds([]);
  };

  const toggleSelect = (id, checked, event) => {
    const anchorId = selectionAnchor.current;
    const shiftKey = event.nativeEvent.shiftKey === true;
    setSelectedIds((previous) => updateProxyPoolSelection(visiblePools, previous, { id, checked, shiftKey, anchorId }));
    selectionAnchor.current = id;
  };

  const toggleSelectAll = () => {
    selectionAnchor.current = null;
    setSelectedIds(allSelected ? [] : visiblePools.map((pool) => pool.id));
  };

  const bulkSetActive = async (isActive) => {
    const targets = selectedIds.length > 0 ? selectedIds : visiblePools.map((p) => p.id);
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      let ok = 0; let failed = 0;
      for (const id of targets) {
        try {
          if (await putActive(id, isActive)) ok += 1; else failed += 1;
        } catch { failed += 1; }
      }
      await fetchProxyPools();
      notify.success(`${isActive ? "Activated" : "Deactivated"} ${ok}${failed ? `, failed ${failed}` : ""}`);
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setConfirmState({
      title: "Delete Proxy Pools",
      message: `Delete ${selectedIds.length} proxy pool(s)?`,
      confirmLabel: "Delete proxy pools",
      onConfirm: async () => {
        setBulkBusy(true);
        try {
          const summary = await deletePools(selectedIds);
          await fetchProxyPools();
          clearSelection();
          notify.success(summary);
        } finally {
          setBulkBusy(false);
        }
      },
    });
  };

  const handleHealthCheck = async () => {
    const targets = selectedIds.length > 0
      ? visiblePools.filter((p) => selectedIds.includes(p.id))
      : visiblePools;
    if (targets.length === 0) return;
    setHealthChecking(true);
    setHealthProgress({ current: 0, total: targets.length });
    let alive = 0; const deadIds = [];
    let done = 0;
    const CONCURRENCY = 10;
    const queue = [...targets];

    const worker = async () => {
      while (queue.length > 0) {
        const pool = queue.shift();
        if (!pool) break;
        try {
          const data = await post(`/api/proxy-pools/${pool.id}/test`, undefined, BARE);
          if (data?.ok) alive += 1; else deadIds.push(pool.id);
        } catch {
          deadIds.push(pool.id);
        } finally {
          done += 1;
          setHealthProgress({ current: done, total: targets.length });
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));
    await fetchProxyPools();
    setHealthChecking(false);
    setHealthProgress({ current: 0, total: 0 });

    if (deadIds.length > 0) {
      setConfirmState({
        title: "Disable Dead Proxies",
        message: `Alive: ${alive}, Dead: ${deadIds.length}.\n\nDisable ${deadIds.length} dead proxies?`,
        confirmLabel: "Disable dead proxies",
        pendingLabel: "Disabling…",
        onConfirm: async () => {
          setBulkBusy(true);
          try {
            // Report confirmed writes only. Failed probes do not imply a successful disable.
            let disabled = 0;
            for (const id of deadIds) {
              try {
                if (await putActive(id, false)) disabled += 1;
              } catch {}
            }
            await fetchProxyPools();
            const failed = deadIds.length - disabled;
            if (failed) notify.error(`Disabled ${disabled} of ${deadIds.length} dead proxies, ${failed} failed`);
            else notify.success(`Disabled ${disabled} dead ${disabled === 1 ? "proxy" : "proxies"}`);
          } finally {
            setBulkBusy(false);
          }
        },
      });
    } else {
      notify.success(`Health check done. Alive: ${alive}, Dead: ${deadIds.length}`);
    }
  };

  const handleVercelDeploy = () => vercel.submit(async (current) => {
    if (!vercelForm.vercelToken.trim()) return;
    try {
      const data = await post("/api/proxy-pools/vercel-deploy", vercelForm, STRICT_JSON);
      await fetchProxyPools();
      if (!current()) return;
      vercel.setDraft(null);
      notify.success(`Deployed: ${data.deployUrl}`);
    } catch (error) {
      if (!current()) return;
      if (hasErrorBody(error)) {
        notify.error(error.body.error || "Deploy failed");
        return;
      }
      console.log("Error deploying Vercel relay:", error);
      notify.error("Deploy failed");
    }
  });

  const handleCloudflareDeploy = () => cloudflare.submit(async (current) => {
    if (!cloudflareForm.accountId.trim() || !cloudflareForm.apiToken.trim()) return;
    try {
      const data = await post("/api/proxy-pools/cloudflare-deploy", cloudflareForm, STRICT_JSON);
      await fetchProxyPools();
      if (!current()) return;
      cloudflare.setDraft(null);
      notify.success(`Deployed: ${data.deployUrl}`);
    } catch (error) {
      if (!current()) return;
      if (hasErrorBody(error)) {
        notify.error(error.body.error || "Deploy failed");
        return;
      }
      console.log("Error deploying Cloudflare relay:", error);
      notify.error("Deploy failed");
    }
  });

  const parseProxyLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return null;

    if (trimmed.includes("://")) {
      const parsed = new URL(trimmed);
      const hostLabel = parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
      return {
        proxyUrl: parsed.toString(),
        name: `Imported ${hostLabel}`,
      };
    }

    const parts = trimmed.split(":");
    if (parts.length === 4) {
      const [host, port, username, password] = parts;
      if (!host || !port || !username || !password) {
        throw new Error("Invalid host:port:user:pass format");
      }

      const proxyUrl = `http://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}:${port}`;
      const parsed = new URL(proxyUrl);
      return {
        proxyUrl: parsed.toString(),
        name: `Imported ${host}:${port}`,
      };
    }

    if (parts.length === 2) {
      const [host, port] = parts;
      if (!host || !port) {
        throw new Error("Invalid host:port format");
      }
      const proxyUrl = `http://${host}:${port}`;
      return {
        proxyUrl,
        name: `Imported ${host}:${port}`,
      };
    }

    throw new Error("Unsupported format");
  };

  const handleBatchImport = () => batch.submit(async (current) => {
    const lines = batchImportText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      notify.warning("Please paste at least one proxy line.");
      return;
    }

    const parsedEntries = [];
    const invalidLines = [];

    lines.forEach((line, index) => {
      try {
        const parsed = parseProxyLine(line);
        if (parsed) {
          parsedEntries.push({
            ...parsed,
            lineNumber: index + 1,
          });
        }
      } catch (error) {
        invalidLines.push(`Line ${index + 1}: ${error.message}`);
      }
    });

    if (invalidLines.length > 0) {
      notify.error(`Invalid proxy format:\n${invalidLines.join("\n")}`);
      return;
    }

    try {
      const existingKeys = new Set(
        proxyPools.map((pool) => `${(pool.proxyUrl || "").trim()}|||${(pool.noProxy || "").trim()}`)
      );

      let created = 0;
      let skipped = 0;
      let failed = 0;

      for (const entry of parsedEntries) {
        const dedupeKey = `${entry.proxyUrl}|||`;
        if (existingKeys.has(dedupeKey)) {
          skipped += 1;
          continue;
        }

        // Counted by status alone with both bodies unread; a transport failure aborts the batch.
        try {
          await post("/api/proxy-pools", {
            name: entry.name,
            proxyUrl: entry.proxyUrl,
            noProxy: "",
            isActive: true,
          }, STATUS_ONLY);
        } catch (error) {
          if (error?.status === undefined) throw error;
          failed += 1;
          continue;
        }
        created += 1;
        existingKeys.add(dedupeKey);
      }

      await fetchProxyPools();
      if (!current()) return;
      batch.setDraft(null);
      notify.success(`Batch import completed: Created ${created}, Skipped ${skipped}, Failed ${failed}`);
    } catch (error) {
      if (!current()) return;
      console.log("Error batch importing proxies:", error);
      notify.error("Batch import failed");
    }
  });

  const activeCount = useMemo(
    () => proxyPools.filter((pool) => pool.isActive === true).length,
    [proxyPools]
  );

  const deadProxiesList = useMemo(
    () => visiblePools.filter((pool) => pool.testStatus === "error"),
    [visiblePools]
  );

  if (loadError && !hasLoaded) return <div role="alert" className="v5-dashboard-page min-w-0 flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-4 py-3 text-[13px] text-dd-danger"><MotionIcon name="error" size={18} className="text-dd-danger" /><p>Proxy pools could not be loaded. {loadError}</p><Button size="sm" icon="refresh" onClick={fetchProxyPools}>Retry</Button></div>;
  if (!hasLoaded) return <div className="v5-dashboard-page mx-auto max-w-5xl space-y-4" role="status" aria-label="Loading proxy pools"><div className="h-24 animate-pulse rounded-dd-lg bg-dd-surface-2" /><div className="h-72 animate-pulse rounded-dd-lg bg-dd-surface-2" /></div>;

  return <div className="v5-dashboard-page min-w-0 text-dd-text mx-auto max-w-5xl space-y-4">
    {loadError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-4 py-3 text-[13px] text-dd-danger">Showing last confirmed proxy pools. {loadError}<Button size="sm" icon="refresh" onClick={fetchProxyPools}>Retry</Button></div>}
    <PageHeader icon="dns" title="Proxy Pools" subtitle={`${activeCount} active · ${proxyPools.length} total`} actions={<>
      <div className="relative" ref={relayMenuRef}><Button size="sm" variant="secondary" icon="rocket_launch" iconTrailing="expand_more" aria-expanded={showRelayMenu} onClick={() => setShowRelayMenu((open) => !open)}>Deploy relay</Button>{showRelayMenu ? <div className="absolute start-0 z-50 sm:start-auto sm:end-0 mt-1 w-52 rounded-dd border border-dd-border bg-dd-surface p-1 shadow-dd-elevated"><Button size="sm" variant="ghost" className="w-full justify-start" icon="cloud" onClick={() => { cloudflare.open(); setShowRelayMenu(false); }}>Cloudflare relay</Button><Button size="sm" variant="ghost" className="w-full justify-start" icon="cloud_upload" onClick={() => { vercel.open(); setShowRelayMenu(false); }}>Vercel relay</Button></div> : null}</div>
      <Button size="sm" variant="secondary" icon="upload" onClick={() => batch.open()}>Batch import</Button><Button size="sm" variant="primary" icon="add" onClick={openCreateModal}>Add proxy pool</Button></>} />
    <Card padding={false}>
      <CardContent className="space-y-3">
        {proxyPools.length > 0 && <div className="flex flex-wrap items-center gap-2"><span className="flex min-w-0 items-center gap-2 text-[13px]">Status <V5NativeSelect aria-label="Status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); clearSelection(); }}><option value="all">All</option><option value="enabled">Enabled</option><option value="disabled">Disabled</option></V5NativeSelect></span><Checkbox disabled={!visiblePools.length} label={allSelected ? "Unselect all" : "Select all"} checked={allSelected} onChange={toggleSelectAll} /><Button size="sm" className="ms-auto" variant="ghost" icon="health_and_safety" loading={healthChecking} onClick={handleHealthCheck} disabled={healthChecking || bulkBusy || !visiblePools.length}>{healthChecking ? `Checking ${healthProgress.current}/${healthProgress.total}` : "Health check"}</Button>{deadProxiesList.length ? <Button size="sm" variant="danger" icon="delete" onClick={() => { setPendingDeleteIds(new Set(deadProxiesList.map((pool) => pool.id))); setShowDeleteDeadModal(true); }} disabled={bulkBusy || healthChecking}>Delete dead ({deadProxiesList.length})</Button> : null}</div>}
        {selectedIds.length ? <div className="flex flex-wrap items-center gap-2 rounded-dd border border-dd-accent bg-dd-accent-soft p-3"><MotionIcon name="checklist" size={20} className="text-dd-accent" /><span className="text-[13px] font-medium text-dd-accent">{`${selectedIds.length} selected`}</span><div className="ms-auto flex flex-wrap gap-2"><Button size="sm" variant="secondary" icon="toggle_on" onClick={() => bulkSetActive(true)} disabled={bulkBusy || healthChecking}>Activate</Button><Button size="sm" variant="secondary" icon="toggle_off" onClick={() => bulkSetActive(false)} disabled={bulkBusy || healthChecking}>Deactivate</Button><Button size="sm" variant="danger" icon="delete" onClick={bulkDelete} disabled={bulkBusy || healthChecking}>Delete</Button><Button size="sm" variant="ghost" onClick={clearSelection}>Clear</Button></div></div> : null}
        {!proxyPools.length ? (
          <EmptyState icon="dns" title="No proxy pool entries yet" message="Create a proxy pool entry, then assign it to connections." />
        ) : !visiblePools.length ? (
          <EmptyState icon="filter_list" title="No proxy pools match this status" action={{ label: "Show all", onClick: () => { setStatusFilter("all"); clearSelection(); } }} />
        ) : (
          <div role="region" aria-label="Proxy pools" className="min-w-0 divide-y divide-dd-border-subtle border-t border-dd-border-subtle">
            {visiblePools.map((pool) => (
              <article key={pool.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                <Checkbox aria-label={`Select ${pool.name}`} checked={selectedIds.includes(pool.id)} onChange={(checked, event) => toggleSelect(pool.id, checked, event)} className="shrink-0" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="truncate text-[13px] font-semibold text-dd-text" title={pool.name}>{pool.name}</h2>
                    <Badge tone={getStatusTone(pool.testStatus)} title={`Last tested: ${formatDateTime(pool.lastTestedAt)}`}>
                      {pool.testStatus === "active" ? "Test passed" : pool.testStatus === "error" ? "Test failed" : "Untested"}
                    </Badge>
                    {!pool.isActive && <Badge tone="neutral">Disabled</Badge>}
                    {pool.type && <Badge tone="neutral">{pool.type} relay</Badge>}
                    <span className="text-xs text-dd-muted">{pool.boundConnectionCount || 0} bound</span>
                  </div>
                  <p className="mt-1 truncate font-mono text-xs text-dd-muted">{pool.proxyUrl}</p>
                  {pool.noProxy && <p className="truncate text-xs text-dd-subtle">No proxy: {pool.noProxy}</p>}
                  {pool.lastTestedAt && <p className="mt-1 text-xs text-dd-subtle">Last tested: {formatDateTime(pool.lastTestedAt)}</p>}
                  {pool.lastError && <p className="mt-1 text-xs text-dd-danger [overflow-wrap:anywhere]">{pool.lastError}</p>}
                  {toggleFailures.has(pool.id) && <p role="alert" className="mt-1 text-xs text-dd-danger">Could not update this pool. Try again.</p>}
                </div>
                <div className="col-start-2 flex flex-wrap items-center gap-1 sm:col-start-3">
                  <Toggle size="sm" checked={pool.isActive === true} disabled={bulkBusy || switching.has(pool.id)}
                    onChange={() => handleToggleActive(pool)} aria-label={pool.isActive ? `Disable ${pool.name}` : `Enable ${pool.name}`} />
                  <IconButton icon={testingId === pool.id ? "progress_activity" : "science"} label={`Test ${pool.name}`} disabled={!!testingId || healthChecking} onClick={() => handleTest(pool.id)} />
                  <IconButton icon="edit" label={`Edit ${pool.name}`} disabled={switching.has(pool.id)} onClick={() => openEditModal(pool)} />
                  <IconButton icon="delete" label={`Delete ${pool.name}`} disabled={switching.has(pool.id)} onClick={() => handleDelete(pool)} />
                </div>
              </article>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
    <Modal open={batch.visible} onClose={batch.close} pending={batch.pending} title="Batch import proxies"
      footer={<ModalFooter onCancel={batch.close} onSubmit={handleBatchImport} label="Import" disabled={!batchImportText.trim()} pending={batch.pending} />}><Textarea label="Paste proxy list, one per line" disabled={batch.pending} value={batchImportText} onChange={(event) => batch.setDraft(event.target.value)} placeholder={"http://user:pass@127.0.0.1:7897\n127.0.0.1:7897:user:pass\n127.0.0.1:7897"} hint="Supported: protocol://user:pass@host:port, host:port:user:pass, host:port." /></Modal>
    <Modal open={vercel.visible} onClose={vercel.close} pending={vercel.pending} title="Deploy Vercel relay"
      footer={<ModalFooter onCancel={vercel.close} onSubmit={handleVercelDeploy} label="Deploy" disabled={!vercelForm.vercelToken.trim()} pending={vercel.pending} />}><div className="space-y-4"><div className="rounded-dd border border-dd-info/40 bg-dd-info/10 p-3 text-[13px] text-dd-text">Deploys an edge relay function to Vercel. Requests route through Vercel&apos;s edge network; deployment token is used once and not stored.</div><Input label="Vercel API token" type="password" disabled={vercel.pending} value={vercelForm.vercelToken} onChange={(event) => vercel.setDraft((form) => ({ ...form, vercelToken: event.target.value }))} /><Input label="Project name" disabled={vercel.pending} value={vercelForm.projectName} onChange={(event) => vercel.setDraft((form) => ({ ...form, projectName: event.target.value }))} hint="Leave empty for an auto-generated name." /></div></Modal>
    <Modal open={cloudflare.visible} onClose={cloudflare.close} pending={cloudflare.pending} title="Deploy Cloudflare relay"
      footer={<ModalFooter onCancel={cloudflare.close} onSubmit={handleCloudflareDeploy} label="Deploy worker" disabled={!cloudflareForm.accountId.trim() || !cloudflareForm.apiToken.trim()} pending={cloudflare.pending} />}><div className="space-y-4"><div className="rounded-dd border border-dd-info/40 bg-dd-info/10 p-3 text-[13px] text-dd-text">Deploys a Cloudflare Worker relay. Requires Account ID and a Workers API token with Edit permission.</div><Input label="Account ID" disabled={cloudflare.pending} value={cloudflareForm.accountId} onChange={(event) => cloudflare.setDraft((form) => ({ ...form, accountId: event.target.value }))} /><Input label="API token" type="password" disabled={cloudflare.pending} value={cloudflareForm.apiToken} onChange={(event) => cloudflare.setDraft((form) => ({ ...form, apiToken: event.target.value }))} /><Input label="Worker name" disabled={cloudflare.pending} value={cloudflareForm.projectName} onChange={(event) => cloudflare.setDraft((form) => ({ ...form, projectName: event.target.value }))} /></div></Modal>
    <Modal open={editor.visible} onClose={editor.close} pending={editor.pending} title={editingProxyPool ? "Edit proxy pool" : "Add proxy pool"}
      footer={<ModalFooter onCancel={editor.close} onSubmit={handleSave} label="Save" disabled={!formData.name.trim() || !formData.proxyUrl.trim()} pending={editor.pending} pendingLabel={editingProxyPool ? "Saving…" : "Creating…"} />}><div className="space-y-4">{saveError && <p role="alert" className="text-[13px] text-dd-danger">{saveError} Check the pool details and try again.</p>}<Input label="Name" disabled={editor.pending} value={formData.name} onChange={(event) => setFormData((form) => ({ ...form, name: event.target.value }))} /><Input label="Proxy URL" disabled={editor.pending} value={formData.proxyUrl} onChange={(event) => setFormData((form) => ({ ...form, proxyUrl: event.target.value }))} /><Input label="No proxy" disabled={editor.pending} value={formData.noProxy} onChange={(event) => setFormData((form) => ({ ...form, noProxy: event.target.value }))} hint="Comma-separated hosts/domains to bypass proxy." /><Toggle label="Active" description="Inactive pools are ignored by runtime resolution." checked={formData.isActive} onChange={(isActive) => setFormData((form) => ({ ...form, isActive }))} disabled={saving} /><Toggle label="Strict proxy" description="Fail when proxy is unreachable instead of falling back to direct." checked={formData.strictProxy} onChange={(strictProxy) => setFormData((form) => ({ ...form, strictProxy }))} disabled={saving} /></div></Modal>
    <Modal open={showDeleteDeadModal} onClose={() => { if (!bulkBusy) setShowDeleteDeadModal(false); }} pending={bulkBusy} title="Delete dead proxies" footer={<ModalFooter onCancel={() => setShowDeleteDeadModal(false)} onSubmit={async () => { setBulkBusy(true); try { const summary = await deletePools(pendingDeleteIds); await fetchProxyPools(); clearSelection(); setShowDeleteDeadModal(false); notify.success(summary); } finally { setBulkBusy(false); } }} label={`Delete ${pendingDeleteIds.size}`} disabled={!pendingDeleteIds.size} pending={bulkBusy} />}><div className="space-y-2"><p className="text-[13px] text-dd-muted">Remove any proxy to keep before deleting selected failures.</p>{deadProxiesList.map((proxy) => { const selected = pendingDeleteIds.has(proxy.id); return <div key={proxy.id} className="flex items-center justify-between gap-3 rounded-dd border border-dd-border-subtle p-3"><div className="min-w-0"><p className={selected ? "truncate text-[13px] font-medium text-dd-text" : "truncate text-[13px] text-dd-subtle line-through"}>{proxy.name}</p><p className="truncate font-mono text-xs text-dd-muted">{proxy.proxyUrl}</p></div><IconButton icon={selected ? "close" : "undo"} label={selected ? `Keep ${proxy.name}` : `Delete ${proxy.name}`} disabled={bulkBusy} onClick={() => setPendingDeleteIds((ids) => { const next = new Set(ids); if (selected) next.delete(proxy.id); else next.add(proxy.id); return next; })} /></div>; })}</div></Modal>
    <ConfirmDialog open={!!confirmState} title={confirmState?.title || "Confirm"} message={confirmState?.message} confirmLabel={confirmState?.confirmLabel || "Confirm"} pendingLabel={confirmState?.pendingLabel || "Deleting…"} tone={confirmState?.tone || "danger"} pending={confirmPending} onConfirm={async () => { if (confirmInFlight.current) return; confirmInFlight.current = true; setConfirmPending(true); try { await confirmState?.onConfirm?.(); setConfirmState((active) => active === confirmState ? null : active); } finally { confirmInFlight.current = false; setConfirmPending(false); } }} onCancel={() => { if (!confirmPending) setConfirmState(null); }} />
  </div>;
}
