Verdict: PREPARED (not release qualification)

Read-only composition map for six already-authorized PRs. Built from Git object reads and existing receipts only. No PR opened, edited, closed or merged; no push; no ref change; no checkout creation; no merge-tree write; no test, build or provider call.

## Pins

- Public main `fc0d7cdcdc61ca7cb8829eeb9a16755423e1e7af`, tree `0e939b00c34b1372d98054033cafb41b55593641`
- #2748 head `b889781cc9541e406a8f1af8525717a342528db2`, tree `5c5bce1f3af0b7084bf641369bc6397a7b4eb678`, merge-base `3a6f3784c843cea99ef329c3ac74ff6a3bf3cd9b`
- #2741 head `3345389dc793e05c6d4bc70d0483c797948782f3`, tree `f0b0ca622b1de5b0467a6c01385a5cdc20bf3966`, merge-base `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`
- #2739 head `20fefe19c37a2839166717ecb7ef0dd03542731d`, tree `92c3205f24c65b49651b83f88a6cf16c469e22be`, merge-base `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`
- #2738 head `a148b2cae2702789923373c84cc0d85926536581`, tree `bac32b5cef93222348e77349e4614f629cca1af0`, merge-base `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`
- #2680 head `c46343192b19a67c32136938cbb01171e67c94d4`, tree `40c6dcfbb0a3ab76b31f9fb1b2716446dc402f9d`, merge-base `1a790a2b16380245b33774e6c019407c1e00e252`
- #2635 head `2e9ca2c555ad592f64421627e7d775496b649ed2`, tree `d7246963fa9d9765c96a391ecf106f565cc99dc9`, merge-base == public main pin
- Current integration tip `848b81387f5149ce74322d0fd6cc21468dea2c23` (merge of Modal `fea2a200`)

## Authored path sets (merge-base to head; inherited public history excluded)

- #2748 — 5 (A=1 M=4), no main-side overlap, clean onto the pin: `internal/docs/2305-dashboard-cleanup.md`, `src/shared/components/Toggle.js`, `src/shared/ui/components/Toggle.jsx`, `src/shared/ui/components/useSwitchDescription.js` (A), `tests/unit/ui-production-shared-actions.test.js`
- #2741 — 3 (M=3): `open-sse/executors/{grok-web,tinycms-web,zai-web}.js`; main-side overlap on `tinycms-web.js`, `zai-web.js`
- #2739 — 7 (M=7): `open-sse/executors/{adapta-web,claude-web,deepseek-web,t3-chat-web,veoaifree-web,web-session-executor,yuanbao-web}.js`; main-side overlap on `deepseek-web.js`, `yuanbao-web.js`
- #2738 — 13 (A=6 M=7): `open-sse/executors/{duckduckgo-web,notion-web,v0-vercel-web}.js`, `src/app/(dashboard)/dashboard/combos/ComboCard.jsx` (A), `.../combos/page.js`, `.../playground/PlaygroundPageClient.js`, `.../playground/playgroundSessionHelpers.js` (A), `.../playground/usePlaygroundDiscovery.js` (A), `.../usage/components/ProviderLimits/ResetCreditsModal.stories.jsx` (A), `src/shared/ui/v5/review-manifest.js`, `src/shared/ui/v5/stories/...resetcreditsmodal.stories.jsx` (A), `tests/e2e/storybook-surfaces.json`, `tests/e2e/v5-evidence/d02-dialog-reset-credits-modal.json` (A); main-side overlap on `notion-web.js`, `review-manifest.js`, `storybook-surfaces.json`
- #2680 — 3 (M=3): `docs/reference/model-limits.mdx`, `open-sse/translator/concerns/thinkingUnified.js`, `tests/unit/review-2635-efforts.test.js`; main-side overlap on `thinkingUnified.js`
- #2635 — 14 (A=2 M=12): `docs/reference/model-limits.mdx`, `internal/docs/local-ci.md`, `jsconfig.json`, `omp-extension/{README.md,index.test.ts,index.ts,typeChecks.js(A)}`, `open-sse/translator/concerns/thinkingUnified.js`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tests/unit/{omni-explicit-tool-choice-none,omp-extension-install(A),review-2635-efforts}.test.js`; no main-side overlap
- Cross-PR authored overlap: only #2680 <-> #2635, on those same 3 paths.

## Carried receipt limits (exact blobs only)

- #2635: all 14 blobs at `2e9ca2c` match the composed source table in `.orq/review/fix-reviews/pr2635-composed-current.md` (verified 14/14). That receipt is source acceptance only and demands the independent exact-head reduced gate. The gate receipt `pr-sweep/gate-2635-recovery-current.md` is CHANGES at this same head; the earlier READY `gate-2635-dependencies-complete.md` is for the older `8c4fb354` and is not current.
- #2748: all 5 authored blobs at `b889781c` are byte-identical to the source-READY head `cf281076` (verified 5/5); review was Grok 4.7/xAI against an OpenAI author, verdict on the PR. The 29-file difference between `cf281076` and `b889781c` is inherited public history pulled in by the branch's own main merge, not authored by #2748. Exact-head reduced gate still PENDING.
- #2738: 12 of 13 authored paths are byte-identical to the reviewed and gated head `35a0f3c7` (`pr-sweep/review-2738.md` READY, `pr-sweep/gate2-2738.md` CHANGES). The 13th, `playgroundSessionHelpers.js`, differs by exactly one deleted EOF blank line, which is the LOW finding in `pr-sweep/build-train-a.md`. The reviewed and gated head is therefore NOT the pinned head; the exact-head gate must run on `a148b2ca`.
- #2739: pinned `20fefe19` differs from the train-A head `abaf564f` by 3 lines in `web-session-executor.js`, restoring the 499 response contract for adapta-web/deepseek-web, the HIGH finding in `build-train-a.md`. The 67/67 result is the author's report on the repaired head alone, not on the frozen train and not an independent gate receipt.
- #2741: pinned `3345389d` is byte-identical to the train-A merge input. Mac's cross-family review is recorded on the PR, not in-repo. No local receipt exists for this head.
- #2680: `c463` tree == `8c4fb354` tree `40c6dcfb`, zero authored delta, and the branch's merge keeps the parent bytes. Its `thinkingUnified.js` blob `c093e09d` carries the accepted reasoning hunk but not public main's separate GLM-5.3/Flash scalar tier hunk, while #2635's composed blob `f6ee42fd` carries both, so #2680 content is strictly older and would revert the GLM hunk if merged after it. `model-limits.mdx` `7717e493` and `review-2635-efforts.test.js` `bebb8081` are byte-identical to #2635's.

## Unresolved composition contracts and tests

1. #2635 gate FAIL, two inherited cases, both reproduced on public main `fc0d7cd` with the candidate removed (test blobs identical, so neither is candidate-introduced).
   a. `tests/unit/review-a-contrib-docs.test.js` "indexes every top-level internal Markdown document": seven present but unlinked top-level docs — `argon-frozen-contract-2034.md`, `argon-medium-default-2034.md`, `chatgpt-web-raw-download-5324.md`, `provider-checkin-api-2034.md`, `provider-checkin-backend-2034.md`, `provider-parity-refresh-2026-11-28.md`, `veo-optional-quota-preflight-2034.md`. The fix is now owned by the review lane: additive README side `36553a54b7f9dc3f0b17e2ff7cd724e571be81be`, parent `2e9ca2c`, blob `dd8778d6ca72b030231ae1ba41b1a4f8582e7288`, source READY (OpenAI); Sync composes it.
   b. `tests/unit/v5-int-25-coverage.test.js` "dialog GlmResetCardsModal has registry evidence": `src/shared/ui/v5/review-manifest.js` carries zero `GlmResetCardsModal` occurrences on public main, on `2e9ca2c` and on integration tip `848b8138`. The fixes are now owned by Sync: genuine production story plus pending registry, then one regeneration.
   Both failures remain open at the current integration tip.
2. #2738 gate FAIL, blocking and still open: the three generated paths (new stories file, `review-manifest.js`, `storybook-surfaces.json`) select zero related tests, an empty collection that the local gate contract treats as failure. `check-storybook-coverage --mode final` also exits 1 on origin/main and on #2738 standalone, the delta being #2738's own new pending rows (ResetCreditsModal, ComboCard).
3. #2738 also authors the two generated census artifacts directly (`review-manifest.js` +25/-4, `storybook-surfaces.json` +381/-441). Those edits collide with Sync's exclusive final inventory writer role and with public main; they need one coordinated regeneration on the final base.
4. #2741 and #2739 need three-way resolution of `tinycms-web.js`, `zai-web.js`, `deepseek-web.js` and `yuanbao-web.js` against the final base; the executor suites must be re-run on the merged head, not on the frozen train.
5. #2680's `thinkingUnified.js` conflicts with public main and is superseded by #2635's blob.
6. finalSyncbase: PENDING. The sole final inventory writer awaits a real browser check on the source-accepted / nativePASS Modal head `fea2a200535d30bdb43e82d903a7fdbf7565d931` (parent `320b4366c4efe0a6425452cbf106753adcfad6c2`, Modal blob `ec6fc8f565c7a32175186b505505c49ee80778fc`, test blob `5c362dab5fcbd8c332514fc3babd537e48088225`, read-only ref `review/handoff/modal-2792-fea2a200`). That head is already merged into the integration tip, but the browser check and the single coordinated generation are outstanding. Its final SHA and custody are NOT available here: no final SHA, no ETA and no READY is recorded.

## Named ownership

- Sync: sole final inventory writer; GLM production story + pending registry + one regeneration; finalSyncbase custody; the real browser check on `fea2a200`.
- Review lane: the additive `internal/docs/README.md` seven-link repair only (source READY).
- Mac: #2739 / #2741 author lane and their cross-family reviews on the PRs; #2748 author lane, candidate author ownership retained.
- Parent review lane: merge lock, train serialization, cross-family re-review and exact-head gate dispatch.
- Owner: #2680 disposition. This lane proposes neither a closure nor an empty merge and invents no change; the disposition stays the owner's call.

## Serial steps that remain (normal merge order)

1. Sync completes the browser check on `fea2a200` and the single coordinated generation, then publishes the finalSyncbase SHA and custody. No final base exists for composition before that.
2. Owner states the #2680 disposition; nothing here pre-empts it.
3. Sync composes the README seven-link repair, clearing inherited failure 1a.
4. Sync lands the GLM story, registry entry and one regeneration, clearing inherited failure 1b and producing the census baseline #2738's pending rows must be regenerated against.
5. Merge #2635 first among the six: its merge base is exactly the public pin and all 14 blobs are already source-accepted. Run the reduced gate on the merged head and record a cross-family review.
6. Merge #2748 next (no main-side overlap). Exact-head reduced gate and PR-title commitlint required.
7. Merge #2739, then #2741. Resolve the four overlapping executor files against the final base and re-run the executor send suites on the merged head.
8. Merge #2738 last. Regenerate `review-manifest.js` and `storybook-surfaces.json` once, under Sync's single writer, on the final base; re-run storybook coverage and the related selection so the three generated paths collect tests.
9. For every PR: reduced gate on the exact merged head from a clean main checkout, a cross-family review recorded on the PR, plus commitlint range and PR title.

## Limits of this map

- No source, inventory, approval or status change. Only this report is written.
- No old branch is claimed approved; only the specific paths and blobs listed above carry.
- Prior receipts cited are not current: #2635's gate is CHANGES; #2738's receipts cover `35a0f3c7`, not the pinned `a148b2ca`; #2739's 67/67 is an author report on the repaired head alone; #2741's review lives on the PR; #2748's source READY is not an exact-head gate.
- Composition into the final base is not simulated here: no merge was performed and no merge result was written.
