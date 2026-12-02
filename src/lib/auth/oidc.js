import crypto from "node:crypto";
import { createLocalJWKSet, jwtVerify } from "jose";
import { getSettings } from "@/lib/localDb";
import { guardedProbeFetch } from "open-sse/utils/outboundUrlGuard.js";
import { isString } from "@/shared/utils/typeChecks.js";

// Keep redirects manual and use the connection-pinned guard for every OIDC endpoint.
async function fetchPublic(url, init = {}) {
  try {
    const response = await guardedProbeFetch(url, init, "public-only");
    if (response.status >= 300 && response.status < 400) throw new Error("Blocked URL: redirect");
    return response;
  } catch (error) {
    if (error?.code === "OUTBOUND_URL_GUARD_BLOCKED") throw new Error("Blocked URL: internal host");
    throw error;
  }
}

export const OIDC_COOKIE_NAMES = {
  state: "oidc_state",
  nonce: "oidc_nonce",
  verifier: "oidc_code_verifier",
};

const DEFAULT_SCOPES = "openid profile email";
const DEFAULT_LOGIN_LABEL = "Sign in with OIDC";

function trimTrailingSlashes(value) {
  return (value || "").trim().replace(/\/+$/, "");
}

function normalizeScopes(value) {
  return (value || DEFAULT_SCOPES).trim() || DEFAULT_SCOPES;
}

export function getPublicOrigin(request) {
  const configuredBaseUrl = process.env.BASE_URL || process.env.NEXT_PUBLIC_BASE_URL || "";
  if (configuredBaseUrl) {
    try {
      return new URL(configuredBaseUrl).origin;
    } catch {
      throw new Error("Invalid OIDC public origin configuration");
    }
  }
  return new URL(request.url).origin;
}

export function isOidcConfigured(settings) {
  return !!(
    trimTrailingSlashes(settings?.oidcIssuerUrl) &&
    (settings?.oidcClientId || "").trim() &&
    (settings?.oidcClientSecret || "").trim()
  );
}

/**
 * Auth modes under which OIDC login is offered. "sso" is the OIDC-only value
 * written by 9router installs sharing this data dir; the dashboard here writes
 * "oidc" and "both". Without it an SSO-only install could never start login.
 *
 * @param {string|undefined} authMode Stored `authMode` setting.
 * @returns {boolean}
 */
export function isOidcAuthMode(authMode) {
  return ["sso", "oidc", "both"].includes(authMode);
}

/** SSO protocols this build implements (9router #5851). */
export const SUPPORTED_SSO_TYPES = Object.freeze(["oidc"]);
export const DEFAULT_SSO_TYPE = "oidc";

/**
 * Map a stored `ssoType` to a supported protocol. Unknown values fall back to
 * the default so authMode "sso" always keeps a working login method.
 *
 * @param {unknown} ssoType Stored `ssoType` setting.
 * @returns {string}
 */
export function resolveSsoType(ssoType) {
  return SUPPORTED_SSO_TYPES.includes(ssoType) ? ssoType : DEFAULT_SSO_TYPE;
}

/** Password remains available unless a configured OIDC-only mode is selected. */
export function isPasswordLoginAllowed(settings) {
  return !(settings && ["sso", "oidc"].includes(settings.authMode) && isOidcConfigured(settings));
}

export async function getOidcRuntimeConfig() {
  const settings = await getSettings();
  // OIDC is the only SSO protocol implemented. An unknown stored `ssoType`
  // (e.g. "saml" from a hand-edited db) falls back to OIDC instead of leaving
  // an SSO-only install with no login method; see resolveSsoType.
  if (!isOidcAuthMode(settings.authMode) || !isOidcConfigured(settings)) return null;

  const issuerUrl = trimTrailingSlashes(settings.oidcIssuerUrl);
  warnIfOidcAllowlistEmpty(settings);
  return {
    allowlistEmpty: isOidcAllowlistEmpty(settings),
    issuerUrl,
    clientId: settings.oidcClientId.trim(),
    clientSecret: settings.oidcClientSecret.trim(),
    scopes: normalizeScopes(settings.oidcScopes),
    loginLabel: (settings.oidcLoginLabel || DEFAULT_LOGIN_LABEL).trim() || DEFAULT_LOGIN_LABEL,
  };
}

/**
 * Compare two issuer URLs ignoring trailing slashes.
 *
 * This is the canonical comparison for issuer identifiers: a trailing slash
 * is not significant, so a configured issuer and a declared issuer that differ
 * only by one still name the same issuer.
 *
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function isSameOidcIssuer(a, b) {
  const left = trimTrailingSlashes(a);
  return !!left && left === trimTrailingSlashes(b);
}

/** Sanitized refusal for a discovery document that names another issuer (#2808). */
const OIDC_ISSUER_MISMATCH_MESSAGE = "OIDC discovery issuer does not match the configured issuer";

/** Error code carried by an issuer-mismatch refusal (#2808). */
export const OIDC_ISSUER_MISMATCH_CODE = "OIDC_ISSUER_MISMATCH";

/**
 * Build the sanitized issuer-mismatch refusal (#2808).
 *
 * The message names neither the declared issuer nor any other provider
 * payload, and carries no credential, so it is safe to surface in a redirect
 * or in a settings response.
 *
 * @returns {Error}
 */
function oidcIssuerMismatchError() {
  const error = new Error(OIDC_ISSUER_MISMATCH_MESSAGE);
  error.code = OIDC_ISSUER_MISMATCH_CODE;
  return error;
}

/**
 * Refuse a declared issuer that is not the configured issuer (#2808).
 *
 * The issuer that signs the session must be the issuer the operator
 * configured; a provider must not be able to choose which issuer the gateway
 * trusts. The comparison is the canonical one (trailing slashes ignored).
 *
 * @param {string} declared Issuer declared by the provider.
 * @param {string} configuredIssuerUrl Issuer URL from settings.
 */
function assertOidcIssuerMatches(declared, configuredIssuerUrl) {
  if (isSameOidcIssuer(declared, configuredIssuerUrl)) return;
  throw oidcIssuerMismatchError();
}

/**
 * Bind a discovery document to the configured issuer (#2808).
 *
 * A document that declares an issuer other than the configured one is
 * refused. A document without an `issuer` keeps the established fallback to
 * the configured issuer.
 *
 * @param {unknown} discovery Parsed openid-configuration document.
 * @param {string} configuredIssuerUrl Issuer URL the document belongs to.
 * @returns {string} Issuer the id_token has to be verified against.
 */
export function bindOidcDiscoveryIssuer(discovery, configuredIssuerUrl) {
  const raw = discovery?.issuer;
  // No declared issuer: keep the established fallback to the configured one.
  if (raw === undefined || raw === null) return configuredIssuerUrl;
  // A non-string issuer is malformed and cannot name the configured issuer.
  if (!isString(raw)) throw oidcIssuerMismatchError();
  const declared = raw.trim();
  // A blank issuer carries no information: keep the established fallback.
  if (!declared) return configuredIssuerUrl;
  assertOidcIssuerMatches(declared, configuredIssuerUrl);
  // Keep the declared spelling: an issuer identifier that differs from the
  // configured one only by a trailing slash still matches the `iss` claim the
  // provider signs.
  return declared;
}

/**
 * Fetch the OIDC discovery document for an issuer.
 * Rejects non-public targets via the resolving, pinned outbound URL guard
 * (login start, callback, and settings discovery test all share this path).
 *
 * The document is also bound to the issuer it was fetched from (#2808): a
 * document that declares a different issuer is refused here, before any caller
 * can exchange a code or verify a token against a provider-chosen issuer.
 *
 * @param {string} issuerUrl Absolute issuer URL (no trailing slash required).
 * @returns {Promise<object>} Parsed openid-configuration JSON.
 */
export async function fetchOidcDiscovery(issuerUrl) {
  const base = trimTrailingSlashes(issuerUrl);
  const discoveryUrl = `${base}/.well-known/openid-configuration`;
  let res;
  try {
    res = await fetchPublic(discoveryUrl, { cache: "no-store" });
  } catch (error) {
    if (error?.code === "OUTBOUND_URL_GUARD_BLOCKED") {
      throw new Error("Blocked URL: internal host");
    }
    throw error;
  }
  if (!res.ok) {
    throw new Error(`Failed to load OIDC discovery document from ${discoveryUrl}`);
  }
  const discovery = await res.json();
  bindOidcDiscoveryIssuer(discovery, base);
  return discovery;
}

export function createPkcePair() {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function createOidcState() {
  return crypto.randomBytes(16).toString("base64url");
}

export function createOidcNonce() {
  return crypto.randomBytes(16).toString("base64url");
}

export function buildOidcAuthorizationUrl({
  authorizationEndpoint,
  clientId,
  redirectUri,
  scopes = DEFAULT_SCOPES,
  state,
  nonce,
  codeChallenge,
}) {
  const url = new URL(authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", normalizeScopes(scopes));
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export async function exchangeOidcCode({
  tokenEndpoint,
  clientId,
  clientSecret,
  code,
  redirectUri,
  codeVerifier,
}) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });

  if (clientSecret) {
    body.set("client_secret", clientSecret);
  }

  const res = await fetchPublic(tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data?.error_description || data?.error || `OIDC token exchange failed (${res.status})`;
    throw new Error(message);
  }

  return data;
}

export async function probeOidcClientSecret({
  tokenEndpoint,
  clientId,
  clientSecret,
  redirectUri,
}) {
  if (!clientSecret) {
    return {
      tested: false,
      valid: null,
      message: "No client secret was provided, so secret validation was skipped.",
    };
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    client_secret: clientSecret,
    code: "__oidc_test_invalid_code__",
    redirect_uri: redirectUri,
    code_verifier: "__oidc_test_invalid_verifier__",
  });

  const res = await fetchPublic(tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  const data = await res.json().catch(() => ({}));
  const error = (data?.error || "").toLowerCase();
  const errorDescription = data?.error_description || data?.error || "";

  if (res.ok) {
    return {
      tested: true,
      valid: true,
      message: "Client secret was accepted by the token endpoint.",
      raw: data,
    };
  }

  if (error === "invalid_client" || error === "unauthorized_client" || /client.*(invalid|failed|mismatch)/i.test(errorDescription)) {
    return {
      tested: true,
      valid: false,
      message: errorDescription || "Client secret is not valid.",
      raw: data,
    };
  }

  if (error === "invalid_grant" || error === "invalid_code" || /grant|code/i.test(errorDescription)) {
    return {
      tested: true,
      valid: true,
      message: "Client secret was accepted; the token exchange failed only because the test authorization code is invalid.",
      raw: data,
    };
  }

  return {
    tested: true,
    valid: null,
    message: errorDescription || `Token endpoint responded with ${res.status}`,
    raw: data,
  };
}

export async function verifyOidcIdToken({
  idToken,
  issuer,
  configuredIssuer,
  audience,
  jwksUri,
  nonce,
}) {
  // Bind the token to the operator's issuer (#2808): the issuer the provider
  // declares has to be the configured one, so a session can never be signed
  // by an issuer the operator did not configure. The check runs before the
  // JWKS fetch and before any token verification.
  if (configuredIssuer !== undefined && configuredIssuer !== null) {
    assertOidcIssuerMatches(issuer, configuredIssuer);
  }
  const jwksRes = await fetchPublic(jwksUri, { cache: "no-store" });
  if (!jwksRes.ok) throw new Error(`Failed to load OIDC JWKS (${jwksRes.status})`);
  const jwks = createLocalJWKSet(await jwksRes.json());
  const { payload } = await jwtVerify(idToken, jwks, {
    issuer,
    audience,
    nonce,
  });
  return payload;
}

export function pickOidcDisplayName(payload = {}) {
  return payload.preferred_username || payload.email || payload.name || payload.given_name || payload.sub || "OIDC user";
}

export function pickOidcEmail(payload = {}) {
  return payload.email || "";
}

function normalizeAllowList(value) {
  const list = Array.isArray(value) ? value : String(value || "").split(/[\s,]+/);
  return list.map((item) => String(item || "").trim()).filter(Boolean);
}

/** Normalized OIDC allowlists from settings (#2195). */
export function getOidcAllowlists(settings = {}) {
  return {
    subjects: normalizeAllowList(settings.oidcAllowedSubjects),
    emails: normalizeAllowList(settings.oidcAllowedEmails).map((e) => e.toLowerCase()),
    domains: normalizeAllowList(settings.oidcAllowedDomains).map((d) => d.toLowerCase().replace(/^@/, "")),
  };
}

export function isOidcAllowlistEmpty(settings = {}) {
  const { subjects, emails, domains } = getOidcAllowlists(settings);
  return subjects.length === 0 && emails.length === 0 && domains.length === 0;
}

let warnedEmptyAllowlist = false;
/** Log once per process when OIDC is enabled but no identity is allowlisted. */
export function warnIfOidcAllowlistEmpty(settings = {}) {
  if (warnedEmptyAllowlist) return;
  if (!isOidcAuthMode(settings.authMode) || !isOidcAllowlistEmpty(settings)) return;
  warnedEmptyAllowlist = true;
  console.warn("[oidc] OIDC login is enabled but oidcAllowedSubjects, oidcAllowedEmails and oidcAllowedDomains are all empty; " +
    "every OIDC login will be refused until an allowlist is configured.");
}

/**
 * Decide whether a verified id_token identity may become an operator.
 * Subjects match exactly; emails and domains require email_verified === true.
 * Returns { allowed, reason } where reason is a login-page error code.
 */
export function checkOidcIdentityAllowed(payload = {}, settings = {}) {
  const { subjects, emails, domains } = getOidcAllowlists(settings);
  if (subjects.length === 0 && emails.length === 0 && domains.length === 0) {
    return { allowed: false, reason: "oidc_allowlist_empty" };
  }
  const sub = isString(payload.sub) ? payload.sub : "";
  if (sub && subjects.includes(sub)) return { allowed: true, reason: null };
  const email = isString(payload.email) ? payload.email.trim().toLowerCase() : "";
  if (email && payload.email_verified === true) {
    if (emails.includes(email)) return { allowed: true, reason: null };
    const at = email.lastIndexOf("@");
    const domain = at > 0 ? email.slice(at + 1) : "";
    if (domain && domains.includes(domain)) return { allowed: true, reason: null };
  }
  return { allowed: false, reason: "oidc_not_allowed" };
}

export function __resetOidcWarningForTests() {
  warnedEmptyAllowlist = false;
}
