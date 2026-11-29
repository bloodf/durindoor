# Frozen #5096 measured-speed foundation

This slice implements the in-memory state and standalone ranking only. It does not activate fastest routing or record production responses, and it does not close #5096. Prior credits in [frozen-sync-qualification-b.md](frozen-sync-qualification-b.md) remain unchanged. The [recovered-source qualification](frozen-sync-b-recovered-source.md) supplies the frozen contract.

## Source and adaptation

Exact upstream base: `f39d8f07481ae8518e93175f0ecaaafa61573c6c`.
Exact upstream head: `eb851bb218b25bd9d0faa18ea3d13a9528f294c4`.
The immutable [compare diff](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...eb851bb218b25bd9d0faa18ea3d13a9528f294c4.diff) is 31,159 bytes, SHA-256 `c1a419e92ca524f4566db98852c0b4573c04b5f3b7f9dbc0d0edf672174ae41f`. No changing heads or new intake were fetched.

[modelSpeed.js](../../../open-sse/services/modelSpeed.js) retains the source exports and Date.now clock convention. Stream samples divide completion tokens by total minus TTFT; JSON samples use full latency. Both require at least 20 tokens and 300 milliseconds. New samples have weight 0.3. Speeds and probes remain fresh through ten minutes inclusive. Expired speeds are replaced rather than smoothed. Reset clears both modes and probe state. Finite-number guards additionally reject non-finite token counts and durations, which the source's comparison-only guards could admit.

[speedRanking.js](../../../open-sse/services/combo/speedRanking.js) extracts the source rankModelsBySpeed API. Its default resolver lazily loads the existing parseModel to avoid loading routing dependencies for callers supplying a resolver. The resolver can be synchronous or asynchronous. All resolution completes before ranking and reservation, with no await between reading probe state and reserving the first unmeasured candidate. Tier order is probe, measured, recently probed without speed, unresolved. Only the first probe candidate is reserved; other probe candidates remain available as fallbacks. Measured candidates within 20% of the fastest remaining speed retain original order. Resolution failures, nested candidates and duplicates remain in the returned list. Caller logging labels are left for later wiring.

## Offline evidence

[model-speed-ranking-5096.test.js](../../../tests/unit/model-speed-ranking-5096.test.js) uses public APIs, literal expected outputs and a fake clock. It covers mode selection/separation, eligibility boundaries, invalid timing, smoothing, freshness, reset, close-speed ordering, canonical resolver identities, concurrent probe reservation with synchronous and asynchronous resolvers, and preservation of every fallback candidate including duplicates and resolution errors. No provider, account, live benchmark or performance claim is involved.

Focused command: `cd tests && timeout 295 node node_modules/vitest/vitest.mjs run unit/model-speed-ranking-5096.test.js --maxWorkers=2`, with a private HOME, DATA_DIR, TMPDIR and cache and a credential-stripped environment. Result: 26 tests passed in one file. Dependencies were linked from the existing parent checkout for this focused run. No full suite, build or browser was run.

## Still required

- Wire recording into streamingHandler, nonStreamingHandler and sseToJsonHandler at the frozen source's completed-response points, using completion_tokens with output_tokens fallback and the correct client-visible mode/timing. Verify the source's exact success/finalization eligibility in each handler; do not record failures or unrelated response paths by assumption.
- Wire fastest selection into combo dispatch with getSpeedMode, the canonical resolver, source probe-attempt marking, tier logging, and eligible-error fallback/retry. Add handler and caller integration fixtures, including fallback after 429 and actual concurrent dispatch. List preservation here does not prove dispatch retry behavior.
- Wire the chat entry points to pass client speedMode and add the frozen dashboard strategy option/help text through the UI owner. No handler, chat entry point, combo dispatcher or UI was edited in this slice.
