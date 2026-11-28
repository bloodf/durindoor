# #2034 deAPI embedding default transport replay

Scope: `open-sse/services/providerParity/native-deapi-embedding` only. This is the candidate from
`internal/docs/port-reports/recovery-2689/default-transport-replay.md` (DeAPI embedding row). No shared
proxy code, registry, catalog or public activation changed.

## Finding

The default transport in `adapter.js` called
`proxyAwareFetch(url, init, resolveCredentialProxyOptions(credentials))` without `noTransportReplay`.
The adapter sends one billable JSON `POST` per call to the fixed host `https://oai.deapi.ai/v1/embeddings`.
It has no GET discovery because models are static, and no upload. The body is a string, so
`hasNonReplayableBody` does not block replay. With a legacy, non-strict connection proxy, a proxy-leg
failure that comes after the send (`ECONNRESET`, `UND_ERR_SOCKET`, `EPIPE`, `UND_ERR_HEADERS_TIMEOUT`)
falls through to `sendDirect()` in `open-sse/utils/proxyFetch.js` (the proxy `catch` branch of
`proxyAwareFetch`). One embed call could therefore run and bill twice. `boundedFetch` (`http.js`) does
not prevent this, because the replay happens inside the single `send` it wraps.

Caller abort and the adapter deadline already stopped the replay through `rethrowTransportAbort`.
A proven-unsent `ECONNREFUSED` on the proxy leg was also resent directly.

## Change

`adapter.js`: the default transport now passes `{ ...init, noTransportReplay: true }`. This matches the
staged CLOVA, Mixedbread and NanoGPT fix (`tests/unit/embedding-stage-transport-replay-2034.test.js`).
The following stay unchanged:

- host, headers and body
- the selected credential and its proxy options
- `redirect: "manual"`
- abort and deadline handling
- `acceptedJob` mapping
- an injected `fetch`, which still receives the same init without the flag

## Evidence

New suite: `tests/unit/deapi-embedding-default-transport-replay-2034.test.js` (18 tests). It drives the
real `proxyAwareFetch` through `__setOriginalFetchForTesting` and `__setProxyDispatcherForTesting`, and
counts each physical send as a proxy or direct leg. It covers:

- normal proxied and direct success
- A/B key and proxy isolation
- one send on reset, closed socket, EPIPE, headers timeout, deadline, abort, mid-read body failure and 5xx,
  each with unknown-cost `acceptedJob` and no success accounting
- proven-unsent proxy and direct failures, with no `acceptedJob`
- pre-send abort and a refused body, with no send
- static discovery
- the injected-fetch contract

| Tree | Result |
|------|--------|
| Base `62d08b11374` (new suite + protected suite) | 6 failed, 64 passed |
| With the change (new + protected + three-adapter replay suite) | 107 passed |
| With the change, plus `register-native-05` and `review-x-media-registry` | 218 passed |

The six base failures are the four post-send proxy errors, the A/B proxy-B reset and the proxy
`ECONNREFUSED`. Each showed `[proxy, "direct"]` sends. `tests/unit/native-deapi-embedding.test.js` is
byte-identical (sha256 `7647c332…8e38`). No mocks were broadened and no baseline was edited.

## Limits

- All sends are mocked; nothing here says anything about the live deAPI service.
- The `withProxy` direct-transport and relay paths are not used by this adapter and are not exercised.
- Full suite, browser, e2e and Docker were not run. Assembly, gate and review are left to the parent.
