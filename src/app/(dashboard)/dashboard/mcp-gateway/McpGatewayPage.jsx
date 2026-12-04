"use client";

/**
 * MCP Gateway — Instances.
 *
 * Registering upstream servers and minting the keys that reach them are
 * different jobs on different schedules: instances are configured once and
 * tested repeatedly, while keys are minted per harness and revoked
 * independently. They were one page with two stacked cards, so every key
 * action reloaded the instance list and vice versa. Keys now live at
 * `/dashboard/mcp-gateway/keys`.
 *
 * This page owns only instances. It does not fetch keys at all.
 */

import { useState } from "react";
import Link from "next/link";
import Button from "@/shared/ui/components/Button.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import api from "@/shared/utils/api.js";
import { isString } from "@/shared/utils/typeChecks.js";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
import { InstanceEditModal, InstancesPanel } from "./McpGatewayComponents.jsx";
import { emptyInstance, nowMs, parseMaybeJson, stringifyMaybe, useGatewayCollection } from "./shared.js";

/** The shared client puts `status` and `body` on HTTP failures only, not on transport or parse failures. */
function isHttpFailure(error) {
  return error instanceof Error && Object.hasOwn(error, "status");
}

export default function McpGatewayPage({ openPopup = (url, target) => window.open(url, target) }) {
  const uiV5 = useUiV5();
  const { items: instances, loading, error, reload, notify } = useGatewayCollection("/api/mcp-gateway/instances", "instances");
  const [editing, setEditing] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [testResults, setTestResults] = useState({});

  /**
   * Save, toggle and delete stay on raw fetch. The shared mutation verbs report a literal JSON `null`
   * error body and an unreadable one as the same `null` and take no parse fallback, so they cannot keep
   * the null-body TypeError apart from the fixed label shown for an unreadable body.
   */
  async function saveInstance(form) {
    const isNew = !form.id;
    const res = await fetch(isNew ? "/api/mcp-gateway/instances" : `/api/mcp-gateway/instances/${form.id}`, {
      method: isNew ? "POST" : "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, args: parseMaybeJson(form.args, []), env: parseMaybeJson(form.env, {}), headers: parseMaybeJson(form.headers, {}) }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { notify({ type: "error", message: body.error ?? `save failed (${res.status})` }); return false; }
    notify({ type: "success", message: isNew ? "Instance created" : "Instance updated" }); return true;
  }
  async function toggleInstanceEnabled(id, enabled) {
    const res = await fetch(`/api/mcp-gateway/instances/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }) });
    if (!res.ok) { const body = await res.json().catch(() => ({})); notify({ type: "error", message: body.error ?? `toggle failed (${res.status})` }); return; }
    await reload();
  }
  async function deleteInstance(id) {
    const res = await fetch(`/api/mcp-gateway/instances/${id}`, { method: "DELETE" });
    if (!res.ok) { const body = await res.json().catch(() => ({})); notify({ type: "error", message: body.error ?? "delete failed" }); return; }
    notify({ type: "success", message: "Instance deleted" }); setConfirmDelete(null); await reload();
  }
  /**
   * Authorize stays on raw fetch: a 2xx answer without `url` is labelled with its status, which the
   * shared client does not return on success. The status poll ignores the status, so it uses the client:
   * any JSON body counts, whatever the status, and everything unreadable keeps polling.
   */
  async function connectInstance(id) {
    try {
      const authRes = await fetch(`/api/mcp-gateway/oauth/${id}/authorize`);
      const authBody = await authRes.json().catch(() => ({}));
      if (!authRes.ok || !authBody.url) { notify({ type: "error", message: authBody.error ?? `authorize failed (${authRes.status})` }); return; }
      if (!openPopup(authBody.url, "_blank")) { notify({ type: "error", message: "popup blocked — allow popups for this site" }); return; }
      const startedAt = nowMs();
      const tick = async () => {
        if (nowMs() - startedAt > 300000) { notify({ type: "warning", message: "OAuth flow timed out — check the popup tab" }); return; }
        try {
          const body = await api.get(`/api/mcp-gateway/oauth/${id}/status?state=${encodeURIComponent(authBody.state ?? "")}`, { defaultHeaders: false, strictJson: true, parseEmptyJson: true })
            .catch((error) => { if (isHttpFailure(error)) return error.body; throw error; });
          if (body.status === "complete") { notify({ type: "success", message: "Connected" }); await reload(); return; }
          if (body.status === "error") { notify({ type: "error", message: body.error ?? "OAuth failed" }); await reload(); return; }
        } catch { /* retain polling behavior after transient errors */ }
        setTimeout(tick, 1500);
      };
      setTimeout(tick, 1500);
    } catch (error) { notify({ type: "error", message: error instanceof Error ? error.message : "OAuth error" }); }
  }
  /**
   * A 2xx body is the result as sent, JSON `null` included. An unreadable 2xx body (empty 204/205 too)
   * becomes `{}`, which renders as a failed test rather than as success or as nothing.
   */
  async function testInstance(id) {
    setTestResults((current) => ({ ...current, [id]: { loading: true } }));
    try {
      const body = await api.post(`/api/mcp-gateway/instances/${id}/test`, undefined, { defaultHeaders: false, strictSuccessJson: true, parseEmptyJson: true })
        .catch((error) => { if (error instanceof SyntaxError) return {}; throw error; });
      setTestResults((current) => ({ ...current, [id]: body }));
    } catch (error) {
      if (isHttpFailure(error)) {
        const message = isString(error.body?.error) && error.body.error ? error.body.error : `test failed (HTTP ${error.status})`;
        setTestResults((current) => ({ ...current, [id]: { ok: false, error: message, status: error.status } })); return;
      }
      setTestResults((current) => ({ ...current, [id]: { ok: false, error: error instanceof Error ? error.message : "test failed" } }));
    }
  }

  return <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 text-[13px]">
    <PageHeader className={uiV5 ? "pe-1" : undefined} icon="hub" title="MCP Gateway" subtitle={<span>Register upstream MCP servers. Tools appear as <code className="rounded-dd bg-dd-surface-2 px-1 font-mono text-xs text-dd-text">&lt;slug&gt;__&lt;toolName&gt;</code>.</span>} actions={<><Link href="/dashboard/mcp-gateway/keys" className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-dd border border-dd-border bg-dd-surface-2 px-3.5 text-[13px] font-medium text-dd-text outline-none transition-colors hover:bg-dd-surface-3 focus-visible:shadow-dd-focus"><span aria-hidden="true" className="material-symbols-outlined text-base">vpn_key</span>Gateway keys</Link><Button variant="primary" icon="add" onClick={() => setEditing(emptyInstance())}>New instance</Button></>} />
    <InstancesPanel instances={instances} loading={loading} error={error} onRetry={reload} testResults={testResults} onCreate={() => setEditing(emptyInstance())} onToggle={toggleInstanceEnabled} onTest={testInstance} onConnect={connectInstance} onEdit={(instance) => setEditing({ ...instance, args: stringifyMaybe(instance.args), env: stringifyMaybe(instance.env), headers: stringifyMaybe(instance.headers) })} onDelete={(id) => setConfirmDelete({ kind: "instance", id })} />
    {editing ? <InstanceEditModal initial={editing} onClose={() => setEditing(null)} onSave={async (form) => { if (await saveInstance(form)) { setEditing(null); await reload(); } }} /> : null}
    <ConfirmDialog open={confirmDelete?.kind === "instance"} title="Delete instance?" message="All grants to this instance will also be removed." confirmLabel="Delete instance" onConfirm={() => deleteInstance(confirmDelete.id)} onCancel={() => setConfirmDelete(null)} />
  </main>;
}
