# Frozen #5420 bounded foreground supervision
Status: implemented and focused offline checks passed; no whole-head/release/live acceptance claim.
Source: immutable base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head `13bdcdf2bd54353da68d35393f041279198fea6e`.
Local base: `0a4cb12786d74478f2de3a04f1bab05015ac2bc5`; authority: decision-17 point 1 and frozen-sync-qualification-a foreground section. Retained gate rejected head `1a1d5d0a8cbe8bd72542cfd673c67d42b825e302`: pnpm run lint:anti-slop exited 1, no-runtime-typeof at cli/cli.js:543; receipt `/var/tmp/dd-orq.IlvJ2L/tmp/orq-unit-output.log`. Correction: pass foreground policy explicitly as startServer options, preserving default interactive/tray callers without runtime representation checks. Corrected anti-slop gate exited 0 with 0 diagnostics; unchanged focused selectors passed 3 files/56 tests. Receipts: /var/tmp/dd-5420-fix.oagdee/{anti-slop,focused}.log. The pnpm wrapper hydrated ignored dependencies; manifests/locks are unchanged and its generated bundle was restored.
Prior `1072-cli-foreground-supervision-5420.md` is historical evidence, not this implementation's receipt.
Files: cli/cli.js, cli/src/lib/foregroundSupervision.js, cli/README.md, tests/unit/cli-foreground-supervision-5420.test.js, this report.
Behavior: explicit --foreground inherits stdout/stderr, ignores stdin, rejects tray, skips UI/update checks and never restarts a serving worker.
The retained worker uses a separate POSIX process group or Windows detached console group; existing interactive/tray lifecycle remains intact.
Shutdown verifies the worker nonce, requires authenticated manager cleanup, then reuses the canonical process scanner immediately before positive-PID termination.
No Windows negative-PID signal, foreign port-occupant kill, second ownership parser or launcher-side ownership-record deletion is introduced.
Intentional shutdown exits 0 after confirmed cleanup and worker close; reserved handoff exits 0 only through the existing absence-of-ownership predicate.
Unexpected exit/signal, spawn failure, rejected owned handoff and recovery-required outcomes report 1.
Cleanup/identity/ownership failure retains worker, records and a referenced launcher retry handle; later signals retry cleanup, concurrent signals coalesce.
An already-dead worker with ownership permits ONE explicitly reported cleanup-only recovery worker using the existing nonce handshake and owner-aware wrapper.
A preload denies all HTTP except exact health GET and manager DELETE, plus denies upgrades/CONNECT before application dispatch; manager authentication stays intact.
Failed recovery retains state, never starts another recovery worker, and never becomes a replacement serving worker.
Proof: actual main, parser, policy and canonical scanner execute in VM contexts with spawn/kill/network/FS/config/runtime/timer boundaries mocked before boot.
POSIX/Windows fixtures exercise inherited I/O, no UI, tray conflict, cleanup-before-kill, repeat signals, live-PID rejection, cleanup failure, nonce mismatch/retry, recovery and statuses.
Late failed-child events and initial cleanup-only spawn failure have explicit regression sequences; the preload also receives synthetic HTTP events.
Protected process-scan and mitm-cli-manager-stop tests are unchanged. New fixtures use no real CLI/server/process/kill/socket/client config/home/service or port 11434.
Gate: private env -i PATH/LANG/LC_ALL/TZ/CI/HOME/DATA_DIR/TMPDIR/XDG_CACHE_HOME, then test -s this report, cd tests and timeout 295 node node_modules/vitest/vitest.mjs run unit/cli-foreground-supervision-5420.test.js unit/process-scan.test.js unit/mitm-cli-manager-stop.test.js --maxWorkers=2.
First attempt at the local base exited 1 before collection: MODULE_NOT_FOUND tests/node_modules/vitest; `/var/tmp/dd-orq.GhH1XW/focused.log`.
Narrow environment correction: ignored worktree-only symlinks to existing parent root/tests dependencies; no dependency contents, locks, selectors or gate configuration changed.
Corrected run passed 3 files/52 tests: `/var/tmp/dd-5420.ShxrtG/focused.log`; real-scanner refinement also passed 52: `/var/tmp/dd-5420.254HoO/focused.log`.
Final event-order correction reserves the sole startup recovery allowance before spawn and ignores callbacks from replaced child references.
Final focused gate exited 0, 3 files/56 tests: `/var/tmp/dd-5420.USGuDs/focused.log`; git diff --check passed.
Rollback: revert the five owned files together; omit --foreground to use existing launcher modes.
Limitations: SIGKILL, whole-container destruction, external terminal destruction and supervisor-wide process-tree termination are unsupported.
No full suite, build, browser, Docker, account/live provider, host setting, secret, PR, push or merge operation was performed.
