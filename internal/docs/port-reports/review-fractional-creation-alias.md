# Review follow-up: fractional top-level `cache_creation_tokens`

- Base: `origin/main` `29490b783e83176d4d6a4162f76ee3dc79db66ea`.
- Head reviewed: `ab387ffba56d618071a6a3c50384b554a1706571` (branch `orq/tp5znk/review-fractional-creation-alias-a1`).
- Scope: read-only audit of the top-level `cache_creation_tokens` alias added by [parity-stream-cache-creation-alias.md](parity-stream-cache-creation-alias.md). No source, test, baseline or generated file was changed.

Prior review findings are not new discoveries. Already recorded in the earlier reports: the alias is an inclusive subset; canonical zero wins; nonfinite and negative aliases are rejected; numeric strings are not coerced. This report only adds the fractional case and the precedence checks below.

## Environment and commands

Dependencies installed from frozen lockfiles, prefer-offline, root, `cli/` and `tests/`. No network provider, credential, or host setting was used. Probes ran in the worktree with `HOME`, `DATA_DIR` set to scratch directories under the session scratchpad.

```sh
pnpm install --frozen-lockfile --prefer-offline   # root, cli, tests (completed, exit 0)
```

Temporary probe: a Vitest file was written to `tests/unit/zz-probe-fraction.test.js`, run once, and deleted. It exercised `normalizeUsage`, `extractUsage` plus `canonicalizeUsage`, `toOpenAIUsage` from `open-sse/translator/concerns/usage.js`, and the real `createSSEStream` (OpenAI target, Claude source) with a finish chunk carrying `usage` and no trailing usage chunk. Raw output, from `/srv/work/tmp/claude-1000/probe/out.txt`:

```
normalize top_2_5                 cache_creation_input_tokens= 2.5 | canon prompt= 100 write= 2.5 cached= 20
normalize top_neg                 cache_creation_input_tokens=     | canon prompt= 100 write= 0   cached= 20
normalize top_zero_canon_2_5      cache_creation_input_tokens= 0   | canon prompt= 100 write= 0   cached= 20
normalize nested_2_5              cache_creation_input_tokens= 2.5 | canon prompt= 100 write= 2.5 cached= 20
normalize cache_write_top_2_5     cache_creation_input_tokens= 2.5 | canon prompt= 100 write= 2.5 cached= 20
normalize canon_2_5               cache_creation_input_tokens= 2.5 | canon prompt= 100 write= 2.5 cached= 20
concerns_top_cache_creation_tokens_2_5  null
concerns_cache_write_top_2_5            null
concerns_nested_2_5                     null
stream top_2_5           client_usage={"input_tokens":77.5,"output_tokens":5,"cache_read_input_tokens":20,"cache_creation_input_tokens":2.5}  storage_canon={"prompt_tokens":100,"completion_tokens":5,"total_tokens":105,"cached_tokens":20,"cache_creation_input_tokens":2.5}
stream top_neg           client_usage={"input_tokens":80,"output_tokens":5,"cache_read_input_tokens":20}  storage_canon={[rest] "cache_creation_input_tokens":0}
stream cache_write_top_2_5 client_usage={"input_tokens":77.5,[rest],"cache_creation_input_tokens":2.5} storage_canon={[rest] "cache_creation_input_tokens":2.5}
```

The `concerns` rows returned `null` because that helper expects a different raw shape (`toOpenAIUsage(raw, kind)` is not the Chat Completions shape). That probe was not a valid test of the concerns path, so the concerns rows are inconclusive and are not used below. The concerns-path reasoning comes from reading the source (`open-sse/translator/concerns/usage.js:170-186`), not from this run.

Existing alias suite, same command as the prior report, from `tests/`:

```sh
timeout 300 node node_modules/vitest/vitest.mjs run unit/parity-stream-cache-creation-alias.test.js unit/port9r-5890-claude-stream-usage.test.js unit/stream-heartbeat-usage-trailer.test.js translator/port-2279-claude-finish-guard.test.js --maxWorkers=2
# Test Files 4 passed (4); Tests 36 passed (36)
```

## Caller proof

Every path that accepts the top-level alias with the current guard `isNumber(v) && Number.isFinite(v) && v >= 0`:

| Path | Location | Effect on 2.5 |
| --- | --- | --- |
| Shared normalizer | `open-sse/utils/usageTracking.js:197-199` | write = 2.5 |
| Shared canonicalizer (second alias site) | `open-sse/utils/usageTracking.js:308-322` | write = 2.5 |
| OpenAI to Claude stream/nonstream conversion | `open-sse/translator/response/openai-to-claude.js:330-334` | `input_tokens = 100 - 20 - 2.5 = 77.5`, `cache_creation_input_tokens = 2.5` |
| Stream completion callback (storage) | via `normalizeUsage` / `extractUsage` | canonical write 2.5, prompt 100 |

The Responses and `concerns/usage.js` path (`open-sse/translator/concerns/usage.js:174-181`) does not read top-level `cache_creation_tokens` at all. It reads top-level `cache_write_tokens` through `aliasCount`, which requires `Number.isInteger`. It reads nested `inputDetails.cache_creation_tokens` through `find(isNumber)` with no integer check. So that path is inconsistent with the shared path: integer-only for `cache_write_tokens`, unchecked for nested `cache_creation_tokens`.

Canonical `cache_creation_input_tokens: 2.5` is passed through unchanged by `assignNumber` (`usageTracking.js` normalizer). Fractional canonical values, and negative canonical values, were already accepted before the alias was added. The alias is not the only fractional source; the top-level `cache_write_tokens` alias also accepts fractions in `usageTracking.js` because it has no integer check there.

## Precedence checks (from source and the probe)

- Explicit canonical zero (`cache_creation_input_tokens: 0`) beats alias 2.5: write 0. Matches the existing test.
- Canonical `null` / absent falls through `??` to the alias. Correct, `??` treats `null` as absent.
- Malformed alias (negative, `"30"`, `{}`, `true`, nonfinite) is `undefined`, so `??` falls through to nested details, then to 0. Matches the existing test.
- Fractional alias is not rejected by the current guard. Result: write 2.5 and client `input_tokens` 77.5.

## Classification

1. **Fractional acceptance is a real defect, not a compatibility requirement.** Token counts in the provider shapes this gateway handles (OpenAI `prompt_tokens_details`, Claude `cache_creation_input_tokens`, Responses `input_tokens_details`) are integer counts. No fixture in the repo carries a fractional token count for these fields. I did not fetch live provider documentation (no network work order), so the claim "providers never emit fractions" rests on the absence of any fractional fixture and on the integer-only guard the same codebase already applies in `concerns/usage.js:174`. Treat that as the basis, not an external doc citation.
2. **Scope of the defect is narrow.** It affects the new top-level alias (`cache_creation_tokens`) on the shared and OpenAI-to-Claude paths. It does not affect canonical fields, which accept fractions by design of the existing normalizer and are out of scope.
3. **Proposed narrow fix:** add `Number.isInteger` to the `creationAlias` guard at `usageTracking.js:197-198`, `usageTracking.js:308-309`, and `openai-to-claude.js:330-331`. Keep the existing precedence. Do not touch `cache_write_tokens`, nested fields, or the canonical path in this change. Note that `cache_write_tokens` still accepts fractions in the shared path; that is pre-existing and needs its own decision.
4. **Not applicable:** the "prompt 122.5" symptom from the review. The probe did not reproduce 122.5 through the stream path; the stream path produced prompt 100 (storage) and input 77.5 (client). A 122.5 prompt requires an exclusive-cache accounting path (`concerns/usage.js` `hasExclusiveCache`, where `input = base + cached + creation`), which the alias does not reach. I did not reproduce that path, so I am not claiming it.

## Test and work-order proposal (not implemented)

Add to `tests/unit/parity-stream-cache-creation-alias.test.js`:

- `it.each([2.5, 0.5])("rejects fractional alias %s", [args])`: expect `check({base plus cache_creation_tokens: v}, false, {input_tokens: 80, output_tokens: 5, cache_read_input_tokens: 20}, 0)`, the same shape as the malformed-alias case.
- Unit: `extractUsage`/`normalizeUsage` with `cache_creation_tokens: 2.5` yields no `cache_creation_input_tokens`.
- Keep the existing canonical-zero and nested-alias cases unchanged, and add a `null` canonical case: canonical `null` plus alias 30 must give write 30.

Work order: one implementation commit touching the three guards plus the one test file, then the same four-file command and `git diff --check`. No baseline change, no edits to `stream.js`.

## Out of scope / not verified

- Live provider usage shapes were not checked (no network, no credentials).
- The Responses path (`concerns/usage.js`) nested-field integer gap is a separate, pre-existing issue and is not fixed here.
- No global parity claim.
