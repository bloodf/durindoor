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
Existing `checks-select.test.js` still asserts the old `--maxWorkers=50%` text;
its assertions are untouched because that file is outside this unit's ownership.
That conflict must be reconciled by its owner before the related gate can pass.

Green: the exact plan evidence command above exited 0, one file and two tests
passed (646ms reported duration). Fixed script blob:
`5737d391404dd705b45089a68000c6a1d22ed098`.
Logs: `red.log` and `green.log` in the receipt directory. No speedup is claimed.
