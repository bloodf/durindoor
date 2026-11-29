# Issue 2704 cache-read precedence implementation

Base: `301f73fbeeae960f0ba14d728170f5787faab2e6`. The base
includes the fractional/inclusive creation dependency fixes and the read-only
[triage](2704-cache-read-precedence-triage.md). This implementation uses the
operator's expanded storage contract, superseding the triage's storage deferral.

## Behavior

`selectCacheReadTokens` in `translator/concerns/usage.js` selects the first finite,
nonnegative JavaScript number in this order:

1. `prompt_tokens_details.cached_tokens`
2. `cached_tokens`
3. `input_tokens_details.cached_tokens`
4. `cache_read_input_tokens`
5. `prompt_cache_hit_tokens`

Zero is measured evidence. Strings, null, negative and nonfinite values fall
through. JSON conversion, its handler normalizer, SSE translation, normalization
and canonical accounting use this selector. Client projections clamp reads to
the inclusive prompt, including a zero prompt. Canonical storage retains the
selected measurement even when it exceeds that prompt. For example, prompt 100,
read 130 and output 5 project to Claude input 0/read 100/output 5, but canonical
storage retains prompt 100/read 130/output 5.

The existing accounting discriminator remains: flat exclusive cache fields fold
into the stored input. Native Anthropic input 10/read 130/creation 7/output 5
remains exclusive on passthrough and canonicalizes to prompt 147/read 130/
creation 7/output 5. Creation validation, alias precedence and output accounting
are unchanged.

The stream completion callback uses measured Chat usage accumulated before the
Claude projection. This prevents reconstructing canonical storage from a clamped
client split. Provider response payloads remain separate from canonical tokens.
The nonstream handler diff only replaces its duplicate read selection with the
shared helper. Finish reasons and response lifecycle are unchanged. No frozen
2706 branch or head was edited.

## Evidence

`tests/unit/issue-2704-cache-read-precedence.test.js` drives the exported JSON
converter and handler, registered SSE translator, actual SSE wire transform,
completion callback, and canonical storage functions. Expected client counts
are literal fixtures. It covers conflicting aliases, every alias alone with
positive/zero/null/absent/negative/string/nonfinite values, invalid-value
fallthrough, over-prompt reads, zero inclusive input and native exclusive input.
Existing creation suites supply additional creation controls without edits.

Exact source-base replay replaced the six changed production files temporarily
with `git show HEAD:<path>` and restored their saved bytes in a `finally` block.
The new tests failed **34 of 83** on that base; the implementation passes all
**83**. No copied implementation or copied-line harness was used.

The focused 11-file run before the final fallthrough/zero-prompt additions passed
256 of 257 tests. The unchanged obsolete assertion in
`omni-deepseek-nonstream-cache-read.test.js`, "does not change exclusive cache
accounting or Responses-shaped usage", expects DeepSeek hits to be ignored.
The new contract selects that fallback: creation 10, prompt 100, output 20 and
hit 40 store prompt 150/read 40/creation 10/output 20 rather than prompt 110/read
0. Its second assertion likewise expects a Responses-shaped hit to be ignored.
These assertions require operator judgment; they were not edited or baselined.

The broader explicit 186-file cache/usage run completed in 147.41 seconds:
184 files passed, one skipped, and only the same DeepSeek file failed. It
reported 1927 passed assertions, seven skipped and one failed. The new matrix,
native accounting and all creation controls passed. Root lint exited zero
with 349 warnings and no errors; the anti-slop gate passed with no diagnostics.
Changed-file ESLint, documentation integrity and `git diff --check` also passed.
The final four-file run on the finished implementation passed all 226 tests,
including the 83-case matrix and the stream/exclusive/inclusive creation controls.

Tests use existing dependency trees through temporary links. Commands run with
`env -i`, explicit PATH, private HOME/DATA_DIR/TMPDIR/caches under
`/var/tmp/issue2704.WQ8EjL`, and ceilings of at most 300 seconds. No provider
call or production service was used. A `pnpm run lint` invocation unexpectedly
bootstrapped package-manager dependencies; subsequent checks use direct Node
entrypoints. This is a deviation from the requested no-install workflow.

The clean-checkout full local gate and independent integration review remain
orchestrator gates. No merge readiness, live alias frequency or authoritative
provider-conflict interpretation is claimed.

## Evidence gate follow-up

The orchestrator identified an incorrect filename in the rejected evidence
step. The committed evidence paths are:

- `tests/unit/issue-2704-cache-read-precedence.test.js`
- `internal/docs/port-reports/2704-cache-read-precedence-implementation.md`

No filename shim was added. The orchestrator owns the metadata correction.
Contract judgment for the old DeepSeek exclusive/Responses assertions remains
pending; those assertions and the production implementation remain unchanged
after commit `60075637fa87d56df697b2082bd98658c13d8e4d`. A focused replay of
the existing DeepSeek file reproduced its one reported failure. No additional
broad suite was started during this follow-up.

## Contract correction: Chat-only DeepSeek fallback

The root contract judgment limits `prompt_cache_hit_tokens` to Chat usage. The
shared selector now reads it only when `usage.prompt_tokens !== undefined`.
Native Responses usage (`input_tokens` without `prompt_tokens`) ignores the
alias in every path that calls the selector.

Literal controls:

- Chat prompt 100, completion 20, creation 10, hit 40 stores prompt 150,
  completion 20, total 170, read 40, write 10 (`canonicalizeUsage` and
  `extractUsageFromResponse`).
- Native Responses input 100, output 20, total 120, hit 40 stores prompt 100,
  completion 20, total 120, read 0, write 0 through `canonicalizeUsage`,
  `extractUsageFromResponse`, `extractUsage` on `response.completed`, and the
  real Responses SSE transform completion callback.

In `omni-deepseek-nonstream-cache-read.test.js`, only the obsolete Chat equality
(hit ignored beside exclusive creation) was replaced with the literal above.
The native Responses equality is unchanged, and a literal native control was
added beside it.

The Gemini `usageMetadata` extractor previously relied on `normalizeUsage`
coercing numeric strings for `cached_tokens`. Commit `60075637` routed that field
through the number-only selector, which dropped Gemini `"0"`/`"3"` evidence. The
extractor now coerces its already-validated value before normalization. Gemini
acceptance is otherwise unchanged.

### Evidence

Preserved commit `cbe9d3e` was merged into current integration (`da52d8e`)
without conflicts. Source replay swapped the six production files and restored
them on exit. Results for the 2704 matrix plus the DeepSeek file (99 tests):

- integration base `da52d8e`: 36 failed, 63 passed
- preserved `cbe9d3e`: 2 failed (the native Responses hit controls), 97 passed
- this change: 99 passed

A 309-file cache/usage/creation/Gemini/DeepSeek/EOF run included
`issue-2699-response-eof-projection`, `issue-2701-claude-eof-snapshot` and
`stream-early-eof-failover`. It finished in 119.38 seconds: 307 files passed,
1 skipped, 2896 tests passed, 7 skipped, and 1 failed.

### Gate follow-up: string-alias assertion

`portor-stream-tail-20279.test.js` "keeps valid zero and numeric-string cache
evidence" expected Chat `prompt_cache_hit_tokens: "0"` to select 0. It passes at
`da52d8e`. The contract skips string values, and the gate rejected the branch
while it failed. That one Chat line now expects `undefined` for the string. A
numeric `0` line was added to keep the explicit-zero evidence. The Gemini
numeric-string line is unchanged and passes. This old-test edit is a contract
correction, flagged for review.

The DeepSeek file keeps its original test title and `exclusive` fixture. Only
the obsolete Chat equality line changed. The gate flagged three removed lines in
the previous revision.

### Environment

The main checkout's root `node_modules` links pointed into a removed worktree.
The tests used a private link farm under `/var/tmp/issue2704.*` that points at
its existing `.pnpm` store. No packages were installed. Changed-file ESLint
could not load `eslint-config-next` from that partial store, so it was not run
in this follow-up. `node --check` and the Vitest imports cover syntax. Commands
used `env -i` with private HOME/DATA_DIR/TMPDIR/cache and a limit of 300
seconds or less. No provider calls were made.
