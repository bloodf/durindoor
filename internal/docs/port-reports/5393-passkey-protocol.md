# #5393 WebAuthn protocol foundation

Source: decolua/9router base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head `ad2f7f1313346ebf6d7e101f878c55e879fc1273`. Decision 15 item 3 is the passkey contract. Item 4 keeps schema allocation at migration 39 for the combo column, then a dedicated passkey table 40. This stage adds protocol helpers only.

Upstream `resolveRelyingParty` trusts `Host`, and `X-Forwarded-Host` when `TRUST_PROXY=true`. This fork does not. Remote trust is an exact match against operator origins. Localhost is a separate explicit flag. The fork also keeps dashboard-session epoch binding, MFA completion, SSO-only denial, and tunnel denial as pure decisions. It does not import `dashboardSession.js`, `oidc.js`, `loginLimiter.js`, or a database module.

## Locked dependency

`package.json` pins `@simplewebauthn/server` at `14.1.0` (engines `node >= 22`). No `@simplewebauthn/browser` package. This stage has no browser ceremony. No custom cryptography.

`pnpm-lock.yaml` lockfileVersion 9.0 records:

- `@simplewebauthn/server@14.1.0` integrity `sha512-HPRRBR4Vzr45+RVvbmf6JuCfGdYYcSs4Pnnnp9YSY2IABa4JKnG+wxybczoB7rmdLCOMS/mbBa2ZL/Bcz58UlA==`
- direct dependencies locked by that snapshot: `@hexagon/base64@1.1.28`, `@levischuck/tiny-cbor@0.2.11`, `@peculiar/asn1-android@2.11.1`, `@peculiar/asn1-ecc@2.9.3`, `@peculiar/asn1-rsa@2.9.3`, `@peculiar/asn1-schema@2.9.3`, `@peculiar/asn1-x509@2.9.3`, `@peculiar/asn1-x509-post-quantum@2.11.1`, `@peculiar/x509@2.2.0`, `reflect-metadata@0.2.2`

Some `@peculiar/asn1-*` packages resolved to versions already present in the lock because their declared ranges allow it. Metadata service initialization is not called. Default MDS download stays idle.

## Protocol contract

Helpers take plain arguments. There is no DI container and no import of a future repository or route.

Relying party:

- `publicOriginsFromConfig` reads only `BASE_URL` and `NEXT_PUBLIC_BASE_URL`.
- `resolveRelyingParty({ origin, configuredOrigins, trustLocalhost })` does not read `Host`, `X-Forwarded-Host`, or `X-Forwarded-Proto`.
- A remote origin must be `https`, must be a pure origin (`url.origin === origin`), and must be in the configured list. Absence or a non-matching https origin is rejected. IP hostnames are rejected, including `127.0.0.1`.
- `http://localhost` and `http://*.localhost` (any port) are accepted only when `trustLocalhost` is true. Listing them in configured origins without that flag is not enough. The RP ID is the lowercase hostname. The port stays in the origin.
- Client errors: missing or unusable origin is 400 `Passkeys require HTTPS or an explicitly trusted localhost origin`. A configured-list miss is 403 `Passkey request origin is not an allowed relying party origin`.

Challenges:

- Separate login and registration pools on `Symbol.for("durindoor.passkey.challenges.v1")`.
- TTL is five minutes. Caps are 1000 login, 100 registration, and 5 per client. Client id `unknown`, empty, or longer than 256 characters does not get a per-client cap.
- The cookie is `passkey_challenge`, path `/api/auth/passkey`, `httpOnly`, `sameSite: strict`, `maxAge` 300. The value is the pool id, not the WebAuthn challenge. Clearing uses the same path and `maxAge: 0`. The `secure` flag is a caller boolean.
- Consume deletes the id first, including a type mismatch, expiry, or failed later verification. Registration consume also checks the canonical `sessionId` and `sessionEpoch` with `timingSafeEqual` when the lengths match. A mismatch burns the challenge.
- Pools are process-local. More than one Node process serving ceremonies needs a shared store before this can be correct in production.

Ceremonies use `@simplewebauthn/server` `generateRegistrationOptions`, `generateAuthenticationOptions`, `verifyRegistrationResponse`, and `verifyAuthenticationResponse`. User verification is required. Registration asks for a resident key, attestation `none`, and algorithms ES256 (`-7`) and RS256 (`-257`). RP name is `DurinDoor`. The user name is `admin`. Authentication `allowCredentials` is empty so credential ids are not disclosed. The user handle is a caller `Uint8Array` of 1 to 64 bytes.

Registration options and verification require `requireEnrollmentSession`. `requireLogin: false` does not waive it. `sessionId` is 1 to 256 characters. `sessionEpoch` is 1 to 128 characters and is the caller's `passwordSessionEpoch`, including `"initial"`. Capacity fails closed at 20 credentials.

Authentication order is: consume and clear the cookie, optional caller lock (429, not a guess), mode `off` (404, not a guess), tunnel blocked (403, not a guess), missing or expired challenge (400, not a guess), then origin, credential, user-verification, counter, and signature failures (401 `Passkey sign-in failed`, counted as guesses). Expired registration copy is `Passkey registration expired. Start again.` An origin change during registration is `Passkey registration origin changed. Start again.`

`credentialCounterDecision` accepts stored `0` and new `0`. It accepts a strictly greater counter. An equal nonzero counter is `replay`. A lower counter is `rollback`, including new `0` when the stored counter is greater than `0`. After a successful library authentication verify, the helper runs again and fails closed if the two disagree. The returned `newCounter` is not persisted here.

Success does not return a session token. Authentication success returns `passkeyVerified: true` and `completeExistingMfa` from the caller `mfaEnabled` flag. The public passkey view omits `publicKey`, `counter`, and `transports`.

Policy helpers in `passkeyMode.js` do not read `process.env`:

- Modes are `off`, `on`, and `only`. Unknown values normalize to `off`.
- `PASSKEY_MODE_OVERRIDE` accepts only exact `on` or `off`, and only when that rank is lower than the stored mode. `only` in the override is ignored. `off` plus override `on` stays `off`.
- Enforced SSO forces effective mode `off` and denies password login. Reason `sso` is set only when the mode was not already `off`.
- Stored `only` with credential count `0` becomes `on` with reason `empty-import`. Stored `only` with a positive count and remote count `0` becomes `on` with reason `no-remote-passkey`. Non-integers count as `0`.
- Password login in `only` is allowed only when `trustedLocal` is true, and never when SSO is enforced.
- Last-remote deletion is blocked with 409 when stored mode is `only`, the RP ID is not localhost or `*.localhost`, and the remote count is missing or `<= 1`. Message: `Cannot remove the last passkey for a domain while "Passkey only" is enabled. Change the passkey mode first.`

`passkeyResponses.js` returns `{ status, body, headers }`. `Cache-Control: no-store` is set. A non-`PasskeyError` does not copy `error.message` into the body. Nothing is logged.

## Verification

Setup, all in this worktree, without editing `tests/package.json` or `tests/pnpm-lock.yaml`:

- `pnpm add @simplewebauthn/server@14.1.0 --lockfile-only --ignore-scripts` exited 0. The lockfile diff is the new package and its snapshot, 198 insertions.
- `pnpm install --frozen-lockfile --ignore-scripts` at the repo root exited 0 and linked `@simplewebauthn/server@14.1.0` into this worktree's `node_modules`.
- `pnpm -C tests install --frozen-lockfile --ignore-scripts` exited 0 and linked `vitest@4.1.12`. The tests lockfile was not modified.
- `pnpm install --frozen-lockfile --ignore-workspace` at the repo root exited 1 with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` because that flag drops the workspace overrides recorded in the root lock. The successful root install did not use `--ignore-workspace`.

Exact gate, private `HOME`, `DATA_DIR`, `TMPDIR`, and `XDG_CACHE_HOME`, `env -i`, 295 second ceiling, `--maxWorkers=2`:

```
cd tests && test -f unit/passkey-protocol-5393.test.js && timeout 295 node node_modules/vitest/vitest.mjs run unit/passkey-protocol-5393.test.js unit/dashboard-guard.test.js unit/auth-status.test.js --maxWorkers=2
```

Result, exit 0, Vitest v4.1.12, started 14:57:10, duration 2.94s:

- `unit/passkey-protocol-5393.test.js`: 27 passed
- `unit/dashboard-guard.test.js`: 154 passed
- `unit/auth-status.test.js`: 4 passed
- 3 files, 185 tests, 0 failed

The protocol file calls the installed verifier. Fixtures are a deterministic P-256 key and packed or `none` attestation objects signed with `crypto.sign`. The suite checks origin, session, cookie, expiry, replay, user verification, counter, and mode outcomes. It does not replace verifier success with a mock. `dashboard-guard.test.js` and `auth-status.test.js` were not edited.

`pnpm exec eslint src/lib/auth/passkey.js src/lib/auth/passkeyMode.js src/lib/auth/passkeyResponses.js` exited 0 with `ESLint: No issues found`.

The first gate run failed `pnpm run lint:anti-slop` with 17 `anti-slop/no-runtime-typeof` errors in the three passkey modules. String and record checks now use `isString` and `isRecord` from `src/shared/utils/typeChecks.js`. A later `pnpm run lint:anti-slop` exited 0: `anti-slop gate OK (0 diagnostics across 3426 files)`. The same protocol file then passed again: 27 tests, Vitest v4.1.12, exit 0. Scoped ESLint was clean after the change. The anti-slop bundle rewrite was not part of the diff.

`node --check` exited 0 for `src/lib/auth/passkey.js`, `src/lib/auth/passkeyMode.js`, `src/lib/auth/passkeyResponses.js`, and `tests/unit/passkey-protocol-5393.test.js`.

`node scripts/check-docs.mjs` exited 0: `Documentation integrity checks passed.` The new report was in the index, so `git ls-files` included it.

Not run: full suite, app build, and browser. No live account, physical authenticator, or network service was used by the gate.

## Unwired

Not done in this stage, and not marked done:

- Routes and API wiring
- Migration 39, migration 40, and `passkeysRepo`
- Credential persistence and an atomic counter compare-and-swap
- Dashboard session issuance, epoch rotation, and credential-bound session revocation
- MFA implementation beyond the `completeExistingMfa` flag
- Login-limiter calls. Expired and missing challenges already report `countsAsGuess: false` for a later caller
- Password step-up and the remote default-password enrollment block
- Export and import exclusion of passkey credentials
- Passkey UI, which stays behind the #2705 and #2738 shared-file handoff
- Changes to `dashboardSession.js`, `routePolicy.js`, `oidc.js`, `loginLimiter.js`, `dashboardGuard.js`, and the protected auth tests
