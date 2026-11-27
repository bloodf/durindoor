# Issue 2699: Responses EOF usage projection

Base/head before this bounded change: `2cfd8256f5bb9524685072ee988a94fec5bc45ad`.
The commit containing this report records the resulting head.
Source issue: https://github.com/bloodf/durindoor/issues/2699, read through the
read-only issue API. Upstream reference: #21335, head
`a3ccdf764a10e214e8d8d0e44367fc32b78c17f8`. Its local Git object was inspected;
its TypeScript receipt refactor is context, not a patch to copy into this JS tree.
Review-lane frozen train2 head `32a783d76d45d90bf0517015442f43fadd96106c`
was not modified.

## Reproduction and fix

Before the fix, the new regression file ran eight cases: six passed and two
failed. A translated `response.completed` receipt with input 80, output 9,
total 109 emitted client prompt 2080, total 2109 and estimated cost with normal
framing. Bare EOF emitted prompt 80, total 109 and no cost. The negative-total
case also bypassed projection at bare EOF.

`createSSEStream.flush` now submits a parsed Responses terminal tail to the
existing `processLines` pipeline and consumes that buffer once. This reuses
normal translation, usage buffering, cost projection, error handling and replay
tracking. Other provider tails and malformed JSON retain the existing fallback.
No usageTracking, pricing, billing, account fencing or margin rules changed.

The regression uses `createSSETransformStreamWithLogger`, the wrapper used by
`handlers/chatCore/streamingHandler.js:buildTransformStream`, and streams real
encoded bytes through it. The handler forwards completion usage to
`saveUsageStats({ tokens: usage })`; the test asserts that callback receives raw
80/9/109 with cache 20 and reasoning 3, matching normal framing, without the
client margin or projected cost. The provider logger receives the original
receipt bytes. Persistence and pricing are mocked; no provider requests run.

## Evidence

Exact regression: `tests/unit/issue-2699-response-eof-projection.test.js`.
It covers normal framing, newline EOF, bare EOF, CRLF EOF, one-byte splits,
literal client and internal counts, cache/reasoning fields, deterministic mock
pricing cost 0.002098, negative-total composition, one completion callback and
one DONE, raw logger receipts, existing native passthrough bytes, terminal error
and partial JSON. Callback equality with the normal-framing control proves
internal accounting does not gain the 2000-token client margin.

Related checks use these explicit unit files:

```
issue-2698-negative-response-total.test.js
openai-responses-completed-usage.test.js
openai-responses-completion-watchdog.test.js
stream-completion-usage.test.js
stream-completion-chunks.test.js
usage-cost-total.test.js
port9r-responses-incomplete-usage-3989.test.js
omni-responses-incomplete-stream-usage.test.js
review-x-sse-final.test.js
review-x-sse-parsers.test.js
review-v-sse-frames.test.js
review-v-sse-frames-2.test.js
fleet-next-1089-stream-terminal-chunking.test.js
v5-translated-stream-error-boundaries.test.js
stream-abort-inband-error.test.js
```

From `tests/`, run `node node_modules/vitest/vitest.mjs run` with the exact
regression and the listed `unit/` paths and `--maxWorkers=2`.
Scoped lint uses `node node_modules/eslint/bin/eslint.js open-sse/utils/stream.js
tests/unit/issue-2699-response-eof-projection.test.js` from the root.
The pnpm store's Next ESLint parser needs `NODE_PATH=<worktree>/node_modules`.
Each command has `timeout 300` and a credential-stripped `env -i` containing
PATH and private HOME, DATA_DIR, TMPDIR, XDG_CACHE_HOME and npm/Vite cache paths
under `/var/tmp/issue2699-check`. Logs are private there.
Final isolated run: all 16 files and 395 tests passed; scoped lint exited 0.
`git diff --check` also passed.

Earlier dependency installs inherited the shell environment as originally
instructed. Earlier checks stripped credentials but used private `/tmp` paths
and did not set TMPDIR. The read-only GitHub API lookup used existing GitHub
authentication. Checks were rerun under the later isolation override.

## Limits and dependent seam

This is scoped offline evidence, not full local CI, a live provider test or an
independent review. Baselines and secrets are unchanged; no GitHub writes,
services, attribution settings or train branches were touched.

Issue 2701 owns Claude final-text snapshot/fallback estimation. Its seam is the
shared translate-mode EOF fallback following the new Responses-only terminal
dispatch. That fallback, pendingClaudeFinish release and null translator flush
remain in place. Responses snapshot equivalence is not asserted here.

## Gate follow-up

The gate rejected the original commit with `cp: cannot stat ''`. The shell
runner treated exported empty `ORQ_CHANGED_FILES` or `ORQ_DELETED_FILES` as
paths. `scripts/checks.sh` now treats empty overrides like unset overrides and
uses Git selection. Nonempty paths still override selection; an empty list file
still means no files and a missing nonempty path still fails.

Shell-entrypoint regressions in `tests/unit/checks-select.test.js` reproduced
the exact error twice before the fix. Afterward that file and the exact issue
2699 regression passed together: 18 tests in two files. Scoped ESLint passed.
An isolated `sh scripts/checks.sh unit` with both overrides exported empty and
`ORQ_BASE_SHA=HEAD` exited 0 (an intentionally empty Git selection). This checks
the rejected entrypoint condition; it does not claim a full CI run. These checks
reused dependencies with the same private `/var/tmp` environment and 300-second
ceiling described above.
