# Issue 2702 owned finalization continuation

Unit base: `a943ffb8d6dee535a8a4a1bb25f53bbbc45fed95`.
Owned correction range: `003cd48cf3e36905aa1a7f3e7d3db34e3fda2735..0b84bb22d6bf7fa674120d730fdbe0da61deb68b`, commits `6493876e22` and `0b84bb22d6`.

Comparison against this unit base showed all owned source/test corrections missing. Applying only those hunks was conflict-free. The resulting usageTracking.js, stream.js and Claude regression file match the owned head byte for byte. No later integration history or historical report changes were imported. The retired manifest, ledger, diagnosis and failure records remain unchanged.

Only numeric Claude initial output 1 is provisional. Initial measured 0/5/80 and subsequent output receipts 0/1/5 are authoritative. Output-absent receipts do not resolve provisional output. The existing resolver finalizes output once; interruption projections leave receipt state available for later measurements. Empty estimated canonical output is literal 0, correcting the historical null expectation. Tests use the corrected client/upstream direction and real transform/finalizer/persistence wiring, including thinking/tools, counters, raw receipt immutability, snapshot idempotence and exactly-once interruption persistence. The two demonstrated expected-failure rows now use ordinary assertions. No unrelated assertions or baseline entries were weakened.

## Evidence and limits

Private evidence directory: `/var/tmp/dd2702-cont-5s7x6dqu`. Commands, exit statuses, nonempty JSON inventory checks and logs are retained in `evidence.json`. Each test/lint child uses the existing credential-stripped isolated wrapper, private HOME/DATA_DIR/TMPDIR/caches and a 295-second outer ceiling, with at most two workers. A private source snapshot references existing shared dependencies without installing or modifying them. Root and test lockfiles match the snapshot. The first direct worktree attempt exited 1 because tests/node_modules was absent; it did not collect tests.

Before the source fix, the corrected selected suite reproduced 16 failures and 23 passes. After the fix the selected suite passed all 39 tests, exit 0. Anti-slop plugin build and anti-slop check both exited 0. The related four-file selection collected 74 tests, passed 73 and exited 1. Its failure is `portor-stream-tail-20279.test.js:63`, which expects initial output 5 to be provisional. This contradicts the owner contract and matches the already documented historical conflict. The test is outside this unit's allowed paths and remains unchanged. The evidence runner preserves that failure rather than returning success from the passing lint tail.

The integrated [diagnosis](2702-owned-patch-gate-diagnosis.md) remains authoritative about historical gate uncertainty. These results do not establish why the historical selected gate exited 1. Translated input/cache-loss behavior remains a separate issue; the owned projection changes output only. No provider-frequency, live-provider, browser, full-CI or PR qualification claim is made. No public head, activation or merge is authorized. Independent final-diff review is required before promotion.
