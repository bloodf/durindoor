# Review follow-up: inclusive cache-write validation

## Snapshot and prior findings

- Base: `origin/main` at `29490b783e83176d4d6a4162f76ee3dc79db66ea`.
- Review head before this documentation commit: `ab387ffba56d618071a6a3c50384b554a1706571`.
- Scope: the inclusive branch of `canonicalizeUsage` and its OpenAI/Responses callers. This is a bounded finding, not a global parity claim.

The earlier Claude review 2/3 disposition in [1072-1073-post-2690-dispositions.md](1072-1073-post-2690-dispositions.md#2-next-batch-integrated-on-orqt3-integration-snapshot-head-29d143ee80e22e70508da63d8253e750b71753dc) already established the exclusive-path defect for negative, string, and fractional `cache_write_tokens` and recorded the correction in `exclusive-cache-read-alias.test.js`. The existing [cache-write alias report](1073-cache-write-usage-alias.md) records accepted inclusive alias locations, canonical precedence, and stream aggregation. This follow-up does not restate those as new findings: it checks whether the correction also covers inclusive input.

## Source-backed route and behavior

- `canonicalizeUsage` in [usageTracking.js](../../../open-sse/utils/usageTracking.js) selects `cache_write_tokens` in `cacheWrite`, but `writeAlias` applies the nonnegative-integer predicate only when `hasExclusiveCache` is true. In the inclusive branch, `num(cacheWrite)` converts numeric strings, retains fractions, and retains negative finite values.
- The ordinary OpenAI JSON route calls `extractUsageFromResponse` in [requestDetail.js](../../../open-sse/handlers/chatCore/requestDetail.js), which calls `canonicalizeUsage` when `prompt_tokens` or `input_tokens` is present. [nonStreamingHandler.js](../../../open-sse/handlers/chatCore/nonStreamingHandler.js) uses that result for response usage and sends reported usage to `saveUsageStats`.
- Responses event extraction is in `extractUsage` in [usageTracking.js](../../../open-sse/utils/usageTracking.js): `response.completed`, `response.done`, and `response.incomplete` usage is normalized and later canonicalized. Existing tests in [omni-cache-write-usage-alias.test.js](../../../tests/unit/omni-cache-write-usage-alias.test.js) cover the valid nested alias through a Responses terminal event.
- Cost enrichment calls `canonicalizeUsage` before `calculateCostFromTokens` in `enrichUsageCost` in [usageTracking.js](../../../open-sse/utils/usageTracking.js). The Chat JSON handler calls `enrichUsageCost` at `nonStreamingHandler.js` near line 904. Thus a malformed inclusive alias reaches cache-creation pricing as a canonical count.
- Durable usage goes through `saveUsageStats` in [requestDetail.js](../../../open-sse/handlers/chatCore/requestDetail.js), which canonicalizes before persistence. The ledger boundary [ledgerTokens.js](../../../src/lib/db/helpers/ledgerTokens.js) validates token counts: a negative is rejected; a numeric string is rejected if passed raw; a fractional count is rounded up. After canonicalization the string has already become a number, while the fraction remains fractional. The committed-token helper [committedTokens.js](../../../src/lib/db/helpers/committedTokens.js) uses the explicit inclusive total, so these cache-write aliases do not change that prompt-plus-completion total. The cache creation detail can still affect cache-aware cost and stored detail.

## Controlled fixture evidence

Fixture: inclusive `{ prompt_tokens: 100, completion_tokens: 8, cached_tokens: 20, cache_write_tokens: VALUE }`.

Probe: `node --input-type=module` imported `canonicalizeUsage`, `normalizeUsage`, `getCommittedTokenCount`, and `normalizeLedgerTokens` directly. Results:

| Alias | Canonical cache creation | Canonical prompt / total | Ledger result |
| --- | ---: | ---: | --- |
| `-1` | `-1` | `100 / 108` | throws `Usage token counts must be finite nonnegative numbers` |
| `"30"` | `30` | `100 / 108` | accepts `30` after coercion |
| `2.5` | `2.5` | `100 / 108` | rounds detail up to `3` |
| `0` | `0` | `100 / 108` | accepts zero |
| `7` | `7` | `100 / 108` | accepts seven |

For each case `getCommittedTokenCount(canonical)` returned `108`; the OpenAI prompt total already includes the cache subsets. Canonical `cache_creation_input_tokens: 0` took precedence over alias `30`. `normalizeUsage` also retained valid legacy alias `7` as canonical creation and emitted nested `cache_creation_tokens: 7`.

The first direct Node probe also imported `requestDetail.js` to exercise its route, but Node could not resolve the repository's Next.js `@/lib` alias (`ERR_MODULE_NOT_FOUND`). This is a tooling limitation, not a passing route probe. The exact Vitest command below exercises the existing JSON/Responses and exclusive-path fixtures.

## Classification

Confirmed narrow validation gap in inclusive `canonicalizeUsage`. The existing exclusive correction does not establish inclusive validation. The impact is that malformed aliases can become cache-creation detail used by cost enrichment and persistence: negative values fail at the durable ledger validation boundary, numeric strings are silently accepted after coercion, and fractions are rounded by the ledger. Prompt and total remain inclusive and unchanged in this fixture. This classification is limited to the traced caller paths and probes above.

## Minimal follow-up work order

1. In `canonicalizeUsage`, validate inclusive `cache_write_tokens` with the existing `Number.isInteger(value) && value >= 0` contract before allowing it to supply `cacheCreation`; do not add a generic validator framework.
2. Preserve canonical-field precedence, including explicit canonical zero, and preserve valid legacy integer aliases (`0`, positive integers). Keep the existing `cache_creation_tokens` fallback semantics unless a separately evidenced contract requires changing them.
3. Add literal tests to a focused unit file for inclusive direct canonicalization and the Chat JSON / Responses extraction shapes: aliases `-1`, `"30"`, and `2.5` must not create cache creation; valid `0` and positive integer values must remain accepted; canonical zero must beat a valid alias. Assert prompt and total stay `100` and `108` with nested cached count `20`.
4. Re-run the exact focused unit files and `git diff --check`. Do not generalize the result to other providers or usage aliases without separate caller evidence.

## Commands and outputs

Dependency preparation, from repository root, with per-command 300-second ceilings and private temporary `HOME`, `DATA_DIR`, and npm cache:

```text
pnpm install --frozen-lockfile --prefer-offline                         PASS; lockfile policy passed; 813 packages reused, 0 downloaded
pnpm -C cli install --frozen-lockfile --prefer-offline                   PASS; lockfile policy passed; 99 entries
pnpm -C tests install --frozen-lockfile --prefer-offline                 PASS; lockfile policy passed; 74 packages reused
```

Focused existing tests:

```text
timeout 300s env HOME=<private> DATA_DIR=<private> PNPM_HOME=<private> npm_config_cache=<private> pnpm -C tests exec vitest run --config vitest.config.js unit/omni-cache-write-usage-alias.test.js unit/exclusive-cache-read-alias.test.js --maxWorkers=2
Test Files  2 passed (2)
Tests      67 passed (67)
Duration   9.17s
EXIT=0
```

The direct Node probe produced the table above. Its initial attempt to import `extractUsageFromResponse` from `requestDetail.js` failed because Node does not resolve the `@/lib` alias; that failed attempt is reported rather than counted as evidence of route execution.
