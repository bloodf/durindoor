# #5133 git diff slice

## Frozen source and scope

Source is `decolua/9router`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head `27277a06a962ee2d411163668617f1c1509f7e99`. The exact GitHub comparison downloaded with `gh api repos/decolua/9router/compare/<base>...<head>` and the diff Accept header is 80,271 bytes, SHA-256 `9c2aa129b802f3ea11dce777a3354df100b629337c168770fd2c88f0f7b2aa8f`. The head's `gitDiff.js` was also fetched through the contents API. This port adopts that file verbatim.

This is a git-diff slice, not full #5133 parity. The [runner slice](5133-rtk-runner-filters.md) remains credited and unchanged.

## Changed-hunk dispositions

- `filters/gitDiff.js`, source `-1,82 +1,135`: ported. The old filter already had a 100-line hunk cap, file-level totals, global truncation marker, newline annotation suppression and recovery hint. These are credited rather than new work. The delta adds combined/file boundaries, declared parent/result budgets, exhaustion, last-three leading context with a diff-wide budget, raw hunk/body formatting and sign-specific omitted-change counts. Trailing context still consumes the per-hunk cap, matching source.
- `filters/gitDiff.js`, source `-89,4 +142,158`: ported. Adds hunk parsing/consumption and quoted, UTF-8 octal, custom-prefix, no-prefix and rename path handling. Source quirks are preserved: quoted rename destinations retain `b/`; malformed counts reject headers, missing parents get an unbounded fallback; unknown `diff --` boundaries open a file. Global budget counts result entries, excludes retained leading context, checks after body/header processing and lets file headers continue without checking. It is not a strict physical output-line ceiling.
- `constants.js`, source `-3,22 +3,22`: adopted only `GIT_DIFF_MAX_LINES = 500` and `GIT_DIFF_CONTEXT_BUDGET_DIVISOR = 10`, with the context comment clarified. Existing 100-line and three-context constants are credited. Log, dedup, status and ls changes are outside scope.
- Remaining constants hunks `-36,13 +36,21` and `-57,5 +65,8`: outside this slice; no runner diagnostic caps or unrelated filter constants adopted.
- Upstream `rtk.test.js` and `rtk-cursor-pretranslate.test.js` formatter expectation edits: deliberately excluded by this work order. New literal fixtures cover the source behavior instead.

## Compatibility and protected fixture conflict

The exported `gitDiff(diff, maxLines)` interface and `filterName` remain unchanged. Production selection uses `autodetect.js` and `registry.js`; compression uses `index.js` and `safeApply`, retaining existing fail-open and size checks. No callers, error protections, Cursor placement or dependencies change. CodeGraph was not initialized in this checkout; inspection used bounded exact-path searches.

There is an exact protected expectation conflict. `tests/unit/rtk.test.js:409` expects `lines truncated` for `makeLongDiff()`, whose 200 additions produce the frozen note `  ... (100 additions truncated)`. `tests/unit/rtk-cursor-pretranslate.test.js:122` expects the same obsolete substring after Cursor compression. Frozen upstream changes those assertions to sign-specific text. ORQ decision 3 directs a separately scoped expectation correction; this port keeps both protected files unchanged and does not add compatibility text. These failures must not be described as a green four-file gate.

## Verification

`tests/unit/rtk-git-diff-5133.test.js` imports the real export and checks literal output for unified/combined budgets and exhaustion, UTF-8 body/path decoding, rename/custom/no-prefix paths, unknown and malformed boundaries, leading context continuity and shared budgets, source global-budget timing, sign-specific singular/mixed truncation, trailing context cap and newline annotations.

From `tests/`, the exact evidence command was:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/rtk-git-diff-5133.test.js unit/rtk.test.js unit/rtk-cursor-pretranslate.test.js unit/rtk-test-runners-5133.test.js --maxWorkers=2
```

Final exit was **1**. Exact summary:

```text
 Test Files  2 failed | 2 passed (4)
      Tests  2 failed | 104 passed (106)
   Start at  19:08:18
   Duration  8.56s (transform 10.23s, setup 0ms, import 13.56s, tests 3.45s, environment 1ms)
```

The new file passed all 22 tests; the existing runner file passed all 11. Only the two protected wording assertions failed, at `rtk.test.js:409` and `rtk-cursor-pretranslate.test.js:122`. Both received the frozen note `  ... (100 additions truncated)`. No protected tests were edited.

The initial attempt had 95 passes, 10 failures and a Cursor collection failure because the first reused root installation lacked `@simplewebauthn/server`. Switching the local root dependency link to the existing integration-gate installation removed those dependency failures. Initial ESLint resolution also needed an explicit `NODE_PATH` pointing at this checkout's `node_modules`. No installed dependency files were repaired or changed.

Final scoped lint, `timeout 295 node node_modules/eslint/bin/eslint.js open-sse/rtk/filters/gitDiff.js open-sse/rtk/constants.js tests/unit/rtk-git-diff-5133.test.js --max-warnings=0`, exited **0** with no output. `timeout 295 node scripts/check-docs.mjs` exited **0**, printing `Documentation integrity checks passed.` A byte comparison against the fetched frozen head passed; `git diff --check` passed.

Raw local evidence is in `/srv/work/tmp/5133-git-proof-p37jhrdi/vitest-retry.log`, with lint and docs logs alongside it. Each command runs with a 295-second timeout, private HOME/DATA_DIR/TMPDIR/cache and an allowlisted environment without provider or publisher credentials. Dependency links reuse installed packages; no shared dependency files were changed.

## Remaining whole-head work

Other source filter changes (git log/status, ls/tree, dedup, numbered reads, ANSI and smart truncation), README changes and associated tests remain for separate disposition. Runner work is credited to its existing report. Protected formatter expectations need the separately authorized correction, followed by the four-file gate and independent review. No full suite or build was run.
