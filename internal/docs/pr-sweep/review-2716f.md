Verdict: READY
PR: #2716 — https://github.com/bloodf/durindoor/pull/2716
Head: 14629b9f862d02c4437295bb90e61eb658600785
Merge base with origin/main: c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492
Base branch mac/arch-backhalf-part3 (stacked on #2705), PR base merge 78569b45bd; previously reviewed head 7f4bb9e84c, fix commits ad882ca3eb + 14629b9f86.

Merges and conflict resolutions
- `git show --remerge-diff 78569b45bd 47876e55f5 7f4bb9e84c`: exit 0, no conflict resolutions at all (clean merges), so no main behaviour could be dropped.
- `git show --remerge-diff 7cd5db4355`: exit 0; only `tests/e2e/storybook-surfaces.json` conflicted, resolved with main's copy then regenerated (17ac032467). Head vs origin/main: 660 rows both sides, 0 added, 0 dropped, 658 approvals retained; the 2 rows whose source changed (providers/[id]/updateCompatibleProviderNode.js#[module], providers/components/ModelAvailabilityBadge.js#ModelAvailabilityBadge) keep their prior approval under historicalSourceApprovals, the generator's behaviour for changed sources.

The three findings from the PR comments
- Finding 1 (MEDIUM, unbounded NDJSON retention) — fixed: the client dispatcher is line-delimited with a bounded pending line (open-sse/utils/sseFrames.js:193-225) and frame parsing is off for tracker-less formats (open-sse/utils/streamHandler.js:158-160). On a 10.22 MiB NDJSON client stream, pre-fix 7f4bb9e84c retained 10.61 MiB, head 0.38 MiB.
- Finding 2 (LOW, final decoder flush dropped) — fixed: open-sse/utils/streamHandler.js:179-191 and open-sse/handlers/chatCore/streamingHandler.js:250-260 pass the flush batch to the tap; unit/s2302-handler-tail.test.js asserts the U+FFFD tail on the end and abort paths and passes.
- Finding 3 (LOW, "sse" timeline format kept a trailing newline) — fixed at open-sse/handlers/chatCore/timelineFrameObserver.js:9; unit/s2302.test.js:261-267 passes.

Commands (detached worktree at the exact head, symlinked node_modules, private HOME, DATA_DIR, TMPDIR, XDG_CACHE_HOME under /var/tmp, `env -i PATH="$PATH"`, `timeout -k 5s 295s`)
- `git fetch origin`: exit 0; `git worktree add --detach` at head and origin/main: exit 0.
- `cd tests && npx vitest run unit/s2302.test.js unit/s2302-handler-tail.test.js unit/review-x-sse-final.test.js`: exit 0, 3 files, 293 passed.
- `cd tests && npx vitest run <122 stream/sse/timeline/empty-guard/catalog files>`: exit 0, 122 files, 1485 passed, 1 skipped.
- `cd tests && npx vitest run <128 files importing the 8 changed #2716 modules>`: exit 0, 124 collected, 2056 passed.
- `npx eslint <8 changed #2716 source files>`: exit 0, 0 errors; `node scripts/check-docs.mjs` exit 0; `gen-provider-catalog.mjs --check` exit 0; `gen-registry-index.mjs --check` exit 0; `check-agent-index.mjs` exit 0.
- `node scripts/build-anti-slop-plugin.mjs` exit 0; `node scripts/check-anti-slop.mjs` exit 0, 0 diagnostics over 3479 files.
- `commitlint --from=origin/main --to=14629b9f862d02c4437295bb90e61eb658600785`: exit 0, 0 problems, 1 pre-existing body-length warning.
- `node scripts/sync-storybook-inventory.mjs --check`: exit 1, missing `storybook-static/index.json` (needs a Storybook build, out of scope); inventory consistency is covered by unit/1300-v5-storybook-inventory.test.js, which passed in the 122-file batch.

Differential probes against origin/main (same probes executed in both trees)
- Client path only (`createDisconnectAwareStream`), 18 fixtures: identical client bytes, completion/error decisions and timeline records.
- Guard + client path (production shape), 20 fixtures: identical, except the random `resp_<epoch-ms>` id inside the synthesized Responses recovery frame.
- Empty-terminal guard alone, 11 fixtures (raw JSON frames, CRLF, keepalives, truncated tails): identical client bytes; NDJSON client path: identical bytes and records.

Findings (none of medium severity or higher)
- LOW — open-sse/utils/sseFrames.js:253-257: the `observedChunks` cache hit returns a batch without `pendingBytes`, so cached and freshly decoded batches differ in shape; no production consumer reads it. Repro: push guard-produced bytes through `createSseFrameDispatcher` and print `batch.pendingBytes` (undefined on the cache path).
- LOW — open-sse/utils/sseFrames.js:205: an over-long line throws `invalid_sse_payload` without clearing `pendingLine`, unlike the cap at :198-201; the throw is swallowed at open-sse/utils/streamHandler.js:172, so only that chunk's observation is lost and client bytes are unaffected. Repro: feed one >64 MiB line into `createSseFrameDispatcher([], { parseFrames: true, lineDelimited: true })`.
- LOW (informational) — open-sse/utils/streamHandler.js:158-160 and open-sse/handlers/chatCore/streamingHandler.js:221-222: the guard exists for exactly the three formats that own a terminal tracker and its bytes hit the observation cache (open-sse/utils/sseFrames.js:253), so in production the client dispatcher never parses them itself and `readLines` runs only under test (measured: cache path 2, decode path 0); the production memory bound comes from `parseFrames: false` for tracker-less formats.
- LOW — open-sse/utils/emptyStreamTerminal.js:98: the guard now splits with the shared reader, so one client frame above 64 MiB errors the transform instead of being buffered without bound as on main; only reachable from a malformed provider stream, where main waited unboundedly. Repro: push a >64 MiB frame with no blank-line delimiter through `createEmptyTerminalGuard`.

Verdict basis: the three findings are fixed and covered by new regression tests; client bytes, terminal decisions and timeline records are identical to origin/main on every fixture probed; no medium-or-higher finding remains.
