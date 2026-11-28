# November 28: exact 9router existing-evidence reconciliation 01

This report reconciles the 50 assigned objects in proposed units E09 and E10 from census commit [`5c099feccd275f45ffc95de63527f5d239049efc`](https://github.com/bloodf/durindoor/commit/5c099feccd275f45ffc95de63527f5d239049efc). Inputs are its [Markdown report](2026-11-28-live-upstream-census.md), [JSON rows, evidence_catalog and proposed_units](2026-11-28-live-upstream-census.json), and the exact-head reports linked below. No global parity claim is made.

Result: **2 already present (#5806, #5807), 1 not applicable (#5825), 47 explicit residual gaps, 0 newly ported**. Earlier partial ports and declined behavior remain valid for their stated scope. A residual gap means whole-head proof is incomplete; it does not mean all behavior is absent. Candidates are proposals, not new assignments.

Inspection checkout: `4b15bd8ebf366269e51ffb420bf30428da05c48e`. Live `repos/bloodf/durindoor/commits/main` returned `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`, identical to local origin/main during this pass on 2026-11-28. Per-object blob comparisons below distinguish this main pin from the integration checkout. Paths or tests existing on the integration branch alone are not counted as main coverage. Git history establishes file provenance, not an upstream commit-to-PR association unless an exact report says so.

Exact GitHub comparisons were retrieved for all 50 assigned base/head pairs and ancillary #5912. Comparison responses and their bounded source anchors were inspected; no exhaustive per-hunk parity review is claimed. File counts are API-returned counts: #5832 reaches the 300-file ceiling and is incomplete. No claim is based on PR title alone. CodeGraph was attempted first (`sh scripts/codegraph.sh query 'ssrfGuard' --limit 3 --json`) and returned “CodeGraph not initialized”; no index or machine setup was changed. Bounded exact-path reads and filename searches were used instead. Historical execution evidence remains attributed to its original report. Vitest is absent at tests/node_modules/vitest/vitest.mjs; no install, product test run, browser, full suite or live-provider request was performed.

## Ownership and PR-state reconciliation

The live issue states remain [Sign-in #2034](https://github.com/bloodf/durindoor/issues/2034) open, [UI #1300](https://github.com/bloodf/durindoor/issues/1300) closed, and [Full Review #2331](https://github.com/bloodf/durindoor/issues/2331) open. The last-page comment reads matched the census checkpoints: [Sign-in qualification](https://github.com/bloodf/durindoor/issues/2034#issuecomment-7237239768), [UI acceptance](https://github.com/bloodf/durindoor/issues/1300#issuecomment-7081474750), and [bounded Full Review](https://github.com/bloodf/durindoor/issues/2331#issuecomment-7188556293). These records retain provider activation/private recovery ownership, bloodf's UI acceptance and carried backlog, and review findings/fixes. They do not qualify later source heads automatically.

The [#1072 freeze comment](https://github.com/bloodf/durindoor/issues/1072#issuecomment-7230442320) keeps 9router with sync. The [#2696 correction](https://github.com/bloodf/durindoor/issues/1072#issuecomment-7227691269) remains binding: its historical ready notice is not landing proof. The [#1073 ownership correction](https://github.com/bloodf/durindoor/issues/1073#issuecomment-7227691558) retains auth's provider/signature claims, catalog/refresh/TTL/visibility/usage owners, and the review lane's merge lock. No ownership is reassigned here.

A live PR read confirms [#2689](https://github.com/bloodf/durindoor/pull/2689) remains **open, draft**, head `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`, based on main, conflicting and 18 commits behind at observation. It is a recovery candidate, not landed coverage. The census separately records [#2719](https://github.com/bloodf/durindoor/pull/2719)/[#2725](https://github.com/bloodf/durindoor/pull/2725) Bedrock, [#2727](https://github.com/bloodf/durindoor/pull/2727) signatures and [#2738](https://github.com/bloodf/durindoor/pull/2738) dashboard/session-base work; those are snapshot PR states, not refreshed merge claims. Existing Sign-in, UI and Full Review edits are not duplicated.

## Per-object evidence

Each residual retains the prior exact-head wording, then names the bounded next slice. Default residual owner is **durindoor-sync for evidence reconciliation**, with implementation retained by the existing domain owner: Sign-in #2034 for activation/credentials/Antigravity, UI owner for dashboard controls, Full Review for its existing error/routing/security fixes. Tests named upstream are proposed case sources, not local passing suites. The documentation slice is the local behavior contract for that same feature, including intentional differences; no new implementation is authorized by this report.

### #5906 — residual gap

[feat(metrics): per-key spend-limit usage gauge and refusal counter](https://github.com/decolua/9router/pull/5906). Exact source head `409f7623346382a3d544d0f32bf559d409e7a3fe`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...409f7623346382a3d544d0f32bf559d409e7a3fe).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0001-0025.md, line 9](9router-freeze-pr-dispositions-0001-0025.md). [Lane E, row E1](1072-nov27-e.md#final-dispositions) and [post-2690 row parity-spend-observability-review](1072-1073-post-2690-dispositions.md) exclude spend budgets, price presentation and metrics by lane. That is not a whole-PR disposition under this freeze. The 56-file pinned comparison adds UTC day/month spend enforcement with a spend cache, pricing eligibility and overrides, API-key DB schema/repositories and API controls, endpoint/provider price UI, OpenTelemetry counters and gauge, metrics authentication/export configuration and startup hooks, dependencies, screenshots and tests. Local `src/sse/services/apiKeyPolicy.js` already enforces windowed budgets and lifetime costs, but equivalence of pricing eligibility, resets, refusal formats and metrics is unproved. Root target: compare `src/sse/services/keySpendLimit.js` with local policy and limit services, then independently plan DB/API/UI/pricing/observability behavior. Test targets: upstream key-spend-limit, key-limit-api/db/view/metrics, key-pricing, pricing-resolve/source and otel-metrics-config/recording suites. No performance exclusion or zero-gap claim is reused. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...409f7623346382a3d544d0f32bf559d409e7a3fe).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/sse/services/apiKeyPolicy.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/sse/services/apiKeyPolicy.js): same tracked blob on main and inspection checkout; main blob `434f240840508f158f2c2e0a8d2dc523dd2d5062`, checkout blob `434f240840508f158f2c2e0a8d2dc523dd2d5062`; [last path commit `35e36ce321097f4c7c41ac45759b8adf4aa35a92`](https://github.com/bloodf/durindoor/commit/35e36ce321097f4c7c41ac45759b8adf4aa35a92).

Exact comparison: 56 API-returned paths. Bounded source anchors: [`open-sse/config/pricingSources.js`](https://github.com/decolua/9router/blob/409f7623346382a3d544d0f32bf559d409e7a3fe/open-sse/config/pricingSources.js) (+11/−0), [`open-sse/config/runtimeConfig.js`](https://github.com/decolua/9router/blob/409f7623346382a3d544d0f32bf559d409e7a3fe/open-sse/config/runtimeConfig.js) (+2/−1), [`open-sse/handlers/chatCore.js`](https://github.com/decolua/9router/blob/409f7623346382a3d544d0f32bf559d409e7a3fe/open-sse/handlers/chatCore.js) (+3/−0). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/key-limit-api.test.js`, `tests/unit/key-limit-db.test.js`, `tests/unit/key-limit-metrics.test.js`, `tests/unit/key-limit-view.test.js`, `tests/unit/key-limit.test.js`, `tests/unit/key-pricing.test.js`, `tests/unit/key-spend-limit.test.js`, `tests/unit/otel-metrics-config.test.js`, `tests/unit/otel-metrics-recording.test.js`, `tests/unit/price-chip-view.test.js`, `tests/unit/pricing-resolve.test.js`, `tests/unit/pricing-source.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5901 — residual gap

[fix(azure): route requests to configured deployment pools](https://github.com/decolua/9router/pull/5901). Exact source head `f4e2d490fc31739eb3c163538f78ed93b835f182`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...f4e2d490fc31739eb3c163538f78ed93b835f182).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0001-0025.md, line 13](9router-freeze-pr-dispositions-0001-0025.md). [Batch d, row 3](1072-nov27-d.md) records the backend deployment-pool port and `tests/unit/port9r-azure-deployment-pool-5901.test.js`, but explicitly omits the modal UI. The eight-file pinned comparison also adds `AzureDeploymentPoolFields.js`, add-key pool serialization, edit initialization/save, and empty-pool validation. Local `src/shared/components/EditConnectionModal.js` has no `deploymentMode` control and the shared upstream fields component is absent. The candidate is the remaining add/edit experience, not another routing port. Targets: local Azure add-key form and EditConnectionModal, with save/reopen, fixed/pool switching, comma deduplication and empty-pool tests. Existing backend coverage remains reusable; UI parity is unproved. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...f4e2d490fc31739eb3c163538f78ed93b835f182).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [tests/unit/port9r-azure-deployment-pool-5901.test.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/tests/unit/port9r-azure-deployment-pool-5901.test.js): same tracked blob on main and inspection checkout; main blob `28cdab137d1b855faaa628c062f4a1e128fc0572`, checkout blob `28cdab137d1b855faaa628c062f4a1e128fc0572`; [last path commit `c8abb4724b511577186de72e4747770b0745098c`](https://github.com/bloodf/durindoor/commit/c8abb4724b511577186de72e4747770b0745098c).

Exact comparison: 8 API-returned paths. Bounded source anchors: [`open-sse/executors/azure.js`](https://github.com/decolua/9router/blob/f4e2d490fc31739eb3c163538f78ed93b835f182/open-sse/executors/azure.js) (+3/−2), [`open-sse/providers/azureDeployment.js`](https://github.com/decolua/9router/blob/f4e2d490fc31739eb3c163538f78ed93b835f182/open-sse/providers/azureDeployment.js) (+9/−0), [`src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js`](https://github.com/decolua/9router/blob/f4e2d490fc31739eb3c163538f78ed93b835f182/src/app/%28dashboard%29/dashboard/providers/%5Bid%5D/AddApiKeyModal.js) (+9/−1). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/azure-deployment-pool.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5896 — residual gap

[fix(headroom): use pipx Python and retain extras install logs](https://github.com/decolua/9router/pull/5896). Exact source head `aff7f53670f8e1f7b12e476982e034662a585a96`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...aff7f53670f8e1f7b12e476982e034662a585a96).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0001-0025.md, line 18](9router-freeze-pr-dispositions-0001-0025.md). [Batch c, row 3](1072-nov27-c.md) records managed-venv and execFileSync alternatives to pipx probing, but excludes the Token Saver behavior. The four-file comparison resolves the Headroom executable symlink before finding adjacent Python, invokes Python safely, and retains the final extras install/uninstall log while ignoring stale poll responses. Local `src/lib/headroom/detect.js` and `pythonEnv.js` use a managed venv; the local Token Saver is `TokenSaverClient.jsx`, so a missing upstream .js filename proves nothing. Root target: establish whether pipx installs are supported and compare local extras polling/final-log behavior. Tests: symlinked executable with spaces, install/uninstall success/failure, stale response after final refresh or unmount. The two upstream Headroom test files belong to this same unresolved scope. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...aff7f53670f8e1f7b12e476982e034662a585a96).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/lib/headroom/detect.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/lib/headroom/detect.js): same tracked blob on main and inspection checkout; main blob `567fa93bf7eb34fed8d744c5563bff55e2ed0d01`, checkout blob `567fa93bf7eb34fed8d744c5563bff55e2ed0d01`; [last path commit `535ab94158fca7c577246514dfe1f9269d0d3518`](https://github.com/bloodf/durindoor/commit/535ab94158fca7c577246514dfe1f9269d0d3518).

Exact comparison: 4 API-returned paths. Bounded source anchors: [`src/app/(dashboard)/dashboard/token-saver/TokenSaverClient.js`](https://github.com/decolua/9router/blob/aff7f53670f8e1f7b12e476982e034662a585a96/src/app/%28dashboard%29/dashboard/token-saver/TokenSaverClient.js) (+29/−16), [`src/lib/headroom/detect.js`](https://github.com/decolua/9router/blob/aff7f53670f8e1f7b12e476982e034662a585a96/src/lib/headroom/detect.js) (+6/−2). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/headroom-detect.test.js`, `tests/unit/headroom-pipx.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5895 — residual gap

[fix(models): publish limits for custom catalog gateways](https://github.com/decolua/9router/pull/5895). Exact source head `75af2797f43e094b8643c21a2ae0f57547576e81`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...75af2797f43e094b8643c21a2ae0f57547576e81).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0001-0025.md, line 19](9router-freeze-pr-dispositions-0001-0025.md). [Batch c, row 2](1072-nov27-c.md) records GLM hyphen normalization and `tests/unit/port9r-5895-hyphenated-glm-limits.test.js`. The six-file comparison additionally increments catalog schema version to 3, indexes limits for non-registry models.dev gateways, selects the compatible connection public alias for catalog lookup, and tests provider scope and combo context. Absence of upstream catalogOverride.js and modelCatalog/sync.js does not justify excluding those behaviors. Root target: local `src/shared/models/modelListCore.js` and model metadata loaders. Test a custom gateway alias with provider-specific limits, two gateways sharing an ID, combo context publication and stale persisted catalog data. GLM behavior is closed; the catalog pipeline adaptation remains unproved. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...75af2797f43e094b8643c21a2ae0f57547576e81).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [tests/unit/port9r-5895-hyphenated-glm-limits.test.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/tests/unit/port9r-5895-hyphenated-glm-limits.test.js): same tracked blob on main and inspection checkout; main blob `a5deb5a562201ed1c2d41a7bb1395263ca1554f0`, checkout blob `a5deb5a562201ed1c2d41a7bb1395263ca1554f0`; [last path commit `9e6174f1dde441caf4fd0c071082f6ad89d8bed4`](https://github.com/bloodf/durindoor/commit/9e6174f1dde441caf4fd0c071082f6ad89d8bed4).

Exact comparison: 6 API-returned paths. Bounded source anchors: [`open-sse/providers/capabilities.js`](https://github.com/decolua/9router/blob/75af2797f43e094b8643c21a2ae0f57547576e81/open-sse/providers/capabilities.js) (+7/−6), [`open-sse/providers/catalogOverride.js`](https://github.com/decolua/9router/blob/75af2797f43e094b8643c21a2ae0f57547576e81/open-sse/providers/catalogOverride.js) (+2/−4), [`src/app/api/v1/models/route.js`](https://github.com/decolua/9router/blob/75af2797f43e094b8643c21a2ae0f57547576e81/src/app/api/v1/models/route.js) (+3/−2). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/model-catalog-scope.test.js`, `tests/unit/v1-models-combo-context.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5891 — residual gap

[fix(i18n): persist dashboard language in browser](https://github.com/decolua/9router/pull/5891). Exact source head `5996db2122ff6bce5ec9dd11262dbe91893f50d0`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...5996db2122ff6bce5ec9dd11262dbe91893f50d0).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0001-0025.md, line 21](9router-freeze-pr-dispositions-0001-0025.md). [Batch b, row 4](1072-nov27-b.md) excludes dashboard locale persistence only by lane. The six-file comparison reads supported localStorage preference before a safely decoded cookie, checks locale POST success before saving, and shares preference logic across runtime, header, switcher and profile. Local runtime.js and LanguageSwitcher.js still read LOCALE_COOKIE directly. Targets: `src/i18n/runtime.js`, a shared preference helper, both controls and profile initialization. Test targets: localStorage precedence, blocked storage, malformed cookie, failed POST, reload and hydration. The upstream locale-preference suite supplies the cases; no browser proof is claimed. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...5996db2122ff6bce5ec9dd11262dbe91893f50d0).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/i18n/runtime.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/i18n/runtime.js): same tracked blob on main and inspection checkout; main blob `f535adfd7ca5a80d9ee3bf9bc5e5088bba284a84`, checkout blob `f535adfd7ca5a80d9ee3bf9bc5e5088bba284a84`; [last path commit `24f3b25ea25f6e0ec8dc55c379d1add73c887add`](https://github.com/bloodf/durindoor/commit/24f3b25ea25f6e0ec8dc55c379d1add73c887add).

Exact comparison: 6 API-returned paths. Bounded source anchors: [`src/app/(dashboard)/dashboard/profile/page.js`](https://github.com/decolua/9router/blob/5996db2122ff6bce5ec9dd11262dbe91893f50d0/src/app/%28dashboard%29/dashboard/profile/page.js) (+5/−11), [`src/i18n/preference.js`](https://github.com/decolua/9router/blob/5996db2122ff6bce5ec9dd11262dbe91893f50d0/src/i18n/preference.js) (+38/−0), [`src/i18n/runtime.js`](https://github.com/decolua/9router/blob/5996db2122ff6bce5ec9dd11262dbe91893f50d0/src/i18n/runtime.js) (+4/−13). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/locale-preference.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5887 — residual gap

[feat(web): support authenticated Keenable search and fetch](https://github.com/decolua/9router/pull/5887). Exact source head `9117f9e12c020cc502c797daefbe4566093d2df9`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...9117f9e12c020cc502c797daefbe4566093d2df9).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0001-0025.md, line 25](9router-freeze-pr-dispositions-0001-0025.md). [Batch b, row 5](1072-nov27-b.md) justifies keeping the deliberate #5604 keyless Keenable integration instead of replacing it with an API-key-only provider. That resolves the competing auth design, not every hunk. The 12-file comparison also adds search/fetch request and response handling, redirect refusal, provider test/validation changes, skill instructions, registry generation, alias baseline data and tests. In particular `src/app/api/providers/validate/route.js` adds generic `cfg.validateMethod || cfg.method` selection, which may affect other providers. Root targets: compare that generic method behavior with local providerProbe.js and compare keyless search/fetch error and redirect handling. Tests: GET validation overriding POST transport, upstream 3xx refusal, malformed fetch result and search domain/offset restrictions. Registry, skills and baseline changes are supporting artifacts, not authorization to modify local baselines. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...9117f9e12c020cc502c797daefbe4566093d2df9).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/app/api/providers/validate/route.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/app/api/providers/validate/route.js): same tracked blob on main and inspection checkout; main blob `fe1e02b7593a4094b6b2ee4fe1e99d4d3392e12e`, checkout blob `fe1e02b7593a4094b6b2ee4fe1e99d4d3392e12e`; [last path commit `f14f877ec13d6a9c58ed5a7d8f665526f748e76e`](https://github.com/bloodf/durindoor/commit/f14f877ec13d6a9c58ed5a7d8f665526f748e76e).

Exact comparison: 12 API-returned paths. Bounded source anchors: [`open-sse/handlers/fetch/index.js`](https://github.com/decolua/9router/blob/9117f9e12c020cc502c797daefbe4566093d2df9/open-sse/handlers/fetch/index.js) (+39/−0), [`open-sse/handlers/search/callers.js`](https://github.com/decolua/9router/blob/9117f9e12c020cc502c797daefbe4566093d2df9/open-sse/handlers/search/callers.js) (+22/−0), [`open-sse/handlers/search/index.js`](https://github.com/decolua/9router/blob/9117f9e12c020cc502c797daefbe4566093d2df9/open-sse/handlers/search/index.js) (+5/−1). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/keenable-web-provider.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5884 — residual gap

[feat(translator): configurable Claude prompt-cache TTL](https://github.com/decolua/9router/pull/5884). Exact source head `d363dd0365d6ba523d97dead76180e5127d05cbb`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...d363dd0365d6ba523d97dead76180e5127d05cbb).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0001-0025.md, line 27](9router-freeze-pr-dispositions-0001-0025.md). [Batch b, row 7](1072-nov27-b.md) and [post-2690 parity-cache-ttl row](1072-1073-post-2690-dispositions.md) are superseded for backend status by [backend report, Limits and upstream differences](claude-cache-ttl-backend-nov27.md#limits-and-upstream-differences). Commit `59c4cfb6b84bc8cc30fc68948cb1cef1c654233c` implements TTL environment/setting parsing, persisted-setting precedence, dispatch/translator plumbing and native passthrough with focused tests. The 12-file comparison also contains dashboard controls, endpoint choices, settings defaults, README/env documentation, translator signatures and a transport test adjustment. The dashboard control remains explicitly pending. Root target: local TokenSaverClient.jsx plus its endpoint choices, with save/reload and environment-vs-persisted-setting tests. The [anchor scope report, disposition and helper provenance](parity-claude-cache-anchor-scope.md) justifies preserving local default anchors and caller-marker handling: speculative final-user-turn injection predates #5884 and is deliberately rejected. Its six-file, 85-test verification is reusable; the helper name is not itself a missing feature. The remaining #5884 candidate is the dashboard control and its documentation, not automatic final-tool-result injection. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...d363dd0365d6ba523d97dead76180e5127d05cbb).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [.env.example](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/.env.example): differs between main and inspection checkout; main blob `ade8949d92d21980007b94720bae4e1d3f2a2bfb`, checkout blob `35ac176f82caed439f36d2a024316c552a75e176`; [last path commit `59c4cfb6b84bc8cc30fc68948cb1cef1c654233c`](https://github.com/bloodf/durindoor/commit/59c4cfb6b84bc8cc30fc68948cb1cef1c654233c).

Exact comparison: 12 API-returned paths. Bounded source anchors: [`open-sse/config/runtimeConfig.js`](https://github.com/decolua/9router/blob/d363dd0365d6ba523d97dead76180e5127d05cbb/open-sse/config/runtimeConfig.js) (+12/−0), [`open-sse/handlers/chatCore.js`](https://github.com/decolua/9router/blob/d363dd0365d6ba523d97dead76180e5127d05cbb/open-sse/handlers/chatCore.js) (+3/−3), [`open-sse/translator/formats/claude.js`](https://github.com/decolua/9router/blob/d363dd0365d6ba523d97dead76180e5127d05cbb/open-sse/translator/formats/claude.js) (+39/−27). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/claude-cache-ttl.test.js`, `tests/unit/minimax-transport-target-format.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5882 — residual gap

[Add AI/ML API provider and optional MCP catalog entry](https://github.com/decolua/9router/pull/5882). Exact source head `dd67a0af2d579f9ed860eecba007c2598ae8fedb`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...dd67a0af2d579f9ed860eecba007c2598ae8fedb).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0001-0025.md, line 28](9router-freeze-pr-dispositions-0001-0025.md). [Evening final rows](1072-nov26-eve-port.md), #5882 key validation, TLS, and Toolbox/model/Cowork rows, close only key validation and the curve mismatch: local proxyFetch.js does not pin X25519, so P-256 is already available. The 20-file comparison also adds fixed-host HTTPS transport and redirect refusal, Toolbox search/fetch and result/error normalization, static and live chat-only models, Cowork catalog merge/dedup and permission lists, skill descriptions, provider image, generated registry/snapshots and tests. The earlier new-feature exclusion is not applicable to this whole-PR freeze. Root targets: registry/aimlapi.js, provider model resolver, search/fetch handlers and cowork-mcp-registry route. Tests: key rejection, allowed host and redirect policy, tool failure/Markdown output, model-type filtering and catalog URL dedup/permissions. Reuse the existing key-validation test; do not infer host-lock parity from the curve policy. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...dd67a0af2d579f9ed860eecba007c2598ae8fedb).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/executors/index.js](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/open-sse/executors/index.js): differs between main and inspection checkout; main blob `5c44f91a3a7be6fe35a94db9d65222cc1648d256`, checkout blob `2af76b1509000e321490e89e6b478c6d9184cd40`; [last path commit `5de42fe61238e1cebd1ca7dcb68ff8d1145c59f4`](https://github.com/bloodf/durindoor/commit/5de42fe61238e1cebd1ca7dcb68ff8d1145c59f4).

Exact comparison: 20 API-returned paths. Bounded source anchors: [`open-sse/executors/aimlapi.js`](https://github.com/decolua/9router/blob/dd67a0af2d579f9ed860eecba007c2598ae8fedb/open-sse/executors/aimlapi.js) (+45/−0), [`open-sse/executors/index.js`](https://github.com/decolua/9router/blob/dd67a0af2d579f9ed860eecba007c2598ae8fedb/open-sse/executors/index.js) (+2/−0), [`open-sse/handlers/fetch/index.js`](https://github.com/decolua/9router/blob/dd67a0af2d579f9ed860eecba007c2598ae8fedb/open-sse/handlers/fetch/index.js) (+35/−1). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/translator/__snapshots__/golden-url-header.test.js.snap`, `tests/unit/aimlapi-provider.test.js`, `tests/unit/aimlapi-transport.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5870 — residual gap

[feat: Selective model discovery and universal Base URL support for custom providers](https://github.com/decolua/9router/pull/5870). Exact source head `edd5fc891d3541733094c7173894af544419129c`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...edd5fc891d3541733094c7173894af544419129c).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0026-0050.md, line 9](9router-freeze-pr-dispositions-0026-0050.md). [Prior row, line 119](1073-nov26-midday.md) cites an absent modal only. Selective discovery and universal base URL behavior need a full pinned-diff comparison against provider node routes and discovery tests.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/executors/default.js](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/open-sse/executors/default.js): differs between main and inspection checkout; main blob `bb9d82c1718800bb2c19cdc351f5c2a4ff93dc71`, checkout blob `d9194f16aeec6f12e7ae7cf867dba670df6e87f3`; [last path commit `317c3f1fe52ec0aede18a50aa25d8fedbdb05abc`](https://github.com/bloodf/durindoor/commit/317c3f1fe52ec0aede18a50aa25d8fedbdb05abc).

Exact comparison: 10 API-returned paths. Bounded source anchors: [`open-sse/executors/default.js`](https://github.com/decolua/9router/blob/edd5fc891d3541733094c7173894af544419129c/open-sse/executors/default.js) (+19/−3), [`src/app/(dashboard)/dashboard/providers/[id]/CompatibleModelsSection.js`](https://github.com/decolua/9router/blob/edd5fc891d3541733094c7173894af544419129c/src/app/%28dashboard%29/dashboard/providers/%5Bid%5D/CompatibleModelsSection.js) (+75/−81), [`src/app/(dashboard)/dashboard/providers/[id]/EditCompatibleNodeModal.js`](https://github.com/decolua/9router/blob/edd5fc891d3541733094c7173894af544419129c/src/app/%28dashboard%29/dashboard/providers/%5Bid%5D/EditCompatibleNodeModal.js) (+11/−1). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: no test file is returned for this patch; the retained gap requires a focused local regression target before implementation. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5869 — residual gap

[feat(providers): add TTOken gateway](https://github.com/decolua/9router/pull/5869). Exact source head `eb845fe97908471be49cf5df4f8072575f3b86ac`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...eb845fe97908471be49cf5df4f8072575f3b86ac).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0026-0050.md, line 10](9router-freeze-pr-dispositions-0026-0050.md). [Provider report](9router-provider-dispositions-5000-5906-nov27.md#5869--ttoken-api-key-gateway) identifies missing registry, validation and model seed; test endpoint, bearer auth and vendor model IDs. Review nonprovider files too.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/providers/registry/index.js](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/open-sse/providers/registry/index.js): differs between main and inspection checkout; main blob `aed92fed2621688692877324b50f1403e6da5e5a`, checkout blob `43c83fccb9a80ea5c50a30a47bbaaf8f8d570358`; [last path commit `f14f877ec13d6a9c58ed5a7d8f665526f748e76e`](https://github.com/bloodf/durindoor/commit/f14f877ec13d6a9c58ed5a7d8f665526f748e76e).

Exact comparison: 7 API-returned paths. Bounded source anchors: [`open-sse/providers/registry/index.js`](https://github.com/decolua/9router/blob/eb845fe97908471be49cf5df4f8072575f3b86ac/open-sse/providers/registry/index.js) (+2/−0), [`open-sse/providers/registry/ttoken.js`](https://github.com/decolua/9router/blob/eb845fe97908471be49cf5df4f8072575f3b86ac/open-sse/providers/registry/ttoken.js) (+49/−0). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/ttoken-provider.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5868 — residual gap

[fix(models): align OpenCode Free limits across model APIs](https://github.com/decolua/9router/pull/5868). Exact source head `092ed0d8147bec7026e41bd894611202a64f509f`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...092ed0d8147bec7026e41bd894611202a64f509f).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0026-0050.md, line 11](9router-freeze-pr-dispositions-0026-0050.md). [Prior row, line 35](1073-nov26-night.md) covers capability lookup but explicitly excludes live OpenCode catalog. Compare pinned discovery changes with model APIs and test both catalogs.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/app/api/models/route.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/app/api/models/route.js): same tracked blob on main and inspection checkout; main blob `8e720ad8a6ba8bd11612adfec7142e2b64ccac4c`, checkout blob `8e720ad8a6ba8bd11612adfec7142e2b64ccac4c`; [last path commit `34c1a3a5b83ee7a0ad83dfd7ae75389f604008d5`](https://github.com/bloodf/durindoor/commit/34c1a3a5b83ee7a0ad83dfd7ae75389f604008d5).

Exact comparison: 4 API-returned paths. Bounded source anchors: [`src/app/api/models/route.js`](https://github.com/decolua/9router/blob/092ed0d8147bec7026e41bd894611202a64f509f/src/app/api/models/route.js) (+11/−2), [`src/app/api/v1/models/route.js`](https://github.com/decolua/9router/blob/092ed0d8147bec7026e41bd894611202a64f509f/src/app/api/v1/models/route.js) (+4/−34), [`src/lib/modelCatalog/opencodeFree.js`](https://github.com/decolua/9router/blob/092ed0d8147bec7026e41bd894611202a64f509f/src/lib/modelCatalog/opencodeFree.js) (+47/−0). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/opencode-model-limit-parity.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5867 — residual gap

[feat(usage): show compatible-provider icons and node state in topology](https://github.com/decolua/9router/pull/5867). Exact source head `57529967df0e935e5eeba324734fa3064e1d16fa`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...57529967df0e935e5eeba324734fa3064e1d16fa).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0026-0050.md, line 12](9router-freeze-pr-dispositions-0026-0050.md). [Prior row, line 36](1073-nov26-night.md) cites an absent topology file only. Compare the pinned topology UI and API changes with local usage pages; test compatible-node state and icons.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/app/(dashboard)/dashboard/providers/[id]/page.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/app/(dashboard)/dashboard/providers/[id]/page.js): same tracked blob on main and inspection checkout; main blob `62b7a0496a79b53fba4dfbb10d9acf3fe27f2cca`, checkout blob `62b7a0496a79b53fba4dfbb10d9acf3fe27f2cca`; [last path commit `a4ce362ba196a43f27c5c52125847993e7c7577a`](https://github.com/bloodf/durindoor/commit/a4ce362ba196a43f27c5c52125847993e7c7577a).

Exact comparison: 8 API-returned paths. Bounded source anchors: [`src/app/(dashboard)/dashboard/providers/[id]/page.js`](https://github.com/decolua/9router/blob/57529967df0e935e5eeba324734fa3064e1d16fa/src/app/%28dashboard%29/dashboard/providers/%5Bid%5D/page.js) (+3/−11), [`src/app/(dashboard)/dashboard/providers/page.js`](https://github.com/decolua/9router/blob/57529967df0e935e5eeba324734fa3064e1d16fa/src/app/%28dashboard%29/dashboard/providers/page.js) (+2/−9), [`src/app/(dashboard)/dashboard/usage/components/ProviderTopology.js`](https://github.com/decolua/9router/blob/57529967df0e935e5eeba324734fa3064e1d16fa/src/app/%28dashboard%29/dashboard/usage/components/ProviderTopology.js) (+52/−54). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/provider-topology.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5866 — residual gap

[feat(reliability): add provider skip-error rules and transport retry policy](https://github.com/decolua/9router/pull/5866). Exact source head `0f78c6ff29445e71f2ed6d5b30b25e39e1bd1f69`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...0f78c6ff29445e71f2ed6d5b30b25e39e1bd1f69).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0026-0050.md, line 13](9router-freeze-pr-dispositions-0026-0050.md). [Provider report](9router-provider-dispositions-5000-5906-nov27.md#5866--configurable-provider-skip-rules-and-transport-retry-policy) identifies missing settings, controls and dispatch wiring; test skip, fallback and retry limits. Review all nonprovider changes too.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/executors/antigravity.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/open-sse/executors/antigravity.js): same tracked blob on main and inspection checkout; main blob `0b2d58bafeb31d33c335ec3eec6ec79de48ffa58`, checkout blob `0b2d58bafeb31d33c335ec3eec6ec79de48ffa58`; [last path commit `9e6174f1dde441caf4fd0c071082f6ad89d8bed4`](https://github.com/bloodf/durindoor/commit/9e6174f1dde441caf4fd0c071082f6ad89d8bed4).

Exact comparison: 33 API-returned paths. Bounded source anchors: [`open-sse/executors/antigravity.js`](https://github.com/decolua/9router/blob/0f78c6ff29445e71f2ed6d5b30b25e39e1bd1f69/open-sse/executors/antigravity.js) (+5/−0), [`open-sse/executors/base.js`](https://github.com/decolua/9router/blob/0f78c6ff29445e71f2ed6d5b30b25e39e1bd1f69/open-sse/executors/base.js) (+98/−16), [`open-sse/handlers/chatCore.js`](https://github.com/decolua/9router/blob/0f78c6ff29445e71f2ed6d5b30b25e39e1bd1f69/open-sse/handlers/chatCore.js) (+7/−5). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/account-retry-semantics.test.js`, `tests/unit/antigravity-capacity-fallback.test.js`, `tests/unit/antigravity-combo-capacity-cycle.test.js`, `tests/unit/antigravity-retry-hook.test.js`, `tests/unit/base-executor-connect-timeout.test.js`, `tests/unit/chat-skip-terminal-meta.test.js`, `tests/unit/codebuddy-block-backoff.test.js`, `tests/unit/combo-failfast-meta.test.js`, `tests/unit/db-migration-chain.test.js`, `tests/unit/github-monthly-usage-lock.test.js`, `tests/unit/routing-meta.test.js`, `tests/unit/seed-antigravity-skip-rule.test.js`, `tests/unit/settings-retry-attempts-validation.test.js`, `tests/unit/skip-rule-fallback.test.js`, `tests/unit/skip-rules-match.test.js`, `tests/unit/skip-rules-modal-merge.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5865 — residual gap

[feat(providers): add client identity profiles for compatible nodes](https://github.com/decolua/9router/pull/5865). Exact source head `5a4103c928bf2694ae08a56a37538f038cd0bf17`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...5a4103c928bf2694ae08a56a37538f038cd0bf17).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0026-0050.md, line 14](9router-freeze-pr-dispositions-0026-0050.md). [Provider report](9router-provider-dispositions-5000-5906-nov27.md#5865--client-identity-profiles-for-compatible-nodes) identifies missing node identity profiles; test chat, embeddings and validation isolation. Earlier row covers only validation URL.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/executors/default.js](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/open-sse/executors/default.js): differs between main and inspection checkout; main blob `bb9d82c1718800bb2c19cdc351f5c2a4ff93dc71`, checkout blob `d9194f16aeec6f12e7ae7cf867dba670df6e87f3`; [last path commit `317c3f1fe52ec0aede18a50aa25d8fedbdb05abc`](https://github.com/bloodf/durindoor/commit/317c3f1fe52ec0aede18a50aa25d8fedbdb05abc).

Exact comparison: 22 API-returned paths. Bounded source anchors: [`open-sse/config/clientIdentity.js`](https://github.com/decolua/9router/blob/5a4103c928bf2694ae08a56a37538f038cd0bf17/open-sse/config/clientIdentity.js) (+85/−0), [`open-sse/executors/default.js`](https://github.com/decolua/9router/blob/5a4103c928bf2694ae08a56a37538f038cd0bf17/open-sse/executors/default.js) (+7/−1), [`open-sse/handlers/embeddingProviders/openaiCompatNode.js`](https://github.com/decolua/9router/blob/5a4103c928bf2694ae08a56a37538f038cd0bf17/open-sse/handlers/embeddingProviders/openaiCompatNode.js) (+2/−0). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/claude-header-forwarding.test.js`, `tests/unit/client-identity-headers.test.js`, `tests/unit/compatible-client-identity-routes.test.js`, `tests/unit/compatible-provider-connections.test.js`, `tests/unit/embeddingsCore.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5864 — residual gap

[fix(stream): treat HTTP 200 upstream failures as routable errors](https://github.com/decolua/9router/pull/5864). Exact source head `6b82c6b3248f315cc75ff6913d3703efc6b32c20`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...6b82c6b3248f315cc75ff6913d3703efc6b32c20).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0026-0050.md, line 15](9router-freeze-pr-dispositions-0026-0050.md). [Port row](1073-nov26-night-ports.md#5864-per-surface) records chat and media tests but lists intentionally unadopted stream barrier, empty results and TTS behavior. Compare each residual and test failover before closing.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/config/runtimeConfig.js](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/open-sse/config/runtimeConfig.js): differs between main and inspection checkout; main blob `de1aece8a7cad6fe9df626edae67fcd49e1379f0`, checkout blob `9af9b5144fa81be050a3585678aca3798805f1bd`; [last path commit `59c4cfb6b84bc8cc30fc68948cb1cef1c654233c`](https://github.com/bloodf/durindoor/commit/59c4cfb6b84bc8cc30fc68948cb1cef1c654233c).

Exact comparison: 37 API-returned paths. Bounded source anchors: [`open-sse/config/runtimeConfig.js`](https://github.com/decolua/9router/blob/6b82c6b3248f315cc75ff6913d3703efc6b32c20/open-sse/config/runtimeConfig.js) (+4/−0), [`open-sse/handlers/chatCore.js`](https://github.com/decolua/9router/blob/6b82c6b3248f315cc75ff6913d3703efc6b32c20/open-sse/handlers/chatCore.js) (+11/−3), [`open-sse/handlers/chatCore/nonStreamingHandler.js`](https://github.com/decolua/9router/blob/6b82c6b3248f315cc75ff6913d3703efc6b32c20/open-sse/handlers/chatCore/nonStreamingHandler.js) (+28/−10). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/chat-request-signal.test.js`, `tests/unit/embeddingsCore.test.js`, `tests/unit/image-generation.test.js`, `tests/unit/nonstream-outcome.test.js`, `tests/unit/openai-responses-nonstream.test.js`, `tests/unit/stream-outcome-finalizer.test.js`, `tests/unit/stream-precommit-outcome.test.js`, `tests/unit/stream-to-json-outcome.test.js`, `tests/unit/streaming-outcome-routing.test.js`, `tests/unit/stt-outcome.test.js`, `tests/unit/tts-outcome.test.js`, `tests/unit/upstream-outcome.test.js`, `tests/unit/xai-video-core.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5863 — residual gap

[fix(translator): keep Responses custom tool metadata across provider hops](https://github.com/decolua/9router/pull/5863). Exact source head `5c01cd6167bcd122a3977655dca10242341ede5b`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...5c01cd6167bcd122a3977655dca10242341ede5b).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0026-0050.md, line 16](9router-freeze-pr-dispositions-0026-0050.md). [Prior row, line 40](1073-nov26-night.md) records Gemini tool-output test but says cross-hop metadata matrix was not run. Test custom tool metadata across translator routes.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/handlers/chatCore/nonStreamingHandler.js](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/open-sse/handlers/chatCore/nonStreamingHandler.js): differs between main and inspection checkout; main blob `06fab5b470f64c6062026b32d01bc46ca420da30`, checkout blob `4d83a32e80870b304c6cc1ae42de091aa030bf10`; [last path commit `b009d429d118b25e2975a8df49d8df63137542a9`](https://github.com/bloodf/durindoor/commit/b009d429d118b25e2975a8df49d8df63137542a9).

Exact comparison: 11 API-returned paths. Bounded source anchors: [`open-sse/handlers/chatCore/nonStreamingHandler.js`](https://github.com/decolua/9router/blob/5c01cd6167bcd122a3977655dca10242341ede5b/open-sse/handlers/chatCore/nonStreamingHandler.js) (+22/−14), [`open-sse/handlers/chatCore/sseToJsonHandler.js`](https://github.com/decolua/9router/blob/5c01cd6167bcd122a3977655dca10242341ede5b/open-sse/handlers/chatCore/sseToJsonHandler.js) (+9/−5), [`open-sse/translator/formats/gemini.js`](https://github.com/decolua/9router/blob/5c01cd6167bcd122a3977655dca10242341ede5b/open-sse/translator/formats/gemini.js) (+12/−0). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/openai-responses-nonstream.test.js`, `tests/unit/responses-custom-tool-metadata-matrix.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5861 — residual gap

[fix(byteplus): selectable ModelArk surface and correct plan-error reporting](https://github.com/decolua/9router/pull/5861). Exact source head `237d24e54766b6284a6457d03a1a7aa22f09026c`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...237d24e54766b6284a6457d03a1a7aa22f09026c).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0026-0050.md, line 18](9router-freeze-pr-dispositions-0026-0050.md). [Prior row, line 42](1073-nov26-night.md) records plan-error validation test but excludes selectable ModelArk surface and warning text. Compare provider configuration and connection-test behavior; test both surfaces.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [CHANGELOG.md](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/CHANGELOG.md): same tracked blob on main and inspection checkout; main blob `0359f0c6ba9d5f680681f907c4d1c4f67773f8db`, checkout blob `0359f0c6ba9d5f680681f907c4d1c4f67773f8db`; [last path commit `55541b009ad645802736f19e4058182a39238c8c`](https://github.com/bloodf/durindoor/commit/55541b009ad645802736f19e4058182a39238c8c).

Exact comparison: 11 API-returned paths. Bounded source anchors: [`open-sse/config/byteplus.js`](https://github.com/decolua/9router/blob/237d24e54766b6284a6457d03a1a7aa22f09026c/open-sse/config/byteplus.js) (+43/−0), [`open-sse/executors/default.js`](https://github.com/decolua/9router/blob/237d24e54766b6284a6457d03a1a7aa22f09026c/open-sse/executors/default.js) (+4/−0), [`open-sse/providers/registry/byteplus.js`](https://github.com/decolua/9router/blob/237d24e54766b6284a6457d03a1a7aa22f09026c/open-sse/providers/registry/byteplus.js) (+1/−1). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/byteplus-endpoint-mode-897.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5853 — residual gap

[[Context Window] Combos with 1M models still show 200k](https://github.com/decolua/9router/pull/5853). Exact source head `ae976456cf116db36ba104839eb88446ea9f8c0c`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...ae976456cf116db36ba104839eb88446ea9f8c0c).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0026-0050.md, line 22](9router-freeze-pr-dispositions-0026-0050.md). [Prior port row, line 9](1073-nov25-port-amprs-a.md) covers older head `7069a0cc4f975f11e7a729447caa2f48e6886680`, not this pin. Obtain immutable pinned diff and compare combo capability and catalog changes; extend `tests/unit/port-5853-free-capabilities.test.js`.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [tests/unit/port-5853-free-capabilities.test.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/tests/unit/port-5853-free-capabilities.test.js): same tracked blob on main and inspection checkout; main blob `ae6583b30615c6603999b319e66443c86be97b03`, checkout blob `ae6583b30615c6603999b319e66443c86be97b03`; [last path commit `f1e6ab06714390a8006843af23bb99d090cc9cd7`](https://github.com/bloodf/durindoor/commit/f1e6ab06714390a8006843af23bb99d090cc9cd7).

Exact comparison: 5 API-returned paths. Bounded source anchors: [`open-sse/providers/capabilities.js`](https://github.com/decolua/9router/blob/ae976456cf116db36ba104839eb88446ea9f8c0c/open-sse/providers/capabilities.js) (+22/−4), [`src/lib/modelCatalog/sync.js`](https://github.com/decolua/9router/blob/ae976456cf116db36ba104839eb88446ea9f8c0c/src/lib/modelCatalog/sync.js) (+35/−4). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/free-suffix-normalization.test.js`, `tests/unit/model-catalog-scope.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5852 — residual gap

[feat: add QwenWork and QwenWork Enterprise providers](https://github.com/decolua/9router/pull/5852). Exact source head `b2d6ef6d1684a1c4fd1e38b964e4f8b1fcaefcfc`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...b2d6ef6d1684a1c4fd1e38b964e4f8b1fcaefcfc).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0026-0050.md, line 23](9router-freeze-pr-dispositions-0026-0050.md). [Provider report](9router-provider-dispositions-5000-5906-nov27.md#5852--qwenwork-and-qwenwork-enterprise-oauth) identifies missing public and enterprise OAuth sites and host-bound routing; test mocked sign-in, refresh and endpoints.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [CHANGELOG.md](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/CHANGELOG.md): same tracked blob on main and inspection checkout; main blob `0359f0c6ba9d5f680681f907c4d1c4f67773f8db`, checkout blob `0359f0c6ba9d5f680681f907c4d1c4f67773f8db`; [last path commit `55541b009ad645802736f19e4058182a39238c8c`](https://github.com/bloodf/durindoor/commit/55541b009ad645802736f19e4058182a39238c8c).

Exact comparison: 34 API-returned paths. Bounded source anchors: [`open-sse/executors/index.js`](https://github.com/decolua/9router/blob/b2d6ef6d1684a1c4fd1e38b964e4f8b1fcaefcfc/open-sse/executors/index.js) (+2/−0), [`open-sse/executors/qoder.js`](https://github.com/decolua/9router/blob/b2d6ef6d1684a1c4fd1e38b964e4f8b1fcaefcfc/open-sse/executors/qoder.js) (+59/−10), [`open-sse/providers/capabilities.js`](https://github.com/decolua/9router/blob/b2d6ef6d1684a1c4fd1e38b964e4f8b1fcaefcfc/open-sse/providers/capabilities.js) (+14/−0). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/qwenwork-enterprise-domain.test.js`, `tests/unit/qwenwork-enterprise.test.js`, `tests/unit/qwenwork.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5850 — residual gap

[fix(headroom): reuse healthy externally managed proxies](https://github.com/decolua/9router/pull/5850). Exact source head `ff600ec3ef0fce1126c6b899ed7d455c1676b1d2`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...ff600ec3ef0fce1126c6b899ed7d455c1676b1d2).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0026-0050.md, line 25](9router-freeze-pr-dispositions-0026-0050.md). [Prior row, line 12](1073-nov25-port-amprs-a.md) records external proxy tests but omits upstream help flag check and restart guard. Compare pinned process, route and UI changes; test flags and managed versus external restart.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/app/api/headroom/start/route.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/app/api/headroom/start/route.js): same tracked blob on main and inspection checkout; main blob `6814cda3a81015bc8f36fe19318d43797f96e8d7`, checkout blob `6814cda3a81015bc8f36fe19318d43797f96e8d7`; [last path commit `f1e6ab06714390a8006843af23bb99d090cc9cd7`](https://github.com/bloodf/durindoor/commit/f1e6ab06714390a8006843af23bb99d090cc9cd7).

Exact comparison: 5 API-returned paths. Bounded source anchors: [`src/app/(dashboard)/dashboard/token-saver/TokenSaverClient.js`](https://github.com/decolua/9router/blob/ff600ec3ef0fce1126c6b899ed7d455c1676b1d2/src/app/%28dashboard%29/dashboard/token-saver/TokenSaverClient.js) (+6/−7), [`src/app/api/headroom/restart/route.js`](https://github.com/decolua/9router/blob/ff600ec3ef0fce1126c6b899ed7d455c1676b1d2/src/app/api/headroom/restart/route.js) (+2/−1), [`src/app/api/headroom/start/route.js`](https://github.com/decolua/9router/blob/ff600ec3ef0fce1126c6b899ed7d455c1676b1d2/src/app/api/headroom/start/route.js) (+2/−1). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/headroom-external-proxy.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5847 — residual gap

[fix(antigravity): rewrite Claude/Codex system fingerprints, 90s googleapis keep-alive, bump IDE 2.34.0](https://github.com/decolua/9router/pull/5847). Exact source head `cf1b672f762ccf03808e622e52372fb46aaba8f8`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...cf1b672f762ccf03808e622e52372fb46aaba8f8).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0026-0050.md, line 26](9router-freeze-pr-dispositions-0026-0050.md). [Prior row, line 13](1073-nov25-port-amprs-a.md) records prompt rewrite test but excludes 90-second keep-alive and IDE identity bump. Compare `open-sse/utils/proxyFetch.js` and Antigravity identity; test transport configuration and headers.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/utils/proxyFetch.js](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/open-sse/utils/proxyFetch.js): differs between main and inspection checkout; main blob `4b9dc8c0ff35a3bd588da7ee18ac5bfd87aff619`, checkout blob `e4673cb47a24e67d44f4d496b909542a795ceb98`; [last path commit `462c5528bd47c710fc860ada8c901ff07b78653b`](https://github.com/bloodf/durindoor/commit/462c5528bd47c710fc860ada8c901ff07b78653b).

Exact comparison: 14 API-returned paths. Bounded source anchors: [`open-sse/config/appConstants.js`](https://github.com/decolua/9router/blob/cf1b672f762ccf03808e622e52372fb46aaba8f8/open-sse/config/appConstants.js) (+7/−1), [`open-sse/config/runtimeConfig.js`](https://github.com/decolua/9router/blob/cf1b672f762ccf03808e622e52372fb46aaba8f8/open-sse/config/runtimeConfig.js) (+17/−2), [`open-sse/executors/antigravity.js`](https://github.com/decolua/9router/blob/cf1b672f762ccf03808e622e52372fb46aaba8f8/open-sse/executors/antigravity.js) (+14/−4). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/antigravity-billing-header-rewrite.test.js`, `tests/unit/antigravity-prompt-rejection.test.js`, `tests/unit/antigravity-retry-hook.test.js`, `tests/unit/antigravity-ua-parity.test.js`, `tests/unit/antigravity-usage-headers.test.js`, `tests/unit/antigravity-weekly-quota.test.js`, `tests/unit/proxy-keepalive-dead-socket.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5846 — residual gap

[feat: per-model price override and per-key spend limit](https://github.com/decolua/9router/pull/5846). Exact source head `b3dd2f6818e662c95def950854529bb20c64e5d1`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...b3dd2f6818e662c95def950854529bb20c64e5d1).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0026-0050.md, line 27](9router-freeze-pr-dispositions-0026-0050.md). [Prior row, line 14](1073-nov25-port-amprs-a.md) records pricing test and key limits but notes differing windows, missing every-model-priced gate and UI/resolve endpoint. Compare pinned pricing and spend enforcement; test boundary and unpriced models.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/providers/pricing.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/open-sse/providers/pricing.js): same tracked blob on main and inspection checkout; main blob `e30167bb0216e38324d5ae62edeee8a6ce0a3161`, checkout blob `e30167bb0216e38324d5ae62edeee8a6ce0a3161`; [last path commit `5f1fbc9d146987525b4cb18263f0097389f058d2`](https://github.com/bloodf/durindoor/commit/5f1fbc9d146987525b4cb18263f0097389f058d2).

Exact comparison: 44 API-returned paths. Bounded source anchors: [`open-sse/config/pricingSources.js`](https://github.com/decolua/9router/blob/b3dd2f6818e662c95def950854529bb20c64e5d1/open-sse/config/pricingSources.js) (+11/−0), [`open-sse/providers/pricing.js`](https://github.com/decolua/9router/blob/b3dd2f6818e662c95def950854529bb20c64e5d1/open-sse/providers/pricing.js) (+21/−7), [`src/app/(dashboard)/dashboard/endpoint/EndpointPageClient.js`](https://github.com/decolua/9router/blob/b3dd2f6818e662c95def950854529bb20c64e5d1/src/app/%28dashboard%29/dashboard/endpoint/EndpointPageClient.js) (+26/−1). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/key-limit-api.test.js`, `tests/unit/key-limit-db.test.js`, `tests/unit/key-limit-view.test.js`, `tests/unit/key-limit.test.js`, `tests/unit/key-pricing.test.js`, `tests/unit/key-spend-limit.test.js`, `tests/unit/price-chip-view.test.js`, `tests/unit/pricing-resolve.test.js`, `tests/unit/pricing-source.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5838 — residual gap

[fix(transport): include prime256v1 and secp384r1 in default TLS ECDH curves](https://github.com/decolua/9router/pull/5838). Exact source head `3a69db97c8e9ce33da1e53ec9b1579f2e6dd4378`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...3a69db97c8e9ce33da1e53ec9b1579f2e6dd4378).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0026-0050.md, line 31](9router-freeze-pr-dispositions-0026-0050.md). [Provider report](9router-provider-dispositions-5000-5906-nov27.md#5838--tls-ecdh-curve-list-for-directproxy-transport) records missing explicit default and override for direct and proxy dispatchers. Test both dispatchers and override; no live handshake proof.

Reconciliation: The exact two-file patch widens a formerly X25519-only curve list and adds environment-override tests. Local proxyFetch.js has neither that restrictive constant nor ecdhCurve assignment, so the original compatibility defect is not demonstrated locally. Explicit env override behavior and Agent/ProxyAgent equivalence remain unproved: test TLS options on direct/proxied transports and document the supported override policy before closing the whole head.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/utils/proxyFetch.js](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/open-sse/utils/proxyFetch.js): differs between main and inspection checkout; main blob `4b9dc8c0ff35a3bd588da7ee18ac5bfd87aff619`, checkout blob `e4673cb47a24e67d44f4d496b909542a795ceb98`; [last path commit `462c5528bd47c710fc860ada8c901ff07b78653b`](https://github.com/bloodf/durindoor/commit/462c5528bd47c710fc860ada8c901ff07b78653b).

Exact comparison: 2 API-returned paths. Bounded source anchors: [`open-sse/utils/proxyFetch.js`](https://github.com/decolua/9router/blob/3a69db97c8e9ce33da1e53ec9b1579f2e6dd4378/open-sse/utils/proxyFetch.js) (+3/−3). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: the reconciliation above names the remaining product/test/doc scope; retain its existing domain owner.

Pinned upstream case sources: `tests/unit/proxy-tls-ecdh-curve.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5837 — residual gap

[fix(gemini-web): parse Cookie-Editor JSON, persist rotated cookies, fast-fail 403 images](https://github.com/decolua/9router/pull/5837). Exact source head `b1857d67b9ef88e16f3c8638263200b9388e3046`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...b1857d67b9ef88e16f3c8638263200b9388e3046).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 7](9router-freeze-pr-dispositions-0051-0075.md). No justified exact-head disposition located in the existing 1072 reports. Inspect the immutable diff against the frozen base and local main, including every changed file, then identify the concrete gap and test target.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/executors/gemini-web.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/open-sse/executors/gemini-web.js): same tracked blob on main and inspection checkout; main blob `d0cf6dd37dcfce5d8b7e7211422968a4cb7f4eaa`, checkout blob `d0cf6dd37dcfce5d8b7e7211422968a4cb7f4eaa`; [last path commit `c3857c819390d09cdb12cf53bbba519d4dd61f13`](https://github.com/bloodf/durindoor/commit/c3857c819390d09cdb12cf53bbba519d4dd61f13).

Exact comparison: 5 API-returned paths. Bounded source anchors: [`open-sse/executors/gemini-web.js`](https://github.com/decolua/9router/blob/b1857d67b9ef88e16f3c8638263200b9388e3046/open-sse/executors/gemini-web.js) (+30/−0), [`open-sse/executors/gemini-web/imageGen.js`](https://github.com/decolua/9router/blob/b1857d67b9ef88e16f3c8638263200b9388e3046/open-sse/executors/gemini-web/imageGen.js) (+44/−15), [`open-sse/utils/geminiCookies.js`](https://github.com/decolua/9router/blob/b1857d67b9ef88e16f3c8638263200b9388e3046/open-sse/utils/geminiCookies.js) (+8/−0). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/gemini-web-cookies-and-image.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5836 — residual gap

[fix(gemini): strip thinking suffix from URL and preserve schema properties](https://github.com/decolua/9router/pull/5836). Exact source head `515f25e00057c44eb90332a617aa115ffa10e430`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...515f25e00057c44eb90332a617aa115ffa10e430).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 8](9router-freeze-pr-dispositions-0051-0075.md). No justified exact-head disposition located in the existing 1072 reports. Inspect the immutable diff against the frozen base and local main, including every changed file, then identify the concrete gap and test target.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/executors/default.js](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/open-sse/executors/default.js): differs between main and inspection checkout; main blob `bb9d82c1718800bb2c19cdc351f5c2a4ff93dc71`, checkout blob `d9194f16aeec6f12e7ae7cf867dba670df6e87f3`; [last path commit `317c3f1fe52ec0aede18a50aa25d8fedbdb05abc`](https://github.com/bloodf/durindoor/commit/317c3f1fe52ec0aede18a50aa25d8fedbdb05abc).

Exact comparison: 4 API-returned paths. Bounded source anchors: [`open-sse/executors/default.js`](https://github.com/decolua/9router/blob/515f25e00057c44eb90332a617aa115ffa10e430/open-sse/executors/default.js) (+3/−1), [`open-sse/handlers/chatCore.js`](https://github.com/decolua/9router/blob/515f25e00057c44eb90332a617aa115ffa10e430/open-sse/handlers/chatCore.js) (+1/−1), [`open-sse/translator/formats/gemini.js`](https://github.com/decolua/9router/blob/515f25e00057c44eb90332a617aa115ffa10e430/open-sse/translator/formats/gemini.js) (+41/−55). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/gemini-studio-bug-5835.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5834 — residual gap

[fix(codex): strip unsupported uniqueItems tool schema keyword](https://github.com/decolua/9router/pull/5834). Exact source head `e546a7a1e2f95c81dba71c3316885da8ccfac35a`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...e546a7a1e2f95c81dba71c3316885da8ccfac35a).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 9](9router-freeze-pr-dispositions-0051-0075.md). Frozen comparison 06 identifies the two-file `uniqueItems` sanitizer/serialization change and local sanitizer overlap. `codex-62-port`, `codex-tool-normalization`, and `frozen-existing-contract-5834` assert nested/combinator schemas, schema-map names, enum/default data, namespace and normal/lite dispatch ([verification](5834-existing-contract-verification.md)); focused Vitest was not collected because the isolated checkout lacked `tests/node_modules/vitest/vitest.mjs`. Keep unresolved until the recorded suites pass: assertions are not execution proof.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/utils/codexToolSchema.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/open-sse/utils/codexToolSchema.js): same tracked blob on main and inspection checkout; main blob `6782ee37f81c8005bb0f833469be9091acb398c7`, checkout blob `6782ee37f81c8005bb0f833469be9091acb398c7`; [last path commit `9ee5beb9bc41bf18a3d4c5f30c905593ff2ac929`](https://github.com/bloodf/durindoor/commit/9ee5beb9bc41bf18a3d4c5f30c905593ff2ac929).

Exact comparison: 2 API-returned paths. Bounded source anchors: [`open-sse/utils/codexToolSchema.js`](https://github.com/decolua/9router/blob/e546a7a1e2f95c81dba71c3316885da8ccfac35a/open-sse/utils/codexToolSchema.js) (+29/−28). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/codex-tool-normalization.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5832 — residual gap

[feat: self-hosted team gateway — per-key provider accounts, encrypted keys, RBAC, analytics, alerts](https://github.com/decolua/9router/pull/5832). Exact source head `cfb96c06c950a25df850db2db962a10b58bcb54e`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...cfb96c06c950a25df850db2db962a10b58bcb54e).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 10](9router-freeze-pr-dispositions-0051-0075.md). No justified exact-head disposition located in the existing 1072 reports. Inspect the immutable diff against the frozen base and local main, including every changed file, then identify the concrete gap and test target.

Reconciliation: The comparison response reaches the 300-file API ceiling (last returned path src/lib/usage/reportRoute.js); unreturned paths remain unknown. Start with one authenticated API-key/RBAC boundary and encrypted-key round trip against local key policy/DB, then separately inventory analytics, alerts and UI. Obtain a complete immutable diff before any whole-PR verdict; do not treat the first 300 paths as complete.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [.env.example](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/.env.example): differs between main and inspection checkout; main blob `ade8949d92d21980007b94720bae4e1d3f2a2bfb`, checkout blob `35ac176f82caed439f36d2a024316c552a75e176`; [last path commit `59c4cfb6b84bc8cc30fc68948cb1cef1c654233c`](https://github.com/bloodf/durindoor/commit/59c4cfb6b84bc8cc30fc68948cb1cef1c654233c).

Exact comparison: 300 API-returned paths (incomplete: 300-file API ceiling). Bounded source anchors: [`cli/README.md`](https://github.com/decolua/9router/blob/cfb96c06c950a25df850db2db962a10b58bcb54e/cli/README.md) (+12/−10), [`cli/scripts/build-cli.js`](https://github.com/decolua/9router/blob/cfb96c06c950a25df850db2db962a10b58bcb54e/cli/scripts/build-cli.js) (+1/−0), [`cli/src/cli/api/client.js`](https://github.com/decolua/9router/blob/cfb96c06c950a25df850db2db962a10b58bcb54e/cli/src/cli/api/client.js) (+15/−4). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: the reconciliation above names the remaining product/test/doc scope; retain its existing domain owner.

Pinned upstream case sources: no test file is returned for this patch; the retained gap requires a focused local regression target before implementation. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5831 — residual gap

[fix(chat): preserve upstream status instead of hardcoding 503](https://github.com/decolua/9router/pull/5831). Exact source head `ea378f6ee95e5cc13ceb8676d7d9ceface15508f`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...ea378f6ee95e5cc13ceb8676d7d9ceface15508f).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 11](9router-freeze-pr-dispositions-0051-0075.md). No justified exact-head disposition located in the existing 1072 reports. Inspect the immutable diff against the frozen base and local main, including every changed file, then identify the concrete gap and test target.

Reconciliation: The exact one-file patch replaces a constant 503 with lastStatus/stored-code selection. Local unavailableOutcome in src/sse/handlers/chat/singleModel/credentials.js validates stored 400–599 statuses, aggregates rate-limit blockers and calls getClientStatusFromError. This is meaningful overlap, but client normalization and stored-versus-last precedence differ from the raw upstream expression. Bound the gap to stored 404, malformed stored code, last 429 and mixed blockers through the public chat handler; extend tests/unit/chat-exhausted-status.test.js and document normalized status precedence.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/sse/handlers/chat/singleModel/credentials.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/sse/handlers/chat/singleModel/credentials.js): same tracked blob on main and inspection checkout; main blob `a24a78a9adc7c942c56e64addc899690c79519fc`, checkout blob `a24a78a9adc7c942c56e64addc899690c79519fc`; [last path commit `2feee5c0719f7f5905544e220a61674354fb0b58`](https://github.com/bloodf/durindoor/commit/2feee5c0719f7f5905544e220a61674354fb0b58).

Exact comparison: 1 API-returned paths. Bounded source anchors: [`src/sse/handlers/chat.js`](https://github.com/decolua/9router/blob/ea378f6ee95e5cc13ceb8676d7d9ceface15508f/src/sse/handlers/chat.js) (+3/−1). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: the reconciliation above names the remaining product/test/doc scope; retain its existing domain owner.

Pinned upstream case sources: no test file is returned for this patch; the retained gap requires a focused local regression target before implementation. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5829 — residual gap

[fix(startup): initialize app services during Next.js boot](https://github.com/decolua/9router/pull/5829). Exact source head `fcffbb93c39f2fdf255297c288e13c67202424f3`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...fcffbb93c39f2fdf255297c288e13c67202424f3).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 12](9router-freeze-pr-dispositions-0051-0075.md). Frozen comparison 07 records the three-file instrumentation/bootstrap change. Existing startup suites cover task failure continuation and direct bootstrap retry/deduplication; `frozen-existing-contract-5829` adds `register()` startup-once and edge/build skip assertions ([verification](5829-existing-contract-verification.md)). The isolated focused run stopped before collection because Vitest was absent; rerun all three recorded suites to close the assertion proof gap.

Reconciliation: Local src/instrumentation.js dynamically imports instrumentation.node.js only for nodejs and deliberately does not block startup. Preserve this edge-safe design. The remaining slice is execution of the recorded register/startup-once, edge/build skip and failure-continuation assertions, plus a documented deployment lifecycle contract; do not copy the upstream static bootstrap import.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/app/layout.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/app/layout.js): same tracked blob on main and inspection checkout; main blob `8f2862a7091243e2682154d21582220e72e4aa67`, checkout blob `8f2862a7091243e2682154d21582220e72e4aa67`; [last path commit `01227999678c2becbffeca2f862be64325c05c95`](https://github.com/bloodf/durindoor/commit/01227999678c2becbffeca2f862be64325c05c95).

Exact comparison: 3 API-returned paths. Bounded source anchors: [`src/app/layout.js`](https://github.com/decolua/9router/blob/fcffbb93c39f2fdf255297c288e13c67202424f3/src/app/layout.js) (+0/−1), [`src/instrumentation.js`](https://github.com/decolua/9router/blob/fcffbb93c39f2fdf255297c288e13c67202424f3/src/instrumentation.js) (+3/−0). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: the reconciliation above names the remaining product/test/doc scope; retain its existing domain owner.

Pinned upstream case sources: `tests/unit/app-bootstrap.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5825 — not applicable

[fix(combos): import System One configuration link](https://github.com/decolua/9router/pull/5825). Exact source head `6827da3883210199d81279b0670062da4c7a751d`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...6827da3883210199d81279b0670062da4c7a751d).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 13](9router-freeze-pr-dispositions-0051-0075.md). No justified exact-head disposition located in the existing 1072 reports. Inspect the immutable diff against the frozen base and local main, including every changed file, then identify the concrete gap and test target.

Reconciliation: The immutable patch only adds import Link from next/link. The local combos page has no <Link> JSX and uses DocsLink for its documentation link. An unused Next Link import cannot fix a local unbound component; this exact import-only repair has no applicable behavior here. This does not disposition any separate System One product request.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/app/(dashboard)/dashboard/combos/page.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/app/(dashboard)/dashboard/combos/page.js): same tracked blob on main and inspection checkout; main blob `9089115a7c663c6cf0cf1078eb02f81dcbe358a0`, checkout blob `9089115a7c663c6cf0cf1078eb02f81dcbe358a0`; [last path commit `a13ecbcf17ae367a8bc12bb0d78a971e9555bf84`](https://github.com/bloodf/durindoor/commit/a13ecbcf17ae367a8bc12bb0d78a971e9555bf84).

Exact comparison: 1 API-returned paths. Bounded source anchors: [`src/app/(dashboard)/dashboard/combos/page.js`](https://github.com/decolua/9router/blob/6827da3883210199d81279b0670062da4c7a751d/src/app/%28dashboard%29/dashboard/combos/page.js) (+1/−0). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

### #5809 — residual gap

[fix(antigravity): reconcile fake-429 prompt fixes and stop locking accounts on detail-free 429](https://github.com/decolua/9router/pull/5809). Exact source head `ffc4f639c0fac6e697b6a57a7b991b02a1c78bd8`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...ffc4f639c0fac6e697b6a57a7b991b02a1c78bd8).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 19](9router-freeze-pr-dispositions-0051-0075.md). [Existing row](1072-nov22-deferred-04.md): prompt and 429 port documented, but unrelated Hydrogen, provider, dashboard, usage, MITM and CLI changes were dismissed without full equivalence proof; inspect pinned diff and test each behavior.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [CHANGELOG.md](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/CHANGELOG.md): same tracked blob on main and inspection checkout; main blob `0359f0c6ba9d5f680681f907c4d1c4f67773f8db`, checkout blob `0359f0c6ba9d5f680681f907c4d1c4f67773f8db`; [last path commit `55541b009ad645802736f19e4058182a39238c8c`](https://github.com/bloodf/durindoor/commit/55541b009ad645802736f19e4058182a39238c8c).

Exact comparison: 26 API-returned paths. Bounded source anchors: [`cli/src/cli/menus/providers.js`](https://github.com/decolua/9router/blob/ffc4f639c0fac6e697b6a57a7b991b02a1c78bd8/cli/src/cli/menus/providers.js) (+5/−0), [`open-sse/config/appConstants.js`](https://github.com/decolua/9router/blob/ffc4f639c0fac6e697b6a57a7b991b02a1c78bd8/open-sse/config/appConstants.js) (+75/−1), [`open-sse/config/providerModels.js`](https://github.com/decolua/9router/blob/ffc4f639c0fac6e697b6a57a7b991b02a1c78bd8/open-sse/config/providerModels.js) (+26/−8). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/antigravity-billing-header-rewrite.test.js`, `tests/unit/antigravity-claude-code-fake-429.test.js`, `tests/unit/antigravity-hermes-fake-429.test.js`, `tests/unit/antigravity-hermes-prompt-rewrites.test.js`, `tests/unit/antigravity-hermes-system-prompt-transform.test.js`, `tests/unit/antigravity-openclaw-prompt-rewrites.test.js`, `tests/unit/antigravity-prompt-rejection.test.js`, `tests/unit/gemini-4-hydrogen.test.js`, `tests/unit/gemini-long-decode.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5807 — already present

[fix(opencode): stop the free-lane dashboard probe from flagging the exit IP](https://github.com/decolua/9router/pull/5807). Exact source head `3f718d541c5aeb8affd901529661fb07a565583e`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...3f718d541c5aeb8affd901529661fb07a565583e).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 21](9router-freeze-pr-dispositions-0051-0075.md). No justified exact-head disposition located in the existing 1072 reports. Inspect the immutable diff against the frozen base and local main, including every changed file, then identify the concrete gap and test target.

Reconciliation: Exact-head already-present disposition is retained from 1073-nov26-pm4-prs.md row 2. Upstream changes only the anonymous OpenCode dashboard probe and its test. Local testRegistryOpenAIConnection returns valid before fetch for cfg.noAuth; registry opencode retains that flag. Authenticated OpenCode Go/Zen paths are separate. Historical report attributes existing unit verification; it does not identify an exact no-fetch test filename. That attribution is not a newly executed regression result.

The exact-head follow-up [1073-nov26-pm4-prs.md](1073-nov26-pm4-prs.md) supplies the reusable disposition missing from the freeze row.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/providers/registry/opencode.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/open-sse/providers/registry/opencode.js): same tracked blob on main and inspection checkout; main blob `7dbdb8cdbfb1f9d4445748736205ef80d2f00e05`, checkout blob `7dbdb8cdbfb1f9d4445748736205ef80d2f00e05`; [last path commit `789312c1fa7d8f6c7bc15cba3f4c1accf4595ce0`](https://github.com/bloodf/durindoor/commit/789312c1fa7d8f6c7bc15cba3f4c1accf4595ce0).

Exact comparison: 2 API-returned paths. Bounded source anchors: [`src/app/api/providers/[id]/test/testUtils.js`](https://github.com/decolua/9router/blob/3f718d541c5aeb8affd901529661fb07a565583e/src/app/api/providers/%5Bid%5D/test/testUtils.js) (+8/−4). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

### #5806 — already present

[fix(chat): propagate the real upstream status instead of relabelling 429 as 503](https://github.com/decolua/9router/pull/5806). Exact source head `6be08ee97fac92c1a8e5b990f334791300d44861`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...6be08ee97fac92c1a8e5b990f334791300d44861).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 22](9router-freeze-pr-dispositions-0051-0075.md). No justified exact-head disposition located in the existing 1072 reports. Inspect the immutable diff against the frozen base and local main, including every changed file, then identify the concrete gap and test target.

Reconciliation: Exact-head already-present disposition is retained from 1073-nov26-pm4-prs.md row 3. Local unavailableOutcome validates stored status, combines rate-limit blockers and uses last status rather than flattening exhaustion to 503. tests/unit/chat-exhausted-status.test.js covers non-model 4xx and Retry-After/429 through the chat surface. Local error-envelope normalization remains intentional; no second upstream resolver is needed for this disposition. The historical report records unit verification, not a run by this worker.

The exact-head follow-up [1073-nov26-pm4-prs.md](1073-nov26-pm4-prs.md) supplies the reusable disposition missing from the freeze row.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/sse/handlers/chat/singleModel/credentials.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/sse/handlers/chat/singleModel/credentials.js): same tracked blob on main and inspection checkout; main blob `a24a78a9adc7c942c56e64addc899690c79519fc`, checkout blob `a24a78a9adc7c942c56e64addc899690c79519fc`; [last path commit `2feee5c0719f7f5905544e220a61674354fb0b58`](https://github.com/bloodf/durindoor/commit/2feee5c0719f7f5905544e220a61674354fb0b58).

Exact comparison: 3 API-returned paths. Bounded source anchors: [`open-sse/utils/error.js`](https://github.com/decolua/9router/blob/6be08ee97fac92c1a8e5b990f334791300d44861/open-sse/utils/error.js) (+34/−2), [`src/sse/handlers/chat.js`](https://github.com/decolua/9router/blob/6be08ee97fac92c1a8e5b990f334791300d44861/src/sse/handlers/chat.js) (+6/−3). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

### #5805 — residual gap

[fix(antigravity): widen the identity rewrite beyond one exact sentence](https://github.com/decolua/9router/pull/5805). Exact source head `521c56875de66cd7e50bae8f4bf79c38c78728bf`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...521c56875de66cd7e50bae8f4bf79c38c78728bf).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 23](9router-freeze-pr-dispositions-0051-0075.md). Frozen comparison 09 records the two-file identity rewrite and local helper/executor overlap. The local identity suite covers two replacement strings plus an ordinary-prose guard; executor assertions cover the listed Hermes variants and unrelated identity guards ([verification](5805-existing-contract-verification.md)). Both focused commands were not collected because Vitest was absent, and comparison 09 does not enumerate every source literal. Remaining gap: recover/compare the full pinned literal fixture set and execute the focused suites.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/config/appConstants.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/open-sse/config/appConstants.js): same tracked blob on main and inspection checkout; main blob `4a7d4f39011df22aba0c19ea58eefb6bf8d634fc`, checkout blob `4a7d4f39011df22aba0c19ea58eefb6bf8d634fc`; [last path commit `9ee5beb9bc41bf18a3d4c5f30c905593ff2ac929`](https://github.com/bloodf/durindoor/commit/9ee5beb9bc41bf18a3d4c5f30c905593ff2ac929).

Exact comparison: 2 API-returned paths. Bounded source anchors: [`open-sse/config/appConstants.js`](https://github.com/decolua/9router/blob/521c56875de66cd7e50bae8f4bf79c38c78728bf/open-sse/config/appConstants.js) (+16/−1). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/translator/antigravity-prompt-rewrites.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5804 — residual gap

[fix(antigravity): do not cool the account on a detail-free 429](https://github.com/decolua/9router/pull/5804). Exact source head `b9de67f168bf9674521994a7e2c3a217c8217eb8`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...b9de67f168bf9674521994a7e2c3a217c8217eb8).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 24](9router-freeze-pr-dispositions-0051-0075.md). No justified exact-head disposition located in the existing 1072 reports. Inspect the immutable diff against the frozen base and local main, including every changed file, then identify the concrete gap and test target.

Reconciliation: The retrieved eight-file diff includes errorEventsRepo.js and an errorEvents DB table as well as request-scoped quota routing. Local providerHooks distinguishes noQuotaMetadata with authoritative reset/quota-signal guards; keep the existing partial 5804 port. Remaining slice: reconcile hashed-account error-event persistence, classification, bounded retention and disabled/failure behavior with local diagnostics; add offline DB/handler tests and retention/privacy documentation. The old request-scope port is not whole-PR evidence.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/executors/antigravity.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/open-sse/executors/antigravity.js): same tracked blob on main and inspection checkout; main blob `0b2d58bafeb31d33c335ec3eec6ec79de48ffa58`, checkout blob `0b2d58bafeb31d33c335ec3eec6ec79de48ffa58`; [last path commit `9e6174f1dde441caf4fd0c071082f6ad89d8bed4`](https://github.com/bloodf/durindoor/commit/9e6174f1dde441caf4fd0c071082f6ad89d8bed4).

Exact comparison: 8 API-returned paths. Bounded source anchors: [`open-sse/executors/antigravity.js`](https://github.com/decolua/9router/blob/b9de67f168bf9674521994a7e2c3a217c8217eb8/open-sse/executors/antigravity.js) (+26/−1), [`open-sse/services/accountFallback.js`](https://github.com/decolua/9router/blob/b9de67f168bf9674521994a7e2c3a217c8217eb8/open-sse/services/accountFallback.js) (+11/−1), [`src/lib/db/repos/errorEventsRepo.js`](https://github.com/decolua/9router/blob/b9de67f168bf9674521994a7e2c3a217c8217eb8/src/lib/db/repos/errorEventsRepo.js) (+124/−0). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: the reconciliation above names the remaining product/test/doc scope; retain its existing domain owner.

Pinned upstream case sources: `tests/translator/antigravity-429-detailfree.test.js`, `tests/unit/error-events.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5792 — residual gap

[Vnot production](https://github.com/decolua/9router/pull/5792). Exact source head `621383bf7e50b17af876326ed4413e2c7d4164a3`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...621383bf7e50b17af876326ed4413e2c7d4164a3).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0051-0075.md, line 30](9router-freeze-pr-dispositions-0051-0075.md). [Gateway review](1072-5792-existing-gateway-catalog.md), [operator review](1072-5792-existing-operator-and-package.md), and [transport report](1072-5792-model-test-transport-failures.md) cover portions of the 30-file diff; reconcile all remaining files and test targets before disposition.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [Dockerfile](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/Dockerfile): same tracked blob on main and inspection checkout; main blob `48d51114c4712ecc7cc46a9d400bf0939525d334`, checkout blob `48d51114c4712ecc7cc46a9d400bf0939525d334`; [last path commit `fe4b550e213c5fd0ce6482e1adfb380c539aa350`](https://github.com/bloodf/durindoor/commit/fe4b550e213c5fd0ce6482e1adfb380c539aa350).

Exact comparison: 30 API-returned paths. Bounded source anchors: [`open-sse/handlers/systemoneCore.js`](https://github.com/decolua/9router/blob/621383bf7e50b17af876326ed4413e2c7d4164a3/open-sse/handlers/systemoneCore.js) (+25/−4), [`open-sse/providers/pricing.js`](https://github.com/decolua/9router/blob/621383bf7e50b17af876326ed4413e2c7d4164a3/open-sse/providers/pricing.js) (+1/−0), [`open-sse/providers/registry/cloudflare-ai.js`](https://github.com/decolua/9router/blob/621383bf7e50b17af876326ed4413e2c7d4164a3/open-sse/providers/registry/cloudflare-ai.js) (+2/−0). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/ping-reasoning-models-3010.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5781 — residual gap

[fix(providers): drop retired Anthropic and OpenAI models](https://github.com/decolua/9router/pull/5781). Exact source head `3b3f36b3c91a6989ea68f2f4bb70257b574b6966`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...3b3f36b3c91a6989ea68f2f4bb70257b574b6966).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0076-0100.md, line 11](9router-freeze-pr-dispositions-0076-0100.md). [1072-retired-model-catalog-5781.md](1072-retired-model-catalog-5781.md), line 3, records a partial static-catalog removal port, preserving aliases, partner catalogs, pricing and capabilities. The pinned four-file diff also adds gpt-image-2.6-sunburst and changes registry/CLI ordering; that addition and default promotions are explicitly outside the earlier port. CHANGELOG is documentation. Compare those remaining additions with open-sse/providers/registry/openai.js and cli/src/cli/menus/providers.js. Target tests/unit/port9r-retired-model-catalog-5781.test.js for additions, CLI choices and preserved defaults. Whole-PR completion remains unproven. [Pinned complete diff](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...3b3f36b3c91a6989ea68f2f4bb70257b574b6966).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [CHANGELOG.md](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/CHANGELOG.md): same tracked blob on main and inspection checkout; main blob `0359f0c6ba9d5f680681f907c4d1c4f67773f8db`, checkout blob `0359f0c6ba9d5f680681f907c4d1c4f67773f8db`; [last path commit `55541b009ad645802736f19e4058182a39238c8c`](https://github.com/bloodf/durindoor/commit/55541b009ad645802736f19e4058182a39238c8c).

Exact comparison: 4 API-returned paths. Bounded source anchors: [`cli/src/cli/menus/providers.js`](https://github.com/decolua/9router/blob/3b3f36b3c91a6989ea68f2f4bb70257b574b6966/cli/src/cli/menus/providers.js) (+5/−5), [`open-sse/providers/registry/anthropic.js`](https://github.com/decolua/9router/blob/3b3f36b3c91a6989ea68f2f4bb70257b574b6966/open-sse/providers/registry/anthropic.js) (+2/−3), [`open-sse/providers/registry/openai.js`](https://github.com/decolua/9router/blob/3b3f36b3c91a6989ea68f2f4bb70257b574b6966/open-sse/providers/registry/openai.js) (+4/−8). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: no test file is returned for this patch; the retained gap requires a focused local regression target before implementation. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5780 — residual gap

[feat(nvidia): support Kimi K3.1 Pro, Step 5 Preview and the live NIM catalogue](https://github.com/decolua/9router/pull/5780). Exact source head `3b2341aa6eb0236b2171959ce418e0ce7f3166e2`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...3b2341aa6eb0236b2171959ce418e0ce7f3166e2).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0076-0100.md, line 12](9router-freeze-pr-dispositions-0076-0100.md). [1072-nvidia-existing-catalog-5780.md](1072-nvidia-existing-catalog-5780.md), line 3, records five NIM additions, authenticated discovery, restored registry head and tests/unit/port9r-nvidia-existing-catalog-5780.test.js. It excludes request whitelists, content flattening and reasoning. The pinned diff also changes capabilities, thinkingLevels, paramSupport, thinkingUnified, suggested-model non-chat filtering, provider-page text, locale literals, CHANGELOG and unit/real test definitions. Local paramSupport has NVIDIA drop rules rather than the pinned allowParams/flattenContentRoles machinery. Resolve strict effort enums, output caps, unknown-model fallback, user-image preservation and suggested-catalog filtering in tests/unit/nvidia-params.test.js and nvidia-suggested-models.test.js. Catalog parity does not prove these parts; real tests were not run. [Pinned complete diff](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...3b2341aa6eb0236b2171959ce418e0ce7f3166e2).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [CHANGELOG.md](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/CHANGELOG.md): same tracked blob on main and inspection checkout; main blob `0359f0c6ba9d5f680681f907c4d1c4f67773f8db`, checkout blob `0359f0c6ba9d5f680681f907c4d1c4f67773f8db`; [last path commit `55541b009ad645802736f19e4058182a39238c8c`](https://github.com/bloodf/durindoor/commit/55541b009ad645802736f19e4058182a39238c8c).

Exact comparison: 45 API-returned paths. Bounded source anchors: [`open-sse/providers/capabilities.js`](https://github.com/decolua/9router/blob/3b2341aa6eb0236b2171959ce418e0ce7f3166e2/open-sse/providers/capabilities.js) (+23/−0), [`open-sse/providers/registry/nvidia.js`](https://github.com/decolua/9router/blob/3b2341aa6eb0236b2171959ce418e0ce7f3166e2/open-sse/providers/registry/nvidia.js) (+9/−0), [`open-sse/providers/thinkingLevels.js`](https://github.com/decolua/9router/blob/3b2341aa6eb0236b2171959ce418e0ce7f3166e2/open-sse/providers/thinkingLevels.js) (+6/−0). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/translator/real/nvidia-thinking.e2e.test.js`, `tests/unit/nvidia-params.test.js`, `tests/unit/nvidia-suggested-models.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5771 — residual gap

[feat(observability): per-API-key usage and cost metrics via OpenTelemetry (OTLP push + optional /metrics)](https://github.com/decolua/9router/pull/5771). Exact source head `1cf58c3b9b18b72214e8aebdeba30737710cab12`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...1cf58c3b9b18b72214e8aebdeba30737710cab12).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0076-0100.md, line 15](9router-freeze-pr-dispositions-0076-0100.md). [open-prs-nov25-01.md](open-prs-nov25-01.md), row 10, line 18, previously says not applicable because OTEL is new. Absence does not justify exclusion. The pinned 12-file diff adds OTLP/Prometheus configuration/auth, instrumentation startup, usage persistence, successful/failed/unsaved accounting, chat request-detail hooks, environment docs, package dependencies and two test files. Gap is per-key usage/cost export alongside src/app/api/monitoring/metrics/route.js. Plan src/lib/observability/metrics.js and metricsConfig.js with tests/unit/otel-metrics-config.test.js and otel-metrics-recording.test.js for auth, disabled mode, bounded labels, costs and exactly-once accounting. Startup, dependencies and gateway hooks remain in scope. [Pinned complete diff](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...1cf58c3b9b18b72214e8aebdeba30737710cab12).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [.env.example](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/.env.example): differs between main and inspection checkout; main blob `ade8949d92d21980007b94720bae4e1d3f2a2bfb`, checkout blob `35ac176f82caed439f36d2a024316c552a75e176`; [last path commit `59c4cfb6b84bc8cc30fc68948cb1cef1c654233c`](https://github.com/bloodf/durindoor/commit/59c4cfb6b84bc8cc30fc68948cb1cef1c654233c).

Exact comparison: 12 API-returned paths. Bounded source anchors: [`open-sse/config/runtimeConfig.js`](https://github.com/decolua/9router/blob/1cf58c3b9b18b72214e8aebdeba30737710cab12/open-sse/config/runtimeConfig.js) (+2/−1), [`open-sse/handlers/chatCore.js`](https://github.com/decolua/9router/blob/1cf58c3b9b18b72214e8aebdeba30737710cab12/open-sse/handlers/chatCore.js) (+3/−0), [`open-sse/handlers/chatCore/requestDetail.js`](https://github.com/decolua/9router/blob/1cf58c3b9b18b72214e8aebdeba30737710cab12/open-sse/handlers/chatCore/requestDetail.js) (+3/−0). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/otel-metrics-config.test.js`, `tests/unit/otel-metrics-recording.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5758 — residual gap

[Provider Account Auto Ordering](https://github.com/decolua/9router/pull/5758). Exact source head `7fdfe8f15aead4119d3c00eaf83693338064a222`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...7fdfe8f15aead4119d3c00eaf83693338064a222).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0076-0100.md, line 17](9router-freeze-pr-dispositions-0076-0100.md). [open-prs-nov25-01.md](open-prs-nov25-01.md), row 12, line 20, previously excludes new account ordering. The pinned 17-file diff adds quota snapshots/windows, provider-usage refresh, API/settings validation, startup scheduling, selection strategies in src/sse/services/auth.js, provider UI, Select behavior and six unit files. The report does not establish local quota-window ordering parity. Target tests/unit/account-ordering-routing.test.js, account-ordering-settings.test.js and account-quota-windows.test.js for stale/missing snapshots, stable ties, allowed-account filtering and lifecycle/configuration; include provider-usage and UI selection coverage. All feature parts remain candidates. [Pinned complete diff](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...7fdfe8f15aead4119d3c00eaf83693338064a222).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js): same tracked blob on main and inspection checkout; main blob `ec4f4408f3215406e1766951163d5b0ec3946ba9`, checkout blob `ec4f4408f3215406e1766951163d5b0ec3946ba9`; [last path commit `fe4b550e213c5fd0ce6482e1adfb380c539aa350`](https://github.com/bloodf/durindoor/commit/fe4b550e213c5fd0ce6482e1adfb380c539aa350).

Exact comparison: 17 API-returned paths. Bounded source anchors: [`src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js`](https://github.com/decolua/9router/blob/7fdfe8f15aead4119d3c00eaf83693338064a222/src/app/%28dashboard%29/dashboard/providers/%5Bid%5D/ConnectionRow.js) (+10/−3), [`src/app/(dashboard)/dashboard/providers/[id]/page.js`](https://github.com/decolua/9router/blob/7fdfe8f15aead4119d3c00eaf83693338064a222/src/app/%28dashboard%29/dashboard/providers/%5Bid%5D/page.js) (+188/−48), [`src/app/api/provider-quota-windows/route.js`](https://github.com/decolua/9router/blob/7fdfe8f15aead4119d3c00eaf83693338064a222/src/app/api/provider-quota-windows/route.js) (+15/−0). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/account-ordering-routing.test.js`, `tests/unit/account-ordering-settings.test.js`, `tests/unit/account-ordering.test.js`, `tests/unit/account-quota-windows.test.js`, `tests/unit/provider-account-strategy-ui.test.js`, `tests/unit/provider-usage-collection.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5755 — residual gap

[Reduce Docker build time and image size](https://github.com/decolua/9router/pull/5755). Exact source head `56c241cb77b6a84d4a3842980611ffc30e1001c2`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...56c241cb77b6a84d4a3842980611ffc30e1001c2).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0076-0100.md, line 19](9router-freeze-pr-dispositions-0076-0100.md). [open-prs-nov25-01.md](open-prs-nov25-01.md), row 13, line 21, previously excludes Docker-only changes. Pinned one-file diff uses COPY --chown instead of recursive image-tree chown and changes data-directory/link command grouping. Local Dockerfile still recursively chowns /app, but its standalone dependency closure differs. Adapt ownership to local standalone/package/mitmToolHosts copies while preserving writable data and runtime user; do not copy upstream dependency paths blindly. Target tests/unit/docker-runtime-ownership.test.js for this contract. Any size/build-time claim needs separate disposable-builder measurement. No speedup measured; performance is not an exclusion. [Pinned complete diff](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...56c241cb77b6a84d4a3842980611ffc30e1001c2).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [Dockerfile](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/Dockerfile): same tracked blob on main and inspection checkout; main blob `48d51114c4712ecc7cc46a9d400bf0939525d334`, checkout blob `48d51114c4712ecc7cc46a9d400bf0939525d334`; [last path commit `fe4b550e213c5fd0ce6482e1adfb380c539aa350`](https://github.com/bloodf/durindoor/commit/fe4b550e213c5fd0ce6482e1adfb380c539aa350).

Exact comparison: 1 API-returned paths. Bounded source anchors: [`Dockerfile`](https://github.com/decolua/9router/blob/56c241cb77b6a84d4a3842980611ffc30e1001c2/Dockerfile) (+14/−14). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: no test file is returned for this patch; the retained gap requires a focused local regression target before implementation. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5754 — residual gap

[API Key with Restrict Account Use](https://github.com/decolua/9router/pull/5754). Exact source head `43d49d2258e6a9206476424ccca62b0b520c96b9`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...43d49d2258e6a9206476424ccca62b0b520c96b9).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0076-0100.md, line 20](9router-freeze-pr-dispositions-0076-0100.md). [1072-account-scope-residuals.md](1072-account-scope-residuals.md), line 3 and disposition below it, records existing enforcement; no account-scope port. Local zero relation rows mean unrestricted and last-selected-account deletion is blocked, so upstream restricted-empty deny-all cannot replace that contract. The pinned 52-file diff also includes #5758 ordering/quota windows, key DB migration/CRUD, endpoint account/model picker UI, shared selectors, credential selection, Gemini v1beta, chat/embeddings/fetch/image/search/STT/System One/TTS/video handlers and systemoneRouter request propagation. It includes fetch success-clearing and xAI video test definitions. The earlier audit excludes ordering/windows and picker presentation. Resolve these independently against src/sse/services/auth.js, key management and every handler. Test targets include api-key-provider-account-scope.test.js, api-key-provider-account-noauth.test.js, account-quota-windows.test.js, key-access-handlers.test.js, model-select-account-scope.test.js, fetch-success-clears-account.test.js and xai-video-handler.test.js under tests/unit/. Whole-PR completion remains unproven. [Pinned complete diff](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...43d49d2258e6a9206476424ccca62b0b520c96b9).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js): same tracked blob on main and inspection checkout; main blob `ec4f4408f3215406e1766951163d5b0ec3946ba9`, checkout blob `ec4f4408f3215406e1766951163d5b0ec3946ba9`; [last path commit `fe4b550e213c5fd0ce6482e1adfb380c539aa350`](https://github.com/bloodf/durindoor/commit/fe4b550e213c5fd0ce6482e1adfb380c539aa350).

Exact comparison: 52 API-returned paths. Bounded source anchors: [`src/app/(dashboard)/dashboard/endpoint/EndpointPageClient.js`](https://github.com/decolua/9router/blob/43d49d2258e6a9206476424ccca62b0b520c96b9/src/app/%28dashboard%29/dashboard/endpoint/EndpointPageClient.js) (+1/−1), [`src/app/(dashboard)/dashboard/endpoint/components/AccountSelectModal.js`](https://github.com/decolua/9router/blob/43d49d2258e6a9206476424ccca62b0b520c96b9/src/app/%28dashboard%29/dashboard/endpoint/components/AccountSelectModal.js) (+92/−0), [`src/app/(dashboard)/dashboard/endpoint/components/KeyAccessControls.js`](https://github.com/decolua/9router/blob/43d49d2258e6a9206476424ccca62b0b520c96b9/src/app/%28dashboard%29/dashboard/endpoint/components/KeyAccessControls.js) (+114/−8). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/account-ordering-routing.test.js`, `tests/unit/account-ordering-settings.test.js`, `tests/unit/account-ordering.test.js`, `tests/unit/account-quota-windows.test.js`, `tests/unit/fetch-success-clears-account.test.js`, `tests/unit/key-access-handlers.test.js`, `tests/unit/key-access-migration.test.js`, `tests/unit/key-access.test.js`, `tests/unit/key-account-access-ui.test.js`, `tests/unit/key-account-routes.test.js`, `tests/unit/key-account-routing.test.js`, `tests/unit/model-select-account-scope.test.js`, `tests/unit/provider-account-strategy-ui.test.js`, `tests/unit/provider-usage-collection.test.js`, `tests/unit/xai-video-handler.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5742 — residual gap

[feat(codex): per-connection Ultrafast toggle in quota tracker](https://github.com/decolua/9router/pull/5742). Exact source head `8836166c105effc95450525d444b335e5cac584e`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...8836166c105effc95450525d444b335e5cac584e).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0076-0100.md, line 24](9router-freeze-pr-dispositions-0076-0100.md). [open-prs-nov25-01.md](open-prs-nov25-01.md), row 17, line 25, previously excludes a new toggle. Pinned eight-path diff adds Codex registry ultrafast markers, account/provider UI and usage-limit controls, safe client credential projection, tier precedence/chat dispatch, codex-fast-capacity tests and a tests/node_modules link change. Local executor model/service-tier behavior does not prove per-account opt-in. Target tests/unit/codex-fast-capacity.test.js for explicit client tier winning, eligible/ineligible models, account Ultrafast before Fast, disabled defaults and safe projection. Verify UI persistence separately. The dependency symlink is not portable and must not be imported. [Pinned complete diff](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...8836166c105effc95450525d444b335e5cac584e).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/providers/registry/codex.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/open-sse/providers/registry/codex.js): same tracked blob on main and inspection checkout; main blob `878e4268f5894a15881b97f6eebe1c951c356d85`, checkout blob `878e4268f5894a15881b97f6eebe1c951c356d85`; [last path commit `906e3e668c468c27fb4c747be50d2f03a6eb8da3`](https://github.com/bloodf/durindoor/commit/906e3e668c468c27fb4c747be50d2f03a6eb8da3).

Exact comparison: 8 API-returned paths. Bounded source anchors: [`open-sse/providers/registry/codex.js`](https://github.com/decolua/9router/blob/8836166c105effc95450525d444b335e5cac584e/open-sse/providers/registry/codex.js) (+7/−0), [`src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js`](https://github.com/decolua/9router/blob/8836166c105effc95450525d444b335e5cac584e/src/app/%28dashboard%29/dashboard/providers/%5Bid%5D/ConnectionRow.js) (+18/−1), [`src/app/(dashboard)/dashboard/providers/[id]/page.js`](https://github.com/decolua/9router/blob/8836166c105effc95450525d444b335e5cac584e/src/app/%28dashboard%29/dashboard/providers/%5Bid%5D/page.js) (+62/−0). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/codex-fast-capacity.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5733 — residual gap

[fix(antigravity): strip Claude Code stock sentences that trigger fake 429 RESOURCE_EXHAUSTED](https://github.com/decolua/9router/pull/5733). Exact source head `063c394fa416b613b6160b225f2828e47cf75f4e`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...063c394fa416b613b6160b225f2828e47cf75f4e).

Retained disposition: **pending, not evaluated; found only in inventories**, from [1073-nov25-pm.md, line 686](1073-nov25-pm.md). The prior row contains no behavioral evidence; inventory membership is not closure.

Reconciliation: Previously inventory-only. The recovered three-file diff adds stock-sentence deletion and Antigravity identity replacement plus two test files. Local appConstants.js lines 216–225 already contains exact sentence deletions, a broader provenance rewrite and a generic coding-assistant identity; local #5847 tests cover prompt/executor behavior. These replacement outputs differ from the upstream Antigravity identity. Bound this slice to the full pinned literal fixture set, ordinary-prose preservation and OpenAI-to-Antigravity dispatch; extend tests/unit/port-5847-antigravity-system-prompt.test.js and document the intentional identity text. Sign-in owner must decide applicability; no live false-429 proof is inferred.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/config/appConstants.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/open-sse/config/appConstants.js): same tracked blob on main and inspection checkout; main blob `4a7d4f39011df22aba0c19ea58eefb6bf8d634fc`, checkout blob `4a7d4f39011df22aba0c19ea58eefb6bf8d634fc`; [last path commit `9ee5beb9bc41bf18a3d4c5f30c905593ff2ac929`](https://github.com/bloodf/durindoor/commit/9ee5beb9bc41bf18a3d4c5f30c905593ff2ac929).

Exact comparison: 3 API-returned paths. Bounded source anchors: [`open-sse/config/appConstants.js`](https://github.com/decolua/9router/blob/063c394fa416b613b6160b225f2828e47cf75f4e/open-sse/config/appConstants.js) (+26/−1). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: the reconciliation above names the remaining product/test/doc scope; retain its existing domain owner.

Pinned upstream case sources: `tests/unit/antigravity-billing-header-rewrite.test.js`, `tests/unit/antigravity-claude-code-fake-429.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5731 — residual gap

[feat(providers): custom outbound headers for compatible nodes (core)](https://github.com/decolua/9router/pull/5731). Exact source head `96ad0cad403aabcf79e23e3721265f04ea36cb56`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...96ad0cad403aabcf79e23e3721265f04ea36cb56).

Retained disposition: **port candidate**, from [9router-freeze-pr-dispositions-0076-0100.md, line 28](9router-freeze-pr-dispositions-0076-0100.md). [open-prs-nov25-01.md](open-prs-nov25-01.md), row 21, line 29, previously excludes additive custom headers. Pinned 19-file diff adds bounded schema/denylist, API-key substitution/masking, node persistence/CRUD/validation, credential propagation, chat/embedding dispatch, model listing/probing, provider validation, translator-send routes and two unit files. Local nodesRepo/default executor and these API boundaries are integration targets. Target tests/unit/compatible-custom-headers.test.js and compatible-custom-headers-routes.test.js for unsafe/reserved headers, limits, secret masking, substitution and every dispatch/probe route. Non-chat paths remain in scope. [Pinned complete diff](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...96ad0cad403aabcf79e23e3721265f04ea36cb56).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/config/customHeaders.js](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/open-sse/config/customHeaders.js): inspection-checkout-only; not proved on main; main blob `absent`, checkout blob `7ae4cbf6961f25c4901138f69ec08952db51f069`; [last path commit `6e65922c74325042d690a25c950ab19619395673`](https://github.com/bloodf/durindoor/commit/6e65922c74325042d690a25c950ab19619395673).

Exact comparison: 19 API-returned paths. Bounded source anchors: [`open-sse/config/customHeaders.js`](https://github.com/decolua/9router/blob/96ad0cad403aabcf79e23e3721265f04ea36cb56/open-sse/config/customHeaders.js) (+47/−0), [`open-sse/executors/default.js`](https://github.com/decolua/9router/blob/96ad0cad403aabcf79e23e3721265f04ea36cb56/open-sse/executors/default.js) (+5/−0), [`open-sse/handlers/chatCore.js`](https://github.com/decolua/9router/blob/96ad0cad403aabcf79e23e3721265f04ea36cb56/open-sse/handlers/chatCore.js) (+3/−1). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/unit/compatible-custom-headers-routes.test.js`, `tests/unit/compatible-custom-headers.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5727 — residual gap

[WARP hop engine: rotate outbound /64 on rate limits (from openhop)](https://github.com/decolua/9router/pull/5727). Exact source head `d1cb1edb27a40d8c9f9b505e68871d23ba549849`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...d1cb1edb27a40d8c9f9b505e68871d23ba549849).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0076-0100.md, line 32](9router-freeze-pr-dispositions-0076-0100.md). [open-prs-nov25-01.md](open-prs-nov25-01.md), row 25, line 33, previously excludes an absent WARP engine. Pinned ten-file diff includes wgcf/wireproxy setup/child lifecycle, registration/profile rollback/readiness, hop/status APIs, proxy-pool CRUD/dashboard, connectionProxy integration, chat limit-triggered hop/retry and tests/warp-hopper.test.mjs. It intentionally obtains fresh network identities after quota errors; root planning needs an explicit disposition on that behavior rather than absence-only exclusion. Review the full engine plus pool edits against src/lib/network/connectionProxy.js and src/sse/handlers/chat.js. Any permitted lifecycle-only slice needs offline mocked process/readiness/rollback and pool-validation tests. No setup script, rotation, listener or implementation ran. [Pinned complete diff](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...d1cb1edb27a40d8c9f9b505e68871d23ba549849).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/app/(dashboard)/dashboard/proxy-pools/page.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/app/(dashboard)/dashboard/proxy-pools/page.js): same tracked blob on main and inspection checkout; main blob `42bab3a19e10a203725296ca497f0edebb36907d`, checkout blob `42bab3a19e10a203725296ca497f0edebb36907d`; [last path commit `31cfbb7d70c151139d06dc5e23d6c15d8f4812ae`](https://github.com/bloodf/durindoor/commit/31cfbb7d70c151139d06dc5e23d6c15d8f4812ae).

Exact comparison: 10 API-returned paths. Bounded source anchors: [`src/app/(dashboard)/dashboard/proxy-pools/page.js`](https://github.com/decolua/9router/blob/d1cb1edb27a40d8c9f9b505e68871d23ba549849/src/app/%28dashboard%29/dashboard/proxy-pools/page.js) (+115/−0), [`src/app/api/proxy-pools/[id]/route.js`](https://github.com/decolua/9router/blob/d1cb1edb27a40d8c9f9b505e68871d23ba549849/src/app/api/proxy-pools/%5Bid%5D/route.js) (+10/−1), [`src/app/api/proxy-pools/route.js`](https://github.com/decolua/9router/blob/d1cb1edb27a40d8c9f9b505e68871d23ba549849/src/app/api/proxy-pools/route.js) (+5/−2). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/warp-hopper.test.mjs`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5725 — residual gap

[fix(opencode): bypass free-tier client fingerprint gates for non-OpenCode apps](https://github.com/decolua/9router/pull/5725). Exact source head `68470e531768dcfeba095cda24ebd50b25ed5905`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...68470e531768dcfeba095cda24ebd50b25ed5905).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0076-0100.md, line 33](9router-freeze-pr-dispositions-0076-0100.md). [open-prs-nov25-01-port-1.md](open-prs-nov25-01-port-1.md), source row 26, line 14, says not ported (declined): tool aliases and per-application anonymous quota pools were rejected as bypass behavior. Preserve that decision. It also explicitly leaves unrelated allowedDevOrigins development configuration unported without an applicability reason. That separate Next configuration delta remains unresolved. The immutable comparison adds allowedDevOrigins for 127.0.0.1 and localhost in next.config.mjs; the local file has no such setting. Development HMR acceptance remains unproven. Target tests/unit/next-development-origins.test.js if a supported development gap is established. Declining provider behavior does not silently complete unrelated files. [Pinned complete diff](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...68470e531768dcfeba095cda24ebd50b25ed5905).

Local responsible paths and provenance (existence is not behavioral equivalence):

- [next.config.mjs](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/next.config.mjs): same tracked blob on main and inspection checkout; main blob `6941f48b2d1679687a18075c986f8a49a9cefc11`, checkout blob `6941f48b2d1679687a18075c986f8a49a9cefc11`; [last path commit `9ee5beb9bc41bf18a3d4c5f30c905593ff2ac929`](https://github.com/bloodf/durindoor/commit/9ee5beb9bc41bf18a3d4c5f30c905593ff2ac929).

Exact comparison: 6 API-returned paths. Bounded source anchors: [`open-sse/executors/opencode.js`](https://github.com/decolua/9router/blob/68470e531768dcfeba095cda24ebd50b25ed5905/open-sse/executors/opencode.js) (+30/−10), [`open-sse/utils/opencodeFingerprint.js`](https://github.com/decolua/9router/blob/68470e531768dcfeba095cda24ebd50b25ed5905/open-sse/utils/opencodeFingerprint.js) (+46/−1). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/translator/__snapshots__/golden-url-header.test.js.snap`, `tests/unit/opencode-fingerprint.test.js`, `tests/unit/opencode-session.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5702 — residual gap

[Rebase fork changes onto v0.5.119](https://github.com/decolua/9router/pull/5702). Exact source head `37ff0d9899fc7a39e02bf1c7ea9687e5c0c97580`; base `5ae63d22847e07042e235b40e1d926b65e509013`. [Immutable full comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...37ff0d9899fc7a39e02bf1c7ea9687e5c0c97580).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0101-0125.md, line 16](9router-freeze-pr-dispositions-0101-0125.md). [1073-nov25-pm.md, line 636](1073-nov25-pm.md). Prior port candidate remains open. Recorded diff exceeds 20,000 lines / 188 files; source comparison is incomplete. Scope includes Claude CLI executor/registry/accounts API, scheduling, quota reset webhooks, API-key usage grouping, chatgpt-web removal, custom-server.js, cli/package.json, Docker/K8s packaging and other changed files. See also 1072-close-verify-2.md, line 62 and 1072-close-v2-port-5.md, line 11. Required: complete pinned per-file comparison across src/, open-sse/, cli/ and deployment files; test targets CLI account lifecycle, scheduling/webhooks, usage grouping and retained provider routing. No blanket new-subsystem exclusion. Immutable compare HTTP 403 leaves complete scope/proof unknown.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [.env.example](https://github.com/bloodf/durindoor/blob/4b15bd8ebf366269e51ffb420bf30428da05c48e/.env.example): differs between main and inspection checkout; main blob `ade8949d92d21980007b94720bae4e1d3f2a2bfb`, checkout blob `35ac176f82caed439f36d2a024316c552a75e176`; [last path commit `59c4cfb6b84bc8cc30fc68948cb1cef1c654233c`](https://github.com/bloodf/durindoor/commit/59c4cfb6b84bc8cc30fc68948cb1cef1c654233c).

Exact comparison: 219 API-returned paths. Bounded source anchors: [`cli/package.json`](https://github.com/decolua/9router/blob/37ff0d9899fc7a39e02bf1c7ea9687e5c0c97580/cli/package.json) (+2/−2), [`open-sse/config/claudeCli.js`](https://github.com/decolua/9router/blob/37ff0d9899fc7a39e02bf1c7ea9687e5c0c97580/open-sse/config/claudeCli.js) (+302/−0), [`open-sse/executors/chatgpt-web.js`](https://github.com/decolua/9router/blob/37ff0d9899fc7a39e02bf1c7ea9687e5c0c97580/open-sse/executors/chatgpt-web.js) (+0/−244). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: Use the retained gap and responsible paths above; compare every listed non-test hunk before adapting only the missing behavior. Preserve earlier partial ports and intentional exclusions. Add or execute focused user-visible regression cases for the stated residual, and document the resulting behavior/intentional differences with its existing owner.

Pinned upstream case sources: `tests/real/claude-cli.real.test.js`, `tests/unit/agent-skills.test.js`, `tests/unit/api-key-usage-bucket-id.test.js`, `tests/unit/api-key-usage-combo-groups.test.js`, `tests/unit/api-key-usage-csv.test.js`, `tests/unit/api-key-usage-series.test.js`, `tests/unit/claude-cli-account-check.test.js`, `tests/unit/claude-cli-account-repair.test.js`, `tests/unit/claude-cli-admission-relay.test.js`, `tests/unit/claude-cli-admission.test.js`, `tests/unit/claude-cli-combo-e2e.test.js`, `tests/unit/claude-cli-disabled-provider.test.js`, `tests/unit/claude-cli-executor.test.js`, `tests/unit/claude-cli-infisical-seed.test.js`, `tests/unit/claude-cli-keepalive-e2e.test.js`, `tests/unit/claude-cli-model-limits.test.js`, `tests/unit/claude-cli-output-ceiling.test.js`, `tests/unit/claude-cli-quota-exhausted.test.js`, `tests/unit/claude-cli-quota.test.js`, `tests/unit/claude-cli-rate-limits.test.js`, `tests/unit/claude-cli-replay.test.js`, `tests/unit/claude-cli-request-support.test.js`, `tests/unit/claude-cli-schedule-only.test.js`, `tests/unit/claude-cli-session-executor.test.js`, `tests/unit/claude-cli-sessions.test.js`, `tests/unit/claude-cli-structured-executor.test.js`, `tests/unit/claude-cli-structured-output.test.js`, `tests/unit/claude-cli-tools.test.js`, `tests/unit/claude-cloaking.test.js`, `tests/unit/codex-effort-suffix.test.js`, `tests/unit/combo-body-error-fallback.test.js`, `tests/unit/concurrency-gate.test.js`, `tests/unit/dashboard-guard.test.js`, `tests/unit/forced-sse-client-format.test.js`, `tests/unit/keepalive-status.test.js`, `tests/unit/local-request-peer-trust-3294.test.js`, `tests/unit/model-effort-save-apply.test.js`, `tests/unit/model-effort-ui.test.js`, `tests/unit/model-effort.test.js`, `tests/unit/observability-gate.test.js`, `tests/unit/provider-auth-types.test.js`, `tests/unit/quota-autoping-cron.test.js`, `tests/unit/quota-grouped-view.test.js`, `tests/unit/quota-reset-core.test.js`, `tests/unit/quota-reset-notifier.test.js`, `tests/unit/quota-reset-persistence.test.js`, `tests/unit/quota-reset-route.test.js`, `tests/unit/quota-reset-settings.test.js`, `tests/unit/request-details-payloads.test.js`, `tests/unit/request-details-tab.test.js`, `tests/unit/routed-usage.test.js`, `tests/unit/security-audit.test.js`, `tests/unit/stream-tool-call-record.test.js`, `tests/unit/unlisted-models.test.js`, `tests/unit/upstream-body-error.test.js`, `tests/unit/usage-api-key-combo.test.js`, `tests/unit/usage-stats-no-raw-keys.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5684 — residual gap

[feat(quota): add Antigravity auto-ping service and dashboard controls](https://github.com/decolua/9router/pull/5684). Exact source head `4e9bfccaf90dfe0a230b39579201f5e98f3c33e6`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...4e9bfccaf90dfe0a230b39579201f5e98f3c33e6).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0101-0125.md, line 20](9router-freeze-pr-dispositions-0101-0125.md). [open-prs-nov25-01.md, line 42](open-prs-nov25-01.md). Prior not applicable verdict describes additive Antigravity auto-ping rather than a verified exclusion. Scope is service plus dashboard controls; local auto-ping is in src/shared/services/quotaAutoPing.js and src/shared/constants/config.js. Required pinned comparison must cover scheduling, persisted configuration, dashboard enable/disable and quota effects; test target tests/unit/antigravity-auto-ping.test.js. HTTP 403 prevents establishing complete diff scope; absence alone is not closure.

Reconciliation: The earlier HTTP 403 retrieval gap is removed: the exact response contains eight files including scheduler, startup opt-in, settings, dashboard/usage controls and quota-auto-ping tests. Local config currently declares Claude/Codex quota auto-ping, not an Antigravity entry. Bound proposed work to an explicitly opt-in Antigravity schedule with quota-window reset eligibility, blocking-quota suppression, minimum interval and disable/restart tests; document that ping consumes quota. Retain Sign-in ownership; no scheduler or provider request was run.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js): same tracked blob on main and inspection checkout; main blob `ec4f4408f3215406e1766951163d5b0ec3946ba9`, checkout blob `ec4f4408f3215406e1766951163d5b0ec3946ba9`; [last path commit `fe4b550e213c5fd0ce6482e1adfb380c539aa350`](https://github.com/bloodf/durindoor/commit/fe4b550e213c5fd0ce6482e1adfb380c539aa350).

Exact comparison: 8 API-returned paths. Bounded source anchors: [`src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js`](https://github.com/decolua/9router/blob/4e9bfccaf90dfe0a230b39579201f5e98f3c33e6/src/app/%28dashboard%29/dashboard/providers/%5Bid%5D/ConnectionRow.js) (+3/−1), [`src/app/(dashboard)/dashboard/providers/[id]/page.js`](https://github.com/decolua/9router/blob/4e9bfccaf90dfe0a230b39579201f5e98f3c33e6/src/app/%28dashboard%29/dashboard/providers/%5Bid%5D/page.js) (+1/−0), [`src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js`](https://github.com/decolua/9router/blob/4e9bfccaf90dfe0a230b39579201f5e98f3c33e6/src/app/%28dashboard%29/dashboard/usage/components/ProviderLimits/index.js) (+7/−2). The immutable comparison above supplies the remaining paths; no exhaustive hunk-equivalence claim.

Next bounded evidence slice: the reconciliation above names the remaining product/test/doc scope; retain its existing domain owner.

Pinned upstream case sources: `tests/unit/quota-auto-ping.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

### #5678 — residual gap

[fix(synthetic): icon, model import button, weekly credit quota](https://github.com/decolua/9router/pull/5678). Exact source head `bedf140d74065f94eecaa22b3be46cf26fc6f55a`; base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. [Immutable full comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...bedf140d74065f94eecaa22b3be46cf26fc6f55a).

Retained disposition: **unresolved**, from [9router-freeze-pr-dispositions-0101-0125.md, line 21](9router-freeze-pr-dispositions-0101-0125.md). [open-prs-nov25-01.md, line 43](open-prs-nov25-01.md). Prior already present row proves weekly quota handling in open-sse/services/usage/synthetic.js and artwork in public/providers/synthetic.svg, but explicitly leaves the model-import button as upstream dashboard UI. Full PR parity is not established. Gap: compare Synthetic model-import behavior with src/app/(dashboard)/dashboard/providers/[id]/page.js and its current Cline-only flow; test target tests/unit/synthetic-model-import.test.js. Preserve proven quota/icon evidence; immutable diff is unavailable with HTTP 403.

Reconciliation: The earlier HTTP 403 retrieval gap is removed: the exact four-file diff covers Synthetic weekly usage, provider PNG, model-import button and usage tests. Preserve recorded weekly-quota/SVG coverage. The remaining product slice is active Synthetic connection model import, with no-connection/disabled/error cases and imported-catalog deduplication, plus provider UI documentation. No artwork filename equivalence is used to close the button behavior.

Local responsible paths and provenance (existence is not behavioral equivalence):

- [open-sse/services/usage/synthetic.js](https://github.com/bloodf/durindoor/blob/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492/open-sse/services/usage/synthetic.js): same tracked blob on main and inspection checkout; main blob `4b6d9d67dcd61ed087ce0b535576b98617518831`, checkout blob `4b6d9d67dcd61ed087ce0b535576b98617518831`; [last path commit `54c276d5b41bb8f67780175add8191a32fc78a94`](https://github.com/bloodf/durindoor/commit/54c276d5b41bb8f67780175add8191a32fc78a94).

Exact comparison: 4 API-returned paths. Bounded source anchors: [`open-sse/services/usage/synthetic.js`](https://github.com/decolua/9router/blob/bedf140d74065f94eecaa22b3be46cf26fc6f55a/open-sse/services/usage/synthetic.js) (+26/−0), [`src/app/(dashboard)/dashboard/providers/[id]/page.js`](https://github.com/decolua/9router/blob/bedf140d74065f94eecaa22b3be46cf26fc6f55a/src/app/%28dashboard%29/dashboard/providers/%5Bid%5D/page.js) (+2/−2). The immutable comparison above is the source for the remaining paths; this report does not certify every hunk as equivalent.

Next bounded evidence slice: the reconciliation above names the remaining product/test/doc scope; retain its existing domain owner.

Pinned upstream case sources: `tests/unit/synthetic-usage.test.js`. These are pinned case-source paths, not executed or exhaustively reviewed fixtures.

## Ancillary #5912: deployment trust and SSRF boundaries

Source head `3e094d7e9ff37f3da94786bda981d8018def64b0`, base `5ae63d22847e07042e235b40e1d926b65e509013`; [immutable four-file comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...3e094d7e9ff37f3da94786bda981d8018def64b0). This is ancillary L01 evidence and is excluded from the 50-object disposition counts.

Upstream search derives a trusted origin from providerConfig.baseUrl and passes it to fetchPublic. The guard bypasses assertPublicUrlResolved whenever a target matches that origin, both initially and on redirects. Redirects leaving the trusted origin still receive the public-only check. Therefore “every redirect is guarded” must not be read as “every redirect is public-only”: same-origin private redirects remain exempt. Skipping the whole public-URL assertion also skips validations bundled in that assertion; an origin match alone does not establish who can configure the URL or whether the scheme/userinfo and destination are appropriate.

Local [search dispatch](../../../open-sse/handlers/search/index.js) already distinguishes registry/administrator defaults from caller provider_options.baseUrl using [search callers](../../../open-sse/handlers/search/callers.js). Caller overrides go through [fetchPublic](../../../src/shared/utils/ssrfGuard.js), with DNS/literal checks on each redirect and injected proxy dispatch. Stored-credential requests additionally enforce configured destination binding before dispatch and at each redirect. The trusted keyless path intentionally retains platform redirect behavior; that differs from upstream's per-hop origin/public check and deserves explicit review. An admin default is not a general permission to exempt every request destination.

Existing source fixtures are [search-ssrf-guard.test.js](../../../tests/unit/search-ssrf-guard.test.js) (private administrator SearXNG allowed, caller loopback/metadata rejected), [search-credential-destination-1073.test.js](../../../tests/unit/search-credential-destination-1073.test.js), [search-redirect-credential-policy.test.js](../../../tests/unit/search-redirect-credential-policy.test.js) (credential destination binding and keyless redirect contract), and [ssrf-guard-hardening.test.js](../../../tests/unit/ssrf-guard-hardening.test.js) (DNS and redirect-to-private rejection). They were read, not run here.

Residual owner: durindoor-sync with the existing security/SSRF and Sign-in owners. Bound the next slice to proving which deployment/admin route can set provider defaults and connection endpoints, whether that route is authenticated/authorized in supported deployments, and how source selection survives a simultaneous client override. Test public-to-private, trusted-to-foreign, same-origin private, keyless/credential-bearing redirects, malformed/non-HTTP URLs, DNS changes and connection proxy routing. Document the intended deployment trust contract before deciding whether any exemption is required. No generic private-endpoint exemption is recommended and no SSRF policy was changed.

## Validation and limits

The report is the only tracked change. Exact-source API retrieval, live issue-state/last-page reads, live main SHA lookup, local blob/commit comparisons and one live candidate-PR read are read-only evidence collection. No tracker write, source/test/script/manifest edit, installation, provider call, machine/service/runtime change, push, PR or merge was performed. No Vitest passing result is claimed. Historical passing/failing/not-collected results remain scoped to their linked reports and original checkouts. The unrelated original dispositions are preserved, including the declined provider bypass slice of #5725 and the unresolved network-rotation applicability of #5727.

Documentation check: `timeout 295 node scripts/check-docs.mjs` exited **0**, output “Documentation integrity checks passed.” It ran with an allowlisted environment containing only PATH, CI, LANG, HOME, DATA_DIR, TMPDIR, XDG_CACHE_HOME and npm_config_cache. HOME/data/tmp/cache directories were private per-run directories; publisher/provider credentials were absent. This validates documentation structure only; it does not close any product/test residual.
