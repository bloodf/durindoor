# Review: OmniRoute PR 21281 combo output cap

## Scope and pins

- Upstream PR: [cheaper-inference/OmniRoute#21281](https://github.com/cheaper-inference/OmniRoute/pull/21281), `fix(combo): clamp the Anthropic output-ceiling fallback`. Salvage of #20803. Base `release/v3.8.55`, head `75867749e7436ce37de3e4c56336b3cb958c4bd0`, merge commit `16e2c146fb5b8e4ee6364fb679ffe412880757fb` (merged 2026-11-26).
- Ledger rows in scope: C095, C096, C097, C098, each pinned to the commit SHA named in [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md). Upstream was read only at those SHAs, through read-only `gh api` calls on the commit and PR metadata.
- Local side: DurinDoor tree at `1d75c4323`. Searches were bounded `git grep` and file reads. No product code, tests or ledger rows were changed.
- Not dispositioned here: row C106 (changelog fragment naming, already recorded as not applicable in [1073-nov26-noon.md](1073-nov26-noon.md)) and row C134 (merge commit `16e2c146`). Both are outside the four rows of this work order and are left unreviewed in this unit.

## Commit chain

| Row | Commit | Upstream title | Files touched upstream |
| --- | --- | --- | --- |
| C095 | `c388060855d3b3fb036a367f9fd19cdd980192f9` | fix(combo): clamp output-only Anthropic ceiling fallback | 14 files, adds `open-sse/services/combo/outputLimitPolicy.ts`, edits `comboStructure.ts`, `jev*`, `roundRobinCombo.ts`, `targetResolution.ts`, `src/lib/db/settings.ts` |
| C096 | `e79107cbf14a649cf75cc1bd7d347f887864b63b` | fix(combo): preserve safe capped targets through compatibility routing | 6 files: `comboStructure.ts`, `outputLimitPolicy.ts`, `jevBlockChecker.ts`, `roundRobinCombo.ts`, `targetResolution.ts`, one test |
| C097 | `345436c9f7d5888267012b4a834e68a9d2ff8357` | refactor(combo): split automatic output cap eligibility check | 1 file: `outputLimitPolicy.ts` |
| C098 | `436e2cb30e57042c2a2ac9c28c4175f73cde06db` | fix(combo): preserve advisory precedence outside Anthropic | 8 files: `outputLimitPolicy.ts` and the combo resolvers, plus two tests |

Chain: C095 → C096 → C097 → C098, all on the upstream PR branch.

## Local state

- The upstream TypeScript combo modules do not exist in DurinDoor. The local combo is `open-sse/services/combo.js`, with helpers in `open-sse/services/combo/*.js` (`affinity`, `contextRequirements`, `planning`, `rotation`, `runtimeState`, `scoring`, `sessionAffinity`, `speedRanking`). `open-sse/services/combo/outputLimitPolicy.ts` and `open-sse/services/combo/comboStructure.ts` are absent.
- Tracked code under `open-sse`, `src` and `tests` contains zero matches for `outputLimitAdvisory`, `outputLimitPolicy`, `getAutomaticOutputCapFallback`, `shouldClampOutputOnlyExhaustion`, `resolveOutputLimitAdvisory`, `resolveOutputLimitPolicy`, `filterTargetsByRequestCompatibility`, `requestedOutputTokens`.
- Local combo never removes a target for output length. Output length only affects the task score: `open-sse/services/combo.js:993` subtracts 80 when `task.outputTokens > caps.maxOutput`, and the function returns a score, not a filter result. `open-sse/services/combo.js:875` feeds that value from `maxRequestedOutput` (`open-sse/services/combo.js:844`). The other uses of the value are classifier signals (`open-sse/services/combo.js:913`, `:926`, `:940`).
- Local compatibility-style filters are capability and context only: `filterByInputCapabilities` at `open-sse/services/combo.js:465` (hard caps from `open-sse/services/combo.js:40`) and `filterByContextRequirements` at `open-sse/services/combo/contextRequirements.js:144`. Neither reads output-token requests.
- The Anthropic ceiling clamp exists locally, in other places:
  - `open-sse/translator/formats/claude/thinking.js:99-101` clamps `max_tokens` to the model ceiling (`customMaxOutput` or the catalog `maxOutput`) on Anthropic dispatch, called from `open-sse/translator/formats/claude.js:329` and `:372`.
  - `open-sse/translator/request/openai-to-claude.js:55-66` computes `modelCeiling` and clamps through `adjustMaxTokens`.
  - `open-sse/translator/formats/maxTokens.js:30-31` enforces "never exceed the ceiling".
  - `open-sse/translator/request/claude-to-openai.js:60-63` clamps the OpenAI-target path the same way.
  - The explicit output-cap helper is `getExplicitModelOutputCap` at `open-sse/services/reasoningTokenBuffer.js:43`, not in `modelCapabilities`.
- Prior dispositions agree with this reading. [1073-nov22-verify-ob02.md](1073-nov22-verify-ob02.md) marks #20803 not applicable because the local combo has no pool filter and no `outputLimitAdvisory`. [1073-nov26-noon.md](1073-nov26-noon.md) line 50 marks #21281 not applicable for the same reason.

## Dispositions

| Row | Commit | Disposition | Local evidence read |
| --- | --- | --- | --- |
| C095 | `c388060855d3` | Deliberate divergence. The upstream fix relaxes a hard output-length exclusion that DurinDoor does not have. The outcome is covered by the ceiling clamp at dispatch. | `open-sse/services/combo.js:993` (score only, no removal); `open-sse/translator/formats/claude/thinking.js:99-101`; `open-sse/translator/request/openai-to-claude.js:55-66`; `open-sse/translator/formats/maxTokens.js:30-31`; `ls` confirms `outputLimitPolicy.ts` absent. |
| C096 | `e79107cbf14a` | Deliberate divergence. "Preserve safe capped targets" protects targets from an exclusion that is absent locally. Safe targets are never removed for output length, so nothing needs preserving. | `open-sse/services/combo.js:465` and `:40` (capability filter, no output term); `open-sse/services/combo/contextRequirements.js:144` (context only); `open-sse/services/combo.js:844-875` (output value feeds scoring only). |
| C097 | `345436c9f7d5` | Deliberate divergence. This refactor splits eligibility inside `getAutomaticOutputCapFallback`, which has no local counterpart. | Zero tracked matches for `getAutomaticOutputCapFallback` and `shouldClampOutputOnlyExhaustion` in `open-sse`, `src`, `tests`; there is no local eligibility gate to split. The Anthropic outcome is handled instead by the dispatch clamp at `open-sse/translator/formats/claude/thinking.js:99-101`. |
| C098 | `436e2cb30e57` | Deliberate divergence. The advisory setting and its per-combo versus global precedence do not exist locally, so there is no precedence to preserve. | Zero tracked matches for `outputLimitAdvisory` or `resolveOutputLimitAdvisory` in `open-sse`, `src`, `tests`; the `outputLimitAdvisory` string appears only in internal docs ([1073-nov22-verify-ob02.md](1073-nov22-verify-ob02.md)). |

## Implementation units

- None required for parity under the current local design. No upstream row needs a port to reach the same user-visible outcome.
- Reopen only if the team decides to adopt hard output-length exclusion in the combo pool. That unit would have to add the `outputLimitAdvisory` setting and its precedence, a compatibility filter that reads output tokens, and the automatic Anthropic fallback that retries with model output caps when every rejected target fails on output only.

## Concerns

- "Deliberate divergence" is my classification, based on the design evidence above. No explicit decision record exists beyond the two prior not-applicable dispositions. If the team wants to treat any of these rows as "already present" instead, the outcome evidence is the dispatch clamp in `open-sse/translator/formats/claude/thinking.js:99-101`.
- Local behaviour was read from code and was not run. The end-to-end path from a Claude Code request with a 128000 `max_tokens` to a 64000-output target was not traced through dispatch in this unit.
- Local search used bounded `git grep` and file reads, not `codegraph`.
- Rows C106 and C134 are not dispositioned here (see Scope).
