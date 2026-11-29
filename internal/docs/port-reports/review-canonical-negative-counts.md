# Canonical cache creation negative count

## Scope and revisions

Review follow-up: `review-canonical-negative-counts`. Scope is only canonical `cache_creation_input_tokens`; alias, inclusive, and fraction audits are owned elsewhere. No production or test files were changed.

- Base (`origin/main`): `29490b783e83176d4d6a4162f76ee3dc79db66ea`.
- Head reviewed before this report: `ab387ffba56d618071a6a3c50384b554a1706571`.
- Existing context: [`parity-stream-usage-review.md`](parity-stream-usage-review.md) and [`parity-stream-cache-creation-alias.md`](parity-stream-cache-creation-alias.md) establish stream trailing-usage handling, alias validation, and canonical zero precedence. Those are prior findings, not rediscoveries here. The scoped reports contain no separate Claude review 2/3 artifact; this follow-up adds only the canonical-field boundary evidence below.

## Caller and boundary evidence

`normalizeUsage` in `open-sse/utils/usageTracking.js` chooses `cache_creation_input_tokens` first via nullish precedence and passes the selected value to `assignNumber`, which applies `Number(value)` and a finite check but no nonnegative check. `canonicalizeUsage` then uses `num(...)` on that canonical field and, for exclusive cache usage, adds it to prompt tokens. Thus a negative canonical number is retained and reduces both canonical prompt and total counts. `enrichUsageCost` sends `canonicalizeUsage(usage)` into `calculateCostFromTokens`; nonstream response detail construction also canonicalizes provider usage in `open-sse/handlers/chatCore/requestDetail.js`. Stream event extraction in `open-sse/utils/stream.js` calls `extractUsage`, whose output is merged and finalized by the stream accounting path. These are the real normalization/cost/storage boundaries; no provider request is needed to reach them.

The direct and normalized reproduction used real repository code:

```sh
node --input-type=module -e 'import { canonicalizeUsage, normalizeUsage } from "./open-sse/utils/usageTracking.js"; const raw={prompt_tokens:100,completion_tokens:5,cache_read_input_tokens:20,cache_creation_input_tokens:-5}; console.log("canonical", JSON.stringify(canonicalizeUsage(raw))); console.log("normalized->canonical", JSON.stringify(canonicalizeUsage(normalizeUsage(raw))));'
```

Literal output (excluding Node's module-type warning):

```text
canonical {"prompt_tokens":115,"completion_tokens":5,"total_tokens":120,"cached_tokens":20,"cache_creation_input_tokens":-5}
normalized->canonical {"prompt_tokens":115,"completion_tokens":5,"total_tokens":120,"cached_tokens":20,"cache_creation_input_tokens":-5}
```

This confirms the supplied `prompt_tokens:100`, read `20`, creation `-5` case yields canonical prompt `115`. The direct result is a concrete accounting defect: a malformed negative write count is accepted and changes cost inputs. The test below confirms existing alias tests do not cover this canonical negative case.

## Boundary classification

- Canonical creation field: finite nonnegative JSON number is valid. Negative numbers and nonfinite values are invalid and should be treated as absent, consistent with this field's creation-alias boundary. A negative must not decrement prompt/total or become a negative cache-write amount.
- Missing and `null`: absent, preserving nullish fallback behavior to a valid lower-precedence alias; when no fallback exists, canonical write count remains zero in canonical output.
- Explicit `0`: valid and authoritative; it must continue to suppress lower-precedence aliases.
- Positive numeric strings: `normalizeUsage` currently coerces numeric strings for established numeric fields. Keep this compatibility unless the typed-field contract is changed deliberately. A corrective check therefore needs to reject a negative after numeric coercion while preserving positive numeric strings and explicit zero. The top-level alias's separately tested typed-number rule is outside this finding.
- `NaN`, `Infinity`, and `-Infinity` are not JSON numbers, but direct in-process values are possible; they must not be accepted as finite canonical counts.

## Exact focused test evidence

Dependencies were installed with the requested frozen, offline commands:

```sh
pnpm install --frozen-lockfile --prefer-offline && pnpm -C cli install --frozen-lockfile --prefer-offline && pnpm -C tests install --frozen-lockfile --prefer-offline
```

The isolated test command used a private HOME, DATA_DIR, cache, and temp directory with an empty child environment except PATH and locale:

```sh
env -i PATH="$PATH" HOME=/tmp/review-canonical-negative-counts/home DATA_DIR=/tmp/review-canonical-negative-counts/data XDG_CACHE_HOME=/tmp/review-canonical-negative-counts/cache TMPDIR=/tmp/review-canonical-negative-counts/tmp LANG=C.UTF-8 LC_ALL=C.UTF-8 timeout 300 node node_modules/vitest/vitest.mjs run unit/parity-stream-cache-creation-alias.test.js --maxWorkers=2
```

Exact result: `✓ unit/parity-stream-cache-creation-alias.test.js (16 tests)`, `Test Files 1 passed (1)`, `Tests 16 passed (16)`, exit 0. This suite covers negative/nonfinite/malformed alias inputs and explicit zero, but not negative canonical `cache_creation_input_tokens`; its pass does not refute this report's reproduction.

`git diff --check` passed before report creation. No full suite, provider calls, credentials, services, or host settings were used.

## Smallest fix and regression work order

Fix the shared canonicalization boundary in `normalizeUsage` (or the single selection helper it uses): after the existing canonical-first nullish selection and numeric coercion, accept only finite values `>= 0`. Keep explicit numeric or numeric-string zero authoritative; invalid negative/nonfinite canonical values should fall through only where the established nullish alias contract permits, otherwise normalize as absent. Do not modify alias validation or inclusive accounting.

Add one unit regression adjacent to `tests/unit/parity-stream-cache-creation-alias.test.js` (or the existing usage-tracking unit suite) asserting:

1. `{prompt_tokens:100, completion_tokens:5, cache_read_input_tokens:20, cache_creation_input_tokens:-5}` canonicalizes without a negative creation count and does not produce prompt `115`.
2. Positive numeric string canonical count remains compatible with current coercion.
3. Explicit zero still wins over a positive alias; `null`/missing fallback and nonfinite direct values follow the stated boundary.

Exercise both `normalizeUsage` + canonicalization and the direct nonstream/request-detail or stream extraction seam. Keep the current report's exact `prompt 115` reproduction as the pre-fix expectation, then require the corrected canonical result. This is a bounded finding; no global stream/nonstream parity claim is made.
