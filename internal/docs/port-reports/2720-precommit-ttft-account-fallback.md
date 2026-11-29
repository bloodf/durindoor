# #2720 precommit TTFT account fallback

## Status

Blocked on worker dependencies. This commit extends the real-handler reproduction only. It contains no product repair and is not READY. The original desired fallback case remains `it.fails`. New desired precommit abort and exhausted-account cases also use `it.fails`; expected failures are not acceptance evidence. The completed-first-account control uses normal `it`.

Inspected checkout head: `44de2e15b1762e05f307ff5f23e486b3d7d5a759`. Frozen upstream source is 9router #576, head `9a2226ed64d911a4755ae02ba3ed7ef8b7e714a4`, base `b7d85ae4636efbb33ddbb610092a789ff188050d`. No upstream logic was copied in this commit.

## Source and integration findings

Consumed [the #2720/#2716 comparison](2720-2716-stream-boundary.md) before changes and reused [the executed reproduction](reproduce-9r-576-two-account-precommit.md) from `a2aba85477bd2186f850cb416b28cf38041584e4`. Its eight passing tests and one expected failure are prior evidence, not results from this checkout.

Current `handleStreamingResponse` still returns a successful response immediately after `pipeWithDisconnect` creates its pipeline. The account path's early-EOF hold can expire before the configured raw first-byte watchdog. Later synthesized stream failure cannot return control to account selection. The watchdog counts nonempty raw chunks, not parsed text or tokens. EOF clears it. Preserve those definitions and the existing early-EOF behavior.

The comparison establishes an integration order, but the Mac decode-once implementation from #2716 at `0ac700cc869ef7f5d756bcae52da79783ac77adb` is absent here. The current stream handler has no `createSseFrameDispatcher`. Do not assert combined compatibility. The source-only trailing-batch concern remains unconfirmed: `streamingHandler.js` has zero-argument end/abort wrappers, while the Mac timeline adapters accept trailing batches. A combined integration must preserve those arguments and exercise the traced handler before declaring compatibility. No frozen head was edited.

There is no product-hunk overlap in this commit. Only the owned regression file and this report change. No early `chatCore` request-body normalization, auth proof handling, settings, DB implementation, observer, usage, TTL, or abort implementation was edited. Future assembly must preserve auth2731's exact authored boundary from `48506fe21632f7b8327066da3ce9adca78499e2c`, READY head `ba324f7a5f392928777d284477e470de4e948368`.

## Regression additions

- A completed first account must return exactly one content frame and one DONE, never select B, and show no late abort after advancing beyond TTFT.
- Caller abort before commitment must return 499, never select B, and leave both the selected model lock and account-wide lock unset.
- Two header-only accounts must each abort once and return an initial JSON 408 error after exhausting the attempts. Advancing time again must not produce more attempts or aborts. The 408 assertion follows the frozen upstream timeout result; it is a desired contract, not an observed result here.

The existing exposed-stream reproduction and first-byte control remain unchanged. The protected first-chunk test is unchanged. No EOF, snapshot, usage, baseline, or selector assertion was weakened.

These additions do not establish reader-lock release, absence of every timer, or timeout cooldown safety. Timeout cooldown duration and scope still need assertions against persisted state after a repaired A-to-B fallback. The abort test checks persisted locks but has not run.

## Validation attempted

Both commands used the supplied isolated wrapper, which provides a private credential-stripped environment. No dependency install, borrowed dependency mutation, live provider, service, Docker, or machine configuration was used.

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f translator/bugs-ttft-account-failover.test.js && test -f unit/stream-first-chunk-timeout.test.js && node node_modules/vitest/vitest.mjs run translator/bugs-ttft-account-failover.test.js unit/stream-first-chunk-timeout.test.js --maxWorkers=2'

timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && node node_modules/vitest/vitest.mjs run unit/chat-stream-success-lifecycle.test.js unit/relay-stream-lifecycle.test.js unit/stream-terminal-outcome.test.js --maxWorkers=2'
```

Both exited 1 before collection with Node v24.22.2:

```text
Error: Cannot find module '/home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-fix-2720-pre-3bfd88a76d2da006/tests/node_modules/vitest/vitest.mjs'
code: 'MODULE_NOT_FOUND'
requireStack: []
```

Root, CLI, and test `node_modules` directories are absent. Per the task's missing-worker-dependency instruction, no source-only installation was attempted. The isolated gate must supply setup. `git diff --check` passed. This additional isolated command exited 0 with `Documentation integrity checks passed.`:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'node --check tests/translator/bugs-ttft-account-failover.test.js && node scripts/check-docs.mjs'
```

Syntax and documentation checks do not execute the regressions. No runtime, lint, typecheck, or build pass is claimed.

## Remaining acceptance work

1. Supply isolated worker dependencies and run the controls before product changes.
2. Integrate the Mac observer change in the established order, with its prerequisite stack resolved. Confirm the trailing-batch behavior through the traced handler.
3. Implement one raw-reader precommit gate at the existing stream boundary with the existing timeout configuration. Replay original byte arrays once, preserve EOF and initial error handling, and dispose pending reads, timers, and abort listeners on every exit. Keep the existing account loop and post-output retry fences.
4. Execute A-to-B, first-byte, abort, exhausted-account, terminal-only, replay-order, pending-read cleanup, and persisted cooldown cases. Convert desired expected failures only after the repaired behavior is reproduced. Update the historical exposed-stream case to the repaired contract at that point.
5. Obtain independent cross-family final-diff review and clean-main exact-head CI under the coordinator's gate authority. No independent merge, push, PR edit, or READY claim is authorized by this report.
