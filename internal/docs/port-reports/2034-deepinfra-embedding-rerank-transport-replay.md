# #2034 DeepInfra embedding/rerank default transport replay

Scope: `native-deepinfra-embedding-rerank` only (private, unregistered stage). Follows the
candidate listed in `internal/docs/port-reports/recovery-2689/default-transport-replay.md`.
Implementation base: integration `62d08b11374`. The frozen `8f4fc37` was used as a reference
only; none of its history was imported.

## Finding (reproduced)

`service.js` `request()` defaulted `fetchImpl` to `proxyAwareFetch` and sent the embedding
and rerank JSON POSTs without `noTransportReplay`. With a legacy, non-strict connection proxy,
`proxyAwareFetch` resends the request directly after any non-abort proxy failure
(`open-sse/utils/proxyFetch.js`, proxy branch: `if (noTransportReplay || nonReplayable) throw
proxyError;` then `sendDirect()`). A string JSON body is replayable, so the body-shape guard
(`hasNonReplayableBody`) did not stop it. The service's "no refresh/retry/failover" comment
held only at the application layer.

Base run, real `proxyAwareFetch` with a mocked physical transport (`__setOriginalFetchForTesting`)
and fixture proxy dispatchers: 12 of 30 new tests failed, each showing `["proxy-a", "direct"]`
physical sends, for both embedding and rerank, after `ECONNRESET`, `UND_ERR_SOCKET`, `EPIPE`,
`UND_ERR_HEADERS_TIMEOUT`, a proxy `ECONNREFUSED`, and in the A/B isolation case. The direct leg
returned a success, so one call could run and bill twice. Deadline, caller abort and mid-read body
failure were already single-send: `rethrowTransportAbort` stops the fallback on an aborted signal,
and a body failure happens after `proxyAwareFetch` has returned.

## Change

`open-sse/services/providerParity/native-deepinfra-embedding-rerank/service.js`: when no
`fetchImpl` is injected, the POST call passes `{ ...init, noTransportReplay: true }` to
`proxyAwareFetch`. GET discovery passes `init` unchanged and keeps its direct fallback. An
injected `fetchImpl` still receives the same `(url, init, proxyOptions)`. Host, the selected
credential and proxy options, `redirect: "manual"`, body, abort, deadline, and the
`acceptedJob` and `unsentCodes` classification are unchanged. Shared proxy code and retry
policy are untouched.

## Evidence

New suite: `tests/unit/deepinfra-embedding-rerank-default-transport-replay-2034.test.js` (30 tests).
It covers embedding and rerank separately: a normal single proxied send with an exact
URL/headers/body/redirect; direct-only sends; uncertain failures giving exactly one physical
send and an unknown-cost `acceptedJob` with no success accounting; deadline (504) and caller
abort (499); a pre-aborted request (no send); mid-read body failure (`completed-unread`);
proven-unsent proxy/direct failures with no `acceptedJob`; and A/B key and proxy isolation. The
suite also pins free GET discovery (one proxied read; proxy reset still falls back directly; no
`acceptedJob`) and the injected-`fetchImpl` init contract. This stage has no upload path.

Current run (workers 2, private env): the new suite, protected
`tests/unit/native-deepinfra-embedding-rerank.test.js` (71, byte-identical, not edited), and
`tests/unit/embedding-stage-transport-replay-2034.test.js` (37) all pass, 138/138.
`register-native-04` and `handler-cores-parity` also pass (99/99). `eslint` on both changed files,
`lint:anti-slop` and `node --check` are clean.

## Limits

Mocked transport only. No live provider call, full suite, browser, e2e or Docker run. The
change does not register the stage or activate it publicly. A replay is a possible duplicate
dispatch. It is not proof of duplicate billing in production.
