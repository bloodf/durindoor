// Durable audit trail for operator webhook CRUD (#2697).
//
// Contract:
//   - Atomic: the record is written with a plain synchronous
//     `INSERT INTO kv(scope, key, value)` inside the SAME settings transaction
//     that mutates `operatorWebhooks`. The caller resolves the DB adapter
//     before `updateSettings` starts, so nothing awaits inside the callback.
//     If the INSERT throws (including a key collision: there is no UPSERT),
//     the transaction rolls back the webhook mutation too and the caller
//     reports a generic failure. Audit and mutation never diverge.
//   - Scope: only successful operator create/update/delete. Delivery
//     bookkeeping (history, failure streaks, auto-disable), no-op updates,
//     validation errors, unauthorized callers, the destination cap and
//     missing ids write nothing.
//   - Privacy: a record holds a random id, a fixed action, the opaque webhook
//     id, an ISO timestamp, the actor and, for updates, the NAMES of the
//     changed fields. Never the URL, name, events, values, signing secret,
//     request body, cookies, tokens or error payloads.
//   - Actor: supplied by the route only after its existing authorization
//     check passed. It is never read from the request body or headers.
//
// Accepted limits: the records live in the private `kv` scope below with no
// audit UI and no automatic retention, so the scope grows without bound. The
// existing DB export/import/wipe paths treat it like any other kv scope.

import crypto from "node:crypto";
import { isString } from "@/shared/utils/typeChecks.js";

export const OPERATOR_WEBHOOK_AUDIT_SCOPE = "operatorWebhookAudit";

/** The only actor a route can attest to: a caller that passed canModifySecurityCriticalSettings. */
export const AUTHENTICATED_OPERATOR_ACTOR = "authenticated-operator";

export const OPERATOR_WEBHOOK_AUDIT_ACTIONS = Object.freeze({
  create: "webhook.create",
  update: "webhook.update",
  delete: "webhook.delete"
});

/**
 * Fields whose NAMES an update record may list. `consecutiveFailures` covers
 * the derived streak reset when an operator re-enables a destination; its
 * value is never recorded.
 */
export const OPERATOR_WEBHOOK_AUDITABLE_FIELDS = Object.freeze(["url", "events", "name", "enabled", "consecutiveFailures"]);
const AUDITABLE_FIELDS = new Set(OPERATOR_WEBHOOK_AUDITABLE_FIELDS);
const ACTIONS = new Set(Object.values(OPERATOR_WEBHOOK_AUDIT_ACTIONS));

/**
 * Append one record through an already-resolved adapter. Synchronous on
 * purpose: call it only inside the settings transaction callback. Throws on
 * any failure so the surrounding transaction rolls back.
 */
export function appendOperatorWebhookAudit(db, { action, webhookId, actor, changedFields }) {
  if (!ACTIONS.has(action)) throw new Error("invalid audit action");
  if (actor !== AUTHENTICATED_OPERATOR_ACTOR) throw new Error("invalid audit actor");
  if (!isString(webhookId) || !webhookId) throw new Error("invalid audit target");
  const record = {
    id: crypto.randomUUID(),
    action,
    webhookId,
    actor,
    at: new Date().toISOString()
  };
  if (action === OPERATOR_WEBHOOK_AUDIT_ACTIONS.update) {
    record.changedFields = [...new Set(changedFields || [])].filter((f) => AUDITABLE_FIELDS.has(f)).sort();
  }
  db.run(`INSERT INTO kv(scope, key, value) VALUES(?, ?, ?)`, [OPERATOR_WEBHOOK_AUDIT_SCOPE, record.id, JSON.stringify(record)]);
  return record;
}
