// /api/providers/uc/*: the UC (uncensored.com) consumer sign-in flow,
// simulated locally for the public demo.
//
// The real flow (docs/providers/uc.md) mails a six-digit code, verifies it
// against uncensored.com and mints a session token. The public demo has no
// mailbox and no upstream account, so every step is synthesized here: no
// request leaves the browser, no pasted credential is stored, and the answer
// shapes and result kinds are the server's own, so the dashboard renders the
// same message and status it renders against a self-hosted host.
//
//   POST /api/providers/uc/signin/start    { email, consent }  -> { flowId, state, expiresAt, attemptsLeft }
//   POST /api/providers/uc/signin/verify   { flowId, code }    -> { connectionId }
//   POST /api/providers/uc/signin/cancel   { flowId }          -> { cancelled: true }
//   POST /api/providers/uc/cookies/import  { consent, fields } -> { connectionId }
//
// The dashboard panel probes the flow by cancelling a flow id that does not
// exist and renders itself only when the answer is `unknown_flow`, so the
// demo answers exactly that for a flow it never started.
//
// The demo has no upstream to reject a well-formed code, so every six-digit
// code verifies. A code that is not six digits is refused with the server's
// own `invalid_input` kind, and a malformed paste is refused with
// `invalid_credential`, exactly as the server refuses it.
import { reply } from "../../http.js";
import { isRecord, isString } from "@/shared/utils/typeChecks";
import {
  UC_CREDENTIAL_FIELDS,
  UC_FLOW_TTL_MS,
  UC_MAX_PENDING_FLOWS,
  UC_MAX_VERIFY_ATTEMPTS,
  UC_SIGNIN_HTTP_STATUS,
  UC_SIGNIN_MESSAGES,
} from "open-sse/services/providerParity/native-uc-signin/config.js";
import { CONNECTIONS, createConnection, providerName } from "./shared.js";

const PROVIDER_ID = "uc";
// The server's own patterns for these inputs (native-uc-signin/signin.js).
const EMAIL_PATTERN = /^[^\s@"<>()[\]\\,;:]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const CODE_PATTERN = /^\d{6}$/;
const FLOW_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Pending demo sign-ins. Page-session state only, like the server's flow map. */
let flows = new Map();

function remember(flow) {
  flows = new Map([...flows, [flow.flowId, flow]]);
  return flow;
}

function forget(flowId) {
  flows = new Map([...flows].filter(([key]) => key !== flowId));
}

function flowFor(flowId) {
  const id = isString(flowId) ? flowId : "";
  return FLOW_ID_PATTERN.test(id) ? flows.get(id) ?? null : null;
}

function newFlowId() {
  return globalThis.crypto?.randomUUID?.() || `00000000-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padStart(12, "0")}`;
}

/**
 * The server's own answer for a result kind: the fixed message, the kind and
 * the fixed status. No email, code, cookie or identifier is ever echoed.
 */
function failure(kind, extra = {}) {
  const body = { error: UC_SIGNIN_MESSAGES[kind] ?? UC_SIGNIN_MESSAGES.upstream, kind };
  return reply({ ...body, ...extra }, { status: UC_SIGNIN_HTTP_STATUS[kind] ?? 502 });
}

/** First non-empty string among a credential field's aliases. */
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

/**
 * Stable demo account slot for the identity the operator supplied. The value
 * itself is never stored: only this derived id is, so a second sign-in of the
 * same account replaces that account's connection, like the server does.
 */
function accountSlot(identifier) {
  const hash = [...String(identifier)].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 1000003, 7);
  return `uc-demo-${hash.toString(36)}`;
}

/**
 * The metadata written on the demo connection. Every credential value is a
 * synthetic placeholder, so the pasted cookie, session id and jar never reach
 * the demo store or the localStorage mirror of it.
 */
function demoMetadata({ slot, source }) {
  const clientCookie = `demo-uc-client-cookie-${slot}`;
  return {
    [UC_CREDENTIAL_FIELDS.clientCookie[0]]: clientCookie,
    [UC_CREDENTIAL_FIELDS.sid[0]]: `demo-uc-sid-${slot}`,
    [UC_CREDENTIAL_FIELDS.uid[0]]: slot,
    [UC_CREDENTIAL_FIELDS.cookies[0]]: { __client: clientCookie },
    ucAuthSource: source,
    ucSignedInAt: new Date().toISOString(),
  };
}

/** Create the account's connection, or replace the credential of the one it has. */
function saveConnection(store, { slot, source }) {
  const metadata = demoMetadata({ slot, source });
  const uid = UC_CREDENTIAL_FIELDS.uid[0];
  const existing = store.list(CONNECTIONS).find((row) => row.provider === PROVIDER_ID && row.providerSpecificData?.[uid] === slot);
  if (existing) {
    return store.patch(CONNECTIONS, existing.id, {
      providerSpecificData: { ...(existing.providerSpecificData || {}), ...metadata },
      testStatus: "active",
      isActive: true,
      updatedAt: new Date().toISOString(),
    });
  }
  return createConnection(store, {
    provider: PROVIDER_ID,
    authType: "cookie",
    name: `${providerName(PROVIDER_ID)} ${slot.slice(0, 8)}`,
    email: null,
    providerSpecificData: metadata,
  });
}

export default function registerUcSignIn(router, { store }) {
  router.post("/api/providers/uc/signin/start", ({ body }) => {
    const input = isRecord(body) ? body : {};
    if (input.consent !== true) return failure("consent_required");
    const email = isString(input.email) ? input.email.trim() : "";
    if (!EMAIL_PATTERN.test(email)) return failure("invalid_input");
    if (flows.size >= UC_MAX_PENDING_FLOWS) return failure("capacity");
    const flow = remember({
      flowId: newFlowId(),
      slot: accountSlot(email),
      expiresAt: Date.now() + UC_FLOW_TTL_MS,
      attemptsLeft: UC_MAX_VERIFY_ATTEMPTS,
    });
    return {
      flowId: flow.flowId,
      state: "code_sent",
      expiresAt: flow.expiresAt,
      attemptsLeft: flow.attemptsLeft,
    };
  });

  router.post("/api/providers/uc/signin/verify", ({ body }) => {
    const input = isRecord(body) ? body : {};
    const flow = flowFor(input.flowId);
    if (!flow) return failure("unknown_flow");
    if (Date.now() >= flow.expiresAt) {
      forget(flow.flowId);
      return failure("expired");
    }
    const code = isString(input.code) ? input.code.trim() : "";
    // A malformed code never reaches the upstream, so it costs no attempt.
    if (!CODE_PATTERN.test(code)) return failure("invalid_input", { attemptsLeft: flow.attemptsLeft });
    forget(flow.flowId);
    const connection = saveConnection(store, { slot: flow.slot, source: "email-code" });
    return { connectionId: connection.id };
  });

  router.post("/api/providers/uc/signin/cancel", ({ body }) => {
    const input = isRecord(body) ? body : {};
    const flow = flowFor(input.flowId);
    if (!flow) return failure("unknown_flow");
    forget(flow.flowId);
    return { cancelled: true };
  });

  router.post("/api/providers/uc/cookies/import", ({ body }) => {
    const input = isRecord(body) ? body : {};
    if (input.consent !== true) return failure("consent_required");
    const fields = isRecord(input.fields) ? input.fields : null;
    if (!fields) return failure("invalid_credential");
    const clientCookie = firstString(fields, UC_CREDENTIAL_FIELDS.clientCookie);
    const sid = firstString(fields, UC_CREDENTIAL_FIELDS.sid);
    const uid = firstString(fields, UC_CREDENTIAL_FIELDS.uid);
    if (!clientCookie || !sid || !uid) return failure("invalid_credential");
    const connection = saveConnection(store, { slot: accountSlot(uid), source: "cookie-import" });
    return { connectionId: connection.id };
  });
}
