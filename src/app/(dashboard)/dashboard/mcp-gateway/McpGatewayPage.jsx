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

const INSTANCES = "/api/mcp-gateway/instances";

/** The shared client puts `status` and `body` on HTTP failures only, not on transport or parse failures. */
function isHttpFailure(error) {
  return error instanceof Error && Object.hasOwn(error, "status");
}

/**
 * A body that cannot be read reads as `{}`, and a body that really is JSON `null` stays `null`.
 * That is the rule the raw fetch had with `res.json().catch(() => ({}))`, and `parseEmptyJson`
 * keeps an empty 204/205 on that same tolerant path instead of answering with a null body.
 */
const BODY_OPTIONS = { parseEmptyJson: true, jsonParseFallback: {} };

/**
 * A mutation that only needs the outcome never reads a success body, so a response that stalls
 * after its headers cannot hold the instance list hostage.
 */
const OUTCOME_OPTIONS = { ...BODY_OPTIONS, skipSuccessBody: true };

/**
 * The message a refusal shows.
 *
 * The read is deliberately unguarded: a refusal whose body is a literal JSON `null` raised a
 * TypeError in the old raw fetch, and that runtime message is what the user saw. A malformed body
 * falls back to `{}` and takes the fixed label, and an empty `error` string stays empty because
 * only a missing message falls back.
 */
function refusalMessage(error, fallback) {
  return error.body.error ?? fallback;
}

export default function McpGatewayPage({ openPopup = (url, target) => window.open(url, target) }) {
  const uiV5 = useUiV5();
  const { items: instances, loading, error, reload, notify } = useGatewayCollection(INSTANCES, "instances");
  const [editing, setEditing] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [testResults, setTestResults] = useState({});

  /**
   * Save, toggle and delete go through the shared JSON client.
   *
   * A refusal arrives as an HTTP error carrying the parsed body and the status, so the server's
   * own message wins and the fixed status label is the fallback. A transport failure carries
   * neither, so it keeps its own network message instead of being dressed up as an HTTP status.
   */
  async function saveInstance(form) {
    const isNew = !form.id;
    const payload = { ...form, args: parseMaybeJson(form.args, []), env: parseMaybeJson(form.env, {}), headers: parseMaybeJson(form.headers, {}) };
    try {
      // The success body is still read, so an unreadable one behaves the way the old fetch did.
      if (isNew) await api.post(INSTANCES, payload, BODY_OPTIONS);
      else await api.put(`${INSTANCES}/${form.id}`, payload, BODY_OPTIONS);
    } catch (error) {
      if (!isHttpFailure(error)) throw error;
      notify({ type: "error", message: refusalMessage(error, `save failed (${error.status})`) });
      return false;
    }
    notify({ type: "success", message: isNew ? "Instance created" : "Instance updated" });
    return true;
  }
  async function toggleInstanceEnabled(id, enabled) {
    try {
      await api.put(`${INSTANCES}/${id}`, { enabled }, OUTCOME_OPTIONS);
    } catch (error) {
      if (!isHttpFailure(error)) throw error;
      notify({ type: "error", message: refusalMessage(error, `toggle failed (${error.status})`) });
      return;
    }
    await reload();
  }
  async function deleteInstance(id) {
    try {
      // A headerless DELETE: the endpoint takes no JSON body, so the request must not claim to
      // send one.
      await api.del(`${INSTANCES}/${id}`, { ...OUTCOME_OPTIONS, defaultHeaders: false });
    } catch (error) {
      if (!isHttpFailure(error)) throw error;
      notify({ type: "error", message: refusalMessage(error, "delete failed") });
      return;
    }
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
