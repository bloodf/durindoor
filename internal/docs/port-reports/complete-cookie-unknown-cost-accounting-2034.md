# Tencent / MaxAI uncertain-work accounting (#2034)

Status: implementation complete for local validation. The own suite and the protected
Tencent, MaxAI tuple and MaxAI provider suites pass on the final code. This report started as
scoped draft `7c6a906b72d` (BLOCKED). The continuation recovered it by cherry-pick and then
used the two narrowly authorized expansions (`postProcess.js` and `proxyFetch.js`) and the one
authorized protected-contract correction in `fix-maxai-credential-tuple-2034.test.js`.
Local validation does not replace independent review or exact-head merge gates.

## Source and attribution

Frozen source cutoff: 2026-11-27T23:49:25.752045Z. Repository foundation:
`0dea3a84fb9aeca923d956d2c512d126f72f6f41`, including Tencent foundations
`61c0d5d9cee63c120da75b5c5d96baaa82bb0b65` and
`97552a4db73cee3c088af7b4fa95bc17ade76534`.
The latter source commits are the user-specified local foundation, despite their later
commit timestamps. No newer upstream source was fetched. Source Git commands used
`GIT_NO_LAZY_FETCH=1 GIT_OPTIONAL_LOCKS=0`.

This adapts DurinDoor's existing MiniMax receipt contract and Tencent/MaxAI terminal
markers. Existing DurinDoor/9router and OmniRoute provenance and MIT licensing are retained;
no new vendor implementation was copied. The existing MaxAI source reference remains
OmniRoute `4265bb2ad5477450a07d3a43ea33a62c6c874878`, as recorded in
`internal/docs/maxai-2034.md`. This work makes no new source-parity claim.

## Foundation reproduction

The new own suite runs actual public OpenAI Chat Completions and Anthropic Messages
routes, the actual account loop, executors, usage writer, and private SQLite. It reuses
`tests/unit/helpers/cookiePublicFlow2034.js`. Management authority and outbound transport
are synthetic. Two imported accounts have different strict proxy dispatchers. Tests read
raw SQLite history so metadata and the stored request ID are checked, rather than relying
on the public history projection, which omits those columns.

An archived, unchanged foundation was exercised with the new suite and explicit selection:

```sh
node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js \
  tests/unit/complete-cookie-unknown-cost-accounting-2034.test.js \
  -t 'one selected-account uncertainty receipt: (502|504|malformed) anthropic=false stream=false' \
  --maxWorkers=2
```

All five selected cases fail. MaxAI 502 and 504 attempt both accounts and log the synthetic
upstream body. Tencent 502 and malformed 200 create no unknown-outcome receipt. MaxAI
malformed 200 also does not satisfy the receipt assertion. The other cases are unselected
by the bounded reproduction selector; no test is marked skip, todo, or expected-failure.
Full raw evidence: `/var/tmp/unknown-accounting-2034.6c8nhS/foundation-repro.log`.

The source confirms the reason: `chatCore` only records executor unknown-outcome codes
for `minimax-code`; MaxAI formerly returned raw vendor 5xx and copied socket messages.
Tencent's existing internal terminal behavior is retained.

## Scoped changes

- `open-sse/executors/maxai.js`: billable POST 5xx, including 503, become the existing
  `upstream_outcome_unknown` error. No exact source guarantee shows that a 503 did no work,
  so there is no blanket exemption. Known 401/403/429 and local credential refusal stay outside
  this uncertainty classification. Proven-unsent transport codes keep the existing fallback
  classification. All new diagnostics are fixed strings; neither socket messages nor vendor
  error bodies are echoed. A server-only Response symbol carries MaxAI's uncertainty to
  accounting even when caller cancellation prevents parsing the generated error body. The
  symbol is never taken from client input.
- MaxAI accepted-body decoding (see "MaxAI EOF classification" below) works incrementally
  across chunks. Buffered reads have the configured response-body deadline and byte limit.
- `open-sse/handlers/chatCore.js`: reuse MiniMax's actual `saveRequestUsage` path for
  Tencent/MaxAI executor uncertainty and accepted-body failures. A request-local promise
  deduplicates racing body/error/disconnect callbacks. Rows have `cost:null`,
  `status:error`, and metadata `costStatus:unknown`, `outcome:unknown`,
  `tokenStatus:unknown`. Frozen numeric token columns hold zero values that metadata marks unmeasured;
  no zero monetary cost or measured successful usage is invented. Partial stream estimates
  are suppressed on uncertain turns rather than creating another receipt.
- Stream settlement (continuation fix): the stream transform's `flush` calls
  `onStreamComplete` first and only then, in the same synchronous flush, fires the deferred
  coherent-terminal success (`open-sse/utils/stream.js`, `upstreamTerminal.finalize()` in
  `finally`). The draft checked the completion flag inside `onStreamComplete`, so **every
  genuine streamed Tencent/MaxAI success was recorded as an unknown-outcome receipt**. No
  draft test covered a streamed success. The wrapper now decides one microtask later. A
  coherent success keeps its ordinary usage row, and only an incoherent end or an upstream
  error frame becomes the single unknown receipt.
- Connection, admitted API key ID, endpoint, request ID, combo attribution, caller labels and
  admission billing epoch come from the existing request closure. Nothing is kept in shared
  account state. Accepted cookie streams carry the private result-level no-replay flag.
  Transport read exceptions are replaced with a fixed diagnostic before they reach streaming
  handlers. The non-streaming handler's accepted-body provider set now includes MaxAI as
  well as Tencent.
- MiniMax provider checks, zero token columns and cost source are unchanged. The
  `minimax-code` branch of `recordMinimaxUnknown` is byte-for-byte the same.

### Authorized expansion 1: `src/sse/handlers/chat/singleModel/postProcess.js`

Before: `processAttemptResult` sent `result.success` to `handleSuccess`. An unpinned
stream then entered `holdForEarlyEof`, and an empty or error peek excluded the account and
dispatched a sibling. That meant two physical POSTs and two unknown receipts on different
accounts.

After: `handleSuccess` reads the trusted in-process flag `result.upstreamPartialOutput`,
which only chatCore sets, for providers in `OUTCOME_UNKNOWN_CODE_PROVIDERS` (Tencent, MaxAI).
The flag is read from the result because `finalizeResponse` rebuilds the Response and drops
properties set on it. The peek still runs. When it reports a genuine success, the ordinary
unflagged response is returned, so the combo and affinity bookkeeping for successes does
not change. When it reports empty or error, the response is returned as terminal and
flagged, and no sibling account, outer transient retry or combo fallback replays it. Pinned
connections and other providers are unchanged.

### Authorized expansion 2: `open-sse/utils/proxyFetch.js`

Before: the strict-proxy dispatcher failure threw a new fixed `Error` with no code or cause.
Executors could not prove the send was unsent, so they wrote an unknown receipt instead of
falling back.

After: `strictProxyFailure` keeps the same fixed message. It copies only an exact
allowlisted connect-phase code (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `ENETUNREACH`,
`EHOSTUNREACH`, `UND_ERR_CONNECT_TIMEOUT`, `ERR_PROXY_CONNECTION_FAILED`), found within four
levels of the error chain, into `code` and a text-free `cause: { code }`. Socket text, proxy
URLs and credentials are never copied. Direct fallback stays disabled under `strictProxy`.
Untrusted getters fall back to the plain fixed error. Every executor that walks `code`/`cause`
sees this evidence, MiniMax Code included. A strict-proxy connect refusal is now classified
as proven-unsent there too, which is correct because the request never left the process. The
MiniMax suites below still pass. Other strict-proxy throw sites (MITM bypass, `withProxy`)
are unchanged.

## MaxAI EOF classification (exact source evidence)

The draft required a vendor `[DONE]` or a finish reason, which broke two established
`maxai-provider.test.js` buffered-success fixtures: text frames followed by a bare EOF.
Pinned OmniRoute `4265bb2ad5477450a07d3a43ea33a62c6c874878` settles this. It was read
locally with `git show`, and no fetch was made:

- `open-sse/executors/maxai.ts` `buildStream`: it reads until `done`, then always emits a
  synthesized `finish_reason:"stop"` chunk and `[DONE]`. EOF is the completion signal.
  `[DONE]` is skipped, not required.
- `collectNonStream` and `maxai/stream.ts` `parseMaxaiSseText`: they read only `data:` lines
  and skip non-JSON frames ("ignore non-JSON keepalive frames") and non-text frames such as
  `data_key:"next_action"`. The header comment says MaxAI returns no usage frame.
- Source fixtures in `tests/unit/maxai.test.ts` interleave `next_action` frames with text.

Final rule: only `data:` lines are read. Non-JSON keepalives and non-text JSON frames are
skipped. A nonempty text body ending at EOF is success, and a stop chunk plus `[DONE]` are
synthesized as in the source. A vendor error frame, a body with no text, a missing body or
a read failure is uncertain accepted work: a fixed in-band error, no replay, and one unknown
receipt. The draft threw on unknown frames, which would have failed genuine source-valid
`next_action` streams. That is fixed. Text extraction keeps DurinDoor's existing field set
(`choices[0].delta.content`, `delta`, `text`, `content`), which the established fixtures use;
the source's stricter `data_key/need_merge` text test was not adopted.

## Protected-test contract correction

`fix-maxai-credential-tuple-2034.test.js` "sends the chat once on a single account and does
not replay it" asserted `usageAccounts() === []` after a post-send reset. Under the explicit
exception, that one assertion now requires exactly one selected-account receipt: the
`connectionId` of the selected account, `cost:null`, `status:error`, and metadata
`outcome/costStatus/tokenStatus: unknown`, read from raw SQLite because the public projection
omits `meta`. The same reset, input, tuple, signature, proxy, one-POST and redaction
assertions are kept. All 15 cases pass. The Tencent (33) and maxai-provider (13) suites are
unchanged.

## Own suite

`tests/unit/complete-cookie-unknown-cost-accounting-2034.test.js` has 74 cases. The 66
ordinary draft cases are unchanged and all pass. That includes the four streamed MaxAI
malformed/lost-body cases and the two strict-proxy proven-unsent cases that failed before.
Eight cases are new: "keeps genuine source-valid success out of uncertainty accounting" for
both providers × both dialects × buffered/streamed. The MaxAI fixture is the source-shaped
`next_action` + keepalive + text + bare EOF. Each asserts HTTP 200, the content present, one
POST, one receipt on the selected account, and no error or unknown outcome. These cases
caught the streamed-success misaccounting described above.

The suite uses actual public OpenAI Chat Completions and Anthropic Messages routes, the
account loop, the executors, the usage writer and private SQLite through
`tests/unit/helpers/cookiePublicFlow2034.js`. Management authority and outbound transport are
synthetic. Two imported accounts have different strict proxy dispatchers.

## Validation

Environment: every command ran via `env -i` with an explicit PATH, `LANG=C.UTF-8`, `CI=1`, a
private HOME/DATA_DIR/TMPDIR/XDG_CACHE_HOME/pnpm store under `/var/tmp/uca2034-cont.d2LVLz`,
`GIT_NO_LAZY_FETCH=1 GIT_OPTIONAL_LOCKS=0`, and `timeout 300`. Root and `tests/` dependencies
were installed with `pnpm install --frozen-lockfile` into this owned checkout and private
store. No borrowed dependency graph was modified.

```sh
node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js \
  tests/unit/complete-cookie-unknown-cost-accounting-2034.test.js \
  tests/unit/cookie-flow-tencent-aistudio-web-2034.test.js \
  tests/unit/fix-maxai-credential-tuple-2034.test.js \
  tests/unit/maxai-provider.test.js --maxWorkers=2
# 135/135 pass (own 74, Tencent 33, tuple 15, maxai-provider 13)
node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js \
  tests/unit/provider-signin-minimax-code-parity.test.js tests/unit/minimax-code-provider.test.js \
  tests/unit/minimax-code-budget.test.js tests/unit/port9r-minimax-header-timeout-5889.test.js \
  tests/unit/port9r-5889-minimax-header-timeout.test.js tests/unit/stream-early-eof-failover.test.js \
  tests/unit/review-x-single-model-stages.test.js tests/unit/omni-stream-safety-terminal.test.js \
  tests/unit/oauth-proxy-fetch-strict.test.js --maxWorkers=2
# 209/209 pass
node node_modules/eslint/bin/eslint.js src        # exit 0: 0 errors, 348 existing warnings
node scripts/build-anti-slop-plugin.mjs           # exit 0
node scripts/check-anti-slop.mjs                  # exit 0, 0 diagnostics
git diff --check                                  # exit 0
```

Before the continuation fixes, the recovered draft was 60/66 own, and the protected run
failed tuple 1/15 and maxai-provider 2/13. An intermediate run also showed the
streamed-success misaccounting (2 failures in the new cases) before the microtask fix. Raw logs
for this run are in `/var/tmp/uca2034-cont.d2LVLz` (`own-start.log`, `prot-start.log`,
`run1.log`–`run4.log`, `final-protected.log`, `final-related.log`, `eslint-src-final.log`,
`anti-check3.log`). Logs from the earlier draft are kept in `/var/tmp/unknown-accounting-2034.6c8nhS`.
`git diff --exit-code` over every prohibited path exits 0.

No full inventory, `test:ci`, build, browser, e2e, Docker, real provider, credentials,
publishing, push or merge was used. The baseline was not changed.

## Limits

- Transport and vendor responses are mocked. No live acceptance, actual charge, measured
  cost or vendor no-work guarantee is claimed. The EOF rule follows the pinned source, not
  live protocol observation.
- The stream-settlement microtask relies on `stream.js` calling `onStreamComplete` and
  `upstreamTerminal.finalize()` in one synchronous `flush`. A future async flush would make
  genuine successes record as unknown (a conservative failure, never invented success). The
  new success cases would catch that.
- Combo fallback is protected only through the existing `upstreamPartialOutput` flag on the
  failed accepted stream. `combo.js` was not edited.
