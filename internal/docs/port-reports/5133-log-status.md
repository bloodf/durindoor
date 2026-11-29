# #5133 log and status slice

## Frozen source and scope

Compared decolua/9router base `f39d8f07481ae8518e93175f0ecaaafa61573c6c` to head `27277a06a962ee2d411163668617f1c1509f7e99`. The downloaded comparison is 80,271 bytes, SHA-256 `9c2aa129b802f3ea11dce777a3354df100b629337c168770fd2c88f0f7b2aa8f`. The composed local starting head was `77ff413702b8f0cfbb1080b04e99bb9d9cc67b78`. This slice compares changed hunks against that composed implementation, rather than replacing it with the frozen old file.

Source changed-hunk dispositions:

- `filters/gitLog.js`, `@@ -1,94 +1,147 @@`: adopt complete-commit counting with a default of 50, the second argument's commit-count semantics, three retained body lines per commit, Signed-off-by/Co-authored-by removal, per-commit excess-line counts, and dropped-commit counts. Keep the inflation fallback. Preserve local decorated and parent-list headers, AuthorDate/Commit/CommitDate metadata, and file-level stat, binary stat, numstat, name-only and name-status rows. Strip graph columns from subjects and body prose so retaining short bodies still compresses graph logs. Drop graph connectors and Merge metadata as the frozen formatter does. Emit one embedded-diff omission marker without treating patch payload as commit prose. Preserve unexplained non-message rows outside embedded patches instead of spending the body budget on them.
- `filters/gitStatus.js`, `@@ -1,117 +1,69 @@`: adopt preserved porcelain rows, branch-header formatting, branch-only clean markers, empty-input handling, plain section/path preservation, blank-line removal and hint-only `ok`. Stop producing capped Staged/Modified/Untracked buckets. Narrow hint removal to complete standalone parenthesized instructions; do not remove inline or partial lookalikes. Require `## ` for a porcelain header. Preserve unknown rows, including rows after a clean marker, instead of the frozen early break. Retain plain branch context around a clean line.
- `constants.js`, `@@ -3,22 +3,22 @@`: replace the unused log line limit with `GIT_LOG_MAX_COMMITS` and `GIT_LOG_BODY_LINES`; remove status bucket caps after removing their only callers. No compatibility aliases. The git-diff constants already belong to the credited diff slice. Dedup and ls changes are outside this slice.
- `constants.js`, `@@ -36,13 +36,21 @@` and `@@ -57,5 +65,8 @@`: no edits here. Runner registrations are credited in the [runner report](5133-rtk-runner-filters.md); truncation/read-numbered and other constants remain outside this slice.

The registry and autodetect call these public functions with only their input. Their callers remain unchanged. Literal fixtures distinguish the intentional second-argument change by limiting a multiline commit as one unit and sharing the same cap with oneline/graph entries.

## Fixtures and expectation corrections

`tests/unit/rtk-log-status-5133.test.js` uses complete literal expected outputs for body/trailer/omission budgets, reset between commits, multiline/oneline/graph/default commit caps, decorated parent headers, fuller metadata, stats and names, embedded patches, unknown text, empty/clean/dirty/plain/porcelain status and hint boundaries. Reviewed-by remains ordinary body text; only the two frozen trailer names are removed.

ORQ decision3 permits the following separately committed corrections in `tests/unit/rtk.test.js`. The initial scoped run demonstrated all six failures against the old assertions. Fixtures and unrelated assertions remain intact; there are no skips or baseline additions.

| Existing assertion | Before | After and frozen reason |
| --- | --- | --- |
| Default log body | Exclude `More body detail should be dropped.` | Include it, because this fixture has fewer than three body lines. |
| Decorated log body | Exclude `Body detail should be dropped.` | Include the single body line while retaining the decorated-header assertion. |
| Parent-list log body | Exclude the first body line | Include it; additionally exclude the fourth body line and assert `[+1 lines omitted]`. |
| Graph stat log body | Exclude `verbose body line omitted by RTK` | Include this first body line; retain the transformed-output and both stat assertions. |
| Explicit cap | Expect `more lines` | Expect exactly `... (30 more commits)`; keep the output-line bound for this header-only fixture. |
| Plain status buckets | Expect `* main` and a Modified bucket | Expect `On branch main`, the original section and modified row, untracked path and removed hint; retain the path and compression-size assertions. |

## Evidence

Root, CLI and tests dependencies were installed with `pnpm install --frozen-lockfile` in their respective packages. Commands used `env -i` with PATH plus private HOME, DATA_DIR, TMPDIR and XDG_CACHE_HOME under `/tmp/port-5133-log-status-private`, with a 295-second timeout per command. No provider or publisher credentials were passed. No production data, browser, service, build or full-suite access was used.

The required command, from `tests/`, is:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/rtk-log-status-5133.test.js unit/rtk.test.js unit/rtk-cursor-pretranslate.test.js unit/rtk-test-runners-5133.test.js unit/rtk-git-diff-5133.test.js --maxWorkers=2
```

Scoped ESLint covers all five changed JavaScript files. `node scripts/check-docs.mjs` checks docs. Final verification passed: five files, 135 tests; scoped ESLint exited 0; documentation integrity checks exited 0. `git diff --check` also passed. Logs are in the private run directory as `evidence-final.log`, `lint.log` and `docs.log`. The initial run failed only the six documented old-contract assertions; after correction, all assertions pass.

## Remaining whole-head work

This does not close #5133. The credited runner and git-diff slices are not repeated. Other source filter changes, their constants, README changes and upstream test changes outside these two formatters still require their own dispositions and evidence. Independent review and integration gates remain the orchestrator's responsibility. The failure baseline remains empty.

## Retained-gate correction

The retained gate at `246d8d6b889de1d60cbe068b6fc975dd9215f752` ran nine files and found one additional stale assertion in `tests/unit/buildOutputFilterAdversarial.test.js`. Its headerless porcelain fixture expected the removed `Modified: 3 files` bucket. The follow-up gate-repair instruction expands the original file scope to correct that one assertion. It now compares the entire literal three-row output, including both modified paths and the deleted path. No fixture, detection assertion or unrelated test changes.

The gate also flagged eleven removed lines in the earlier `rtk.test.js` correction. Each of the six corrected cases now additionally compares its entire literal output. The default and decorated short fixtures explicitly retain their original bytes under the existing inflation fallback; the parent-list and graph fixtures assert formatted metadata, bodies, stats and omission markers in full. The explicit cap asserts all twenty retained commit headers plus the exact dropped count. Plain status asserts every surviving section and path. These are contract corrections with stronger coverage, not deleted checks.

Repair verification uses the same stripped environment, private directories, two-worker limit and per-command 295-second ceiling. The expanded evidence command is the five-file command above plus `unit/buildOutputFilterAdversarial.test.js`: six files, 166 tests passed. The exact nine-file retained-gate selection also passed, 263 tests: `omniroute-provider-audit`, `buildOutputFilterAdversarial`, `buildOutputFilter`, `rtk-log-status-5133`, `rtk-git-diff-5133`, `rtk-dedup-log-cap`, `qoder-catalog-images-3555`, `qoder` and `rtk`, each under `tests/unit/` with `.test.js`. Scoped ESLint for both changed test files and the docs integrity check passed. Raw logs are `gate-repair-tests.log`, `gate-repair-nine.log`, `gate-repair-lint.log` and `gate-repair-docs.log` in the private run directory. No filter behavior changed during the repair.
