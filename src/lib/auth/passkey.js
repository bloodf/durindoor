/**
 * WebAuthn protocol helpers for frozen #5393, backed by `@simplewebauthn/server` 14.1.0.
 *
 * Remote RP trust is an exact match against operator-configured origins.
 * Localhost is accepted only when `trustLocalhost` is true.
 * Host and forwarded headers are not read.
 * Registration challenges bind a canonical session id and `passwordSessionEpoch`.
 * Login and registration challenges use separate five-minute pools and are consumed once,
 * including when verification fails.
 * This module does not issue sessions, write credentials, or call routes.
 */
import crypto from "node:crypto";
import net from "node:net";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import {
  passkeySignInGate,
  requireEnrollmentSession,
} from "./passkeyMode.js";

export const PASSKEY_RP_NAME = "DurinDoor";
export const PASSKEY_USER_NAME = "admin";
export const PASSKEY_USER_DISPLAY_NAME = "DurinDoor admin";
/** ES256 and RS256. */
export const PASSKEY_ALGORITHMS = [-7, -257];
export const MAX_PASSKEYS = 20;
export const PASSKEY_NAME_MAX = 64;

export const CHALLENGE_COOKIE = "passkey_challenge";
export const CHALLENGE_COOKIE_PATH = "/api/auth/passkey";
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const MAX_PENDING_CHALLENGES = 1000;
export const MAX_PENDING_REGISTER_CHALLENGES = 100;
export const MAX_PENDING_PER_CLIENT = 5;

export const NO_STORE_HEADERS = { "Cache-Control": "no-store" };
export const PASSKEY_ORIGIN_ERROR = "Passkeys require HTTPS or an explicitly trusted localhost origin";
export const PASSKEY_ORIGIN_MISMATCH = "Passkey request origin is not an allowed relying party origin";
export const PASSKEY_SIGN_IN_FAILED = "Passkey sign-in failed";
export const PASSKEY_SIGN_IN_EXPIRED = "Passkey sign-in expired. Try again.";
export const PASSKEY_REGISTER_EXPIRED = "Passkey registration expired. Start again.";
export const PASSKEY_REGISTER_ORIGIN = "Passkey registration origin changed. Start again.";
export const PASSKEY_REGISTER_FAILED = "Passkey registration failed";
export const PASSKEY_ALREADY_REGISTERED = "This passkey is already registered";
export const PASSKEY_MISSING_RESPONSE = "Missing passkey response";

export const CHALLENGE_STORE_KEY = Symbol.for("durindoor.passkey.challenges.v1");

const TRANSPORTS = new Set(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);
const POOL_CAPS = { login: MAX_PENDING_CHALLENGES, register: MAX_PENDING_REGISTER_CHALLENGES };

export class PasskeyError extends Error {
  /**
   * @param {string} message
   * @param {number} [status]
   */
  constructor(message, status = 400) {
    super(message);
    this.name = "PasskeyError";
    this.status = status;
  }
}

/**
 * @param {string} hostname
 * @returns {boolean}
 */
function isLocalhostName(hostname) {
  return hostname === "localhost" || hostname.endsWith(".localhost");
}

/**
 * @param {string} hostname
 * @returns {boolean}
 */
function isIpHostname(hostname) {
  return net.isIP(hostname.replace(/^\[|\]$/g, "")) !== 0;
}

/**
 * Operator public origins from `BASE_URL` and `NEXT_PUBLIC_BASE_URL`.
 * The env object is an argument. Request headers are not consulted.
 * @param {{ BASE_URL?: unknown, NEXT_PUBLIC_BASE_URL?: unknown } | null | undefined} env
 * @returns {string[]}
 */
export function publicOriginsFromConfig(env) {
  const origins = [];
  for (const key of ["BASE_URL", "NEXT_PUBLIC_BASE_URL"]) {
    const raw = env?.[key];
    if (typeof raw !== "string" || !raw.trim()) continue;
    try {
      const url = new URL(raw);
      if (url.protocol !== "https:" && url.protocol !== "http:") continue;
      if (!origins.includes(url.origin)) origins.push(url.origin);
    } catch {
      // Ignore a malformed operator value. It does not widen trust.
    }
  }
  return origins;
}

/**
 * @param {unknown} configuredOrigins
 * @returns {string[]}
 */
function allowedOrigins(configuredOrigins) {
  if (!Array.isArray(configuredOrigins)) return [];
  const allowed = [];
  for (const entry of configuredOrigins) {
    if (typeof entry !== "string" || !entry) continue;
    try {
      const url = new URL(entry);
      if (url.protocol !== "https:" && url.protocol !== "http:") continue;
      if (!allowed.includes(url.origin)) allowed.push(url.origin);
    } catch {
      // Skip malformed configuration entries.
    }
  }
  return allowed;
}

/**
 * Resolve the RP ID and origin from an explicit browser Origin.
 * @param {{ origin?: unknown, configuredOrigins?: unknown, trustLocalhost?: boolean }} input
 * @returns {{ rpId: string, origin: string, localhost: boolean }}
 */
export function resolveRelyingParty({ origin, configuredOrigins, trustLocalhost = false } = {}) {
  if (typeof origin !== "string" || !origin) throw new PasskeyError(PASSKEY_ORIGIN_ERROR);
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw new PasskeyError(PASSKEY_ORIGIN_ERROR);
  }
  if (url.origin !== origin) throw new PasskeyError(PASSKEY_ORIGIN_ERROR);

  const hostname = url.hostname.toLowerCase();
  if (!hostname || isIpHostname(hostname)) throw new PasskeyError(PASSKEY_ORIGIN_ERROR);

  if (isLocalhostName(hostname)) {
    if (trustLocalhost !== true) throw new PasskeyError(PASSKEY_ORIGIN_MISMATCH, 403);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new PasskeyError(PASSKEY_ORIGIN_ERROR);
    return { rpId: hostname, origin: url.origin, localhost: true };
  }

  if (url.protocol !== "https:") throw new PasskeyError(PASSKEY_ORIGIN_ERROR);
  if (!allowedOrigins(configuredOrigins).includes(url.origin)) {
    throw new PasskeyError(PASSKEY_ORIGIN_MISMATCH, 403);
  }
  return { rpId: hostname, origin: url.origin, localhost: false };
}

/**
 * @param {object} input
 * @returns {{ ok: true, party: { rpId: string, origin: string, localhost: boolean } } | { ok: false, status: number, error: string }}
 */
function resolveParty(input) {
  try {
    return { ok: true, party: resolveRelyingParty(input) };
  } catch (error) {
    if (error instanceof PasskeyError) return { ok: false, status: error.status, error: error.message };
    throw error;
  }
}

function challengePools() {
  const pools = globalThis[CHALLENGE_STORE_KEY];
  if (pools?.login instanceof Map && pools?.register instanceof Map) return pools;
  globalThis[CHALLENGE_STORE_KEY] = { login: new Map(), register: new Map() };
  return globalThis[CHALLENGE_STORE_KEY];
}

/**
 * @param {string} left
 * @param {string} right
 * @returns {boolean}
 */
function sameSecret(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * @param {{ type: string, sessionId?: string, sessionEpoch?: string }} entry
 * @param {{ sessionId?: string, sessionEpoch?: string } | null | undefined} session
 * @returns {boolean}
 */
function sessionMatches(entry, session) {
  if (entry.type !== "register") return true;
  if (!session || typeof session.sessionId !== "string" || typeof session.sessionEpoch !== "string") return false;
  return sameSecret(entry.sessionId, session.sessionId) && sameSecret(entry.sessionEpoch, session.sessionEpoch);
}

/**
 * @param {unknown} client
 * @returns {string | null}
 */
function challengeOwner(client) {
  if (typeof client !== "string" || !client || client === "unknown" || client.length > 256) return null;
  return client;
}

/**
 * Store a one-time challenge. Registration requires the canonical session binding.
 * ponytail: process-local pools. A shared store is required when more than one process serves ceremonies.
 * @param {{ challenge: string, type: "login" | "register", rpId: string, origin: string, client?: unknown, sessionId?: string, sessionEpoch?: string }} input
 * @param {number} [now]
 * @returns {string}
 */
export function saveChallenge({ challenge, type, rpId, origin, client, sessionId, sessionEpoch }, now = Date.now()) {
  if (typeof challenge !== "string" || !challenge || challenge.length > 256) {
    throw new PasskeyError("Passkey challenge is invalid");
  }
  if (typeof rpId !== "string" || !rpId || typeof origin !== "string" || !origin) {
    throw new PasskeyError(PASSKEY_ORIGIN_ERROR);
  }
  const pool = challengePools()[type];
  if (!pool) throw new PasskeyError(`Unknown passkey challenge type: ${type}`);

  let boundSession = null;
  if (type === "register") {
    const session = requireEnrollmentSession({ sessionId, sessionEpoch });
    if (!session.ok) throw new PasskeyError("Unauthorized", 401);
    boundSession = session;
  }

  for (const [key, entry] of pool) {
    if (entry.expiresAt <= now) pool.delete(key);
  }
  const owner = challengeOwner(client);
  if (owner) {
    const own = [];
    for (const [key, entry] of pool) {
      if (entry.client === owner) own.push(key);
    }
    while (own.length >= MAX_PENDING_PER_CLIENT) pool.delete(own.shift());
  }
  while (pool.size >= POOL_CAPS[type]) {
    pool.delete(pool.keys().next().value);
  }

  const id = crypto.randomBytes(32).toString("base64url");
  pool.set(id, {
    challenge,
    type,
    rpId,
    origin,
    client: owner,
    sessionId: boundSession?.sessionId || null,
    sessionEpoch: boundSession?.sessionEpoch || null,
    expiresAt: now + CHALLENGE_TTL_MS,
  });
  return id;
}

/**
 * Remove the challenge from whichever pool holds it. A failed or mismatched
 * verification cannot retry the same id.
 * @param {unknown} id
 * @param {"login" | "register"} type
 * @param {number} [now]
 * @param {{ sessionId?: string, sessionEpoch?: string } | null} [session]
 * @returns {object | null}
 */
export function consumeChallenge(id, type, now = Date.now(), session = null) {
  if (typeof id !== "string" || !id || id.length > 128) return null;
  let entry = null;
  for (const [poolType, pool] of Object.entries(challengePools())) {
    const found = pool.get(id);
    if (!found) continue;
    pool.delete(id);
    if (poolType === type) entry = found;
  }
  if (!entry || entry.type !== type || entry.expiresAt <= now || !sessionMatches(entry, session)) return null;
  return entry;
}

/**
 * @param {"login" | "register"} [type]
 * @returns {number}
 */
export function pendingChallengeCount(type) {
  const pools = challengePools();
  if (type) return pools[type]?.size ?? 0;
  return pools.login.size + pools.register.size;
}

export function clearChallenges() {
  const pools = challengePools();
  pools.login.clear();
  pools.register.clear();
}

/**
 * @param {string} value
 * @param {{ secure?: boolean }} [options]
 */
export function challengeCookie(value, { secure = false } = {}) {
  return {
    name: CHALLENGE_COOKIE,
    value,
    options: {
      httpOnly: true,
      secure: secure === true,
      sameSite: "strict",
      path: CHALLENGE_COOKIE_PATH,
      maxAge: Math.floor(CHALLENGE_TTL_MS / 1000),
    },
  };
}

/**
 * Clear the challenge cookie on the same path. `maxAge: 0` avoids a path-/ delete.
 * @param {{ secure?: boolean }} [options]
 */
export function clearedChallengeCookie({ secure = false } = {}) {
  return {
    name: CHALLENGE_COOKIE,
    value: "",
    options: {
      httpOnly: true,
      secure: secure === true,
      sameSite: "strict",
      path: CHALLENGE_COOKIE_PATH,
      maxAge: 0,
    },
  };
}

/**
 * @param {number} count
 */
export function registrationCapacity(count) {
  if (!Number.isSafeInteger(count) || count < 0 || count >= MAX_PASSKEYS) {
    return {
      ok: false,
      status: 409,
      error: `You can register at most ${MAX_PASSKEYS} passkeys. Remove one first.`,
    };
  }
  return { ok: true };
}

/**
 * @param {unknown} userId
 * @returns {Uint8Array | null}
 */
function normalizeUserId(userId) {
  if (!(userId instanceof Uint8Array) || userId.length < 1 || userId.length > 64) return null;
  return new Uint8Array(userId);
}

/**
 * @param {unknown} transports
 * @returns {string[]}
 */
function knownTransports(transports) {
  if (!Array.isArray(transports)) return [];
  return transports.filter((transport) => TRANSPORTS.has(transport));
}

/**
 * @param {string} rpId
 * @param {Uint8Array} userId
 * @param {Array<{ id?: string, rpId?: string, transports?: string[] }>} [existing]
 */
export async function createRegistrationOptions({ rpId, userId, existing = [] }) {
  const excludeCredentials = existing
    .filter((credential) => credential?.rpId === rpId && isValidCredentialId(credential.id))
    .map((credential) => ({ id: credential.id, transports: knownTransports(credential.transports) }));
  return generateRegistrationOptions({
    rpName: PASSKEY_RP_NAME,
    rpID: rpId,
    userName: PASSKEY_USER_NAME,
    userDisplayName: PASSKEY_USER_DISPLAY_NAME,
    userID: userId,
    attestationType: "none",
    excludeCredentials,
    authenticatorSelection: {
      residentKey: "required",
      requireResidentKey: true,
      userVerification: "required",
    },
    supportedAlgorithmIDs: PASSKEY_ALGORITHMS,
  });
}

/**
 * Discoverable sign-in. `allowCredentials` stays empty so ids are not disclosed.
 * @param {string} rpId
 */
export async function createAuthenticationOptions({ rpId }) {
  return generateAuthenticationOptions({
    rpID: rpId,
    userVerification: "required",
    allowCredentials: [],
  });
}

/**
 * @param {object} input
 */
export async function beginRegistration({
  origin,
  configuredOrigins,
  trustLocalhost = false,
  client,
  session,
  existing = [],
  userId,
  secure = false,
  now = Date.now(),
} = {}) {
  const enrolled = requireEnrollmentSession(session);
  if (!enrolled.ok) return enrolled;
  const capacity = registrationCapacity(Array.isArray(existing) ? existing.length : Number.NaN);
  if (!capacity.ok) return capacity;
  const user = normalizeUserId(userId);
  if (!user) return { ok: false, status: 400, error: "Passkey user id must be 1 to 64 bytes" };

  const party = resolveParty({ origin, configuredOrigins, trustLocalhost });
  if (!party.ok) return party;
  const options = await createRegistrationOptions({
    rpId: party.party.rpId,
    userId: user,
    existing: Array.isArray(existing) ? existing : [],
  });
  const challengeId = saveChallenge({
    challenge: options.challenge,
    type: "register",
    rpId: party.party.rpId,
    origin: party.party.origin,
    client,
    sessionId: enrolled.sessionId,
    sessionEpoch: enrolled.sessionEpoch,
  }, now);
  return {
    ok: true,
    options,
    challengeId,
    cookie: challengeCookie(challengeId, { secure }),
  };
}

/**
 * @param {object} input
 */
export async function beginAuthentication({
  origin,
  configuredOrigins,
  trustLocalhost = false,
  client,
  secure = false,
  now = Date.now(),
} = {}) {
  const party = resolveParty({ origin, configuredOrigins, trustLocalhost });
  if (!party.ok) return party;
  const options = await createAuthenticationOptions({ rpId: party.party.rpId });
  const challengeId = saveChallenge({
    challenge: options.challenge,
    type: "login",
    rpId: party.party.rpId,
    origin: party.party.origin,
    client,
  }, now);
  return {
    ok: true,
    options,
    challengeId,
    cookie: challengeCookie(challengeId, { secure }),
  };
}

/**
 * Approved counter update. Zero stays valid for authenticators that do not increment.
 * A nonzero stored counter rejects an equal or lower new counter.
 * @param {unknown} storedCounter
 * @param {unknown} newCounter
 */
export function credentialCounterDecision(storedCounter, newCounter) {
  if (!Number.isSafeInteger(storedCounter) || storedCounter < 0 || !Number.isSafeInteger(newCounter) || newCounter < 0) {
    return { accept: false, reason: "invalid-counter" };
  }
  if (storedCounter === 0 && newCounter === 0) return { accept: true, counter: 0, reason: "zero-counter" };
  if (newCounter > storedCounter) return { accept: true, counter: newCounter, reason: "advanced" };
  return { accept: false, reason: newCounter === storedCounter ? "replay" : "rollback" };
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function classifyVerifyError(error) {
  const message = String(error?.message || "");
  if (message.includes("User verification")) return "user-verification";
  if (message.includes("counter")) return "counter";
  if (message.includes("origin")) return "origin";
  if (message.includes("challenge")) return "challenge";
  if (message.includes("RP ID") || message.includes("rpIdHash")) return "rp-id";
  return "verification";
}

/**
 * @param {unknown} id
 * @returns {boolean}
 */
export function isValidCredentialId(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 1024 && /^[A-Za-z0-9_-]+$/.test(id);
}

/**
 * @param {unknown} name
 * @returns {string}
 */
export function sanitizePasskeyName(name) {
  if (typeof name !== "string") return "Passkey";
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, PASSKEY_NAME_MAX).trim();
  return clean || "Passkey";
}

/**
 * Fields safe to return. Public key, counter, and transports stay on the server.
 * @param {{ id: string, name?: string | null, rpId: string, deviceType?: string | null, backedUp?: boolean, createdAt?: string, lastUsedAt?: string | null }} passkey
 */
export function toPublicPasskey(passkey) {
  return {
    id: passkey.id,
    name: passkey.name,
    rpId: passkey.rpId,
    deviceType: passkey.deviceType,
    backedUp: passkey.backedUp,
    createdAt: passkey.createdAt,
    lastUsedAt: passkey.lastUsedAt,
  };
}

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function toBase64Url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

/**
 * @param {unknown} value
 * @returns {Uint8Array}
 */
export function fromBase64Url(value) {
  return new Uint8Array(Buffer.from(String(value || ""), "base64url"));
}

/**
 * @param {unknown} response
 * @returns {boolean}
 */
function isResponseObject(response) {
  return Boolean(response) && typeof response === "object" && !Array.isArray(response);
}

/**
 * Consume the registration challenge, then verify. A failed check cannot be retried.
 * The result carries credential material for a later repository insert. Nothing is stored here.
 * @param {object} input
 */
export async function verifyRegistrationCeremony({
  challengeId,
  response,
  session,
  origin,
  configuredOrigins,
  trustLocalhost = false,
  existingCount = 0,
  existingIds = [],
  name,
  secure = false,
  now = Date.now(),
} = {}) {
  const clearCookie = clearedChallengeCookie({ secure });
  const enrolled = requireEnrollmentSession(session);
  const challenge = consumeChallenge(challengeId, "register", now, enrolled.ok ? enrolled : null);
  if (!enrolled.ok) return { ...enrolled, reason: "session", clearCookie };
  if (!challenge) {
    return { ok: false, status: 400, error: PASSKEY_REGISTER_EXPIRED, reason: "expired", clearCookie };
  }

  const party = resolveParty({ origin, configuredOrigins, trustLocalhost });
  if (!party.ok) return { ...party, reason: "origin", clearCookie };
  if (party.party.rpId !== challenge.rpId || party.party.origin !== challenge.origin) {
    return { ok: false, status: 400, error: PASSKEY_REGISTER_ORIGIN, reason: "origin-changed", clearCookie };
  }

  const capacity = registrationCapacity(existingCount);
  if (!capacity.ok) return { ...capacity, reason: "capacity", clearCookie };
  if (!isResponseObject(response)) {
    return { ok: false, status: 400, error: PASSKEY_MISSING_RESPONSE, reason: "malformed", clearCookie };
  }

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: challenge.origin,
      expectedRPID: challenge.rpId,
      requireUserVerification: true,
      supportedAlgorithmIDs: PASSKEY_ALGORITHMS,
    });
  } catch (error) {
    return {
      ok: false,
      status: 400,
      error: PASSKEY_REGISTER_FAILED,
      reason: classifyVerifyError(error),
      clearCookie,
    };
  }
  const credential = verification?.verified ? verification.registrationInfo?.credential : null;
  if (!verification?.verified || !credential || !isValidCredentialId(credential.id) || !credential.publicKey) {
    return { ok: false, status: 400, error: PASSKEY_REGISTER_FAILED, reason: "verification", clearCookie };
  }
  if (!Number.isSafeInteger(credential.counter) || credential.counter < 0) {
    return { ok: false, status: 400, error: PASSKEY_REGISTER_FAILED, reason: "invalid-counter", clearCookie };
  }
  if (verification.registrationInfo.userVerified !== true) {
    return { ok: false, status: 400, error: PASSKEY_REGISTER_FAILED, reason: "user-verification", clearCookie };
  }
  if (Array.isArray(existingIds) && existingIds.includes(credential.id)) {
    return { ok: false, status: 409, error: PASSKEY_ALREADY_REGISTERED, reason: "duplicate", clearCookie };
  }

  const reported = Array.isArray(credential.transports) ? credential.transports : response.response?.transports;
  const saved = {
    id: credential.id,
    publicKey: toBase64Url(credential.publicKey),
    counter: credential.counter,
    transports: knownTransports(reported),
    rpId: challenge.rpId,
    name: sanitizePasskeyName(name),
    deviceType: verification.registrationInfo.credentialDeviceType === "multiDevice" ? "multiDevice" : "singleDevice",
    backedUp: verification.registrationInfo.credentialBackedUp === true,
  };
  return { ok: true, clearCookie, credential: saved, passkey: toPublicPasskey(saved) };
}

/**
 * @param {unknown} credential
 * @returns {Uint8Array | null}
 */
function credentialPublicKey(credential) {
  if (credential?.publicKey instanceof Uint8Array) return new Uint8Array(credential.publicKey);
  if (typeof credential?.publicKey === "string" && credential.publicKey) return fromBase64Url(credential.publicKey);
  return null;
}

/**
 * Consume the login challenge, then verify. No dashboard session is issued.
 * Missing and reused challenges do not count as credential guesses.
 * @param {object} input
 */
export async function verifyAuthenticationCeremony({
  challengeId,
  response,
  origin,
  configuredOrigins,
  trustLocalhost = false,
  effectiveMode,
  tunnelBlocked = false,
  mfaEnabled = false,
  lock = null,
  credential = null,
  secure = false,
  now = Date.now(),
} = {}) {
  const clearCookie = clearedChallengeCookie({ secure });
  const challenge = consumeChallenge(challengeId, "login", now);
  const base = { clearCookie, countsAsGuess: false, completeExistingMfa: false };

  if (lock?.locked === true) {
    const retryAfter = Number(lock.retryAfter) || 0;
    return {
      ...base,
      ok: false,
      status: 429,
      error: `Too many failed attempts. Try again in ${retryAfter}s.`,
      retryAfter,
      reason: "locked",
    };
  }

  const gate = passkeySignInGate({ effectiveMode, tunnelBlocked, mfaEnabled });
  if (!gate.allowed) return { ...base, ok: false, ...gate, reason: gate.status === 403 ? "tunnel" : "disabled" };
  if (!challenge) {
    return { ...base, ok: false, status: 400, error: PASSKEY_SIGN_IN_EXPIRED, reason: "expired" };
  }

  const fail = (reason) => ({
    ...base,
    ok: false,
    status: 401,
    error: PASSKEY_SIGN_IN_FAILED,
    reason,
    countsAsGuess: true,
  });

  const party = resolveParty({ origin, configuredOrigins, trustLocalhost });
  if (!party.ok) return fail("origin");
  if (party.party.rpId !== challenge.rpId || party.party.origin !== challenge.origin) return fail("origin-changed");
  if (!isResponseObject(response) || !isValidCredentialId(response.id)) return fail("malformed");
  const publicKey = credentialPublicKey(credential);
  if (!credential || credential.id !== response.id || !publicKey || credential.rpId !== challenge.rpId) {
    return fail("unknown-credential");
  }
  if (!Number.isSafeInteger(credential.counter) || credential.counter < 0) return fail("invalid-counter");

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: challenge.origin,
      expectedRPID: challenge.rpId,
      credential: {
        id: credential.id,
        publicKey,
        counter: credential.counter,
        transports: knownTransports(credential.transports),
      },
      requireUserVerification: true,
    });
  } catch (error) {
    return fail(classifyVerifyError(error));
  }
  if (!verification?.verified || !verification.authenticationInfo) return fail("signature");

  const decision = credentialCounterDecision(credential.counter, verification.authenticationInfo.newCounter);
  if (!decision.accept) return fail(decision.reason);
  if (verification.authenticationInfo.userVerified !== true) return fail("user-verification");

  return {
    ok: true,
    clearCookie,
    countsAsGuess: false,
    passkeyVerified: true,
    credentialId: credential.id,
    newCounter: decision.counter,
    completeExistingMfa: gate.completeExistingMfa,
  };
}
