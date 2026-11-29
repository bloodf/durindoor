/** Route adapters share the existing verifier, credential repository and dashboard session. */
import crypto from 'node:crypto';
import { isString } from '@/shared/utils/typeChecks';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSettings } from '@/lib/localDb';
import * as protocol from '@/lib/auth/passkey';
import * as repo from '@/lib/db/repos/passkeysRepo';
import { resolvePasskeyLoginState, readPasskeyModeOverride, normalizePasskeyMode } from '@/lib/auth/passkeyMode';
import { getDashboardAuthSession, shouldUseSecureCookie, isUsingDefaultPassword, setDashboardAuthCookie, verifyDashboardPassword } from '@/lib/auth/dashboardSession';
import { isPasswordLoginAllowed } from '@/lib/auth/oidc';
import { isMfaEnabled, verifySecondFactor } from '@/lib/auth/mfa';
import { isLocalRequest } from '@/dashboardGuard';
import { hasTrustedLocalOrigin } from '@/lib/auth/requestOrigin';
import * as limiter from '@/lib/auth/loginLimiter';
import { passkeyErrorResponse, passkeyJson, readJsonBody, lockedResponse } from '@/lib/auth/passkeyResponses';

export function http(result) {
  return NextResponse.json(result.body, { status: result.status, headers: result.headers });
}
export function json(body, status = 200) { return http(passkeyJson(body, status)); }
function resultResponse(result) {
  return result.retryAfter ? http(lockedResponse(result)) : json({ error: result.error || 'Passkey operation failed' }, result.status || 400);
}
export function trustedLocal(request) {
  return !!request && isLocalRequest(request) && hasTrustedLocalOrigin(request);
}
export async function loginState(request, settings = null) {
  settings ||= await getSettings();
  const enabled = normalizePasskeyMode(settings.passkeyMode) !== 'off';
  return resolvePasskeyLoginState({ settings, override: readPasskeyModeOverride(process.env),
    credentialCount: enabled ? await repo.countPasskeys() : 0,
    remoteCredentialCount: enabled ? await repo.countRemotePasskeys() : 0,
    ssoEnforced: (settings.authMode || 'password') !== 'password' && !isPasswordLoginAllowed(settings),
    trustedLocal: enabled && trustedLocal(request) });
}
export function tunnelBlocked(request, settings) {
  // Compare the explicit Origin with operator-owned tunnel configuration, never forwarded headers.
  const origin = request.headers.get('origin');
  return settings.tunnelDashboardAccess !== true && [settings.tunnelUrl, settings.tailscaleUrl].some((url) => {
    try { return url && new URL(url).origin === origin; } catch { return false; }
  });
}
export async function context(request) {
  const store = await cookies();
  const token = store.get('auth_token')?.value;
  const session = await getDashboardAuthSession(token);
  return { store, session, binding: session ? {
    sessionId: crypto.createHash('sha256').update(token).digest('hex'),
    sessionEpoch: session.passwordSessionEpoch ?? 'initial',
  } : null, origin: request.headers.get('origin'), configuredOrigins: protocol.publicOriginsFromConfig(process.env),
  // Explicit operator localhost config plus the repository's authenticated local peer policy.
  trustLocalhost: trustedLocal(request) && protocol.publicOriginsFromConfig(process.env).includes(request.headers.get('origin')),
  secure: request.headers.get('origin')?.startsWith('https://') || shouldUseSecureCookie(request), client: limiter.getClientIp(request) };
}
function putCookie(store, cookie) { if (cookie) store.set(cookie.name, cookie.value, cookie.options); }
export async function reauth(request, body, fields, settings) {
  if (!settings.password) return json({ error: 'No dashboard password is set', code: 'PASSWORD_NOT_SET', fields }, 403);
  const mfaRequired = isMfaEnabled(settings);
  const refusal = () => json({ error: 'Confirm your current password and MFA code', code: 'REAUTH_REQUIRED', fields, mfaRequired }, 401);
  if (!body.currentPassword || (mfaRequired && !body.mfaCode)) return refusal();
  const ip = limiter.getClientIp(request);
  const lock = limiter.reserveAttempt(ip);
  if (lock.locked) return http(lockedResponse(lock));
  let settled = false;
  try {
    if (!await verifyDashboardPassword(body.currentPassword) || (mfaRequired && !(await verifySecondFactor(body.mfaCode)).ok)) {
      limiter.recordFail(ip); settled = true;
      const post = limiter.checkLock(ip);
      return post.locked ? http(lockedResponse(post)) : refusal();
    }
    const post = limiter.checkLock(ip);
    if (post.locked) return http(lockedResponse(post));
    limiter.recordSuccess(ip); settled = true;
    return null;
  } finally { if (!settled) limiter.releaseReservation(ip); }
}
export async function handle(request, action, id) {
  let ctx;
  try {
    ctx = await context(request);
    const settings = await getSettings();
    if (!action.startsWith('login') && !ctx.session) {
      if (action === 'registerVerify') {
        protocol.consumeChallenge(ctx.store.get(protocol.CHALLENGE_COOKIE)?.value, 'register');
        putCookie(ctx.store, protocol.clearedChallengeCookie(ctx));
      }
      return json({ error: 'Unauthorized' }, 401);
    }
    if (action !== 'list') {
      // Verification consumes first inside the ceremony, including origin failures.
      if (!['loginVerify', 'registerVerify'].includes(action)) protocol.resolveRelyingParty(ctx);
    }
    if (action === 'list') {
      const state = await loginState(request, settings);
      return json({ passkeys: await repo.getPasskeys(), passkeyMode: state.mode, effectivePasskeyMode: state.effectiveMode,
        passkeyModeReason: state.reason, maxPasskeys: protocol.MAX_PASSKEYS });
    }
    const body = ['delete', 'list'].includes(action) ? {} : await readJsonBody(request);
    if (action === 'rename' || action === 'delete') {
      if (action === 'rename' && (!isString(body.name) || !body.name.trim())) return json({ error: 'Invalid name' }, 400);
      const result = action === 'rename' ? await repo.renamePasskey(id, body.name) : await repo.deletePasskey(id);
      return result.ok ? json(action === 'rename' ? { success: true, passkey: result.passkey } : { success: true }) : resultResponse(result);
    }
    if (action === 'registerOptions') {
      if (!trustedLocal(request) && await isUsingDefaultPassword(settings)) return json({ error: 'Change the default dashboard password first' }, 403);
      const refusal = await reauth(request, body, ['passkeyRegistration'], settings);
      if (refusal) return refusal;
      // Revalidate the canonical cookie after reauthentication awaits.
      if (!await getDashboardAuthSession(ctx.store.get('auth_token')?.value)) return json({ error: 'Session changed' }, 401);
      const result = await protocol.beginRegistration({ ...ctx, session: ctx.binding, existing: await repo.getPasskeys(),
        userId: new Uint8Array(crypto.createHash('sha256').update('DurinDoor admin').digest()) });
      putCookie(ctx.store, result.cookie);
      return result.ok ? json(result.options) : resultResponse(result);
    }
    if (action === 'registerVerify') {
      const existing = await repo.getPasskeys();
      const result = await protocol.verifyRegistrationCeremony({ ...ctx, session: ctx.binding, response: body.response, name: body.name,
        challengeId: ctx.store.get(protocol.CHALLENGE_COOKIE)?.value, existingCount: existing.length, existingIds: existing.map((p) => p.id) });
      putCookie(ctx.store, result.clearCookie);
      if (!result.ok) return resultResponse(result);
      if (!await getDashboardAuthSession(ctx.store.get('auth_token')?.value)) return json({ error: 'Session changed' }, 401);
      const saved = await repo.createPasskey(result.credential, { expectedSessionEpoch: ctx.binding.sessionEpoch });
      return saved.ok ? json({ success: true, passkey: saved.passkey }) : resultResponse(saved);
    }
    const state = await loginState(request, settings);
    const blocked = tunnelBlocked(request, settings);
    if (action === 'loginOptions') {
      if (!state.passkeyLoginAllowed || blocked) throw new protocol.PasskeyError(blocked ? 'Dashboard access via tunnel is disabled' : 'Passkey sign-in is disabled', blocked ? 403 : 404);
      const lock = limiter.checkLock(ctx.client);
      if (lock.locked) return http(lockedResponse(lock));
      const result = await protocol.beginAuthentication(ctx);
      putCookie(ctx.store, result.cookie);
      return result.ok ? json(result.options) : resultResponse(result);
    }
    const reserved = limiter.reserveAttempt(ctx.client);
    let settled = reserved.locked;
    try {
      const credential = protocol.isValidCredentialId(body.response?.id) ? await repo.getPasskeyById(body.response.id) : null;
      const result = await protocol.verifyAuthenticationCeremony({ ...ctx, response: body.response, credential,
        challengeId: ctx.store.get(protocol.CHALLENGE_COOKIE)?.value, effectiveMode: state.effectiveMode,
        tunnelBlocked: blocked, mfaEnabled: isMfaEnabled(settings), lock: reserved });
      putCookie(ctx.store, result.clearCookie);
      if (!result.ok) {
        if (result.countsAsGuess) { limiter.recordFail(ctx.client); settled = true; }
        return resultResponse(result);
      }
      const commit = await repo.commitVerifiedPasskeyCounter({ id: credential.id, expectedCounter: credential.counter, newCounter: result.newCounter });
      if (!commit.ok) { limiter.recordFail(ctx.client); settled = true; return json({ error: protocol.PASSKEY_SIGN_IN_FAILED }, 401); }
      const current = await getSettings();
      if ((current.passwordSessionEpoch ?? 'initial') !== (settings.passwordSessionEpoch ?? 'initial') ||
          !(await loginState(request, current)).passkeyLoginAllowed || tunnelBlocked(request, current)) return json({ error: 'Login state changed, please retry' }, 409);
      const lock = limiter.checkLock(ctx.client);
      if (lock.locked) return http(lockedResponse(lock));
      // The MFA continuation route is outside this worker's ownership. Never
      // mint an unbound pending token that its current implementation upgrades.
      if (isMfaEnabled(current)) return json({ error: 'Passkey MFA continuation is not available yet. Use the existing sign-in method.' }, 503);
      const epoch = settings.passwordSessionEpoch ?? 'initial';
      const claims = { passkey: true, passkeyId: credential.id, passkeyName: credential.name, passwordSessionEpoch: epoch };
      if (!(await repo.passkeySessionAllows({ passkeyId: credential.id, sessionEpoch: epoch })).allowed) return json({ error: protocol.PASSKEY_SIGN_IN_FAILED }, 401);
      await setDashboardAuthCookie(ctx.store, request, claims, epoch);
      limiter.recordSuccess(ctx.client); settled = true;
      return json({ success: true });
    } finally { if (!settled) limiter.releaseReservation(ctx.client); }
  } catch (error) {
    return http(passkeyErrorResponse(error, 'Passkey operation failed'));
  }
}

/** Dedicated settings operation: never lets generic PATCH mass-assign passkeyMode. */
export async function changeMode(request, body) {
  const ctx = await context(request);
  if (!ctx.session) return json({ error: 'Unauthorized' }, 401);
  protocol.resolveRelyingParty(ctx);
  if (Object.keys(body).some((key) => !['passkeyMode', 'currentPassword', 'mfaCode'].includes(key))) {
    return json({ error: 'Passkey mode must be changed separately from other settings' }, 400);
  }
  if (!['off', 'on', 'only'].includes(body.passkeyMode)) return json({ error: 'Invalid passkeyMode' }, 400);
  const current = await getSettings();
  if ((current.passkeyMode ?? 'off') === body.passkeyMode) return { settings: current };
  if (body.passkeyMode === 'only' && isMfaEnabled(current)) return json({ error: 'Passkey MFA continuation must be enabled before requiring passkeys' }, 503);
  const refusal = await reauth(request, body, ['passkeyMode'], current);
  if (refusal) return refusal;
  const { getAdapter } = await import('@/lib/db/driver');
  const { updateSettings } = await import('@/lib/localDb');
  const db = await getAdapter();
  // The existing settings repository executes updater functions within its
  // transaction. The credential fence matches repository deletion's fence.
  const saved = await updateSettings((stored) => {
    if (db.driver === 'pg') db.exec('LOCK TABLE passkeys IN EXCLUSIVE MODE');
    if ((stored.passwordSessionEpoch ?? 'initial') !== ctx.binding.sessionEpoch) throw new protocol.PasskeyError('Session changed', 409);
    if (body.passkeyMode === 'only' && repo.countRemotePasskeysSync(db) === 0) throw new protocol.PasskeyError('Passkey only requires a remote passkey', 409);
    return { passkeyMode: body.passkeyMode, passwordSessionEpoch: crypto.randomBytes(16).toString('hex') };
  });
  // Same response sanitizer as ordinary settings PATCH is applied by its caller.
  return { settings: saved };
}
