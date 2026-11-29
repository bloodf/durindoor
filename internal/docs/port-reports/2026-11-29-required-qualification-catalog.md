# Required qualification catalog for seven frozen 9router rows

Scope: `#5436`, `#5354`, `#5279`, `#5241`, `#5124`, `#4960`, `#4989` only. This report reconciles those seven still-open frozen qualification rows against integrated local code. It does not port or redo credited work, it does not open implementation requests, and it does not widen into any other row of the 72. The review lane keeps the merge lock.

## Scope and authority

Local product baseline `26f1b6b750d95770b4bad80f07431fa8d9fdc583`. The delta from `907abff52f635f50582d2240a25716a219bea8c7` to that baseline is documentation only: `internal/docs/port-reports/2026-11-29-required-code-head-status.md`, `internal/docs/port-reports/2026-11-29-required-proof-head-status.md` and `internal/docs/port-reports/2026-11-29-shutdown-5131-proof.md`. The baseline is an ancestor of local integration HEAD `aea0e1c2e1`. Every newer disposition cited below was verified with `git merge-base --is-ancestor <commit> HEAD` and is an ancestor of that HEAD.

No upstream fetch, PR files API call, issue, pull request, live provider call, browser action, service action, push or merge happened in this report. The frozen source content was never re-read from a newer head. Because no PR files API was used, its precondition (current base and head matching the stored pins exactly) never arose and is not claimed as satisfied.

Prior dispositions are evidence. Nothing recorded by an earlier worker was discarded; where an earlier row is stale, the stale row is named and the superseding local work is named with it.

## Authority, freeze and stored pins

Freeze membership and the 72-row matrix are in [2026-11-28-frozen-release-blockers.md](2026-11-28-frozen-release-blockers.md). Owner freeze `2026-11-27T23:49:25.752045+00:00`, 9router master `5ae63d22847e07042e235b40e1d926b65e509013`.

The stored census [2026-11-28-live-upstream-census.json](2026-11-28-live-upstream-census.json) was generated `2026-11-28T10:58:30.393823+00:00` and records 9router `freeze_pr_delta` counts of 1,374 `same_frozen_head`, 1 `new_since_freeze` and 1 `changed_since_freeze`. The census stores those buckets as counts only, not as per-PR head objects, so the exact per-PR base and head pins below are recovered from the E12, E13 and E14 report sections and from the two frozen sync qualification reports, which agree with each other on every one of the seven rows.

| ID | Frozen base | Frozen head | Changed paths | Source section |
| --- | --- | --- | ---: | --- |
| #5436 | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | `f475fe71babbbf10eccc1278b34e927c390ebb12` | 2 | [E12](nov28-9router-existing-evidence-03.md) |
| #5354 | `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | `638d6fb4e014319723798524115867456ddb5b62` | 30 | [E12](nov28-9router-existing-evidence-03.md) |
| #5279 | `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | `29c4faf46850fd0d5b0ca58595396710d75fb8b1` | 15 | [E12](nov28-9router-existing-evidence-03.md) |
| #5241 | `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | `26958f5372b5a3c32eb863152d5f788d91b879ed` | 4 | [E13](nov28-9router-existing-evidence-04.md) |
| #5124 | `5ae63d22847e07042e235b40e1d926b65e509013` | `b1a9ba544c3d7bbb4848b4b2d3b5724455baa046` | 3 | [E13](nov28-9router-existing-evidence-04.md) |
| #4960 | `87a74e1bda3677193c6f71a7e2100c90311f0689` | `868f9140d32d45bdb0f17ad462a0c2d93857aaa4` | 41 | [E14](nov28-9router-existing-evidence-05.md) |
| #4989 | `87a74e1bda3677193c6f71a7e2100c90311f0689` | `91f0e634f82187304c96a12d2c29105a520f4cda` | 14 | [E14](nov28-9router-existing-evidence-05.md) |

Stored immutable-comparison digests already recorded locally: #5241 is 18,870 bytes over 4 paths with raw SHA-256 `47b5277316f107db054fbed8680cfa104fda94b79cbcbc1666ae11413c31d329`; #5124 is 15,466 bytes over 3 paths with raw SHA-256 `1bb26496d3149de7fc9559c03178bbed91f6a6151757dd114f84dec6b28c850e`; #4989 is 34,960 bytes over 14 paths with raw SHA-256 `618ff4700f14c7ce1d2e4a03e1166bfeb1b8221e4a1e1b39434f157f81147721`; #5436 is 2 paths with raw SHA-256 `9ecaeda5a63f2a6a8357d92c9e605dfbc383d5f10695d31f284b75eb6fbe0b4c`. Those recovered files lived in temporary directories that no longer exist on this host, so this report cites the recorded digests and re-verifies the local side against them. The frozen source side of each comparison is not re-proved here.

## Why the 2026-11-28 blocker rows are stale

The blocker matrix was last written at commit `e4ab6a2047` (2026-11-28 13:58). Every one of the seven rows it carries was written before newer local work existed. Commit dates, all ancestors of local HEAD:

| Commit | Date | Subject |
| --- | --- | --- |
| `e4ab6a2047` | 2026-11-28 13:58 | docs: update adjacent gate status for frozen blockers |
| `f6a665b6a2` | 2026-11-28 15:23 | port(upstream): #5124 - expose per-limit capability provenance |
| `89f70487a7b` / `50572c31fc` | 2026-11-28 15:58 | port(upstream): #4960 - normalize models.dev metadata and provider mapping; anti-slop correction |
| `004a5632b9` | 2026-11-28 17:37 | docs: record frozen 5436 dependency graph disposition |
| `85f18f9c59` | 2026-11-28 17:51 | port(upstream): use available Codex CLI default |
| `3437733b44e` / `8e7aa776519` / `be5a2d56af` | 2026-11-28 21:59 | feat(models): persist selected models.dev metadata and wire readback; fix(models): preserve catalog rosters and cache-only metadata reads; qualified import persistence retry record |
| `06666db76a` | 2026-11-28 22:08 | port(upstream): #4989 - preserve canonical client writer display names |

So the blocker rows for #5436, #5354, #5279, #5241, #5124, #4960 and #4989 are all superseded in part. The residual rows below state what the newer work closed and what it did not.

## Disposition summary

| ID | Blocker class | Disposition now | Remaining open facet | Smallest remaining unit | Owner |
| --- | --- | --- | --- | --- | --- |
| #5436 | REQUIRED qualification | Already present with direct evidence, scoped | None inside the two named advisory ranges | Review acceptance of the Decision 17 substitution; no implementation unit | Dependency owner with Full Review #2331 |
| #5354 | REQUIRED qualification | REQUIRED, partially closed | Codex SSE output-commit event set and wire-order classification; OpenAI-Beta and routing-hint header decision | One offline executor fixture for the source event set plus a header decision record | Routing/catalog owner with #2034 Codex owner |
| #5279 | REQUIRED qualification | REQUIRED, partially closed | Same Codex SSE output-commit unit and the same header decision | Counted once with #5354 | Routing/catalog owner with #2034 |
| #5241 | REQUIRED qualification | REQUIRED | Exact upstream collision ordering, registry-declared window policy and identical-second-build assertion | One offline fixture carrying the three upstream source literals | Model metadata/catalog owner with #2705 and #2627, Full Review #2331 |
| #5124 | REQUIRED qualification | Ported with a landed PR | None inside the frozen 3-path set | Combo-aggregate provenance display is a #1300 decision, not a #5124 gap | Full Review #2331, UI #1300 |
| #4960 | REQUIRED qualification | Ported with a landed PR for the backend slice | UI and locale facets of the same frozen head | ModelsCard picker, import, bulk and refresh wiring plus demonstration | Active UI writer under #1300 with #2705 |
| #4989 | REQUIRED qualification | Ported with a landed PR for two writers | Four remaining client writers, three model-API display facets, upstream CLI helper parity | Extend the existing writer fixture to the remaining routes | CLI/catalog owner with root sync |

No row in this report is closed as not applicable, and no absent subsystem was marked not applicable. No live account check is the sole remaining acceptance for any of these rows, so no account waiver is used to close a code or proof gap.

## #5436 dependency graph

Prior credit chain: [frozen-sync-qualification-a.md](frozen-sync-qualification-a.md) recorded the row as residual with the deepmerge and Next subport credited, source ESLint 10 and blanket minimatch 11.0.4 not adopted, and Decision 17 as the deciding fact still to be read. The newer [5436-dependency-graph-disposition.md](5436-dependency-graph-disposition.md) (`004a5632b9`) then accounted for all six frozen facets under Decision 17 and preserved the deepmerge credit. That disposition is retained here and re-verified against the current tree.

Current evidence, re-read in this checkout at the baseline:

- Root `package.json`: `dependencies.next` is `16.4.5`, `devDependencies.eslint` is `^9`, `devDependencies.eslint-config-next` is `16.4.3`. There is no direct `minimatch` dependency, no direct `deepmerge` dependency and no `overrides` or `resolutions` block.
- `pnpm-workspace.yaml` binds the two scoped floors: `@joshwooding/vite-plugin-react-docgen-typescript@0.7.0>glob` to `14.0.3` and `@typescript-eslint/typescript-estree@8.72.1>minimatch` to `11.0.1`.
- `pnpm-lock.yaml` resolves the complete minimatch set `{3.1.5, 11.0.1, 11.0.5}` and the glob set `{7.2.3, 14.0.3}`, and pins `eslint@9.39.5`. `deepmerge@4.3.1` is present with its `puppeteer-extra` dependency edges.
- `cli/pnpm-workspace.yaml` scopes `nodemon@3.1.14>minimatch` to `11.0.1`, and `cli/pnpm-lock.yaml` resolves `minimatch@11.0.1`.
- `git ls-tree -r --name-only HEAD -- gitbook` returns no paths. The actual documentation and demo target is `website/package.json`, which pins `next` `16.4.5`.
- `tests/unit/root-cli-advisories.test.js` is present with real-consumer fixtures. It was not run in this report and supplies no new runtime pass receipt.

Disposition: **already present with direct evidence**, scoped. This is implemented version floors, a deliberate compatible graph substitution and an absent-package exclusion. It is not literal whole-head parity and not a generic vulnerability-free claim. ESLint 10 and blanket minimatch 11.0.4 remain excluded by project decision, not as missing security fixes inferred from major-version difference. The deepmerge advisory is recorded as withdrawn and is not re-asserted as a patched release. The only remaining item is review acceptance of the substitution by the dependency owner and Full Review #2331; that is a review act, not an implementation unit.

## #5354 tunnel, SSE, Qwen window, catalog and Codex lane

Prior credit chain: [1072-model-capability-residuals.md](1072-model-capability-residuals.md) ported the Qwen 3.8 Flash-Next capability row at 262144/131072 and recorded the tiered Gemini floor as provider-scoped, the `qwen-effort` route as already shipped and the field-only SSE credit as already shipped. [1072-tunnel-default-target-port.md](1072-tunnel-default-target-port.md) ported the tunnel default target port. [frozen-sync-qualification-b.md](frozen-sync-qualification-b.md) then identified two shared implementation gaps against the frozen source, the CLI default selection and the Codex SSE output-commit contract, and left the header and catalog decisions open. [5354-5279-codex-cli-default.md](5354-5279-codex-cli-default.md) (`85f18f9c59`) landed the CLI default.

Current evidence:

- CLI default selection is closed. `cli/src/cli/menus/cliTools.js:227` passes `defaultModel: "cx/gpt-6.1-sol"`, and `cli/src/cli/utils/modelSelector.js:119` computes `const availableDefault = allModels.includes(defaultModel) ? defaultModel : "";`. `tests/unit/codex-cli-default-5354.test.js` asserts that Enter accepts an available exact default, that an unavailable default yields `null`, that `0` cancels, that the Droid flow is unchanged, and that the exact call `selectModelFromList("Select Codex Model", "", { excludeCombos: true, defaultModel: "cx/gpt-6.1-sol" })` is made.
- Qwen window credit holds: `tests/unit/model-capability-5354.test.js` asserts `contextWindow` 262144 and `maxOutput` 131072 for the open-weight flash-next SKU.
- Tunnel credit holds: `src/shared/constants/config.js:38` exports `getAppPort()`, consumed by the Cloudflare and Tailscale managers, with `tests/unit/tunnel-local-port-5354.test.js` present.
- Field-only SSE credit holds: `tests/unit/passthrough-sse-field-only-5441.test.js` is present.
- Reasoning summary paragraph boundaries are implemented: `open-sse/translator/concerns/reasoning.js:6` defines `REASONING_PART_SEPARATOR = "\n\n"`, and `tests/unit/port9r-responses-reasoning-parts-4885.test.js` holds the literal expectations.
- **Codex SSE output-commit is still open.** `open-sse/executors/codex.js:92` defines `CODEX_SSE_USER_OUTPUT_EVENTS` with exactly four entries: `response.output_text.delta`, `response.function_call_arguments.delta`, `response.reasoning_text.delta` and `response.reasoning_summary_text.delta`. The frozen source set additionally commits text and function `done` events, custom-tool `delta` and `done`, reasoning-summary `done`, `response.output_item.done` and tool output-item additions. `classifyCodexSseFrame` at `open-sse/executors/codex.js:278` consumes that same four-entry set, and `_peekSseTransientError` at `open-sse/executors/codex.js:982` walks every frame of each batch and classifies only after the batch, so a reasoning or tool output followed by an overload can still be classified for replay instead of being committed.
- Header facets are still undecided. `responses=experimental` has zero matches in `src/` and `open-sse/`. The only `OpenAI-Beta` in the tree is `"OpenAI-Beta": "codex-1"` at `open-sse/services/usage/codex.js:324`, which is a different module from the Codex request executor. `x-codex-routing-hint` has zero matches.
- Catalog-limit rows for this head overlap the #5124 and #5241 rows below and are not separately claimed here.

Disposition: **REQUIRED, partially closed**. Two of the frozen partitions are closed by landed local work with literal fixtures. The Codex SSE output-commit contract and the header decision remain open and are shared with #5279, so they are counted once across both rows.

Smallest remaining unit: one offline Codex executor fixture that replays the source output-commit event set, including a custom-tool `delta`, an `output_item.done` and a reasoning-summary `done` preceding an overload in the same chunk and across chunks, asserting that the output is committed and that no retry classification occurs. No live benchmark is needed. The header decision is a recorded owner decision with #2034, not a code unit.

## #5279 Codex Responses routing and request handling

Prior credit chain: [open-prs-nov25-03-port-1.md](open-prs-nov25-03-port-1.md) and commits `0cfee78bf4`, `ad1d0e24ab` and `3f937b844c` credit native `input_image` prefetch, normalized tool IDs, interrupted and orphan tool and computer history, shipped through #2568. [frozen-sync-qualification-b.md](frozen-sync-qualification-b.md) retained those credits and identified the shared CLI and SSE gaps. [5354-5279-codex-cli-default.md](5354-5279-codex-cli-default.md) landed the shared CLI default.

Current evidence:

- Image and history repairs are present: `codexToolHistory` lives in `open-sse/executors/codex.js`, with `tests/unit/port-5279-codex-image-prefetch.test.js` and `tests/unit/port-5279-codex-tool-history.test.js` present.
- CLI default selection is closed by the shared #5354 port described above.
- Compact retry freezing is present: `tests/unit/codex-compact-chatcore.test.js:149` asserts "keeps the same frozen compact context across OAuth refresh retry", and the executor routes compact requests to `/compact` at `open-sse/executors/codex.js:786`, `:861` and `:868`.
- Structured SSE failure cutoff is present: `open-sse/executors/codex.js:89` defines `CODEX_SSE_FAILURE_EVENTS` as `error`, `failed` and `response.failed`, consumed at `:315` and `:353`.
- Include preservation is present: `open-sse/executors/codex.js:383` lists `include` inside `RESPONSES_API_ALLOWLIST`, and `tests/unit/codex-executor.test.js:305` sends `include: ["reasoning.encrypted_content"]`.
- **The Codex SSE output-commit gap and the header decision remain open**, exactly as recorded for #5354 above.
- **The routing hint is absent.** `routing-hint`, `routingHint` and `routing_hint` have zero matches across `src/`, `open-sse/` and `cli/`.
- Model limits are shared with the #5124 row, now ported, and the #5241 row, still open on collision semantics.

Disposition: **REQUIRED, partially closed**. The image and history repairs keep their credit. The CLI default, compact retry freezing, structured SSE failure cutoff and include preservation are now backed by current production wiring and literal fixtures. The Codex SSE output-commit contract and the OpenAI-Beta and routing-hint header decision remain open and are counted once with #5354.

Smallest remaining unit: the same shared Codex SSE output-commit fixture, plus a recorded header decision with #2034 on whether the fork emits an OpenAI-Beta value and whether it emits any routing-hint header.

## #5241 models.dev limits for every gateway-listed model

Prior credit chain: [9router-freeze-pr-dispositions-0226-0250.md](9router-freeze-pr-dispositions-0226-0250.md) row 28 recorded the row as Unresolved and named `tests/unit/model-catalog-limit-coverage.test.js` as the target. [1073-nov25-pm.md](1073-nov25-pm.md) row 839 recorded it as pending and not evaluated. [frozen-sync-qualification-b.md](frozen-sync-qualification-b.md) recorded it as a partial equivalent with no new implementation gap, and stated the exact upstream fixture literals: nvidia `step-5-preview` at 1048576/1048576, registry-declared `nv-embedqa` output 4096, a colliding openrouter `model-a` at 128000/8192, and an identical second build with the first catalog installed.

Current evidence:

- `src/lib/modelAutoSync/catalog.js` owns the local equivalent: `normalizeSyncedModels` at `:172`, `materializeSyncedModel` at `:215`, `effectiveSyncedModels` at `:324`, `mergeSyncedCatalog` at `:353` and `isSyncDue` at `:419`. `mergeSyncedCatalog` detaches the prior list through `before = effectiveSyncedModels(previous, staticModels) || staticModels.filter(...)` and returns `models: fetched`, so a repeat sync does not self-erase the catalog it is replacing.
- The local literal fixtures cover the matrix E13 named: `tests/unit/model-auto-sync-catalog.test.js:46` drops non-routable models and de-duplicates during normalization, `:269` resolves provider and model aliases only within their canonical provider, `:367` compares a first sync against the registry, `:377` compares later syncs against the previous synced list, `:385` keeps the effective list equal to the synced list plus derived registry variants, and `:395` keeps the previous list on failure. `tests/unit/model-auto-sync-runner.test.js` covers per-provider limits, a timeout that keeps the previous list and one failing provider not stopping the others. `tests/unit/connection-scoped-model-sync.test.js` covers per-connection scoping.
- **The upstream literals are not present locally.** `step-5-preview`, `nv-embedqa` and `model-a` have zero matches in the local auto-sync fixtures. The upstream collision rule, where the last limit-bearing record wins limits and the first record wins modalities, the registry-declared `contextLength` being authoritative while output may be corrected, and the identical-second-build assertion, are not reproduced by any local literal assertion.
- The fork deliberately does not carry the upstream filesystem catalog module. That is an architecture difference, not a missing port, and no upstream catalog is proposed here.

Disposition: **REQUIRED**. The dynamic, alias, duplicate and repeat-sync matrix named in E13 is now covered by literal local fixtures, which is why this row is not a code gap. What remains is equivalence of the upstream collision and declared-window contracts, which no local assertion currently proves. A local design may intentionally preserve a different roster policy; an unrecorded policy guess does not close equivalence.

Smallest remaining unit: one offline fixture file that feeds the three upstream source literals through `normalizeSyncedModels` and `materializeSyncedModel` and asserts the local collision ordering and declared-window policy, plus the identical-second-build assertion, and records the chosen local policy where it deliberately differs. Owner is the model metadata and catalog owner with #2705 and #2627, under Full Review #2331.

## #5124 per-limit capability provenance

Prior credit chain: [9router-freeze-pr-dispositions-0251-0275.md](9router-freeze-pr-dispositions-0251-0275.md) row 31 recorded the exact-head candidate as a port candidate and named the two production paths the pinned diff touches, `open-sse/providers/capabilities.js` and `src/app/api/models/route.js`, plus tests. [1072-nov27-am.md](1072-nov27-am.md) row 16 carries an older merge-only not-applicable record, which E13 correctly treated as historical association evidence. [frozen-sync-qualification-b.md](frozen-sync-qualification-b.md) recorded the missing facts: exact public field names, enums and mixed-limit precedence, with no fabricated public shape proposed.

Current evidence, and the row is now closed for the frozen path set:

- The port landed as `f6a665b6a2` "port(upstream): #5124 - expose per-limit capability provenance", an ancestor of HEAD and of the baseline `26f1b6b750`. [5124-per-limit-capability-provenance.md](5124-per-limit-capability-provenance.md) records the port and its scoped validation.
- `open-sse/providers/capabilities.js:1443` exports `getCapabilitiesWithSource`, which returns `{ caps, capsSource }` and attributes each limit independently with the labels `custom:<provider>/<model>`, `catalog:<provider>/<model>`, `default`, `pattern:*` and `override:codex`.
- `src/app/api/models/route.js:1` imports it and `:48` publishes `capsSource` beside `caps` in the actual model API response.
- `tests/unit/model-limit-provenance-5124.test.js` asserts resolver equality with `getCapabilitiesForModel`, the literal `pattern:*step-*` and `pattern:*step-5*` labels, `default`, `catalog:opencode/<id>`, `override:codex` on the provider-alias path, the unregistered control and the four qualified Argon PDF rows.
- `tests/unit/api-model-limit-provenance-5124.test.js` exercises the real route against persisted `localDb` custom overrides and asserts `{ contextWindow: "pattern:*step-*", maxOutput: "custom:opencode/<id>" }`, then a custom context update with `maxOutput` labelled `default`, then a synced catalog output labelled `catalog:opencode/<id>`.

Disposition: **ported with a landed PR**, scoped to the frozen 3-path set of `open-sse/providers/capabilities.js`, `src/app/api/models/route.js` and the test. Every facet E13 named for comparison, exact entries, aliases, patterns, defaults, provider overrides and synced custom models, is now covered by a literal assertion in a real route response. This is not whole-head parity, and the frozen source does not touch combo aggregation either, so the absence of a combo-aggregate `capsSource` surface is not a removed facet. If a combo-aggregate provenance display is wanted, that is a new display decision for UI #1300 and Full Review #2331, not a #5124 parity gap.

## #4960 models.dev import, persistence and readback

Prior credit chain: [9router-freeze-pr-dispositions-0301-0325.md](9router-freeze-pr-dispositions-0301-0325.md) row 17 and [frozen-sync-qualification-b.md](frozen-sync-qualification-b.md) recorded the missing facts: exact frozen import selection, field precedence and post-import round-trip contract, and required a real DB, API, reload and dashboard path rather than a mocked-storage fixture. [4960-models-dev-normalization.md](4960-models-dev-normalization.md) landed the normalization and provider mapping foundation (`89f70487a7b`, corrected by `50572c31fc`). [4960-models-dev-import-persistence.md](4960-models-dev-import-persistence.md) landed the bounded import, refresh, persistence and readback backend (`3437733b44e`, corrected by `8e7aa776519`).

Current evidence:

- Routes exist: `src/app/api/models-dev/route.js`, `src/app/api/models-dev/refresh/route.js` and `src/app/api/models-dev/import/route.js`.
- The service library exists: `src/lib/modelsDev/index.js` with `normalizeModel` at `:14` and `normalizeProviderModels` at `:66`, plus `src/lib/modelsDev/providerMap.js` and `src/lib/modelsDev/service.js`.
- `src/lib/modelsDev/service.js:12` pins the single public source `https://models.dev/api.json`, `:14` sets `MAX_BYTES` to 16 MiB, `:34` fetches through `proxyAwareFetch` with `redirect: "manual"` and `AbortSignal.timeout(5000)`, `:36` refuses a redirect, a non-200 status or a changed response URL, `:42` reads a bounded response body, `:80` turns a failed forced refresh into 502 and `:104` turns an unmapped source provider into 404.
- `src/app/api/models-dev/import/route.js:7` requires `canAccessManagementApi` and `canManageAccessConfig` before any work, and `:9` rejects any query string.
- Persistence is real and separate per target: `src/lib/db/repos/modelCapabilityOverridesRepo.js:78` to `:90` stores imported capabilities under the `modelsDev` override key, and `src/lib/db/repos/pricingRepo.js:170` to `:172` and `:226` to `:231` keep imported pricing ownership, let manual prices win, and clear imported ownership for explicitly edited fields.
- Fixtures exist: `tests/unit/models-dev-normalization-4960.test.js`, `tests/unit/models-dev-import-api-4960.test.js`, `tests/unit/models-dev-persistence-4960.test.js` and `tests/unit/models-dev-readback-4960.test.js`.
- **The UI facet is still open.** `models-dev` has zero references anywhere in `src/`. `src/app/(dashboard)/dashboard/providers/components/ModelsCard.js` has no catalog picker, no selected-ID set, no import action, no bulk-add action and no refresh action. The "Smallest UI integration" section of the prior report is an instruction to the active UI writer, not implemented work, and the prior report itself says so.

Disposition: **ported with a landed PR for the backend slice**: normalization, provider mapping, bounded fetch, import and refresh API, capability and pricing persistence, and readback. The UI and locale facets of the same 41-file frozen head remain REQUIRED. This is a scoped slice, not whole-head parity. No live catalog, live price or financial claim is made.

Smallest remaining unit: the ModelsCard wiring exactly as the prior report describes, loading `/api/models-dev?provider=` only when the metadata picker opens, holding a selected-ID set, posting `{ provider, ids, targets }` to `/api/models-dev/import`, posting `{ providerAlias, type, ids }` to `/api/models/custom/bulk` as a separate explicit action, posting an empty body to refresh, displaying 400, 401, 404, 413 and 502 errors and retaining UI state after failure, followed by a dashboard demonstration. Owner is the active UI writer under #1300, coordinated with #2705. No second import path may be added.

## #4989 CLI configuration writer display names

Prior credit chain: [9router-freeze-pr-dispositions-0276-0300.md](9router-freeze-pr-dispositions-0276-0300.md) row 31 and [frozen-sync-qualification-a.md](frozen-sync-qualification-a.md) recorded a concrete writer gap, with `src/app/api/cli-tools/openclaw-settings/route.js` writing `model.split("/").pop()` and therefore emitting `claude-opus-5-5` rather than `Claude Opus 5.5`. [4989-cli-writer-display-names.md](4989-cli-writer-display-names.md) (`06666db76a`) landed the bounded writer port.

Current evidence:

- `src/shared/utils/modelDisplayName.js` exports `modelDisplayName` at `:76` and `resolveModelDisplayName` at `:149`.
- The two ported writers call it: `src/app/api/cli-tools/openclaw-settings/route.js:138` and `:211`, `src/app/api/cli-tools/opencode-settings/route.js:139` and `:145`.
- `tests/unit/cli-writer-display-names-4989.test.js` asserts the literal source expectations `Claude Opus 5.5`, `Unknown Model`, `GLM 5.3 Flash` and `Space Bunny Free`, that callable IDs are unchanged, that an independently saved curated name wins, and that unrelated provider entries and OpenCode metadata survive the write.
- **The remaining writers are confirmed raw in this tree:** `src/app/api/cli-tools/copilot-settings/route.js:95` writes `name: id`, `src/app/api/cli-tools/crush-settings/route.js:38` writes `name: modelId`, `src/app/api/cli-tools/droid-settings/route.js:144` writes `displayName: m`, and `src/app/api/cli-tools/pi-settings/route.js:119` writes `merged.name || id`.
- **The remaining model-API display facets are confirmed:** `src/app/api/models/route.js:41` writes `row.name || row.id`, `src/app/api/v1beta/models/route.js:42` and `:43` write `model.name || model.id`, and `src/app/api/v1/models/_shared.js:25` and `:37` carry the `display_name` fallback.
- The upstream CLI path `cli/src/cli/commands/connectTools.js` and its CommonJS helper are not copied. The local CLI selects a callable ID in `cli/src/cli/menus/cliTools.js` and posts it to `/api/cli-tools/${tool}-settings`, which is the path the port covers.

Disposition: **ported with a landed PR for the OpenClaw and OpenCode writer slice**. The four remaining client writers, the three model-API display facets and upstream CLI helper parity remain REQUIRED. This is a bounded writer port, not full #4989 parity.

Smallest remaining unit: extend the existing writer fixture to the four remaining writers and to `/api/models`, `/api/v1beta/models` and `/api/v1/models`, asserting one literal display name per route with unchanged callable IDs, reusing the single existing helper. Owner is the CLI and catalog owner with root sync. No second display-name helper may be added.

## Composite hunk ledger for #5354 and #5279

These two frozen heads are the only composite heads in this report: 30 changed paths for #5354 and 15 for #5279. The partitions below are the ones this report mapped. The unmapped remainder stays explicit; no filename list is treated as a whole-head classification.

| Partition | Head | Mapped state | Evidence |
| --- | --- | --- | --- |
| CLI default selection | #5354, #5279 | Closed | `cli/src/cli/menus/cliTools.js:227`, `cli/src/cli/utils/modelSelector.js:119`, `tests/unit/codex-cli-default-5354.test.js` |
| Qwen capability window | #5354 | Closed by prior port | `tests/unit/model-capability-5354.test.js` |
| Tunnel default target port | #5354 | Closed by prior port | `src/shared/constants/config.js:38`, `tests/unit/tunnel-local-port-5354.test.js` |
| Field-only SSE frames | #5354 | Closed by prior port | `tests/unit/passthrough-sse-field-only-5441.test.js` |
| Reasoning summary parts | #5354 | Implemented | `open-sse/translator/concerns/reasoning.js:6`, `tests/unit/port9r-responses-reasoning-parts-4885.test.js` |
| Native image prefetch and tool history | #5279 | Closed by prior port | `tests/unit/port-5279-codex-image-prefetch.test.js`, `tests/unit/port-5279-codex-tool-history.test.js` |
| Compact retry freezing | #5279 | Implemented | `tests/unit/codex-compact-chatcore.test.js:149` |
| Structured SSE failure cutoff | #5279 | Implemented | `open-sse/executors/codex.js:89`, `:315`, `:353` |
| Include preservation | #5279 | Implemented | `open-sse/executors/codex.js:383`, `tests/unit/codex-executor.test.js:305` |
| Codex SSE output commit | #5354, #5279 | **Open** | `open-sse/executors/codex.js:92`, `:278`, `:982` |
| OpenAI-Beta and routing-hint headers | #5354, #5279 | **Open decision** | `open-sse/services/usage/codex.js:324`; zero matches for `responses=experimental` and for routing hints |
| Upstream models.dev limit collection | #5354 | Deliberately not carried | The fork resolves limits through `open-sse/providers/capabilities.js` and `src/lib/modelAutoSync/`; see the #5124 and #5241 rows |
| Remaining Codex and base executor paths, CLI selection and catalog sync | #5354, #5279 | **Not partitioned here** | Out of this report's scope; the next unmapped partition for the sync coordinator is the Codex request-path headers, after the output-commit unit |

The last row is the next unmapped partition, and it is stated as unmapped rather than classified.

## Open gaps, owners and the smallest verifiable unit

| Slice | Rows | Owner | Smallest verifiable unit |
| --- | --- | --- | --- |
| Codex SSE output commit | #5354, #5279 | Routing and catalog owner with the #2034 Codex owner | One offline executor fixture for the source output-commit event set, including a custom-tool delta, an `output_item.done` and a reasoning-summary done before an overload in one chunk and across chunks, asserting committed output and no retry classification |
| Codex header decision | #5354, #5279 | #2034 with the routing owner | A recorded decision on the OpenAI-Beta value and on whether any routing-hint header is emitted; no code until decided |
| Catalog collision and declared window | #5241 | Model metadata and catalog owner with #2705 and #2627, Full Review #2331 | One offline fixture with the three upstream source literals through `normalizeSyncedModels` and `materializeSyncedModel`, asserting the local collision ordering, the declared-window policy and the identical-second-build result |
| models.dev UI | #4960 | Active UI writer under #1300 with #2705 | ModelsCard picker, import, bulk-add and refresh wiring with 400, 401, 404, 413 and 502 error display, plus a dashboard demonstration |
| Remaining writers and model APIs | #4989 | CLI and catalog owner with root sync | Extend the existing writer fixture to copilot, crush, droid, pi, `/api/models`, `/api/v1beta/models` and `/api/v1/models` |
| Dependency substitution acceptance | #5436 | Dependency owner with Full Review #2331 | Review acceptance of the Decision 17 substitution; no implementation unit |

One owner per slice. Do not assign a second worker to the same files. #2331 stays Full Review and the merge lock, not a second implementer. #1300 stays the UI owner.

## Limits

No product, test, script, manifest, lockfile, service, setting, issue or pull request was changed by this report. No upstream enumeration, head refresh, live provider call, account access, browser action, host signal, deployment, push or merge occurred. No account-waiver closure was applied to any code or proof gap; none of these rows is an account-only row.

The full gate that passed on `907abff52f635f50582d2240a25716a219bea8c7` is historical test evidence for that pin only. It is not a test run in this worker, and no source equivalence is inferred from any test title. The fixture files cited in this report were read, not run; their presence with literal assertions is the evidence, not a fresh pass receipt.

The frozen source side of every comparison comes from the stored pins and digests recorded above and in the E12, E13 and E14 reports. The pinned source content was not re-read here, and no newer upstream head was substituted for a pinned one. The `5436-dependency-graph-disposition.md` two-object diff and the `4989` 14-path diff were recovered in temporary directories that no longer exist on this host; their recorded digests are cited rather than re-computed.

The #5436 result is implemented version floors plus a deliberate graph substitution and an absent-package exclusion. It is not literal whole-head parity and not a generic vulnerability-free claim. The #4960 and #4989 results are bounded slices of their frozen heads, not whole-head closure. The #5124 result covers the frozen 3-path set only.

## Validation

`timeout 295 node scripts/check-docs.mjs` exited 0 with `Documentation integrity checks passed.` The report was staged before the run so the checker's tracked-file inventory includes it, and `git diff --cached --check` exited 0. These checks cover this document only.
