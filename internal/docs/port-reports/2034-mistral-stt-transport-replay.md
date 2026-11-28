# #2034 Mistral STT default transport replay

Scope: the staged, unregistered `native-mistral-stt` adapter only. The candidate came from `internal/docs/port-reports/recovery-2689/default-transport-replay.md` (Mistral STT row).

## Base and reference

- Implementation base: `62d08b11374` (integration). Frozen reference `8f4fc37` has the same `native-mistral-stt/` tree (empty diff) and the same gap. Nothing was imported from the frozen ancestry.

## Finding (reproduced on base)

- `open-sse/services/providerParity/native-mistral-stt/http.js` `boundedSend` defaulted `fetchImpl` to `proxyAwareFetch` and passed no `noTransportReplay`.
- The billable POST body is a `FormData` with a `Blob` file part (`stt.js` `buildMistralTranscriptionRequest`). `open-sse/utils/proxyFetch.js` `hasNonReplayableBody` (line 1034) checks only for a Blob/File body, stream-like methods, and a consumed `Request`. A `FormData` matches none of them, so it is treated as replayable. On a non-strict proxy failure, `proxyAwareFetch` (line 1206) then falls back to `sendDirect()` with the same body.
- The new suite was run on base with the real `proxyAwareFetch`, the physical fetch mocked via `__setOriginalFetchForTesting`, and a pinned fixture proxy dispatcher. A legacy, non-strict connection proxy produced 6 failures out of 17 tests. ECONNRESET, UND_ERR_SOCKET, EPIPE and UND_ERR_HEADERS_TIMEOUT each sent `proxy-a` and then `direct`: the multipart upload went out a second time with no proxy. Proxy ECONNREFUSED also fell back to direct, and so did connection A's reset in the A/B case. Deadline, caller abort, 503 and the broken 2xx body already sent only once, because `rethrowTransportAbort` or an HTTP answer ends the call before any fallback.

## Change

- `http.js`: a module-local `defaultSend` calls `proxyAwareFetch(url, { ...init, noTransportReplay: true }, proxyOptions)`. It is used only when no `fetchImpl` is injected. An injected `fetchImpl` gets the same init as before (`body, headers, method, redirect, signal`) and the selected credential's proxy options. Host, key, proxy selection, `redirect: "manual"`, the deadline/abort race, body handling and result classification are unchanged. No shared proxy or retry code was touched.

## Evidence

- Own suite: `tests/unit/mistral-stt-default-transport-replay-2034.test.js` (17 tests). It covers one physical send on each uncertain failure, the deadline, in-flight abort and pre-send abort (zero sends), the broken 2xx body, and a 503 with unknown cost and no success usage. It also checks that proven-unsent proxy/direct failures produce no `acceptedJob`, A/B key and proxy isolation, proxy and direct success, the multipart/Blob body reaching the physical send intact, local refusals before any send, static models, and the injected-transport contract.
- Base: 6 failed, 11 passed. With the change: own suite plus `tests/unit/native-mistral-stt.test.js` and `tests/unit/mistral-stt-source-contract.test.js` give 3 files and 75 tests passed (private wrapper, `maxWorkers=2`).
- `tests/unit/native-mistral-stt.test.js` is byte identical to base (sha256 `fe04761c8650111024cba810a6d19cc74a8f3dbca7c2f2919e9d4710ea9f1bd4`). eslint passed on both changed JS files.

## Limits

- Mocked physical transport only. No real proxy, socket or Mistral call was made, and the live outcome is not shown. No full suite, anti-slop lint, typecheck, browser, e2e or Docker run was done. Proxy ECONNREFUSED now stays on the proxy leg (502, no `acceptedJob`) instead of falling back to direct, which matches the embedding correction. The adapter is still unregistered.
