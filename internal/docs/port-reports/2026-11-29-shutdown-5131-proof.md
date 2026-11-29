# Frozen 9router #5131 shutdown proof

## Pins and evidence

The GitHub pull request API returned base `1855aa44473e88feac9d3f131b9c0c5fc9706b68` and head `a5e28d056b875803c1867cd66f0274fbe2c0d77b` before source inspection. `gh api --paginate repos/decolua/9router/pulls/5131/files` returned the five patches below for that frozen comparison. The earlier [comparison record](nov28-9router-existing-evidence-04.md) records 15,641 bytes and raw SHA256 `a9d3a62c0bdb3a66825970abac2dec6355691d235c3bf834b032ee51c870811a`. A local upload-pack request for the source object previously failed with `not our ref`; the API supplied the patches, not a local source checkout.

The local inspected head is `26f1b6b750d95770b4bad80f07431fa8d9fdc583`, a merge whose second parent is the independent gate-tested head `11576fbe047e40b33f019a757b3eeea0ecb14f28`. The inspected launcher, scanner, updater, shutdown module and three gate fixture files have no diff between those two heads. This is a scoped file comparison, not a claim that the whole heads are equivalent.

## Five-path mapping

| Frozen source path and hunk | Local mapping and limits |
| --- | --- |
| `cli/cli.js` | The upstream Windows and POSIX process sweeps replace bare `next-server` matches with `processRunsFrom`, using the install's `app` directory. Local [cli/cli.js](../../../cli/cli.js) passes its `app` directory and install context to shared `collectAppPids` before `killAppPids`. Its worker recovery also uses the scanner. Other PID-file and port cleanup paths are separate; this mapping does not prove every termination path end to end. |
| `cli/src/cli/utils/ownedProcess.js` | Upstream adds a CommonJS ownership helper: Linux `/proc/<pid>/cwd`, other POSIX `lsof`, canonical or resolved path containment, and normalized Windows WMI command-line substring matching. Local [processScan.js](../../../cli/src/lib/processScan.js) supplies the package-local CommonJS scanner and `ownsNextServer`: realpath containment on POSIX, a Windows path boundary, and refusal when ownership cannot be established. Unlike the upstream fallback to resolved paths, local realpath errors fail closed. |
| `src/lib/appUpdater.js` | Upstream gates both Windows and POSIX `next-server` matches with the app's `process.cwd()`. Local [appUpdater.js](../../../src/lib/appUpdater.js) passes `process.cwd()` to the shared scanner and then sends its results to `killAppPids`. The gate's three fixtures do not directly exercise updater termination wiring. |
| `src/lib/ownedProcess.js` | Upstream adds the ESM counterpart of the CLI ownership helper. The local updater imports the shared CLI-package scanner instead of maintaining a second copy. The package-local import requirement from #2781 remains a constraint; this comparison does not establish packaging or runtime wiring end to end. |
| `tests/unit/owned-next-server.test.js` | Upstream tests both helpers with spawned fake Next workers in the app directory, a nested directory, another project and a same-prefix sibling; it also checks missing PID/app directory, Windows command lines, equal/nested/sibling/parent containment, and static gating at both call sites. Local [process-scan.test.js](../../../tests/unit/process-scan.test.js) instead uses literal process rows and injected ownership decisions, including an unverifiable worker, live-command reread, vanished candidate, PID parsing and ancestor exclusion. [review-cli-process-fixes.test.js](../../../tests/unit/review-cli-process-fixes.test.js) covers literal cloudflared, tray and launcher ownership cases, including Windows tray paths, not Windows Next ownership. [cli-launcher-process.test.js](../../../tests/unit/cli-launcher-process.test.js) exercises mocked launcher lifecycle. These are not the upstream spawned-worker or call-site tests. |

The local scanner rereads each candidate's command and checks that the live command is still an eligible app process, then applies ownership checks. It does not compare the reread command byte-for-byte with the original table row, and the reread precedes the signal rather than being atomic with it. The #2778 PID and ancestor exclusions, command reread, and refusal of foreign or unknown ownership remain required. This report does not claim all platform cases are independently proven.

## Independent gate and historical attempt

The parent checkout's retained `.orq/units/qualify-frozen-shutdown-5131/gate-1.json` records **PASS** at `11576fbe047e40b33f019a757b3eeea0ecb14f28`: setup, evidence and checks each exited 0. The independent evidence reports three files and **33 tests passed**.

The successful gate command is the `qualify-frozen-shutdown-5131` evidence command in the parent plan. It creates a private environment, changes to `tests`, and runs `unit/...` selectors. It is not a repository-root invocation:

```sh
dd_proof_root=$(mktemp -d /var/tmp/dd-proof.XXXXXX) || exit 1; mkdir -p "$dd_proof_root/home" "$dd_proof_root/data" "$dd_proof_root/tmp" "$dd_proof_root/cache"; cd tests || exit 1; exec env -i PATH="$PATH" LANG=C.UTF-8 LC_ALL=C.UTF-8 CI=1 TZ=UTC HOME="$dd_proof_root/home" DATA_DIR="$dd_proof_root/data" TMPDIR="$dd_proof_root/tmp" XDG_CACHE_HOME="$dd_proof_root/cache" timeout 295 node node_modules/vitest/vitest.mjs run unit/process-scan.test.js unit/review-cli-process-fixes.test.js unit/cli-launcher-process.test.js --maxWorkers=2
```

After that private-environment setup and `cd tests`, the runner-only snippet is:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/process-scan.test.js unit/review-cli-process-fixes.test.js unit/cli-launcher-process.test.js --maxWorkers=2
```

That snippet is only the runner. It is not the gate command. This is a scoped mocked-fixture gate, not a live cross-platform or updater end-to-end proof. It was not rerun for this report.

The earlier author attempt remains historical evidence, and it is a different invocation. From the unprovisioned author worktree root it ran:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run tests/unit/process-scan.test.js tests/unit/review-cli-process-fixes.test.js tests/unit/cli-launcher-process.test.js --maxWorkers=2
```

That root invocation exited 1 before collection with `MODULE_NOT_FOUND` for the worktree-root Vitest executable. No tests passed. It does not supersede the later independent pass.

## Residuals and preserved constraints

The frozen five-path source mapping is complete, but equivalent end-to-end termination wiring and the upstream real-cwd, path-boundary and Windows Next-worker cases remain open. The gate does not establish behavior on actual Linux, macOS and Windows hosts. Preserve #2777's awaited tray cleanup and failure veto, #2778's ownership and identity safeguards, #2781's package-local imports, OAuth drain, and tunnel watchdog ordering. This report does not establish an equivalent for private Review `7b68`: its blob has not been compared. No host processes were signaled for this proof.
