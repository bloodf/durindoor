# Issue 2702 owned finalization continuation

Unit base: `a943ffb8d6dee535a8a4a1bb25f53bbbc45fed95`.
Owned correction range: `003cd48cf3e36905aa1a7f3e7d3db34e3fda2735..0b84bb22d6bf7fa674120d730fdbe0da61deb68b`, commits `6493876e22` and `0b84bb22d6`.

Comparison against this unit base showed all owned source/test corrections missing. Applying only those hunks was conflict-free. The resulting usageTracking.js, stream.js and Claude regression file match the owned head byte for byte. No later integration history or historical report changes were imported. The retired manifest, ledger, diagnosis and failure records remain unchanged.

Only numeric Claude initial output 1 is provisional. Initial measured 0/5/80 and subsequent output receipts 0/1/5 are authoritative. Output-absent receipts do not resolve provisional output. The existing resolver finalizes output once; interruption projections leave receipt state available for later measurements. Empty estimated canonical output is literal 0, correcting the historical null expectation. Tests use the corrected client/upstream direction and real transform/finalizer/persistence wiring, including thinking/tools, counters, raw receipt immutability, snapshot idempotence and exactly-once interruption persistence. The two demonstrated expected-failure rows now use ordinary assertions. No unrelated assertions or baseline entries were weakened.

## Evidence and limits

Private evidence directory: `/var/tmp/dd2702-cont-5s7x6dqu`. Commands, exit statuses, nonempty JSON inventory checks and logs are retained in `evidence.json`. Each test/lint child uses the existing credential-stripped isolated wrapper, private HOME/DATA_DIR/TMPDIR/caches and a 295-second outer ceiling, with at most two workers. A private source snapshot references existing shared dependencies without installing or modifying them. Root and test lockfiles match the snapshot. The first direct worktree attempt exited 1 because tests/node_modules was absent; it did not collect tests.

Before the source fix, the corrected selected suite reproduced 16 failures and 23 passes. After the fix the selected suite passed all 39 tests, exit 0. Anti-slop plugin build and anti-slop check both exited 0. The related four-file selection collected 74 tests, passed 73 and exited 1. Its failure is `portor-stream-tail-20279.test.js:63`, which expects initial output 5 to be provisional. This contradicts the owner contract and matches the already documented historical conflict. The test is outside this unit's allowed paths and remains unchanged. The evidence runner preserves that failure rather than returning success from the passing lint tail.

The integrated [diagnosis](2702-owned-patch-gate-diagnosis.md) remains authoritative about historical gate uncertainty. These results do not establish why the historical selected gate exited 1. Translated input/cache-loss behavior remains a separate issue; the owned projection changes output only. No provider-frequency, live-provider, browser, full-CI or PR qualification claim is made. No public head, activation or merge is authorized. Independent final-diff review is required before promotion.

## Rejected gate follow-up

Gate attempt 1 for `8b1d9a535639174cd8454a78d1e1b7653953a0b1` recorded setup/evidence exit 0 and checks/retry exit 1. Its retained receipt is copied without modification to `/var/tmp/dd2702-cont-5s7x6dqu/rejected-gate-1.json`. Both checks tails show the last 65 files passing. The receipt and one-line gate log do not contain the first failing command, so the passing tail cannot establish the cause.

A fresh read-only selection probe against this unit's changed paths selects one explicit suite and 215 related entries, including `portor-stream-tail-20279.test.js`. The selection is retained in `selection.json`. The checks wrapper runs batches sequentially and preserves earlier failures while continuing later batches. This explains how a passing final batch can coexist with exit 1, but does not recover the missing historical output. The independently captured related command in `evidence.json` demonstrates the initial-5 conflict directly, with its complete assertion and stack in `related.log`.

The six-line removal flag covers the corrected fixture destructuring/direction, the two fixed expected-failure declarations and the historical null assertion. Restoring any of the incorrect behavior merely to remove the flag would violate the owner contract. The replacement asserts emitted format and literal 0/1/5/80 receipts across both client paths. The positive regression suite, raw receipt/snapshot controls and exactly-once persistence checks remain intact. No controls are weakened to satisfy the flag.

Independent cross-family source review approved the recovered source/test diff with limitations. The continuation report was not reviewed. It confirmed the known red assertion at line 63 must be reconciled before promotion. Numeric-string receipts, repeated non-placeholder starts and empty-output error/cooldown consequences were noted as bounded compatibility observations, not grounds to expand this numeric-receipt recovery. No source change is made for those observations.

The conflicting test is outside the four allowed paths. Scope clarification was requested before changing it. Until authorized, the existing failure remains visible and this unit is not qualified for promotion. No gate script, baseline, shared dependency or public head was changed.

## Authorized initial-five assertion correction

The owner subsequently expanded the path contract only for `tests/unit/portor-stream-tail-20279.test.js`. The previously failing assertion now requires a non-provisional result after initial measured output 5 and an output-absent receipt. A literal `completion_tokens === 5` assertion strengthens the check. The existing final-output-3 replacement, initial-1 and interrupted-content controls are unchanged. No production source changes accompany this correction.

The updated selected gate includes both changed suites and every deduplicated related file selected by `scripts/checks-select.mjs` from the complete unit diff. The private source snapshot uses matching-lock shared dependencies as read-only references, two workers and sequential bounded batches. Each child has its own private credential-stripped environment and a ceiling below 300 seconds. Missing files, empty suites, incomplete JSON inventories and any failed command fail the aggregate evidence result; later successful batches cannot clear earlier failures. The earlier rejected receipts and red-test logs are retained.

Final exact-head evidence and the complete selection are stored under `/var/tmp/dd2702-authorized-final/`. The receipt records the commit, source/lockfile hashes, exact commands, per-command status and validated file/test inventories. Final independent review covers the whole unit diff, including this authorized assertion correction and report. This remains local recovery only, without public head changes or promotion.
