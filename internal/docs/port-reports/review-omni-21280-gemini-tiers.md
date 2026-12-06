# Review: OmniRoute PR 21280, Gemini reasoning tiers

Status: reviewed against frozen upstream SHAs. Dispositions only; no product code changed.

## Scope

- Upstream PR: `cheaper-inference/OmniRoute#21280`, "fix(translators): preserve native Gemini 4 reasoning tiers".
- Ledger rows in `internal/docs/port-reports/2026-11-27-full-parity-refresh.md`: C093, C094, C099. The merge row C172 (`7167c644`) is listed in the ledger but is not in this order's row set, so it is not dispositioned here.
- Upstream was read only at the SHA each row names, via `gh api repos/cheaper-inference/OmniRoute/commits/<sha>` (metadata and diff). No moving branch head was read.
- Local code was searched with `git grep`. The local tree is JavaScript and its Gemini thinking logic is split across different files from upstream's TypeScript layout, so local evidence is cited by the local file that now carries each behaviour.

## Dispositions

| Row | Upstream commit | Title | Disposition |
| --- | --- | --- | --- |
| C093 | `3a9330c381564ca07a163e34c40c25921c0fb250` | fix(translators): preserve native Gemini 4 reasoning tiers | Needs implementation (fixed-tier defaults and direct-route `xhigh`); partly present |
| C094 | `7c118e65b779fdffcf2eb1bca030245a15b54a34` | fix(translators): honor disabled Claude thinking on Gemini tiers | Needs implementation (boolean `thinking: false`, and control priority over `output_config`); partly present |
| C099 | `cb4e3742a33054f70942c29dba34d2b9ffff0a53` | fix(translators): preserve Gemini 3.5 OpenAI effort handling | Needs implementation (no Gemini 4+ gate on `output_config`) |

No row is "already present" in full. No row is a recorded deliberate divergence in full; one sub-point of C093 is (see below).

## C093: `3a9330c` (fixed-tier defaults, family table, `output_config` gate)

What upstream changes (read from the diff at the SHA):
- A Gemini 4 family table, with `defaultLevel` per family and a `fixedTier` parsed from ids of the form `gemini-4-<family>-<tier>`.
- `nativeGeminiDefault` returns the configured level only for fixed tiers.
- OpenAI-shaped `output_config.effort` applies only to Gemini 4 and later.

Local evidence:
- **Present, catalog presets (Antigravity).** `open-sse/providers/registry/antigravity.js:64-70` maps `gemini-4-hydrogen-*` and `gemini-4-carbon-*` ids to upstream ids with a `(tier)` suffix. `open-sse/config/providerModels.js:344-347` (`getModelUpstreamThinkingIntent`) reads that suffix, and `open-sse/handlers/chatCore.js:555-556` uses it when the client sent no thinking control. Test coverage: `tests/unit/antigravity-gemini4-hydrogen-port.test.js:12-15`.
- **Missing, translator-level fixed-tier default.** `open-sse/translator/concerns/thinkingSuffix.js:18-43` parses only the `model(level)` form, not a `-<tier>` suffix. `open-sse/translator/concerns/thinkingUnified.js:87` returns early when no intent exists, so a bare `gemini-4-hydrogen-medium` on the direct Gemini or Vertex route gets no `thinkingConfig`. The report `internal/docs/port-reports/1073-nov26-noon.md:70` already lists this as an open item, "Not changed".
- **Missing, native `xhigh` on the direct route.** `internal/docs/port-reports/1073-nov26-noon.md:69` records the same gap as open, "Not changed". `open-sse/providers/registry/gemini.js:40` lists only bare `gemini-4-hydrogen` for the direct route. I did not read that route's `thinkingEfforts`, so I rely on the report for this point.
- **Deliberate divergence, carbon bare default (sub-point).** Upstream defaults bare `gemini-4-carbon` to `medium`. Local maps it to `high` (`open-sse/providers/registry/antigravity.js:70`). The local behaviour is asserted at `tests/unit/antigravity-argon-medium-default-2034.test.js:28`, and the difference is listed in `tests/unit/antigravity-current-source-parity.test.js:59`. I did not find a written rationale. Treat as a deliberate divergence to confirm, not as a gap.
- **Missing, OpenAI `output_config.effort` gate.** `open-sse/translator/concerns/thinkingUnified/intent.js:33-40` reads `body.output_config.effort` for every model, with no Gemini 4 check. Same gap as C099.

Implementation unit (later): add a fixed-tier parser for `gemini-4-<family>-<tier>` ids and a bare-family default, applied in `applyThinking` for the direct Gemini, Vertex and Gemini CLI routes only, leaving the Antigravity catalog presets unchanged.

## C094: `7c118e65` (disabled Claude thinking on Gemini tiers)

What upstream changes: a disabled Claude thinking control on a fixed-tier Gemini 4 id yields `low` with thoughts off. Explicit level, budget and effort keep priority over the fixed-tier default.

Local evidence:
- **Present, effort-none and disabled on Gemini 4.** `open-sse/translator/concerns/thinkingUnified/native.js:358-371` maps `none` to `minimal`, clamps it to `low` when the model declares `low`, and sets `includeThoughts` to false for Gemini 4 (`native.js:362-364`, with the comment "OmniRoute #21280"). `open-sse/translator/concerns/thinkingUnified/intent.js:49-51` maps `thinking.type === "disabled"` to `none`.
- **Missing, boolean `thinking: false`.** `intent.js:49-51` matches only object-shaped `thinking` (`t && isObject(t)`). `extractThinking` (`intent.js:30-161`) has no branch for `body.thinking === false`, so the body yields no intent and no `thinkingConfig`. Caveat: I did not trace whether the Claude request translator normalises `thinking: false` before `applyThinking` runs.
- **Missing, priority over `output_config`.** `intent.js:33-40` returns the `output_config.effort` level before any explicit thinking level (`intent.js:101-128`), any budget (`intent.js:49-60`), or any Gemini-config field. Upstream expects an explicit level or a `budget_tokens: 0` sentinel to win over `output_config` (for example, `thinkingLevel: medium` with `thinking.type: disabled` and `output_config.effort: high` gives `medium`). Locally that request gives `high`.
- **Missing, fixed-tier disabled default.** Same gap as C093: no fixed-tier default exists locally to be overridden.

Implementation unit (later): in `extractThinking`, treat `thinking === false` as `none`, and let explicit thinking levels and budgets (including the `0` sentinel) take priority over `output_config.effort` for Gemini 4 models.

## C099: `cb4e3742` (Gemini 3.5 OpenAI effort handling)

What upstream changes: OpenAI-shaped `output_config.effort` is honoured only for Gemini 4 and later (`isGemini4PlusModel`). Gemini 3.5 keeps the earlier reasoning-only behaviour.

Local evidence:
- **Missing, model gate.** `intent.js:33-40` applies `output_config.effort` to every model. Gemini 3.5 rows exist (`open-sse/providers/registry/gemini.js:48`, `gemini-3.5-flash-lite`), so for a 3.5 request carrying `output_config.effort: high` the local path yields `high`. Upstream expects `minimal`.
- **Predicate gap.** `open-sse/providers/capabilities.js:1709-1712` (`isGemini4Model`) matches only the `gemini-4` major. Upstream uses a 4-and-later predicate, so Gemini 5 and later would not be covered locally.
- No decision on this behaviour was found in the port reports I searched (`git grep` over `internal/docs` for `3.5` with `output_config`/`effort`). It is therefore not recorded as a deliberate divergence.

Implementation unit (later): gate the OpenAI-body `output_config.effort` read in `extractThinking` on a Gemini 4-and-later predicate, leaving Gemini 3.5 on `reasoning_effort`, and add that predicate beside `isGemini4Model`.

## Concerns and unreviewed items

- **Citation to check.** `internal/docs/port-reports/omni-review-catalog.md:97` says #21280 is "Already ported in DurinDoor commit `a24152ee1`". That commit exists, but its subject is a sync commit and `git show --stat` shows no change to `native.js`. The `#21280` hide-thoughts line at `native.js:362-364` was introduced by `aa5611cee` (refactor, #2879). Not edited here, because that file is outside this order's write list.
- **Not read.** The merge row C172 (`7167c644`); the changelog row C105; the PR-level evidence in `1073-nov26-noon.md:51` (read only as cited by the ledger); the upstream changelog fragment; the full local Gemini test files. Nothing in this review depends on them.
- **Not run.** No tests or builds were run in this worker, per the order. Every disposition above rests on reading the cited lines.
