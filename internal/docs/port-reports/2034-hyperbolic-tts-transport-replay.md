# #2034 Hyperbolic TTS default transport replay

Scope: the staged, unregistered `native-hyperbolic-tts` module only. This change does not edit shared proxy code, the registry, or registration state.

## Finding

`internal/docs/port-reports/recovery-2689/default-transport-replay.md` listed Hyperbolic TTS as a candidate. The candidate is confirmed.

- `open-sse/services/providerParity/native-hyperbolic-tts/tts.js` sends one billable JSON POST (`{ text }`, Bearer key) to the fixed `HYPERBOLIC_TTS_URL`. It goes through `sendOnce` → `boundedSend` in `http.js`.
- On base, `boundedSend` defaulted `fetchImpl` to bare `proxyAwareFetch`. `proxyAwareFetch` (`open-sse/utils/proxyFetch.js`, proxy branch near the `noTransportReplay || nonReplayable` check) catches a proxy-dispatch failure on a non-strict connection proxy and calls `sendDirect()`. A JSON string body is not caught by `hasNonReplayableBody`, so no existing body guard stopped the replay.
- The adapter's `acceptedJob` marking runs after `proxyAwareFetch` returns. It cannot stop a second send made inside it.

## Change

`http.js`: the default transport is now `defaultSend`, which calls `proxyAwareFetch(url, { ...init, noTransportReplay: true }, proxyOptions)`. An injected `fetchImpl` still gets the same plain init (`body, headers, method, redirect, signal`). The host, the selected credential and its proxy options, `redirect: "manual"`, the abort and deadline handling, response and audio validation, and unknown-cost accounting are unchanged. The retry policy is unchanged. The module has no free discovery, read, or upload path; its models are static.

A proxy failure with a pre-connect code (for example `ECONNREFUSED` from the proxy) now also ends without a direct send. It still returns 502 with no `acceptedJob`, the same as the #2034 embedding fix (`b4f8bdefdf3`).

## Evidence

New suite: `tests/unit/hyperbolic-tts-default-transport-replay-2034.test.js` (16 tests). It runs the real `proxyAwareFetch` with the physical fetch replaced through `__setOriginalFetchForTesting`, and uses fixture proxy dispatchers A and B on a legacy, non-strict connection proxy. Every physical send is counted and labelled as a proxy leg or the direct leg.

Run: private wrapper, `env -i`, private HOME, DATA_DIR, TMPDIR and caches, `--maxWorkers=2`, and these two files only. Dependencies were borrowed read-only from a lockfile-identical checkout, with the Vite cache redirected to a private directory.

| Tree | New suite | `native-hyperbolic-tts.test.js` |
| --- | --- | --- |
| Base (`62d08b11374`, test added, product untouched) | 11 passed, **5 failed**: each failure was `['proxy-a','direct']` instead of `['proxy-a']` (ECONNRESET, UND_ERR_SOCKET, EPIPE, UND_ERR_HEADERS_TIMEOUT, proxy ECONNREFUSED) | 52 passed |
| Fixed | 16 passed | 52 passed |

On the fixed tree, the suite checks the following:

- Uncertain failures (reset, closed socket, EPIPE, headers timeout, deadline, caller abort, broken 2xx body, 500) make one physical send. They return an unknown-cost `acceptedJob` with no success accounting.
- A proven-unsent failure (proxy ECONNREFUSED, direct ENOTFOUND, or a signal already aborted) makes no further send and returns no `acceptedJob`.
- A 503 is one send. This change left it without `acceptedJob`; [2034-hyperbolic-tts-submit-503.md](2034-hyperbolic-tts-submit-503.md) supersedes that and marks it as uncertain accepted work.
- Keys A and B each go out through their own proxy.
- Normal success through the proxy and direct still works.
- The injected-fetch contract is unchanged.

`tests/unit/native-hyperbolic-tts.test.js` is byte-identical (sha256 `31fbdcbba33cbb99848f651541af10e82a3c53cfda5756cde62ddcce72c94821`). ESLint passes on both changed source and test files.

## Limits

- All transports are mocked. Nothing here says anything about the live Hyperbolic service or a real proxy.
- The full suite, browser, e2e, Docker, and live runs were not executed.
- The module stays unregistered. Recovery assembly, gating, and review are separate parent steps.
