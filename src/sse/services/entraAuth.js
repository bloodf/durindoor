/*
MIT License

Copyright (c) 2026 diegosouzapw

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
/**
 * Gateway admission for Entra ID inference tokens (#1113).
 *
 * Composes the stored settings, the config parser, the token verifier and the
 * durable principal repository. A verified principal is admitted only through
 * its per-person shadow key; the caller receives that key's opaque `entra:`
 * sentinel and never the raw token. Nothing here logs, caches a verdict, or
 * returns a token, claim payload, group id or internal denial code. Only the
 * verifier caches public JWKS material. Every request re-runs the verifier and
 * the repository admission, so a disabled, expired, deleted or drifted shadow
 * or template denies on the next request.
 *
 * Design reference: MIT OmniRoute PR14665, d221a73cb335e4c68899b842837ab41cc737ec85.
 * Local adaptation; the copied license notice above is retained.
 * SPDX-License-Identifier: MIT
 */
import { getEntraSettings } from "@/lib/entra/settings.js";
import { parseEntraConfig } from "@/lib/entra/config.js";
import { verifyEntraAccessToken } from "@/lib/entra/verifyToken.js";
import { isEntraShadowKey } from "@/lib/db/repos/apiKeysRepo.js";
import { resolveEntraPrincipal, revalidateEntraPrincipalKey } from "@/lib/db/repos/entraPrincipalsRepo.js";
import { isNumber, isRecord, isString } from "@/shared/utils/typeChecks.js";

// Compact JWS: three base64url segments. Static DurinDoor keys never contain a dot.
const COMPACT_JWS = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const RESERVED_PREFIX = /^entra:/i;

/** True when a presented credential has the shape of a compact JWT. */
export function isEntraTokenCandidate(value) {
  return isString(value) && COMPACT_JWS.test(value);
}

/**
 * True when a presented credential addresses the reserved Entra shadow
 * namespace. NUL is removed first, because the database bind sanitizer strips
 * it and `en\0tra:...` would otherwise resolve the shadow row. Such a value is
 * never a client credential, whatever the Entra setting is.
 */
export function isReservedEntraCredential(value) {
  return isString(value) && RESERVED_PREFIX.test(value.replaceAll("\0", ""));
}

/**
 * The current Entra inference state: `disabled`, `invalid` or `enabled`.
 * `attempting` is true when JWT-shaped credentials must be handled by this
 * module instead of the legacy placeholder path: an enabled valid config, or
 * a stored config with `enabled: true` that no longer parses. A read failure
 * fails closed as invalid and enabled.
 *
 * @returns {Promise<{state: "disabled"|"invalid"|"enabled", attempting: boolean, config?: object}>}
 */
export async function getEntraInferenceState() {
  let stored;
  try {
    stored = await getEntraSettings();
  } catch {
    return { state: "invalid", attempting: true };
  }
  const parsed = parseEntraConfig(stored);
  if (parsed.state === "enabled") return { state: "enabled", attempting: true, config: parsed.config };
  if (parsed.state === "invalid") return { state: "invalid", attempting: isRecord(stored) && stored.enabled === true };
  return { state: "disabled", attempting: false };
}

/**
 * Admit one presented Entra access token.
 *
 * The tenant, audience, scope, client allowlist and JWKS URL come only from
 * the stored config, never from the token. The request's abort signal bounds
 * verification, and an aborted request is denied before the repository runs.
 * Returns `null` on any denial, including an invalid or disabled config; the
 * reason is deliberately not returned.
 *
 * @param {string} token Raw bearer value. Not retained.
 * @param {{request?: Request, now?: number, entra?: object}} options
 *   `entra` is a state from {@link getEntraInferenceState}; read when omitted.
 * @returns {Promise<null | {apiKeyId: string, key: string, identity: {tid: string, oid: string, clientId: string}}>}
 */
export async function resolveEntraCredential(token, { request = null, now = Date.now(), entra = null } = {}) {
  try {
    if (!isEntraTokenCandidate(token) || !isNumber(now) || !Number.isFinite(now)) return null;
    const state = entra ?? await getEntraInferenceState();
    if (state.state !== "enabled") return null;
    const signal = request?.signal ?? undefined;
    const principal = await verifyEntraAccessToken(token, { config: state.config, signal, now });
    if (signal?.aborted) return null;
    const shadow = await resolveEntraPrincipal(
      { tid: principal.tid, oid: principal.oid, groups: principal.groups },
      { config: state.config, now },
    );
    if (!isRecord(shadow) || !isString(shadow.apiKeyId) || !isEntraShadowKey(shadow.key)) return null;
    return {
      apiKeyId: shadow.apiKeyId,
      key: shadow.key,
      identity: { tid: principal.tid, oid: principal.oid, clientId: principal.clientId },
    };
  } catch {
    return null;
  }
}

/**
 * Re-admit a durable internal row (a batch item) bound to an Entra shadow key.
 *
 * The original token is not read, re-verified, persisted or replayed. Only
 * LOCAL authority is rechecked: Entra must still be enabled with a valid
 * config, and the repository revalidates the binding, tenant, current group
 * mapping of the last verified groups, template, shadow and expiry ceiling.
 * Returns `null` on any denial; the reason is deliberately not returned.
 *
 * @param {string} apiKeyId Shadow apiKeys row id bound to the batch.
 * @param {{now?: number, entra?: object}} options
 *   `entra` is a state from {@link getEntraInferenceState}; read when omitted.
 * @returns {Promise<null | {apiKeyId: string, key: string}>}
 */
export async function revalidateEntraBatchKey(apiKeyId, { now = Date.now(), entra = null } = {}) {
  try {
    if (!isString(apiKeyId) || !isNumber(now) || !Number.isFinite(now)) return null;
    const state = entra ?? await getEntraInferenceState();
    if (state.state !== "enabled") return null;
    const shadow = await revalidateEntraPrincipalKey(apiKeyId, { config: state.config, now });
    if (!isRecord(shadow) || shadow.apiKeyId !== apiKeyId || !isEntraShadowKey(shadow.key)) return null;
    return { apiKeyId: shadow.apiKeyId, key: shadow.key };
  } catch {
    return null;
  }
}
