Verdict: ZERO DELTA
PR: #2680
Original head: c9be0660eb3ea88bf770bea245101340256b089c
Parent: 8c4fb354b7cba6a1478fce7dfac8e7fa04f39b02
Side branch: sweep/2680-current
Side head: c46343192b19a67c32136938cbb01171e67c94d4
Side parents: c9be0660eb3ea88bf770bea245101340256b089c, 8c4fb354b7cba6a1478fce7dfac8e7fa04f39b02
Side tree: 40c6dcfbb0a3ab76b31f9fb1b2716446dc402f9d
Parent tree: 40c6dcfbb0a3ab76b31f9fb1b2716446dc402f9d
Delta vs parent, 0 paths.

The none-only reasoning fix is already on the parent. The normal merge keeps parent bytes on every path, including the six none-only paths. No source change was invented. The PR stays open. The parent was not pushed, merged, or called qualified. Its exact native gate remains pending until after #2635 merges.

Conflicts: 2.
- open-sse/translator/concerns/thinkingUnified.js (content) took the parent. That keeps the exported declaresNoReasoningTier guard, the none-only HTTP 400, catalogEffortIntent, and the corrected declared-tier fallback. An unrecognized effort ranks as high, then moves to the next higher declared non-none tier. When every declared tier is lower, the compatibility chain applies: minimal/none to low, ultra to max, max/ultra to xhigh, high, then the first declared non-none tier. The original head's short-circuit through the older highest-tier clamp was dropped.
- tests/unit/none-only-effort-review.test.js (add/add) took the parent. The two overlapping expectations follow that fallback: bogus clamps to low, and max on none/low/medium resolves to low. The none-only HTTP 400 assertions match the original head.
docs/reference/model-limits.mdx auto-merged with the none-only paragraph twice. It was restored to the parent, which already has that paragraph once and the corrected fallback description.
open-sse/handlers/chatCore.js, internal/docs/opencode-go-effort-parity-2034.md, and tests/unit/none-only-gemini-native-level.test.js merged identical to the parent. The passthrough 400 guard is already there. tests/e2e/storybook-surfaces.json and tests/__baseline__/known-fails.txt match the parent. known-fails is the empty blob e69de29bb2d1d6434b8b29ae775ad8c2e48c5391. No stories or census were generated.

Commands used a fresh private HOME, DATA_DIR, TMPDIR, and XDG_CACHE_HOME under /var/tmp/dd2680-current-run, env -i, and timeout -k 5s 295s. Root and tests links pointed at the existing gate integration install. No install. Links were removed before the worktree was removed. The side branch remains.
- git worktree add -b sweep/2680-current from c9be0660: exit 0.
- git merge --no-edit 8c4fb354: exit 1, two conflicts.
- resolve and git commit --no-edit: exit 0.
- git diff --check: exit 0. git diff --name-only parent HEAD: 0 paths.
- node scripts/check-docs.mjs: exit 0.
- Vitest run of none-only-effort-review, none-only-gemini-native-level, review-2635-efforts, and openai-responses-family-thinking, maxWorkers=2: exit 0, 4 files, 79 passed, 0 failed. Four chatCore cases printed a proxyTimelineRepo settings lookup error and still passed.
- git merge-base --is-ancestor for the original head and the parent: exit 0.
- git grep for conflict markers: no markers. git worktree remove: exit 0.

Runtime delta: 0 failed tests. Parent owns the later exact-main native gate and source review. No push.
