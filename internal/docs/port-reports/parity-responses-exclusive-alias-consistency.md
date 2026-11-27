# Responses exclusive alias consistency

Disposition: DONE. Base `ab387ffba56d618071a6a3c50384b554a1706571`.
The result is the commit containing this report; the handoff supplies its SHA.

## Prior evidence and scope

Read the existing [stream usage review](parity-stream-usage-review.md),
[creation alias port](parity-stream-cache-creation-alias.md) and
[provider extraction corrections](parity-provider-usage-alias-extraction.md).
The prior review2 at `daa5ac93c72a2c4de0c4ff1f7d56a7d01de0dc14`
already verified storage validation, canonical zero/null precedence and
idempotence. It identified the Responses exclusive alias risk but explicitly
did not demonstrate an actual translation caller. Review3 at
`ead7e830744e949a619f85158e5e139ce291a270` reviewed the separate abort delta;
its remaining media/Cursor signal wiring concern is outside this change.
Those verified storage and abort facts are prior evidence, not new findings.

Source #5904 remains the already inspected
`b2b7ce1c6f9437ea344c9e05d1cd743d79892eea` recorded in those reports.
This is a local Responses projection correction following the storage port,
not a wholesale #5904 port. No timing, string coercion or upstream alias
precedence was copied. No upstream refresh was performed.

## Actual boundary reproduction and callers

The new [regression suite](../../../tests/unit/parity-responses-exclusive-alias-consistency.test.js)
imports `registerAll.js` and calls public `translateResponse` with provider
`FORMATS.OPENAI` and client `FORMATS.OPENAI_RESPONSES`. The registry invokes
`openaiToOpenAIResponsesResponse`, whose `completedUsage` calls
`toResponsesUsage`, then `withResponsesDetailCounters`. A finish chunk and
public null flush produce exactly one `response.completed` event. Assertions
inspect that event's literal usage object, rather than calling the helper.

This is a production route: [stream.js](../../../open-sse/utils/stream.js)
calls `translateResponse(targetFormat, sourceFormat, parsed, state)` for
provider chunks and flushes the same translator. The registration is in
[openai-responses.js](../../../open-sse/translator/response/openai-responses.js).
Other existing callers include reverse Responses translation in that file
and the Chat/Claude/Gemini nonstream body formatters in
[openai-responses-nonstream.js](../../../open-sse/translator/response/openai-responses-nonstream.js).

For native input 100, output 5, cache read 20 and either top-level alias 30,
with canonical creation absent or null, unchanged `canonicalizeUsage` returns
prompt 150, completion 5, total 155, cached 20 and creation 30. On the base,
the actual Responses terminal instead returned input 120, output 5, total
125, cached 20 and no creation. The corrected terminal returns input 150,
output 5, total 155, cached 20 and creation 30, with matching detail counters.

## Change and controls

Only [usage.js](../../../open-sse/translator/concerns/usage.js) changes in
production. Exclusive creation now falls back from canonical creation to
validated top-level write, then validated top-level creation alias. Both
aliases use the existing nonnegative integer rule, which excludes NaN and
Infinity. Canonical explicit zero and positive counts retain precedence.
Null creation no longer selects exclusive accounting by itself. A cache-read
field still selects exclusive accounting. Nested inclusive counters never
become exclusive fallback values.

The inclusive alias selection remains unchanged. In particular, this change
does not add top-level `cache_creation_tokens` support to inclusive receipts.
Tests cover both aliases, absent/null canonical creation, canonical zero,
canonical positive precedence, invalid -1, string "30", 2.5, NaN and Infinity,
write-before-creation precedence and invalid-write fallback. They also cover
read 20, canonical inclusive input 150 without double counting, reasoning
detail precedence, a no-read/null/write-alias inclusive receipt with input
100 and creation 30, and no-read canonical exclusive input 130.

## Validation

Installed root, CLI and test dependencies with frozen lockfiles and
prefer-offline. The final regression suite against base production code
failed 6 tests and passed 15. Four failures directly established the reported
storage-versus-Responses discrepancy; the others covered alias precedence
and null/no-read accounting. An initial test assertion incorrectly named
storage's read field `cache_read_input_tokens`; it was corrected to the
actual canonical `cached_tokens` field before the recorded base run.

From `tests/`, the base command was:

```sh
timeout 300 node node_modules/vitest/vitest.mjs run unit/parity-responses-exclusive-alias-consistency.test.js --maxWorkers=2
```

After the production fix, the focused and protected suites passed, 2 files
and 30 tests:

```sh
timeout 300 node node_modules/vitest/vitest.mjs run unit/parity-responses-exclusive-alias-consistency.test.js unit/responses-usage-detail-translation.test.js --maxWorkers=2
```

Both runs used `env -i` with only PATH and private HOME, DATA_DIR,
XDG_CACHE_HOME and TMPDIR. No provider/publisher credentials entered the
child environment. Logs were kept outside the repository.

Scoped lint from the root passed with zero diagnostics:

```sh
timeout 300 node node_modules/oxlint/bin/oxlint --config .oxlintrc.json open-sse/translator/concerns/usage.js tests/unit/parity-responses-exclusive-alias-consistency.test.js
```

The config excludes tests, so Oxlint selected one production file.
`git diff --check` passed. `usageTracking.js` and the protected test are
unchanged. No full CI/build, live provider, GitHub write, baseline/generated
edit or host setting change ran. Full CI and independent review remain PR
gates outside this scoped work order.
