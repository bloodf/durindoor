"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import api from "@/shared/utils/api";
import { isRecord, isString } from "@/shared/utils/typeChecks.js";
import Modal from "@/shared/ui/components/Modal.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import { getConnectionLabel } from "./utils";
import { formatCreditDate, formatTimeRemaining, getConnectionSecondaryLabel } from "./connectionDisplay";

const typeLabel = (type) => type === "FIVE_HOUR" ? "5-hour window" : "Weekly";
const cardKey = (card) => `${card.type}:${card.recordId}`;
// Reject the entire read before selection if any row is malformed or ambiguous.
// Expired cards remain visible and disabled.
function validInventory(data) {
  if (!Array.isArray(data?.cards) || data.availableCount !== data.cards.length) return false;
  const keys = new Set();
  for (const card of data.cards) {
    if (!isRecord(card) || !["FIVE_HOUR", "WEEK"].includes(card.type) ||
        !(Number.isSafeInteger(card.recordId) || (isString(card.recordId) && card.recordId.trim() && card.recordId.length <= 512)) ||
        !isString(card.expiresAt) || !Number.isFinite(Date.parse(card.expiresAt))) return false;
    keys.add(cardKey(card));
  }
  return keys.size === data.cards.length;
}
const eligible = (card) => ["FIVE_HOUR", "WEEK"].includes(card?.type) && Number.isFinite(Date.parse(card.expiresAt)) && Date.parse(card.expiresAt) > Date.now();
// These fixed local route refusals occur before the consuming provider POST.
// Unknown/malformed envelopes keep the recovery fence, regardless of HTTP status.
const refusalMessages = {
  "400:invalid_body": "Expected a JSON card selection.",
  "400:invalid_card": "Select a valid GLM reset card.",
  "400:unsupported_provider": "Reset cards require international GLM.",
  "400:unsupported_auth": "Unsupported GLM connection authentication.",
  "401:missing_credential": "GLM credential not available.",
  "401:unauthorized": "GLM credential invalid or expired.",
  "403:unauthorized": "Operator authorization required.",
  "403:cross_origin": "Cross-origin request rejected.",
  "403:permission_denied": "GLM reset-card permission denied.",
  "404:not_found": "Connection not found.",
  "404:unavailable": "GLM reset-card inventory unavailable.",
  "409:in_progress": "A reset is already in progress for this connection.",
  "409:unavailable_card": "Selected card is unavailable or expired. Refresh inventory.",
  "429:rate_limited": "GLM reset-card rate limit reached.",
};
const markerKey = (id) => `durindoor:glm-reset-pending:${id}`;
function hasPending(id) {
  try { return window.localStorage.getItem(markerKey(id)) !== null; } catch { return true; }
}

/** One mounted account/session owns every completion. Only explicit confirmation
 * can consume a card. Unfinished attempts survive closing/reopening the modal.
 *
 * Both requests use `strictJson`, so an unreadable body is never taken as data.
 * A redeem is a confirmed refusal only when the rejected `error.status` and
 * `error.body` match a known pre-consumption route envelope. Everything else
 * (transport loss, parse failure, unknown envelope) is uncertain, never retried. */
export default function GlmResetCardsModal({ connection, onClose, onRefresh }) {
  const [inventory, setInventory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [selection, setSelection] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [pending, setPending] = useState(false);
  const [unresolved, setUnresolved] = useState(() => hasPending(connection.id));
  const [checked, setChecked] = useState(false);
  const active = useRef(false);
  const busy = useRef(false);
  const readSequence = useRef(0);
  const accountLabel = [getConnectionLabel(connection), getConnectionSecondaryLabel(connection)].filter(Boolean).join(" · ");
  const endpoint = `/api/usage/${encodeURIComponent(connection.id)}/glm-reset-cards`;

  const load = useCallback(async () => {
    const sequence = ++readSequence.current;
    setLoading(true);
    setSelection(null);
    try {
      const data = await api.get(endpoint, { cache: "no-store", defaultHeaders: false, strictJson: true, skipErrorBody: true });
      if (!validInventory(data)) throw new Error();
      if (active.current && sequence === readSequence.current) {
        setInventory(data);
        return true;
      }
    } catch {
      if (active.current && sequence === readSequence.current) {
        setInventory(null);
        setError("Could not load GLM reset cards. Refresh inventory to try again.");
      }
    } finally {
      if (active.current && sequence === readSequence.current) setLoading(false);
    }
    return false;
  }, [endpoint]);
  useEffect(() => {
    active.current = true;
    // React can replay setup immediately. Only the surviving effect starts a read.
    const sequence = readSequence.current;
    queueMicrotask(() => {
      if (sequence === readSequence.current) void load();
    });
    return () => { active.current = false; readSequence.current += 1; };
  }, [load]);

  const redeem = async () => {
    if (busy.current) return;
    if (unresolved || hasPending(connection.id)) {
      setUnresolved(true);
      setConfirmation(null);
      setError("Check the unfinished reset in the Z.ai dashboard before using another card.");
      return;
    }
    if (!eligible(confirmation)) {
      setConfirmation(null);
      setError("The selected card expired. Refresh inventory and select another card.");
      await load();
      return;
    }
    busy.current = true;
    setPending(true);
    setError(null);
    setNotice(null);
    const card = confirmation;
    try {
      try {
        window.localStorage.setItem(markerKey(connection.id), JSON.stringify({ recordId: card.recordId, type: card.type }));
      } catch {
        setConfirmation(null);
        setError("Could not save recovery information. The card was not used.");
        return;
      }
      setUnresolved(true);
      let success = false;
      let refusal = null;
      try {
        const result = await api.post(`${endpoint}/redeem`, { recordId: card.recordId, type: card.type }, { strictJson: true });
        success = result?.reset === true && result?.uncertain === false;
      } catch (rejection) {
        // Lost or unreadable responses never prove failure or trigger a replay.
        const result = rejection?.body;
        const message = refusalMessages[`${rejection?.status}:${result?.code}`];
        if (result?.reset === false && result?.uncertain === false &&
            message && result.error === message) refusal = message;
      }
      if (success || refusal) {
        try { window.localStorage.removeItem(markerKey(connection.id)); } catch { /* Remain blocked if recovery storage fails. */ }
      }
      // Quota belongs to the captured redeemed account even if its modal closed.
      let refreshFailed = false;
      if (success) {
        try { await onRefresh?.(connection); } catch { refreshFailed = true; }
      }
      if (!active.current) return;
      setConfirmation(null);
      setUnresolved(hasPending(connection.id));
      if (success) {
        setNotice("GLM usage reset successfully.");
        if (refreshFailed) setError("Reset succeeded. Could not refresh quota; refresh quota again.");
      } else if (refusal) {
        setError(refusal);
      } else {
        setError("Reset outcome is unknown. Refresh inventory and check the Z.ai dashboard before using another card.");
      }
      if (active.current) await load();
    } finally {
      busy.current = false;
      if (active.current) setPending(false);
    }
  };
  const close = () => { if (!busy.current) onClose(); };
  const selected = inventory?.cards.find((card) => card.recordId === selection?.recordId && card.type === selection?.type);
  return <>
    <Modal open={!confirmation} onClose={close} title="GLM Reset Cards" subtitle={accountLabel} size="xl" pending={pending}>
      <div className="space-y-3">
        {notice ? <p role="status" className="text-sm text-dd-accent">{notice}</p> : null}
        {error ? <p role="alert" className="rounded-dd border border-dd-danger p-3 text-sm text-dd-danger">{error}</p> : null}
        {unresolved ? <div className="space-y-2 rounded-dd border border-dd-warning p-3 text-sm">
          <p>An unfinished reset may have consumed a card. No reset will be replayed.</p>
          <label className="flex items-center gap-2"><input type="checkbox" checked={checked} disabled={pending} onChange={(event) => setChecked(event.target.checked)} />I checked this card’s status in the Z.ai dashboard</label>
          <Button variant="secondary" size="sm" disabled={!checked || pending || loading || !inventory} onClick={() => {
            try { window.localStorage.removeItem(markerKey(connection.id)); setUnresolved(false); setChecked(false); } catch { setError("Could not clear recovery information."); }
          }}>Resolve checked attempt</Button>
        </div> : null}
        <Button variant="secondary" size="sm" disabled={loading || pending} onClick={() => { setError(null); void load(); }}>Refresh inventory</Button>
        {loading ? <p role="status" aria-busy="true">Loading GLM reset cards…</p> : inventory?.cards.length ? <DataTable ariaLabel="GLM reset cards" framed={false} density="compact" rows={inventory.cards} keyFn={cardKey} columns={[
          { key: "selection", label: "Select", render: (card) => <input type="radio" name="glm-reset-card" aria-label={`Select ${typeLabel(card.type)} card ${card.recordId}`} checked={selected === card} disabled={!eligible(card) || pending || unresolved} onChange={() => setSelection(card)} /> },
          { key: "type", label: "Reset", render: (card) => typeLabel(card.type) },
          { key: "expiresAt", label: "Expires at", render: (card) => formatCreditDate(card.expiresAt) },
          { key: "remaining", label: "Remaining", render: (card) => formatTimeRemaining(card.expiresAt) },
        ]} /> : inventory ? <EmptyState icon="event_busy" title="No reset cards available for this account." description="Refresh inventory after adding a card in Z.ai." /> : null}
        <Button variant="secondary" disabled={!eligible(selected) || loading || pending || unresolved} onClick={() => { if (eligible(selected)) setConfirmation(selected); }}>Use selected card</Button>
      </div>
    </Modal>
    <ConfirmDialog open={Boolean(confirmation)} title="Reset GLM limits?" message={`Use one ${typeLabel(confirmation?.type)} reset card (${confirmation?.recordId ?? ""}) for ${accountLabel}. Expires ${formatCreditDate(confirmation?.expiresAt)}. This cannot be undone.`} confirmLabel="Reset limit" pendingLabel="Resetting…" pending={pending} onCancel={() => { if (!busy.current) setConfirmation(null); }} onConfirm={redeem} />
  </>;
}
