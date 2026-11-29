# #2034 Soniox TTS/STT default transport replay

Scope: the staged, unregistered `native-soniox-tts-stt` module only. This follows up the candidate row in
[recovery-2689/default-transport-replay.md](recovery-2689/default-transport-replay.md). Base: integration
commit `62d08b11374f1e2dc590594da15e5f7c2cce0a39`. The frozen `5d09a1a6859b` tree was a reference only. No
frozen ancestry was imported.

## Finding

Reproduced. The billable sends went through `sendOnce` → `boundedSend`, whose default `fetchImpl` is
`proxyAwareFetch` (`open-sse/services/providerParity/native-soniox-tts-stt/http.js`). Neither call passed
`noTransportReplay`. With a legacy, non-strict connection proxy, `proxyAwareFetch` resends the request
directly after a proxy failure (`open-sse/utils/proxyFetch.js:1206`, `if (noTransportReplay || nonReplayable)
throw proxyError;` then `sendDirect()`). The string JSON bodies of the TTS POST (`tts.js:197`) and the STT
job create (`stt.js:322`) are not caught by the body-shape guard (`proxyFetch.js:1034`). So a POST the proxy
accepted and then lost could be sent to Soniox a second time.

Abort and deadline did not replay on base. `boundedSend` aborts the fetch signal, and `rethrowTransportAbort`
(`proxyFetch.js:1200`) rethrows before the fallback. The new tests pin that behavior.

## Change

`http.js`: `sendOnce` now uses `sendWithoutReplay` as its default transport when `billable` is true. That
transport is `proxyAwareFetch(url, { ...init, noTransportReplay: true }, proxyOptions)`. The billable sends are
the TTS POST and the STT job create. Nothing else changed:

- An injected `fetchImpl` still receives the same init.
- The free file upload (`billable: false`, FormData) and the status and transcript GETs (`boundedSend` called
  directly in `stt.js:256,347`) keep the ordinary proxy-to-direct fallback.
- Host, selected key, proxy options, `redirect: "manual"`, the abort and deadline races, and the classification
  of outcomes (`provenUnsent`, `acceptedJob`) are unchanged. The retry policy is unchanged.

## Evidence

Test file: `tests/unit/soniox-tts-stt-default-transport-replay-2034.test.js` (31 tests). It runs the real
`proxyAwareFetch` with the physical transport mocked through `__setOriginalFetchForTesting`, and counts every
send on a fixture proxy dispatcher (A or B) and every direct send.

| Run | Own suite | `tests/unit/native-soniox-tts-stt.test.js` |
|---|---|---|
| Base (`http.js` at HEAD) | 12 failed / 19 passed | 67 passed |
| With fix | 31 passed | 67 passed (file byte-identical to HEAD) |

The 12 base failures:

- TTS and STT create each resent directly after `ECONNRESET`, `UND_ERR_SOCKET`, `EPIPE` and
  `UND_ERR_HEADERS_TIMEOUT` (8 tests).
- A proxy `ECONNREFUSED` was followed by a direct send for TTS and for STT create (2 tests).
- The A/B isolation tests sent connection A's request a second time through the direct path (2 tests).

The other cases passed on base and still pass:

- normal success, no-proxy direct success
- deadline and abort while in flight
- a 2xx body that breaks mid-read (unknown cost, `acceptedJob`, no success usage)
- a proven-unsent direct failure (no receipt)
- abort or invalid input before any send
- the upload and GET fallbacks
- static model metadata

The tests ran with workers=2, `env -i`, and a private `/var/tmp` HOME, DATA_DIR, TMPDIR and cache. Dependencies
came from a read-only view of an existing install that has the same `pnpm-lock.yaml`. Nothing was installed.
Report SHA-256 values:

- base own suite JSON `3429e74f2e4f428032ae846e654fe5e6ba663be9d79db3b90deaf0fb809a7d51`
- base protected log `506e03a07fa2dc59c30fddd9be7796eda0929ea275cae2a3f9cc078cdff39efc`
- fixed JSON `0d365ad86d3e62108da25de700ce4fb084b5b609ba28af33c5f91c742ee21de7`

oxlint reports no findings on `http.js`.

## Limits

These are closed mocks only: no live Soniox call, no real proxy or socket. A pass does not prove how the live
service or a real proxy behaves. Duplicate billing is not shown, only a possible duplicate dispatch. The upload
can still be replayed after a proxy failure. That is intentional, because the upload is not billable. The module
stays staged and unregistered. Full-suite, gate and review runs are left to the parent assembly.
