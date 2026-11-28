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

Scoped validation: 24 mock test files / 168 assertions passed. Root lint passed
with existing warnings and no errors; anti-slop passed. No baseline changes.
