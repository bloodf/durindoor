import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";
import {
  CHALLENGE_STORE_KEY,
  CHALLENGE_TTL_MS,
  MAX_PENDING_CHALLENGES,
  MAX_PENDING_PER_CLIENT,
  MAX_PENDING_REGISTER_CHALLENGES,
  PASSKEY_ALGORITHMS,
  PASSKEY_ORIGIN_ERROR,
  PASSKEY_ORIGIN_MISMATCH,
  PASSKEY_REGISTER_EXPIRED,
  PASSKEY_REGISTER_FAILED,
  PASSKEY_REGISTER_ORIGIN,
  PASSKEY_SIGN_IN_EXPIRED,
  PASSKEY_SIGN_IN_FAILED,
  PasskeyError,
  beginAuthentication,
  beginRegistration,
  clearChallenges,
  consumeChallenge,
  credentialCounterDecision,
  isValidCredentialId,
  pendingChallengeCount,
  publicOriginsFromConfig,
  resolveRelyingParty,
  sanitizePasskeyName,
  saveChallenge,
  toPublicPasskey,
  verifyAuthenticationCeremony,
  verifyRegistrationCeremony,
} from "../../src/lib/auth/passkey.js";
import {
  PASSKEY_LAST_REMOTE_ERROR,
  PASSKEY_SIGN_IN_DISABLED,
  PASSKEY_TUNNEL_BLOCKED,
  lastRemoteCredentialRemoval,
  passwordLoginAllowed,
  passkeySignInGate,
  readPasskeyModeOverride,
  requireEnrollmentSession,
  resolvePasskeyLoginState,
} from "../../src/lib/auth/passkeyMode.js";
import {
  lockedResponse,
  passkeyErrorResponse,
  passkeyJson,
  readJsonBody,
} from "../../src/lib/auth/passkeyResponses.js";

const CONFIGURED = ["https://router.example.com"];
const ORIGIN = "https://router.example.com";
const RP_ID = "router.example.com";
const SESSION = { sessionId: "session-1", sessionEpoch: "initial" };
const USER_ID = new Uint8Array(32).fill(0x11);
const CREDENTIAL_ID = Buffer.from("0123456789abcdef").toString("base64url");
const TEST_JWK = {
  kty: "EC",
  crv: "P-256",
  x: "euELPvk48MEPJjbohnalh4SAqlWWS28lCUBrjlVsinM",
  y: "gHHkx2wbA-b9ykTjRHeBQTEQGxq1xPtAUZCDL8nX1qE",
  d: "4lpSGTa1stdLxskSe_1HTeZw-LMW9fy3N8t6yZDNoF8",
};

const privateKey = crypto.createPrivateKey({ key: TEST_JWK, format: "jwk" });

function concat(parts) {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function coseKey() {
  return isoCBOR.encode(new Map([
    [1, 2],
    [3, -7],
    [-1, 1],
    [-2, Buffer.from(TEST_JWK.x, "base64url")],
    [-3, Buffer.from(TEST_JWK.y, "base64url")],
  ]));
}

function authenticatorData({ counter, uv, attested }) {
  const flags = 0x01 | (uv ? 0x04 : 0) | (attested ? 0x40 : 0);
  const counterBytes = Buffer.alloc(4);
  counterBytes.writeUInt32BE(counter);
  const parts = [
    new Uint8Array(crypto.createHash("sha256").update(RP_ID).digest()),
    Uint8Array.of(flags),
    new Uint8Array(counterBytes),
  ];
  if (attested) {
    const id = Buffer.from(CREDENTIAL_ID, "base64url");
    const length = Buffer.alloc(2);
    length.writeUInt16BE(id.length);
    parts.push(new Uint8Array(16), new Uint8Array(length), new Uint8Array(id), new Uint8Array(coseKey()));
  }
  return concat(parts);
}

function clientData(type, challenge, origin = ORIGIN) {
  return new TextEncoder().encode(JSON.stringify({
    type,
    challenge,
    origin,
    crossOrigin: false,
  }));
}

function signBytes(data) {
  return new Uint8Array(crypto.sign("sha256", Buffer.from(data), privateKey));
}

function attestationObject(fmt, authData, clientDataBytes) {
  const hash = crypto.createHash("sha256").update(clientDataBytes).digest();
  const attStmt = fmt === "packed"
    ? new Map([["alg", -7], ["sig", signBytes(concat([authData, new Uint8Array(hash)]))] ])
    : new Map();
  return isoBase64URL.fromBuffer(isoCBOR.encode(new Map([
    ["fmt", fmt],
    ["attStmt", attStmt],
    ["authData", authData],
  ])));
}

function registrationResponse({ challenge, counter = 0, uv = true, fmt = "packed", origin = ORIGIN }) {
  const client = clientData("webauthn.create", challenge, origin);
  const authData = authenticatorData({ counter, uv, attested: true });
  return {
    id: CREDENTIAL_ID,
    rawId: CREDENTIAL_ID,
    type: "public-key",
    response: {
      clientDataJSON: isoBase64URL.fromBuffer(client),
      attestationObject: attestationObject(fmt, authData, client),
      transports: ["internal", "not-a-transport"],
    },
    clientExtensionResults: {},
    authenticatorAttachment: "platform",
  };
}

function authenticationResponse({ challenge, counter, uv = true, origin = ORIGIN, credentialId = CREDENTIAL_ID }) {
  const client = clientData("webauthn.get", challenge, origin);
  const authData = authenticatorData({ counter, uv, attested: false });
  const hash = crypto.createHash("sha256").update(client).digest();
  return {
    id: credentialId,
    rawId: credentialId,
    type: "public-key",
    response: {
      clientDataJSON: isoBase64URL.fromBuffer(client),
      authenticatorData: isoBase64URL.fromBuffer(authData),
      signature: isoBase64URL.fromBuffer(signBytes(concat([authData, new Uint8Array(hash)]))),
      userHandle: isoBase64URL.fromBuffer(USER_ID),
    },
    clientExtensionResults: {},
    authenticatorAttachment: "platform",
  };
}

function trustInput(overrides = {}) {
  return { origin: ORIGIN, configuredOrigins: CONFIGURED, trustLocalhost: false, ...overrides };
}

beforeEach(() => {
  clearChallenges();
});

describe("relying party origin", () => {
  it("accepts an exact configured https origin and keeps a non-default port out of the RP ID", () => {
    expect(resolveRelyingParty(trustInput())).toEqual({
      rpId: RP_ID,
      origin: ORIGIN,
      localhost: false,
    });
    expect(resolveRelyingParty({
      origin: "https://router.example.com:8443",
      configuredOrigins: ["https://router.example.com:8443"],
      trustLocalhost: false,
    })).toEqual({
      rpId: RP_ID,
      origin: "https://router.example.com:8443",
      localhost: false,
    });
  });

  it("reads only operator base URLs and ignores host-like configuration", () => {
    expect(publicOriginsFromConfig({
      BASE_URL: "https://router.example.com/dashboard",
      NEXT_PUBLIC_BASE_URL: "https://router.example.com",
      HOST: "https://evil.example",
      "X-Forwarded-Host": "evil.example",
    })).toEqual([ORIGIN]);
    expect(publicOriginsFromConfig({ BASE_URL: "not a url", NEXT_PUBLIC_BASE_URL: "" })).toEqual([]);
  });

  it("accepts localhost only when trusted localhost is explicit", () => {
    expect(resolveRelyingParty({
      origin: "http://localhost:20128",
      configuredOrigins: [],
      trustLocalhost: true,
    })).toEqual({ rpId: "localhost", origin: "http://localhost:20128", localhost: true });
    expect(resolveRelyingParty({
      origin: "http://router.localhost:20128",
      configuredOrigins: [],
      trustLocalhost: true,
    }).rpId).toBe("router.localhost");
  });

  it("rejects absent, malformed, insecure, IP, and unconfigured origins", () => {
    expect(() => resolveRelyingParty(trustInput({ origin: undefined }))).toThrow(PASSKEY_ORIGIN_ERROR);
    expect(() => resolveRelyingParty(trustInput({ origin: "null" }))).toThrow(PASSKEY_ORIGIN_ERROR);
    expect(() => resolveRelyingParty(trustInput({ origin: "https://router.example.com/path" }))).toThrow(PASSKEY_ORIGIN_ERROR);
    expect(() => resolveRelyingParty(trustInput({ origin: "http://router.example.com" }))).toThrow(PASSKEY_ORIGIN_ERROR);
    expect(() => resolveRelyingParty({
      origin: "https://127.0.0.1",
      configuredOrigins: ["https://127.0.0.1"],
      trustLocalhost: true,
    })).toThrow(PASSKEY_ORIGIN_ERROR);
    expect(() => resolveRelyingParty(trustInput({ origin: "https://evil.example" }))).toThrow(PasskeyError);
    try {
      resolveRelyingParty(trustInput({ origin: "https://evil.example" }));
    } catch (error) {
      expect(error).toMatchObject({ message: PASSKEY_ORIGIN_MISMATCH, status: 403 });
    }
  });

  it("does not treat a configured localhost origin as trusted without the flag", () => {
    expect(() => resolveRelyingParty({
      origin: "http://localhost:20128",
      configuredOrigins: ["http://localhost:20128"],
      trustLocalhost: false,
    })).toThrow(PASSKEY_ORIGIN_MISMATCH);
  });
});

describe("challenge pools", () => {
  const login = { challenge: "login-challenge", type: "login", rpId: RP_ID, origin: ORIGIN };
  const registration = {
    challenge: "register-challenge",
    type: "register",
    rpId: RP_ID,
    origin: ORIGIN,
    sessionId: SESSION.sessionId,
    sessionEpoch: SESSION.sessionEpoch,
  };

  it("returns a login challenge once", () => {
    const id = saveChallenge(login);
    expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(consumeChallenge(id, "login")).toMatchObject({ challenge: "login-challenge", rpId: RP_ID });
    expect(consumeChallenge(id, "login")).toBeNull();
  });

  it("burns a challenge when the type is wrong", () => {
    const id = saveChallenge(login);
    expect(consumeChallenge(id, "register", Date.now(), SESSION)).toBeNull();
    expect(consumeChallenge(id, "login")).toBeNull();
  });

  it("expires at the five-minute boundary and prunes on the next save", () => {
    const now = 1_000_000;
    const id = saveChallenge(login, now);
    expect(consumeChallenge(id, "login", now + CHALLENGE_TTL_MS - 1)).toMatchObject({ challenge: "login-challenge" });
    const expired = saveChallenge(login, now);
    expect(consumeChallenge(expired, "login", now + CHALLENGE_TTL_MS)).toBeNull();
    expect(pendingChallengeCount()).toBe(0);
    saveChallenge(login, now);
    saveChallenge(login, now + CHALLENGE_TTL_MS + 1);
    expect(pendingChallengeCount("login")).toBe(1);
  });

  it("rejects missing and oversized ids", () => {
    expect(consumeChallenge(undefined, "login")).toBeNull();
    expect(consumeChallenge("", "login")).toBeNull();
    expect(consumeChallenge("x".repeat(129), "login")).toBeNull();
  });

  it("caps each pool and lets one client displace only its own entries", () => {
    const first = saveChallenge(login);
    for (let i = 0; i < MAX_PENDING_CHALLENGES; i += 1) saveChallenge(login);
    expect(pendingChallengeCount("login")).toBe(MAX_PENDING_CHALLENGES);
    expect(consumeChallenge(first, "login")).toBeNull();

    clearChallenges();
    const owner = saveChallenge({ ...login, client: "198.51.100.7" });
    for (let i = 0; i < MAX_PENDING_CHALLENGES; i += 1) saveChallenge({ ...login, client: "203.0.113.66" });
    expect(pendingChallengeCount("login")).toBe(1 + MAX_PENDING_PER_CLIENT);
    expect(consumeChallenge(owner, "login")).toMatchObject({ challenge: "login-challenge" });

    clearChallenges();
    for (let i = 0; i < MAX_PENDING_PER_CLIENT * 2; i += 1) saveChallenge({ ...login, client: "unknown" });
    expect(pendingChallengeCount("login")).toBe(MAX_PENDING_PER_CLIENT * 2);
  });

  it("keeps registration challenges out of the login pool and binds the session epoch", () => {
    const id = saveChallenge({ ...registration, client: "198.51.100.7" });
    for (let i = 0; i < MAX_PENDING_CHALLENGES; i += 1) saveChallenge(login);
    expect(pendingChallengeCount("register")).toBe(1);
    expect(consumeChallenge(id, "register", Date.now(), { sessionId: SESSION.sessionId, sessionEpoch: "rotated" })).toBeNull();
    expect(consumeChallenge(id, "register", Date.now(), SESSION)).toBeNull();
    expect(globalThis[CHALLENGE_STORE_KEY].register.size).toBe(0);

    const capped = [];
    for (let i = 0; i < MAX_PENDING_REGISTER_CHALLENGES + 5; i += 1) capped.push(saveChallenge(registration));
    expect(pendingChallengeCount("register")).toBe(MAX_PENDING_REGISTER_CHALLENGES);
    expect(consumeChallenge(capped[0], "register", Date.now(), SESSION)).toBeNull();
    expect(consumeChallenge(capped.at(-1), "register", Date.now(), SESSION)).toMatchObject({ type: "register" });
  });

  it("refuses a registration challenge without a canonical session", () => {
    expect(() => saveChallenge({ challenge: "c", type: "register", rpId: RP_ID, origin: ORIGIN })).toThrow(PasskeyError);
  });
});

describe("cookies and credential display", () => {
  it("sets a strict HttpOnly challenge cookie and clears it on the same path", async () => {
    const started = await beginAuthentication({ ...trustInput(), secure: true });
    expect(started.ok).toBe(true);
    expect(started.cookie).toEqual({
      name: "passkey_challenge",
      value: started.challengeId,
      options: {
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/api/auth/passkey",
        maxAge: 300,
      },
    });
    expect(started.cookie.value).not.toBe(started.options.challenge);
    const finished = await verifyAuthenticationCeremony({
      ...trustInput(),
      challengeId: started.challengeId,
      secure: true,
      effectiveMode: "on",
    });
    expect(finished.clearCookie).toEqual({
      name: "passkey_challenge",
      value: "",
      options: {
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/api/auth/passkey",
        maxAge: 0,
      },
    });
  });

  it("sanitizes names, validates ids, and hides credential secrets", () => {
    expect(sanitizePasskeyName("  MacBook  ")).toBe("MacBook");
    expect(sanitizePasskeyName("")).toBe("Passkey");
    expect(sanitizePasskeyName(42)).toBe("Passkey");
    expect(sanitizePasskeyName("a\u0000b\nc")).toBe("abc");
    expect(sanitizePasskeyName("x".repeat(100))).toHaveLength(64);
    expect(isValidCredentialId(CREDENTIAL_ID)).toBe(true);
    expect(isValidCredentialId("a/b")).toBe(false);
    expect(isValidCredentialId("")).toBe(false);
    const published = toPublicPasskey({
      id: CREDENTIAL_ID,
      name: "MacBook",
      rpId: RP_ID,
      publicKey: "secret-key",
      counter: 9,
      transports: ["internal"],
    });
    expect(published).toEqual({
      id: CREDENTIAL_ID,
      name: "MacBook",
      rpId: RP_ID,
      deviceType: undefined,
      backedUp: undefined,
      createdAt: undefined,
      lastUsedAt: undefined,
    });
    expect(JSON.stringify(published)).not.toContain("secret-key");
  });
});

describe("passkey mode policy", () => {
  it("keeps off, on, and only, and ignores an override that does not loosen", () => {
    expect(readPasskeyModeOverride({ PASSKEY_MODE_OVERRIDE: "only" })).toBeNull();
    expect(readPasskeyModeOverride({ PASSKEY_MODE_OVERRIDE: "on" })).toBe("on");
    expect(readPasskeyModeOverride({})).toBeNull();
    expect(resolvePasskeyLoginState({ settings: { passkeyMode: "off" }, override: "on" })).toMatchObject({
      mode: "off",
      effectiveMode: "off",
      available: false,
      reason: null,
      passkeyLoginAllowed: false,
      passwordLoginAllowed: true,
    });
    expect(resolvePasskeyLoginState({
      settings: { passkeyMode: "on" },
      credentialCount: 2,
      remoteCredentialCount: 2,
    })).toMatchObject({
      mode: "on",
      effectiveMode: "on",
      available: true,
      reason: null,
      passkeyLoginAllowed: true,
      passwordLoginAllowed: true,
    });
  });

  it("loosens only through the override and falls back for an empty import or no remote credential", () => {
    expect(resolvePasskeyLoginState({
      settings: { passkeyMode: "only" },
      override: "on",
      credentialCount: 1,
      remoteCredentialCount: 1,
    })).toMatchObject({ effectiveMode: "on", reason: "override", passkeyLoginAllowed: true });
    expect(resolvePasskeyLoginState({
      settings: { passkeyMode: "only" },
      override: "off",
      credentialCount: 1,
      remoteCredentialCount: 1,
    })).toMatchObject({ effectiveMode: "off", reason: "override", available: false, passkeyLoginAllowed: false });
    expect(resolvePasskeyLoginState({ settings: { passkeyMode: "only" }, credentialCount: 0, remoteCredentialCount: 0 }))
      .toMatchObject({ effectiveMode: "on", reason: "empty-import", available: false, passwordLoginAllowed: true });
    expect(resolvePasskeyLoginState({ settings: { passkeyMode: "only" }, credentialCount: 1, remoteCredentialCount: 0 }))
      .toMatchObject({ effectiveMode: "on", reason: "no-remote-passkey", available: true });
    expect(resolvePasskeyLoginState({
      settings: { passkeyMode: "only" },
      credentialCount: 1,
      remoteCredentialCount: 1,
    })).toMatchObject({ effectiveMode: "only", reason: null, passwordLoginAllowed: false, passkeyLoginAllowed: true });
  });

  it("turns passkey sign-in off under SSO and keeps password recovery local", () => {
    expect(resolvePasskeyLoginState({
      settings: { passkeyMode: "only" },
      ssoEnforced: true,
      credentialCount: 2,
      remoteCredentialCount: 2,
      trustedLocal: true,
    })).toMatchObject({
      effectiveMode: "off",
      reason: "sso",
      ssoEnforced: true,
      passkeyLoginAllowed: false,
      passwordLoginAllowed: false,
    });
    expect(passwordLoginAllowed({ effectiveMode: "only", trustedLocal: true })).toBe(true);
    expect(passwordLoginAllowed({ effectiveMode: "only", trustedLocal: false })).toBe(false);
    expect(passwordLoginAllowed({ effectiveMode: "only", trustedLocal: true, ssoEnforced: true })).toBe(false);
    expect(passkeySignInGate({ effectiveMode: "off" })).toEqual({
      allowed: false,
      status: 404,
      error: PASSKEY_SIGN_IN_DISABLED,
      completeExistingMfa: false,
    });
    expect(passkeySignInGate({ effectiveMode: "on", tunnelBlocked: true })).toEqual({
      allowed: false,
      status: 403,
      error: PASSKEY_TUNNEL_BLOCKED,
      completeExistingMfa: false,
    });
    expect(passkeySignInGate({ effectiveMode: "on", mfaEnabled: true }).completeExistingMfa).toBe(true);
    expect(passkeySignInGate({ effectiveMode: "only", mfaEnabled: false }).completeExistingMfa).toBe(false);
  });

  it("protects the last remote credential and still requires a session when login is disabled", () => {
    expect(lastRemoteCredentialRemoval({ mode: "only", rpId: RP_ID, remoteCredentialCount: 1 })).toEqual({
      allowed: false,
      status: 409,
      error: PASSKEY_LAST_REMOTE_ERROR,
    });
    expect(lastRemoteCredentialRemoval({ mode: "only", rpId: "localhost", remoteCredentialCount: 1 }).allowed).toBe(true);
    expect(lastRemoteCredentialRemoval({ mode: "on", rpId: RP_ID, remoteCredentialCount: 1 }).allowed).toBe(true);
    expect(lastRemoteCredentialRemoval({ mode: "only", rpId: RP_ID, remoteCredentialCount: 2 }).allowed).toBe(true);
    expect(requireEnrollmentSession(null)).toEqual({ ok: false, status: 401, error: "Unauthorized" });
    expect(requireEnrollmentSession({ sessionId: "session-1", requireLogin: false })).toEqual({
      ok: false,
      status: 401,
      error: "Unauthorized",
    });
    expect(requireEnrollmentSession(SESSION)).toEqual({ ok: true, ...SESSION });
  });
});

describe("WebAuthn verifier", () => {
  async function register({ fmt = "packed", counter = 0, uv = true, session = SESSION, existingIds = [] } = {}) {
    const started = await beginRegistration({
      ...trustInput(),
      session,
      userId: USER_ID,
      secure: true,
    });
    expect(started.ok).toBe(true);
    const verified = await verifyRegistrationCeremony({
      ...trustInput(),
      challengeId: started.challengeId,
      response: registrationResponse({ challenge: started.options.challenge, counter, uv, fmt }),
      session,
      name: " MacBook ",
      existingIds,
      secure: true,
    });
    return { started, verified };
  }

  it("offers UV-required discoverable options for the configured RP", async () => {
    const started = await beginRegistration({ ...trustInput(), session: SESSION, userId: USER_ID });
    expect(started.options).toMatchObject({
      rp: { name: "DurinDoor", id: RP_ID },
      user: { name: "admin", displayName: "DurinDoor admin", id: Buffer.from(USER_ID).toString("base64url") },
      attestation: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    expect(started.options.pubKeyCredParams.map((param) => param.alg)).toEqual(PASSKEY_ALGORITHMS);
    const login = await beginAuthentication(trustInput());
    expect(login.options).toMatchObject({
      rpId: RP_ID,
      userVerification: "required",
      allowCredentials: [],
    });
  });

  it("verifies a packed registration and a signed authentication, including a zero counter", async () => {
    const registered = await register({ fmt: "packed", counter: 0 });
    expect(registered.verified).toMatchObject({
      ok: true,
      credential: {
        id: CREDENTIAL_ID,
        rpId: RP_ID,
        counter: 0,
        transports: ["internal"],
        name: "MacBook",
        deviceType: "singleDevice",
        backedUp: false,
      },
    });
    expect(registered.verified.passkey.publicKey).toBeUndefined();
    expect(registered.verified.token).toBeUndefined();

    const started = await beginAuthentication(trustInput());
    const signedIn = await verifyAuthenticationCeremony({
      ...trustInput(),
      challengeId: started.challengeId,
      response: authenticationResponse({ challenge: started.options.challenge, counter: 0 }),
      effectiveMode: "on",
      mfaEnabled: true,
      credential: registered.verified.credential,
    });
    expect(signedIn).toMatchObject({
      ok: true,
      passkeyVerified: true,
      newCounter: 0,
      credentialId: CREDENTIAL_ID,
      countsAsGuess: false,
      completeExistingMfa: true,
    });
    expect(signedIn.session).toBeUndefined();
    expect(signedIn.token).toBeUndefined();
    expect(credentialCounterDecision(0, 0)).toEqual({ accept: true, counter: 0, reason: "zero-counter" });
  });

  it("verifies a none attestation and advances a nonzero counter", async () => {
    const registered = await register({ fmt: "none", counter: 4 });
    expect(registered.verified.ok).toBe(true);
    expect(registered.verified.credential.counter).toBe(4);
    const started = await beginAuthentication(trustInput());
    const signedIn = await verifyAuthenticationCeremony({
      ...trustInput(),
      challengeId: started.challengeId,
      response: authenticationResponse({ challenge: started.options.challenge, counter: 5 }),
      effectiveMode: "only",
      credential: { ...registered.verified.credential, counter: 4 },
    });
    expect(signedIn).toMatchObject({ ok: true, newCounter: 5, completeExistingMfa: false });
  });

  it("rejects a bad signature, missing UV, replay, and rollback with the real verifier", async () => {
    const registered = await register({ counter: 4 });
    const credential = { ...registered.verified.credential, counter: 4 };
    const started = await beginAuthentication(trustInput());
    const badSignature = authenticationResponse({ challenge: started.options.challenge, counter: 5 });
    badSignature.response.signature = `${badSignature.response.signature.slice(0, -2)}AA`;
    const rejected = await verifyAuthenticationCeremony({
      ...trustInput(),
      challengeId: started.challengeId,
      response: badSignature,
      effectiveMode: "on",
      credential,
    });
    expect(rejected).toMatchObject({ ok: false, status: 401, error: PASSKEY_SIGN_IN_FAILED, reason: "signature", countsAsGuess: true });

    const reused = await verifyAuthenticationCeremony({
      ...trustInput(),
      challengeId: started.challengeId,
      response: authenticationResponse({ challenge: started.options.challenge, counter: 5 }),
      effectiveMode: "on",
      credential,
    });
    expect(reused).toMatchObject({ ok: false, status: 400, error: PASSKEY_SIGN_IN_EXPIRED, reason: "expired", countsAsGuess: false });

    const uv = await beginAuthentication(trustInput());
    const missingUv = await verifyAuthenticationCeremony({
      ...trustInput(),
      challengeId: uv.challengeId,
      response: authenticationResponse({ challenge: uv.options.challenge, counter: 5, uv: false }),
      effectiveMode: "on",
      credential,
    });
    expect(missingUv).toMatchObject({ ok: false, reason: "user-verification", countsAsGuess: true });

    const replay = await beginAuthentication(trustInput());
    const replayed = await verifyAuthenticationCeremony({
      ...trustInput(),
      challengeId: replay.challengeId,
      response: authenticationResponse({ challenge: replay.options.challenge, counter: 4 }),
      effectiveMode: "on",
      credential,
    });
    expect(replayed).toMatchObject({ ok: false, reason: "counter", countsAsGuess: true });

    const rollback = await beginAuthentication(trustInput());
    const rolled = await verifyAuthenticationCeremony({
      ...trustInput(),
      challengeId: rollback.challengeId,
      response: authenticationResponse({ challenge: rollback.options.challenge, counter: 3 }),
      effectiveMode: "on",
      credential,
    });
    expect(rolled).toMatchObject({ ok: false, reason: "counter" });
    expect(credentialCounterDecision(4, 4).reason).toBe("replay");
    expect(credentialCounterDecision(4, 3).reason).toBe("rollback");
    expect(credentialCounterDecision(4, 0).reason).toBe("rollback");
    expect(credentialCounterDecision(0, 5)).toEqual({ accept: true, counter: 5, reason: "advanced" });
  });

  it("rejects registration without UV and burns the challenge after a failed verification", async () => {
    const started = await beginRegistration({ ...trustInput(), session: SESSION, userId: USER_ID });
    const failed = await verifyRegistrationCeremony({
      ...trustInput(),
      challengeId: started.challengeId,
      response: registrationResponse({ challenge: started.options.challenge, uv: false }),
      session: SESSION,
    });
    expect(failed).toMatchObject({ ok: false, status: 400, error: PASSKEY_REGISTER_FAILED, reason: "user-verification" });
    const again = await verifyRegistrationCeremony({
      ...trustInput(),
      challengeId: started.challengeId,
      response: registrationResponse({ challenge: started.options.challenge }),
      session: SESSION,
    });
    expect(again).toMatchObject({ ok: false, status: 400, error: PASSKEY_REGISTER_EXPIRED, reason: "expired" });
  });

  it("rejects a changed origin, a rotated epoch, and a missing session", async () => {
    const started = await beginRegistration({ ...trustInput(), session: SESSION, userId: USER_ID });
    const changed = await verifyRegistrationCeremony({
      ...trustInput({ origin: "https://other.example", configuredOrigins: ["https://other.example"] }),
      challengeId: started.challengeId,
      response: registrationResponse({ challenge: started.options.challenge }),
      session: SESSION,
    });
    expect(changed).toMatchObject({ ok: false, status: 400, error: PASSKEY_REGISTER_ORIGIN, reason: "origin-changed" });

    const next = await beginRegistration({ ...trustInput(), session: SESSION, userId: USER_ID });
    const rotated = await verifyRegistrationCeremony({
      ...trustInput(),
      challengeId: next.challengeId,
      response: registrationResponse({ challenge: next.options.challenge }),
      session: { sessionId: SESSION.sessionId, sessionEpoch: "rotated" },
    });
    expect(rotated).toMatchObject({ ok: false, status: 400, error: PASSKEY_REGISTER_EXPIRED, reason: "expired" });
    const original = await verifyRegistrationCeremony({
      ...trustInput(),
      challengeId: next.challengeId,
      response: registrationResponse({ challenge: next.options.challenge }),
      session: SESSION,
    });
    expect(original.reason).toBe("expired");

    const denied = await beginRegistration({ ...trustInput(), session: null, userId: USER_ID });
    expect(denied).toEqual({ ok: false, status: 401, error: "Unauthorized" });
  });

  it("does not count disabled, tunneled, or expired sign-in as a credential guess", async () => {
    const registered = await register();
    const credential = registered.verified.credential;
    const disabled = await beginAuthentication(trustInput());
    expect(await verifyAuthenticationCeremony({
      ...trustInput(),
      challengeId: disabled.challengeId,
      response: authenticationResponse({ challenge: disabled.options.challenge, counter: 1 }),
      effectiveMode: "off",
      credential,
    })).toMatchObject({ ok: false, status: 404, error: PASSKEY_SIGN_IN_DISABLED, countsAsGuess: false });

    const tunneled = await beginAuthentication(trustInput());
    expect(await verifyAuthenticationCeremony({
      ...trustInput(),
      challengeId: tunneled.challengeId,
      response: authenticationResponse({ challenge: tunneled.options.challenge, counter: 1 }),
      effectiveMode: "on",
      tunnelBlocked: true,
      credential,
    })).toMatchObject({ ok: false, status: 403, error: PASSKEY_TUNNEL_BLOCKED, countsAsGuess: false });

    const locked = await beginAuthentication(trustInput());
    expect(await verifyAuthenticationCeremony({
      ...trustInput(),
      challengeId: locked.challengeId,
      lock: { locked: true, retryAfter: 12 },
      effectiveMode: "on",
      credential,
    })).toMatchObject({ ok: false, status: 429, retryAfter: 12, countsAsGuess: false, reason: "locked" });
  });
});

describe("response mapping", () => {
  it("returns no-store JSON and does not copy an unexpected error into the body", async () => {
    expect(passkeyJson({ ok: true })).toEqual({
      status: 200,
      body: { ok: true },
      headers: { "Cache-Control": "no-store" },
    });
    expect(lockedResponse({ retryAfter: 12 })).toEqual({
      status: 429,
      body: { error: "Too many failed attempts. Try again in 12s.", retryAfter: 12 },
      headers: { "Cache-Control": "no-store", "Retry-After": "12" },
    });
    expect(passkeyErrorResponse(new PasskeyError("nope", 403), "fallback")).toEqual({
      status: 403,
      body: { error: "nope" },
      headers: { "Cache-Control": "no-store" },
    });
    const hidden = passkeyErrorResponse(new Error("secret-token"), "Passkey sign-in is unavailable");
    expect(hidden).toEqual({
      status: 500,
      body: { error: "Passkey sign-in is unavailable" },
      headers: { "Cache-Control": "no-store" },
    });
    expect(JSON.stringify(hidden)).not.toContain("secret-token");
    expect(await readJsonBody({ json: async () => ({ name: "MacBook" }) })).toEqual({ name: "MacBook" });
    expect(await readJsonBody({ json: async () => ["nope"] })).toEqual({});
    expect(await readJsonBody({ json: async () => { throw new Error("secret-token"); } })).toEqual({});
  });
});

describe("protocol stage boundary", () => {
  it("does not import session, database, SSO, tunnel, limiter, or Next routes", () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    const forbidden = /dashboardSession|localDb|next\/server|passkeysRepo|@\/lib\/db|ssoPolicy|tunnelAccess|loginLimiter|headers\.get/;
    for (const relative of ["src/lib/auth/passkey.js", "src/lib/auth/passkeyMode.js", "src/lib/auth/passkeyResponses.js"]) {
      const source = fs.readFileSync(path.join(root, relative), "utf8");
      expect(source).not.toMatch(forbidden);
    }
    expect(fs.readFileSync(path.join(root, "src/lib/auth/passkeyMode.js"), "utf8")).not.toMatch(/process\.env/);
  });
});
