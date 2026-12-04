import { parse as parseJsonc, parseTree } from "jsonc-parser";
import { getBillingEpoch } from "@/lib/db/repos/usageRepo.js";
import { proxyAwareFetch } from "open-sse/utils/proxyFetch.js";
import { resolveCredentialProxyOptions } from "open-sse/services/oauthCredentialManager.js";
import { isBoolean, isNumber, isObject, isRecord, isString } from "../../shared/utils/typeChecks.js";
import { readNativeResourceOwner } from "./nativeResourceOwners.js";

/**
 * MiniMax app-side voice ownership policy (#2814).
 *
 * This module applies the native proxy's voice rules (see
 * `src/sse/handlers/nativeProvider.js`) to app routes such as `/v1/audio/speech`
 * and the dashboard voice catalog. It is a policy over the existing native
 * resource-owner records (`nativeResourceOwners.js`); it never creates, moves or
 * deletes ownership, and it is not a second ownership store.
 *
 * Caller boundaries:
 * - `owner` is the result of `resolveResourceOwner` for the accepted request
 *   principal. It must be `authorized: true` with a non-empty `ownerId`, even
 *   when only system voices (or none) are named. Never build it from request
 *   data, and never treat a connection pin as an owner.
 * - `provider`/`connectionId` are the selected MiniMax credential's account.
 * - `billingEpoch` is the immutable epoch stamped at admission. It is compared
 *   with the current epoch before and after every await; it is never refreshed.
 *   Callers must call `assertMinimaxVoiceEpoch` again immediately before any
 *   billable upstream dispatch, because later awaits can retire the epoch.
 * - Failures throw `MinimaxVoicePolicyError` with a safe `.status` and a fixed
 *   message that never includes credentials, proxy URLs or upstream bodies:
 *   400 invalid reference, 403 forbidden/unknown/stale epoch, 499 aborted,
 *   502 catalog unavailable or malformed, 500 caller misuse.
 */

const MINIMAX_ORIGINS = Object.freeze({
  // Fixed account origins; mirrors the native provider origin table.
  minimax: "https://api.minimax.io",
  "minimax-cn": "https://api.minimax.cn",
});
const GET_VOICE_PATH = "/v1/get_voice";
const MAX_VOICE_REFERENCES = 16;
const MAX_SCAN_DEPTH = 64;
const SYSTEM_CATEGORY = "system_voice";
const STATUS_FIELD = "base_resp";

/** Error with an HTTP-safe `.status`; the message is fixed and secret-free. */
export class MinimaxVoicePolicyError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = "MinimaxVoicePolicyError";
    this.status = status;
    this.code = code;
  }
}

export function isMinimaxVoicePolicyError(error) {
  return error instanceof MinimaxVoicePolicyError;
}

const invalidReference = () => new MinimaxVoicePolicyError(400, "Invalid native voice reference", "invalid_voice_reference");
const forbidden = () => new MinimaxVoicePolicyError(403, "Forbidden", "voice_forbidden");
const unknownOwner = () => new MinimaxVoicePolicyError(403, "Unknown native resource owner", "voice_owner_unknown");
const staleEpoch = () => new MinimaxVoicePolicyError(403, "Stale or missing billing epoch", "billing_epoch_stale");
const aborted = () => new MinimaxVoicePolicyError(499, "Request aborted", "request_aborted");
const catalogUnavailable = () => new MinimaxVoicePolicyError(502, "Native voice catalog unavailable", "voice_catalog_unavailable");
const misuse = () => new MinimaxVoicePolicyError(500, "MiniMax voice policy misconfigured", "voice_policy_misconfigured");

const isVoiceKey = (key) => isString(key) && key.toLowerCase() === "voice_id";

function collectFromTree(node, ids, depth) {
  if (depth > MAX_SCAN_DEPTH) throw invalidReference();
  for (const child of node?.children || []) {
    if (child.type !== "property") { collectFromTree(child, ids, depth + 1); continue; }
    const [key, value] = child.children || [];
    if (isVoiceKey(key?.value)) ids.push(value?.type === "string" ? value.value : null);
    collectFromTree(value, ids, depth + 1);
  }
}

function collectFromValue(value, ids, depth, seen) {
  if (!isObject(value) || value === null) return;
  if (depth > MAX_SCAN_DEPTH || seen.has(value)) throw invalidReference();
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) collectFromValue(item, ids, depth + 1, seen);
  } else {
    for (const [key, item] of Object.entries(value)) {
      if (isVoiceKey(key)) ids.push(isString(item) ? item : null);
      collectFromValue(item, ids, depth + 1, seen);
    }
  }
  seen.delete(value);
}

/**
 * Every `voice_id` at any depth, matched case-insensitively, in document order.
 *
 * A string is scanned as raw JSON with jsonc-parser so duplicate keys (which
 * `JSON.parse` collapses) and escaped key spellings (`"voice_id"`) are all
 * reported. Anything else is scanned as a parsed value, including nested arrays
 * and mixed object/array shapes. Duplicates are preserved. Any non-string or
 * empty reference, invalid JSON, or a cyclic/too-deep value throws 400.
 *
 * @param {string|object|null|undefined} rawJsonOrObject
 * @returns {string[]}
 */
export function collectMinimaxVoiceIds(rawJsonOrObject) {
  const ids = [];
  if (isString(rawJsonOrObject)) {
    const errors = [];
    // Strict JSON first: jsonc-parser alone tolerates comments and trailing commas.
    try { JSON.parse(rawJsonOrObject); } catch { throw invalidReference(); }
    parseJsonc(rawJsonOrObject, errors, { disallowComments: true, allowTrailingComma: false });
    if (errors.length) throw invalidReference();
    collectFromTree(parseTree(rawJsonOrObject), ids, 0);
  } else {
    collectFromValue(rawJsonOrObject, ids, 0, new WeakSet());
  }
  if (ids.some((id) => !isString(id) || !id)) throw invalidReference();
  return ids;
}

function assertOwner(owner) {
  if (!isRecord(owner) || owner.authorized !== true || !isString(owner.ownerId) || !owner.ownerId) throw forbidden();
}

function assertAccount(provider, connectionId) {
  if (!Object.hasOwn(MINIMAX_ORIGINS, provider) || !isString(connectionId) || !connectionId) throw misuse();
}

function assertNotAborted(signal) {
  if (signal?.aborted) throw aborted();
}

/**
 * Fence the supplied admission epoch against the current billing epoch.
 * `billingEpoch` must be present in `options` (a legacy `null` epoch only
 * matches a null current epoch). Aborted signals fail with 499 before and after
 * the epoch read. Call it right before any billable dispatch.
 *
 * @param {{ billingEpoch: string|number|null, signal?: AbortSignal }} options
 */
export async function assertMinimaxVoiceEpoch(options) {
  if (!isRecord(options) || !Object.hasOwn(options, "billingEpoch")) throw staleEpoch();
  const { billingEpoch, signal } = options;
  if (billingEpoch !== null && !isString(billingEpoch) && !isNumber(billingEpoch)) throw staleEpoch();
  assertNotAborted(signal);
  const current = await getBillingEpoch();
  assertNotAborted(signal);
  if (billingEpoch !== (current ?? null)) throw staleEpoch();
}

// A record counts only on the selected provider/account in the admitted epoch.
async function readCurrentOwner({ provider, connectionId, billingEpoch, signal }, voiceId) {
  const record = await readNativeResourceOwner(provider, connectionId, voiceId);
  await assertMinimaxVoiceEpoch({ billingEpoch, signal });
  if (!record?.ownerId) return null;
  if (record.provider !== provider || record.connectionId !== connectionId || record.resourceId !== voiceId) return null;
  if ((record.billingEpoch ?? null) !== billingEpoch) return null;
  return record;
}

const visibleTo = (owner, record) => owner.allowAllOwners === true || record.ownerId === owner.ownerId;

/** Bearer secret for the fixed catalog read; the credential is never echoed. */
function credentialSecret(credentials) {
  const secret = credentials?.apiKey || credentials?.accessToken;
  if (!isString(secret) || !secret) throw misuse();
  return secret;
}

/**
 * Read the selected account's system voice IDs from the fixed MiniMax
 * `POST /v1/get_voice` endpoint, through the credential's proxy and the
 * caller's signal. Failures are 502 (or 499 when the signal aborted).
 */
async function fetchSystemVoiceIds({ provider, credentials, signal }) {
  const secret = credentialSecret(credentials);
  const headers = new Headers({ authorization: `Bearer ${secret}`, "content-type": "application/json", "accept-encoding": "identity" });
  let response;
  try {
    response = await proxyAwareFetch(new URL(GET_VOICE_PATH, MINIMAX_ORIGINS[provider]), {
      method: "POST", headers, body: JSON.stringify({ voice_type: "all" }), signal, redirect: "error",
    }, resolveCredentialProxyOptions(credentials));
  } catch {
    assertNotAborted(signal);
    throw catalogUnavailable();
  }
  if (!response?.ok) {
    try { await response?.body?.cancel(); } catch { /* best-effort release */ }
    assertNotAborted(signal);
    throw catalogUnavailable();
  }
  let catalog;
  try { catalog = JSON.parse(await response.text()); } catch {
    assertNotAborted(signal);
    throw catalogUnavailable();
  }
  assertNotAborted(signal);
  if (!isRecord(catalog) || !Array.isArray(catalog[SYSTEM_CATEGORY])) throw catalogUnavailable();
  assertCatalogStatus(catalog);
  return new Set(catalog[SYSTEM_CATEGORY].map((entry) => entry?.voice_id).filter((id) => isString(id) && id));
}

function assertCatalogStatus(catalog) {
  const status = catalog[STATUS_FIELD];
  if (status === undefined || status === null) return;
  if (!isRecord(status)) throw catalogUnavailable();
  const code = status.status_code;
  if (code !== undefined && code !== 0 && code !== "0") throw catalogUnavailable();
}

/**
 * Authorize every `voice_id` a MiniMax TTS request names before any billable
 * dispatch.
 *
 * Recorded voices must belong to the caller (or the operator, via
 * `owner.allowAllOwners`) on this provider/account in the admitted epoch;
 * a foreign record fails 403 before any network call. Unrecorded IDs are
 * accepted only after the fixed `get_voice` catalog, read with the selected
 * credential, proxy and signal, lists them as system voices; otherwise 403.
 * An empty reference list still checks the owner and the epoch.
 *
 * @param {{
 *   provider: "minimax"|"minimax-cn", connectionId: string,
 *   owner: { authorized: boolean, ownerId: string, allowAllOwners?: boolean },
 *   billingEpoch: string|number|null, credentials: object, signal?: AbortSignal,
 *   voiceIds?: string[], body?: string|object,
 * }} options `voiceIds` wins over `body`; `body` is scanned with
 *   `collectMinimaxVoiceIds`.
 * @returns {Promise<{ voiceIds: string[], ownedVoiceIds: string[], systemVoiceIds: string[] }>}
 */
export async function authorizeMinimaxVoices(options) {
  if (!isRecord(options)) throw misuse();
  const { provider, connectionId, owner, billingEpoch, signal } = options;
  assertOwner(owner);
  assertAccount(provider, connectionId);
  let ids;
  if (options.voiceIds !== undefined) {
    if (!Array.isArray(options.voiceIds) || options.voiceIds.some((id) => !isString(id) || !id)) throw invalidReference();
    ids = options.voiceIds;
  } else {
    ids = options.body === undefined ? [] : collectMinimaxVoiceIds(options.body);
  }
  const voiceIds = [...new Set(ids)];
  if (voiceIds.length > MAX_VOICE_REFERENCES) throw invalidReference();
  await assertMinimaxVoiceEpoch({ billingEpoch, signal });

  const ownedVoiceIds = [];
  const unrecorded = [];
  for (const voiceId of voiceIds) {
    const record = await readCurrentOwner({ provider, connectionId, billingEpoch, signal }, voiceId);
    if (!record) unrecorded.push(voiceId);
    else if (!visibleTo(owner, record)) throw forbidden();
    else ownedVoiceIds.push(voiceId);
  }
  if (unrecorded.length) {
    const systemVoices = await fetchSystemVoiceIds({ provider, credentials: options.credentials, signal });
    await assertMinimaxVoiceEpoch({ billingEpoch, signal });
    if (unrecorded.some((voiceId) => !systemVoices.has(voiceId))) throw unknownOwner();
  }
  return { voiceIds, ownedVoiceIds, systemVoiceIds: unrecorded };
}

/**
 * Filter a MiniMax `get_voice` catalog for the caller.
 *
 * `system_voice`, `base_resp` and scalar fields pass through. Every other array
 * category is account-private: an entry is kept only when its `voice_id` has a
 * current-epoch owner record on this provider/account that the caller may see.
 * Malformed entries and unrecognized nested records are dropped. A missing or
 * malformed catalog, or a non-zero `base_resp.status_code`, fails 502.
 *
 * Catalog exception: `allowUnrecordedCatalog: true` also keeps unrecorded
 * private entries, and only when `owner.allowAllOwners` is true (an existing
 * operator/admin principal, e.g. the dashboard). It is ignored for every other
 * owner, so API keys never see unrecorded voices. The default matches the native
 * proxy: even the operator sees recorded voices only.
 *
 * @param {object} catalog Parsed upstream catalog; it is not mutated.
 * @param {{ provider: string, connectionId: string, owner: object,
 *   billingEpoch: string|number|null, signal?: AbortSignal,
 *   allowUnrecordedCatalog?: boolean }} options
 * @returns {Promise<object>} A new, filtered catalog.
 */
export async function filterMinimaxVoiceCatalog(catalog, options) {
  if (!isRecord(options)) throw misuse();
  const { provider, connectionId, owner, billingEpoch, signal } = options;
  assertOwner(owner);
  assertAccount(provider, connectionId);
  await assertMinimaxVoiceEpoch({ billingEpoch, signal });
  if (!isRecord(catalog)) throw catalogUnavailable();
  if (catalog[SYSTEM_CATEGORY] !== undefined && catalog[SYSTEM_CATEGORY] !== null && !Array.isArray(catalog[SYSTEM_CATEGORY])) throw catalogUnavailable();
  assertCatalogStatus(catalog);
  const keepUnrecorded = options.allowUnrecordedCatalog === true && isBoolean(owner.allowAllOwners) && owner.allowAllOwners;

  const decisions = new Map();
  const visible = {};
  for (const [key, value] of Object.entries(catalog)) {
    if (key === SYSTEM_CATEGORY || key === STATUS_FIELD || !isObject(value) || value === null) { visible[key] = value; continue; }
    if (!Array.isArray(value)) continue;
    visible[key] = [];
    for (const entry of value) {
      const voiceId = isRecord(entry) ? entry.voice_id : null;
      if (!isString(voiceId) || !voiceId) continue;
      if (!decisions.has(voiceId)) {
        const record = await readCurrentOwner({ provider, connectionId, billingEpoch, signal }, voiceId);
        decisions.set(voiceId, record ? visibleTo(owner, record) : keepUnrecorded);
      }
      if (decisions.get(voiceId)) visible[key].push(entry);
    }
  }
  await assertMinimaxVoiceEpoch({ billingEpoch, signal });
  return visible;
}
