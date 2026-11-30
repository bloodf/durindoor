Verdict: READY
PR: #2635
Old head: 485a3ba0d2add5200a0fc1f86551094179d1943a
Side branch: sweep/2635-current
Side head: 2a581ff1b97f9df5583cd56c63b5db005b01f60b
Side parents: 485a3ba0d2add5200a0fc1f86551094179d1943a, 1a790a2b16380245b33774e6c019407c1e00e252
Side tree: f144fa756cb03efb5220ae4d6906e01fb72f2e2d
origin/main: 1a790a2b16380245b33774e6c019407c1e00e252
origin/main tree: 32dd2746bd89ba5c56d7f126fbf56a1df6a128ad
Delta vs origin/main, 3 paths:
- docs/reference/model-limits.mdx
- open-sse/translator/concerns/thinkingUnified.js
- tests/unit/review-2635-efforts.test.js
Conflicts: 12. Non-reasoning paths took current main, including #2764's 11 translator/test paths and tests/e2e/storybook-surfaces.json. docs/reference/environment.mdx dropped the old branch's duplicate batch section. providerModels.js and thinkingLevels.js resolved to main bytes: declaresNoReasoningTier, isRecord, and an empty effort array is not unknown.
Thinking: kept main's none-only throw, empty-list rejection, disabled-reasoning behavior, and the Provider thinking setting section. Unlisted unknown efforts become high, ultra becomes max, and known tiers pass through. Declared tiers move to the next higher non-none rung. When every declared tier is lower, the result stays the lowest non-none tier, so none-only-effort-review is unchanged. The PR's empty-list case now expects HTTP 400 instead of high.
Commands used a fresh private HOME, DATA_DIR, TMPDIR, and XDG_CACHE_HOME, env -i, and timeout -k 5s 295s. Root and tests links pointed at the existing gate integration install; the main checkout's esbuild and eslint links are broken. No install.
- git fetch origin, worktree add, merge origin/main: merge exit 1; commit exit 0.
- node scripts/check-docs.mjs: exit 0.
- eslint on thinkingUnified.js and review-2635-efforts.test.js: exit 0.
- Vitest run of review-2635-efforts, none-only-effort-review, none-only-gemini-native-level, and openai-responses-family-thinking, maxWorkers=2: exit 0, 4 files, 79 passed, 0 failed.
- git diff --check and merge-base --is-ancestor for the PR head and origin/main: exit 0.
- The 11 #2764 paths, storybook inventory, and known-fails.txt match origin/main.
Risk: the reduced gate and cross-family review stay with the parent. No push.
