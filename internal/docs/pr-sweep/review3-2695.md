Verdict: READY
PR: #2695 "fix(storybook): reconcile Firefly review story inventory" (base main, draft, Closes #2694)
Head: dcf39f4c75e8d869d0ce2d96f983eb14fd540a3d
Merge-base with origin/main: c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492
Old reviewed head: c862b331c653458a2c4a03e24f000688818efb87 (one commit ahead: dcf39f4c75)
PR diff vs merge-base: 4 files (internal/docs/v5-interface-integration-1300.md, package.json, scripts/gen-v5-stories.mjs, tests/unit/gen-v5-stories-check-2694.test.js). No test, lockfile or tests/__baseline__/known-fails.txt change; nothing dropped or weakened.
Prior unit fix-2695.md raised one medium (generated story drift undetected at c862b331c6). dcf39f4c75 addresses it; nothing else changed between the two heads.

Merge-commit resolution (git show --remerge-diff c862b331c6):
- Only tests/e2e/storybook-surfaces.json conflicted, in the inventoryReconciliation block. Resolution took main's side (sourceCensusSha256 3697b23b..., pendingRows 464, retainedApprovedRows 196); the branch's 452/197/ba287415 values were dropped.
- Main's behaviour survives: the head tree's tests/e2e/storybook-surfaces.json is byte-identical to origin/main's (cmp exit 0), so main's approvals, review history and pending rows are exactly preserved.
- The PR's fix survives: the head tree's src/ (review-manifest.js and the Firefly review wrapper src/shared/ui/v5/stories/src-app-dashboard-dashboard-providers-id-fireflybrowserpanel.stories.jsx) is byte-identical to main's, and the generator reproduces it exactly. The Firefly manifest entry (Disabled/Configured) is present.
- #2694: the generator/tracked-set drift it reported no longer exists at this head, and --check now enforces reproducibility. The net contribution over main is the check, its test, the npm script and the doc lines.

Commands (detached worktree at the head with node_modules, tests/node_modules, website/node_modules, cli/node_modules symlinked from the main checkout; every command env -i PATH="$PATH" with a private HOME/DATA_DIR/TMPDIR/XDG_CACHE_HOME under /var/tmp and timeout -k 5s 295s):
- git fetch origin; git worktree add --detach; git merge-base; git diff --stat; git show --remerge-diff c862b331c6: exit 0.
- node scripts/gen-v5-stories.mjs --check (head): exit 0, "V5 stories are up to date."
- node scripts/gen-v5-stories.mjs (write) on a copy of the head's src/: exit 0, "Generated 206 source-backed review surfaces with 1218 scenarios."; diff -rq vs the head tree and vs the main checkout's src/: exit 0 both times (byte-identical, idempotent).
- --check on mutated copies: deleted story -> exit 1, "create src/shared/ui/v5/stories/src-shared-components-footer.stories.jsx"; stale review-manifest.js -> exit 1, "change src/shared/ui/v5/review-manifest.js"; extra story file -> exit 1, "delete src/shared/ui/v5/stories/zzz-obsolete.stories.jsx"; missing stories directory -> exit 1 with 206 "create" lines, directory not created, no .tmp written, manifest unchanged (check is read-only).
- vitest run unit/gen-v5-stories-check-2694.test.js --maxWorkers=2: exit 0; 1 file, 2 tests passed.
- vitest run unit/1300-v5-storybook-inventory.test.js unit/storybook-inventory-sync.test.js unit/v5-int-05-provider-stories.test.js unit/gen-v5-stories-check-2694.test.js: exit 0; 4 files, 33 tests passed.
- vitest run unit/v5-usage-preservation.test.js unit/v5-admin-model.test.js unit/v5-int-05-provider-stories.test.js: exit 0; 3 files, 34 tests passed.
- vitest list --filesOnly: exit 0; the new test file is in the test:ci discovery inventory.
- node node_modules/eslint/bin/eslint.js scripts/gen-v5-stories.mjs tests/unit/gen-v5-stories-check-2694.test.js: exit 0, no findings.
- git diff --check <merge-base> <head>: exit 0. Conflict-marker grep over the head tree: no matches. JSON.parse of tests/e2e/storybook-surfaces.json: OK. Import of review-manifest.js: 206 entries.
- Not run: commitlint (absent from the shared node_modules); Storybook build and sync-storybook-inventory --check (need storybook-static/index.json, out of scope). The commit subject "fix: detect stale V5 story inventory" and the PR title both use allowed types and stay under the 100-character subject limit.

Findings (none medium or higher):
- Low, scripts/gen-v5-stories.mjs:60-70: the commit subject says "stale V5 story inventory", but --check only validates the generated stories and src/shared/ui/v5/review-manifest.js; it does not validate tests/e2e/storybook-surfaces.json. That file has its own guard (scripts/sync-storybook-inventory.mjs --check, and tests/unit/1300-v5-storybook-inventory.test.js which is green here), and internal/docs/v5-interface-integration-1300.md:61 states the narrower scope accurately.
- Low, package.json:11: no workflow under .github/workflows/ invokes check:v5-stories; the guard reaches CI only through tests/unit/gen-v5-stories-check-2694.test.js, which test.yml runs via pnpm run test:ci. Adequate for #2694's "add an appropriate check".
- Low, scripts/gen-v5-stories.mjs:57-59: --check ignores a leftover *.stories.jsx.tmp from an interrupted write, the same blind spot as the write path. Reproduce: copy a generated story to <name>.stories.jsx.tmp, run --check; exit 0, "V5 stories are up to date."
- Info, scripts/gen-v5-stories.mjs:19: walk() throws ENOENT when src/app is absent; pre-existing and unchanged by this PR.

Conclusion: #2694 is addressed at dcf39f4c75. The generated V5 story set and the review manifest match the generator byte-for-byte, the Firefly review wrapper and its manifest entry survive the merge, main's inventory and approvals are untouched, and generator reproducibility is now enforced by a committed check plus a regression test. No medium-or-higher finding; READY.
