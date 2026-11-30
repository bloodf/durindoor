# #5133 RTK runner filter slice

Source: decolua/9router base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head `27277a06a962ee2d411163668617f1c1509f7e99`. The downloaded comparison is 80,271 bytes with SHA-256 `9c2aa129b802f3ea11dce777a3354df100b629337c168770fd2c88f0f7b2aa8f` and 20 real diff headers. Prior disposition and credited evidence remain in [the freeze report](9router-freeze-pr-dispositions-0251-0275.md), [the inventory](1073-nov25-pm.md), and [the existing evidence report](nov28-9router-existing-evidence-04.md).

## Scope

The runner slice draws on source `autodetect.js` hunks `-1,7 +1,8`, `-14,13 +15,27`, `-30,9 +45,17`; `constants.js` hunks `-36,13 +36,21`, `-57,5 +65,8`; new `filters/tsc.js` `+1,132`, `filters/vitest.js` `+1,185`, `filters/phpunit.js` `+1,116`; `registry.js` hunks `-10,6 +10,9`, `-22,7 +25,10`; and new `tests/unit/rtk-test-runners.test.js` `+1,212`. The source `stripAnsi.js` `+1,12` informs ANSI recognition; this slice keeps retained ANSI bytes. It deliberately does not adopt the source's failure caps, message truncation or two-line PHPUnit failure limit. Those would discard locations and diagnostics.

Detection requires a leading diagnostic or runner banner, and Vitest/PHPUnit require result totals. Filters remove repeated blank lines or recognized passing progress only; they keep failure details, stack traces, diffs, totals and exit lines. Unknown inputs pass through the individual filter. The existing RTK request bypass, error skips, fail-open behavior and Cursor placement are unchanged. Silent successful tsc runs have no reliable signature to detect; explicit filter calls preserve them.

## Verification

The new `tests/unit/rtk-test-runners-5133.test.js` covers runner selection and literal failure output, ANSI success output, embedded and mixed inputs, in-place compression, error skipping and bypass. The protected `rtk.test.js` and `rtk-cursor-pretranslate.test.js` are unchanged.

A direct Node assertion run passed for all three selectors, literal retained diagnostics, mixed inputs and RTK in-place/error behavior. `node --check` passed for each changed JavaScript file. `node scripts/check-docs.mjs` passed. The exact requested Vitest command passed: 3 files and 84 tests, including both protected files. Scoped ESLint passed for the changed JavaScript files. Temporary local links used existing dependencies without repairing the shared installation. Commands used a private HOME, DATA_DIR, TMPDIR and cache with a stripped environment and a 295-second ceiling.

## Remaining full-head work

This is not a full #5133 port. Existing git diff, log, status, ls, tree, dedup, read-numbered, ANSI and truncation changes, their constants and related upstream tests remain unresolved. The README change and upstream edits to the protected tests are not included. Full comparison equivalence and independent review remain outstanding.

## Delivery checkpoint — 2026-11-30

The runtime implementation documented in this runner-slice report was delivered
in [DurinDoor PR #2828](https://github.com/bloodf/durindoor/pull/2828), public
commit [`8213230`](https://github.com/bloodf/durindoor/commit/821323012958ed0c4a178fb3a9826ac19795b5a3).
Its tree `64937f4152517a456a85a86d90a872214729cec8` matches the qualified
candidate [`e56e5a7`](https://github.com/bloodf/durindoor/commit/e56e5a7bc4b256069eaf376caf51b9e55284acc5)
exactly. This records delivery of the described RTK runner slice; it does not
claim byte equivalence or completion of the full upstream #5133 comparison.
The later [git-diff report](5133-git-diff.md),
[log/status report](5133-log-status.md),
[remaining-filters report](5133-remaining-filters.md),
[Cursor gate fixtures](5133-cursor-full-gate-fixtures.md), and
[native log/status bounds report](5133-native-log-status-bounds.md), together
with the frozen dispositions linked above, retain their separate scopes and
open findings.

The prior full-CI result is bound to qualified `e56e5a7` and the same shipped
tree: run `47477` passed, with 0 unexpected failures, 8 expected failures and
116 configured skips across 12 configured batches. It is historical checkpoint
evidence, not a run on this documentation head or evidence for later private
changes. This is scoped runtime delivery only; it does not establish v5,
all-upstream, or release readiness. Current PG18 boot, static/public
composition/catalog, and PromptQL source acceptance remain separate.
