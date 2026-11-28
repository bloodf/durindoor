Verdict: READY

PR: train of #2627, #2705, #2716, #2695, #2724, #2708 onto `main` (unit branch orq/tp7i2n/build-train-b-a1)
origin/main SHA used: 4697907ce0b7563b720f70c60b11deecb3e4fd19
sweep/train-b: 84dfaaf7756f92884a138d5685118c46bc07ef1b
new side-branch head SHA: 84dfaaf7756f92884a138d5685118c46bc07ef1b (tree 9f9e67c69e4893e8fa4ff555e680b3c4bf63a23a)
squash simulation branch: diag/squash-train-b @ 18a50a8186f0489b4518766d632799113f4c1dad (same tree)

## Merge order and heads
1. #2627 ca20e09cca6ca90bbfebafb2d90d2d9e5ed7f643 → exit 0, clean, 14 files (+601/-32)
2. #2705 db8b178eb584de74bc7fe7a0f23dadffca1185ab → exit 1, conflict (findings 1 and 3)
3. #2716 14629b9f862d02c4437295bb90e61eb658600785 → exit 0, clean
4. #2695 dcf39f4c75e8d869d0ce2d96f983eb14fd540a3d → exit 1, conflict (finding 2)
5. #2724 fab8cacc7b9443834daf8b544617ea57bf68c3e7 → exit 0, clean
6. #2708 20c2043f129dc7d89ef5c66e78bc3bb241cf3a5a → exit 0, clean
7. `chore(storybook): regenerate inventory for train-b` — inventory regenerated after the merges

## Conflicts and how each was resolved
- `src/app/(dashboard)/dashboard/providers/components/ModelsCard.js` (#2705 × #2627) — resolved inside `fetchData`
  only: kept #2627's `refreshGeneration` guard and `useModelProbeErrors` hook, and #2705's `api.get` migration.
- `internal/docs/v5-interface-integration-1300.md` (#2695 × #2627) — both appended sections kept.
- `tests/e2e/storybook-surfaces.json` (#2705) — generated inventory; current branch side taken, then regenerated with the prescribed generator/build/`--write`/`--check` chain.
## Commands (private HOME/DATA_DIR/TMPDIR/XDG_CACHE_HOME under /var/tmp, `env -i PATH="$PATH"`, 295s ceiling)
- `git fetch origin` → 0; `git branch -f sweep/train-b origin/main` → 0; `git worktree add` → 0
- `git merge --no-ff --no-edit <head>` ×6 → 0/1/0/1/0/0 as tabulated; each conflicted merge resolved and
  committed with `--no-edit`; `git grep -l '^<<<<<<<' sweep/train-b` → 0 files with markers
- `node scripts/gen-v5-stories.mjs` → 0 (206 surfaces, 1218 scenarios) and
  `node node_modules/storybook/dist/bin/dispatcher.js build` → 0, on both branches
- `node scripts/sync-storybook-inventory.mjs --write` → 0 and `--check` → 0 on both branches
  (builtIndexSha256 753d2cd2…, sourceCensusSha256 ba5198f2…, pendingRows 467, retainedApprovedRows 194)
- `git diff --check origin/main sweep/train-b` → 0, no whitespace errors
- vitest, 133 test files touched by the six PRs, four batches of 34/34/34/31 → exit 0 each;
  654 + 659 + 261 + 918 = 2492 tests passed, 0 failed
- vitest `unit/{1300-v5-storybook-inventory,storybook-inventory-sync,gen-v5-stories-check-2694}.test.js` → exit 0, 3 files, 21 tests passed, 0 failed
- eslint on `ModelsCard.js` and `useModelProbeErrors.js` → exit 0, 0 errors, 6 warnings (known
  `react-hooks` warnings on the deliberate #2627 cleanup effects; see pr-sweep/review-2633.md)

## Squash-tree comparison
- `git diff --stat sweep/train-b diag/squash-train-b` → exit 0, **empty output: trees are equal**; both are
  9f9e67c69e4893e8fa4ff555e680b3c4bf63a23a, `git diff --quiet` exit 0. The squash branch applied the same six
  heads as squashes in the same order onto origin/main, resolved the same two conflicts the same way and
  regenerated the inventory the same way, so merge order and squash order yield the same tree.
## Findings
1. Medium — `src/app/(dashboard)/dashboard/providers/components/ModelsCard.js:171` — #2627 and #2705 both
   rewrite `fetchData` (#2627 adds the `refreshGeneration` guard and the `useModelProbeErrors` hook,
   #2705/#2716 replace `fetch()` with the shared `api` client); resolved by union, keeping both.
   Repro: `git merge --no-ff --no-edit db8b178eb584de74bc7fe7a0f23dadffca1185ab` on `sweep/train-b` → exit 1.
2. Low — `internal/docs/v5-interface-integration-1300.md:13` — #2695 and #2627 each append a section at
   the same point; both kept. Repro: `git merge --no-ff --no-edit dcf39f4c75e8d869d0ce2d96f983eb14fd540a3d`
   → exit 1.
3. Info — `tests/e2e/storybook-surfaces.json` — generated inventory, conflicted in the #2705 merge; current branch side taken, then regenerated.
4. Info — #2716 contains #2705 (`git merge-base db8b178e 14629b9f` → db8b178e; identical `ModelsCard.js` blob e86286ba81), so the specified order applies the same change twice; #2716 then merges clean.
5. Info — the `ModelsCard.js` resolution must be hunk-scoped: taking the whole incoming side drops #2627's
   `useModelProbeErrors` wiring and fails `tests/unit/models-card-probe-context.test.js` (9 failures).
   Repro: resolve that conflict with `git checkout --theirs`, then run that test file → 9 failed.
6. Info — the six merge commits keep git's default subject (`Merge commit '<sha>' into sweep/train-b`), as the
   work order's `--no-edit` prescribes; `type-enum` is case-sensitive and lists `merge` lowercase, so
   `npx commitlint` may reject them if this branch is pushed through that gate.

No browser, e2e or full-inventory suite was run; no `pnpm`/`npm`/`corepack` install was run (`node_modules` was symlinked from the main checkout); `~/.9router` was never read or written; no live provider or service was used.
