# Kiro outcome tap uses the central SSE reader (#2266, #2034)

## Current result

`tapExecutorOutcomeFrames` in `open-sse/handlers/chatCore/streamingHandler.js` now reads provider frames with `createSseFrameReader` from `open-sse/utils/sseFrames.js`. The reader is the shared WHATWG frame splitter (`parseSseFrame` on each completed frame, including an unterminated tail on `flush()`). The tap still runs only for `kiro`, before format translation, and still writes the same per-request holder `{ partialOutput }`.

A frame counts only when its parsed `data` is a JSON record, `upstreamPartialOutput === true`, and `error` is a record. A false boolean, the string `"true"`, a missing `error`, an array `error`, and the same characters nested inside a string leave the holder false. Malformed JSON is ignored. The holder is never filled from the client body, from another provider's bytes, or from upstream prose.

The transform enqueues each original chunk after inspection. Tests compare the concatenated output bytes with the concatenated input, including a frame larger than `MAX_PENDING_SSE_LINE_BYTES` (64 MiB) followed by a normal marker frame. The over-cap frame does not become a marker; the following frame still can. SHA-256 of that output matches the input. A 70 KiB marker split into 1000-byte pieces still sets the holder. One-byte cuts, a UTF-8 code unit split inside `arrêt`, CRLF split between CR and LF, CR-only frames, a multi-line `data` frame, a `: ka` comment, and a `{broken` frame ahead of the marker keep the bytes and the marker rule.

`createSseFrameReader()` is called with its default cap. An `invalid_sse_payload` from that cap is the inspection bound. Other errors from the reader are rethrown. Provider body errors and client cancellation are outside that catch. The direct tap forwards the cancel reason. The streaming handler's disconnect pipe also cancels the provider body.

The temporary inventory row `handlers/chatCore/streamingHandler.js` is removed from `tests/unit/review-x-sse-final.test.js`. The `FIELD` and `SPLIT` detectors are unchanged. The file no longer matches both, so the hand-splitter list stays equal to the remaining reasons. The other exception strings are unchanged, including the Kiro executor, `kiro-to-openai`, and `kiroCreateResponse` rows, and the `codebuddy-protocol` deletion.

No change to `open-sse/utils/sseFrames.js`, `open-sse/executors/kiro.js`, `open-sse/translator/**`, the four protected suites, or `src/**`.

## What this run does not show

Account-access live acceptance was waived by Heitor on 2026-11-28. It was not run. This report does not treat that waiver as a pass. There is no live provider call, no parity claim against production Kiro, and no claim that every SSE consumer now uses the central reader. The remaining `ALLOWED` rows are still hand splitters with their existing reasons.

The private install used `pnpm install --frozen-lockfile --ignore-scripts`, so `better-sqlite3`'s native binding is absent. Suites that reach the real database log a `node:sqlite` fallback and, in `kiro-exception-terminal-19723`, one `database is not open` write. Those assertions still passed. Network, localDb, usageDb, and rate-limit evidence are mocked. Kiro bytes in the new pipeline tests are CRC-framed EventStream fixtures of the same shape as `verify-kiro-contention-1636-2034.test.js`, served by the mocked fetch. There is no separate gateway process.

## Evidence

Command prefix: `env -i` with private `HOME`, `DATA_DIR`, `TMPDIR`, `XDG_CACHE_HOME`, and `npm_config_cache` under `/var/tmp`, `CI=true`, `LANG=C.UTF-8`, `timeout -k 5s 295s`, `--maxWorkers=2`. File guards required all six test files to exist. Exit 0.

| File | Result |
| --- | --- |
| `unit/kiro-outcome-central-sse-reader-2034.test.js` | 22 passed |
| `unit/verify-kiro-contention-1636-2034.test.js` | 29 passed |
| `unit/kiro-exception-terminal-19723.test.js` | 44 passed |
| `unit/kiro-credit-cooldown-2664.test.js` | 2 passed |
| `unit/provider-retry-delay-settings-2895.test.js` | 13 passed |
| `unit/review-x-sse-final.test.js` | 264 passed |
| Total | 6 files, 374 passed, 0 failed, 0 skipped |

`git diff` of `kiro-exception-terminal-19723.test.js`, `kiro-credit-cooldown-2664.test.js`, `provider-retry-delay-settings-2895.test.js`, `verify-kiro-contention-1636-2034.test.js`, `open-sse/utils/sseFrames.js`, and `open-sse/executors/kiro.js` is empty. ESLint on the handler and the two edited test files exited 0. `node scripts/check-anti-slop.mjs` reported 0 diagnostics across 3757 files.

The real pipeline cases drive `handleSingleModelChat` for streamed OpenAI and Claude. Positive metering (`usage: 0.01`) flags `upstreamPartialOutput`, sends once on account A, writes no success usage row, and does not call `updateProviderConnection`. Partial assistant text stays one send, in-band error, no success usage, and no cooldown; the early-EOF peek already sees the text, so the response flag is not copied on that path. A zero-credit EOF and a client body that contains the marker text still get the one sibling. Another provider's copy of the marker does not create a holder.
