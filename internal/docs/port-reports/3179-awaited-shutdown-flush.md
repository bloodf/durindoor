# Awaited request-detail flush for requested exits

This bounded port adapts `src/lib/shutdown.js` from the MIT-licensed
[decolua/9router #3179](https://github.com/decolua/9router/pull/3179), frozen head
`f2a98ff150eab0c7b55e7c86db534a20542a575a`, compared with
`90b52e06ffd666b7929554211474d01588f6b1f8`.
The [exact source comparison](https://github.com/decolua/9router/compare/90b52e06ffd666b7929554211474d01588f6b1f8...f2a98ff150eab0c7b55e7c86db534a20542a575a.diff)
was read directly. A local Git object probe failed with
`fatal: remote error: upload-pack: not our ref f2a98ff150eab0c7b55e7c86db534a20542a575a`;
the immutable HTTP comparison supplied the actual source.
Local starting head was `13fe9a83ba`; the
[earlier investigation](3179-shutdown-order-reproduction.md) and
[frozen unresolved evidence](9router-freeze-unresolved-evidence-62.md)
describe the original lifecycle gap. The supplied root reproduction at
`8a5c085966b71939b9cd934ca8acbce0bd8bda6c` is prior evidence, not a run claimed here.

## Supported behavior

[The coordinator](../../../src/lib/shutdown.js) retains the source's ascending
priority groups, concurrent callbacks within each group, and `Promise.allSettled`
failure isolation. Errors log a fixed message without callback payloads.
Concurrent/repeated explicit shutdowns share one terminal flush promise and one
exit promise, including module reloads. The first requested exit code wins.
Registration returns a deregistration function. The flush pass snapshots registered
work when it starts; it is a terminal shutdown operation, not a reusable timer flush.

[The shutdown route](../../../src/app/api/shutdown/route.js) still authenticates,
blocks production, awaits MITM cleanup, returns its existing response and schedules
exit after 500 ms. Its scheduled callback now awaits registered work before exit.
[The updater](../../../src/lib/appUpdater.js) routes its existing delayed intentional
handoff through the same coordinator. The version shutdown route already calls
that shared scheduler, so no duplicate route implementation was needed. The
reserved handoff code, updater launch, delays, and MITM cleanup failure blocks remain.

[The request-detail repository](../../../src/lib/db/repos/requestDetailsRepo.js)
registers its existing `flushPending` function. Disposal deregisters after draining,
so a simultaneous shutdown also awaits an in-flight disposal. Reload handoff keeps
the old registration until its existing flush settles. Existing process listener
ownership, write buffer identity, transaction API, retry limit, adapter serialization,
and optional audit hook are preserved. No second buffer or transaction layer is added.

## Deferred coordination and verification limits

Unlike the frozen source, this unit adds no signal or beforeExit listeners.
Existing owners retain those paths and their MITM cleanup behavior. The four
adapter hooks and `initializeApp` registration from upstream remain deferred to
exact-path coordination. No adapter or initialization edit was indispensable for
this bounded explicit-exit fix. This is not a complete #3179 port and does not
establish adapter-close ordering, production data loss prevention across all
adapters, or signal shutdown correctness.

The tests invoke real exported routes, coordinator, updater scheduling and
repository logic. Authorization headers, MITM manager, process scan, child spawn,
filesystem existence, timers, process exit and database boundaries are mocked.
The repository's actual transaction invocation is exercised against a mock adapter;
there is no live database or actual process termination. Real-adapter verification
is a separate queued unit.

## Validation

Root and tests dependencies were borrowed read-only from
`/home/cortexos/Developer/github.com/bloodf/durindoor-sync` through local ignored
`node_modules` links. No install, repair or relink of borrowed dependencies ran.
The isolated runner constructs a credential-stripped environment with unique private
`/var/tmp` HOME, DATA_DIR, TMPDIR, caches and pnpm store. Each command below ran
through `timeout --kill-after=5 295 python3
/home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py
-- '<payload>'`, with at most two Vitest workers.

Before product edits, the original reproduction was changed only to its corrected
write-before-exit contract and run with this exact payload:

```sh
cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/frozen-shutdown-order-3179.test.js unit/request-details-shutdown-ownership.test.js --maxWorkers=2
```

Exit 1, 1 failed and 10 passed across 2 files. The failing assertion at line 61 was
`expect(events).not.toContain("exit:0")`, with output
`AssertionError: expected [ 'mitm stopped', 'exit:0', …(2) ] to not include 'exit:0'`.
MITM blocking and all nine ownership tests passed. This proves the ordering bug at
the mocked adapter/exit boundary before the fix, not real adapter data loss.

After implementation, the exact selected evidence payload was:

```sh
cd tests && test -f unit/shutdown-await-flush-3179.test.js && test -f unit/frozen-shutdown-order-3179.test.js && test -f unit/request-details-shutdown-ownership.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/shutdown-await-flush-3179.test.js unit/frozen-shutdown-order-3179.test.js unit/request-details-shutdown-ownership.test.js --maxWorkers=2
```

Exit 0, 18 tests passed across 3 files. Assertions cover pending write identity and
single persistence before exit, MITM failure blocking, priority/all-settled failure
isolation, sanitized errors, concurrent/repeated exits across reloads, deregistration,
disposal racing shutdown, and real version/updater handoff scheduling. The ownership
test file is byte-for-byte unchanged. No skips, expected failures or baseline
entries were added. Full inventory, browser, live services and real adapters were
not run. Baseline impact is zero.

Additional isolated checks passed with exit 0:

```sh
timeout 300 node node_modules/eslint/bin/eslint.js src/lib/shutdown.js src/lib/appUpdater.js src/lib/db/repos/requestDetailsRepo.js src/app/api/shutdown/route.js tests/unit/frozen-shutdown-order-3179.test.js tests/unit/shutdown-await-flush-3179.test.js && timeout 300 node scripts/check-docs.mjs
```

The docs checker printed `Documentation integrity checks passed.`
`git diff --check` passed. The ownership test's working-tree and HEAD blob hashes
both equal `6f563612cc6b276f7bcc0978e1027d30608b554c`.

Commitlint could not run in the borrowed dependency tree. The isolated payload
`timeout 280 node node_modules/@commitlint/cli/cli.js --from HEAD~1 --to HEAD`
exited 1 with `MODULE_NOT_FOUND` for `node_modules/@commitlint/cli/cli.js`.
Both `node_modules/@commitlint/cli` and `.bin/commitlint` are absent. No install
or dependency repair was attempted. Commitlint remains an external gate.

## Gate follow-up: blocked by inherited demo inventory

At product head `d172eccacaa8b02cc9e58445fa732cd7fc461560`, the orchestrator
confirmed all 18 focused assertions passed. Its selected checks rejected the
website demo inventory. A separate isolated reproduction used the same private
runner and ceiling described above, with this exact payload:

```sh
cd tests && timeout 280 node node_modules/vitest/vitest.mjs run unit/website-demo-contract.test.js --maxWorkers=2
```

Exit 1, one failed and two passed. The failing test is
`website demo contract > covers API route literals used by dashboard UI`, at
`tests/unit/website-demo-contract.test.js:58:28`. Exact mismatch:

```text
AssertionError: expected [ '/api/provider-models' ] to deeply equal []
Expected: []
Received: ["/api/provider-models"]
```

The demo handlers, dashboard/shared callers, provider-models route and inventory
test are identical to this unit's starting head. This command exited 0 with no diff:

```sh
git diff --exit-code 13fe9a83ba HEAD -- website 'src/app/(dashboard)' src/shared src/app/api/provider-models tests/unit/website-demo-contract.test.js
```

The sole changed API route is the existing shutdown route. No route file was
added or removed, so the inventory's discovered route paths also remain unchanged.
This establishes an inherited demo inventory gap rather than a shutdown regression.
The root coordinator explicitly retained website ownership elsewhere. No website
handler, inventory exemption, old assertion, adapter or initialization path was
changed in this follow-up.

The gate also flagged six removed lines in the frozen reproduction test. That
change implements the original unit's explicit allowance to replace the unsafe
ordering expectation with its literal corrected contract. The pre-fix run above
proved the corrected contract failed before implementation. The fixed assertion
requires `write:pending` before `exit:0`, verifies the same buffered identity is
written exactly once, and retains the MITM failure assertions. The flag is not
resolved by restoring an expectation of unsafe shutdown, deleting coverage, or
adding a gate exemption. No additional test change is justified by this flag.

Root also reported correcting its deferred-selection guard classification for
`web-session-redirects`, an offline security test with mocked Chromium launch.
That correction is external to this unit; no test was omitted or waived here.

Disposition: **BLOCKED** by inherited `/api/provider-models` demo inventory,
awaiting its real owner's correction and orchestrator gate rerun. No genuine
owned lifecycle defect was identified in the gate feedback. The scoped fix remains
supported by the 18 focused assertions, without a claim of overall gate success.

## Continuation gate review

The continuation gate at `b48fd3ef840da009465701b14a2a5974407f425c` passed the original focused evidence but failed broader checks. Its `test-weakened` flag counts six removed lines in the reproduction test. Those lines asserted the unsafe pre-fix order; the original order explicitly requires replacing that assertion with the corrected contract. The test still checks the buffered row identity, exactly one write, and unchanged MITM failure behavior. The continuation now also asserts the complete event sequence before releasing the blocked adapter and after disposal, so premature exit, early writes, duplicate writes, and disposal side effects cannot satisfy the contract.

The supplied provider stdout does not identify a failing assertion. The saved gate JSON contains compressed check-tail placeholders. Broader gate readiness remains unresolved; this unit does not authorize provider or demo changes.

## Internal callback lint correction

Gate2 identified `anti-slop(no-runtime-typeof)` at `src/lib/shutdown.js:11`.
The registration function checked the type of a trusted internal callback at
runtime. Its only production caller registers the repository's `flushPending`
function. The guard was removed and the callback contract documented; priority
ordering, asynchronous flushing, failure isolation and exit coordination remain
unchanged.

On the recovered `2636fed4368a292e921cfb41dc52b3a1d22520e9` candidate with this
correction, the isolated runner and 295-second outer ceiling above produced:

- `pnpm run lint:anti-slop`: exit 0, `anti-slop gate OK (0 diagnostics across 3419 files)`.
- The exact three-file focused payload above: exit 0, 18 tests passed. The first
  attempt could not start because this checkout lacked `tests/node_modules`;
  the successful run used a local link to the existing borrowed dependency tree.
- The scoped ESLint and documentation-check payload above: exit 0, with
  `Documentation integrity checks passed.`

Both shutdown test files match the recovered candidate byte-for-byte; the
request-details ownership control is unchanged. These focused checks are not
release acceptance. The lint command rewrote a generated bundle comment, which
was restored without changing its tracked contents.
