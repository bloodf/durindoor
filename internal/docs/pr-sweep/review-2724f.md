Verdict: READY
PR: #2724 "test: split the vitest suite into unit and integration projects" (https://github.com/bloodf/durindoor/pull/2724)
Head: fab8cacc7b9443834daf8b544617ea57bf68c3e7 (fix commit on the previously reviewed head a5110a8dcfaa4174760b52948f8a855240233720)
Merge-base with origin/main: 795f37e414a149fae28531bc486e1918eda96320 (origin/main now 8cc1101db890fd129f7d078e10a7c139766d359d)
Diff vs merge-base: 5 files, +309/-1 -- tests/__baseline__/check-vitest-projects.mjs (new), tests/__baseline__/vitest-projects.mjs (new), tests/package.json (+1 script), tests/unit/vitest-projects-classifier.test.js (new), tests/vitest.config.js (modified). No existing test, assertion, known-fails.txt entry or generated Storybook/approval file is touched, so no regression test was dropped or weakened.
Fix commit fab8cacc vs a5110a8dc: extensionless/typed import resolution (tests/__baseline__/vitest-projects.mjs:13,43-47), fail-closed unresolved local imports (:113), CACHE_VERSION = sha256 of the classifier source (:12). All three close the P2 raised on a5110a8dc; the fixture covers .js/.mjs/.cjs/.jsx/.ts/.tsx, bare and index forms.
All commands below ran with a fresh private HOME/DATA_DIR/TMPDIR/XDG_CACHE_HOME under /var/tmp, `env -i PATH`, `timeout -k 5s 295s`, node_modules symlinked from the main checkout; no pnpm/npm/corepack install, no live provider, no browser, no full-inventory suite.
- `git fetch origin`: exit 0.
- `node tests/__baseline__/check-vitest-projects.mjs`: exit 0; unit 880, integration 2505, total 3385; no duplicate membership; union == root include/exclude inventory; default discovery == inventory; repo-root run identical.
- `node tests/node_modules/vitest/vitest.mjs list --filesOnly --json` (cwd=tests): exit 0; 3385 entries, 3385 unique; byProject integration 2505 / unit 880.
- mandatoryTestInventory vs discovery: missing 0 (3385 == 3385). Collected 0 *.live.test.js, 0 omp-extension, 0 dist, 0 embeddings.cloud, 0 .omc/.claude.
- 12/12 CI batches through the repo's own fullBatchArgs + combineBatchReports: exit 0 each; 3385/3385 suites, 37032 tests, 36921 passed, 0 failed, 111 pending, 0 unhandled errors, 0 runtime-error suites; every batch report covers exactly its batch. Batch wall time 74.6-107.8 s (host load ~13), inside the 300 s ceiling.
- analyzeVitestReport on the merged report: exit 0; 0 regressions, 0 raw failures, 0 stale baseline entries.
- `vitest run unit/vitest-projects-classifier.test.js unit/review-x-dead-baseline.test.js`: exit 0; 2 files, 44 tests passed.
- `node scripts/build-anti-slop-plugin.mjs && node scripts/check-anti-slop.mjs`: exit 0; 0 diagnostics across 3411 files.
- Independent cold-cache re-derivation of the split (isolated cache, classifier copied out of the tree): unit 880 / integration 2507 of 3387 scanned, byte-identical to the warm split; cold 14.4 s, warm 1.5 s.
- `git merge-tree --write-tree origin/main <head>`: clean tree, no conflicts; origin/main has not touched tests/vitest.config.js, tests/__baseline__/ or tests/package.json since the merge-base.
- `git show --remerge-diff a34586b9ed` (only merge in the range): empty diff, no conflict resolutions to check.

Findings (no medium or higher; both LOW):

- LOW 1 -- tests/vitest.config.js:35 `root: __dirname` narrows the documented repo-root invocation.
  main: `node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js usePagination` -> exit 0, 7 passed (src/shared/hooks/usePagination.test.js).
  head: same command -> exit 1, "No test files found".
  9 tracked test files live outside tests/. 6 are node:test files that fail collection under Vitest on main (exit 1, "no tests"), so the pin removes 6 already-broken collections; the other 3 (src/shared/hooks/usePagination.test.js, src/app/(dashboard)/dashboard/playground/playground{ConnectionPinning,Helpers}.test.js) are Vitest files main could collect from the repo root and the head cannot. No gate coverage is lost: CI runs with cwd=tests (so main never collected them either) and scripts/checks-select.mjs only ever selects tests/**. Net effect is mixed, so this is not a gate regression, but it is a behaviour change beyond the PR's stated scope and it contradicts "No test ... was changed or removed". Optional fix: drop root pinning plus the repo-root assertions at check-vitest-projects.mjs:39-41, or move those 3 files under tests/.
- LOW 2 -- tests/vitest.config.js:90-92 -- the advertised follow-up ("a later change can give the unit project more workers") also needs sequence.groupOrder.
  Vitest 4.1.12 groups projects by sequence.groupOrder and requires equal maxWorkers inside a group (tests/node_modules/vitest/dist/chunks/cli-api.B0Pz1_R7.js:3885-3894). Reproduced with two projects at maxWorkers 8 and 4 and the same groupOrder: the run aborts with 'Projects "unit" and "integration" have different 'maxWorkers' but same 'sequence.groupOrder''. With distinct groupOrder values the same config passes. No impact at this head; it fails loudly for whoever does the follow-up.

Notes (not findings):
- tests/package.json:12 adds "test:projects", but no workflow invokes it, so the partition invariant is not enforced in CI; tests/unit/review-x-dead-baseline.test.js only requires a textual reference, so it passes.
- The projects' exclude lists are absolute paths. No tracked test path contains a glob metacharacter today (0 matches), so no file is double-collected; a future path with one would fail the gate's batch-collection check loudly rather than silently.
- Misclassification is functionally harmless at this head: both projects inherit the same environment, setup, aliases, timeouts and worker cap, and every file runs exactly once, so a wrong unit/integration label only affects the planned later worker rebalance. 2490 of 3385 files are integration for a real resource and only 15 for an unresolved import (fail-closed), so the split is well founded.
- The two projects share one worker pool: Vitest puts both in groupOrder 0 with the same maxWorkers 4, and sampling the vitest parent during a batch showed 4 worker forks, not 8. The PR's "concurrency does not change" claim holds and the 4-worker cap that guards against SQLite lock contention is preserved.
- Commitlint is not installed in the shared node_modules, so the range check could not run locally; all 9 commit subjects use allowed types and stay within the 100-character limit.
