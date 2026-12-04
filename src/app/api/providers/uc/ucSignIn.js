// Dashboard side of the UC (uncensored.com) consumer sign-in flow (#1241).
//
// The four dashboard routes under src/app/api/providers/uc/ share this module
// so that:
//
//   - one sign-in controller and one session controller exist per server
//     process, never one per request (registration.json, controllerLifetime);
//   - every route answers the same dashboard-session gate and the same
//     result-kind -> HTTP status mapping;
//   - a sign-in or import writes the connection row in exactly one place.
//
// The opt-in is the module's own: DURINDOOR_UC_CONSUMER_SIGNIN must be exactly
// "1" and start/import need `consent: true`. Nothing here reaches the network
// before those guards answer; the transport is the global fetch, read per call
// so a test can substitute it.
import {
  UC_CREDENTIAL_FIELDS,
  UC_SIGNIN_HTTP_STATUS,
  UC_SIGNIN_MESSAGES,
  createUcSessionController,
  createUcSignInController,
  importUcCookies,
  isUcConsumerSignInEnabled,
  ucFailure,
} from "open-sse/services/providerParity/native-uc-signin/index.js";
import ucProvider from "open-sse/providers/registry/uc.js";
import { canAccessManagementApi, hasExactRequestOrigin, isOperatorRequest } from "@/dashboardGuard";
import { requireSameOrigin } from "@/lib/auth/requireSameOrigin";
import {
  compareAndSwapProviderSpecificData,
  createProviderConnection,
  getProviderConnections,
  updateProviderConnection,
} from "@/lib/localDb";
import { isNumber, isRecord, isString } from "@/shared/utils/typeChecks";

export const UC_PROVIDER_ID = ucProvider.id;
export const UC_PROVIDER_ALIAS = ucProvider.alias;

/** The module's own failure builder, for a route that answers a kind it produced itself. */
export { ucFailure };

/** A pasted jar, a code and an email are small; anything larger is refused unread. */
const MAX_BODY_BYTES = 64 * 1024;

const [CLIENT_COOKIE_KEY, SID_KEY, UID_KEY] = [UC_CREDENTIAL_FIELDS.clientCookie[0], UC_CREDENTIAL_FIELDS.sid[0], UC_CREDENTIAL_FIELDS.uid[0]];

let signInController = null;
let sessionController = null;

/** The module's injected transport. Resolved per call, so a test stub applies. */
const ucFetch = (...args) => globalThis.fetch(...args);

export const ucSignInController = () => (signInController ??= createUcSignInController({ fetchImpl: ucFetch, env: process.env }));

export const ucSessionController = () => (sessionController ??= createUcSessionController({ fetchImpl: ucFetch, env: process.env }));

export function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Dashboard session gate: a management-scoped application API key never
 * qualifies, so only a dashboard session, the machine-bound CLI token or an
 * open local dashboard reaches the flow. Never used on the public /v1 API.
 */
export async function guardDashboardRequest(request) {
  if (!(await canAccessManagementApi(request)) || !(await isOperatorRequest(request))) {
    return json({ error: "Operator access required" }, 403);
  }
  return requireSameOrigin(request, { isSameOrigin: hasExactRequestOrigin });
}

/** Bounded JSON object body, or the failure answer for it. */
export async function readJsonBody(request) {
  const invalid = () => ({ ok: false, response: failureResponse(ucFailure("invalid_input")) });
  let text;
  try {
    text = await request.text();
  } catch {
    return invalid();
  }
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) return invalid();
  let body = null;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    return invalid();
  }
  return isRecord(body) ? { ok: true, body } : invalid();
}

/**
 * A module result kind -> the dashboard answer the contract names: the fixed
 * message and its status. Nothing else of a result is echoed: no email, code,
 * cookie, token, id or upstream body ever reaches the answer.
 */
export function failureResponse(result) {
  const kind = UC_SIGNIN_MESSAGES[result?.kind] ? result.kind : "upstream";
  const body = { error: UC_SIGNIN_MESSAGES[kind], kind };
  if (isNumber(result?.attemptsLeft)) body.attemptsLeft = result.attemptsLeft;
  return json(body, UC_SIGNIN_HTTP_STATUS[kind] ?? 502);
}

/** The flow is off unless the operator set the variable to exactly "1". */
export function disabledResponse() {
  return failureResponse(ucFailure("disabled"));
}

export const isUcSignInEnabled = () => isUcConsumerSignInEnabled(process.env);

/** Cookie import through the shared transport, with the caller's signal. */
export const runUcCookieImport = (input, { signal } = {}) => importUcCookies(input, { fetchImpl: ucFetch, env: process.env, signal });

function firstString(record, names) {
  for (const name of names) {
    const value = record?.[name];
    if (isString(value)) {
      const trimmed = value.trim().replace(/^"|"$/g, "");
      if (trimmed) return trimmed;
    }
  }
  return null;
}

const rowsFor = async () => (await getProviderConnections({ provider: UC_PROVIDER_ID })).filter((row) => row?.provider === UC_PROVIDER_ID);
const rowForUid = (rows, uid) => rows.find((row) => row?.providerSpecificData?.[UID_KEY] === uid) ?? null;

/** The uid a pasted credential names, or null. Read only to mark a dead session. */
export const uidOfFields = (fields) => (isRecord(fields) ? firstString(fields, UC_CREDENTIAL_FIELDS.uid) : null);

// A new account gets a new row. A name already taken by another account's row
// is refused (save_failed) instead of upserting over that account.
async function createUcConnection(metadata, uid) {
  const created = await createProviderConnection({
    provider: UC_PROVIDER_ID,
    authType: "cookie",
    name: `${ucProvider.display?.name ?? "UC"} ${uid.slice(0, 8)}`,
    isActive: true,
    testStatus: "active",
    providerSpecificData: metadata,
  }, { createOnly: true, requireNewCookieName: true });
  return { ok: true, connectionId: created.id };
}

/**
 * Create or update the `uc` connection of the signed-in account.
 *
 * An account is identified by its uid, never by a caller-supplied connection
 * id: a second account gets its own row, and a new sign-in of a known account
 * replaces that row's credential. The credential keys are swapped as whole
 * values (a deep merge would keep cookies the new session dropped) and the
 * swap is conditional on the stored credential the flow read, so a concurrent
 * sign-in of the same account is refused instead of overwritten.
 */
export async function saveUcConnection(metadata) {
  const uid = isRecord(metadata) ? metadata[UID_KEY] : null;
  if (!isString(uid) || !uid) return ucFailure("malformed", { status: 200 });
  try {
    const existing = rowForUid(await rowsFor(), uid);
    if (!existing) return await createUcConnection(metadata, uid);
    const stored = isRecord(existing.providerSpecificData) ? existing.providerSpecificData : {};
    const swapped = await compareAndSwapProviderSpecificData(existing.id, {
      [CLIENT_COOKIE_KEY]: stored[CLIENT_COOKIE_KEY] ?? null,
      [SID_KEY]: stored[SID_KEY] ?? null,
      [UID_KEY]: stored[UID_KEY] ?? null,
    }, metadata);
    if (!swapped.applied) return ucFailure("busy");
    // The credential is already replaced; this resets the health state a dead
    // session left behind (reauth pin, error, locks) for the new sign-in.
    const updated = await updateProviderConnection(existing.id, {
      providerSpecificData: metadata,
      testStatus: "active",
      isActive: true,
    }, { replacesCredential: true });
    return updated ? { ok: true, connectionId: existing.id } : await createUcConnection(metadata, uid);
  } catch {
    return { ok: false, kind: "save_failed", httpStatus: 500 };
  }
}

/**
 * A rejected session marks the stored connection of that account as needing a
 * new sign-in. A credential saved since the row was read is left alone.
 */
export async function markUcConnectionReauth(fields) {
  const uid = uidOfFields(fields);
  if (!uid) return false;
  try {
    const existing = rowForUid(await rowsFor(), uid);
    if (!existing) return false;
    await updateProviderConnection(existing.id, {
      testStatus: "reauth_required",
      isActive: false,
      errorCode: "REAUTH",
      lastError: UC_SIGNIN_MESSAGES.reauth,
      lastErrorAt: new Date().toISOString(),
      backoffLevel: 0,
    }, { expectedUpdatedAt: existing.updatedAt || null });
    return true;
  } catch {
    return false;
  }
}

/** A storage failure is not a module result kind; it answers a fixed 500. */
export function saveFailedResponse() {
  return json({ error: "UC sign-in could not be saved", kind: "save_failed" }, 500);
}
