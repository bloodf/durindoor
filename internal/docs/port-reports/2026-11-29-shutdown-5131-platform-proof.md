# Frozen #5131 platform and path ownership proof

## Pins and evidence

The frozen upstream comparison is unchanged from the
[source proof](2026-11-29-shutdown-5131-proof.md): the GitHub pull request
API returned base `1855aa44473e88feac9d3f131b9c0c5fc9706b68` and head
`a5e28d056b875803c1867cd66f0274fbe2c0d77b`. That report listed the real-cwd,
path-boundary and Windows Next-worker cases as open; this report closes the
platform/path ownership cases that can be closed against the local
implementation.

The inspected local head is
`aea0e1c2e1a54f39314f7b88c20a011e6bf46f65`, a merge of
`c70e230d238c6b4d6310a70148c97c113ea8c073` into `26f1b6b750d95770b4bad80f07431fa8d9fdc583`
(itself the merge that carried the gate-tested head
`11576fbe047e40b33f019a757b3eeea0ecb14f28`).
`cli/src/lib/processScan.js` is the same blob
`e3a3798ff4767c632c7d28dda287a01817f1f72b` at the inspected head and at
`11576fbe047e40b33f019a757b3eeea0ecb14f28`, so the code under test is the code
the earlier gate tested. The three protected suites and the product tree are
unchanged in this worktree: `git diff HEAD` for `cli/`, `src/`, `scripts/` and
the three protected test files is empty.

Worker dependencies were installed with a private HOME, DATA_DIR, npm cache and
pnpm store, and a credential-free allow-list environment. The root, `cli` and
`tests` installs each exited 0.

This report and its suite are committed together on branch
`orq/tp9vm9/prove-frozen-shutdown-platform-5131-a1`, with no product change
next to them.

## What the suite exercises

`tests/unit/shutdown-platform-ownership-5131.test.js` calls the exported
`ownsNextServer` directly, one platform branch at a time, and then calls the
real `collectAppPids` without an ownership callback, so the exported helper
itself decides. Every case is literal: owned, nested, foreign, same-prefix
sibling, parent, unknown.

| Suite | Branch | Cases |
| --- | --- | --- |
| `ownsNextServer` - Linux cwd | `linux` | `/proc/<pid>/cwd`: the app directory, a nested directory, another installation, a same-prefix sibling (`app-sibling`), the parent of the app directory, an unreadable cwd, no app directory, and that the cwd is read from `/proc/<pid>/cwd` and nowhere else |
| `ownsNextServer` - macOS cwd | `darwin` | `lsof -a -p <pid> -d cwd -Fn`: the app directory, a nested directory, another installation, a same-prefix sibling, the parent of the app directory, an lsof answer with no cwd entry, an lsof failure, and the exact lsof invocation |
| `ownsNextServer` - Windows command line | `win32` | a command line inside the app directory, a nested one, another installation, a same-prefix sibling (`C:\app` against `C:\app-2`), the parent of the app directory, a command line with no path evidence, a case-insensitive match, and that no process state is read at all |
| `collectAppPids` | host platform | the literal pid list `[5000031, 5000032]` out of eleven candidates: owned, nested, same-prefix sibling, foreign, parent, unknown, vanished on reread, recycled pid, a process that is not ours, our own pid, and our ancestor |
| CLI caller handoff | n/a | `cli/cli.js` `killAllAppProcesses` passes `appDir`, `installDir`, `dataDir`, `appPort` and `cloudflaredPidFile` to the shared scanner, kills exactly the pids the scanner returned, and rejects before any scan or kill when the MITM manager cleanup is unconfirmed |
| Updater caller handoff | host platform | `src/lib/appUpdater.js` `killAppProcesses` scans with the running server's own directory and signals only the owned pids; every kill goes through the mocked subprocess entry points and the stubbed `process.kill` |

The ancestor rule is exercised through the real `ownProcessChain`: the suite
passes a `selfPid` and a `parentLookup` and never passes a pre-built
`exclude` set, so the self pid and the ancestor pid are dropped by production
code. The command reread is the production `readCommand`, not an injected
callback; only the process table is injected.

## How the OS reads are mocked

The scanner is CommonJS and captures `require("child_process")` when it loads,
so `vi.mock` does not reach it. The subprocess entry points are therefore
replaced on the builtin module object before the scanner is imported, and the
scanner then holds the stubs. The Linux `/proc/<pid>/cwd` link, the Linux
`/proc/<pid>/cmdline` command line, the macOS `lsof` cwd and the process table
itself are answered from fixtures; `process.kill` is stubbed. No real `ps`,
`lsof`, `taskkill` or `kill` ran from this suite, and no host process was
signalled.

## Results

Evidence command, from `tests/`:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/process-scan.test.js unit/review-cli-process-fixes.test.js unit/cli-launcher-process.test.js unit/shutdown-platform-ownership-5131.test.js --maxWorkers=2
```

Exit 0: **4 test files passed, 66 tests passed** (6.8s). The new file alone
passes 33 tests; the three protected suites keep their 33-test credit from
`11576fbe`. The inventory partition check
(`node __baseline__/check-vitest-projects.mjs`) still passes with the new file
included, so the unit/integration split covers it.

A throwaway mutation check confirmed the suite is not vacuous: with a copy of
the scanner whose `ownsNextServer` returns true for any app directory, **18 of
the 33 new tests failed**, covering every "refuses" and "fails closed" case in
the three platform branches, the literal pid list, the ownership-probe
assertion and the updater handoff. The copy and its test were deleted
afterwards; the product tree was never modified.

## Residuals and preserved constraints

- No live host execution on macOS or Windows. The three branches are exercised
  on a Linux host with mocked OS reads. The Windows branch reads no process
  state by design, so it needs none, but it is still the implementation's
  branch rather than a Windows host.
- No spawned workers. The upstream suite spawned fake Next workers that really
  run in the app directory; here every candidate is a fixture row.
- The signalling path is not exercised. `killAppPids` sends `SIGSTOP` and
  `kill -9`/`taskkill`; here `process.kill` and the kill command are stubbed.
  The suite proves which pids are selected, not that a signal lands.
- The other CLI termination paths are out of scope: PID-file kills,
  `portOccupantToKill` and tunnel kills are not part of this proof.
- The updater's update path (runtime staging, npm rename, relaunch) is not
  exercised; only the scan-and-kill handoff is.
- Upstream differences stay visible. The local scanner fails closed when
  `realpath` cannot resolve a path, where upstream falls back to resolved
  paths; the local Windows branch requires a path boundary (`appDir\`), where
  upstream matches a normalized command-line substring. Source inspection of
  `ownsNextServer` in `cli/src/lib/processScan.js` shows that a Windows command
  line exactly equal to `appDir` does not contain the `appDir\` boundary, so
  the `includes` check would return false. No test asserts that equality case.
  The suite does assert the same-prefix sibling and parent refusals. This
  equality note is source inspection only. It is not observed test behavior
  and it is not a claim about upstream.
- #2777's awaited cleanup and failure veto, #2778's ownership, PID, ancestor
  and reread safeguards, and #2781's package-local imports are preserved: the
  updater still imports `../../cli/src/lib/processScan.js`, the veto still
  rejects before any scan or kill, and the ancestor and reread rules are
  exercised in the `collectAppPids` suite.
