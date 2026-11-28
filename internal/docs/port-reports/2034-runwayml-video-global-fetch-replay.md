# #2034 Runway video global-fetch transport boundary

Scope: `open-sse/services/providerParity/native-runwayml-video/index.js`, the new test `tests/unit/runwayml-video-global-fetch-replay-2034.test.js`, and this report. No shared proxy, registry, catalog, or activation file changed. This report does not claim READY. Nothing was pushed, and no PR was opened.

## Base

- Branch base: `ff7058340a8e6a1d2912f678c93ceb86ecf0a0fa`.
- Module blob at base: `1ea9ed10305af71a3fc7c2ac97eb3835386848b6`. This is the same blob as the frozen `8f4fc37` reference. That commit was used only for comparison. The integrated module is the source of truth.
- `tests/unit/native-runwayml-video.test.js` is byte-identical before and after this change: blob `474458222a96f1bfda203ca1637acde1637c49c7`, sha256 `c16c45cdfd44dd63af627584946a369fc98d15e854901c64ed35e65f6efe27b7`. In this integrated checkout, its isolated block asserts that the adapter is registered on `runwayml` and `runway`. That block was not edited.

## Primary-source transport path (this checkout)

- `open-sse/utils/proxyFetch.js:26` captures `originalFetch`. Lines 1220-1222 define `patchedFetch(url, options)`. It destructures only `options.proxyOptions` and calls `proxyAwareFetch(url, rest, proxyOptions || null)`. Lines 1233-1235 install `globalThis.fetch = patchedFetch` when the module is imported. `open-sse/index.js:2` performs that side-effect import.
- `proxyAwareFetch` consumes top-level `noTransportReplay` at :1053. Without that flag, a non-strict proxy failure on a body that `hasNonReplayableBody` (:1190) does not flag as non-replayable (a JSON string counts as replayable) falls through :1206 to `sendDirect()` at :1208. The code at :1203 throws for strict routes, and :1129 refuses a strict route that has no proxy URL before anything is sent.
- The adapter calls the bare global `fetch` when a request runs (`index.js:89`). Import order therefore has no effect: the transport is whatever `globalThis.fetch` holds when the call happens. The test checks that this is the installed `patchedFetch` and drives the module's default export as well as the factory. No fetch is injected.

## Defects found at base

1. **The selected proxy was ignored.** Base spread `...resolveCredentialProxyOptions(credentials)` into the top level of the fetch init. `patchedFetch` reads only `options.proxyOptions`, so it received `null`, and the connection proxy, strict flag and relay were all dropped. Every submit, poll and status read went out directly, or through ambient `HTTP(S)_PROXY` if one was set. In the base run, the new test recorded `POST direct, GET direct` where it expected `POST proxyA, GET proxyA`.
2. **The billable submit was replayed.** A build that adds only `proxyOptions:` (intermediate, scratch-only) shows a legacy proxy `ECONNRESET`, `EPIPE` or `UND_ERR_SOCKET` followed by a second physical `POST direct` of the same job. The legs were `POST proxyA, POST direct, GET proxyA`, which means two billable generations from one request.
3. **Proven-unsent failures were overstated.** A connect-phase failure (`ECONNREFUSED`, `ENOTFOUND`, ...) or a strict route with no proxy URL still returned an `acceptedJob` with an `outcome-unknown` marker, even though no submit had left the process.

## Change (module only)

- `index.js:87`: pass `proxyOptions: resolveCredentialProxyOptions(credentials)` as the one key that `patchedFetch` reads.
- `index.js:88`: only the default billable POST init carries `noTransportReplay: true`. Status `GET`s keep the ordinary replay behaviour, because a read is free and resending it cannot create a job.
- `index.js:18-21, 108-111`: if the submit fails with an allowlisted connect-phase code, or with the shared strict-route refusal message, and the caller has not aborted, `mayBill` is cleared, so the result carries no `acceptedJob`. Every other submit failure keeps the `outcome-unknown` marker with null cost. This covers reset, broken pipe, closed socket, deadline, a failed 2xx body, malformed acceptance, 5xx and in-flight abort.
- The adapter has no injected-fetch option, so there was no injected contract to keep. The original suite's `vi.stubGlobal('fetch')` mocks still receive the same method, headers, redirect, body and signal. The new keys are extra, and `toMatchObject` assertions are unaffected.

## Boundaries covered by the new test (17 tests)

The shim is the real installed `patchedFetch` and `proxyAwareFetch`. The physical sends go to a mocked `originalFetch` (`__setOriginalFetchForTesting`) and to identity-only fixture dispatchers for two legacy proxies (`__setProxyDispatcherForTesting`). No live proxy, socket or vendor is involved, and all keys are synthetic.

- One physical submit plus status reads through the selected legacy proxy. Both guard keys are consumed by the transport and do not appear on the wire. Success reports `nativeUnits.videos` with null/unknown cost. The default export takes the same route, and a direct connection sends directly.
- Legacy `ECONNRESET`, `EPIPE` and `UND_ERR_SOCKET`, a per-request deadline, and a failed 2xx body each produce exactly one `POST proxyA` (checked after a 30 ms settle for late fallback) and an `outcome-unknown` `acceptedJob` with `cost: null` and no `accounting`.
- A strict proxy failure stays on the proxy leg.
- Proven unsent: proxy `ECONNREFUSED`, direct `ENOTFOUND`, and a strict route with no URL (zero sends) produce no `acceptedJob` and no accounting.
- Key/account/proxy isolation: a failed connection A on proxy A is followed by connection B, which uses only proxy B and key B, with no traffic for A.
- Status reads: a legacy poll failure may fall back to a direct `GET`, but there is still only one `POST`. A failed task, or an in-flight poll abort, keeps the job uncertain without resubmitting.
- Aborts: a pre-send abort sends nothing (499, no `acceptedJob`). An in-flight submit abort gives 499, an uncertain `acceptedJob`, and no fallback.

Discovery, result and artifact boundaries: the adapter has a static model list with no discovery call. It returns the artifact URLs from the task output and never downloads them. Polling (`GET /tasks/{id}`) is the only post-submit traffic, and the test covers it.

## Counts

All runs used Vitest with `--maxWorkers=2` in a private `/var/tmp` wrapper: a `git archive HEAD` copy plus the changed files, `env -i` with private `HOME`, `DATA_DIR`, `TMPDIR` and cache, and a private `cacheDir`. The wrapper borrowed a sibling worktree's dependency graph read-only. Its lockfiles are identical to this checkout's, and nothing was installed into it, relinked or repaired.

| Tree | `native-runwayml-video.test.js` | new 2034 test |
| --- | --- | --- |
| Base module | 32/32 pass | 3 pass, 14 fail |
| Proxy-key-only intermediate (scratch) | n/a | 12 pass, 5 fail (direct POST replay, overstated unsent) |
| Current | 32/32 pass | 17/17 pass |

Related run on the current tree: these two files plus `provider-staging-ownership.test.js` and `register-native-04.test.js`, 4 files and 140/140 tests passing. ESLint on the module and the new test exited 0. `node --check` passed on the module. The repository has no typecheck script. `lint:anti-slop` could not build inside the partial wrapper copy, so it was not run. The full suite, browser, e2e, Docker and live vendor checks were not run.

## Limits

- The strict-route-with-no-URL check matches the fixed shared refusal text at `proxyFetch.js:1129`. If that text changes, the case falls back to the conservative `outcome-unknown` marker rather than to a replay.
- An ambient env proxy with no selected connection proxy still uses the shared legacy policy for GETs. The submit never replays, because `noTransportReplay` covers every route.
- Once a submit has succeeded, a failed status poll on the legacy route may still fall back directly. That fallback is deliberate, because the read is free.
