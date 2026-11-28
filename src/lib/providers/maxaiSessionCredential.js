/**
 * MaxAI session credential for the dashboard connection model (#2034).
 *
 * Source: OmniRoute (MIT, Copyright (c) 2026 Cheaper Inference) at
 * 4265bb2ad5477450a07d3a43ea33a62c6c874878 / b15b2ee6ac0f57af254be4a3cc60ba8a6cc9a523,
 * `open-sse/executors/maxai/credentials.ts` (blob 3f12d55999a98d291cd975010135da75271d09b0) and
 * `src/app/api/providers/[id]/login/route.ts` (blob 783aea4a0c9fc8a13e8a7bdb5f393dd56563f2e8):
 * a session is one access token, device ID and user ID, with an optional refresh token, and the
 * login route keeps the access token as the connection credential. Parsing is the staged helper
 * `normalizeMaxaiSession` (open-sse/services/providerParity/native-maxai-session), used read-only.
 *
 * Storage, with no new column and no new secret under providerSpecificData:
 * - `apiKey` and `accessToken`: the access token (both encrypted columns);
 * - `refreshToken`: the existing encrypted top-level column, only when the session carries one;
 * - `expiresAt`: the access JWT's own `exp`, or null when the token states none;
 * - `providerSpecificData.deviceId` / `userId`: the identifiers the request signature binds.
 * Every legacy tuple field the row still holds (`maxai*` family, a plain-family access or refresh
 * token) is set to null in the same write, so no member of an older session survives.
 */
import { normalizeMaxaiSession } from "open-sse/services/providerParity/native-maxai-session/index.js";
import { updateProviderConnection } from "@/lib/localDb";
import { isRecord, isString } from "@/shared/utils/typeChecks";

export const MAXAI_PROVIDER = "maxai";
/** Session members a caller may never supply beside the pasted object. */
const TUPLE_KEYS = Object.freeze([
  "accessToken", "refreshToken", "deviceId", "userId", "access_token", "refresh_token", "device_id", "user_id",
  "maxaiAccessToken", "maxaiRefreshToken", "maxaiDeviceId", "maxaiUserId", "cookie",
]);
/** Legacy tuple members nulled by a session write when the row holds them. */
const STALE_PSD_KEYS = Object.freeze(["maxaiAccessToken", "maxaiRefreshToken", "maxaiDeviceId", "maxaiUserId", "accessToken", "refreshToken"]);
/** Proxy selection a renewal is bound to. */
const PROXY_KEYS = Object.freeze(["proxyPoolId", "connectionProxyEnabled", "connectionProxyUrl", "connectionNoProxy", "oauthProxy", "vercelRelayUrl", "strictProxy", "disableEnvProxy"]);

const INVALID = "MaxAI session must be one complete JSON object with accessToken, deviceId and userId (refreshToken optional) from the same account";

/** True when the pasted credential is an object, the only shape the session path accepts. */
export function isMaxaiSessionInput(value) {
  return isString(value) && value.trim().startsWith("{");
}

const same = (left, right) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
const isoFromEpoch = (seconds) => (Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null);

/**
 * Connection fields for a pasted session. `existing` is the row an Edit replaces, if any.
 * @returns {{ ok: true, fields: { apiKey: string, accessToken: string, refreshToken?: string, expiresAt: string | null }, providerSpecificData: Record<string, unknown> }
 *   | { ok: false, error: string }}
 */
export function maxaiSessionCredential(input, { providerSpecificData = null, existing = null } = {}) {
  // The session object is the only source of its members; a second copy beside it is refused.
  // An Edit dialog echoing the row's own stored identifiers back is not a second copy.
  const echoed = isRecord(existing?.providerSpecificData) ? existing.providerSpecificData : {};
  if (isRecord(providerSpecificData) && TUPLE_KEYS.some((key) => Object.hasOwn(providerSpecificData, key) && !(Object.hasOwn(echoed, key) && same(providerSpecificData[key], echoed[key])))) {
    return { ok: false, error: "Session fields belong in the pasted MaxAI session object only" };
  }
  const session = normalizeMaxaiSession(input);
  if (!session.ok) return { ok: false, error: INVALID };
  // The refresh-token column cannot be cleared by a patch, so an older account's refresh token
  // would otherwise stay beside the new access token.
  if (existing?.refreshToken && session.refreshToken === undefined) {
    return { ok: false, error: "This connection holds a refresh token; paste a session that includes its refreshToken, or delete and re-add the connection" };
  }
  const fields = { apiKey: session.accessToken, accessToken: session.accessToken, expiresAt: isoFromEpoch(session.expiresAt) };
  if (session.refreshToken !== undefined) fields.refreshToken = session.refreshToken;
  const stored = isRecord(existing?.providerSpecificData) ? existing.providerSpecificData : {};
  const psd = Object.fromEntries(STALE_PSD_KEYS.filter((key) => Object.hasOwn(stored, key) && stored[key] !== null).map((key) => [key, null]));
  psd.deviceId = session.deviceId;
  psd.userId = session.userId;
  return { ok: true, fields, providerSpecificData: psd };
}

/**
 * True while `stored` is still the row a renewal was started for: same provider and account
 * tuple, same refresh token, same pasted credential, same proxy selection, still enabled.
 */
function stillSelected(stored, selected, previous) {
  const psd = isRecord(stored?.providerSpecificData) ? stored.providerSpecificData : {};
  const was = isRecord(selected?.providerSpecificData) ? selected.providerSpecificData : {};
  return stored?.id === selected.id && stored.provider === MAXAI_PROVIDER && stored.isActive !== false &&
    stored.accessToken === previous.accessToken && stored.refreshToken === previous.refreshToken &&
    same(stored.apiKey, selected.apiKey) && psd.deviceId === previous.deviceId && psd.userId === previous.userId &&
    STALE_PSD_KEYS.slice(0, 4).every((key) => psd[key] == null) &&
    PROXY_KEYS.every((key) => same(psd[key], was[key]));
}

/**
 * Persist a renewed access token for the selected connection, once, under the repository write
 * lock. A reconnect, a deletion, a disable or a proxy change since the request selected the row
 * makes the write a no-op, and the caller must not use the renewed token.
 * @param {object} selected the decrypted row the request selected
 * @param {{ accessToken: string, refreshToken: string, deviceId: string, userId: string }} previous
 * @param {{ accessToken: string, refreshToken: string, deviceId: string, userId: string, expiresAt?: number }} renewed
 * @returns {Promise<boolean>} true only when the renewed tuple was written
 */
export async function persistRenewedMaxaiSession(selected, previous, renewed) {
  if (!selected?.id || selected.provider !== MAXAI_PROVIDER || !isRecord(previous) || !isRecord(renewed)) return false;
  // Renewal replaces the access token only; any other member changing is another account.
  if (renewed.deviceId !== previous.deviceId || renewed.userId !== previous.userId || renewed.refreshToken !== previous.refreshToken) return false;
  if (!isString(renewed.accessToken) || !renewed.accessToken) return false;
  const patch = { accessToken: renewed.accessToken, expiresAt: isoFromEpoch(renewed.expiresAt) };
  // A session-imported row keeps the access token as its credential too.
  if (selected.apiKey === previous.accessToken) patch.apiKey = renewed.accessToken;
  try {
    const result = await updateProviderConnection(selected.id, patch, {
      returnCommitResult: true,
      shouldCommitConnection: (stored) => stillSelected(stored, selected, previous),
    });
    return result?.applied === true;
  } catch (error) {
    console.error("MaxAI session renewal was not saved", error?.code || "unknown");
    return false;
  }
}
