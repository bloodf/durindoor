# Kiro contention runtime verification (#1636, #2034)

## Current result: streamed metering replay fixed

All 103 focused cases pass, none skipped. That covers the 97-case matrix, the
protected suites and six new boundary cases. The last two failures are fixed:
`keeps openai stream=true metered incomplete turns failed` and
`keeps claude stream=true metered incomplete turns failed`. Each now makes one
generation, returns an in-band error, saves no successful usage, and puts no
cooldown on account A. No content is invented, and accounting events alone never
produce a success terminal. The missing-`messageStopEvent` failure, registry
`429: 0`, explicit retry-delay settings, the safe explicit prework fallback and
cancellation cases are unchanged and still pass.

Product changes in this revision, limited to the two newly authorized consumer paths:

1. `open-sse/handlers/chatCore/streamingHandler.js`, `handleStreamingResponse`:
   for providers whose executor writes every SSE frame (only `kiro`), a pass-through
   tap reads provider frames before translation. It records the existing top-level
   `upstreamPartialOutput: true` failure marker in an in-process holder,
   `result.upstreamWorkEvidence`. The bytes are not changed. A marker split across
   chunks is still recognized. Frames from other providers are not trusted for it.
   On completion, `buildOnStreamComplete` skips the empty-stream account bench when
   that evidence is present.
2. `src/sse/handlers/chat/singleModel/postProcess.js`, `handleSuccess`: the
   accepted-work check now runs after the early-EOF peek, when the stream has filled
   the holder. When the evidence is present, the peeked failure is terminal and is
   flagged `upstreamPartialOutput`, so neither the sibling account nor the outer retry
   replays it. The Tencent/MaxAI behavior is the same as before.

The marker is set only by executor state (emitted output or positive metered
Kiro credits). No client request field, body or header can set or bypass it. The
new cases assert that the key and the header never reach OpenAI or Anthropic
streamed client bytes. A Kiro EOF with no output and no metering still gets its
single early-EOF sibling. No shared accounting code, other `src` path, protected
suite, baseline or gate config was changed. These are mocked observations and say
nothing about actual charges.

Base for this revision: integration `a8aee429ac4` with recovered checkpoint
`011d8f4882d` cherry-picked. Private runner `/var/tmp/kiro-stream-2034.qL8dNNXo/repo`
was filled from read-only `git archive HEAD`. Root and tests installs used
`pnpm install --frozen-lockfile --store-dir /var/tmp/kiro-stream-2034.qL8dNNXo/store`
(both exit 0). No borrowed dependency graph was used. Every command used this
prefix and a 300-second ceiling:

```sh
env -i PATH=/home/stormtrooper/.local/bin:/usr/local/bin:/usr/bin:/bin \
 LANG=C.UTF-8 CI=1 HOME=/var/tmp/kiro-stream-2034.qL8dNNXo/home \
 DATA_DIR=/var/tmp/kiro-stream-2034.qL8dNNXo/data TMPDIR=/var/tmp/kiro-stream-2034.qL8dNNXo/tmp \
 XDG_CACHE_HOME=/var/tmp/kiro-stream-2034.qL8dNNXo/cache timeout 300 <command>
```

| Run (from private `repo/tests/`, `--maxWorkers=2`) | Result |
| --- | --- |
| Before fix, same five files as below, on the recovered checkpoint | exit 1, 95 passed, 2 failed (the two streamed metering cases), 97 collected |
| Intermediate: account-loop consumer only | one generation, but the empty-stream bench still cooled account A (`updateProviderConnection` called once); fixed by the completion-callback guard |
| Final: `unit/verify-kiro-contention-1636-2034.test.js unit/kiro-credit-cooldown-2664.test.js unit/provider-retry-delay-settings-2895.test.js unit/kiro-exception-terminal-19723.test.js unit/tencent-aistudio-web-provider.test.js` | exit 0, 103 passed, 0 failed, 0 skipped |
| Related streaming/post-process suites (18 files, e.g. `stream-early-eof-failover`, `review-x-single-model-stages`, `complete-cookie-unknown-cost-accounting-2034`, `windsurf-gateway-accounting-2034`, `antigravity-partial-output-no-replay-2034`, `claude-refusal-stream-empty-cooldown`, `port9r-empty-stream-detail-status-5092`) | exit 0, 351 passed |

Lint from private `repo/`, each a separate command, all exit 0:
`node node_modules/eslint/bin/eslint.js src` (0 errors; existing warnings only, none in
changed files), `node scripts/build-anti-slop-plugin.mjs`,
`node scripts/check-anti-slop.mjs` (0 diagnostics across 3714 files), and scoped
ESLint on the four product files and the test file. The generated bundle exists
only in the disposable runner. `git diff --check` exits 0. The protected
`kiro-credit-cooldown-2664` and `provider-retry-delay-settings-2895` files are
byte-identical to HEAD and to the runner copies. Raw logs: `before.log`, `after.log`,
`related.log`, `final.log`, `lint-1..4.log` under `/var/tmp/kiro-stream-2034.qL8dNNXo/`.
These are diagnostic evidence, not merge receipts. Full local CI and independent
review are still later qualification work.

## Gate follow-up: exact Kiro error-frame shape

The work-order checks then failed in `tests/unit/kiro-one-shot-toolcall-repair.test.js`
(line 167). Its exact-equality assertion on an `invalid_tool_call` frame received an
extra `"upstreamPartialOutput": false`. The checkpoint executor helper added the key to
every Kiro failure frame, including frames with no observed work. Nothing depends on a
`false` value: every consumer checks `=== true`.

Fix, in `open-sse/executors/kiro.js` only: `failureOutcome` now adds
`upstreamPartialOutput: true` only after emitted output or positive metered credits, and
returns other payloads unchanged. Frames with no observed work keep their original shape.
The existing test was not edited.

| Run (same private runner and `env -i` prefix, `--maxWorkers=2`, 300 s) | Result |
| --- | --- |
| `unit/kiro-one-shot-toolcall-repair.test.js` with the previous executor | exit 1, 1 failed, 2 passed (gate failure reproduced) |
| Every `unit/*kiro*` file (67), plus `tencent-aistudio-web-provider` and `provider-retry-delay-settings-2895` | exit 0, 69 files, 571 passed |
| The 18 related streaming/post-process suites listed above, plus `kiro-one-shot-toolcall-repair` | exit 0, 19 files, 354 passed |
| `eslint src`, `build-anti-slop-plugin`, `check-anti-slop`, scoped ESLint on the five changed files | each exit 0; anti-slop reports 0 diagnostics across 3714 files |

Logs: `oneshot-before.log`, `kiro-all.log`, `related2.log`, `lint2-1..4.log` under
`/var/tmp/kiro-stream-2034.qL8dNNXo/`. The 103-case focused result is included in the
all-Kiro run. The protected suites are still unchanged.

## Preserved checkpoint `011d8f4882d` result (buffered fix, streamed failures open)

This section and the ones after it are earlier evidence, kept unchanged. The two
streamed failures they describe are fixed by the current result above.

The two original buffered replay failures are fixed by the authorized product
changes in `open-sse/executors/kiro.js` and
`open-sse/handlers/chatCore/sseToJsonHandler.js`. Executor-generated error frames
carry the existing `upstreamPartialOutput` outcome when output has been emitted
or positive Kiro credit metering was observed. Error aggregation also recognizes
OpenAI content, reasoning, audio and tool deltas, and formatted SSE errors retain
the outcome. No client request field controls this decision. Missing
`messageStopEvent` still fails; no accounting event creates a success terminal.

**The expanded safety gate still fails two streamed metering cases.** Buffered
OpenAI and Anthropic cases now fail terminally with one generation, as do streamed
partial-text cases in both formats. Streamed metering without text still dispatches
A then B (two sends, expected one) for both formats. All assertions remain ordinary
passing/failing tests; none are skipped or weakened. These mocked observations do
not establish actual charges.

The remaining consumer is `src/sse/handlers/chat/singleModel/postProcess.js`:
`holdForEarlyEof` rebuilds the response after `peekStreamForContent`, and
`handleSuccess` treats the error/empty result as permission for one sibling.
The existing `processAttemptResult` marker guard works for buffered failures,
but the streaming transform/peek path does not carry the executor marker to it.
The related transformation boundary is
`open-sse/handlers/chatCore/streamingHandler.js` (`buildTransformStream` and
`createEmptyTerminalGuard`). Neither consumer is authorized for edits in this
unit. Changing error classification to a request rejection or inventing output
would conceal the defect; neither was done.

The full checkpoint `8caa5a9aaee` test file was recovered with read-only Git and
preserved with only usage-spy wiring added before appending eight format/stream/work matrix cases. Its
30-case total with the two immutable protected files is retained. New cases also
assert no saved successful usage. The protected files remain unchanged. Registry
`429: 0`, explicit delay behavior and safe prework fallback remain covered and
passing. Parent terminal and Tencent suites also pass unchanged.

### Checkpoint runtime commands and results

Base: `08bcf3244b3` plus the four delivered files. Private runner:
`/var/tmp/kiro-fix.RTvmbVdD/repo`, populated using read-only `git archive HEAD`,
then copied authorized product/test files. Its root/tests dependency links borrow
`/var/tmp/kiro-2034.yMwHNUb7/repo` read-only; no package manager ran against them.
All execution uses the following prefix and a separate 300-second ceiling:

```sh
env -i PATH=/home/stormtrooper/.local/bin:/usr/local/bin:/usr/bin:/bin \
 LANG=C.UTF-8 CI=1 HOME=/var/tmp/kiro-fix.RTvmbVdD/home \
 DATA_DIR=/var/tmp/kiro-fix.RTvmbVdD/data TMPDIR=/var/tmp/kiro-fix.RTvmbVdD/tmp \
 XDG_CACHE_HOME=/var/tmp/kiro-fix.RTvmbVdD/cache timeout 300 <command>
```

From private `repo/tests/`:

```sh
node node_modules/vitest/vitest.mjs run \
 unit/verify-kiro-contention-1636-2034.test.js \
 unit/kiro-credit-cooldown-2664.test.js \
 unit/provider-retry-delay-settings-2895.test.js \
 unit/kiro-exception-terminal-19723.test.js \
 unit/tencent-aistudio-web-provider.test.js --maxWorkers=2
```

Result: **exit 1, 95 passed, 2 failed, 97 collected, zero skipped**.
Raw evidence: `/var/tmp/kiro-fix.RTvmbVdD/final.log`. The failures are exactly
`keeps openai stream=true metered incomplete turns failed` and
`keeps claude stream=true metered incomplete turns failed`: two generation sends
instead of one. The original 30-case checkpoint passes in this unfiltered run.
All protocol failure/no-success-usage assertions in the new matrix pass before
the two generation-count assertions fail.

The first matrix fixture included `max_tokens`, which Kiro rejects before sending;
it was corrected to use a synthetic Anthropic system prompt without a limit.
Initial root-cwd test launches failed to locate the runner/config; the final
command above ran from the proper tests directory and collected all cases.
No real provider calls, credentials, production data or filesystem-wide searches
were used. Static readiness remains configuration policy, not runtime inference
proof. Full local CI and independent review remain later qualification work.

## Preserved before-fix disposition and revision boundary

**Runtime verification fails two safety assertions.** A Kiro turn that emits
partial assistant text, or a positive credit metering event, and then ends
without `messageStopEvent` is replayed on the sibling account by the real
single-model account loop for a non-streaming client. The executor alone does
not replay these turns. Preserve the failing tests for the auth owner; no
product fix is included or authorized in this unit.

Local product revision tested: `0e4553ee1b5846547fd1598d0095b7e73dbfa290`,
plus only `tests/unit/verify-kiro-contention-1636-2034.test.js`. Model identifiers
come from the current Kiro registry. Test clock is fixed at the supplied source
freeze, `2026-11-27T23:49:25.752045Z` (millisecond precision in JavaScript).

The supplied historical reference was
`internal/docs/port-reports/verify-9r-1636-kiro-contention.md` at
`5e03e6975adfa44e38f348bdf9afea211e9d103a`, with comparison source
`af030cc1ed496376406ac7bab3c5e076fe0e9998` and base
`0b3c794075dd2f4148f01fbc9cd561c8d6bbdb4c`. The report path is absent here;
read-only Git lookup could not recover the named historical report/object.
No shared-source fetch was attempted. Its stated lack of runtime probes is
an input to this task, not a claim that this run re-read that report.
These new observations concern the local revision above. They do not revoke
prior superseded/intentional non-port decisions, establish upstream parity,
or adopt an upstream eight-attempt jitter budget. Parent terminal unit 19723
is separate and supplies no contention evidence here.

## Observed runtime coverage

All network replies and account rows are synthetic. Tests run the real Kiro
executor, error classifier, usage quota parser, account selector, refresh
implementation/deduplication, dispatch-ticket coordination, static readiness
function, and (in three cases) `handleSingleModelChat` through its actual
selection, preparation, dispatch, chat core, translation, and post-processing.
The transport stub preserves `runProviderAttemptDispatch`; ticket callbacks
are spies, not a real SQLite quota reservation backend. Account persistence
is an in-memory row store; selection sees patches made by cooldown handling.
No provider authentication or real inference is verified.

| Runtime case | Observation |
| --- | --- |
| Confirmed structured credit exhaustion | Real usage parsing supplies the depleted resource's one-hour reset; selected account A cools down, B remains selectable, A returns after reset. Quota lookup uses A's bearer/API-key headers and route. |
| Ambiguous 402 and ordinary 429 | Neither calls the quota API; explicit Kiro delay of 123 seconds controls account eligibility on both sides of the deadline. |
| Concurrent selected accounts and proxies | A and B overlap behind a controlled promise; credentials and routes remain separate. Registry `429: 0` is asserted and no account repeats a URL. No eight-attempt contract is inferred. |
| Refresh contention | Same refresh token and route share one pending call. A second route and a distinct account token each get their own pending call and result. |
| Retry cancellation | Explicit local 502 retry delay is aborted; stalled discarded-body cancellation does not block settlement or abort. Ticket settles once; advancing fake time produces no replay or remaining retry timer. |
| In-flight cancellation | Mock transport observes the merged abort signal; dispatch ticket releases once with `abort`, no retry follows, no header timer remains. |
| Selection contention | Cancelling a queued selector does not release the predecessor's turn early; the next selector proceeds after that predecessor finishes. |
| Readiness | Even after mocked executor success, static readiness reports authentication/inference `UNKNOWN`. It is configuration evidence. |
| Executor output ownership | Partial text followed by malformed wrapper is not repaired/replayed. Metered EOF produces an error without a success terminal or executor replay. |
| Account-loop post-processing guard | An already marked partial-output failure is terminal without cooldown or new selection. |
| Real account-loop 429 rotation | A's 429 cools only A; B completes. Exactly A then B are dispatched. |
| Real account-loop metered EOF | **FAIL:** two generation sends instead of one. |
| Real account-loop partial-text EOF | **FAIL:** two generation sends instead of one; final partial-output marker is also absent. |

The immutable protected tests were read first and run alongside this file.
Their daily-probe cap and settings API validation assertions were not copied.
Runtime logs include compatibility fallback-state writes because persistence is
mocked. Account-loop quota preflight logs a fail-open refresh failure in this
fixture; these cases do not prove successful tracker persistence or atomic
cross-process reservations. The separate confirmed-credit case exercises the
real usage API parser with mocked network. These limits are not defects.

## Bounded before-fix reproduction and owner handoff

Use either ordinary failing test named:

- `does not replay uncertain billable work through the real account loop after a metered incomplete turn`
- `does not replay partial assistant text through the real account loop`

Each starts with two active synthetic Kiro API-key rows, separate proxy URLs,
a non-streaming OpenAI client request, and real registry retry policy. For each
physical generation, network returns HTTP 200 containing one valid CRC-checked
AWS EventStream frame, then EOF. The frame is either
`meteringEvent { usage: 0.01, unit: "credit" }` or
`assistantResponseEvent { content: "already generated" }`. There is no
application terminal. Expected: return a failure without dispatching another
generation. Observed: generation on A, 502/cooldown, generation on B,
502/cooldown, account exhaustion. Both probes are bounded at two generation
sends in the observed local policy. This proves mocked unsafe replay after
provider work evidence; it does not establish actual charges or incident scope.

Minimal product investigation/fix paths for the auth owner:

1. `open-sse/executors/kiro.js`, `transformEventStreamToSSE`: metering is stored
   in `state.usage`; EOF without the raw terminal emits a stream error without
   carrying that positive-credit evidence into the error outcome.
2. `open-sse/handlers/chatCore/sseToJsonHandler.js`,
   `aggregateParsedChunks` and the standard branch of `handleForcedSSEToJson`:
   error aggregation detects partial Gemini candidates but omits OpenAI-shaped
   content from Kiro. The forced-stream error return also does not transfer a
   parsed partial-output marker to its error result. Preserve generated/billed
   work evidence across error conversion before authorizing any replay.

Consumer to verify after a fix:
`src/sse/handlers/chat/singleModel/postProcess.js`, `processAttemptResult`.
Its existing partial-output terminal guard passes when supplied the marker;
without it the observed path reaches `markAccountUnavailable` and returns
`RETRY`. This report does not request a budget, breaker, or retry-policy change.
No passing assertion accepts the replay, and neither reproduction uses
`skip`, `it.fails`, `todo`, or a changed failure baseline.

## Commands and results

Dependencies were absent in the task checkout. A private source copy was
created with read-only `git archive HEAD` and extracted under
`/var/tmp/kiro-2034.yMwHNUb7/repo`. No borrowed dependency tree or symlink was
repaired, relinked, or deleted. Root, tests and CLI installs used the frozen
lockfiles and a private store; all three exited 0.

Every install/test command used this exact environment prefix (no inherited
credentials), followed by `timeout 300`:

```sh
env -i PATH=/home/stormtrooper/.local/bin:/usr/local/bin:/usr/bin:/bin \
  LANG=C.UTF-8 CI=1 HOME=/var/tmp/kiro-2034.yMwHNUb7/home \
  DATA_DIR=/var/tmp/kiro-2034.yMwHNUb7/data \
  TMPDIR=/var/tmp/kiro-2034.yMwHNUb7/tmp \
  XDG_CACHE_HOME=/var/tmp/kiro-2034.yMwHNUb7/cache \
  npm_config_cache=/var/tmp/kiro-2034.yMwHNUb7/cache/npm timeout 300 <command>
```

Install command, separately from scratch `repo/`, `repo/tests/`, `repo/cli/`:

```sh
pnpm install --frozen-lockfile --store-dir /var/tmp/kiro-2034.yMwHNUb7/store
```

Final runtime command from scratch `repo/tests/`:

```sh
node node_modules/vitest/vitest.mjs run \
  unit/verify-kiro-contention-1636-2034.test.js \
  unit/kiro-credit-cooldown-2664.test.js \
  unit/provider-retry-delay-settings-2895.test.js \
  --maxWorkers=2 --reporter=verbose --reporter=json \
  --outputFile.json=/var/tmp/kiro-2034.yMwHNUb7/final.json
```

Final result: **exit 1; 28 passed, 2 failed, 30 collected, 0 skipped**, across
three files, in 8.07 seconds. The new file has 13 passing cases and the two
ordinary failing safety cases above. Both protected files pass all 15 cases.
Raw output: `/var/tmp/kiro-2034.yMwHNUb7/final.log`. These private artifacts
are diagnostic evidence, not merge receipts. Earlier incremental runs passed
23 and then 26 tests before the full account-loop probes were added. A first
loop fixture failed because it omitted the HTTP Request; that harness error
was corrected by supplying a synthetic Request. A later collection error from
indexing the alias-keyed model table by provider ID was corrected by using
`getDefaultModel("kiro")`; the final run collects all cases. An intermediate focused
`-t 'real account loop'` run passed; its filtered cases are not final coverage.
The final command collects every test in all three files without filtering.

CodeGraph status was attempted; the reviewed CLI is unavailable. Bounded
source reads were used. Protected files were byte-compared with the archived
base and remain unchanged. No product code, baseline, registry, or gate config
was modified. Full local CI and independent review remain outstanding; this
failing verification is an owner handoff, not a passing merge gate.

Scoped ESLint command from scratch `repo/`, with the same environment prefix:

```sh
node node_modules/eslint/bin/eslint.js tests/unit/verify-kiro-contention-1636-2034.test.js
```

ESLint exits 0. `git diff --check` also exits 0. Only the two requested new
files are present in the task checkout's status. The test file in the private
runner was byte-compared with the delivered test file.

## Independent evidence gate rejection

The work-order gate subsequently rejected commit
`0e44d5a1703d78f0bf119ddc816db2c4c6b137eb` with evidence exit 1. Its supplied
output independently confirms both retained failures: the metered incomplete
turn and partial assistant-text turn each issue two generation sends where
the safety assertion requires one. This is a failed safety gate, not successful
verification. No assertion or baseline has been changed to accept that replay.

The gate also reported this report as a one-added-line placeholder. Inspection
of the committed artifact shows 169 lines before this gate note, including
runtime commands, results, boundaries and the bounded owner reproduction;
`git show --stat 0e44d5a1703` likewise records 169 added report lines. That flag
does not match the artifact in this worktree.

At that historical checkpoint, a passing evidence gate was blocked by the work order's product-code
prohibition: the owner must authorize the product fix paths identified above
(or land that fix separately) before these safety assertions can pass. The
existing instructions also explicitly prohibit skipping, expected-failure
markers or weakened assertions. Preserve both failures until that fix exists.

## Current lint and artifact checks

From the private runner root, with the same isolated prefix, each separate
command exited 0:

```sh
node node_modules/eslint/bin/eslint.js src
node scripts/build-anti-slop-plugin.mjs
node scripts/check-anti-slop.mjs
node node_modules/eslint/bin/eslint.js open-sse/executors/kiro.js open-sse/handlers/chatCore/sseToJsonHandler.js tests/unit/verify-kiro-contention-1636-2034.test.js
```

Logs are `lint.log`, `plugin.log`, `anti-slop.log`, and `scoped-lint.log` under
`/var/tmp/kiro-fix.RTvmbVdD/`. Anti-slop reports zero diagnostics across 3713 files.
The generated bundle exists only in the disposable runner; the delivery checkout
has no generated bundle change. `git diff --check` exits 0. Byte comparison
against the checkpoint confirms every prior case is retained; the only edit
within that preserved test text wires a usage spy to assert no success usage.
Protected suites and runner copies match the delivery source exactly.
