import { getApiKeyById, getApiKeyByKey, validateApiKey } from "@/lib/localDb";
import { isApiKeyExpired } from "@/shared/utils/apiKeyExpiry";
import { getBillingEpoch } from "@/lib/db/repos/usageRepo.js";
import { getConsistentMachineId } from "@/shared/utils/machineId";
import { timingSafeCompare } from "@/shared/utils/timingSafeCompare";
import { captureRequestBillingEpoch } from "../../utils/requestCorrelation.js";
import { getBatchRequestKeyId, rememberAdmittedRequestKey } from "../../services/batchKeyIdentity.js";
import {
  getEntraInferenceState,
  isEntraTokenCandidate,
  isReservedEntraCredential,
  resolveEntraCredential,
  revalidateEntraBatchKey,
} from "../entraAuth.js";

const CLI_AUTH_SALT = "9r-cli-auth";

export async function hasValidCliToken(request) {
  const supplied = request?.headers?.get?.("x-9r-cli-token");
  if (!supplied) return false;
  const expected = await getConsistentMachineId(CLI_AUTH_SALT);
  return timingSafeCompare(String(supplied), String(expected));
}

/**
 * Extract the first API key credential presented by a request.
 *
 * @param {Request} request
 * @returns {string | null}
 */
export function extractApiKey(request) {
  return extractApiKeyCandidates(request)[0] || null;
}

/**
 * Extract every distinct API key credential presented by one request, in
 * precedence order. Some Anthropic clients send a stale Bearer token beside a
 * valid `x-api-key`, so authentication must check both without trusting any
 * credential from another request.
 *
 * @param {Request} request
 * @returns {string[]}
 */
export function extractApiKeyCandidates(request) {
  if (!request?.headers?.get) return [];
  const candidates = [];
  const add = (value) => {
    if (value && !candidates.includes(value)) candidates.push(value);
  };
  const authHeader = request.headers.get("Authorization");
  if (authHeader?.startsWith("Bearer ")) add(authHeader.slice(7));
  add(request.headers.get("x-api-key"));
  add(request.headers.get("x-goog-api-key"));
  add(new URL(request.url).searchParams.get("key"));
  return candidates;
}

/**
 * Resolve all credentials presented by one request and return the credential
 * that authenticated. Unknown placeholder keys remain allowed only in local
 * mode, after every candidate has been checked for a valid stored identity.
 * auth.billingEpoch is captured before credential reads and remains bound to
 * this Request across retries. Pass it unchanged into every usage event and
 * durable job; completion must never look up the current billing generation.
 *
 * Entra ID inference (#1113, opt-in): a stored static key still wins. When no
 * candidate is a valid stored key and Entra is enabled, every distinct
 * JWT-shaped candidate is tried in order; the first admitted principal
 * authenticates through its per-person shadow key, whose opaque `entra:`
 * sentinel is returned as `apiKey` for downstream policy lookups. The raw
 * token is never returned. If a JWT was presented and none was admitted, or
 * the stored config is enabled but invalid, the request is denied and never
 * falls back to the placeholder path. A presented `entra:` value (also after
 * NUL removal) never authenticates, whatever the setting: an independent
 * valid static key, Entra token or CLI proof beside it still wins, but the
 * sentinel alone is denied even when an API key is optional. A trusted batch
 * row bound to an Entra shadow re-checks that shadow's local authority on
 * every internal row. An operator CLI request never receives a JWT-shaped
 * first credential as `apiKey`, in any Entra state. Otherwise, with Entra
 * disabled, the previous behavior is unchanged.
 *
 * @param {Request} request
 * @param {{ required?: boolean, now?: number }} options
 * @returns {Promise<{apiKey: string | null, auth: { apiKeyId?: string, ok: boolean, billingEpoch: string | null }}>}
 */
export async function resolveClientApiKey(request, { required = false, now = Date.now() } = {}) {
  const billingEpoch = await captureRequestBillingEpoch(request);
  const batchKeyId = getBatchRequestKeyId(request);
  if (batchKeyId) {
    const record = await getApiKeyById(batchKeyId);
    let valid = record?.isActive === true && !isApiKeyExpired(record.expiresAt, now);
    // A batch row admitted through Entra keeps the shadow identity only while
    // Entra stays enabled with a valid config and the shadow's LOCAL authority
    // (binding, tenant, current mapping, template, expiry ceiling) still holds.
    // The original token is never re-verified or replayed.
    if (valid && isReservedEntraCredential(record.key)) {
      const admitted = await revalidateEntraBatchKey(batchKeyId, { now });
      valid = admitted?.apiKeyId === batchKeyId && admitted.key === record.key;
    }
    return { apiKey: valid ? record.key : null, auth: { ok: valid, reason: valid ? null : "invalid", stored: true, apiKeyId: valid ? batchKeyId : undefined, billingEpoch } };
  }
  const presented = extractApiKeyCandidates(request);
  // The `entra:` sentinel (also as a NUL alias) never authenticates. It is
  // dropped from the candidates so an independent valid proof still wins, and
  // its presence alone forbids the placeholder fallback below.
  const reserved = presented.some(isReservedEntraCredential);
  const candidates = presented.filter((value) => !isReservedEntraCredential(value));
  const jwtCandidates = candidates.filter(isEntraTokenCandidate);
  const entra = jwtCandidates.length ? await getEntraInferenceState() : null;
  if (await hasValidCliToken(request)) {
    // Never hand a sentinel or a JWT-shaped value downstream as the operator's
    // credential, whatever the Entra setting. Neither is verified or stored here.
    const first = presented[0];
    const apiKey = isReservedEntraCredential(first) || isEntraTokenCandidate(first) ? null : first || null;
    return { apiKey, auth: { ok: true, reason: null, stored: false, operator: true, billingEpoch } };
  }
  for (const apiKey of candidates) {
    const auth = await evaluateApiKeyCredential(apiKey, { required: true, now });
    if (auth.ok) {
      if (auth.apiKeyId) rememberAdmittedRequestKey(request, auth.apiKeyId);
      return { apiKey, auth: { ...auth, billingEpoch } };
    }
  }
  if (entra?.attempting) {
    if (entra.state === "enabled") {
      for (const token of jwtCandidates) {
        const admitted = await resolveEntraCredential(token, { request, now, entra });
        if (admitted) {
          rememberAdmittedRequestKey(request, admitted.apiKeyId);
          return {
            apiKey: admitted.key,
            auth: { ok: true, reason: null, stored: true, apiKeyId: admitted.apiKeyId, entra: admitted.identity, billingEpoch },
          };
        }
      }
    }
    return { apiKey: null, auth: { ok: false, reason: "invalid", stored: false, billingEpoch } };
  }
  if (reserved) return { apiKey: null, auth: { ok: false, reason: "invalid", stored: false, billingEpoch } };
  const apiKey = candidates[0] || null;
  return { apiKey, auth: { ...await evaluateApiKeyCredential(apiKey, { required, now }), billingEpoch } };
}

/**
 * Validate API key (optional - for local use can skip)
 */
export async function isValidApiKey(apiKey) {
  if (!apiKey) return false;
  return await validateApiKey(apiKey);
}

/**
 * Evaluate a caller credential before any model/provider work.
 *
 * Local mode still permits an unknown placeholder credential for compatibility,
 * but once a credential matches a stored row it must be active and unexpired.
 * This prevents an expired or malformed stored key from becoming a policy/usage
 * identity when global API-key enforcement is disabled.
 */
async function evaluateApiKeyCredential(apiKey, { required, now }) {
  if (!apiKey) {
    return { ok: !required, reason: required ? "missing" : null, stored: false };
  }
  // The Entra shadow sentinel resolves a stored row but is never a credential.
  if (isReservedEntraCredential(apiKey)) return { ok: false, reason: "invalid", stored: false };
  const record = await getApiKeyByKey(apiKey);
  if (!record) {
    return { ok: !required, reason: required ? "invalid" : null, stored: false };
  }

  const valid = record.isActive === true && !isApiKeyExpired(record.expiresAt, now);
  return { ok: valid, reason: valid ? null : "invalid", stored: true, apiKeyId: valid ? record.id : undefined };
}

export async function evaluateApiKeyAuth(apiKey, { required = false, now = Date.now(), request = null } = {}) {
  if (request) return (await resolveClientApiKey(request, { required, now })).auth;
  // Without a Request, this call is admission; callers must retain its result.
  const billingEpoch = await getBillingEpoch();
  return { ...await evaluateApiKeyCredential(apiKey, { required, now }), billingEpoch };
}
