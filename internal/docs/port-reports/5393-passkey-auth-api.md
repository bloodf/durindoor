# Frozen #5393 passkey auth API wiring

This slice adds singular registration/login ceremony routes and authenticated
credential management using the maintained SimpleWebAuthn protocol helpers and
passkeys repository. Options are raw JSON; verification takes `{response}`.
Enrollment requires a canonical session, current stored password and MFA when
enabled. Challenges bind the verified cookie digest and session epoch. They are
five-minute, once-only, bounded process-local pools. Multiple serving processes
still require a shared challenge store, as documented by the protocol foundation.

Configure BASE_URL or NEXT_PUBLIC_BASE_URL to the exact browser HTTPS origin.
Request Host and forwarded headers do not establish RP trust. Localhost requires
explicit origin configuration and the existing trusted-local peer proof. Missing
or mismatched origins fail closed. Public keys/counters never appear in lists.

PATCH /api/settings accepts a separate `{passkeyMode,currentPassword,mfaCode?}`
operation. It rejects mixed settings, requires a canonical session even with
login disabled, reauthenticates changed modes and rotates the dashboard epoch.
`only` requires a remote credential; deletion protects the last remote credential.
PASSKEY_MODE_OVERRIDE=on|off only loosens policy. Empty credential imports fall
back from `only` to `on`; trusted-local password recovery preserves SSO policy.
Credential deletion revokes its dashboard sessions through repository admission.

## Required handoffs and remaining proof

This is not whole-#5393 completion. The allowed-file contract excludes
src/app/api/auth/mfa/verify/route.js. That route currently discards pending claims
and issues a new password session after MFA. Consequently this slice deliberately
refuses passkey login with 503 when MFA is enabled and rejects passkey pending
upgrades. The continuation owner must retain server-verified passkey claims,
recheck epoch/admission/SSO/tunnel and issue the existing cookie with those claims
before enabling that branch. New transitions to `only` are also refused while
MFA is enabled, so this incomplete continuation cannot lock out password login. No weakened MFA session is issued in the meantime.

The qualified base includes the independently integrated default-off, strict,
scoped authCritical passkeyMode metadata and autoCheckin schema/refusal changes.
This slice preserves that schema and intercepts mode writes at the dedicated
settings operation boundary.

The concurrent UI slice remains required. Final integrated browser proof must
exercise real virtual-authenticator enrollment, logout/login, MFA, rename/delete,
revoked sessions and mode recovery. Route tests with synthetic verifier results
check integration only; they do not prove cryptographic verification, which is
owned by the protocol foundation.

## Focused verification

`unit/passkey-auth-api-5393.test.js` passed 17 tests, including a signed synthetic
enrollment and authentication through the maintained verifier. Mocked verifier
results cover the route guards only. `unit/review-x-route-policy.test.js` records
the two public POST login routes as an intentional delta and leaves enrollment
and credential routes on the session gate. Scoped ESLint passed on the 12 changed source files. The anti-slop gate reported
0 diagnostics across 3,537 files, including `no-runtime-typeof` in `service.js`. The
settings `passkeyMode` schema census is included in the selected regressions on
the qualified base. Existing security tests were left unchanged. Commands used
disposable
HOME, DATA_DIR and cache directories, a stripped environment and a 295-second
ceiling. Ignored `node_modules` links were reused; no dependency manifest changed.

Remaining integration risk: the credential repository exposes atomic capacity
and counter/deletion operations but no atomic session-epoch-bound enrollment
insert. Routes revalidate the session before insertion; a cross-process epoch
rotation between that check and insertion still needs repository support. This
unit does not change database files or claim that race is proved closed.

## Requalification on the composed schema base

Reapplied the owned change from `8c5d205c5bc2d5a1cd2d02ee1f0e37f27dcb0cbc`
to qualified base `8389fb9bfe4360d1a0f7969e4ee5e90f9afb83b9`. No schema,
MFA-continuation or atomic-enrollment follow-up changes were added.
The unchanged focused evidence passed 17/17 again. Selected regressions use
`scripts/checks-select.mjs` against this owned diff, four sequential explicit
Vitest batches, two workers and a 295-second ceiling per batch. All four
batches exited 0: 506 files passed and one skipped; 8,643 assertions passed,
eight skipped and two expected failures. The unchanged route-policy, dashboard
guard, auth-status, settings-schema census and security authorization controls
passed. This is selected coverage, not a full-suite or browser completion claim.

The worktree initially lacked dependency links. Reused local dependency packages
and repaired only worktree-local links after missing-module startup failures.
ESLint then passed using local NODE_PATH resolution. Commitlint could not run
because its CLI is absent from the available dependencies. No package manifest
or lockfile changed.
