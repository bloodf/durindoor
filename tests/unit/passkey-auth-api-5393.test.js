import crypto from "node:crypto";
import { isoCBOR, isoBase64URL } from "@simplewebauthn/server/helpers";
import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ settings: {}, session: null, jar: new Map(), rows: [], counter: 0, mfa: false }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (k) => state.jar.has(k) ? { value: state.jar.get(k) } : undefined,
  set: (k, v) => state.jar.set(k, v), delete: (k) => state.jar.delete(k) }) }));
vi.mock('@/lib/localDb', () => ({ getSettings: async () => state.settings, updateSettings: async (patch) => {
  Object.assign(state.settings, typeof patch === 'function' ? patch(state.settings) : patch); return { ...state.settings };
} }));
vi.mock('@/lib/auth/dashboardSession', () => ({ getDashboardAuthSession: async () => state.session,
  shouldUseSecureCookie: () => true, isUsingDefaultPassword: async () => false,
  verifyDashboardPassword: async (p) => p === 'correct', setDashboardAuthCookie: vi.fn(async (_s, _r, claims) => { state.claims = claims; }) }));
vi.mock('@/lib/auth/mfa', () => ({ isMfaEnabled: () => state.mfa, verifySecondFactor: async (code) => ({ ok: code === '123456' }) }));
vi.mock('@/dashboardGuard', () => ({ isLocalRequest: () => false }));
vi.mock('@/lib/auth/oidc', () => ({ isPasswordLoginAllowed: (s) => s.authMode !== 'sso', isOidcConfigured: () => false, isOidcAuthMode: () => false }));
vi.mock('@/lib/db/driver', () => ({ getAdapter: async () => ({ driver: 'sqlite' }) }));
vi.mock('@/lib/db/repos/passkeysRepo', () => ({
  getPasskeys: async () => state.rows.map(({publicKey, counter, transports, ...rest}) => rest),
  countPasskeys: async () => state.rows.length, countRemotePasskeys: async () => state.rows.filter((p) => p.rpId !== 'localhost').length,
  countRemotePasskeysSync: () => state.rows.filter((p) => p.rpId !== 'localhost').length,
  getPasskeyById: async (id) => state.rows.find((p) => p.id === id),
  createPasskey: async (p) => { state.rows.push(p); return { ok: true, passkey: { id: p.id, name: p.name } }; },
  commitVerifiedPasskeyCounter: async ({ newCounter }) => { state.counter = newCounter; return { ok: true }; },
  passkeySessionAllows: async ({ passkeyId }) => ({ allowed: state.rows.some((p) => p.id === passkeyId) }),
  renamePasskey: async (id, name) => state.rows.some((p) => p.id === id) ? { ok: true, passkey: {id, name} } : {ok:false,status:404},
  deletePasskey: async (id) => { state.rows = state.rows.filter((p) => p.id !== id); return { ok:true }; },
}));
// External verifier boundary only. These results do not prove signature verification.
vi.mock('@simplewebauthn/server', async (importOriginal) => { const actual = await importOriginal(); return ({
  generateRegistrationOptions: vi.fn(async () => ({ challenge: 'registration', user: { id: 'admin' } })),
  generateAuthenticationOptions: vi.fn(async () => ({ challenge: 'authentication', allowCredentials: [] })),
  verifyRegistrationResponse: vi.fn(async (input) => state.realVerifier ? actual.verifyRegistrationResponse(input) : ({ verified: true, registrationInfo: { userVerified: true,
    credential: { id: 'Y3JlZA', publicKey: new Uint8Array([1,2,3]), counter: 0 } } })),
  verifyAuthenticationResponse: vi.fn(async (input) => state.realVerifier ? actual.verifyAuthenticationResponse(input) : ({ verified: true, authenticationInfo: { userVerified: true, newCounter: 0 } })),
}); });
import { POST as registerOptions } from '../../src/app/api/auth/passkey/register/options/route.js';
import { POST as registerVerify } from '../../src/app/api/auth/passkey/register/verify/route.js';
import { POST as loginOptions } from '../../src/app/api/auth/passkey/login/options/route.js';
import { POST as loginVerify } from '../../src/app/api/auth/passkey/login/verify/route.js';
import { GET as list } from '../../src/app/api/auth/passkey/credentials/route.js';
import { PATCH as rename, DELETE as remove } from '../../src/app/api/auth/passkey/credentials/[id]/route.js';
import { changeMode, loginState } from '../../src/app/api/auth/passkey/service.js';
import { GET as authStatus } from '../../src/app/api/auth/status/route.js';
import { checkLock, recordSuccess } from '../../src/lib/auth/loginLimiter.js';
import { clearChallenges } from '../../src/lib/auth/passkey.js';
import { verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
const req = (body = {}, origin = 'https://admin.example') => new Request('https://internal.invalid/api/auth/passkey', {
  method: 'POST', headers: origin ? { origin, host: 'attacker.example' } : { host: 'admin.example' }, body: JSON.stringify(body),
});
const credential = () => ({ id: 'Y3JlZA', publicKey: 'AQID', counter: 0, rpId: 'admin.example', name: 'Key' });
beforeEach(() => {
  recordSuccess('unknown'); vi.clearAllMocks(); state.realVerifier = false; clearChallenges(); state.jar.clear(); state.jar.set('auth_token', 'canonical-cookie');
  state.settings = { password: 'hash', passwordSessionEpoch: 'epoch', passkeyMode: 'on', requireLogin: false };
  state.session = { passwordSessionEpoch: 'epoch' }; state.rows = []; state.claims = null; state.mfa = false;
  process.env.BASE_URL = 'https://admin.example'; delete process.env.NEXT_PUBLIC_BASE_URL; delete process.env.PASSKEY_MODE_OVERRIDE;
});
describe('actual passkey route adapters', () => {
  it('requires a canonical session even on an open dashboard', async () => {
    state.session = null;
    for (const handler of [registerOptions, registerVerify, list]) expect((await handler(req())).status).toBe(401);
    expect((await remove(req(), { params: Promise.resolve({id:'Y3JlZA'}) })).status).toBe(401);
  });
  it('requires existing password and MFA reauthentication with canonical fields', async () => {
    const response = await registerOptions(req()); expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({code:'REAUTH_REQUIRED',fields:['passkeyRegistration'],mfaRequired:false});
    state.mfa = true;
    expect((await registerOptions(req({currentPassword:'correct'}))).status).toBe(401);
    state.settings.password = null;
    expect((await registerOptions(req())).status).toBe(403);
  });
  it('returns raw options, inserts verified credentials and consumes registration once', async () => {
    const options = await registerOptions(req({currentPassword:'correct'}));
    expect(await options.json()).toEqual({challenge:'registration',user:{id:'admin'}});
    expect(options.headers.get('cache-control')).toBe('no-store');
    const verify = () => registerVerify(req({response:{id:'Y3JlZA'},name:'My key'}));
    expect((await verify()).status).toBe(200); expect(state.rows[0].name).toBe('My key');
    expect((await verify()).status).toBe(400);
    expect(verifyRegistrationResponse).toHaveBeenCalledWith(expect.objectContaining({requireUserVerification:true,expectedOrigin:'https://admin.example'}));
  });
  it('rejects missing and spoofed origins despite Host', async () => {
    expect((await loginOptions(req({}, null))).status).toBe(400);
    expect((await loginOptions(req({}, 'https://attacker.example'))).status).toBe(403);
  });
  it('binds registration to the canonical cookie digest and epoch', async () => {
    await registerOptions(req({currentPassword:'correct'})); state.jar.set('auth_token', 'different-cookie');
    expect((await registerVerify(req({response:{id:'Y3JlZA'}}))).status).toBe(400);
  });
  it('logs in with discoverable options, zero counter and existing cookie claims', async () => {
    state.rows = [credential()];
    expect(await (await loginOptions(req())).json()).toEqual({challenge:'authentication',allowCredentials:[]});
    expect((await loginVerify(req({response:{id:'Y3JlZA'}}))).status).toBe(200);
    expect(state.claims).toMatchObject({passkey:true,passkeyId:'Y3JlZA',passwordSessionEpoch:'epoch'});
    expect(verifyAuthenticationResponse).toHaveBeenCalledWith(expect.objectContaining({requireUserVerification:true}));
    expect((await loginVerify(req({response:{id:'Y3JlZA'}}))).status).toBe(400);
  });
  it('consumes failed UV verification and never grants a session', async () => {
    state.rows = [credential()]; await loginOptions(req());
    verifyAuthenticationResponse.mockResolvedValueOnce({verified:true,authenticationInfo:{userVerified:false,newCounter:0}});
    expect((await loginVerify(req({response:{id:'Y3JlZA'}}))).status).toBe(401);
    expect((await loginVerify(req({response:{id:'Y3JlZA'}}))).status).toBe(400); expect(state.claims).toBeNull();
  });
  it('does not weaken MFA while continuation ownership is unavailable', async () => {
    state.rows = [credential()]; state.mfa = true; await loginOptions(req());
    expect((await loginVerify(req({response:{id:'Y3JlZA'}}))).status).toBe(503); expect(state.claims).toBeNull();
  });
  it('lists only public metadata and uses canonical rename/delete paths', async () => {
    state.rows = [credential()]; const response = await (await list(req())).json();
    expect(response.passkeys[0]).not.toHaveProperty('publicKey'); expect(response.maxPasskeys).toBe(20);
    expect((await rename(req({name:'Renamed'}), {params:Promise.resolve({id:'Y3JlZA'})})).status).toBe(200);
    expect((await remove(req(), {params:Promise.resolve({id:'Y3JlZA'})})).status).toBe(200);
  });
  it('denies SSO-only and tunnel admission', async () => {
    state.settings.authMode = 'sso'; expect((await loginOptions(req())).status).toBe(404);
    delete state.settings.authMode; state.settings.tunnelUrl = 'https://admin.example';
    expect((await loginOptions(req())).status).toBe(403);
  });
  it('enforces dedicated mode validation before writes or epoch rotation', async () => {
    expect((await changeMode(req(),{passkeyMode:'only',autoCheckin:true,currentPassword:'correct'})).status).toBe(400);
    expect(state.settings.passwordSessionEpoch).toBe('epoch');
    await expect(changeMode(req(),{passkeyMode:'only',currentPassword:'correct'})).rejects.toMatchObject({status:409});
    state.rows = [credential()];
    const result = await changeMode(req(),{passkeyMode:'only',currentPassword:'correct'});
    expect(result.settings.passkeyMode).toBe('only'); expect(state.settings.passwordSessionEpoch).not.toBe('epoch');
  });
  it('recovers empty imports and permits only loosening overrides', async () => {
    state.settings.passkeyMode='only'; expect(await loginState(req())).toMatchObject({effectiveMode:'on',reason:'empty-import'});
    state.rows=[credential()]; process.env.PASSKEY_MODE_OVERRIDE='off'; expect(await loginState(req())).toMatchObject({effectiveMode:'off'});
    state.settings.passkeyMode='off'; process.env.PASSKEY_MODE_OVERRIDE='on'; expect(await loginState(req())).toMatchObject({effectiveMode:'off'});
  });
});

const ORIGIN = "https://admin.example";
const RP_ID = "admin.example";
const CREDENTIAL_ID = "Y3JlZA";
const USER_ID = new Uint8Array(32).fill(17);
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


it('routes a synthetic signed enrollment and authentication through the maintained verifier', async () => {
  state.realVerifier = true;
  const options = await (await registerOptions(req({currentPassword:'correct'}))).json();
  const enrolled = await registerVerify(req({response:registrationResponse({challenge:options.challenge}),name:'Synthetic authenticator'}));
  expect(enrolled.status).toBe(200);
  const auth = await (await loginOptions(req())).json();
  const loggedIn = await loginVerify(req({response:authenticationResponse({challenge:auth.challenge,counter:1})}));
  expect(loggedIn.status).toBe(200);
  expect(state.counter).toBe(1);
  expect(state.claims.passkeyId).toBe(CREDENTIAL_ID);
});

it('canonical dashboard session checks reject a deleted credential without revoking password sessions', async () => {
  const actual = await vi.importActual('../../src/lib/auth/dashboardSession.js');
  vi.stubEnv('JWT_SECRET', 'synthetic-passkey-session-test-secret');
  actual.__resetJwtSecretForTests();
  try {
    state.rows = [credential()];
    const token = await actual.createDashboardAuthToken({passkey:true,passkeyId:'Y3JlZA',passwordSessionEpoch:'epoch'});
    const password = await actual.createDashboardAuthToken({passwordSessionEpoch:'epoch'});
    expect(await actual.verifyDashboardAuthToken(token)).toBe(true);
    await remove(req(), {params:Promise.resolve({id:'Y3JlZA'})});
    expect(await actual.verifyDashboardAuthToken(token)).toBe(false);
    expect(await actual.getDashboardAuthSession(token)).toBeNull();
    expect(await actual.verifyDashboardAuthToken(password)).toBe(true);
  } finally { vi.unstubAllEnvs(); actual.__resetJwtSecretForTests(); }
});

it('does not count missing or expired challenges as credential guesses', async () => {
  for (let i=0; i<12; i++) expect((await loginVerify(req({response:{id:'Y3JlZA'}}))).status).toBe(400);
  expect(checkLock('unknown').locked).toBe(false);
});
it('publishes canonical passkey status fields and password admission', async () => {
  state.settings.passkeyMode='only'; state.rows=[credential()]; state.session.passkey=true;
  const status = await (await authStatus(req())).json();
  expect(status).toMatchObject({passkeyMode:'only',passkeyAvailable:true,passwordLoginAllowed:false,passwordAvailable:false,passkeyLogin:true,loginMethod:'Passkey'});
});
it('rejects nonzero counter rollback through the route before granting a session', async () => {
  state.rows=[{...credential(),counter:5}]; await loginOptions(req());
  expect((await loginVerify(req({response:{id:'Y3JlZA'}}))).status).toBe(401);
  expect(state.claims).toBeNull();
});
