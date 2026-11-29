# Frozen unresolved evidence 48

Freeze: master `5ae63d22847e07042e235b40e1d926b65e509013` at `2026-11-27T23:49:25.752045Z`. Local source read at `c0d7137ee022db12c26f4beaf28984b1a0c75858`. This report reviews only the three pinned rows. It does not qualify the product or declare parity complete. No current upstream search or post-freeze source was used.

Primary evidence: [frozen dispositions, lines 15–17](9router-freeze-pr-dispositions-0626-0650.md), and [original report, lines 126–128](1073-nov26-midday.md). Their absent-file exclusions do not prove equivalence.

| Pinned PR | Disposition and smallest remaining proof gap |
| --- | --- |
| [#3971](https://github.com/decolua/9router/pull/3971), `753bc8fe432bcf21a151afc939812d83a41564c3` | **Unresolved.** Exact source adds connection/all check-in GET/POST, token refresh, proxy options and persisted daily result records; local [CodeBuddy usage, lines 138–145](../../../open-sse/services/usage/codebuddy-cn.js) only establishes bonus balance reporting, and [bonus tests, lines 9–29](../../../tests/unit/codebuddy-cn-bonus-recurring.test.js) assert recurring flags, not check-in eligibility/auth/accounting; retain the existing provider/connection owner claim below, obtain check-in boundary assertions and compare every remaining file in the recovered 48-file inventory before closure. |
| [#3969](https://github.com/decolua/9router/pull/3969), `219c9e94123474cebae4a9f172a582baef92a321` | **Unresolved.** Exact source persists/clears model locks from usage and refresh, matches Flash/Pro/Sonnet/Opus/GPT and weekly families, and changes auth selection/error fallback; local [providerHooks, lines 269–302](../../../src/sse/handlers/chat/singleModel/providerHooks.js) refreshes quota and reselects on preflight skip, while [persistence test, lines 22–37](../../../tests/unit/port9r-quota-persistence-5462.test.js) reopens an OpenAI connection with a synthetic model lock, not Antigravity family locks; retain the existing provider/connection owner claim below, prove family mapping, restart survival, expiry clearing and sibling isolation through actual local admission/selection paths. |
| [#3968](https://github.com/decolua/9router/pull/3968), `10dd836abfc24fc7436ce37ffd6550bffc7a7d91` | **Unresolved, partial port retained.** Exact source adds top-level base64 documents and Claude-envelope base64 IMAGE/DOCUMENT plus URL IMAGE `fileData`; local [envelope, lines 550–572](../../../open-sse/translator/request/openai-to-gemini.js) supports base64 images/documents but has no URL-image branch there, and [focused assertions, lines 14–30](../../../tests/unit/port9r-3968-antigravity-claude-document.test.js) cover PDF bytes and empty document data only; existing translator port `8e6e410b588` remains credited, with URL-image backend acceptance, image/unsupported-source fixtures and full two-file equivalence still unproved. |

Existing implementation ownership is preserved. [Provider dispositions, lines 62–76](9router-provider-dispositions-3500-3999-nov27.md) records the CodeBuddy and Antigravity candidate contracts on branch `orq/tp5znk/9router-disposition:3500:3999-a1`; [the original translator row, line 128](1073-nov26-midday.md) records #3968's port. These are existing responsibility records, not proof that a named worker is currently active. The available active plan contains this evidence unit but no matching named implementation claim for these three PRs; active worker identity remains unverified. No new owner, issue, unit or implementation was created.

## Immutable source receipt

Credential-stripped private-environment Python requests fetched only `https://api.github.com/repos/decolua/9router/compare/{base}...{head}` with the exact base and heads below. Each response's `base_commit.sha` and `merge_base_commit.sha` equals the comparison base. Returned inventories contain 48, 5 and 2 files respectively, all with patch fields. Source patches read for #3969 and #3968 establish the behaviors above; #3971 check-in route and full inventory were read, but its other patches have not received complete equivalence review. No inference from title, size or lane closes any row.

- [#3971 immutable comparison](https://github.com/decolua/9router/compare/17c4cc76877bd1755030a8414f8d0083f48dcccf...753bc8fe432bcf21a151afc939812d83a41564c3), base `17c4cc76877bd1755030a8414f8d0083f48dcccf`, head `753bc8fe432bcf21a151afc939812d83a41564c3`.
- [#3969 immutable comparison](https://github.com/decolua/9router/compare/17c4cc76877bd1755030a8414f8d0083f48dcccf...219c9e94123474cebae4a9f172a582baef92a321), base `17c4cc76877bd1755030a8414f8d0083f48dcccf`, head `219c9e94123474cebae4a9f172a582baef92a321`.
- [#3968 immutable comparison](https://github.com/decolua/9router/compare/17c4cc76877bd1755030a8414f8d0083f48dcccf...10dd836abfc24fc7436ce37ffd6550bffc7a7d91), base `17c4cc76877bd1755030a8414f8d0083f48dcccf`, head `10dd836abfc24fc7436ce37ffd6550bffc7a7d91`.

Initial local object probes `GIT_NO_LAZY_FETCH=1 git cat-file -t <head>` failed for all three exact heads with `fatal: git cat-file: could not get object info`. Immutable HTTP comparisons then succeeded; no latest PR diff was substituted. Raw successful responses are private under `/var/tmp/durindoor-evidence-3l62e5fa/tmp/`. An earlier successful fetch also wrote private responses; it was repeated because its asynchronous completion output was not retained. No source failure was treated as closure.

## Recovered source inventories

Inventories below record scope, not completed local comparison. UI patches were not inspected; their source review and visual/browser acceptance remain deferred to the existing owner. No UI source review or acceptance claim is made.

### #3971

```text
.gitignore
cli/src/cli/menus/providers.js
docs/DESIGN_TREE.md
open-sse/handlers/chatCore/nonStreamingHandler.js
open-sse/providers/capabilities.js
open-sse/services/capacityAdapter.js
open-sse/services/codebuddyCnModels.js
open-sse/services/usage.js
open-sse/services/usage/codebuddy-cn.js
open-sse/services/usage/google.js
open-sse/utils/usageTracking.js
patches/0001-fix-usage-forward-cache-fields-in-OpenAI-Claude-Open.patch
patches/0002-fix-usage-bridge-cached-token-fields-across-formats-.patch
patches/README-20260825-cached-token-fix.md
public/i18n/literals/fa.json
public/i18n/literals/id.json
public/i18n/literals/km.json
public/i18n/literals/pt-BR.json
public/i18n/literals/th.json
public/i18n/literals/zh-CN.json
src/app/(dashboard)/dashboard/combos/page.js
src/app/(dashboard)/dashboard/providers/[id]/SyncUpstreamModelsModal.js
src/app/(dashboard)/dashboard/providers/[id]/page.js
src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js
src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js
src/app/api/models/import/route.js
src/app/api/providers/[id]/models/discover/route.js
src/app/api/providers/[id]/models/route.js
src/app/api/usage/[connectionId]/checkin/route.js
src/lib/db/migrations/002-model-snapshots.js
src/lib/db/repos/snapshotsRepo.js
src/mitm/config.js
src/shared/components/NineRemoteButton.js
src/shared/components/NineRemotePromoModal.js
src/shared/components/Sidebar.js
src/shared/components/index.js
src/shared/constants/cliTools.js
src/shared/services/initializeApp.js
src/shared/services/quotaAutoPing.js
tests/translator/__snapshots__/golden-url-header.test.js.snap
tests/unit/antigravity-nonstream-usage-3260.test.js
tests/unit/cached-token-usage.test.js
tests/unit/codebuddy-cn-credits-checkin.test.js
tests/unit/codebuddy-cn-models.test.js
tests/unit/grok-cli-4.6-reasoning-effort.test.js
tests/unit/model-snapshots-discover.test.js
tests/unit/model-snapshots-import.test.js
tests/unit/model-snapshots-repo.test.js
```

### #3969

```text
src/app/api/usage/[connectionId]/route.js
src/sse/handlers/chat.js
src/sse/services/antigravityQuota.js
src/sse/services/auth.js
tests/unit/antigravity-quota-routing.test.js
```

### #3968

```text
open-sse/translator/request/claude-to-openai.js
open-sse/translator/request/openai-to-gemini.js
```

## Validation limits

Only source reads, inventory recovery and the documentation check were performed. Existing test assertions were read, not executed. No runtime, live-provider, browser, e2e, full-unit, install, product qualification or parity-completion claim is made. Baseline impact is none. Product, tests and existing reports are unchanged.

Required documentation check passed with exit 0. Exact command: `timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'timeout 300 node scripts/check-docs.mjs'`. Output: `Documentation integrity checks passed.` The runner creates private HOME, DATA_DIR, TMPDIR and caches under `/var/tmp`, strips credentials and borrows existing dependencies without installation. `git diff --check` also passed.
