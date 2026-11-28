# Tencent / MaxAI uncertain-work accounting (#2034)

Status: scoped implementation and executable reproductions; **not complete or merge-ready**.
No prohibited consumer or protected test was edited. The required public streaming invariant
still fails in a consumer outside the authorized product scope. The protected MaxAI suite
also contains an assertion incompatible with the requested accounting behavior.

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
  `upstream_outcome_unknown` error. There is no exact source guarantee that a 503 did
  no work, so no blanket exemption is made. Known 401/403/429 and local credential
  refusal remain outside this uncertainty classification. Proven-unsent transport
  codes retain the existing fallback classification. All new diagnostics are fixed
  strings; neither socket messages nor vendor error bodies are echoed.
- MaxAI accepted bodies are decoded incrementally across chunks. Unreadable, empty,
  malformed and unterminated bodies fail conservatively. Buffered reads have the
  configured response-body deadline and byte limit. A server-only Response symbol
  carries MaxAI's uncertainty to accounting even when caller cancellation prevents
  parsing the generated error body. This symbol is never taken from client input.
- `open-sse/handlers/chatCore.js`: reuse MiniMax's actual `saveRequestUsage` path for
  Tencent/MaxAI executor uncertainty and accepted-body failures. A request-local promise
  deduplicates racing body/error/disconnect callbacks. Rows have `cost:null`,
  `status:error`, and metadata `costStatus:unknown`, `outcome:unknown`,
  `tokenStatus:unknown`. Frozen numeric token columns use placeholders marked unmeasured;
  no zero monetary cost or successful measured usage is invented. Partial stream estimates
  are suppressed on uncertain turns rather than creating another receipt.
- Connection, admitted API key ID, endpoint, request ID, combo attribution, caller labels,
  and admission billing epoch come from the existing request closure. Nothing is kept in
  shared account state. The suite checks concurrent selected accounts, different keys and
  labels, epoch-scoped stored event IDs, and exactly one usage-event receipt per turn.
- Accepted cookie streams retain private no-replay metadata. Transport read exceptions are
  replaced with a fixed diagnostic before entering streaming handlers. Buffered failures
  retain the same private flag. The non-streaming handler's accepted-body provider set
  now includes MaxAI as well as Tencent.
- MiniMax's provider checks, token placeholders and cost source are retained. Its two
  related suites passed all 69 cases (40 + 29).

## Required missing consumer path: no scope expansion performed

The own suite retains four ordinary failing MaxAI cases: malformed/lost-body 200 with
`stream:true`, for both public dialects. Each receives **two physical POSTs and two unknown
receipts on different accounts**, instead of one selected-account receipt. This is actual
handler-loop evidence with mocked transport, not an executor-only claim.

The precise path is `src/sse/handlers/chat/singleModel/postProcess.js`:

1. `processAttemptResult` sends `result.success` straight to `handleSuccess` before its
   later `result.upstreamPartialOutput` terminal check.
2. `handleSuccess` returns pinned requests directly, but an unpinned stream enters
   `holdForEarlyEof` without inspecting private accepted-work metadata.
3. An empty/error peek excludes the first account and returns RETRY, dispatching a sibling.

Smallest proposed repair: recognize this trusted internal accepted-work flag in the
successful-stream consumer **before the early-EOF peek**, preserving the response and its
metadata through the outer handler. This must be validated on both dialects and cannot
be replaced by marking all successful streams as failures. The file is under forbidden
`src/**`; it has not been changed. Source-only marker production cannot prove no replay
while this consumer ignores it. These assertions have not been weakened or changed to
expected failures.

A second retained reproduction covers `ECONNREFUSED` from the actual strict proxy boundary
for each provider. `open-sse/utils/proxyFetch.js` replaces the error with a new fixed Error
without its code/cause. Executors consequently cannot prove the send was unsent and
conservatively terminate with an unknown receipt, instead of falling back. Minimal follow-up
would preserve exact trusted proven-unsent evidence through that wrapper without restoring
socket text or enabling direct transport fallback. This shared transport file is also outside
the authorized product scope. A separate test at the executor transport boundary preserves
the exact code and checks that proven-unsent fallback remains possible without an uncertainty
receipt; it does not stand in for the failing strict-proxy reproduction.

## Protected and related-test conflicts

`cookie-flow-tencent-aistudio-web-2034.test.js`: **33/33 pass**, unchanged.

`fix-maxai-credential-tuple-2034.test.js`: **14/15 pass**, unchanged. Its line 376 explicitly
asserts `usageAccounts() === []` after a post-send reset. The requested exactly-one receipt
necessarily makes this row fail. Removing the receipt to satisfy that assertion would violate
this task. Preserving all 15 green and adding that receipt cannot both be achieved without
an explicitly authorized correction to the protected test contract.

`maxai-provider.test.js`: 11/13 pass, unchanged. Two older buffered-success fixtures provide
text followed by EOF with neither a finish reason nor a vendor DONE marker. The conservative
decoder now treats those as uncertain. No frozen source evidence was established proving that
bare EOF is a trustworthy completion signal; mandatory vendor-terminal semantics are a
conservative implementation choice, not a live-protocol fact. This compatibility question
must be settled with exact source evidence before shipping, not by weakening the assertions.

## Validation and limits

The full own suite is in `tests/unit/complete-cookie-unknown-cost-accounting-2034.test.js`.
It includes public buffered/streamed dialect matrices, 502/504/503, malformed/lost body/reset,
partial-output failures, caller abort, local refusals, 401/403/429 fallback, forged client
markers, separate accounts/proxies, admitted keys/attribution, billing epoch, and receipt
cardinality. Final own result: **60/66 pass, six ordinary failures**: four MaxAI
streamed malformed/lost-body cases and the two strict-proxy proven-unsent cases described
above. Exact transport-boundary proven-unsent fallback, partial-stream accounting/redaction,
caller-abort accounting, local refusal, authenticated concurrent attribution/epoch, and
forged-marker cases pass. No failing assertion was accepted as safe.

Final commands (under the isolated environment/deadline described below):

```sh
node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js \
  tests/unit/complete-cookie-unknown-cost-accounting-2034.test.js --maxWorkers=2
node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js \
  tests/unit/complete-cookie-unknown-cost-accounting-2034.test.js \
  tests/unit/cookie-flow-tencent-aistudio-web-2034.test.js \
  tests/unit/fix-maxai-credential-tuple-2034.test.js \
  tests/unit/maxai-provider.test.js --maxWorkers=2
node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js \
  tests/unit/complete-cookie-unknown-cost-accounting-2034.test.js \
  tests/unit/provider-signin-minimax-code-parity.test.js \
  tests/unit/minimax-code-provider.test.js --maxWorkers=2
node node_modules/eslint/bin/eslint.js src
node scripts/build-anti-slop-plugin.mjs
node scripts/check-anti-slop.mjs
```

The combined protected run used the final product code and the then-64-case own suite:
116 passed, nine failed (six own, one protected MaxAI conflict, two older MaxAI fixtures).
Two additional transport-boundary tests then brought the own suite to 66; both pass.
The MiniMax related run preceded the last cookie-only provenance/redaction changes;
its 69 passing assertions are related regression evidence, not a later exact-head gate.
This scoped draft is committed as a child of the foundation stated above; the commit
containing this report identifies its exact candidate head. It is not a passing gate.

Raw private evidence: `own-final.log`, `final-tests.log`, `own-related4.log`,
`root-eslint.log`, `anti-final2.log`, and `foundation-repro.log` under
`/var/tmp/unknown-accounting-2034.6c8nhS`. Syntax checks and `git diff --check` pass;
`git diff --exit-code` over all prohibited/protected paths exits 0.

Commands used a cleared environment and private HOME/DATA_DIR/TMPDIR/cache/store beneath
`/var/tmp/unknown-accounting-2034.6c8nhS`, five-minute command deadlines, explicit file lists,
and at most two Vitest workers. Root and tests dependencies were installed frozen into this
owned checkout and private store. The archived foundation borrowed those dependency graphs
read-only for direct-node tests; it received no install, repair, relink, lint or deletion.
CodeGraph was unavailable; bounded source searches were used.

Root lint components: direct-node ESLint on `src` exits 0 (348 existing warnings, zero errors);
anti-slop bundle and check exit 0. No complete inventory, build, browser, e2e, Docker, real
provider, credentials, publishing, push or merge was used. The baseline and protected files
were not changed. Validation is local and does not replace independent review or exact-head
merge gates. No live acceptance, actual charge, measured cost, or vendor no-work guarantee is
claimed. The change remains a local draft because of the failures above.
