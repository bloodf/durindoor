# #2034 Rev AI STT default transport replay

## Scope

The staged, unregistered `native-revai-stt` adapter only. This change does not touch shared proxy code, the provider registry, or the public catalog, and it does not register or activate the adapter. The candidate came from `internal/docs/port-reports/recovery-2689/default-transport-replay.md` (Rev AI row). The fix follows the confirmed embedding pattern in `0a10696601d`. The Rev AI request boundaries were traced on their own, not copied from that pattern.

## Boundaries traced

- `stt.js` `transcribe`, step 1: the job submit is `POST https://api.rev.ai/speechtotext/v1/jobs`. Its body is a multipart `FormData` with the `options` text part and a `media` Blob. It goes through `http.js sendOnce` (`billable: true`). This is the only billable send, and `sendOnce` has no other caller in the module.
- Steps 2 and 3 are reads: status `GET /jobs/{id}` and transcript `GET /jobs/{id}/transcript`. Both call `http.js boundedSend` directly, not `sendOnce`.
- There is no separate media upload: the media travels inside the submit. The adapter has no network discovery either. Its models are static, and `REVAI_VALIDATE_URL` is a constant that this module never sends.
- `boundedSend` falls back to `proxyAwareFetch` when no `fetchImpl` is injected.
- `open-sse/utils/proxyFetch.js` `proxyAwareFetch`: when a proxied send fails on a non-strict proxy, it calls `sendDirect()` unless `noTransportReplay` is set or `hasNonReplayableBody` is true. `hasNonReplayableBody` only matches stream-shaped bodies (`getReader`/`pipe`/`stream`/async iterator) or a used `Request`. A `FormData` object matches none of these, so the existing body guard does not protect the multipart submit.

## Base failure (reproduced)

At base `62d08b11374`, with the new suite and the shared proxy left unchanged, the real `proxyAwareFetch` ran over a mocked physical fetch (`__setOriginalFetchForTesting`) and a fixture proxy dispatcher. The selected connection used a legacy proxy with `strictProxy: false`. Six of the new suite's 17 tests failed. When the proxy leg failed with ECONNRESET, UND_ERR_SOCKET, EPIPE or UND_ERR_HEADERS_TIMEOUT, the physical sends were:

```
POST proxyA, POST direct, GET proxyA, GET proxyA
```

So the multipart job was submitted a second time over the direct route, and the duplicate ran to a reported success with usage. A proven-unsent proxy failure (ECONNREFUSED) also fell back to a direct submit. The A/B isolation case failed for the same reason. The deadline, abort, aborted-before-send and broken-2xx-body cases already passed on base. That is expected: `rethrowTransportAbort` stops the fallback after an abort, and a failure while reading the body happens after `proxyAwareFetch` has returned.

## Change

In `open-sse/services/providerParity/native-revai-stt/http.js`, `sendOnce` now uses a default `submitTransport` when no `fetchImpl` is injected and the send is billable. `submitTransport` calls `proxyAwareFetch` with the existing `noTransportReplay: true` option. Everything else is unchanged:

- Status and transcript reads still use the plain default transport.
- An injected `fetchImpl` is called exactly as before.
- Host, the selected key and proxy, `redirect: "manual"`, the body, the abort signal, the deadline, and the error/`acceptedJob` classification all stay as they were.

There is no retry-policy change. One trade-off: after a pre-connect proxy failure (ECONNREFUSED), the submit is no longer tried directly. It returns a 502 with no `acceptedJob`, which matches the embedding fix.

## Current result

Exit codes: base 1, fixed 0.

At the fixed state, the new suite and the protected `tests/unit/native-revai-stt.test.js` together pass 57 of 57 tests (2 files). The suite was run with Vitest `--maxWorkers=2`, both files named explicitly, in a private `env -i` clone with a private HOME, DATA_DIR, TMPDIR, caches and pnpm store.

The protected test file is byte-identical to base. Its SHA-256 is `27b93b1f602426a5125066a0e308a15dc75b8267c396c52bafd941c29bf79060` both at HEAD and in the run.

New suite `tests/unit/revai-stt-default-transport-replay-2034.test.js` covers:

- one physical send on uncertain failures, with unknown-cost `acceptedJob` (`submit-unknown`) and no success usage
- the deadline (504) and in-flight abort (499) cases
- abort before send: no send
- a broken 2xx body: one send, `acceptedJob` `accepted`
- proven-unsent through the proxy and directly: no `acceptedJob`
- A/B key and proxy isolation
- proxied and direct success, including the multipart wire parts, `redirect: "manual"`, and the guard never reaching the wire
- status and transcript GETs that still fall back directly without a resubmit
- the injected `fetchImpl` init keys, unchanged
- static model discovery: no send

## Limits

- Mocked transport only. There was no live provider call, real proxy or socket, browser, Docker, or full suite.
- Lint was not run: the borrowed-deps eslint invocation was denied in this session. `node --check` passed on the changed module.
- The result says nothing about live Rev AI billing. A transport fallback is a possible duplicate dispatch, not proof of duplicate billing.
- Recovery assembly, the gate, and review are separate later steps.
