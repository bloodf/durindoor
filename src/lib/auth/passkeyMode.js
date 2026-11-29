/**
 * Pure passkey policy. Callers pass settings, counts, and flags.
 * This module does not read the environment, the database, SSO, or tunnels.
 *
 * `off` / `on` / `only` match the frozen #5393 modes.
 * `PASSKEY_MODE_OVERRIDE=on|off` can only loosen the stored mode.
 * An empty import or a mode of `only` with no remote credential falls back to `on`.
 * Trusted-local password recovery stays available in `only` and does not bypass SSO.
 * Enrollment still requires a canonical dashboard session when login is disabled.
 */

import { isString } from "../../shared/utils/typeChecks.js";

export const PASSKEY_MODES = ["off", "on", "only"];

const MODE_RANK = { off: 0, on: 1, only: 2 };

export const PASSKEY_SIGN_IN_DISABLED = "Passkey sign-in is disabled";
export const PASSKEY_TUNNEL_BLOCKED = "Dashboard access via tunnel is disabled";
export const PASSKEY_LAST_REMOTE_ERROR = "Cannot remove the last passkey for a domain while \"Passkey only\" is enabled. Change the passkey mode first.";

/**
 * @param {unknown} value
 * @returns {"off" | "on" | "only"}
 */
export function normalizePasskeyMode(value) {
  return PASSKEY_MODES.includes(value) ? value : "off";
}

/**
 * @param {unknown} rpId
 * @returns {boolean}
 */
export function isLocalhostRpId(rpId) {
  const name = String(rpId || "").toLowerCase();
  return name === "localhost" || name.endsWith(".localhost");
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function countOrZero(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

/**
 * Accept only the loosening override values. `only` and any other value are ignored.
 * @param {{ PASSKEY_MODE_OVERRIDE?: unknown } | null | undefined} env
 * @returns {"on" | "off" | null}
 */
export function readPasskeyModeOverride(env) {
  const value = env?.PASSKEY_MODE_OVERRIDE;
  return value === "on" || value === "off" ? value : null;
}

/**
 * Passkey-mode password decision. SSO still denies password login.
 * `only` allows password login only for an explicit trusted-local request.
 * @param {{ effectiveMode?: unknown, trustedLocal?: boolean, ssoEnforced?: boolean }} [input]
 * @returns {boolean}
 */
export function passwordLoginAllowed({ effectiveMode, trustedLocal = false, ssoEnforced = false } = {}) {
  if (ssoEnforced === true) return false;
  if (effectiveMode === "only") return trustedLocal === true;
  return true;
}

/**
 * @param {object} [input]
 * @param {{ passkeyMode?: unknown } | null} [input.settings]
 * @param {unknown} [input.override]
 * @param {boolean} [input.ssoEnforced]
 * @param {number} [input.credentialCount]
 * @param {number} [input.remoteCredentialCount]
 * @param {boolean} [input.trustedLocal]
 */
export function resolvePasskeyLoginState({
  settings,
  override = null,
  ssoEnforced = false,
  credentialCount = 0,
  remoteCredentialCount = 0,
  trustedLocal = false,
} = {}) {
  const mode = normalizePasskeyMode(settings?.passkeyMode);
  const total = countOrZero(credentialCount);
  const remote = countOrZero(remoteCredentialCount);
  let effectiveMode = mode;
  let reason = null;
  const cap = override === "on" || override === "off" ? override : null;

  if (cap && MODE_RANK[cap] < MODE_RANK[effectiveMode]) {
    effectiveMode = cap;
    reason = "override";
  }
  if (effectiveMode !== "off" && ssoEnforced === true) {
    effectiveMode = "off";
    reason = "sso";
  }
  if (effectiveMode === "only" && (total === 0 || remote === 0)) {
    effectiveMode = "on";
    reason = total === 0 ? "empty-import" : "no-remote-passkey";
  }

  const enforcedSso = ssoEnforced === true;
  return {
    mode,
    effectiveMode,
    available: effectiveMode !== "off" && total > 0,
    reason,
    ssoEnforced: enforcedSso,
    passkeyLoginAllowed: effectiveMode !== "off",
    passwordLoginAllowed: passwordLoginAllowed({
      effectiveMode,
      trustedLocal,
      ssoEnforced: enforcedSso,
    }),
  };
}

/**
 * Stored `only` protects the last credential whose RP ID is not localhost.
 * @param {{ mode?: unknown, rpId?: unknown, remoteCredentialCount?: number }} input
 */
export function lastRemoteCredentialRemoval({ mode, rpId, remoteCredentialCount } = {}) {
  if (normalizePasskeyMode(mode) !== "only" || isLocalhostRpId(rpId)) {
    return { allowed: true };
  }
  if (!Number.isSafeInteger(remoteCredentialCount) || remoteCredentialCount <= 1) {
    return { allowed: false, status: 409, error: PASSKEY_LAST_REMOTE_ERROR };
  }
  return { allowed: true };
}

/**
 * Passkey sign-in admission. MFA completion stays with the existing MFA flow.
 * @param {{ effectiveMode?: unknown, tunnelBlocked?: boolean, mfaEnabled?: boolean }} [input]
 */
export function passkeySignInGate({ effectiveMode, tunnelBlocked = false, mfaEnabled = false } = {}) {
  if (effectiveMode === "off" || effectiveMode == null) {
    return { allowed: false, status: 404, error: PASSKEY_SIGN_IN_DISABLED, completeExistingMfa: false };
  }
  if (tunnelBlocked === true) {
    return { allowed: false, status: 403, error: PASSKEY_TUNNEL_BLOCKED, completeExistingMfa: false };
  }
  return { allowed: true, status: 200, completeExistingMfa: mfaEnabled === true };
}

/**
 * Enrollment and credential management require a canonical session and epoch.
 * `requireLogin: false` does not waive this check.
 * @param {{ sessionId?: unknown, sessionEpoch?: unknown } | null | undefined} session
 */
export function requireEnrollmentSession(session) {
  const sessionId = session?.sessionId;
  const sessionEpoch = session?.sessionEpoch;
  if (!isString(sessionId) || sessionId.length < 1 || sessionId.length > 256) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }
  if (!isString(sessionEpoch) || sessionEpoch.length < 1 || sessionEpoch.length > 128) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }
  return { ok: true, sessionId, sessionEpoch };
}
