# #5133 remaining filters

## Frozen comparison and composed base

Source is `decolua/9router`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head `27277a06a962ee2d411163668617f1c1509f7e99`. The retained exact comparison `/tmp/5133-git-diff-source.diff` is 80,271 bytes, SHA-256 `9c2aa129b802f3ea11dce777a3354df100b629337c168770fd2c88f0f7b2aa8f`. Anchored real `diff --git` headers identify 20 paths; embedded diff fixtures are not extra paths. The configured remotes could not resolve the head object (`upload-pack: not our ref`), so this worker compared the retained hash-verified comparison, rather than substituting a moving upstream ref.

Starting composed local head is `411928c2222cd34634952f9874b49ad1c01f544c`. Prior work is credited to [runner filters](5133-rtk-runner-filters.md), [git diff](5133-git-diff.md) and [log/status](5133-log-status.md), including their separately authorized expectation corrections and gate repairs. This is a bounded reconciliation with explicit local divergences, not byte-for-byte full-head equivalence or a completed PR gate.

## Remaining changed hunks

| Source path and exact hunk | Disposition against the composed branch |
| --- | --- |
| `filters/dedupLog.js`, `-1,43 +1,36` | Adopt adjacent nonblank runs of at least three, `[xN]` total counts, short-run preservation, blank-run preservation and ordering. Preserve local timestamp/whitespace key normalization. Thus differing timestamps can still count as one run; this is an intentional divergence from upstream exact-byte equality. Preserve the local cap's exact omitted-line diagnostics and trailing-newline exclusion. Source checks the cap after emitting a run, including a zero-omission marker at the exact boundary; this timing remains. A two-entry counted run can cross the cap by one entry. |
| `filters/ls.js`, `-1,6 +1,8`, `-34,7 +36,6`, `-48,32 +49,26` | Adopt the 50-entry directory-first inventory cap and exact hidden-entry count; remove obsolete extension summary/accounting. No final newline. Keep existing parsing, sizes, symlink names, noise exclusions and unknown/no-retained-entry passthrough. |
| `filters/tree.js`, `-23,10 +23,11` | Adopt trailing newline for both ordinary and capped output, including empty filtered output. Keep existing 200-line cap, summary matching and leading/trailing blank removal. The integration size/empty checks still protect output that would grow. |
| `filters/readNumbered.js`, `-1,17 +1,18` | Adopt independent 120-head/60-tail/250-line constants via the existing helper, rather than replacing the file and losing concatenated-file visibility. Keep the exact `... +N lines truncated (file continues)` format, split-line counting and trailing-newline semantics. |
| `filters/smartTruncate.js`, `-1,15 +1,49` | Adopt the 300-line default, soft half-head, imports, function/type signatures, `pub`/`export`, lone braces, hard stop and exact `[N more lines]` count. Single-file behavior follows frozen selection, including its one-line-budget edge case. Reject invalid scalar budgets without coercion; zero explicitly returns empty. Integration never substitutes an empty result. |
| `constants.js`, remaining parts of `-3,22 +3,22` | Add `DEDUP_MIN_RUN = 3`; replace the unused ls extension-summary constant with `LS_INVENTORY_MAX = 50`. Prior diff/log/status constants are credited unchanged. |
| `constants.js`, `-36,13 +36,21` | Replace shared smart head/tail constants with the structural 300-line budget/gate; add independent read constants. Do not add upstream runner diagnostic/failure caps, which would discard retained diagnostics. |
| `autodetect.js`, `-58,7 +81,7` | Use `READ_NUMBERED_MIN_LINES` instead of the smart threshold. Only this condition and its import change. Existing first-1KB sampling, hit ratio, minimum sample count and filter precedence remain. |

`headTail.js` is a local-only supporting path, absent from the source diff. Both truncators share its file-boundary splitter for `--- path ---`, `=== path ===` and `<file path=...>` headers. Numbered reads retain head and tail per segment. After the retained-gate repair below, smart truncation also delegates concatenated files to the original shared head/tail window. The contract includes every file ending, the local `lines truncated` marker and compact output, as well as every header and first content slice. A preamble is a separate retained segment. Structural selection and the optional single-file budget do not replace this stronger local multi-file contract. The shared minimum can exceed the nominal total for many files; preserving head and tail visibility takes precedence over the frozen single-file budget. No compatibility filler was added.

## All 20 source paths

The paths below are relative to the repository root. Every source hunk is covered by the preceding table or a credited slice.

| Source path | Composed disposition and local evidence |
| --- | --- |
| `README.md`, `-559,7 +559,7` | Source changes only the filter-list line, adding `git-log`, `build-output`, `tsc`, `vitest`, `phpunit`. `git-log`, `tsc`, `vitest`, and `phpunit` resolve in the composed registry. `build-output` is selected by auto-detection but is not registered as a manual selector. Record the delta here because the local README is a different branded entry point and is outside this worker's write scope. Do not restore upstream branding, the surrounding false lossless claim, or its false universal pre-translation claim. Local `docs/features/compression.mdx` correctly describes translated-body RTK and the Cursor exception. |
| `open-sse/rtk/autodetect.js` | Four hunks: first three credited runner/diff imports and combined-header detection; reject unconditional log-first replacement and weak runner signatures. Final numbered threshold adopted here. Keep earliest log/diff selection, build error guard, grep majority and ordering. |
| `open-sse/rtk/constants.js` | All three hunks accounted for above and in prior slices. Runner names already exist. Failure/message caps intentionally excluded. Local traversal, JSON and grep guards retained. |
| `open-sse/rtk/filters/dedupLog.js` | Adopted with normalization and omission-diagnostic divergences above. New literal run/cap fixtures; existing cap regression tests retained. |
| `open-sse/rtk/filters/gitDiff.js` | Both hunks credited to git-diff slice; unchanged here. Existing 30 literal/detection/compression cases retained. |
| `open-sse/rtk/filters/gitLog.js` | Single hunk credited to log/status slice; unchanged here, including complete commits, body counts and stronger metadata/stat preservation. |
| `open-sse/rtk/filters/gitStatus.js` | Single hunk credited to log/status slice; unchanged here, including unknown-row and hint-boundary protections. |
| `open-sse/rtk/filters/ls.js` | All three hunks adopted above. Literal listing, cap and real compression fixtures added. |
| `open-sse/rtk/filters/phpunit.js` | New-file hunk credited to runner slice. Deliberately retain failures, locations, ANSI and totals instead of upstream detail/failure limits. |
| `open-sse/rtk/filters/readNumbered.js` | Single hunk reconciled through independent constants and shared per-file helper above. |
| `open-sse/rtk/filters/smartTruncate.js` | Single hunk adopted with per-file visibility and invalid-budget guards above. |
| `open-sse/rtk/filters/tree.js` | Single newline hunk adopted above. |
| `open-sse/rtk/filters/tsc.js` | New-file hunk credited to runner slice. Keep complete diagnostics and stronger standalone detection; no message truncation or synthetic clean-result replacement. |
| `open-sse/rtk/filters/vitest.js` | New-file hunk credited to runner slice. Banner plus totals required; keep full failures and ANSI. JSON and bare summary recognition intentionally differ from frozen source. |
| `open-sse/rtk/registry.js` | Both runner import/registration hunks credited to runner slice; unchanged here. |
| `open-sse/rtk/stripAnsi.js` | New-file hunk intentionally not imported as a destructive output transform. Existing runner-local ANSI removal is for recognition only; retained bytes stay colored. No unused public helper added. |
| `tests/unit/buildOutputFilterAdversarial.test.js` | Source hunk's porcelain bucket correction already handled by log/status gate repair. Local test compares the entire literal three-row output; unchanged here. |
| `tests/unit/rtk-cursor-pretranslate.test.js` | Source hunk's sign-specific omission expectation already corrected by composed git-diff slice. Keep actual pre-translation placement, error and resulting XML checks; unchanged here. |
| `tests/unit/rtk-test-runners.test.js` | Source's new test file maps to existing `rtk-test-runners-5133.test.js`, as detailed below. No duplicate filename/file added. |
| `tests/unit/rtk.test.js` | Seven hunks map to prior slices and the separately scoped formatter corrections below. Unrelated assertions remain intact. |

## Source test mapping and expectation corrections

Source `rtk.test.js` hunk `-144,12 +144,40` adds body-budget and trailer checks, covered by literal log/status fixtures. Hunks `-202,7 +230,7` and `-211,8 +239,8` change commit-cap expectations, already corrected with full expected output. Hunk `-228,16 +256,99` adds unified context, declared-budget and combined-diff fixtures and changes status formatting; existing git-diff/log-status fixture files cover these with literal outputs and real selection/compression. Hunk `-261,19 +372,29` changes dedup counts and adds pair/blank preservation plus combined detection; new remaining-filter fixtures cover counts, pairs, blanks, nonadjacent ordering, timestamps and cap boundaries, while prior git-diff tests cover combined detection. Hunk `-315,7 +436,19` removes ls summary and adds its cap; new listing fixtures assert the entire output, including exact 50/51 boundaries. Hunk `-341,12 +474,22` changes smart truncation to structural selection; new fixtures cover every signature/import category, 0/1/2/300/301 budgets, exact count trailers, hard stops and every supported concatenated-file header. Numbered fixtures cover 249/250, actual head/tail positions and final-newline counts.

Source runner-test grouping, code totals, global diagnostics, synthetic clean output, JSON parsing, bare summary recognition and failure caps are not claimed equivalent. The credited runner tests instead assert entire retained diagnostics, context, locations, totals and ANSI; reject embedded/mixed output; and exercise registry/autodetect, real compression, error skips and bypass. The upstream unparsable-output passthrough intent remains in individual runner shape checks. This is a deliberate preservation of stronger local behavior, not adoption of upstream lossy expected strings. Prior reports document those limits; this slice does not broaden runner support.

ORQ decision3 permits exact frozen expectation corrections only alongside corresponding behavior. The initial six-file run demonstrated three stale existing cases. In a separate test commit, only these cases in `rtk.test.js` are corrected:

- Dedup marker: retain content/size checks and assert the entire literal `repeated log line A\n[x20]\nunique\nanother dup\n[x10]` output.
- Listing summary: retain all name/size/permission checks and compare the entire literal `src/\nCargo.toml  1.2K\nREADME.md  5.5K` output.
- Smart head/tail: replace the obsolete tail/marker assertions with the exact first 150 rows plus `[250 more lines]`, explicitly exclude the old tail, and retain the first-line and compression checks. New fixtures additionally prove structural retention and per-file visibility.

The numbered-read assertions already match the independent window and remain unchanged. No skips, baseline additions, fixture weakening or unrelated assertion changes are authorized or made.

## Evidence and limits

Root, CLI and tests dependencies were absent and installed locally with frozen lockfiles. Each install used `timeout 295 pnpm [ -C cli | -C tests ] install --frozen-lockfile` and exited 0. All evidence commands use `env -i`, PATH, CI and private HOME, DATA_DIR, TMPDIR and XDG_CACHE_HOME under `/tmp/5133-remaining-private`. Provider/publisher credentials are not inherited. Commands have an individual 295-second ceiling. Raw logs are outside the checkout.

Initial required six-file command exited 1: 4 failed, 166 passed across six files. Three failures were the documented old `rtk.test.js` expectations. The fourth was a new fixture incorrectly expecting whitespace normalization to disappear; that fixture was corrected to explicitly test the retained existing normalization. This failed run is not passing evidence.

Pre-correction targeted verification exited 0: `timeout 295 node node_modules/vitest/vitest.mjs run unit/rtk-remaining-filters-5133.test.js unit/rtk-dedup-log-cap.test.js --maxWorkers=2`, from `tests/`, passed two files and 38 tests (`new-and-cap.log`). Scoped ESLint for the eight changed RTK JavaScript files and the new fixture file exited 0 (`lint.log`). Final six-file and docs results are recorded after verification below. No full suite, build, browser, provider/service calls, production data access or independent review/gate is claimed. Failure baseline is unchanged. Request bypass/error/fail-open protections, scalar fields, ANSI preservation and Cursor placement remain covered by the new and credited tests.

Residual source behavior: numbered detection still gates on split lines within the existing 1KB sample, exactly as the frozen hunk does. Normal long numbered rows can exhaust that sample before 250 rows, selecting generic dedup instead. Changing sampling is outside the explicitly bounded threshold-only edit. Generic dedup precedes smart truncation; long generic text with five sample lines keeps that precedence. These are explicit limits, not full parity claims. Structural maxLines=1 follows the frozen loop: a non-important first line yields only the count; an important first line may yield a line plus trailer. Concatenated files use the original shared head/tail window, including when a nonzero optional single-file budget is tiny; zero still explicitly returns empty.

## Initial scoped verification before retained-gate repair

Behavior and new literal coverage are committed as `f65baf69ce4`. The separate expectation correction changes only the three cases listed above plus this evidence record. The initial source/test tree passed the required command from `tests/`, exit 0 (`evidence-final.log`):

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/rtk-remaining-filters-5133.test.js unit/rtk-log-status-5133.test.js unit/rtk-git-diff-5133.test.js unit/rtk.test.js unit/rtk-cursor-pretranslate.test.js unit/rtk-test-runners-5133.test.js --maxWorkers=2
```

```text
 Test Files  6 passed (6)
      Tests  170 passed (170)
   Start at  20:20:05
   Duration  9.36s
```

This includes 35 remaining-filter cases, 21 log/status cases, 30 git-diff cases, 72 core RTK cases, one Cursor placement case and 11 runner cases. The additional targeted cap run passed 38 tests, including all three unchanged cap regressions. The expected fail-open fixture warning and mocked Cursor settings warning did not fail assertions.

Final scoped lint exited 0 with no output (`lint-final.log`), run from the root in the same private environment:

```sh
timeout 295 node node_modules/eslint/bin/eslint.js open-sse/rtk/autodetect.js open-sse/rtk/constants.js open-sse/rtk/filters/dedupLog.js open-sse/rtk/filters/ls.js open-sse/rtk/filters/tree.js open-sse/rtk/filters/readNumbered.js open-sse/rtk/filters/smartTruncate.js open-sse/rtk/filters/headTail.js tests/unit/rtk-remaining-filters-5133.test.js tests/unit/rtk.test.js --max-warnings=0
```

`timeout 295 node scripts/check-docs.mjs` exited 0 (`docs-final.log`), printing `Documentation integrity checks passed.` `git diff --check` passed. No other tracked paths changed. These are author-scoped results; independent review and the orchestrator's integration gate remain outstanding. These initial results did not include the full retained selection. The subsequent gate found the two failures below; the initial six-file success did not establish integration success.


## Retained-gate repair

The orchestrator tested `bf53dd89d44bdfbc298ff038a9dc5238a3684078` and rejected the selected batch: 13 files, 300 passed and two failed assertions, exit 1. Original retained output is `/var/tmp/dd-orq.gpHYl0/tmp/orq-unit-output.log`. Both original failures are material evidence:

1. `port-omniroute-rtk-outcomes.test.js`, `keeps every file header and a slice of each file`, expected `a-99`. The initial per-segment structural selection retained file heads but dropped every tail. This was a genuine regression, not an obsolete expectation. The production fix routes concatenated files through the shared `headTail` helper again. The original fixture remains byte-for-byte unchanged, including each `name-99`, four `lines truncated` markers and fewer than 200 output lines. The new remaining-filter fixture additionally compares the entire four-file output with 30 head content rows, 15 tail rows, exact `... +55 lines truncated` markers and exactly 188 output lines. This fails against the rejected implementation because it lacks every tail and those markers. Existing concatenated fixtures now compare the literal retained head/tail output instead of encoding the regression.
2. `rtk-grep-log-misdetect.test.js`, `collapses a heartbeat log through dedup-log, keeping distinct lines`, expected the obsolete substring `duplicate lines`. The returned gate instruction and parent clarification explicitly expand the original file scope for this expectation correction only. It now compares the entire literal output: the first run's original timestamped head, `[x40]`, the distinct error row, the second run's original timestamped head, `[x40]`. Filter-hit, compression-size and distinct-error checks remain. No compatibility text is added to production.

The automated `test-weakened` flag counted six removed lines in `rtk.test.js`: two renamed case descriptions and four obsolete assertions. The assertions are not restored with knowingly false expectations. The replacement contracts are stronger whole-output comparisons, now supplemented with explicit five-row dedup ordering, no ls summary or final newline, 151 smart-output rows and the exact `line 149\n[250 more lines]` boundary. The old single-file tail expectation is intentionally changed by the frozen structural algorithm. Per-file tails remain required and are now proven by the unchanged OmniRoute regression plus the new whole-output fixture. No skips, baseline changes or unrelated assertion edits occur.

The repeated mistake class was treating a visible file head as the complete local per-file contract while author-only evidence omitted existing consumer tests. The structural fix reuses the existing helper as the one owner of per-file head/tail elision; the literal four-file regression makes that loss observable. A type or prose rule cannot encode which source rows survive this string transform, so runtime output assertions are the appropriate enforcement. No contributor-rule file is changed outside the authorized path scope.

Repair evidence uses a stripped environment and private HOME, DATA_DIR, TMPDIR and cache under `/tmp/5133-remaining-private/repair`, with 295 seconds per command and two Vitest workers. The union of the original 13 retained files and the required six-file selection is 15 explicit files. Its result and scoped lint/docs are recorded below after completion. No full inventory, build, browser, external service, credential-bearing child environment or baseline edit is used.

Repair verification exited 0 for the following union command, run from `tests/` (`repair/tests.log`):

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/omniroute-provider-audit.test.js unit/buildOutputFilterAdversarial.test.js unit/buildOutputFilter.test.js unit/rtk-remaining-filters-5133.test.js unit/rtk-git-diff-5133.test.js unit/rtk-grep-log-misdetect.test.js unit/qoder-catalog-images-3555.test.js unit/qoder.test.js unit/rtk-test-runners-5133.test.js unit/rtkFindWindows.test.js unit/rtk-dedup-log-cap.test.js unit/rtk.test.js unit/port-omniroute-rtk-outcomes.test.js unit/rtk-log-status-5133.test.js unit/rtk-cursor-pretranslate.test.js --maxWorkers=2
```

```text
 Test Files  15 passed (15)
      Tests  325 passed (325)
   Start at  20:31:35
   Duration  8.21s
```

The remaining-filter file now has 36 cases. This covers all 13 retained files plus the original log/status and Cursor placement requirements. The failure baseline and the original OmniRoute outcome fixture are unchanged.

A direct regression proof loads `smartTruncate.js` from the exact rejected git object `bf53dd89d44`, resolving its unchanged helpers against this checkout. It asserts that the new literal four-file expectation rejects that artifact and passes the repaired production export. `timeout 295 node /tmp/5133-remaining-private/repair/prove-regression.mjs` exited 0 and printed `Exact four-file fixture rejects bf53dd89d44 and passes the repaired implementation.` Raw proof is `repair/regression-proof.log`. No source file was swapped or modified for this proof.

Scoped ESLint exited 0 with no output (`repair/lint.log`):

```sh
timeout 295 node node_modules/eslint/bin/eslint.js open-sse/rtk/filters/smartTruncate.js tests/unit/rtk-remaining-filters-5133.test.js tests/unit/rtk-grep-log-misdetect.test.js tests/unit/rtk.test.js --max-warnings=0
```

The documentation integrity command `timeout 295 node scripts/check-docs.mjs` exited 0 (`repair/docs.log`). `git diff --check` passed. The repair changes only production smart truncation, the remaining-filter coverage, the explicitly authorized heartbeat expectation, additional assertions in the three already corrected core cases, and this report. The retained gate must still be independently rerun by the orchestrator; these results are scoped repair evidence, not a merge or full-project claim.

Documentation completion: `docs/features/compression.mdx` now catalogs the output types RTK recognizes without promising that every matching result compresses. The production registry exports `git-log`, `tsc`, `vitest`, and `phpunit`; `autoDetectFilter` selects `build-output`, which is not a registered manual selector.
