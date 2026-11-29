# #2034 Gladia STT default transport replay

Scope: the staged, unregistered `native-gladia-stt` module only. Nothing is registered, activated or published by this change. Follows up the Gladia row of `internal/docs/port-reports/recovery-2689/default-transport-replay.md`.

## Base

- Implementation base: integration commit `62d08b11374f1e2dc590594da15e5f7c2cce0a39`.
- The module tree at that base is `fb7738e60d6deb7185c402cdc52729382ae67862`, the same tree as frozen source `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`. Frozen ancestry was not imported.

## Finding (reproduced)

`boundedSend` defaulted to `proxyAwareFetch` (`http.js`), and none of the three Gladia steps set `noTransportReplay`. With a legacy, non-strict connection proxy, `proxyAwareFetch` resends a replayable body directly after a proxy transport error (`open-sse/utils/proxyFetch.js:1190-1208`). The job-create body is a JSON string, which counts as replayable, so a create that the proxy accepted and then lost (ECONNRESET, UND_ERR_SOCKET, EPIPE, UND_ERR_HEADERS_TIMEOUT) was sent a second time, directly. That second send happens inside `proxyAwareFetch`, before the adapter can attach `acceptedJob`. In the test, the replayed create succeeded, the job was polled, and the result was reported as a plain success.

Caller abort and the adapter deadline did not replay even at base, because `rethrowTransportAbort` (`proxyFetch.js:1200`) rethrows when the signal has aborted. A 2xx whose body fails mid-read also did not replay. The new suite pins all three cases.

## Change

- `http.js` `boundedSend`: new `noTransportReplay` option (default false). It is added to the init only on the default `proxyAwareFetch` path. An injected `fetchImpl` gets the same init as before. `sendOnce` passes the option through.
- `stt.js`: only step 2, the billable `POST /v2/pre-recorded` job create, passes `noTransportReplay: true`.
- The following are unchanged: the free multipart upload, which keeps the ordinary proxy-to-direct fallback and has no `acceptedJob`; the result-poll GET, which still calls `boundedSend` directly and keeps its fallback; host; selected credential and proxy; manual redirect refusal; body; abort; deadlines; and the accounting classification. No generic retry policy was touched.
- With the flag on, a proxy ECONNREFUSED on the create now fails closed (502, no receipt) and is no longer sent directly. This matches the embedding fix (`b4f8bdefdf3`).

## Evidence

Tests ran with `vitest run --maxWorkers=2` on exactly two files: `tests/unit/gladia-stt-default-transport-replay-2034.test.js` (new, 19 tests) and `tests/unit/native-gladia-stt.test.js` (protected, 40 tests, byte-identical, sha256 `49328ce14301cf399356ff8d5e503c5847334fe3d4a948bf5fa44c732cecf7e5`). The physical fetch and the proxy dispatchers were mocked under the real `proxyAwareFetch`. No network, socket or live provider call was made.

- Base, with the product files reverted: 6 failed, 53 passed. The four uncertain-failure create cases, the proxy ECONNREFUSED case and the A/B isolation case each recorded `create:proxyA` followed by `create:direct`.
- Current: 59 passed.
- `eslint` on the module and the new test: exit 0. `scripts/check-anti-slop.mjs`: OK.
- Not run: the full suite, browser, e2e, Docker or live tests.

## Limits

This is mock-transport evidence only. It says nothing about Gladia's real billing or the behavior of a live proxy. A free upload that is replayed directly can leave a second stored file on the account. That matches the source, bills nothing, and was left unchanged on purpose. Assembly, the gate and review are a separate parent step.
