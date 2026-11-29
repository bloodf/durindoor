DONE_WITH_CONCERNS

# Frozen 9router #5131 shutdown proof

## Pins and scope

- Frozen source base: `1855aa44473e88feac9d3f131b9c0c5fc9706b68`.
- Frozen source head: `a5e28d056b875803c1867cd66f0274fbe2c0d77b`.
- Frozen comparison recorded in [nov28-9router-existing-evidence-04.md](nov28-9router-existing-evidence-04.md): 15,641 bytes, five paths, raw SHA256 `a9d3a62c0bdb3a66825970abac2dec6355691d235c3bf834b032ee51c870811a`.
- Local checkout HEAD when inspected: `dd5924f303ac6492f756622c2794fc61b6a0e216`.

The frozen source commit objects are not available in this checkout. A local `git diff` request could not resolve the frozen head and returned `fatal: remote error: upload-pack: not our ref`; no fetch or source refresh was attempted. Consequently the five source path names and each path's individual termination hunk cannot be independently recovered here. The prior evidence names the source behavior as Next worker termination in launcher and updater, with cwd ownership on Linux/macOS and command-line path ownership on Windows. That attribution is retained as prior static evidence, not upgraded to a fresh five-path comparison.

## Local entrypoint mapping (static inspection)

The shared implementation is [processScan.js](../../../cli/src/lib/processScan.js). `collectAppPids` takes process-table candidates, excludes the current process and ancestors, re-reads each candidate's live command, rejects changed or vanished identities, and only accepts a Next worker when `ownsNextServer` proves installation ownership. Ownership is fail closed: Linux reads the process cwd; macOS uses the process cwd from the process table; Windows uses the process command line and requires an app path within the configured app directory. `killAppPids` only receives this verified list. The generic worker is not accepted based on a command-line substring alone.

| Local termination entrypoint | Local path and scanner handoff | Coverage / limit |
| --- | --- | --- |
| Launcher startup cleanup | `cli/cli.js` `killAllAppProcesses` calls `collectAppPids` with `appDir: path.join(__dirname, "app")`, `installDir: __dirname`, app port and tunnel PID file; then calls `killAppPids`. | `review-cli-process-fixes.test.js` asserts launcher ownership bounds and mocked unrelated ownership cases. |
| Launcher occupied-port cleanup | `cli/cli.js` `killProcessOnPort` passes the discovered listener PID to `portOccupantToKill`, which rejects invalid PIDs and the current process/ancestor chain before platform-specific termination. | `process-scan.test.js` covers invalid/ancestor PID selection. The three requested files do not perform a real signal. |
| Launcher worker cleanup | `cli/cli.js` tray worker shutdown uses `ownsWorker` backed by `collectAppPids` with explicit standalone app/install/data directories; worker-local cleanup signals the child/process group it just spawned. | `cli-launcher-process.test.js` covers mocked launcher lifecycle and worker ownership. |
| Updater cleanup | `src/lib/appUpdater.js` `killAppProcesses` calls `collectAppPids`, whose app directory is `process.cwd()`, then `killAppPids`; MITM cleanup runs through the authenticated manager first. | Static only for updater call wiring in this three-file command; no updater-specific fixture was requested. |

These local paths establish the shared scanner handoff, not a complete source-to-local mapping of all five frozen source paths. In particular, process platform behavior is not exercised on actual Linux, macOS, or Windows hosts by the mocked fixtures. Windows command-line ownership has direct mocked path cases in `review-cli-process-fixes.test.js`; the requested fixtures do not establish Windows termination behavior end to end. Keep those facets open.

## Evidence command and actual result

The unchanged three-file command was run with a private temporary `HOME`, `DATA_DIR`, `XDG_CACHE_HOME`, and `TMPDIR`, through `env -i` with only `PATH`, locale, timezone and `CI` retained. It ran no live account or host-process signaling:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run tests/unit/process-scan.test.js tests/unit/review-cli-process-fixes.test.js tests/unit/cli-launcher-process.test.js --maxWorkers=2
```

Result: **not run; command exited 1 before test collection**. Node reported `Cannot find module '/home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp9vm9-qualify-froz-b12b5bc8b3886478/node_modules/vitest/vitest.mjs'` (`MODULE_NOT_FOUND`). Root, `tests/`, and `cli/` `node_modules` directories are all absent. Dependencies were not installed. No tests passed in this attempt.

## Disposition and bounded next proof

Retain #5131 as **unproven / residual**. The previously credited local scanner, launcher and updater work remains credited; this report does not claim frozen source equivalence or test success. To close the remaining gap, use an already provisioned owning lane without refreshing source: recover the immutable five-path patch from its pinned local evidence/object store, map every termination hunk to the local entrypoint/scanner, then run the three named fixtures with private directories and credential-free environment. If those fixtures do not cover platform-specific identity/recheck behavior, add no claim from them: retain the Linux/macOS cwd and Windows command-line facets as open until mocked cases directly establish fail-closed ownership, ancestor exclusion, and pre-signal identity recheck for each applicable path. Never signal host processes.
