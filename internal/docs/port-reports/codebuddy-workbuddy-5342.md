# CodeBuddy WorkBuddy API-key contract (#5342)

Source: decolua/9router frozen comparison
1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...
5676ba81b46d6ec2d481b56e36396316ea280314.
Frozen diff SHA256: ec43d36206936afe1b1509d797b615f82be5f11cf451d427682bb153f37636b8.
Source files: executors/codebuddy-{cn,intl}.js, executors/default.js,
services/usage/codebuddy-cn.js, and both provider validation routes.

The generic upstream header hook is localized in codebuddy-auth.js and the two
CodeBuddy executors. No shared executor or usage dispatcher changes are needed.
API-key mode means apiKey without accessToken. It trims a request-local copy,
sends Bearer plus X-API-Key, anonymous_<last8>, and WorkBuddy 5.9.3 headers.
It omits X-Domain. OAuth and mixed credentials select the access token and retain
CLI identity, with safe JWT user/enterprise identity and the regional domain.
X-Root-Request-ID shares the request ID.

Chat endpoints remain /v2/chat/completions on their existing regional hosts.
The fork's hashed account/session conversation identity stays isolated; callers
without a connection ID also receive credential-scoped hashes. Raw session hints
are never sent as conversation IDs. The request transform copies the input before
inherited normalization so caller bodies and credentials remain untouched.
Existing prompt sanitization, streaming and response normalization remain active.

True API keys use GET /v3/config for validation and CN usage, through the effective
proxy. A JSON object with numeric code:0 is required. Auth status failures,
nonzero codes, null/array/HTML/malformed responses and transport failures return
fixed errors without upstream text. No chat is generated for these probes.
CN key usage reports plan "API Key", quotas {}, and unavailable credit balance.
OAuth billing and staged CN device/auth_token sign-in retain their existing path.
The #2560 plan/credit fallback rules and their tests are unchanged.

Mock coverage exercises real executors, both validation entry points and the CN
adapter: regional endpoints, headers, key/OAuth/mixed precedence, two identities,
no mutation, strict proxy preservation, malformed credentials/config, status
failures, and safe transport/parser errors. Existing fallback and sign-in guards
are included. Narrow assertion migrations replace obsolete key-mode contracts;
all cases and streaming/body/error assertions remain.

Validation uses frozen root/CLI/tests dependency graphs with private HOME,
DATA_DIR, TMPDIR, cache and store, env -i, <=300s commands and maxWorkers=2.
Only scoped mocked unit tests and lint are run. No live account, browser, e2e,
Docker, shared dispatcher, production configuration or GitHub writes are involved.
Refs #2034.

Composed validation (2026-11-28): base 11aec893e741a8e1724ec4402aa7b7d238f3a90e
already includes check-in naming dependency f2edf3c9f297b2d32a6a3c6684f334a2115587e6.
Candidate 9d4ab7f5794f087ae0247143355e4e1a03c89b47 is preserved as
39529a0fce65af75488a38b7b2b2d79d0043f02e; production code remains unchanged.
Private evidence: /var/tmp/codebuddy-5342-9suy7poq/commands.sh and sibling logs.
Full frozen root/CLI/tests installations passed; no dependency file changes.
Guarded required-five.log: WorkBuddy, CN parity, Intl provider, plan fallback,
and staged provider sign-in: 5 files / 78 tests passed on this checkout.
Guarded five-files.log: WorkBuddy, CN parity, Intl provider, CLI identity,
and actual account-fallback-request-scoped-4xx: 5 files / 52 tests passed.
The protected fallback/sign-in files remain byte-identical to the base.
settings.log: unchanged review-r-settings-complete: 1 file / 2 tests passed.
lint.log: root lint passed (365 warnings, zero errors); anti-slop passed.
Earlier 81-test and 168-test receipts are historical, not this gate's result.
Commitlint CLI is absent from the full frozen graph (MODULE_NOT_FOUND);
no ad-hoc package installation was used. Subject/body follow the local contract.
Related graph run (six owned production paths, --maxWorkers=2) exhausted
Node's default 4 GiB heap before collection (exit 134, related.log).
One retry with NODE_OPTIONS=--max-old-space-size=8192 reached execution but
hit timeout 300 (exit 124, related-retry.log). This is an incomplete check,
not a test pass. No further retry or native gate PASS is claimed.
Original failed gate receipts were not modified. No pushes or external writes.

Gate rejection follow-up: composed integration f3a10f2b4b0c via 6aa18fb0ec5;
NoTrack/Blackbox dependency tests were merged intact, never authored here.
Deletion flags include production testUtils.js (not a test): its CN auth_token
billing branch remains intact, with new key-mode config and mixed-token routing.
New mocked validation cases prove OAuth/mixed/staged billing, proxy and no mutation.
CLI identity assertions now cover original OAuth values, mixed precedence and keys.
CN config failure adds a secret-marker negative control; Intl adds explicit client
identity/root-request assertions. All streaming and prior cases remain active.
gate-fix-focused.log: seven guarded mock files / 101 tests passed, maxWorkers=2.
Root lint retry passed (zero errors); anti-slop passed. Native gate pending.
