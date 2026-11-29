# #5133 git diff slice

## Frozen source and scope

Source is `decolua/9router`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head `27277a06a962ee2d411163668617f1c1509f7e99`. The exact GitHub comparison downloaded with `gh api repos/decolua/9router/compare/<base>...<head>` and the diff Accept header is 80,271 bytes, SHA-256 `9c2aa129b802f3ea11dce777a3354df100b629337c168770fd2c88f0f7b2aa8f`. The head's `gitDiff.js` was also fetched through the contents API. This port adopts that file verbatim. The completed port was imported by merging `orq/tp9vm9/port-5133-git-diff-a1` at `7656173377879999bd96bc3d05f719e759e30c68`, producing merge commit `07d815d8b8b`. Composition rechecked the frozen head through the contents API and confirmed a byte-identical `gitDiff.js`.

This is a git-diff slice, not full #5133 parity. The [runner slice](5133-rtk-runner-filters.md) remains credited and unchanged.

## Changed-hunk dispositions

- `filters/gitDiff.js`, source `-1,82 +1,135`: ported. The old filter already had a 100-line hunk cap, file-level totals, global truncation marker, newline annotation suppression and recovery hint. These are credited rather than new work. The delta adds combined/file boundaries, declared parent/result budgets, exhaustion, last-three leading context with a diff-wide budget, raw hunk/body formatting and sign-specific omitted-change counts. Trailing context still consumes the per-hunk cap, matching source.
- `filters/gitDiff.js`, source `-89,4 +142,158`: ported. Adds hunk parsing/consumption and quoted, UTF-8 octal, custom-prefix, no-prefix and rename path handling. Source quirks are preserved: quoted rename destinations retain `b/`; malformed counts reject headers, missing parents get an unbounded fallback; unknown `diff --` boundaries open a file. Global budget counts result entries, excludes retained leading context, checks after body/header processing and lets file headers continue without checking. It is not a strict physical output-line ceiling.
- `constants.js`, source `-3,22 +3,22`: adopted only `GIT_DIFF_MAX_LINES = 500` and `GIT_DIFF_CONTEXT_BUDGET_DIVISOR = 10`, with the context comment clarified. Existing 100-line and three-context constants are credited. Log, dedup, status and ls changes are outside scope.
- Remaining constants hunks `-36,13 +36,21` and `-57,5 +65,8`: outside this slice; no runner diagnostic caps or unrelated filter constants adopted.
- Upstream formatter expectation edits: the initial port excluded them. ORQ decision 3 subsequently authorized only the two obsolete generic-marker assertions. Separate commit `c07b2945b78` replaces each with the literal `  ... (100 additions truncated)`. All other assertions, including Cursor XML, missing padding and request-stage behavior, remain unchanged.
- `autodetect.js`: adopted only frozen combined header recognition `^diff --(git|cc|combined) ` and combined hunk recognition `^@@@ `. The added hunk pattern participates in the existing earliest-match comparison. The upstream unconditional log-first ordering, weaker runner signatures and unrelated detection changes were rejected. Current build false-positive guard, grep majority ratio and other stronger behavior remain intact.

## Original import compatibility and fixture conflict

The exported `gitDiff(diff, maxLines)` interface and `filterName` remain unchanged. Production selection now recognizes combined diffs through `autodetect.js`, with `registry.js` unchanged; compression uses `index.js` and `safeApply`, retaining existing fail-open and size checks. No callers, error protections, Cursor placement or dependencies change. CodeGraph was not initialized in this checkout; inspection used bounded exact-path searches.

There is an exact protected expectation conflict. `tests/unit/rtk.test.js:409` expects `lines truncated` for `makeLongDiff()`, whose 200 additions produce the frozen note `  ... (100 additions truncated)`. `tests/unit/rtk-cursor-pretranslate.test.js:122` expects the same obsolete substring after Cursor compression. Frozen upstream changes those assertions to sign-specific text. ORQ decision 3 directs a separately scoped expectation correction; the initial port kept both protected files unchanged. Composition applies that separately scoped correction without compatibility text. The initial failures remain historical failures, not green evidence.

## Original import verification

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

Other source filter changes (git log/status, ls/tree, dedup, numbered reads, ANSI and smart truncation), README changes and associated tests remain for separate disposition. Runner work is credited to its existing report. The separately authorized formatter correction is committed. Independent review and an independently started exact-head reduced gate remain required before merge. This worker run is scoped author evidence only. No full suite or build was run.

## Composition verification

The new behavioral fixtures call real `autoDetectFilter` and `compressMessages` for `--cc`, `--combined` and bare `@@@` hunks, asserting literal compacted bodies and hit metadata. They also cover earlier log headers/oneline logs, earlier combined diffs, embedded header/hunk prose, the build-error guard, mixed grep ratios and JSON preservation. No static source-string checks were added. The original 22 formatter fixtures and all runner tests remain.

The first composition four-file attempt exited 1: 103 passed, 10 failed, with one Cursor collection failure. Nine assertions and the collection failed on missing `@simplewebauthn/server`; one new bare-hunk expectation incorrectly included file totals. The fixture now expects the exact frozen bare-hunk output with no totals. Local untracked dependency links reuse installed packages from known checkouts; no shared package files or manifests were changed. This failed attempt is not passing evidence.

All evidence commands use `timeout 295`, a private HOME, DATA_DIR, TMPDIR and cache under `/srv/work/tmp/compose-5133-pofanykv`, and an allowlisted environment containing PATH, NODE_PATH and CI but no provider/publisher credentials. Logs are stored there. No full suite, build, browser, services or production data were accessed.

Final composition command, run from `tests/`, exited **0**:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/rtk-git-diff-5133.test.js unit/rtk.test.js unit/rtk-cursor-pretranslate.test.js unit/rtk-test-runners-5133.test.js --maxWorkers=2
```

```text
 Test Files  4 passed (4)
      Tests  114 passed (114)
   Start at  19:47:03
   Duration  11.37s
```

This includes 30 git-diff tests, 72 RTK tests, one Cursor pretranslation test and 11 runner tests. Raw output is `vitest-final.log`. The expected fail-open warning and mocked Cursor settings-lookup warning did not fail assertions.

Final scoped commands, run from the repository root in the same private environment, exited **0**:

```sh
timeout 295 node node_modules/eslint/bin/eslint.js open-sse/rtk/filters/gitDiff.js open-sse/rtk/constants.js open-sse/rtk/autodetect.js tests/unit/rtk-git-diff-5133.test.js tests/unit/rtk.test.js tests/unit/rtk-cursor-pretranslate.test.js --max-warnings=0
timeout 295 node scripts/check-docs.mjs
```

ESLint emitted no output; docs printed `Documentation integrity checks passed.` Frozen `gitDiff.js` was re-fetched at the pinned upstream head and compared byte-for-byte successfully. `git diff --check` passed. Imported implementation commit is `7656173377879999bd96bc3d05f719e759e30c68`, merged as `07d815d8b8b`; the separate two-assertion correction is `c07b2945b78`.

Additional source-hunk disposition: only the frozen autodetect combined-header alternative and `RE_GIT_DIFF_HUNK_COMBINED` recognition are adopted. Their match participates in the existing `firstMatchIndex` disambiguation. Upstream log-first replacement, weaker runner signatures, build detection and grep changes are excluded to retain the stronger local behavior. Other frozen-head filter/constants/README changes remain outside this bounded composition, as listed above. No whole-head parity, full-suite success, build success or independent gate/review is claimed. Failure baseline remains unchanged.
