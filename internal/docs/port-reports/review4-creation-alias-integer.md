# Review4 correction: integer creation aliases

## Source identity and scope

- Local starting commit: `3baa8e789746da20c2008caecb0ba51d11bb6cf7`.
- Local `origin/main` reference: `29490b783e83176d4d6a4162f76ee3dc79db66ea`.
- Reused audit: [fractional creation alias](review-fractional-creation-alias.md), audit commit `be6e07f685843e207986a5220473cb2c6c6f05f7`, reviewing source `ab387ffba56d618071a6a3c50384b554a1706571`.
- Corrected source blobs: `open-sse/utils/usageTracking.js` = `cdff3d1046bef680d3551c09af273dbc3f1623e3`; `open-sse/translator/response/openai-to-claude.js` = `0dde5a1dcf2294e577bdc8c0f1c2b8b9b20ee648`.
- Regression file blob: `tests/unit/review4-fractional-creation-alias.test.js` = `db1cef0d946b746fe943114ef1fdc5714e8a5b1b`.

Only the three top-level `cache_creation_tokens` guards change. They now require nonnegative finite integers, matching Responses `aliasCount`. `Number.isInteger` rejects strings, fractions, nonfinite values and negative values with the existing nonnegative check. Canonical fields, other aliases, nested provider measurements, pricing, Responses translation and the client usage buffer retain their existing behavior. Canonical zero wins; canonical null allows the valid alias fallback.

## Reproduction before the fix

The new regression file ran against the unchanged starting source before the guards were edited: 5 failed, 12 passed, exit 1. The failures were the direct Claude-shaped comparison, fractional aliases 2.5 and 0.5, registered Responses translation versus accounting for 2.5, and live OpenAI-to-Claude translation for 2.5. The remaining invalid aliases and compatibility cases passed already.

For `{input_tokens:100,output_tokens:5,cache_read_input_tokens:20,cache_creation_tokens:2.5}`, the real `toResponsesUsage` helper returned input 120, output 5, total 125, with no creation count. `canonicalizeUsage` returned prompt 122.5, output 5, total 127.5, creation 2.5. This reproduces the exclusive-accounting discrepancy that the earlier audit had not demonstrated.

A registered `translateResponse(OPENAI, OPENAI_RESPONSES, ...)` call with equivalent prompt/completion field names produced the same client counts. Storage through `normalizeUsage` and `canonicalizeUsage` disagreed before the fix. The test invokes production accounting and translation functions, with literal expected client and storage totals.

A real `createSSEStream` run using inclusive prompt 100, output 5, cached 20 and alias 2.5 emitted Claude input 77.5 and creation 2.5. The corrected expectation is Claude input 80 with no creation count. This stream also exercises the completion callback and compares its canonical receipt with direct normalization and extraction. OpenAI chat extraction treats cache fields as inclusive subsets, so the exclusive boundary test deliberately uses the exclusive normalizer instead of imposing exclusive semantics on chat extraction.

## Isolation and reproduction commands

Every install and test/probe ran with `env -i`, explicit safe PATH, and private HOME, DATA_DIR, TMPDIR, cache and package store under a fresh `/var/tmp` directory. No inherited provider or publisher credentials, machine cache or runtime data were passed. Installs were essential because this worktree had no dependencies. No services or machine settings changed. Each command was capped at 300 seconds. The test's mocked usage database prevents persistence outside its in-memory callback assertions.

Portable setup from the repository root:

```sh
scratch=$(mktemp -d /var/tmp/review4-frac.XXXXXXXX)
mkdir -p "$scratch/home" "$scratch/data" "$scratch/tmp" "$scratch/cache" "$scratch/store"
run() {
  timeout 300 env -i PATH=/usr/local/bin:/usr/bin:/bin \
    HOME="$scratch/home" DATA_DIR="$scratch/data" TMPDIR="$scratch/tmp" \
    XDG_CACHE_HOME="$scratch/cache" npm_config_cache="$scratch/cache/npm" "$@"
}
run pnpm install --frozen-lockfile --prefer-offline --store-dir "$scratch/store"
run pnpm -C cli install --frozen-lockfile --prefer-offline --store-dir "$scratch/store"
run pnpm -C tests install --frozen-lockfile --prefer-offline --store-dir "$scratch/store"
run node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js \
  tests/unit/review4-fractional-creation-alias.test.js --maxWorkers=2
```

The focused related gate used the same isolated runner and Vitest invocation with these explicit files:

```text
tests/unit/review4-fractional-creation-alias.test.js
tests/unit/parity-stream-cache-creation-alias.test.js
tests/unit/omni-cache-write-usage-alias.test.js
tests/unit/responses-usage-detail-translation.test.js
tests/unit/openai-responses-translator-usage.test.js
tests/unit/openai-responses-completed-usage.test.js
tests/unit/claude-openai-cache-usage.test.js
tests/unit/port9r-5890-claude-stream-usage.test.js
tests/unit/stream-heartbeat-usage-trailer.test.js
tests/translator/port-2279-claude-finish-guard.test.js
```

Scoped lint:

```sh
run node node_modules/eslint/bin/eslint.js \
  open-sse/utils/usageTracking.js \
  open-sse/translator/response/openai-to-claude.js \
  tests/unit/review4-fractional-creation-alias.test.js
```

## Results after the fix

The invalid exclusive alias 2.5 now produces equal client and storage input 120, output 5, total 125, with no positive creation count. The valid alias 30 produces equal input 150, output 5, total 155 and creation 30. Repeated canonicalization and Responses normalization preserve those totals without double counting.

The inclusive stream retains prompt 100, output 5, total 105 in storage. Alias 30 still emits Claude input 50, read 20 and creation 30; alias 2.5 emits input 80 and read 20 only. Genuine canonical creation 2.5 and canonical numeric string "2.5" remain supported by storage. Canonical zero and null precedence, nested measurements and unrelated aliases are protected by explicit regressions.

The final focused gate passed all 10 files and 91 tests, exit 0. The new regression file contributed 17 passing tests. Scoped ESLint passed with no warnings. `git diff --check` passed. Existing test files and the failure baseline were unchanged. No GitHub writes, main merge, frozen train change or generated-file edits were performed. These are scoped checks, not the full local CI merge gate.

## Gate selector correction

The external evidence gate selected `unit/review4-fractional-creation-alias.test.js`, but the initial commit named the test `review4-creation-alias-integer.test.js`. The gate therefore collected no tests. Renamed the existing test without changing its contents and updated every report command above. Its blob SHA remains unchanged.

From `tests/`, the isolated command `node node_modules/vitest/vitest.mjs run unit/review4-fractional-creation-alias.test.js --maxWorkers=2` passed 1 file and 17 tests, exit 0. Scoped ESLint on the renamed test and `git diff --check` also passed. The initial implementation commit is `3008142fcfe28b48d23cd6edd77a5ba0a1d6cdeb`.
