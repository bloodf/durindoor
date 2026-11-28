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

Composed recovery (2026-11-28): integration base
f3a10f2b4b0c22c2c17566982668d80841af4e08 includes check-in naming fix
f2edf3c9f297b2d32a6a3c6684f334a2115587e6 and owned fixture dependencies.
Preserved CodeBuddy candidate da95b5b6ac7cbfeca0870065f48179c4d19ae1f9
includes port 39529a0fce65af75488a38b7b2b2d79d0043f02e and strengthened
OAuth/mixed/staged billing and original CLI identity controls.
Protected fallback, staged sign-in, Blackbox and NoTrack fixtures have no diff
against the integration base. No shared dispatcher or controller edits.
Exact private commands: /var/tmp/codebuddy-5342-a3-2xufb_46/commands.sh
and sibling fallback-commands.sh; outputs: run.log and fallback.log.
Full frozen root/CLI/tests installs passed; manifests and locks unchanged.
Guarded fallback/staged five-file mock run: 81 tests passed.
Guarded required five-file run: 57 tests passed (includes real request-scoped
4xx fallback file and CLI identity). Settings naming control: 2 tests passed.
Root lint passed: zero errors, 365 warnings; anti-slop passed.
All commands exited 0. Tested production/test head: da95b5b6ac7; this final
commit changes only this report. No native gate PASS is claimed.
Historical failed gate receipts remain unchanged. Prior related graph runs
exhausted memory or timed out; neither is a native gate PASS.
This recovery runs only scoped mocks and lint, without new workers or writes
to GitHub, production, settings, or provider accounts.
