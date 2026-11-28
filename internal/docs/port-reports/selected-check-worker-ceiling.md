# Selected-test worker ceiling (#2034, #1072)

The selected shell commands used `--maxWorkers=50%`, overriding the existing
four-worker cap in `tests/vitest.config.js` (16 workers on a 32-core host).
The config documents SQLite/PGlite contention above that cap. This static
contradiction does not establish the cause of any historical assertion failure.
Both selected invocations now explicitly pass `--maxWorkers=4 --pool=forks
--isolate`; selection, 150-file partitioning, deadlines and failure handling remain
unchanged. Installed Vitest 4.1.12 help confirms these CLI options.

Source base: `f18ad7318c2d046883987508c5be35f06a9920c6`.
Original script blob: `7d475ed4745434d23651c2f60afe1ecde34dfefd`.
Literal comparison against Root blob `c563fcbe305ad68e50583d2ba3fd7c12c4cf301e`
confirmed the prior lint-context difference (and executable mode); that context
was preserved. No Root recovery commits or whole-script replacement was used.

The new real shell fixture copies the entrypoint and current selector, creates
153 existing selected test paths, and records argv at the external Vitest process
boundary. It checks 150/3 batches, all names in order, literal four-worker/fork/
isolation arguments, and continuation plus nonzero exit after a child exits 17.
It does not run 153 actual suites or measure throughput or database determinism.

Receipts are in `/var/tmp/selected-worker.x489lB0v` (private run directories).
Red command: `cd tests && node node_modules/vitest/vitest.mjs run
unit/checks-worker-ceiling.test.js --maxWorkers=2 --no-cache`, wrapped in
`env -i` with private HOME/DATA_DIR/TMPDIR/XDG_CACHE_HOME and `timeout 295`.
On the original blob above, exit 1: two failures, both
`expected [ 'run', '--passWithNoTests', …(151) ] to include '--maxWorkers=4'`.
An earlier startup attempt lacked root Playwright resolution; local dependency
links were repaired before the actual red run. Borrowed packages are read only;
config/cache outputs reside in this checkout or the private run directories.

The plan evidence command requires this report and the new fixture, then runs
that fixture with `--maxWorkers=2` under the same private environment and 295s
ceiling. Native orq ALL lint/typecheck/related remains required; no broad local
gate, build, full suite, browser or live-provider run was performed here.
The follow-up below reconciles only the obsolete worker expectation.

Green: the exact plan evidence command above exited 0, one file and two tests
passed (646ms reported duration). Fixed script blob:
`5737d391404dd705b45089a68000c6a1d22ed098`.
Logs: `red.log` and `green.log` in the receipt directory. No speedup is claimed.


## Compatibility fixture follow-up

Prepared base: `921c06636f6ca64870bc3dd6d0be0520b20f75a0`.
Its script, old fixture and new shell fixture are byte-identical to
`c330fe208706113055de98cb9cee2b9e4e25102c` (empty three-path git diff).
The old fixture blob is `c15822ed2b15a0fb6ffa8aa1661e519029eb8316`.
Receipt directory: `/var/tmp/selected-expectation.XIjLIATO`.

Red: `env -i PATH="$PATH" LANG=C.UTF-8 CI=true HOME="$receipt/home"
DATA_DIR="$receipt/data" TMPDIR="$receipt/tmp" XDG_CACHE_HOME="$receipt/cache"
timeout 295 sh -c 'cd tests && node node_modules/vitest/vitest.mjs run
unit/checks-select.test.js --maxWorkers=2 --no-cache'`, exit 1.
Seven tests collected: five passed, two failed. The worker assertion literally
expected `--maxWorkers=50%` and received the already-fixed script.
The independent deletion assertion at line 30 expected only
`unit/checks-select.test.js` in `tests`; actual also includes
`unit/checks-worker-ceiling.test.js`. That missing Root-qualified assertion hunk
is outside this handoff and remains unchanged. No historical cause is inferred.
A preceding startup attempt could not resolve root Playwright; repairing only
local dependency links allowed the actual assertion run. Borrowed dependency
graphs remain read only; cache directories are local real directories.

The only fixture diff replaces the single 50% assertion with extraction of both
Vitest invocation lines, a length-two assertion, and per-line literal checks for
`--maxWorkers=4`, `--pool=forks`, and `--isolate`. All other assertions and cases
remain unchanged, including Playwright caps. No private Root fixture/history was
imported. The script and 153-name shell fixture remain immutable.

Corrected evidence on `0e6d5e94e9e`: executed the parent's literal P, extracted
without edits from `align-selected-worker-compatibility-fixture.evidence` into
`/var/tmp/selected-expectation.XIjLIATO/literal-P.sh`, via
`sh /var/tmp/selected-expectation.XIjLIATO/literal-P.sh`; exit 1.
Both HEAD blob guards passed: script
`5737d391404dd705b45089a68000c6a1d22ed098`, new shell fixture
`63bd041f925fc5f61d10ccadd37d695dcb30d5ef`. Both file guards passed.
P used its exact env-i private directories, 295-second timeout and two workers;
its caches resolve to local real directories, not borrowed graphs.
`corrected-P.log`: nine tests collected, eight passed, one failed. The updated
worker assertion and both real shell tests passed; the sole remaining failure
is the deletion-selection assertion detailed above. This is partial green,
not a passing combined suite. Root must supply its separately qualified hunk.
Native ALL lint/typecheck/related remains mandatory at the parent; no native
PASS is claimed. No duplicate broad gate, build, full suite or browser was run.
Only this report and the worker assertion hunk are changed from the prepared
base. Documentation-only receipt completion does not alter tested fixture bytes.


## Gate rejection correction

The subsequent explicit “Fix it, commit, and report” instruction authorizes the
previously deferred deletion expectation correction. Starting head:
`6978ce1956aaaafd317a60df361c44698df78b43`. Only the expected `tests` array gains
`unit/checks-worker-ceiling.test.js`; exact object equality and the `related`,
`eslint`, and `fullLint` expectations remain intact. No private Root history or
other fixture hunks were imported.

The `test-weakened` flag corresponds to removing the obsolete positive 50%
assertion. Its replacement checks both invocations, requires the exact worker
argument token `--maxWorkers=4` (so 40 cannot satisfy it), explicitly rejects
`--maxWorkers=50%`, and requires fork pool and isolation. No test case is removed,
skipped, suppressed, or changed to partial selection matching.

Re-executed the unchanged literal parent P script at
`/var/tmp/selected-expectation.XIjLIATO/literal-P.sh`; both blob guards and both
file guards passed, exit 0, two files / nine tests passed. Initial correction
log: `rejection-fix-P.log`; final committed-head receipt: `rejection-final-P.log`
in the same private receipt directory. Native ALL lint/typecheck/related remains
required at the parent, and this focused result does not claim that gate passed.
