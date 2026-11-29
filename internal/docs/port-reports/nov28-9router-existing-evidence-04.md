# November 28 9router existing evidence reconciliation 04

## Scope and receipts

E13 reconciliation of the 25 explicitly assigned decolua/9router pull requests. Authority is census commit `5c099feccd275f45ffc95de63527f5d239049efc`, its `proposed_units` E13, exact assigned `rows` and all 50 cited `evidence_catalog` entries. This report retains earlier scoped ports and omissions. It authorizes no implementation or owner reassignment.

Current remote main was observed with `git ls-remote origin refs/heads/main` as `8cc1101db890fd129f7d078e10a7c139766d359d`; local origin/main matched it. The worker started clean at `e5a800b9e7381836e69179df53c335fbaa95edbf`. That worker head has 460 changed paths against main and is candidate evidence, not a landing receipt. Responsible source was checked with `git show origin/main:<path>` where the worker differed; path comparisons established unchanged files separately. No whole-head coverage is inferred from the census main or the worker tree.

Live PR reads on November 28 confirmed all 25 upstream PRs remain open and their head SHAs equal the census heads below. Every immutable base-to-head comparison was downloaded completely from GitHub, without API file caps. Each row records bytes, real diff-header count and SHA256 of that exact raw comparison. Broad comparisons were inspected at responsible behavior boundaries; retrieval completeness does not imply exhaustive behavioral closure. Unmapped hunks stay residual. An initial git lazy-fetch failed on the missing #5219 object; the complete immutable comparison supplied the evidence instead.

CodeGraph status reported uninitialized, and the required query failed with “CodeGraph not initialized”. No index or machine configuration was created. Bounded exact-path reads and diff hunks were used instead. No product test was run; existing test names describe inspected coverage or the next proof target. Historical pass counts remain historical.

## Ownership and overlap

Read the census Sign-in #2034, UI #1300 and Full Review #2331 bodies and claim updates before defining next slices. The [Sign-in qualification update](https://github.com/bloodf/durindoor/issues/2034#issuecomment-7237239768) distinguishes merged splits, held speech candidates, private staging and activation. The [UI acceptance receipt](https://github.com/bloodf/durindoor/issues/1300#issuecomment-7081474750) names bloodf and supersedes the earlier missing-source blocker; it records historical production acceptance, not approval of new batch-probe or live-counter interactions. The [Full Review cutoff](https://github.com/bloodf/durindoor/issues/2331#issuecomment-7188556293) leaves #2607 follow-up findings with their existing owners. None is a global current-main parity receipt.

A fresh open-PR listing returned 20 PRs with no next page. Relevant current bodies were read for #2689, #2627, #2705, #2716, #2738 and #2724:

| Local PR | Observed exact head | Boundary preserved |
| --- | --- | --- |
| [#2689](https://github.com/bloodf/durindoor/pull/2689) | `8f4fc37ee778aeb99f59e450de5ff932e95dae1b` | Frozen recovery source, explicitly not a merge candidate. Merged split claims do not close 779 frozen paths or imply public activation. |
| [#2627](https://github.com/bloodf/durindoor/pull/2627) | `c12aab52a2c90b6fc27c254901abc2b13c8b6209` | Adaptive compression, probes, quota/usage and terminal fixes. Its body still cites an older tested head; those results do not qualify this observed head. |
| [#2705](https://github.com/bloodf/durindoor/pull/2705) | `db8b178eb584de74bc7fe7a0f23dadffca1185ab` | Provider API-client/catalog ownership moves and story inventory. |
| [#2716](https://github.com/bloodf/durindoor/pull/2716) | `7f4bb9e84c8e7f5ed37cad4c2e0eca3f21c29268` | Shared SSE decode/observation, stacked on #2705. |
| [#2738](https://github.com/bloodf/durindoor/pull/2738) | `35a0f3c71bff769c0b33527f901eaba6ca84a56e` | Combo-card/playground extraction, web-session base and existing story evidence corrections. |
| [#2724](https://github.com/bloodf/durindoor/pull/2724) | `fab8cacc7b9443834daf8b544617ea57bf68c3e7` | Test project/inventory split; no expectation weakening or parallel inventory work. |

The other open entries were #2708, #2743, #2742, #2695, #2741, #2739, #2633, #2680, #2635, #2727, #2725, #2719, #2692 and #2632. Provider refresh, media cancellation, reasoning, Bedrock and signature ownership stays there. This report changes no claim, assignment, approval or merge state.

## Results

25 objects reconciled; 25 exact current heads confirmed; 25 complete comparisons retrieved. Whole-head closures newly asserted: 0 ported, 0 already present, 0 not applicable. Residual objects: 25. Several contain already-ported or already-present behavior, identified below, which must be reused. A residual is a bounded missing proof or decision, not a declaration that every source feature is absent and not an instruction to reimplement it.

## #5264: fix(server): extend idle HTTP keep-alive timeout

Source [PR #5264](https://github.com/decolua/9router/pull/5264), exact current head `4a638cfdec8a06d17015ea405b9bce4b818d307f`, base `3a978a631ad65529c06e48ce495092d5bba29f46`. Disposition: residual; retain prior **Port candidate** and all scoped port evidence. Domain owner: Runtime/packaging owner, coordinated through Full Review #2331.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0226-0250.md:24](9router-freeze-pr-dispositions-0226-0250.md), [1073-nov25-pm.md:835](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Main `custom-server.js:66` sets 72,000 ms keep-alive and 76,000 ms header timeouts. `tests/unit/port9r-opencode-keepalive-5297.test.js` asserts that fixed policy. The candidate checkout has the same server file. Source instead defaults to 65,000 ms, accepts `KEEP_ALIVE_TIMEOUT=0`, and preserves an explicit createServer option. The fixed-value port remains valid evidence for its own scope.

Remaining gap and bounded next proof: Decide configurable idle timeout independently of the existing header-timeout safety margin. Add a synthetic createServer fixture for absent, zero, invalid and explicit options before proposing a correction. Reuse the #5297 fixture; do not replace its policy silently.

Complete [immutable comparison](https://github.com/decolua/9router/compare/3a978a631ad65529c06e48ce495092d5bba29f46...4a638cfdec8a06d17015ea405b9bce4b818d307f): 6,925 bytes, 4 paths, raw SHA256 `317ddf98d6a3ae5e6b6c6bec76085a81a3d0b205f3682d3a4b3372e062bf0236`.

## #5250: fix(translator): return Claude-compatible messages for non-streaming responses

Source [PR #5250](https://github.com/decolua/9router/pull/5250), exact current head `2178afe8494c193094bd8f1426f391c5ec85b36a`, base `3a978a631ad65529c06e48ce495092d5bba29f46`. Disposition: residual; retain prior **Unresolved** and all scoped port evidence. Domain owner: Translator/streaming owner, Full Review #2331; coordinate #2716.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0226-0250.md:26](9router-freeze-pr-dispositions-0226-0250.md), [1073-nov25-pm.md:837](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Main `open-sse/translator/response/openai-to-claude-json.js` normalizes one `msg_` prefix and calls `toClaudePromptUsage`; `tests/unit/port-5250-claude-nonstream-usage.test.js` tests cache reads/writes, negative-input clamping, JSON, Gemini-pivot and forced-SSE projections. Those recorded ports must not be repeated. Source also adds downstream request-id propagation, streaming truncated status, terminal flags and EOF diagnostics. The candidate nonStreamingHandler differs from main, so its later handler fixes are separate evidence.

Remaining gap and bounded next proof: Close only the unaccounted request-id and truncated-stream hunks after checking main nonStreamingHandler, streamingHandler and stream terminal handling. Extend the existing #5250 fixture and terminal fixtures for complete versus premature EOF, request-id selection and exactly one terminal event. Preserve the local reasoning-token usage convention and #2716 decoding ownership.

Complete [immutable comparison](https://github.com/decolua/9router/compare/3a978a631ad65529c06e48ce495092d5bba29f46...2178afe8494c193094bd8f1426f391c5ec85b36a): 20,445 bytes, 6 paths, raw SHA256 `ac3aa2a759963b16c8ec19d00b27c60ac13a2e17e055ef587da0bd387f945854`.

## #5246: feat(combos): add batch model testing for dead/alive checks

Source [PR #5246](https://github.com/decolua/9router/pull/5246), exact current head `5c12756fa622829c1adfb06d3d85a7d0c43bb775`, base `3a978a631ad65529c06e48ce495092d5bba29f46`. Disposition: residual; retain prior **Port candidate** and all scoped port evidence. Domain owner: Combo/routing owner and existing UI owner #1300; coordinate #2738 and #2627.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0226-0250.md:27](9router-freeze-pr-dispositions-0226-0250.md), [1073-nov25-pm.md:838](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

The source adds a sequential `/api/combos/[id]/test-models` handler, per-model result badges, card expansion and draft-modal probing. Main combos page handles editing, bulk strategy changes and deletion, but its inspected state/action section does not implement this batch-test flow. Existing gateway model probes are reusable behavior, not proof of the new API/UI contract. The worker combos page is byte-identical to main; #2738 separately extracts its card.

Remaining gap and bounded next proof: First map batch admission to existing authenticated model probes, including model kind, saved versus draft selection, cancellation, partial failures and no unintended disable action. Target source `combo-batch-test.test.js` behavior plus local combo UI action fixtures. UI changes remain with #1300; do not duplicate #2738 extraction.

Complete [immutable comparison](https://github.com/decolua/9router/compare/3a978a631ad65529c06e48ce495092d5bba29f46...5c12756fa622829c1adfb06d3d85a7d0c43bb775): 22,913 bytes, 3 paths, raw SHA256 `b05aaaa2b520b26c54f75e9b86591773517411e5c350905b334d09e5b5e212ab`.

## #5241: fix(models): sync models.dev limits for every gateway-listed model

Source [PR #5241](https://github.com/decolua/9router/pull/5241), exact current head `26958f5372b5a3c32eb863152d5f788d91b879ed`, base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. Disposition: residual; retain prior **Unresolved** and all scoped port evidence. Domain owner: Model metadata/catalog owner, Full Review #2331; coordinate #2705 and #2627.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0226-0250.md:28](9router-freeze-pr-dispositions-0226-0250.md), [1073-nov25-pm.md:839](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source walks all gateway-listed models, preserves declared context lengths, selects provider-local limit deltas, and detaches/restores the prior catalog while building to prevent self-erasing repeat syncs. This fork uses `src/lib/modelAutoSync/catalog.js` and `src/shared/models/modelCatalogSources.js`, not the source sync module. Main materialization calls `resolveModelLimits`, tracks known/provider/registry/pattern sources and respects connection-scoped catalogs. Candidate catalog.js differs from main.

Remaining gap and bounded next proof: Build an offline matrix for dynamic models outside the static registry, provider aliases, explicit contexts, duplicate normalized IDs and two identical syncs. Compare `materializeSyncedModel` and the auto-sync runner rather than adding the upstream filesystem catalog wholesale. Target source `model-catalog-limit-coverage.test.js` cases and local auto-sync fixtures; reconcile #5124 in the same metadata boundary.

Complete [immutable comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...26958f5372b5a3c32eb863152d5f788d91b879ed): 18,870 bytes, 4 paths, raw SHA256 `47b5277316f107db054fbed8680cfa104fda94b79cbcbc1666ae11413c31d329`.

## #5240: feat(webhooks): add operational webhook alerts

Source [PR #5240](https://github.com/decolua/9router/pull/5240), exact current head `3753db1d68f15224de21f5e47daf9c2b67e42cd9`, base `3a978a631ad65529c06e48ce495092d5bba29f46`. Disposition: residual; retain prior **Unresolved** and all scoped port evidence. Domain owner: Webhook/security/storage owner, Full Review #2331; UI #1300.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0226-0250.md:29](9router-freeze-pr-dispositions-0226-0250.md), [1073-nov25-pm.md:840](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

The complete source comparison spans 82 paths, including persisted destination/delivery tables, outbox, startup/shutdown, backup, request/token/quota producers, generic/Discord adapters, routes and dashboard. Main `src/lib/webhooks/index.js` already implements signed, redacted operator events stored in settings, public-only guarded HTTPS, no redirects, throttling and bounded retry. `operator-webhooks.test.js` tests signatures, replay rejection, destination rejection and exact delivery headers; `operator-webhooks-routes.test.js` covers its management API. This is substantial existing behavior, not the source durable-outbox contract.

Remaining gap and bounded next proof: Reconcile event vocabulary and producer coverage first, then durable enqueue/recovery and backup semantics in a separate storage slice. The 82-path delivery/UI closure is not fully behavior-mapped by this report. Target source webhook-contract/outbox/durability/transport cases against the existing operator-webhook fixtures. Keep DNS-rebinding protection, secret redaction and public-only policy; upstream private-network opt-in is not automatic permission to relax them.

Complete [immutable comparison](https://github.com/decolua/9router/compare/3a978a631ad65529c06e48ce495092d5bba29f46...3753db1d68f15224de21f5e47daf9c2b67e42cd9): 715,753 bytes, 82 paths, raw SHA256 `bd0b5ccf1f6e7cb559bd277d0a87b1ca26abe3f878cf76a292367016b5c00590`.

## #5239: test: align stale suite expectations with current runtime

Source [PR #5239](https://github.com/decolua/9router/pull/5239), exact current head `74f75a7712621411c5f8692aa17d432a5babe431`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **Unresolved** and all scoped port evidence. Domain owner: Existing test/domain owners, Full Review #2331; coordinate #2724 inventory work.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0226-0250.md:30](9router-freeze-pr-dispositions-0226-0250.md), [1073-nov25-pm.md:841](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

This is a 13-test-file expectation update, not a standalone behavior fix. It changes Cline/Cursor model expectations, CodeBuddy block backoff, combo credit fallback, CommandCode and OpenAI/Claude translations, Headroom format selection, key-access migration, Kiro identity/terminal handling, request details and normalization. Local runtime has later registry, auth and translator contracts, and source `tests/unit` locations do not establish assertion equivalence.

Remaining gap and bounded next proof: Keep residual until each changed assertion is matched to the fork behavior it describes. Start with CodeBuddy backoff, combo credit fallback and key migration; then translator/Kiro cases. Never copy removed or weakened assertions to make tests green. Use explicit corresponding local files, retain registerAll for translator entrypoints, and preserve #2724 inventory ownership. No suite results from this source test refresh are imported as current evidence.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...74f75a7712621411c5f8692aa17d432a5babe431): 34,365 bytes, 13 paths, raw SHA256 `d929fdbce3d29036335b44f74dfe7d32a42508839fe6c78fc2936cf16f8be2c6`.

## #5238: fix(oauth): harden Cursor auto-import database access

Source [PR #5238](https://github.com/decolua/9router/pull/5238), exact current head `ff16d46345caa9bc28c3238a9a3b30007187bc9b`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **Port candidate** and all scoped port evidence. Domain owner: Cursor sign-in owner #2034, with security review #2331.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0226-0250.md:31](9router-freeze-pr-dispositions-0226-0250.md), [1073-nov25-pm.md:842](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Main auto-import rejects unsupported platforms and returns only a bounded SQLite code for macOS errors. It uses exact-key sqlite3 CLI queries with `LIMIT 1`, including cached email, and platform-specific path behavior. Existing `oauth-cursor-auto-import.test.js` covers macOS absence, login prompts, encoded values and platform cases. Source adds a 25-row macOS fuzzy lookup through better-sqlite3 with finally-close and a different fallback/error contract. The worker route equals main.

Remaining gap and bounded next proof: Compare exact native-driver lookup and cleanup with the bounded fuzzy extension separately; preserve the current Linux path/access-test contract and cached email behavior. Target the existing auto-import fixture for 25-row bounding, token-free errors, close-on-query-failure and native-to-CLI fallback. No host database, token import or provider request is needed.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...ff16d46345caa9bc28c3238a9a3b30007187bc9b): 26,689 bytes, 2 paths, raw SHA256 `758547aeb9c149850507687033ebd4cb2818a10f2e0d4c33644120e9d91b70dc`.

## #5219: refactor(testUtils): consolidate provider validation switch cases

Source [PR #5219](https://github.com/decolua/9router/pull/5219), exact current head `2c78cccad65edfaabff3a214ee48e7fc97f3e253`, base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: Provider validation/sign-in owner #2034; Full Review #2331.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:9](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:845](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

The source is three files, not merely switch consolidation. It changes Perplexity validation from `/models` to `/v1/models`, removes specialized testUtils cases, and makes validation format-driven for compatible providers. Main registry still declares `https://api.perplexity.ai/models`. Existing connection/proxy and provider-specific validation rules cannot be inferred equivalent from the shared registry alone. The earlier carried not-applicable label omitted this registry hunk.

Remaining gap and bounded next proof: Compare Perplexity URL and both validation entrypoints with mocked selected-proxy responses first. Then map every removed special case, especially Aliyun, Vercel, DeepSeek/Groq and Claude-format probes, preserving auth-status interpretation. The missing git object initially triggered origin lazy-fetch failure; the complete immutable GitHub compare diff was retrieved instead, so no hunk is excluded for that failure.

Complete [immutable comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...2c78cccad65edfaabff3a214ee48e7fc97f3e253): 14,557 bytes, 3 paths, raw SHA256 `1f590a78bb3d6d4adb2d95577e3f80737ee74aedde864b1078f8e2a9e6ba1450`.

## #5217: fix(codebuddy-intl,cli): unblock cbai/* models and keep the build-machine home out of the package

Source [PR #5217](https://github.com/decolua/9router/pull/5217), exact current head `4b20f4083d1a66c338859538844f61fc15698497`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: Packaging owner and CodeBuddy sign-in owner #2034; Full Review #2331.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:10](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:846](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source adds build-HOME exclusion, `.nft.json` trace scrubbing and cleanup alongside CodeBuddy conversation-header construction and channel-error classification. Main `cli/scripts/build-cli.js` creates `cli/.build-home`; its inspected exclusion array lacks that segment and the source scrubber. Main DefaultExecutor already has a CodeBuddy hook with account-and-explicit-session scoped conversation identity. The worker default.js differs elsewhere; shared header presence is not evidence that packaging is safe.

Remaining gap and bounded next proof: First qualify trace/path exclusion and cleanup on synthetic build artifacts using source `cli-build-artifacts.test.js` behavior. Separately map all header/error hunks against `codebuddy-channel-headers.test.js` and `port-omni-20228-codebuddy-conversation-headers.test.js`. Preserve session isolation, caller-header policy and packaged sidecar/dependency handling. Do not use message text as identity or perform a real CLI build in this report task.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...4b20f4083d1a66c338859538844f61fc15698497): 27,660 bytes, 4 paths, raw SHA256 `9b4f34bcb1bf0ee5577af489a617e4903e0ccf824c786a7632aa100b9ebca200`.

## #5206: feat(combos): add per-combo Smart Router instructions

Source [PR #5206](https://github.com/decolua/9router/pull/5206), exact current head `a78f3f454aab5a99eb025aa8819dc3c13284a1f5`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: Combo/Jev routing owner, Full Review #2331; UI #1300.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:12](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:848](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source persists `smartInstructions`, passes it through both combo paths and substitutes it into a System One choice question, with blank/default and configured-candidate tests. This fork uses `open-sse/services/jevClassifier.js`, whose classifier accepts `instructions` and emits a tier choice; its combo routing contract is different from source `systemoneRouter.js`. The inspected main chat handler does not show source-style smartInstructions propagation.

Remaining gap and bounded next proof: Map persisted per-combo instructions into the existing Jev strategy only after defining how they affect tiers and configured candidates. Test save/reload, blank fallback, two-combo isolation, nested dispatch and rejection of out-of-combo choices. Target source `smart-router-instructions.test.js` behaviors with local `jev-smart-routing.test.js`; coordinate the combo UI owner before any implementation.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...a78f3f454aab5a99eb025aa8819dc3c13284a1f5): 9,998 bytes, 5 paths, raw SHA256 `f93db47fc78ec966d3cf333db80f0d3e688cad5a7d10a0044ae04a0acbda0370`.

## #5203: feat(keys): add per-key token saver controls

Source [PR #5203](https://github.com/decolua/9router/pull/5203), exact current head `fe601c799ea2b5fa28b98f18360ae0a48b6bfc63`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: API-key policy/storage and compression owners, Full Review #2331; UI #1300.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:13](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:849](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source adds per-key JSON saver policy, all required Boolean field validation, storage normalization/migration, key API/UI editing and six chat propagation paths. `overrideEnabled` and `enabled` determine whether global flags or key flags win. Main chat already resolves request-header token-saver bypass and uses shared saver machinery; key access and accounting use the fork authenticated-key context. Candidate source body alone must not introduce a second key extraction authority.

Remaining gap and bounded next proof: Bound the next slice to authenticated-key identity, persistence and precedence. Test missing/null/malformed policies, inactive keys, global-off/key-on, bypass header and combo/nested propagation. Use local saver/header/migration fixtures and source per-key contract cases. Preserve Cursor pretranslation RTK and no-double-compression; UI integration remains separate.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...fe601c799ea2b5fa28b98f18360ae0a48b6bfc63): 66,894 bytes, 21 paths, raw SHA256 `d9a22e39986b8f6513bd7b1083e083e0539260f3d0a9358e250f35f83a352764`.

## #5200: feat(keys): per-API-key budgets, expiry and usage reports

Source [PR #5200](https://github.com/decolua/9router/pull/5200), exact current head `e3df0912a7ba4e8803a7607824504a20d20c3de1`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: API-key budgets/accounting owner, Full Review #2331; UI #1300.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:14](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:850](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source adds daily/weekly/monthly spend budgets, expiry, Claude-compatible non-retry 401/429 responses, key usage reports, `/v1/limits`, dashboard and a Claude status-line script across 16 paths. Main `src/sse/services/apiKeyPolicy.js` already enforces expiry, token/lifetime-cost and windowed limits and records usage through an atomic stable-identity ledger. Existing api-key expiry/auth/repository and usage suites cover that fork contract. Source summation by raw key and accepted concurrent overshoot must not replace it.

Remaining gap and bounded next proof: Compare period boundaries, currency/cost eligibility and reset/retry refusal contract first. Then independently assess usage/limits response shape and the optional status-line client. Reuse `api-key-policy-fields-usage`, `api-key-expiry`, `api-key-auth-expiry` and usage-accounting fixtures; preserve reservations, unknown-cost semantics, no raw-key persistence and existing restricted-key policy. Historical budget coverage does not close every source UI/report hunk.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...e3df0912a7ba4e8803a7607824504a20d20c3de1): 59,988 bytes, 16 paths, raw SHA256 `2483f948651836501401b3e7724f28a06ed611e50c2c8a6140042be8f2fd01a5`.

## #5163: feat(dashboard): add bulk model testing and disable failed models action

Source [PR #5163](https://github.com/decolua/9router/pull/5163), exact current head `48df596d30eab07824581fd5ca40ae4d23198d56`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: Provider model-test owner and UI #1300; coordinate #2705 and #2627.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:18](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:853](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source adds sequential provider-model testing, accumulated statuses and a disable-failed action in one provider page. The fork splits that page into hooks/components: `useModelVisibility.js` already saves individual and bulk disabled IDs through `/api/models/disabled`; `useConnectionActions.js` has failure-aware actions. Those operations are reusable, but do not prove the new test-results-to-disable pipeline or cancellation behavior. Main and worker provider hooks were compared by path; #2705 changes their data client separately.

Remaining gap and bounded next proof: Test a bounded model roster with mixed success, aborted probes, stale provider/connection changes and a selective disable confirmation. Assert only observed failed models are disabled and partial failures remain visible. Preserve #2627 probe-error retirement and #2705 API-client extraction. UI interaction/responsive/a11y acceptance stays under #1300; no new approval is implied.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...48df596d30eab07824581fd5ca40ae4d23198d56): 9,377 bytes, 1 paths, raw SHA256 `4601edc8b3b67bd10c99f38c936c0105784b9130e6ab8922ae32fed3333c8865`.

## #5161: feat(providers): strategy select and per-account quota reserve

Source [PR #5161](https://github.com/decolua/9router/pull/5161), exact current head `884f5be9bf2d71f19d1d19a44833ecc99947172a`, base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: Quota/account-selection owner, Full Review #2331; provider UI #1300 and sign-in #2034.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:19](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:854](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source adds 5h/7d/30d account-window mappings, five-minute cached quota snapshots, background refresh/backoff and reserve-aware candidate selection that falls back to reserved accounts when all are held. Main already routes through `quotaSelection.js`, provider quota decisions, routing floors, reservations and configured rotate strategies. Local resource/dimension identities and any-sufficient versus all-window gates are richer than the source percentage cache. Prior strategy coverage and the carried batch-class exclusion do not prove source reserve semantics.

Remaining gap and bounded next proof: Resolve account reserve as a policy mapping to existing resource/dimension floors before adding another cache. Test missing/stale snapshots, credential/account changes, per-model versus account windows, preferred connection, all-reserved fallback and in-flight reservations. Reuse provider-quota-selection, quota-weighted-selection and provider-quota-preflight-selection fixtures alongside source quota-reserve-routing/quota-windows cases.

Complete [immutable comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...884f5be9bf2d71f19d1d19a44833ecc99947172a): 37,082 bytes, 10 paths, raw SHA256 `29f92e3fe9af6b7d58a613d55e05d73c0a362e6c4c929fcd36463ba9c0e641bc`.

## #5148: feat(cli-tools): let Codex models set a context window

Source [PR #5148](https://github.com/decolua/9router/pull/5148), exact current head `8e14a51c3c5063aae6dc412ee6eb19261e208e6a`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: CLI tools/Codex owner, coordinated with #2034 and UI #1300.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:20](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:855](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source validates a positive context integer, writes model_context_window and generated catalogs for settings and profiles, drops model_max_output_tokens and probes/restarts a Codex daemon. Main already owns catalog generation in `src/lib/cliTools/codexModelCatalog.js`, uses `codex debug models --bundled`, distinguishes Codex versus non-Codex templates, and writes through the existing codex-settings route. Source uses an unqualified debug-models command and first-row template. These are meaningful local deviations.

Remaining gap and bounded next proof: Compare explicit context override, clearing behavior and profile persistence before any daemon action. Test generated TOML/catalogs and mocked unavailable/debug/restart failure, preserving bundled-only discovery, context metadata and code-mode restrictions. Reuse codex-model-catalog-refresh and port9r-codex-model-catalog-4406 fixtures. No host config writes or daemon calls are authorized by this report.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...8e14a51c3c5063aae6dc412ee6eb19261e208e6a): 19,722 bytes, 4 paths, raw SHA256 `801669af7d6269f091276e6026e29c46905273d08c297065b1ca69234260ffe8`.

## #5141: fix(codex): drop Grok-encrypted reasoning items before sending to Codex

Source [PR #5141](https://github.com/decolua/9router/pull/5141), exact current head `78127501f43fe96eeb2a0ba265ba1db0f1cca41a`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **unresolved** and all scoped port evidence. Domain owner: Codex translator/credential-provenance owner #2034 and Full Review #2331.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:21](9router-freeze-pr-dispositions-0251-0275.md), [1072-azure-codex-request-compat.md:6](1072-azure-codex-request-compat.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Reuse the exact `1072-azure-codex-request-compat.md` disposition: partially adapted, one source commit not ported. Main `dropForeignReasoningItems` drops UUID-shaped foreign reasoning IDs before normalization and preserves unknown provenance; its one-shot invalid_encrypted_content recovery remains. The source additionally classifies opaque encrypted_content by a `gAAAAA` prefix. `azure-codex-request-compat-1072.test.js` asserts foreign-ID removal, unknown-provenance preservation, tool preservation and recovery. Candidate codex.js has later unrelated changes and is not a landing receipt.

Remaining gap and bounded next proof: No re-port of the foreign-ID filter. The residual is a documented policy/contract divergence in ciphertext classification, not authorization to inspect token bytes. Close only with supported provenance evidence and fixtures preserving valid/id-less reasoning across account switches; otherwise retain the explicit omission. Historical 20-test results in the exact report remain historical; no live protocol proof is asserted.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...78127501f43fe96eeb2a0ba265ba1db0f1cca41a): 5,045 bytes, 2 paths, raw SHA256 `9735b21b24a097a8f07c3d980aeb0de9de6fe55042e979aec710008a917db269`.

## #5134: feat(grok-cli): list the missing Grok CLI models, drop redundant effort aliases

Source [PR #5134](https://github.com/decolua/9router/pull/5134), exact current head `85d2a8424d5815871900e184dc7b12691d3e383f`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **unresolved** and all scoped port evidence. Domain owner: Grok CLI provider/catalog owner #2034; Full Review #2331.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:24](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:859](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

The exact source adds grok-4.7-build-fast, grok-4.6 and grok-code-fast-1, removes three listed grok-4.5 effort aliases and updates executor/catalog tests. Main registry already has all three added IDs and still lists grok-4.5-high/medium/low, plus newer Grok 4.6 variants. Existing `grok-cli-chatcore-5135.test.js` records the separately ported effort-suffix/override behavior. Worker registry equals main.

Remaining gap and bounded next proof: Do not re-add the models or repeat #5135. Decide whether old published aliases remain a supported compatibility surface, then prove resolution/capabilities and explicit-effort precedence for canonical and suffix IDs. Target grok-cli executor/chatCore fixtures and source missing-models cases. Registry additions alone do not close alias-removal/test semantics; no upstream speed claim is adopted.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...85d2a8424d5815871900e184dc7b12691d3e383f): 4,189 bytes, 3 paths, raw SHA256 `1273c72019ab8b7e4e9bf3856920bbe45b995c9fecffe8c46a76ff62c3221d63`.

## #5133: feat(rtk): add tsc, vitest and phpunit test-output filters

Source [PR #5133](https://github.com/decolua/9router/pull/5133), exact current head `27277a06a962ee2d411163668617f1c1509f7e99`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: RTK/compression owner, Full Review #2331.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:25](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:860](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

The complete comparison has 20 real diff headers. Embedded `diff --git` strings in fixtures must not be counted as file boundaries. It adds tsc/Vitest/PHPUnit filters and autodetection, but also modifies existing git/log/status, ls/tree, dedup, ANSI handling and truncation. Main RTK registry still registers the established git, grep/find, dedup, ls/tree, read/truncate/search filters. `rtk.test.js`, Cursor-pretranslate and provider-specific RTK fixtures are existing preservation evidence, not the new runners contract.

Remaining gap and bounded next proof: First bound new runner detection and failure-output preservation with adversarial multiline, ANSI and mixed-output fixtures from source rtk-test-runners/buildOutputFilterAdversarial. Review existing-filter hunks independently instead of treating this as three isolated additions. Preserve in-place fail-open behavior, error-result skipping, request bypass and Cursor exactly-once pretranslation. Full RTK hunk equivalence remains unproved.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...27277a06a962ee2d411163668617f1c1509f7e99): 80,271 bytes, 20 paths, raw SHA256 `9c2aa129b802f3ea11dce777a3354df100b629337c168770fd2c88f0f7b2aa8f`.

## #5132: fix(codebuddy-intl): send X-Conversation-* family to pass channel verification

Source [PR #5132](https://github.com/decolua/9router/pull/5132), exact current head `7e6c7aec28390af0e1c905f33865898501051237`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **unresolved** and all scoped port evidence. Domain owner: CodeBuddy account/session owner #2034 and Full Review #2331.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:26](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:861](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Retain the prior header port recorded in `open-prs-nov25-04-port-1.md` row 122. Its older claim that all local conversation IDs are fresh is now too broad: main DefaultExecutor hashes account plus an explicit client session for stable conversation IDs and uses random identity without a session. It emits X-Request-ID and all three X-Conversation headers, with one fresh request ID shared across the request/message fields. Source instead hashes connection/email/key identity for conversation continuity even without a session and uses independent request/message UUIDs.

Remaining gap and bounded next proof: Reconcile this explicit session-isolation deviation, not header presence. Use codebuddy-channel-headers and port-omni-20228-codebuddy-conversation-headers fixtures for two sessions on one account, same session on two accounts, missing session and per-attempt identity. Do not broaden continuity to all requests on an account without a supported contract; preserve the existing tested hook. Shared scope with #5217 stays with the same owner.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...7e6c7aec28390af0e1c905f33865898501051237): 5,200 bytes, 2 paths, raw SHA256 `918f9317e6f5b9b81202d0cec4ea3e278cec00ebaed4751bad430e5746286468`.

## #5131: fix(cli): only kill the next-server that runs from this install

Source [PR #5131](https://github.com/decolua/9router/pull/5131), exact current head `a5e28d056b875803c1867cd66f0274fbe2c0d77b`, base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: CLI/update process-ownership owner, Full Review #2331.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:27](9router-freeze-pr-dispositions-0251-0275.md), [1073-nov25-pm.md:862](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source scopes Next worker termination in launcher and updater using process cwd on Linux/macOS and command-line path on Windows. Main already shares `cli/src/lib/processScan.js`: generic Next workers require installation ownership, ancestors are excluded and identity is rechecked before signalling. Both main `cli/cli.js` and `src/lib/appUpdater.js` call that machinery; tests in process-scan and cli-launcher-process cover unrelated/unverifiable workers and launcher ownership. Candidate cli.js differs from main, so its later changes cannot be counted as landed proof.

Remaining gap and bounded next proof: This is strong already-present behavioral evidence, but retain a whole-head residual until every launcher/updater termination entrypoint in the five-file source comparison is mapped to the shared scanner and Windows/macOS identity cases. Complete that bounded static mapping and run the existing mocked process-scan, review-cli-process-fixes and cli-launcher-process fixtures in the owning lane. Never signal host processes or replace fail-closed checks with source Windows substring matching.

Complete [immutable comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...a5e28d056b875803c1867cd66f0274fbe2c0d77b): 15,641 bytes, 5 paths, raw SHA256 `a9d3a62c0bdb3a66825970abac2dec6355691d235c3bf834b032ee51c870811a`.

## #5124: feat(models): expose per-limit capability provenance

Source [PR #5124](https://github.com/decolua/9router/pull/5124), exact current head `b1a9ba544c3d7bbb4848b4b2d3b5724455baa046`, base `5ae63d22847e07042e235b40e1d926b65e509013`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: Model capabilities/provenance owner, Full Review #2331; UI #1300.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0251-0275.md:31](9router-freeze-pr-dispositions-0251-0275.md), [1072-nov27-am.md:16](1072-nov27-am.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source adds getCapabilitiesWithSource and per-limit capsSource labels for builtin, provider override, pattern, synced catalog and default, then exposes them through models API. Main already resolves known limits and metadata provenance through `resolveModelLimits`, modelAutoSync materialization and model-listing sources, including provider/connection scoping. This is not automatically the source per-limit public response shape. The older merge-only/not-applicable record is historical association evidence; the corrected freeze row remains port candidate.

Remaining gap and bounded next proof: Compare contextWindow and maxOutput provenance separately for exact entries, aliases, patterns, defaults, provider overrides and synced custom models. Test the actual model API response and combo aggregation using source models-limit-provenance cases adapted to local model-limit fixtures. Do not add a parallel metadata resolver or erase existing connection provenance. Coordinate #5241 and #2705 catalog ownership.

Complete [immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...b1a9ba544c3d7bbb4848b4b2d3b5724455baa046): 15,466 bytes, 3 paths, raw SHA256 `1bb26496d3149de7fc9559c03178bbed91f6a6151757dd114f84dec6b28c850e`.

## #5096: feat(combo): add fastest strategy ordered by measured tokens/s

Source [PR #5096](https://github.com/decolua/9router/pull/5096), exact current head `eb851bb218b25bd9d0faa18ea3d13a9528f294c4`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. Disposition: residual; retain prior **unresolved** and all scoped port evidence. Domain owner: Combo ranking/accounting owner, Full Review #2331; UI #1300.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0276-0300.md:8](9router-freeze-pr-dispositions-0276-0300.md), [1073-nov25-pm.md:869](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source records completed-response speed separately for stream and JSON, uses TTFT-adjusted stream duration, minimum sample thresholds, smoothing and ten-minute expiry, then ranks fastest strategy with bounded exploration and fallback. Main combo.js supports established fallback/round-robin/weighted/task routing and quota ordering; usage OverviewCards displays avgTps, but a displayed speed is not a routing measurement store. The prior already-present label was already corrected to unresolved.

Remaining gap and bounded next proof: First specify the measurement and completion eligibility contract without benchmarking or live requests. Test streaming versus forced-SSE/JSON, missing TTFT, short/buffered replies, stale samples and failed/truncated output. Then test stable ordering, exploration and existing quota/fallback/cancellation behavior in source combo-fastest equivalents. No measured performance or fastest-route claim follows from this report.

Complete [immutable comparison](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...eb851bb218b25bd9d0faa18ea3d13a9528f294c4): 31,159 bytes, 8 paths, raw SHA256 `c1a419e92ca524f4566db98852c0b4573c04b5f3b7f9dbc0d0edf672174ae41f`.

## #5093: feat(observability): runtime-controllable raw frame logging with retention and credential masking

Source [PR #5093](https://github.com/decolua/9router/pull/5093), exact current head `df2cf85a48d21c198ff07a10d11cf0df8846c7ae`, base `87a74e1bda3677193c6f71a7e2100c90311f0689`. Disposition: residual; retain prior **unresolved** and all scoped port evidence. Domain owner: Observability/redaction/security owner, Full Review #2331; settings UI #1300.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0276-0300.md:11](9router-freeze-pr-dispositions-0276-0300.md), [1073-nov25-pm.md:872](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source adds runtime-authoritative frame logging settings, environment defaults, retention/free-disk/size budgets, marked-directory pruning and raw frame masking across 15 paths. Main requestLogger already masks sensitive headers/URLs and records request/chunk body metadata rather than their contents. Candidate requestLogger differs from main and has stronger diagnostic redaction changes; those private deltas are not main proof. Missing source modules are not themselves an exclusion.

Remaining gap and bounded next proof: Resolve whether an opt-in raw-body/frame artifact is compatible with the fork diagnostic boundary before implementation. Bound first proof to runtime setting precedence and payload/credential redaction; separately qualify write budgets and marker/symlink/path-safe retention on disposable fixtures. Target source observability-config-cache/frame-logging/request-logger-masking behaviors and existing local diagnostic redaction fixtures. Never weaken current metadata-only logging or use real payloads/secrets as test data.

Complete [immutable comparison](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...df2cf85a48d21c198ff07a10d11cf0df8846c7ae): 95,897 bytes, 15 paths, raw SHA256 `dc3164e1aee06d5674d13f1621d737a5147f5eafbbca50db46c44b1f913c4fa4`.

## #5037: fix(claude): cache the conversation tail for 1h, not 5m

Source [PR #5037](https://github.com/decolua/9router/pull/5037), exact current head `107080c68bd3ed7ecc3bf1a25f74e5c8937c6924`, base `87a74e1bda3677193c6f71a7e2100c90311f0689`. Disposition: residual; retain prior **port candidate** and all scoped port evidence. Domain owner: Claude cache/pricing policy owner, coordinated with #2034 and Full Review #2331.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0276-0300.md:23](9router-freeze-pr-dispositions-0276-0300.md), [1073-nov25-pm.md:884](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source changes tail and final tool-result anchors from ephemeral default 5m to explicit 1h in Claude request preparation and OpenAI-to-Claude translation, with snapshot and final-tool-result tests. Main retains both CACHE_CONTROL_5M and CACHE_CONTROL_1H, and OpenAI-to-Claude user-tail blocks still use default ephemeral controls. Existing explicit 1h system/tool behavior is separate. The prior owner-decision/deferred report explicitly treats the write-price change as a policy decision.

Remaining gap and bounded next proof: Retain that owner decision. Before any correction, establish desired TTL for user/assistant/tool-result tails and preservation of explicit caller controls and four-marker budget. Target source final-tool-results cases plus local Claude cache controls and golden-request snapshots. Do not change pricing-sensitive defaults through a generic parity port.

Complete [immutable comparison](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...107080c68bd3ed7ecc3bf1a25f74e5c8937c6924): 6,529 bytes, 4 paths, raw SHA256 `a9801e96086bf5e2b47e64cdd0a9a6c7eba555a4998f4373f8a2dbe9f237705c`.

## #5010: feat(usage): live mode toggle with animated counters

Source [PR #5010](https://github.com/decolua/9router/pull/5010), exact current head `5fbca0f1568681a0c51cd87e9e7993745d082b47`, base `87a74e1bda3677193c6f71a7e2100c90311f0689`. Disposition: residual; retain prior **unresolved** and all scoped port evidence. Domain owner: Usage UI owner #1300 and accounting owner, Full Review #2331.

Exact prior evidence, reused: [9router-freeze-pr-dispositions-0276-0300.md:26](9router-freeze-pr-dispositions-0276-0300.md), [1073-nov25-pm.md:887](1073-nov25-pm.md). The corrected freeze row takes precedence over a carried inventory-only exclusion.

Source adds an opt-in 2.5-second local-table poll with visibility/abort cleanup, animated integer counters, snap thresholds and reduced-motion support. Main UsageStats already opens `/api/usage/stream` EventSource and merges guarded stats/live overlays; OverviewCards uses the fork StatCard/compact-token design and estimated-cost/unknown-cost hints. These are existing live updates, not proof of the source pause toggle or animation lifecycle. Worker usage files equal main.

Remaining gap and bounded next proof: Reconcile the desired user-controlled live/pause behavior with existing SSE, not a second polling loop. Test pause/resume, hidden tab, period/range change, stale response, unmount and reduced motion in usage UI fixtures. Preserve compact formatting, unknown-cost explanations and current accessibility. #1300 production acceptance is historical for its own surfaces; it does not approve this additive interaction.

Complete [immutable comparison](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...5fbca0f1568681a0c51cd87e9e7993745d082b47): 11,926 bytes, 4 paths, raw SHA256 `acdf23110d11365d63902663e94f7fde351923566dbad8e7d0cd49d7d0b039f4`.

## Grouped bounded next slices

These are evidence/correction boundaries for the existing domain owners, not assignments. Stop each after its listed contract and offline proof. Recheck current main and overlapping PR heads before any code work.

1. Runtime and packaging: #5264 configurable timeout/options proof, then #5217 synthetic build-HOME/trace exclusion. Keep #5131 launcher/updater entrypoint mapping separate. No host process, service or packaging publication is needed to prove these contracts.
2. Provider/translator continuity: #5250 remaining request-id/EOF hunks, #5238 bounded import, #5219 validation cases, #5132/#5217 one shared CodeBuddy identity review, #5134 alias compatibility. Retain #5141 ciphertext omission and #5037 cache-pricing owner decisions. Do not repeat existing ports or use live accounts.
3. Models, routing and quota: #5241/#5124 one metadata/provenance matrix with connection isolation; #5161 reserve-to-resource policy; #5206 Jev instructions; #5096 measurement eligibility before ranking; #5148 CLI context persistence before any daemon proposal. Preserve quota/fallback/accounting boundaries and #2705/#2627 ownership.
4. Keys, compression and observability: #5203 authenticated-key saver precedence; #5200 budget/refusal/report mapping; #5133 new-runner failure preservation separate from existing-filter changes; #5093 metadata-only diagnostic policy before raw-frame retention; #5240 event coverage before durable delivery/storage. No secrets, raw-key persistence or security-guard weakening.
5. UI and expectation proof: #5246/#5163 selected-model batch probing and selective disable, #5010 pause/live/animation semantics, and #5239 assertion-by-assertion runtime reconciliation. Coordinate #1300, #2738, #2705 and #2724. Existing V5 browser acceptance stays historical; browser/e2e/full-inventory execution is outside this task and the current owner gate.

## Validation

The requested `timeout 295 node scripts/check-docs.mjs` passed with exit 0 and “Documentation integrity checks passed.” It ran in an allow-listed child environment containing PATH, LANG and CI plus fresh private HOME, DATA_DIR, TMPDIR, XDG_CACHE_HOME and npm cache directories. Provider/publisher credentials were absent; the private validation directories were removed. `git diff --check` passed. A second remote-main observation still returned `8cc1101db890fd129f7d078e10a7c139766d359d`. No product, test, script, manifest, existing report, runtime, machine/service, issue, claim or baseline was changed. No installs, provider calls, push, PR or merge. Only this report is committed. No global parity claim follows from this reconciliation.
