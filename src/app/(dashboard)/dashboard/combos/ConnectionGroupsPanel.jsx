"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import PromptDialog from "@/shared/ui/components/PromptDialog.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import { Chip } from "@/shared/ui/components/Chip.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import api from "@/shared/utils/api.js";

function connectionLabel(connection) {
  return `${connection.name || connection.email || connection.provider || "Connection"} (${connection.id.slice(0, 8)})`;
}

// Keep the client's coerced HTTP message when the body supplies an error.
const strictJson = { strictJson: true };
async function withPanelError(request) {
  try {
    return await request();
  } catch (error) {
    if (error?.status !== undefined && !error.body?.error) error.message = "Request failed";
    throw error;
  }
}

/**
 * Groups organize reusable connection lists and never affect dispatch directly.
 * An array (including []) is parent-owned. Otherwise load independently until
 * the parent supplies a collection. Publish confirmed snapshots after writes.
 */
export default function ConnectionGroupsPanel({ connections = [], groups: suppliedGroups, onGroupsChange }) {
  const controlled = Array.isArray(suppliedGroups);
  const [localGroups, setLocalGroups] = useState([]);
  const groups = controlled ? suppliedGroups : localGroups;
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(!controlled);
  const [wasControlled, setWasControlled] = useState(controlled);
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [createPromptOpen, setCreatePromptOpen] = useState(false);
  const [groupPendingDelete, setGroupPendingDelete] = useState(null);
  const [assigningGroupId, setAssigningGroupId] = useState("");
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [pending, setPending] = useState(new Set());
  const writes = useRef(new Map());
  const mounted = useRef(false);
  const read = useRef(null);
  const errorVersion = useRef(0);
  const publish = useRef(onGroupsChange);
  useEffect(() => { publish.current = onGroupsChange; }, [onGroupsChange]);

  // Only the newest snapshot can publish. A refresh must also preserve any
  // failure from another group reported while the request was in flight.
  const loadGroups = useCallback(async () => {
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    const { signal } = controller;
    const startedErrorVersion = errorVersion.current;
    try {
      const data = await withPanelError(() => api.get("/api/connection-groups", { ...strictJson, signal }));
      if (signal.aborted) return;
      if (!Array.isArray(data?.groups)) throw new Error("Unable to load connection groups");
      for (const [key, state] of writes.current) {
        if (state === "refresh") writes.current.delete(key);
      }
      setPending(new Set(writes.current.keys()));
      setReadError("");
      if (errorVersion.current === startedErrorVersion) setError("");
      setLocalGroups(data.groups);
      publish.current?.(data.groups);
    } catch (err) {
      if (!signal.aborted) setReadError(err.message);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  if (wasControlled !== controlled) {
    setWasControlled(controlled);
    setLoading(!controlled);
    setReadError("");
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      read.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (controlled) return;
    loadGroups();
    const initial = read.current;
    return () => initial.abort();
  }, [controlled, loadGroups]);

  // Membership writes replace the entire list. Lock that group through the
  // refresh, while allowing unrelated groups to save independently.
  const mutate = async (key, request, onSuccess) => {
    if (writes.current.has(key)) return;
    writes.current.set(key, "saving");
    setPending(new Set(writes.current.keys()));
    try {
      await withPanelError(request);
      if (!mounted.current) return;
      writes.current.set(key, "refresh");
      onSuccess?.();
      await loadGroups();
    } catch (err) {
      errorVersion.current += 1;
      setError(err.message);
      writes.current.delete(key);
      setPending(new Set(writes.current.keys()));
    }
  };

  const connectionOptions = useMemo(
    () => connections.map((c) => ({ value: c.id, label: connectionLabel(c) })),
    [connections]
  );
  const labelForId = (id) => connectionOptions.find((o) => o.value === id)?.label || id;

  const saveMembership = (group, connectionIds) => mutate(group.id,
    () => api.put(`/api/connection-groups/${group.id}`, { connectionIds }, strictJson));

  const handleCreate = (name) => mutate(null,
    () => api.post("/api/connection-groups", { name }, strictJson),
    () => {
      setCreatePromptOpen(false);
      setExpanded(true);
      setPage(1);
    });

  const handleDelete = () => mutate(groupPendingDelete.id,
    () => api.del(`/api/connection-groups/${groupPendingDelete.id}`, strictJson),
    () => setGroupPendingDelete(null));

  const locked = (id) => pending.has(id) || !!readError;
  const pageCount = rowsPerPage === "all" ? 1 : Math.max(1, Math.ceil(groups.length / rowsPerPage));
  const currentPage = Math.min(page, pageCount);
  const visibleGroups =
    rowsPerPage === "all"
      ? groups
      : groups.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  const columns = [
    {
      key: "name",
      label: "Group",
      render: (g) => (
        <div>
          <strong className="text-dd-text">{g.name}</strong>
          {g.description ? <p className="text-xs text-dd-muted">{g.description}</p> : null}
        </div>
      ),
    },
    {
      key: "members",
      label: "Connections",
      render: (g) => (
        <div className="flex flex-wrap gap-1">
          {g.connectionIds.length === 0 ? (
            <span className="text-xs text-dd-subtle">No members</span>
          ) : (
            g.connectionIds.map((id) => (
              <Chip
                key={id}
                size="sm"
                label={labelForId(id)}
                onRemove={locked(g.id) ? undefined : () => saveMembership(g, g.connectionIds.filter((x) => x !== id))}
              />
            ))
          )}
        </div>
      ),
    },
    {
      key: "actions",
      label: "",
      align: "right",
      render: (g) => (
        <div className="flex justify-end gap-1.5">
          <Button disabled={locked(g.id)} size="sm" variant="secondary" onClick={() => setAssigningGroupId(g.id)}>
            Assign
          </Button>
          <Button disabled={locked(g.id)} size="sm" variant="danger" onClick={() => { setError(""); setGroupPendingDelete(g); }}>
            Delete
          </Button>
        </div>
      ),
    },
  ];

  const assigningGroup = groups.find((g) => g.id === assigningGroupId) || null;
  const unassignedOptions = assigningGroup
    ? connectionOptions.filter((o) => !assigningGroup.connectionIds.includes(o.value))
    : [];

  const feedback = error ? <span role="alert" className="block text-xs text-dd-danger">{error}</span> : null;

  return (
    <section className="flex flex-col gap-2 border-t border-dd-border pt-2">
      <div className="flex items-center justify-between gap-1">
        <h2 className="text-sm font-semibold text-dd-text">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
            className="flex min-h-dd-control-sm items-center gap-1 rounded-dd focus-visible:shadow-dd-focus"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-base">
              {expanded ? "expand_more" : "chevron_right"}
            </span>
            Connection groups
            <span className="text-xs font-normal text-dd-muted">{groups.length}</span>
          </button>
        </h2>
        <Button size="sm" variant="ghost" icon="add" disabled={locked(null) || (loading && !groups.length)}
          onClick={() => { setError(""); setCreatePromptOpen(true); }}>
          Create group
        </Button>
      </div>

      {!createPromptOpen && !groupPendingDelete && feedback}
      {readError && (
        <div className="flex items-center gap-2">
          <span role="alert" className="text-xs text-dd-danger">{readError}</span>
          <Button variant="ghost" size="sm" loading={loading} onClick={() => { setLoading(true); loadGroups(); }}>Retry</Button>
        </div>
      )}

      {expanded && !groups.length && !readError && (
        <p className="text-xs text-dd-muted">{loading ? "Loading groups…" : "No connection groups yet"}</p>
      )}
      {expanded && groups.length > 0 && (
        <DataTable
          columns={columns}
          rows={visibleGroups}
          keyFn={(g) => g.id}
          density="compact"
          pagination={groups.length > 10 && {
            page: currentPage,
            pageCount,
            total: groups.length,
            onPage: setPage,
            rowsPerPage,
            onRowsPerPageChange: (value) => {
              setRowsPerPage(value);
              setPage(1);
            },
          }}
        />
      )}

      {expanded && assigningGroup ? (
        <div className="rounded-dd border border-dd-border bg-dd-surface p-3">
          <p className="mb-2 text-xs font-medium text-dd-muted">
            Assign a connection to &ldquo;{assigningGroup.name}&rdquo;
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select
              aria-label={`Assign connection to ${assigningGroup.name}`}
              options={unassignedOptions}
              value=""
              onChange={async (id) => {
                await saveMembership(assigningGroup, [...assigningGroup.connectionIds, id]);
              }}
              placeholder={unassignedOptions.length ? "Select a connection" : "All connections assigned"}
              disabled={locked(assigningGroup.id) || unassignedOptions.length === 0}
            />
            <Button variant="ghost" onClick={() => setAssigningGroupId("")}>
              Close
            </Button>
          </div>
        </div>
      ) : null}

      <PromptDialog
        open={createPromptOpen}
        title="Create connection group"
        label={<>Group name{feedback}</>}
        placeholder="Production accounts"
        submitLabel={pending.has(null) ? "Creating…" : "Create"}
        onCancel={() => { if (!pending.has(null)) setCreatePromptOpen(false); }}
        onSubmit={handleCreate}
      />

      <ConfirmDialog
        open={!!groupPendingDelete}
        title="Delete connection group"
        pending={!!groupPendingDelete && pending.has(groupPendingDelete.id)}
        message={<>{`Delete "${groupPendingDelete?.name}"? Its connections stay active and simply become ungrouped.`}{feedback}</>}
        confirmLabel="Delete"
        onCancel={() => setGroupPendingDelete(null)}
        onConfirm={handleDelete}
      />
    </section>
  );
}
