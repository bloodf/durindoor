# #2034 NanoGPT image: global-fetch transport replay

Verification of the staged, unregistered NanoGPT image adapter
(`open-sse/services/providerParity/native-nanogpt-image/`) at the real
`globalThis.fetch` boundary. The result: the default transport did replay the
billable submit. The fix is narrow and applies only to the module. This report
does not claim READY, registration, live parity or production activation.

## Base and scope

- Base: `ff7058340a8e6a1d2912f678c93ceb86ecf0a0fa` (integration branch head;
  merge-base with `origin/main` is `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`).
- The integrated module is the reference. Frozen `8f4fc37` is reference only.
  `image.js` at base is blob `557e8b9c9d6ac21e75bbc3cc49b26bf5f51e0f3e`, the
  same as the frozen and #2689 candidate blob.
- Changed: `open-sse/services/providerParity/native-nanogpt-image/image.js`
  (+6 lines). New: `tests/unit/nanogpt-image-global-fetch-replay-2034.test.js`
  and this report.
- Unchanged: `tests/unit/native-nanogpt-image.test.js` (blob
  `77bfa985c5721d1f09fcfd5b3e30383ea099076e`, SHA-256
  `2d9153d7e98c812fd6cceee245ffeaa6855cd571a5d22015303a75362f8acb86`, the same
  before and after). Also unchanged: `open-sse/utils/proxyFetch.js` (blob
  `15f3ce0f0da06fbd005633e735cb280962253b2b`), the provider registry, the
  activation code and `registration.json`.

## Correction to the source-only audit

`recovery-2689/default-transport-replay.md` listed NanoGPT image as "safe for
this inventory's `proxyAwareFetch` question / unverified path" because the
module has no direct `proxyAwareFetch` import. That reading is not enough.
Line numbers below refer to the integrated `proxyFetch.js`. The parent note
cited frozen lines 1193, 1206–1207 and 1026.

- `proxyFetch.js:1220` `patchedFetch(url, options)` removes `proxyOptions`
  from the init and passes the rest, including a top-level
  `noTransportReplay`, to `proxyAwareFetch`.
- `proxyFetch.js:1233–1235` installs `globalThis.fetch = patchedFetch` as a
  side effect of the import. `open-sse/index.js:2` and several `src/` routes
  import it.
- `proxyFetch.js:1053` reads `noTransportReplay` from the init.
- `proxyFetch.js:1190–1208` handles a proxied send that fails. A non-strict
  proxy falls back to `sendDirect()` unless `noTransportReplay` is set or the
  body is non-replayable. The JSON string body counts as replayable.
- The module default is `image.js:194`
  `fetchImpl = (...args) => globalThis.fetch(...args)`. It resolves at call
  time, so after the app imports `proxyFetch.js`, every default submit goes
  through `patchedFetch`.

## Runtime reproduction

The test imports `proxyFetch.js` through its real path and asserts
`globalThis.fetch === patchedFetch`. It replaces only the captured
`originalFetch`, via `__setOriginalFetchForTesting`, with a physical-send
recorder. It uses the module default instance `nanoGptImageAdapter`, or
`createNanoGptImageAdapter()` with no `fetchImpl` for the deadline case. The
proxy URLs are `*.invalid`. No socket or vendor is reached. The route is told
apart by the dispatcher each physical send carries: undici `ProxyAgent` for a
proxied send, `Agent` for a direct one. Dispatch receipts are counted by
running inside `runWithProviderAttemptContext` +
`runQuotaBearingProviderRequest` with a counting `beginQuotaDispatch`, the same
way the image core arms a submit.

Before the fix, the new file ran 20 tests: 5 failed and 15 passed.

| Case (legacy, non-strict proxy) | Physical POSTs before | After |
| --- | --- | --- |
| proxied send throws `ECONNRESET` | 2 (ProxyAgent, then Agent direct) | 1 |
| proxied send throws `EPIPE` | 2 | 1 |
| proxied send throws `UND_ERR_SOCKET` (closed socket) | 2 | 1 |
| proxied send throws `ECONNREFUSED` | 2 | 1 |
| key isolation sequence ending in a reset | 4 sends (expected 3) | 3 |

In the reset cases the direct resend succeeded, so the adapter returned a
success for a request that may also have run on the first send. Two receipts
were taken where one should have been.

Already correct before the fix, because `proxyAwareFetch` throws first
(`rethrowTransportAbort`, `strictProxyFailure`) or no proxy is selected:
deadline (504), in-flight abort (499), pre-send abort, strict proxy reset or
refusal, direct reset or refusal, normal success, and 2xx bodies that cannot
be used.

## Fix

`image.js:199–203` and `image.js:241`: when the adapter uses its default
transport (`options.fetchImpl === undefined`), the billable POST init carries
`noTransportReplay: true`. An injected `fetchImpl` gets the same init keys as
before: `body, headers, method, proxyOptions, redirect, signal`. A test
asserts this. `proxyAwareFetch` consumes the flag, so it never reaches the
wire, which the test also asserts. Shared global fetch, import globals and
runtime proxy policy are unchanged.

What the fix changes in behaviour: a legacy proxy refusal (`ECONNREFUSED`)
used to fall back to a direct send. It now returns the module's proven-unsent
result, a 502 "could not connect" with no `acceptedJob`. The proxy error keeps
`cause.code`, and `http.js:20` `provenUnsent` still recognises it. The caller
or the combo can retry on purpose. Strict-proxy refusal already behaved this
way through `strictProxyFailure`.

## Coverage of the new test (20 tests)

- Install path, and legacy, strict and direct route selection. Dispatchers
  are reused per proxy URL.
- One physical billable submit for `ECONNRESET`, `EPIPE`, `UND_ERR_SOCKET` and
  the deadline. Each gives exactly 1 receipt, no `accounting`, and
  `acceptedJob` with `cost: null`, `costSource: "accepted-job"`,
  `jobState: "submit-unknown"` and empty `nativeUnits`.
- Proven-unsent `ECONNREFUSED` on the legacy proxy, strict proxy and direct
  routes: 502, no `acceptedJob`, one send on the selected route.
- Key, account and proxy isolation: each key travels only on its own proxy
  pool, and the key never appears in a failed result.
- Normal success (1 receipt, `nativeUnits.images = 1`, exact body), pre-send
  abort (0 sends), in-flight abort (1 send, `submit-unknown`), 2xx with no
  image and 2xx with an unreadable body (`jobState: "accepted"`, 1 send).
- Free reads: discovery GET takes 0 receipts and never posts. A returned image
  URL is never fetched. NanoGPT image has no job status, result or artifact
  endpoint; the submit is synchronous.
- Injected-transport contract unchanged.

## Commands and counts

Execution ran in a private copy at `/var/tmp/nanogpt-2034.mNgQfunm/repo`
(`git archive HEAD`, then the changed files copied in). It used
`env -i PATH=… LANG=C.UTF-8 CI=1` with a private HOME, DATA_DIR, TMPDIR and
XDG_CACHE_HOME, a 300-second ceiling, and
`pnpm install --frozen-lockfile --ignore-scripts --store-dir <private>` for
the root and `tests/`. No borrowed graph was touched.

| Run | Result |
| --- | --- |
| `unit/native-nanogpt-image.test.js`, base | 1 file, 64 passed |
| `unit/nanogpt-image-global-fetch-replay-2034.test.js`, base module | 5 failed, 15 passed (20) |
| both files, fixed module, `--maxWorkers=2` | 2 files, 84 passed (64 + 20) |
| `eslint open-sse/services/providerParity/native-nanogpt-image tests/unit/nanogpt-image-global-fetch-replay-2034.test.js` | 0 problems |

The repository has no typecheck script. No full suite, browser, e2e, Docker or
live vendor run was performed.

## Limits

- The discovery GET (`http.js:105`) is free and keeps the ordinary non-strict
  fallback. Under a legacy proxy, a failed discovery may still be resent
  directly with the selected key. That is existing legacy-proxy policy, and
  this change leaves it alone.
- `nano-gpt.com` is not in `MITM_BYPASS_HOSTS`, so the DNS-bypass branch does
  not apply. `noTransportReplay` would also block its fallback.
- Mocked dispatch only: no proof about live NanoGPT billing, and no claim that
  a replayed request was ever billed twice.
