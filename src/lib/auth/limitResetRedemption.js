import { compareAndSwapProviderSpecificData, getProviderConnectionById } from "@/lib/localDb";

/**
 * One-at-a-time guard for irreversible provider limit-reset redemptions
 * (Codex reset credits, Claude reset grants) — issue #2817.
 *
 * A redemption is claimed per connection BEFORE any provider spend by an
 * atomic compare-and-swap on providerSpecificData (the shared writer lock in
 * the connections repo), so overlapping requests from any route instance or
 * process see the claim and are refused without a provider call.
 *
 * Stored fields (no credentials, no provider payloads):
 *   limitResetRedemptionState  "pending" | "unknown" | null
 *   limitResetRedemptionId     server attempt id
 *   limitResetRedemptionKind   "codex" | "claude"
 *   limitResetRedemptionAt     ISO time of the claim / of the unknown verdict
 *
 * Outcomes:
 *   - definite (success, known rejection, failure before the provider call):
 *     the claim is released and a later redemption may run.
 *   - ambiguous (transport loss, unparsable body, 5xx, unrecognized 2xx): the
 *     claim becomes "unknown" and blocks every later redemption on that
 *     connection. Neither provider exposes a reconciliation/lookup endpoint we
 *     can rely on, so this state is never cleared by TTL, restart or reload.
 *
 * Recovery limitation: a claim left "pending" by a crash mid-call is
 * indistinguishable from a request still running in another process and is
 * likewise never auto-cleared. An operator who has checked the provider
 * account must clear it explicitly with clearLimitResetRedemption(); no route
 * exposes that, by design.
 */

export const LIMIT_RESET_STATE_FIELD = "limitResetRedemptionState";
export const LIMIT_RESET_ID_FIELD = "limitResetRedemptionId";
const KIND_FIELD = "limitResetRedemptionKind";
const AT_FIELD = "limitResetRedemptionAt";

// Attempts dispatched by this process. Kept on globalThis so a module reload
// (dev HMR, test resetModules) does not forget a live in-process attempt.
const LOCAL_KEY = Symbol.for("durindoor.limitResetRedemption.inFlight");
const localInFlight = globalThis[LOCAL_KEY] || (globalThis[LOCAL_KEY] = new Map());

function cleared() {
  return { [LIMIT_RESET_STATE_FIELD]: null, [LIMIT_RESET_ID_FIELD]: null, [KIND_FIELD]: null, [AT_FIELD]: null };
}

/** Reads the stored redemption record for a connection, or null. */
export function readLimitResetRedemption(connection) {
  const data = connection?.providerSpecificData;
  const state = data?.[LIMIT_RESET_STATE_FIELD] ?? null;
  if (!state) return null;
  return {
    state,
    attemptId: data[LIMIT_RESET_ID_FIELD] ?? null,
    kind: data[KIND_FIELD] ?? null,
    at: data[AT_FIELD] ?? null,
  };
}

/** 409 body for a refused redemption. Never a retryable 5xx. */
export function limitResetConflictResponse(record) {
  if (record?.state === "unknown") {
    return Response.json({
      code: "limit_reset_outcome_unknown",
      reset: false,
      outcome: "unknown",
      message: "A previous reset redemption on this connection has an unknown outcome. It was not retried; verify the provider account before clearing it.",
      attemptId: record.attemptId,
      since: record.at,
    }, { status: 409 });
  }
  return Response.json({
    code: "limit_reset_in_progress",
    reset: false,
    outcome: "in_progress",
    message: "A reset redemption is already in progress for this connection.",
    attemptId: record?.attemptId ?? null,
    since: record?.at ?? null,
  }, { status: 409 });
}

/** Response for an attempt whose provider outcome could not be determined. */
export function limitResetUnknownResponse(attemptId) {
  return Response.json({
    code: "limit_reset_outcome_unknown",
    reset: false,
    outcome: "unknown",
    message: "The provider outcome of this reset redemption is unknown. It will not be retried automatically; verify the provider account before trying again.",
    attemptId,
  }, { status: 409 });
}

/**
 * Claims the connection for one redemption. Returns `{ claimed: true, attemptId }`
 * or `{ claimed: false, record }` when another attempt holds it (in flight or
 * unknown). Throws only on storage errors, before any provider call.
 */
export async function claimLimitResetRedemption(connectionId, kind) {
  const attemptId = crypto.randomUUID();
  const at = new Date().toISOString();
  const outcome = await compareAndSwapProviderSpecificData(
    connectionId,
    { [LIMIT_RESET_STATE_FIELD]: null },
    { [LIMIT_RESET_STATE_FIELD]: "pending", [LIMIT_RESET_ID_FIELD]: attemptId, [KIND_FIELD]: kind, [AT_FIELD]: at },
  );
  if (!outcome.applied) {
    const current = outcome.current || await getProviderConnectionById(connectionId);
    return { claimed: false, record: readLimitResetRedemption(current) || { state: "pending", attemptId: null, at: null } };
  }
  localInFlight.set(connectionId, attemptId);
  return { claimed: true, attemptId };
}

/**
 * Settles a claimed attempt. `definite` releases the claim; `unknown` keeps it
 * blocking as "unknown". A failed settle leaves the claim "pending", which is
 * also blocking — never a silent release.
 */
export async function settleLimitResetRedemption(connectionId, attemptId, verdict) {
  if (localInFlight.get(connectionId) === attemptId) localInFlight.delete(connectionId);
  const expected = { [LIMIT_RESET_STATE_FIELD]: "pending", [LIMIT_RESET_ID_FIELD]: attemptId };
  const next = verdict === "definite"
    ? cleared()
    : { [LIMIT_RESET_STATE_FIELD]: "unknown", [AT_FIELD]: new Date().toISOString() };
  try {
    return (await compareAndSwapProviderSpecificData(connectionId, expected, next)).applied;
  } catch (error) {
    console.warn(`[Limit Reset] could not settle redemption ${attemptId}: ${error?.message || error}`);
    return false;
  }
}

/**
 * Operator-only manual recovery: clears a pending/unknown claim once the
 * provider account has been checked. Requires the exact attempt id and refuses
 * an attempt this process is still running.
 */
export async function clearLimitResetRedemption(connectionId, attemptId) {
  if (!attemptId || localInFlight.get(connectionId) === attemptId) return false;
  const connection = await getProviderConnectionById(connectionId);
  const record = readLimitResetRedemption(connection);
  if (!record || record.attemptId !== attemptId) return false;
  const outcome = await compareAndSwapProviderSpecificData(
    connectionId,
    { [LIMIT_RESET_STATE_FIELD]: record.state, [LIMIT_RESET_ID_FIELD]: attemptId },
    cleared(),
  );
  return outcome.applied;
}
