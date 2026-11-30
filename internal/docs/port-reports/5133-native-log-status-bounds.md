# #5133 native log and status bounds

## Verdict

DONE_WITH_CONCERNS. F1, F2, F3, and F4 are fixed on the reviewed e25 slice. Independent delta review is still required. This is not a release READY claim, and e25 itself was CHANGES, not READY.

Source authority remains decolua/9router base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head `27277a06a962ee2d411163668617f1c1509f7e99`. No new upstream intake. The local parent of this correction is `e25d7d0239adcab0342a87c3f9951c6a0f7ce2b3`. The correction head is the commit that adds this report.

## Dispositions

| Finding | Disposition |
| --- | --- |
| F1 log total bound | Accepted and fixed. A 60-commit by 200-stat-row log no longer emits 50 unbounded commits. |
| F2 short-log no-op | Accepted and fixed. A 162-byte default log shrinks while keeping the subject, both body lines, and the author/date lines. |
| F3 status file cap | Accepted and fixed. Known porcelain and plain file rows stop at 10 with an exact omitted count. |
| F4 tests pinned the regressions | Accepted and fixed. New bounds tests failed on the parent and pass on this head. Two short-log exact assertions in `tests/unit/rtk.test.js` now expect the shorter render. |
| F5-F9 | Not in this order. Not re-reviewed and not changed. |

Nothing in F1-F4 was rejected.

## Bounds and counts

`GIT_LOG_MAX_LINES` is 200 content lines. A commit is emitted only when the whole rendered commit fits in the lines still available. `GIT_LOG_MAX_COMMITS` remains 50 and still counts graph and oneline entries as commits. The trailing line `... (N more commits)` is outside the 200, and N is the number of commits not emitted.

Each commit still keeps `GIT_LOG_BODY_LINES` (3) message lines. Further message lines use the existing marker `[+N lines omitted]`. Signed-off-by and Co-authored-by stay dropped. Reviewed-by stays ordinary body text.

Stat, numstat, name-only, name-status, and other non-message rows share `STATUS_MAX_FILES` (10). Rows past that use a separate marker, `[+N rows omitted]`. N does not include omitted message lines. Extra Author/Date/Commit header lines past the same 10 also add to that row count. One `... diff body omitted` marker still replaces an embedded patch. The first three body lines are not dropped to buy the bound.

`STATUS_MAX_UNTRACKED` is 10. Porcelain `??` rows use that cap as one group. Other porcelain file rows use `STATUS_MAX_FILES` as one group. Plain tabbed file rows are capped per section; a section whose header is `Untracked files:` uses the untracked cap. The marker is `... +N more`, and N is the omitted known rows in that group. Rows stay raw. Old `Staged` / `Modified` / `Untracked` bucket strings are not restored.

The `  Subject: ` label stays when that render is shorter than the input. When it is not, only the label is removed and the subject text stays, if that compact render is shorter. If neither render is shorter, the input passes through. A one-line `abc1234 Subject` record is that irreducible case. The filter does not claim that every input shrinks.

## What the counts mean on the repro

Worked log example, not a timing result: 60 commits, each `commit` / `Author: A` / `Date: D` / subject / 200 `src/fN.js | 1 +` rows. Each emitted commit is 15 lines: header, author, date, labeled subject, 10 file rows, and `[+190 rows omitted]`. `floor(200 / 15)` is 13 commits. `60 - 13` is 47, so the last line is `... (47 more commits)`. Output length is 196 lines.

Before the fix, that same shape was measured at 12360 input lines and 10201 output lines. The red test stopped at the first assertion: 50 commit headers were emitted, not 13.

Worked status example: `## main` plus 500 `??` rows is 501 input lines. Output is `* main`, the first 10 `??` rows, and `... +490 more` (12 lines). Three ` M` / ` D` rows still compare equal to the input. Headerless three-row porcelain in the adversarial test was not edited.

## Preserved contracts

Unchanged and still passing: [the frozen log/status literals](./5133-log-status.md), including body and trailer budgets, commit-cap wording, decorated metadata, stat and name rows, the single diff marker, unknown log text, empty and branch-only clean status, dirty porcelain, hint removal, and unknown status rows. Cursor placement, fail-open behavior, ANSI and runner diagnostics, selection, and concatenated head/tail checks were not edited. `tests/__baseline__/known-fails.txt` was not edited. No test was skipped.

The three-row porcelain assertion was never evidence that a cap existed. It still expects the three raw rows, and the new tests cover the 500-row case.

## Evidence

Private run directory: `/var/tmp/dd-rtk-bounds.DGIZvH`. Each command used `timeout 295`, `env -i`, and private `HOME`, `DATA_DIR`, `TMPDIR`, and `XDG_CACHE_HOME`. No provider or publisher credentials were passed. No full suite, build, browser, service, or production data access.

Red, before the filter edit, from `tests/`:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/rtk-log-status-bounds.test.js --maxWorkers=2
```

Exit 1. `Test Files  1 failed (1)`. `Tests  6 failed | 2 passed (8)`. The two passes were the three-row porcelain identity and the irreducible oneline. Failures: commit-header length 50 instead of 13; the mixed body/stat fixture passed through unchanged; `expected 162 to be less than 162`; porcelain line 11 was `?? u10.js` instead of `... +490 more`; plain status kept `src/10.js` and `notes-10.txt`; capped dirty porcelain kept ` M f10.js`. Log: `red.log`.

Green, after the correction, from `tests/`:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/rtk-log-status-bounds.test.js unit/rtk-log-status-5133.test.js unit/rtk.test.js unit/buildOutputFilterAdversarial.test.js unit/rtk-cursor-pretranslate.test.js unit/rtk-grep-log-misdetect.test.js unit/rtk-git-diff-5133.test.js unit/port-omniroute-rtk-outcomes.test.js --maxWorkers=2
```

Exit 0. `Test Files  8 passed (8)`. `Tests  172 passed (172)`. Log: `green.log`.

Scoped ESLint, `timeout 295 node node_modules/eslint/bin/eslint.js` on `open-sse/rtk/constants.js`, `open-sse/rtk/filters/gitLog.js`, `open-sse/rtk/filters/gitStatus.js`, `tests/unit/rtk-log-status-bounds.test.js`, and `tests/unit/rtk.test.js`, with `--max-warnings=0`, exited 0. `timeout 295 node scripts/check-docs.mjs` exited 0 and printed `Documentation integrity checks passed.` `git diff --check` exited 0.

No whole-head parity, no performance ratio, and no claim that every input compresses.
