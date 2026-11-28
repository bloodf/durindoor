Verdict: CHANGES

PR: https://github.com/bloodf/durindoor/pull/2635 — "fix: retain reasoning for unlisted OpenAI models" (draft; GitHub head `485a3ba0d`, base `review/upstream-2607-fixes`, state CONFLICTING).
Reviewed head: `b1e6018876303c1550651acf44cbfbe37b131d7c` (`sweep/2635` = merge `6541b42c93` of #2627 head `dac6def1d9` into `485a3ba0d`, plus `b1e6018`).
Merge-base with origin/main: `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492` (origin/main has since advanced to `8cc1101db8`).
PR delta vs merge-base: 18 files, +598 / -49.

## Commands
Fresh private HOME/DATA_DIR/XDG_CACHE_HOME/TMPDIR under /var/tmp; `env -i PATH="$PATH"`; `timeout -k 5s 295s`; detached worktrees with node_modules, tests/, website/ and cli/ node_modules symlinked from the main checkout; no pnpm/npm/corepack install; no live provider, service, browser or e2e suite; `~/.9router` never touched.

- `git fetch origin` → exit 0. `gh pr view 2635 --comments` → exit 0 (5 prior owner comment bodies: 3 issue comments + 2 review summaries, 0 inline review comments; GH_CONFIG_DIR pointed at the existing gh config, so the earlier BLOCKED "gh exit 4" reason is resolvable without touching credentials).
- `gh pr view 2635 --json …` → exit 0 (head `485a3ba0d`, base `b86d30e7ac`, draft, CONFLICTING, 8 files).
- `git show --remerge-diff 6541b42c93` → exit 0 (5 conflict files). `git merge-tree --write-tree 485a3ba0d dac6def1d9` → exit 0, tree `fcb91ea4711d`.
- `git diff --stat c0ab5d52df b1e6018` → exit 0 (18 files). `git diff --stat origin/main b1e6018` → exit 0 (21 files).
- Storybook inventory approval diff main vs head (node) → exit 0; 666 → 667 rows, 0 dropped, 0 approval/review-status changes, 1 new pending row (`ModelsCardContext`).
- `node scripts/check-docs.mjs` → exit 0 at main `8cc1101db8` ("Documentation integrity checks passed"); exit 1 at head (missing anchor, finding 1).
- vitest `unit/review-2635-efforts` + `unit/none-only-effort-review` + `translator/openai-responses-family-thinking` → exit 0; 3 files, 50 tests passed.
- vitest 6 branch-contributed files (2627 probe/model-probe/ModelsCard/terminal/abort-chain/browser-checkpoint) → exit 0; 6 files, 56 tests passed.
- vitest main's newer `unit/website-browser-checkpoint-playwright.test.js` against the head → exit 1; 1 failed / 3 passed (finding 3).
- effort probe over both heads (node, no repo file) → exit 0; results quoted per finding.

## Findings

### 1. Medium — the merge resolution dropped main's published "Provider thinking setting" section and breaks the docs gate
`docs/reference/model-limits.mdx`: main keeps `## Provider thinking setting` (lines 94-105, 106 lines); the reviewed head has no such heading (94 lines). Git's own automatic merge keeps it (`git show fcb91ea4711d:docs/reference/model-limits.mdx` → line 98), so the human conflict resolution took the PR side for the whole conflicted hunk and discarded main's addition.
Impact: `docs/features/model-auto-sync.mdx:59` links to `../reference/model-limits.mdx#provider-thinking-setting`, a dangling anchor on the published reference page, and the repo gate fails: `node scripts/check-docs.mjs` → exit 1, `docs/features/model-auto-sync.mdx: missing anchor #provider-thinking-setting in docs/reference/model-limits.mdx` (same command at main → exit 0). The `auto`/`none`/`off`/`on` provider-thinking semantics lose their reference page.
Repro (exit 0): `git show origin/main:docs/reference/model-limits.mdx | grep -c "^## Provider thinking setting"` → 1; `git show b1e6018:docs/reference/model-limits.mdx | grep -c "^## Provider thinking setting"` → 0; `git show fcb91ea4711d:docs/reference/model-limits.mdx | grep -n "Provider thinking setting"` → 98.
Fix: keep main's section in the resolved file and take only the PR's "next higher declared tier" sentence from the conflicted paragraph.

### 2. Medium — the head still carries #2627's Playwright report dir inside the scratch that is deleted on exit
`website/playwright.config.mjs:68` uses `outputDir: join(tmpdir(), "omc-docs", …)` while the scratch override at `website/playwright.config.mjs:33-37` rewrites `TMPDIR` to `/tmp/dd-pw-*` and `rmSync`es it on exit. `tmpdir()` therefore resolves to the ephemeral scratch: Playwright traces/videos are deleted when the run ends, and `website/scripts/verify-docker.sh:52` mounts `/tmp/omc-docs` and captures an empty `test-results` dir. Main keeps `/tmp/omc-docs/playwright-docs-results-${plan.port}`.
Repro (exit 0): `cd website && node -e 'const {default:c}=await import("./playwright.config.mjs");console.log(c.outputDir)'` → head `/tmp/dd-pw-7F3ZVC/omc-docs/playwright-docs-results-34685`; main → `/tmp/omc-docs/playwright-docs-results-<port>`.
This is #2627's own Medium finding (internal/docs/pr-sweep/review-2627.md, finding 1) and is unresolved at this head.

### 3. Medium — the head's playwright config lacks main's newer `VITEST` guard, so main's current test fails against it
`website/playwright.config.mjs:33` at the head is `if (process.env.TEST_WORKER_INDEX === undefined)`, while main guards with `&& !process.env.VITEST` (same line on main). Main's newer `tests/unit/website-browser-checkpoint-playwright.test.js:81` asserts that importing the config under Vitest does not allocate runner scratch; against this head it fails.
Repro (exit 1): copy `origin/main:tests/unit/website-browser-checkpoint-playwright.test.js` into the head worktree and run vitest → 1 failed / 3 passed, `expected '/tmp/dd-pw-TCiRZv' to match /long-output-path/`.
Impact: re-merging this branch onto current main conflicts in `website/playwright.config.mjs`; resolving that conflict toward the branch breaks main's test. Main has not touched the other four conflict files since `c0ab5d52df`, so those resolutions are still current.

### 4. Low — the PR's empty-declared-tier semantics were dropped and the PR's own regression expectation was edited to match
`open-sse/providers/thinkingLevels.js:205-207` keeps main's `!Array.isArray(caps.thinkingEfforts)`; the PR branch had `|| caps.thinkingEfforts.length === 0`. With `thinkingEfforts: []` declared, any reasoning effort now fails locally with HTTP 400 ("it declares no efforts, which cannot enable reasoning") instead of the PR's `high` fallback, and `b1e6018` flipped the PR's assertion in `tests/unit/review-2635-efforts.test.js:58` to `expect(() => …).toThrow()`.
Repro (exit 0, probe over both heads): head → `THROWS 400`; PR head `485a3ba0d` → `"high"`. Consistent with main's documented rule, and the unlisted-model row has `thinkingEfforts = null`, so the PR's headline fix is unaffected — recorded as a divergence, not a blocker.

### 5. Low — duplicate `## OpenAI batch input limits` section (inherited from #2627, tracked by #2691)
`docs/reference/environment.mdx`: `grep -c "^## OpenAI batch input limits"` → 2 at the head, 1 at main. Already recorded as Low in internal/docs/pr-sweep/review-2627.md (finding 2); `check-docs` does not fail on it.

## What survived the merge (checked, not findings)
- `open-sse/translator/concerns/thinkingUnified.js`: main's none-only rejection (`:511-514`, `:553`) and the PR's rank fallback (`:516-517`) are both present; the PR's "never fold onto `none`" filter survives through main's `.filter(… tier !== "none")` (`:509`). Main's #2648 protection is restored — at the PR head `thinkingEfforts:["none"]` + `high` returned `"high"`, at this head it throws 400.
- PR headline intact at this head: unlisted `openai/gpt-7-future` → `max` = `"max"`, `ultra` = `"max"`, unknown tier = `"high"` (probe, exit 0).
- `open-sse/config/providerModels.js:10-12` keeps main's `declaresNoReasoningTier`/`isRecord` imports and the PR's `OPENAI_RESPONSES_FAMILY` import; `open-sse/config/openaiResponsesFamily.js` and the `capabilities.js` fallback are already on main via #2711.
- Storybook inventory: 196 approvals retained, 0 changed, 1 new pending row; `tests/__baseline__/known-fails.txt` unchanged (0 bytes).
- Merge residue: `open-sse/translator/concerns/thinkingUnified.js:562` repeats the now-unreachable throw from `:553`; no behavioural effect.
