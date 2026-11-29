# #2034 NanoGPT TTS/STT default transport replay

Scope: the staged, unregistered `native-nanogpt-tts-stt` module only. Nothing is registered or activated. Shared proxy code is not changed.

## Base failure (reproduced)

Base: integration `62d08b11374`. `tests/unit/nanogpt-tts-stt-default-transport-replay-2034.test.js` drives the real `proxyAwareFetch` with a mocked physical fetch (`__setOriginalFetchForTesting`) and fixture proxy dispatchers. The selected connection uses a legacy, non-strict connection proxy. On base, 12 of 39 tests fail, 6 for TTS and 6 for STT. After a proxy `ECONNRESET`, `UND_ERR_SOCKET`, `EPIPE`, `UND_ERR_HEADERS_TIMEOUT` or `ECONNREFUSED`, the same billable POST was sent a second time, directly (`['proxy-a','direct']`). The B-connection case fails the same way (`proxy-b`, then direct). With one physical send intended, the uncertain cases returned a direct-leg success in place of the unknown-cost result.

Cause: `boundedSend` (`open-sse/services/providerParity/native-nanogpt-tts-stt/http.js`) defaulted to plain `proxyAwareFetch`. In `open-sse/utils/proxyFetch.js` the proxy catch block falls back to `sendDirect()` unless `noTransportReplay || nonReplayable` (line 1206). `hasNonReplayableBody` (line 1034) does not cover either body these adapters send. The control tests in the suite run both shapes through `proxyAwareFetch` without the flag and confirm the resend, so this is tested, not assumed:

- TTS (`tts.js:223`): JSON string body.
- STT (`stt.js:219`): multipart `FormData`. It has no `getReader`, `pipe`, `stream` or async iterator.

The deadline, in-flight abort and 2xx-body-failure cases already sent only once on base. `rethrowTransportAbort` (line 271) rethrows when the signal aborts, and a body failure happens after `proxyAwareFetch` has returned.

## Change

`http.js` now defaults `fetchImpl` to a local `defaultTransport`, which calls `proxyAwareFetch(url, { ...init, noTransportReplay: true }, proxyOptions)`. This uses the existing flag at the one default billable callsite.

These stay the same:

- Host and URL.
- Selected credential and proxy options (`resolveCredentialProxyOptions`).
- `redirect: "manual"`.
- Body, abort and deadline handling.
- Accepted-job classification.
- The injected `fetchImpl` contract: the same init, with no flag.

No retry policy changed. The module makes no free discovery, read or upload calls: models are static, and both adapters make one POST each. The suite asserts that no send happens without a submit.

## Current pass (private wrapper, borrowed read-only deps, 2 fork workers)

- Own suite: 39/39 pass (fails 12/39 on base).
- `tests/unit/native-nanogpt-tts-stt.test.js`: byte identical, sha256 `12aa3dbca36723c111af6492b4ed99278e32abc49c16aa524ae06938c42174cc`. Run together with `nanogpt-native-audio-formats.test.js` and `embedding-stage-transport-replay-2034.test.js`: 165/165 pass.
- `eslint` on the changed and new files: clean.

## Limits

These are mocked-transport results only. There were no live provider calls, no full suite, no browser runs and no anti-slop/oxlint run (it writes a bundle). They do not show that NanoGPT billed twice, and they say nothing about production activation. There is one existing behavior the suite records but does not change: an upload whose `arrayBuffer()` rejects makes `transcribe` throw before any send. Recovery assembly, gate and review are separate.
