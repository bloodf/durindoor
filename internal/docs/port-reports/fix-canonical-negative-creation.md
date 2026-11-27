# Canonical cache creation validation

Base revision: `6468c15c70e331bf3843060f3661268decffd00d`.
Scope follows the verified finding in [the accounting audit](review-canonical-negative-counts.md).

## Behavior

[Usage tracking](../../../open-sse/utils/usageTracking.js) now validates a supplied
canonical `cache_creation_input_tokens` at normalization and direct canonicalization.
Finite nonnegative values retain the existing numeric coercion, including numeric
strings. Negative and nonfinite supplied canonical values become zero. They cannot
reduce exclusive prompt totals or select a lower-priority alias. Null and absent
canonical values retain the existing alias fallback. Alias validation is unchanged.

The discriminator between exclusive flat counters and inclusive cache subsets is
unchanged. Client margins and cost rates are unchanged.

## Regression evidence

[New behavior tests](../../../tests/unit/canonical-negative-creation.test.js) first
ran before the production edit. The 44-case regression run exited 1 with 8 failures
and 36 passes. For the input below, direct canonicalization, normalization followed
by canonicalization, native Claude extraction, and the actual nonstream response
extraction boundary all reproduced the negative accounting defect.

```js
{ prompt_tokens: 100, completion_tokens: 5,
  cache_read_input_tokens: 20, cache_creation_input_tokens: -5 }
```

Before: prompt `115`, completion `5`, total `120`, cached `20`, creation `-5`.
After: prompt `120`, completion `5`, total `125`, cached `20`, creation `0`.
The accounting consumer `calculateCostFromTokens` now returns `0.00012` for that
corrected result with per-million rates input `1`, output `2`, cached `0.5`,
creation `3`. The test uses a literal cost expectation.

The first post-fix run passed all 60 cases across the new 44-case regression and
the existing 16-case cache-creation alias suite. Further cases cover absent alias
fallback and inclusive creation with repeat canonicalization. Native Claude
extraction retains its existing behavior of ignoring OpenAI creation aliases.

Final focused verification exited 0: 7 files, 106 tests passed. From `tests/`,
the command inside the isolated environment was:

```sh
timeout 300 node node_modules/vitest/vitest.mjs run \
  unit/canonical-negative-creation.test.js \
  unit/parity-stream-cache-creation-alias.test.js \
  unit/omni-cache-write-usage-alias.test.js \
  unit/claude-openai-cache-usage.test.js \
  unit/usage-cost-breakdown.test.js \
  unit/request-detail-usage.test.js \
  unit/port9r-3913-estimated-usage-buffer.test.js --maxWorkers=2
```

Scoped lint exited 0 from the repository root in the same isolation:

```sh
timeout 300 node node_modules/eslint/bin/eslint.js \
  open-sse/utils/usageTracking.js tests/unit/canonical-negative-creation.test.js
```

`git diff --check` also passed.

All installs and test commands used a credential-stripped `env -i` environment,
private disposable HOME, DATA_DIR, TMPDIR, and caches, and a 300-second ceiling.
No live provider calls were made. Existing tests and the failure baseline were
unchanged. No full-suite result is claimed.
