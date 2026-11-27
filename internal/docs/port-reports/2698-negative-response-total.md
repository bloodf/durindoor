# Issue 2698: negative Responses receipt totals

## Sources and reproduction

- Local issue: https://github.com/bloodf/durindoor/issues/2698, read through the read-only issue API.
- Upstream reference: https://github.com/diegosouzapw/OmniRoute/pull/21335, pinned head `a3ccdf764a10e214e8d8d0e44367fc32b78c17f8`. The API confirmed that head. Its positive-receipt rule preserves independently reported totals and falls back for missing, zero and negative totals.
- Local implementation base: `d30f6a27efe69cbd8d321f9880b4efdae61f8be4`.
- Review-lane reproduction supplied with the task: frozen train2 head `32a783d76d45d90bf0517015442f43fadd96106c`. That train and branch were not changed.

Before the fix, the new real `createSSEStream` regression failed one of ten cases. A `response.completed` receipt with input 80, output 9 and total -1 produced Chat usage with prompt 2080, completion 9 and total 1999. The expected total was 2089. The remaining nine cases passed on the base.

`toResponsesUsage` accepted -1 through its truthiness fallback. The Responses-to-Chat translator at `response/openai-responses.js` passes that normalized receipt into `state.usage` and the final Chat chunk. `stream.js` adds the existing 2000-token client margin while retaining unbuffered internal usage for its completion callback. The fix makes the inclusive receipt-total selection require a positive number. Negative, missing and zero totals use the component sum. A positive independent total of 109 remains 109 internally and 2109 for the client, rather than being replaced with 89.

## Scope

Only the total selection in `translator/concerns/usage.js` changes. The prior exclusive-cache alias normalization remains authoritative and still computes its cache-inclusive component sum. Input, output, cache and reasoning details keep their existing semantics. Native Responses passthrough remains byte-for-byte unchanged in the regression, including negative receipts. There are no changes to `usageTracking.js`, pricing, billing, account fencing, margins, routing or credentials.

The regression uses existing format constants and imports `registerAll.js`. It exercises actual translated streams and the completion accounting callback, rather than only the helper. It checks literal counts for negative, missing, zero, valid independent positive and normal completed totals; preserves cache/reasoning details; verifies native passthrough for all five receipts; and checks that synthetic credential sentinels do not appear in output or callback data.

## Validation

Dependencies were installed for root, CLI and tests with `--frozen-lockfile --prefer-offline`. Test and lint subprocesses used a fresh private HOME, DATA_DIR and cache, an allowlisted environment without provider/publisher credentials, and a 300-second timeout. Tests used synthetic in-memory SSE with no real provider/network calls.

Commands below run from the repository root inside that private environment:

```sh
node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js tests/unit/issue-2698-negative-response-total.test.js --maxWorkers=2
```

Base result: 1 failed, 9 passed. Raw evidence: `/srv/work/tmp/issue2698-aat4l0xn/evidence.log`.

```sh
node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js \
  tests/unit/issue-2698-negative-response-total.test.js \
  tests/unit/openai-responses-completed-usage.test.js \
  tests/unit/openai-responses-translator-usage.test.js \
  tests/unit/responses-usage-detail-translation.test.js \
  tests/unit/port-omniroute-21110-nested-cache-write.test.js \
  tests/unit/responses-stream-to-json-usage.test.js \
  tests/unit/chat-usage-total-reconcile.test.js \
  tests/unit/passthrough-usage-trailer.test.js \
  tests/unit/port9r-responses-usage-details-4551.test.js \
  tests/unit/port9r-responses-usage-4574.test.js --maxWorkers=2
```

Fixed result: 10 files, 70 tests passed, including all ten new regression cases. Raw evidence: `/srv/work/tmp/issue2698-9swx2jzz/evidence.log`.

```sh
node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js \
  tests/unit/parity-responses-exclusive-alias-consistency.test.js \
  tests/unit/exclusive-cache-read-alias.test.js --maxWorkers=2
```

Dependency preservation result: 2 files, 82 tests passed. Raw evidence: `/srv/work/tmp/issue2698-49prm9c1/evidence.log`.

```sh
NODE_PATH="$PWD/node_modules" node node_modules/eslint/bin/eslint.js \
  open-sse/translator/concerns/usage.js \
  tests/unit/issue-2698-negative-response-total.test.js --max-warnings=0
git diff --check
```

Scoped lint passed with no warnings. The first lint attempt could not resolve Next's ESLint parser from the pnpm store; setting NODE_PATH to the worktree dependencies resolved it without dependency/configuration edits. Passing evidence: `/srv/work/tmp/issue2698-nvv7kzmq/evidence.log`. Diff whitespace checks passed. No failure baseline changes. Full CI and independent review were not run in this bounded fix lane; no merge readiness is claimed.
