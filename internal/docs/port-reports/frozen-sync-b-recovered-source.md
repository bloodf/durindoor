# Frozen sync B recovered source qualification

## Scope and method

This report qualifies only the five frozen base/head pairs requested in the sync B contract. For each pair, I fetched the immutable `github.com/decolua/9router/compare/BASE...HEAD.diff` URL. I did not enumerate open PRs or read changing branch refs. The source files are retained outside the repository under `/tmp/frozen-sync-b/` for this run; this report records byte count, SHA-256 and changed-file count so the exact fetched bytes can be identified without copying whole diffs into the repository.

“Implemented” below means the local code and literal fixture assertions witness the named contract. “Gap” means a frozen primary contract is absent or materially different in the inspected integrated tree. Fixture presence or source identity alone is not runtime evidence. Prior credits remain intact as cited in `frozen-sync-qualification-b.md`.

## Immutable source retrieval

All five fetches succeeded with HTTP response bodies. Counts are `diff --git` file entries; hashes cover the exact downloaded response bytes.

| Row | Exact frozen source | Bytes | SHA-256 | Files |
|---|---|---:|---|---:|
| #5206 | [base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`…head `a78f3f454aab5a99eb025aa8819dc3c13284a1f5`](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...a78f3f454aab5a99eb025aa8819dc3c13284a1f5.diff) | 9,998 | `f93db47fc78ec966d3cf333db80f0d3e688cad5a7d10a0044ae04a0acbda0370` | 5 |
| #5124 | [base `5ae63d22847e07042e235b40e1d926b65e509013`…head `b1a9ba544c3d7bbb4848b4b2d3b5724455baa046`](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...b1a9ba544c3d7bbb4848b4b2d3b5724455baa046.diff) | 15,466 | `1bb26496d3149de7fc9559c03178bbed91f6a6151757dd114f84dec6b28c850e` | 3 |
| #5096 | [base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`…head `eb851bb218b25bd9d0faa18ea3d13a9528f294c4`](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...eb851bb218b25bd9d0faa18ea3d13a9528f294c4.diff) | 31,159 | `c1a419e92ca524f4566db98852c0b4573c04b5f3b7f9dbc0d0edf672174ae41f` | 8 |
| #4960 | [base `87a74e1bda3677193c6f71a7e2100c90311f0689`…head `868f9140d32d45bdb0f17ad462a0c2d93857aaa4`](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...868f9140d32d45bdb0f17ad462a0c2d93857aaa4.diff) | 153,635 | `cee2723376a9b65960c736aa7ae8704c403c7a937db010ff334b4174a55ef6b7` | 41 |
| offline #4850 | [base `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8`…head `dac5e9a38d35b5b1e569637d7e16134f5a2239c7`](https://github.com/decolua/9router/compare/ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8...dac5e9a38d35b5b1e569637d7e16134f5a2239c7.diff) | 19,280 | `fe9b6bccf7c075bfc9fe838894d3182271755ba4e90fbb2e180e2befcd770ddf` | 6 |

No source-access failure occurred. The hashes are not claims that the local implementation passed the source tests.

## Row qualifications

### #5206 — per-combo Smart Router instructions

**Frozen primary contract.** `src/sse/services/systemoneRouter.js` accepts optional `smartInstructions`; a nonblank string is trimmed and used as the route question's `instructions`, while absent, blank or invalid values retain the existing default. `tests/unit/smart-router-instructions.test.js` makes the literal assertions: custom multiline text is passed exactly after trimming; undefined, empty, whitespace, null, number and object values use the default; sequential combo calls do not leak instructions; and a custom instruction cannot route outside the configured candidate set. The diff also adds `SmartPolicyModal` editing and passes the saved value through dashboard combo strategy configuration into both chat dispatch paths.

**Classification: actual gap.** Current-tree search found no `smartInstructions` implementation or corresponding test in `src/`, `open-sse/` or `tests/unit/`. Existing `comboPrompts` propagation recorded in the previous report is a separate prompt path and does not witness this routing-question contract. Smallest code slice is combo strategy persistence/editor plus forwarding into `resolveSmartChoice`, with the blank/default and candidate-restriction semantics above. Prior credits elsewhere are unaffected.

### #5124 — per-limit capability provenance

**Frozen primary contract.** The source adds `getCapabilitiesWithSource(provider, model)` and tracks `contextWindow` and `maxOutput` independently. Literal source tests in `tests/unit/models-limit-provenance.test.js` distinguish `pattern:*step-*` from `default`, identify a synced catalog overlay per limit even when only one numeric value changes, identify custom persisted limits after route override, resolve provider aliases before reporting provider override provenance, preserve provider override precedence over catalog, and reject invalid catalog limits. The `/api/models` response exposes `capsSource` as a per-limit map; for example context can be `pattern:*step-*` while output is `catalog:opencode/step-5-provenance-test`, or a custom value can be `custom:custom-test/step-5-provenance-test`.

**Classification: actual gap.** Current `open-sse/providers/capabilities.js` has `getCapabilitiesForModel` and aggregate `source`, not a per-limit source map. Current `src/app/api/models/route.js` publishes caps and no `capsSource`. The existing API therefore cannot express mixed context/output provenance required by the frozen public contract. Smallest slice: per-field attribution in the capability resolver and propagation through the `/api/models` row after custom limits are applied. Existing aggregate metadata source fields do not meet the literal per-limit shape. Prior classification remains unresolved until this exact contract was recovered; it is now a scoped implementation gap.

### #5096 — measured-speed `fastest` combo routing

**Frozen primary contract.** `open-sse/services/modelSpeed.js` records token/second measurements separately for `stream` and `json`: streamed output timing starts at first token (total minus TTFT), JSON uses full latency. It rejects replies shorter than 20 tokens, smooths measurements, expires speed after ten minutes, tracks recent probe attempts, and exposes `recordModelSpeed`, `getModelSpeed`, `getSpeedMode` and reset helpers. The three chat response handlers record measurements. `open-sse/services/combo.js` adds `fastest` ranking with measured, probed, probe and unresolved tiers, preserves combo order for close speeds, reserves only the first unmeasured model's probe, never drops fallback candidates, and retries on eligible failure. `tests/unit/combo-fastest.test.js` directly asserts stream/JSON separation, short-reply rejection, smoothing/freshness, close-speed order, unmeasured probing, concurrent probe reservation, and fallback after a fast candidate returns 429.

**Classification: actual gap.** Current tree has neither `rankModelsBySpeed` nor `modelSpeed.js`, and combo strategy search found no `fastest` route. Existing `combo-smart-scoring.test.js` covers error penalties, not measured speed. Smallest slice is speed state/recording at the response handlers plus `fastest` ranking and its literal eligibility/fallback rules. No live benchmark is part of this frozen offline contract and none was run. Prior report's unknown measurement-policy questions are answered by the source for the specific defaults above.

### #4960 — models.dev import, persistence and model controls

**Frozen primary contract.** The 41-file diff adds models.dev catalog normalization/provider mapping; models.dev fetch/cache/list/refresh/import API routes; bulk custom-model import; capability persistence; derived `/models` endpoints; `/api/models`, `/api/v1/models` and provider-model response metadata; dashboard model browse/edit and provider import flows. Literal tests include `models-dev-normalize.test.js` (limits, pricing, modality mapping, explicit tool-call and invalid-entry behavior), `models-dev-provider-map.test.js` (candidate mappings, exact and normalized matches), `providers-models-derive.test.js` (endpoint derivation and fetch fallback), `api-models-caps-merge.test.js`, `model-caps-persistence.test.js` (persisted round trip), `model-caps-route-validation.test.js`, `models-custom-bulk.test.js`, and `v1-models-caps-overrides.test.js`. The target contract includes importing selected models and retaining their caps/pricing through persistence and subsequent API reads; it is not merely having a shared metadata cache.

**Classification: partial equivalent with actual import/persistence gap.** Local `src/lib/modelAutoSync/sharedMetadata.js` fetches and normalizes shared models.dev enrichment, and `tests/unit/shared-model-metadata.test.js` witnesses that cache path. Local custom model persistence exists in `src/lib/db/repos/aliasRepo.js`, but the inspected route tree has no `/api/models-dev/import`, `/api/models-dev/refresh`, or `/api/models-dev` catalog endpoints; there is no selected-catalog import path joining normalized models.dev caps/pricing to custom model persistence and read-back. Existing fixture `shared-model-metadata.test.js` checks cached metadata, not this import contract. Prior sync-b credited the shared metadata path and explicitly did not claim import equivalence; that credit is preserved. Smallest gap is selected model mapping into persisted custom model/caps/pricing data, followed by the frozen round-trip response shape. UI differences are not independently classified here as gaps absent an agreed local product surface.

### offline #4850 — nested combo route attribution

**Frozen primary contract.** New `ROUTE_ATTRIBUTION` names the literal headers and bounds; `routeAttribution.js` sanitizes tokens, preserves response bodies/status while adding headers, exposes the attribution headers through CORS, annotates direct model responses, and composes nested combo paths and attempted models. `tests/unit/combo-route-attribution.test.js` asserts direct stream is not pulled while wrapping, exact `x-model` / `x-9router-*` values, no credential or connection identifiers, CORS exposure, fallback counts and attempts, nested path `outer-combo,inner-combo,provider/model-b`, and failed combo values. Combo and compact routing both annotate returned responses; direct dispatch annotates the resolved provider/model.

**Classification: actual gap.** Current `open-sse/services/` and `src/sse/handlers/chat.js` have no `routeAttribution` integration or corresponding headers; bounded search found no attribution module or fixture. This is consistent with prior unresolved offline proof, but recovered source now establishes the literal primary contract. Smallest slice is response annotation at direct, combo and compact return points plus nested-path/fallback accumulation and CORS exposure. Existing fixtures for unrelated route metadata cannot establish this contract. No network/account evidence is needed.

## Preserved prior findings

This source recovery adds no claim against the already credited #5354/#5279/#5241 subports in `frozen-sync-qualification-b.md`. In particular, the Codex compact retry, image/history, caller include, Qwen/Gemini/tunnel and reasoning-partition credits remain as previously recorded. The new #5206 source contract concerns Smart Router instructions; it neither removes nor expands those credits. The report adds no source-wide waiver and no runtime PASS.
