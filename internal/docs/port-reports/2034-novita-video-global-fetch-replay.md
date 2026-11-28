# #2034 Novita video global-fetch transport replay

Scope: the `native-novita-video` module (registered as `novita` in `open-sse/handlers/videoProviders/index.js:21`, `:57` on this tree), one new test file and this report. The shared proxy code, the registry, activation and the protected suite `tests/unit/native-novita-video.test.js` were not touched. The protected suite is byte-identical (sha256 `624e9262cda10d434585172183d2d00991e1bb1c7388e0886601f2bb2d2be749`). The fix sits on the integrated module at base `ff7058340a8`. The frozen `8f4fc37` tree was used as reference only.

This corrects the earlier source-only row for Novita video in `recovery-2689/default-transport-replay.md`. That row called the module "safe for this inventory's `proxyAwareFetch` question" because it never imports `proxyAwareFetch`. A module that calls the ambient `fetch` still reaches `proxyAwareFetch` at runtime, so that conclusion did not hold.

## Finding

- `http.js:69` `boundedFetch` sends with the ambient `fetch(url, { ...init, signal })`. The module has no transport of its own and no injected `fetchImpl`.
- On import, `open-sse/utils/proxyFetch.js` installs `globalThis.fetch = patchedFetch` (`:1233-1235`). The app entry imports it first (`open-sse/index.js:2`). `patchedFetch` (`:1220-1223`) removes `options.proxyOptions` and calls `proxyAwareFetch(url, rest, proxyOptions)`. `proxyAwareFetch` reads the top-level `noTransportReplay` (`:1053`).
- `job.js` sends the billable task submit as a JSON-string POST carrying the selected connection's `proxyOptions` from `resolveCredentialProxyOptions`. A string body counts as replayable (`hasNonReplayableBody`, `:1190`). On a legacy, non-strict connection proxy, any proxy-leg error that is not an abort therefore went to `sendDirect()` (`:1203-1208`). That direct resend happens inside one fetch call, before the module's `provenUnsent` and `acceptedJob` checks run, so the module's accounting could not prevent it.
- Already safe on base: deadline and caller abort (`rethrowTransportAbort`, `:1200`, `:271-274`), strict proxy (`strictProxyFailure`, `:1203-1205`), the direct leg (a single send), a 2xx submit whose body then fails, and a 503 submit answer. In those last two cases the response had already been returned.
- Free reads: the status poll `GET /v3/async/task-result` goes through the same `boundedFetch` with `proxyOptions`. Novita video has no discovery request, no upload, and no artifact download (the result URL is returned, never fetched).

## Reproduction (base, unchanged module)

`tests/unit/novita-video-global-fetch-replay-2034.test.js` runs the module through the installed `patchedFetch`. It asserts that `globalThis.fetch` is the shim's default export, that `open-sse/index.js` imports the shim first, and that `http.js` has no other transport. The physical fetch is replaced through `__setOriginalFetchForTesting`, and each selected proxy (legacy A, legacy B, strict S) gets a fixture dispatcher through `__setProxyDispatcherForTesting`. Every physical send is labelled as a proxy leg or the direct leg by dispatcher identity.

On base, 6 of 21 tests failed, each with `expected [ 'proxy-a', 'direct', 'proxy-a' ] to deeply equal [ 'proxy-a' ]` or the A/B equivalent. In each case the queued answer was accepted as a second task, polled, and returned as a success:

- After the legacy proxy took the POST: ECONNRESET, UND_ERR_SOCKET, EPIPE (request-body write failure) and UND_ERR_HEADERS_TIMEOUT.
- A proven-unsent ECONNREFUSED on the legacy proxy leg.
- Selected-connection A/B isolation: a reset on connection A's proxy was resent directly with A's key.

The other 15 already passed on base. They cover proxied, direct and strict success, the default adapter instance, strict reset versus strict refusal, direct ENOTFOUND and ECONNRESET, deadline, in-flight abort, abort before send, a failed 2xx body, a 503 submit, and three status-GET cases.

## Change

`job.js:147-149` adds `noTransportReplay: true` to the default billable submit init only. Everything else is unchanged:

- The status GET does not get the flag. A failed legacy-proxy status read still falls back to a direct GET. The suite asserts that this produces no new POST and that 503 status retries are GET-only. No new submit can start from any read.
- URL, method, headers, body, selected key and proxy options, `redirect: "manual"`, deadline, abort and refusal mapping stay the same. There is no new retry policy. `proxyAwareFetch` consumes the flag and never puts it on the wire (asserted).
- The protected suite replaces `global.fetch` with a plain stub, which now also receives `noTransportReplay: true` on the POST init. None of its assertions inspect that key, and native undici ignores unknown init keys.

Behavior change: a proven-unsent legacy-proxy failure on the submit (for example ECONNREFUSED) now returns a 502 with no `acceptedJob` and is not resent directly. A failure whose send state is unknown now returns 502 with `acceptedJob` in the `submit-unknown` state (`cost: null`, `costStatus: "unknown"`) and no success usage. The strict-proxy and direct legs were already single-send and keep the same split.

## Current result

The private wrapper ran Vitest 4.1.12 with `--maxWorkers=2`, a 300 s ceiling and `env -i` (PATH, LANG, CI). HOME, DATA_DIR, TMPDIR, the cache, the pnpm store and the Vite `cacheDir` were all private under `/var/tmp`. Dependencies were borrowed read-only from the integration gate graph through ignored symlinks, and nothing was installed or repaired. Only these two files were run:

| Tree | New suite | Protected suite |
| --- | --- | --- |
| base `ff7058340a8` | 15 passed, 6 failed (21) | 62/62 |
| with the change | 21/21 | 62/62 |

With the change, both files were 83/83 on three consecutive runs. ESLint on `job.js` and the new test exited 0.

## Limits

- All mocks are closed: no real proxy, socket, network or Novita call. A pass says nothing about live billing.
- Line numbers refer to the integrated tree. Here `patchedFetch` is at `proxyFetch.js:1220` and the install at `:1233-1235`, not the frozen `:1193` and `:1206-1207`.
- Provider attempt dispatch receipts (`runProviderAttemptDispatch`) were not exercised. No quota context exists outside the gateway route.
- Node was 24.22.3, not the declared 24.22.2. The full suite, browser, e2e and Docker were not run.
- Registration and activation were not changed. The gate and the slice review are left to the parent.
