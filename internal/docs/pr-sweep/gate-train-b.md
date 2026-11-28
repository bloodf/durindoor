Verdict: CHANGES
PR: merge train-b — #2627 #2705 #2716 #2695 #2724 #2708 (head recorded at internal/docs/pr-sweep/build-train-b.md:5)
Head SHA: 84dfaaf7756f92884a138d5685118c46bc07ef1b
Merge-base with origin/main: 4697907ce0b7563b720f70c60b11deecb3e4fd19 (equals origin/main)
Changed: 219 files — 45 under src/, 37 under open-sse/, 88 under tests/, 46 docs, 3 other; 0 .ts/.tsx, so the typecheck step was skipped.
Method: detached worktree at head; node_modules, tests/, website/ and cli/ node_modules symlinked from /home/stormtrooper/Developer/github.com/bloodf/durindoor-network; every command ran with a private HOME/DATA_DIR/TMPDIR/XDG_CACHE_HOME under /var/tmp, `env -i PATH="$PATH"`, `timeout -k 5s 295s`. No pnpm/npm/corepack install, no ~/.9router access, no live provider, no browser/e2e/full-inventory run, read-only on remotes.

Commands at head (exit code)
- `node node_modules/eslint/bin/eslint.js src`: 0 — 0 errors, 369 warnings.
- `node scripts/build-anti-slop-plugin.mjs`: 0; `node scripts/check-anti-slop.mjs`: 0 — 0 diagnostics across 3480 files.
- Typecheck: skipped — none of the 219 changed files is .ts/.tsx.
- `node node_modules/next/dist/bin/next build --webpack`: 0.
- `(cd cli && node scripts/build-cli.js)`: 0 — finished inside the 295 s ceiling, so no base rerun was needed.
- `node node_modules/storybook/dist/bin/dispatcher.js build`: 0 — storybook-static/ produced.
- `node scripts/sync-storybook-inventory.mjs --check`: 0 — builtIndexSha256 753d2cd2…, sourceCensusSha256 ba5198f2…, pendingRows 467, retainedApprovedRows 194 (identical to build-train-b.md).
- `node scripts/check-docs.mjs`: 0; `node scripts/gen-provider-catalog.mjs --check`: 0; `node scripts/gen-registry-index.mjs --check`: 0; `node scripts/check-agent-index.mjs`: 0.
- Commitlint `--from=4697907ce0 --to=84dfaaf775`: 0 — 4 commits checked (merge commits ignored), 0 problems, one body-max-line-length warning each.
- Commitlint on the PR title `refactor(dashboard): split combos and playground, move three web executors onto the session base`: 0.

Related tests
- Prescribed `vitest related` over the 85 changed source files, 9 batches of ≤10: 8 batches exited 0 with "No test files found"; batch 4 (contains package.json) timed out at 295 s after starting 427 files. See finding 3.
- Prescribed `vitest related` over the 88 changed test files, batch 1 (contains tests/package.json): timed out at 295 s after 280 files, 0 failed assertions.
- Authoritative re-run with `vitest run` (no `related` filter): 88 changed test files in 5 batches → exit 0 each; 83 test files, 1256 tests passed, 0 failed.
- Direct importers of the changed source files (git grep; 569 files, excluding tests/translator/real and *.live) in 15 batches → 13 exit 0, 2 exit 1. Total 652 test files: 650 passed, 2 failed; 10961 tests passed, 2 failed (findings 1 and 2).
- Both failing files rerun in isolation: head exit 1 (2 assertions failed); base 4697907ce0 exit 0 (2 files, 16 tests passed).

Findings
1. High — tests/unit/port9r-proxy-refresh-884.test.js:48 — `expect(mocks.update).toHaveBeenCalledWith("github-connection", {...})` now receives a third argument `{ returnCommitResult: true, shouldCommitConnection: [Function] }`, while the assertion still expects two. Introduced by PR #2708: it adds the persisted-row guard at src/sse/services/tokenRefresh.js:271-274 and forwards it at src/sse/services/tokenRefresh.js:279. The test file is not in the train's changed set, so no PR updated the assertion.
   Repro: `cd tests && node node_modules/vitest/vitest.mjs run --config vitest.config.js tests/unit/port9r-proxy-refresh-884.test.js` → 1 failed. Same command at base 4697907ce0 → 2 passed.
2. High — tests/unit/project-id-proxy-routing.test.js:111 — expects `updateProviderConnection` to be called twice, gets once: the new `if (!applied) return storedWinnerCredentials(...)` early return at src/sse/services/tokenRefresh.js:393 and src/sse/services/tokenRefresh.js:452 returns the stored winner before the project-id write happens. Introduced by PR #2708.
   Repro: `cd tests && node node_modules/vitest/vitest.mjs run --config vitest.config.js tests/unit/project-id-proxy-routing.test.js` → 1 failed. Same command at base 4697907ce0 → 14 passed.
3. Info (gate tooling, not a PR defect) — vitest 4.1.12 `related` selection is degenerate in this repo: the positional paths are matched as test-file filters as well, so a batch of changed source paths selects nothing ("No test files found", exit 0), while any batch containing package.json matches the default forceRerunTriggers `["**/package.json/**", "**/{vitest,vite}.config.*/**"]` (tests/node_modules/vitest/dist/chunks/defaults.9aQKnqFk.js:59) and returns the whole inventory, which exceeds the 295 s ceiling. The prescribed coverage was therefore re-run directly with `vitest run`.
   Repro: `cd tests && node node_modules/vitest/vitest.mjs related --run --config vitest.config.js <abs src path> <abs src path>` → "No test files found, exiting with code 0".
4. Info — PR #2708 alone (20c2043f129dc7d89ef5c66e78bc3bb241cf3a5a) fails 5 assertions across the same two files (2 in port9r-proxy-refresh-884, 3 in project-id-proxy-routing); the train head narrows that to the 2 above. #2708 is the only PR in the train that contributes a failing file; #2627, #2705, #2716, #2695 and #2724 are green on every command above.
