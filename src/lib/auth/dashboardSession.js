import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DATA_DIR } from "@/lib/dataDir";
import { getSettings, getSettingsSync, updateSettings } from "@/lib/localDb";
import { isString } from "../../shared/utils/typeChecks.js";
import { timingSafeCompare } from "../../shared/utils/timingSafeCompare.js";

export const DEFAULT_PASSWORD = "123456";

/** Basename of the legacy on-disk JWT secret under DATA_DIR. */
export const JWT_SECRET_FILE_BASENAME = "jwt-secret";

/**
 * Lifetime of a dashboard session, in seconds.
 *
 * Single source of truth for both the signed JWT `exp` claim and the cookie's
 * `Max-Age`. Without `maxAge` the cookie is a session cookie: the browser keeps
 * it for the whole browser lifetime, so a token that expired hours ago is still
 * replayed on every request until the browser is closed.
 */
export const SESSION_MAX_AGE_SEC = 24 * 60 * 60;

/**
 * Short-lived cookie/token issued between "first factor accepted" and "MFA
 * satisfied" (decolua/9router#4144). Its `scope` claim keeps it from ever
 * being read back as a real session, even if it were replayed under the
 * `auth_token` cookie name.
 */
export const MFA_PENDING_COOKIE = "mfa_pending";
const MFA_PENDING_MAX_AGE_SEC = 5 * 60;
const MFA_PENDING_SCOPE = "mfa_pending";

/**
 * Example INITIAL_PASSWORD values printed in .env.example, the README, docs/
 * and the upstream 9router docs (decolua/9router#4289). Copied verbatim they
 * are as public as DEFAULT_PASSWORD, so they get the same treatment: no remote
 * session until the password is changed, and never accepted as a new password.
 * Compared case-insensitively after trimming.
 * tests/unit/auth-placeholder-initial-password.test.js fails if a doc adds a
 * literal example that is missing here.
 *
 * "<your password>" is the literal the Kubernetes example and docs used to
 * publish (issue #2813). The template no longer ships it, but an install that
 * copied it keeps that environment value, so the literal stays refused here.
 */
const PLACEHOLDER_INITIAL_PASSWORDS = new Set([
  "change-me",
  "changeme",
  "change_me_strong_password",
  "replace-me",
  "your-password",
  "your-secure-password",
  "votre-mot-de-passe",
  "tu-contraseña",
  "<your password>",
]);

export function isPlaceholderInitialPassword(value) {
  return isString(value) && PLACEHOLDER_INITIAL_PASSWORDS.has(value.trim().toLowerCase());
}

export function validateDashboardPassword(password) {
  if (!isString(password) || password.length < 6) {
    return "Password must be at least 6 characters";
  }
  if (password === DEFAULT_PASSWORD) return "Password must not use the built-in default";
  if (isPlaceholderInitialPassword(password)) return "Password must not use a documented example value";
  return null;
}

// Built-in default is "active" whenever the effective password literally
// resolves to DEFAULT_PASSWORD — a stored hash of it, or an INITIAL_PASSWORD
// env var set to it or to a documented example value, or no password source
// configured at all.
// The boolean result is cached for the lifetime of the process; callers MUST
// invoke `invalidateDefaultPasswordCache()` after persisting a new password
// hash or clearing the stored one, otherwise the public /api/auth/status
// endpoint would re-run bcrypt cost-10 on every GET.
// Cache the in-flight compute so concurrent callers during cold cache do
// not each kick off cost-10 bcrypt. The `promise` slot is reused until the
// call resolves; a rejected call clears both slots so a later GET retries
// instead of getting a stuck "false" answer.
//
// Keyed by the effective password source (stored hash, or INITIAL_PASSWORD
// value) rather than just "populated": if the source changes between calls
// without an explicit invalidate, the cache still recomputes instead of
// serving a stale answer for a different password. `generation` guards a
// slow in-flight compute from clobbering the slot after an explicit
// invalidate fires mid-flight — the stale result is still returned to its
// own caller, it just never gets published.
let cacheGeneration = 0;
let defaultPasswordCache = { key: null, value: null, populated: false, promise: null };

function effectivePasswordKey(settings) {
  if (settings?.password) return `hash:${settings.password}`;
  return `env:${process.env.INITIAL_PASSWORD ?? ""}`;
}

export function invalidateDefaultPasswordCache() {
  cacheGeneration += 1;
  defaultPasswordCache = { key: null, value: null, populated: false, promise: null };
}

export async function isUsingDefaultPassword(settings) {
  const key = effectivePasswordKey(settings);
  if (defaultPasswordCache.key === key) {
    if (defaultPasswordCache.populated) return defaultPasswordCache.value;
    if (defaultPasswordCache.promise) return defaultPasswordCache.promise;
  }
  const generation = cacheGeneration;
  const promise = (async () => {
    try {
      let result;
      if (settings?.password) {
        result = await bcrypt.compare(DEFAULT_PASSWORD, settings.password);
      } else {
        const initialPassword = process.env.INITIAL_PASSWORD;
        result = !initialPassword || initialPassword === DEFAULT_PASSWORD ||
          isPlaceholderInitialPassword(initialPassword);
      }
      if (cacheGeneration === generation) {
        defaultPasswordCache = { key, value: result, populated: true, promise: null };
      }
      return result;
    } catch (error) {
      if (cacheGeneration === generation) {
        defaultPasswordCache = { key: null, value: null, populated: false, promise: null };
      }
      throw error;
    }
  })();
  defaultPasswordCache = { key, value: null, populated: false, promise };
  return promise;
}

/**
 * Example JWT_SECRET values printed in .env.example, the README, docs/ and the
 * upstream 9router docs (decolua/9router#4286). Anyone can read them, so a
 * session signed with one can be forged. Compared case-insensitively after
 * trimming. tests/unit/auth-jwt-secret-placeholder.test.js fails if a doc adds
 * a literal example that is missing here.
 *
 * "<openssl rand -hex 32>" is the literal the Kubernetes example and docs used
 * to publish (issue #2813). Kubernetes injects Secret stringData verbatim, so
 * an install that copied it signs every session with a public key. The
 * template no longer ships it; the literal stays refused here so an install
 * that already carries it cannot forge sessions either.
 */
const PLACEHOLDER_JWT_SECRETS = new Set([
  "change-me",
  "changeme",
  "change_me_long_random_secret",
  "change-me-to-a-long-random-secret",
  "replace-me",
  "your-secret",
  "your-secure-secret",
  "your-secure-secret-change-this",
  "your-secure-secret-change-this-to-random-string",
  "generated-secret-here",
  "tu-secreto-seguro-cámbialo",
  "votre-secret-sécurisé-changez-le",
  "<openssl rand -hex 32>",
]);

export function isPlaceholderJwtSecret(secret) {
  return isString(secret) && PLACEHOLDER_JWT_SECRETS.has(secret.trim().toLowerCase());
}

/**
 * Resolve the JWT signing secret for dashboard session cookies.
 *
 * SECURITY (independent re-implementation of GHSA-jphh / 9router #3501):
 * never mint a new on-disk secret. Silent auto-generation made it easy to
 * deploy without an intentional secret and lose session integrity across hosts.
 *
 * Resolution order:
 *   1. process.env.JWT_SECRET — operator-supplied, wins in all modes. A
 *      published example value (see PLACEHOLDER_JWT_SECRETS) is ignored with a
 *      warning and treated as unset, so resolution fails closed below.
 *   2. Existing DATA_DIR/jwt-secret — legacy file from older DurinDoor /
 *      9router installs; reused with a warning so existing DATA_DIR installs
 *      are not bricked. Operators should copy the value into JWT_SECRET.
 *   3. Throw — refuse to sign or verify sessions without an explicit source.
 *
 * @returns {string} secret string (never logged).
 */
export function loadJwtSecret() {
  const fromEnv = process.env.JWT_SECRET;
  if (isString(fromEnv) && fromEnv.length > 0) {
    if (!isPlaceholderJwtSecret(fromEnv)) return fromEnv;
    console.warn(
      "[auth] JWT_SECRET is a published example value and is ignored. " +
        "Set a unique random JWT_SECRET (e.g. openssl rand -hex 32).",
    );
  }

  const secretPath = path.join(DATA_DIR, JWT_SECRET_FILE_BASENAME);
  let existing = null;
  try {
    existing = fs.readFileSync(secretPath, "utf8").trim();
  } catch (err) {
    if (err && err.code !== "ENOENT") throw err;
  }
  if (existing) {
    console.warn(
      "[auth] JWT_SECRET unset — using existing DATA_DIR/" +
        JWT_SECRET_FILE_BASENAME +
        ". Set JWT_SECRET explicitly in production.",
    );
    return existing;
  }

  throw new Error(
    "JWT_SECRET environment variable is required. Set a strong random secret " +
      "(e.g. openssl rand -hex 32). Legacy installs may keep an existing " +
      "DATA_DIR/jwt-secret file; DurinDoor no longer auto-generates that file.",
  );
}

let cachedSecretBytes = null;

function getSecretBytes() {
  if (!cachedSecretBytes) {
    cachedSecretBytes = new TextEncoder().encode(loadJwtSecret());
  }
  return cachedSecretBytes;
}

/** Test-only: clear the cached encoded secret so the next call re-resolves. */
export function __resetJwtSecretForTests() {
  cachedSecretBytes = null;
}

export function shouldUseSecureCookie(request) {
  if (process.env.AUTH_COOKIE_SECURE === "true") return true;
  const configuredBaseUrl = process.env.BASE_URL || process.env.NEXT_PUBLIC_BASE_URL;
  if (configuredBaseUrl) {
    try {
      return new URL(configuredBaseUrl).protocol === "https:";
    } catch {
      return false;
    }
  }
  return request?.url ? new URL(request.url).protocol === "https:" : false;
}

export async function createDashboardAuthToken(claims = {}) {
  // OIDC sessions are bound to the same server-side epoch as password
  // sessions, so a password change/reset revokes them too (#2195).
  const passwordSessionEpoch =
  claims.passwordSessionEpoch ?? (await getSettings()).passwordSessionEpoch;
  const jwtPayload = {
    authenticated: true,
    ...claims,
  };
  if (passwordSessionEpoch !== undefined) {
    jwtPayload.passwordSessionEpoch = passwordSessionEpoch;
  }
  return new SignJWT(jwtPayload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SEC}s`)
    .sign(getSecretBytes());
}

export async function verifyDashboardAuthToken(token) {
  return !!(await getDashboardAuthSession(token));
}

export async function getDashboardAuthSession(token) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretBytes());
    if (payload.scope === MFA_PENDING_SCOPE) return null;
    const settings = await getSettings();
    if (payload.passkey === true && !(await (await import("@/lib/db/repos/passkeysRepo")).passkeySessionAllows({
      passkeyId: payload.passkeyId, sessionEpoch: payload.passwordSessionEpoch,
      issuedAt: Number.isFinite(payload.iat) ? new Date(payload.iat * 1000).toISOString() : null,
    })).allowed) return null;
    if (settings.mfaEnabled === true && settings.mfaSecret &&
        !payload.mfa && !(payload.oidc === true && payload.mfa === "oidc")) return null;
    return payload.passwordSessionEpoch === settings.passwordSessionEpoch ? payload : null;
  } catch {
    return null;
  }
}

/**
 * Issue the intermediate token for a login that passed its first-factor check but
 * still owes a TOTP/backup code. Deliberately carries no `authenticated`
 * session semantics -- its `scope` alone gates it out of every session check.
 */
export async function createMfaPendingToken(claims = {}) {
  const passwordSessionEpoch = claims.passwordSessionEpoch ?? (await getSettings()).passwordSessionEpoch ?? "initial";
  return new SignJWT({ ...claims, passwordSessionEpoch, scope: MFA_PENDING_SCOPE })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MFA_PENDING_MAX_AGE_SEC}s`)
    .sign(getSecretBytes());
}

/** Verify an MFA-pending token. Returns its payload or null. */
export async function getMfaPendingSession(token) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretBytes());
    if (payload.scope !== MFA_PENDING_SCOPE) return null;
    /** A pending token remains bound to the epoch of its verified first factor. */
    const settings = await getSettings();
    if (typeof payload.passwordSessionEpoch !== "string" ||
        payload.passwordSessionEpoch !== (settings.passwordSessionEpoch ?? "initial")) return null;
    if (payload.passkey === true) {
      if (!(await (await import("@/lib/db/repos/passkeysRepo")).passkeySessionAllows({ passkeyId: payload.passkeyId,
        sessionEpoch: payload.passwordSessionEpoch,
        issuedAt: Number.isFinite(payload.iat) ? new Date(payload.iat * 1000).toISOString() : null,
      })).allowed) return null;
      // The MFA route retains only verified identity claims and revalidates
      // this token after consuming the second factor, before issuing a session.
    }
    return payload;
  } catch {
    return null;
  }
}

export async function setMfaPendingCookie(cookieStore, request, claims = {}) {
  const token = await createMfaPendingToken(claims);
  if (claims.passwordSessionEpoch !== undefined &&
      (getSettingsSync().passwordSessionEpoch ?? "initial") !== claims.passwordSessionEpoch) {
    throw new Error("AUTH_EPOCH_RACE");
  }
  cookieStore.set(MFA_PENDING_COOKIE, token, {
    httpOnly: true,
    secure: shouldUseSecureCookie(request),
    sameSite: "lax",
    path: "/",
    maxAge: MFA_PENDING_MAX_AGE_SEC,
  });
}

export function clearMfaPendingCookie(cookieStore) {
  cookieStore.delete(MFA_PENDING_COOKIE);
}

export async function setDashboardAuthCookie(cookieStore, request, claims = {}, expectedPasswordSessionEpoch) {
  const token = await createDashboardAuthToken(claims);
  if (expectedPasswordSessionEpoch !== undefined) {
    const settings = getSettingsSync();
    if (settings.passwordSessionEpoch !== expectedPasswordSessionEpoch) {
      throw new Error("AUTH_EPOCH_RACE");
    }
  }
  cookieStore.set("auth_token", token, {
    httpOnly: true,
    secure: shouldUseSecureCookie(request),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC
  });
}

export function clearDashboardAuthCookie(cookieStore) {
  cookieStore.delete("auth_token");
}

/** Revoke all dashboard sessions by advancing the shared session epoch. */
export async function rotateDashboardSessionEpoch(settingsPatch = {}) {
  const passwordSessionEpoch = crypto.randomBytes(16).toString("hex");
  await updateSettings({ ...settingsPatch, passwordSessionEpoch });
  return passwordSessionEpoch;
}

// Verify the current dashboard password (re-auth for sensitive actions).
export async function verifyDashboardPassword(password) {
  if (!isString(password) || !password) return false;
  const settings = await getSettings();
  const storedHash = settings?.password;
  if (storedHash) return bcrypt.compare(password, storedHash);
  const initialPassword = process.env.INITIAL_PASSWORD || DEFAULT_PASSWORD;
  return timingSafeCompare(password, initialPassword);
}
