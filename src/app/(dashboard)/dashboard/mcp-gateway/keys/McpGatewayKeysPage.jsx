"use client";

/**
 * MCP Gateway — Keys.
 *
 * Split out of the combined gateway page so minting or revoking a harness key
 * does not reload the instance list, and so a key can be revoked without
 * scrolling past instance configuration.
 *
 * This page fetches instances as well as keys, but never renders them as a
 * section: a key's grants name instances, so `GrantsModal` needs the list to
 * offer checkboxes. That fetch is the modal's dependency, not a second
 * section, and it is what makes the split a real separation rather than two
 * copies of the same page.
 */

import { useState, useRef } from "react";
import Link from "next/link";
import api from "@/shared/utils/api.js";
import Button from "@/shared/ui/components/Button.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
import { CreatedKeyDialog, GrantsModal, KeysPanel, NewKeyDialog } from "../McpGatewayComponents.jsx";
import { useGatewayCollection } from "../shared.js";

export default function McpGatewayKeysPage() {
  const uiV5 = useUiV5();
  const { items: keys, loading, error, reload, notify } = useGatewayCollection("/api/mcp-gateway/keys", "keys");
  // Grants are expressed in terms of instances, so the modal needs the list —
  // but only once the operator opens it. Loading instances on mount would let
  // an unrelated instance-endpoint failure raise an error toast on a page
  // whose own list is fine, and revoking a key must not be blocked or
  // distracted by that.
  const { items: instances, loading: instancesLoading, error: instancesError, reload: loadInstances } = useGatewayCollection("/api/mcp-gateway/instances", "instances", { eager: false });
  const creating = useRef(false);
  const [editingKey, setEditingKey] = useState(null);
  const [createdKey, setCreatedKey] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [keyPromptOpen, setKeyPromptOpen] = useState(false);
  const { copied, copy } = useCopyToClipboard(2000);

  async function createKey(name = null) {
    if (creating.current) return;
    creating.current = true;
    try {
      // Strict success parsing (204/205 included) keeps an unreadable answer
      // apart from JSON null, which still fails on `body.key` as before.
      const body = await api.post("/api/mcp-gateway/keys", { name }, { strictSuccessJson: true, parseEmptyJson: true }).catch((caught) => {
        if (caught?.status !== undefined) {
          // HTTP rejection: a malformed or null error body falls back to the status label.
          caught.message = caught.body?.error || `Request failed (${caught.status}). Retry.`;
          throw caught;
        }
        if (caught?.name === "SyntaxError") throw new Error("The server returned an unreadable response. Retry.");
        throw caught;
      });
      if (!body.key?.key) throw new Error("The created key was not returned. Refresh the list before creating another key.");
      setKeyPromptOpen(false); setCreatedKey(body.key); await reload();
    } finally { creating.current = false; }
  }

  async function revealAndCopyKey(id) {
    // Bare GET (no Content-Type). A malformed body, or an empty 204/205 one,
    // reads as `{}` and so as "reveal failed"; JSON null still fails on `body.key`.
    let body;
    try {
      body = await api.get(`/api/mcp-gateway/keys/${id}/reveal`, { defaultHeaders: false, parseEmptyJson: true, jsonParseFallback: {} });
    } catch (caught) {
      // Transport failures propagate; only an HTTP rejection carries a body to report.
      if (caught?.status === undefined) throw caught;
      notify({ type: "error", message: caught.body.error ?? "reveal failed" }); return;
    }
    if (!body.key) { notify({ type: "error", message: body.error ?? "reveal failed" }); return; }
    copy(body.key, `reveal_${id}`);
  }
  /**
   * Delete and grant saves read the body only on a refusal, and they read it
   * exactly as the raw fetches did: a malformed answer falls back to `{}`,
   * while a literal JSON null stays null — so the unguarded property read
   * below fails on it, instead of an optional chain quietly reporting the
   * fixed label for a body the server did send.
   *
   * `skipSuccessBody` settles a success as soon as the headers arrive, so a
   * success answer whose body never arrives cannot strand the operator behind
   * a spinner. `parseEmptyJson` keeps an empty refusal body readable, and
   * `jsonParseFallback` keeps a malformed one readable as `{}`.
   */
  async function deleteKey(id) {
    try {
      // A headerless DELETE: the endpoint takes no JSON body, so the request
      // must not claim to send one.
      await api.del(`/api/mcp-gateway/keys/${id}`, { defaultHeaders: false, skipSuccessBody: true, parseEmptyJson: true, jsonParseFallback: {} });
    } catch (caught) {
      // Transport failures propagate; only an HTTP refusal carries a body to report.
      if (caught?.status === undefined) throw caught;
      notify({ type: "error", message: caught.body.error ?? "delete failed" }); return;
    }
    notify({ type: "success", message: "Key deleted" }); setConfirmDelete(null); setEditingKey(null); await reload();
  }
  async function saveGrants(keyId, instanceIds) {
    try {
      await api.put(`/api/mcp-gateway/keys/${keyId}`, { grants: instanceIds }, { skipSuccessBody: true, parseEmptyJson: true, jsonParseFallback: {} });
    } catch (caught) {
      // Transport failures propagate; only an HTTP refusal carries a body to report.
      if (caught?.status === undefined) throw caught;
      notify({ type: "error", message: caught.body.error ?? "save failed" }); return false;
    }
    notify({ type: "success", message: "Grants updated" });
    return true;
  }
  // Open the modal first, then fetch: the picker shows its own loading state,
  // and a slow instances endpoint must not stall the click.
  function openGrants(keyId) {
    setEditingKey(keyId);
    loadInstances();
  }

  return <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 text-[13px]">
    <PageHeader className={uiV5 ? "pe-1" : undefined} icon="vpn_key" title="Gateway Keys" subtitle="API keys harnesses use to talk to this gateway. Each key reaches only the instances it is granted." actions={<><Link href="/dashboard/mcp-gateway" className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-dd border border-dd-border bg-dd-surface-2 px-3.5 text-[13px] font-medium text-dd-text outline-none transition-colors hover:bg-dd-surface-3 focus-visible:shadow-dd-focus"><span aria-hidden="true" className="material-symbols-outlined text-base">hub</span>Instances</Link><Button variant="primary" icon="vpn_key" onClick={() => setKeyPromptOpen(true)}>New key</Button></>} />
    <KeysPanel keys={keys} loading={loading} error={error} onRetry={reload} copied={copied} onCreate={() => setKeyPromptOpen(true)} onEdit={openGrants} onReveal={revealAndCopyKey} onDelete={(id) => setConfirmDelete({ kind: "key", id })} />
    {keyPromptOpen ? <NewKeyDialog onClose={() => setKeyPromptOpen(false)} onCreate={createKey} /> : null}
    {editingKey ? <GrantsModal keyId={editingKey} allInstances={instances} instancesLoading={instancesLoading} instancesError={instancesError} onRetryInstances={loadInstances} onClose={() => setEditingKey(null)} onSave={saveGrants} /> : null}
    {createdKey ? <CreatedKeyDialog createdKey={createdKey} copied={copied} copy={copy} onClose={() => setCreatedKey(null)} /> : null}
    <ConfirmDialog open={confirmDelete?.kind === "key"} title="Delete gateway key?" message="Any harness using this key will lose access immediately." confirmLabel="Delete key" onConfirm={() => deleteKey(confirmDelete.id)} onCancel={() => setConfirmDelete(null)} />
  </main>;
}
