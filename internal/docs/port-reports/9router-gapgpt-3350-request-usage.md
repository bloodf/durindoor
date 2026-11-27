# GapGPT #3350 request and usage slice

Source inspected: `decolua/9router` head `1f45c0e7b29bede1693ca0df613da957d67826bf`.
Local base: `2cfd8256f5bb9524685072ee988a94fec5bc45ad`.
Preserved head: `2c8ba72ce9842f2d2bd8e35e4a9105644079b652`.
Current integration base: `6e02d700c456ed36513c334d0934a9d98b9470db`.
The commit containing this continuation is the resulting local unpublished head.

Registration is staged only, following the final auth/owner handoff. Metadata
lives at `open-sse/providers/staging/gapgpt.json`, outside the registry generator
scan. The public registry index is unchanged; GapGPT is absent from the public
provider and model catalogs. Auth06 owns atomic public registration with sign-in.
See `9router-3350-gapgpt-registration-manifest.json` for the exact contracts and
ordered activation steps.

The requested `completed9router3000-3499` report was not found in this checkout.
The tracked November 27 provider dispositions report records the pre-port absence of
GapGPT registry, executor registration, usage handler and OAuth implementation.
Actual pinned registry, Codex executor, usage and OAuth blobs were inspected.
The pinned PR includes unrelated changes; none of its MITM, tunnel, Tailscale or
dashboard changes are included here.

## Ownership and auth handoff

This slice owns `open-sse` staged metadata/request/usage code and the shared provider
probe. Auth owns the provider-specific OAuth helper/manifest, central OAuth
dispatch/refresh and `src/lib/oauth/utils/gapgptProxy.js`. No OAuth source or
dashboard files are changed here. The staged OAuth metadata is copied from
the pin for auth06 to activate with sign-in.

Canonical provider ID is `gapgpt`; staged alias and UI alias are `gg`.
Inference uses `POST https://api.gapgpt.app/v1/responses`, JSON Responses input,
`Authorization: Bearer <accessToken or apiKey>`, `originator: codex_cli_rs`,
`store: false` and forced `stream: true`. It uses `CodexExecutor("gapgpt")`, with staged transport fallback until auth06
activates the registry.
The native Codex executor remains `CodexExecutor()` with its existing endpoint,
account header and request-local client identity behavior. Third-party dispatch
skips ChatGPT account headers and fingerprint injection and resolves models
against its own provider ID. Native instructions and assistant history
remain in the Responses payload. Credential-bearing inference rejects redirects.

Pinned token mapping accepts the response object or its `data` object, chooses
`api_key || apiKey || access_token`, and stores that value as both `accessToken`
and `apiKey`. It optionally maps `refresh_token` to `refreshToken` and
`expires_in` to `expiresIn`, and records `lastRefreshAt`. The existing connection
model also supplies `connectionId`, `providerSpecificData`, and proxy options.
No refresh implementation is added here. `refreshCredentials(credentials, log,
proxyOptions)` and `needsRefresh(credentials)` delegate to the existing
credential manager with provider ID `gapgpt`. Auth must register its refresh
contract there in the ordered integration batch. Existing detached refresh and
persistence semantics are retained; no executor-local refresh is invented.
The callback proxy helper is unnecessary for inference, quota or probing.

## Usage and safe validation

`getGapGptUsage(accessToken, proxyOptions = null)` is registered through
`getUsageForProvider(connection, proxyOptions, options)`. Dispatch selects
`connection.accessToken || connection.apiKey`. It sends a read-only GET to
`https://gapgpt.app/api/v1/api/codex/usage` with Bearer auth and JSON Accept,
through `proxyAwareFetch`, a ten-second timeout and `redirect: "error"`.

The adapter returns `{ plan, limitReached, credits, quotas }`; session/weekly
quotas carry `{ used, total: 100, remaining, resetAt, unlimited: false }`.
It accepts pinned primary/secondary and session/weekly aliases, absolute reset
values, and finite numeric usage values. Missing or malformed windows are
omitted instead of claiming zero usage; malformed resets stay null. Unavailable
HTTP, network and JSON responses produce a credential-free message.

`buildRegistryProviderProbe("gapgpt", credential, providerSpecificData)` returns
`null`, meaning verification unavailable/unverified. The corresponding shared
`probeRegistryProvider` returns null without calling its fetcher. No inference
request or HTTP success establishes authentication.

This explicitly corrects the preserved probe contract. Its positive fixture was
HTTP 200 `{}`, which proves neither authentication nor a usage schema. The source
usage fixture still has positive parsing coverage. HTML, `{}`, JSON error envelopes,
redirects and even a source-shaped usage fixture remain unverified for sign-in.
The pin's parser treats all plan/window fields as optional, so it supplies no
reliable credential-validity discriminator.

The authorized builder hunk has no supported response-schema hook. Shared
`probeRegistryProvider` recognizes HTTP-status policies and a PromptQL-specific
parser only. Its fifth argument contains `sessionToken`, not a caller signal.
Adding a validator or signal slot would change shared dispatch/signatures, outside
this unit. Auth06 must establish the authenticated usage contract and provide a
supported schema-aware path for fixed authenticated nonbillable GET
`https://gapgpt.app/api/v1/api/codex/usage`, with an 8000ms deadline combined with
caller cancellation, selected proxy, redirect/relay refusal and redacted failures.
No probe timer or transport is installed here. The immediate-unavailable test
checks no dispatch before or after 8s; it does not claim an implemented deadline.

## Fixed destination and execution path

Inspection covered `CodexExecutor.execute/buildUrl/buildHeaders`,
`BaseExecutor.execute`, `sendRequest.js`, and `proxyAwareFetch`. Runtime transport
URL/header overrides are consumed by DefaultExecutor, not by this Codex path.
BaseExecutor still consults runtime format for wire preparation. GapGPT rejects
conflicting runtime URL/headers before dispatch; its buildUrl always returns the
source Responses endpoint, including compact requests. Provider-specific baseUrl
cannot change it. The ordinary Codex path retains its endpoint, headers and compact
behavior. GapGPT alone skips native account fingerprint headers/metadata.

BaseExecutor and the sender request redirect errors for credential-bearing sends.
The selected CONNECT proxy and caller signal pass through unchanged. HTTP relays
copy Authorization into a request to the relay host in proxyAwareFetch, so GapGPT
inference and usage reject relay routes before any fetch. No generic BaseExecutor,
proxy helper or API rewrite is included.

## Evidence and limits

`tests/unit/port9r-3350-gapgpt-provider-usage.test.js` exercises actual generated registry absence and staged metadata,
executor, translator, usage dispatch and probe behavior with mocked fetches.
All credentials are labeled made-up fixtures. Assertions cover literal wire
URL, headers/body, forced streaming and SSE-to-JSON output, assistant history,
input immutability, consecutive account isolation, proxy forwarding, quota
windows/resets, missing/malformed usage, and HTTP/network failures. Existing
Codex executor, identity/reasoning, refresh, force-stream, usage conversion,
usage dispatch and probe tests are included in the scoped run.

The continuation passed the exact combined evidence gate, 3 files and 44 tests,
plus 9 focused compatibility files with 94 tests and the Responses usage-conversion
file with 2 tests. Scoped ESLint passed with zero warnings/errors. The canonical
`pnpm run gen:agent-index` regenerated only the internal executor row.
Literal JSON metadata compares equal to the pinned provider object. No full
suite, live provider call, public registration, OAuth/UI activation, GitHub write,
agent, service or machine-setting change is authorized. Live authentication,
models, quota/reset semantics and complete sign-in remain unverified. The saved
OAuth connection-test dispatcher still requires auth06 integration.

The preserved slice's older evidence is historical, not proof of this integration
head. Root and tests dependencies were absent and installed with frozen lockfiles
under env-i and private `/var/tmp/gapgpt-3350-run` HOME/DATA_DIR/TMPDIR and caches.
CLI dependencies are unnecessary for the selected tests and were not installed.
All verification commands have 300s ceilings and block network sockets through a
private Node preload. Raw logs and exact commands remain in that private directory.

The evidence gate selects `unit/port9r-3350-gapgpt-provider-usage.test.js`
from `tests/`. The test file uses that exact path so the gate collects its cases.

Commands below ran through `/var/tmp/gapgpt-3350-run/run`, which supplies the
credential-stripped private environment, socket-blocking preload and 300s ceiling.
All listed commands exited 0. Test commands ran from `tests/` with two workers.

```sh
test -s open-sse/providers/staging/gapgpt.json && test ! -e open-sse/providers/staging/gapgpt.js && cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/port9r-3350-gapgpt-provider-usage.test.js unit/provider-staging-ownership.test.js unit/executor-staging-manifest.test.js --maxWorkers=2
node node_modules/vitest/vitest.mjs run unit/codex-executor.test.js unit/codex-client-version-and-reasoning.test.js unit/codex-refresh-token.test.js unit/codex-identity.test.js unit/force-stream-config.test.js unit/usage-dispatch.test.js unit/provider-probe-validate-url-format.test.js unit/provider-probe-deadlines.test.js unit/codex-compact-route.test.js --maxWorkers=2
node node_modules/vitest/vitest.mjs run unit/responses-stream-to-json-usage.test.js --maxWorkers=2
# From repository root:
node node_modules/eslint/bin/eslint.js open-sse/executors/codex.js open-sse/executors/index.js open-sse/services/usage.js open-sse/services/usage/gapgpt.js src/lib/providerProbe.js tests/unit/port9r-3350-gapgpt-provider-usage.test.js
pnpm run gen:agent-index
```

The malformed reset fixture exercises the existing shared parser's logged
`RangeError` and correctly returns `resetAt: null`. Focused tests also log expected
mocked settings lookup warnings. Neither produces failing assertions. The failure
baseline remains unchanged. No full CI or independent review was run in this worker.
