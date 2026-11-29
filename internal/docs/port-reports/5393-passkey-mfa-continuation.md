# Passkey pending-session MFA continuation

Branch: `orq/tp5znk/wire-5393-passkey-mfa-continuation-a1`.
Base: `2386e377da5e9e737590146bad8b4ed3056ec5e3`.
The composed base includes qualified API commit `5c6d1b5932b70ae50a29cafc6275aa15ca165229`.
Read the contributor/tooling contract, Decision 15 and Decision 18's client/API contract before changing source.
The unchanged API regression passed 17/17 on this base before implementation.

## Scope and behavior

The existing signed pending-session reader now admits passkey claims only after its epoch and credential-admission checks pass. Pending tokens remain invalid dashboard sessions. The MFA route retains only the server-issued `passkey`, `passkeyId`, `passkeyName` and captured epoch, alongside the actual second-factor method. It never copies pending scope, token times, unrelated claims or request-body identity into the dashboard session.

Before consuming the second factor, the route applies existing passkey admission policy, including SSO, mode override and tunnel restrictions. After consumption it revalidates the signed pending token, credential admission and current policy. Cookie issuance retains the synchronous epoch fence. Failed revalidation issues no dashboard cookie; final session verification still rejects a deleted/revoked credential. Existing password and OIDC handling, TOTP counter consumption, atomic backup-code consumption, origin checks, limiter reservations and cookie options remain in their existing paths.

This is the pending-upgrade slice only. The API's MFA-enabled login refusal and the `only`-with-MFA eligibility restriction remain unchanged in [service.js](../../../src/app/api/auth/passkey/service.js). The unchanged API regression asserts that refusal. Activation needs a separate API handoff and corresponding integration proof; this report does not claim end-to-end passkey MFA login is available.

No settings schema, database implementation, dependency manifest, failure baseline or existing test changed. No live account, provider, production service or public push was used.

## Exact verification evidence

Source blobs verified by the focused run:

| Path | Git blob |
| --- | --- |
| `src/app/api/auth/mfa/verify/route.js` | `4e8ef7a17c19fadb799302a49bb8ae87f1df12f5` |
| `src/lib/auth/dashboardSession.js` | `61c642f66e8ba5b90c67d637652b8423c541e3e0` |
| `tests/unit/passkey-mfa-continuation-5393.test.js` | `d16651c56cf2d17e17cc57c6bcbf992064dca59d` |

The new regression failed 15 cases and passed eight against the original two source files, then passed all 23 with this patch. It uses real signed JWTs and the real TOTP verifier/consumption path. Settings, credential-admission and backup-code storage boundaries use synthetic in-memory fixtures; these fixtures do not establish database admission atomicity or WebAuthn signature correctness.

The final focused selection passed seven files and 62 assertions:

```sh
node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js \
  tests/unit/passkey-mfa-continuation-5393.test.js \
  tests/unit/mfa-pending-session.test.js \
  tests/unit/mfa-second-factor.test.js \
  tests/unit/passkey-auth-api-5393.test.js \
  tests/unit/review-l-mfa.test.js \
  tests/unit/review-w-oidc-mfa.test.js \
  tests/unit/mfa-backup-code-race.test.js --maxWorkers=2
```

All commands used a 295-second ceiling. Test children used `env -i`, an explicit PATH/NODE_PATH and private HOME, DATA_DIR, TMPDIR and cache directories under `/var/tmp/durindoor-mfa-continuation`. The existing backup-code race file exercised real SQLite in its own disposable directory. No provider or publisher credentials entered test children. Initial runner collection failed on missing local dependencies; ignored local dependency installation/links and NODE_PATH resolved module lookup without changing manifests. Scoped ESLint passed on the two source files. Repository documentation integrity and `git diff --check` passed. The final machine-readable result is private to the run at `/var/tmp/durindoor-mfa-continuation/final-focused.json` (62 passed, zero failed).

## Remaining work

The API owner must activate pending-cookie issuance using Decision 18's `{success:false,mfaRequired:true,mustChangePassword:false}` response before the whole passkey MFA path can be called complete. Keep the passkey-only eligibility restriction until that activation and its proof are complete.

Project-end Chromium proof still needs a synthetic configured private origin, disposable data and a virtual authenticator: enroll, logout/login, complete MFA, rename/delete, reject revoked credentials and exercise mode/recovery and accessible failure states. No browser proof, full inventory suite, build, independent review or merge qualification is claimed by this focused slice. Atomic epoch-bound enrollment remains the separately owned persistence follow-up described in the [API report](5393-passkey-auth-api.md).
