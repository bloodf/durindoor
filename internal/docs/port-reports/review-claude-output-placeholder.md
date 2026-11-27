# Claude start output placeholder triage

## Scope and pins

Read-only triage for issue 2702. No product or test changes, provider calls, or GitHub writes were made. Local HEAD: `d30f6a27efe69cbd8d321f9880b4efdae61f8be4`. Frozen OmniRoute train: `32a783d76d45d90bf0517015442f43fadd96106c`; already-reviewed OmniRoute #21336 base: `29490b783e83176d4d6a4162f76ee3dc79db66ea`; current PR head observed with `gh api`: `1fe315b5ed7befb8ec835b8a283098526cba48ce` (still open; base `16e2c146fb5b8e4ee6364fb679ffe412880757fb`). Current PR files are `changelog.d/fixes/pending-claude-provisional-output.md`, `open-sse/utils/nativeClaudeUsage.ts`, `tests/unit/native-claude-accounting.test.ts`, and `tests/unit/native-claude-usage-tracker.test.ts`. Its stated change makes start output provisional until a cumulative `message_delta` receipt; if absent it uses an observed-content estimate or unknown output. No live frequency is established.

The supplied base SHA was not accepted by GitHub's compare endpoint (`gh api repos/cheaper-inference/OmniRoute/compare/29490b783e83176d4d6a4162f76ee3dc79db66ea...1fe315b5ed7befb8ec835b8a283098526cba48ce` returned HTTP 404). The PR's current head, file list, and body were retrievable. The earlier review disposition remains: explicit final zero replaces the placeholder, while a positive `message_start` value can survive if no final receipt arrives. This report extends that disposition with local behavior evidence.

## Local behavior

In [`usageTracking.js`](../../../open-sse/utils/usageTracking.js), `extractUsage` marks a positive Claude `message_start.usage.output_tokens` as provisional. `mergeUsage` preserves that state unless a `message_delta` carries a numeric output receipt; its final-receipt marker makes zero authoritative too. [`stream.js`](../../../open-sse/utils/stream.js) increments observed Claude output characters and refreshes provisional output in `getStreamSnapshot`, but the normal completion finalizer logs `state.usage` as-is when it has valid usage. That finalizer does not refresh or discard provisional output. [`streamingHandler.js`](../../../open-sse/handlers/chatCore/streamingHandler.js) passes this usage to `saveUsageStats`, which stores it as request token usage. Thus, the snapshot path and the clean-EOF accounting path currently differ.

Direct probe command (isolated HOME, DATA_DIR, and cache; no credentials):

```sh
env HOME=/tmp/durindoor-claude-triage-home DATA_DIR=/tmp/durindoor-claude-triage-data XDG_CACHE_HOME=/tmp/durindoor-claude-triage-cache node --input-type=module -e 'import {extractUsage,mergeUsage,isProvisionalOutput,refreshProvisionalOutput} from "./open-sse/utils/usageTracking.js"; const start=extractUsage({type:"message_start",message:{usage:{input_tokens:10,cache_read_input_tokens:2,output_tokens:1}}}); const noReceipt=mergeUsage(start,null); const contentSnapshot=refreshProvisionalOutput(noReceipt,80); const explicitZero=mergeUsage(start,extractUsage({type:"message_delta",usage:{output_tokens:0}})); const explicitFive=mergeUsage(start,extractUsage({type:"message_delta",usage:{output_tokens:5}})); const missing=mergeUsage(start,extractUsage({type:"message_delta",usage:{}})); console.log(JSON.stringify({start,noReceipt:{usage:noReceipt,provisional:isProvisionalOutput(noReceipt)},contentSnapshot,explicitZero:{usage:explicitZero,provisional:isProvisionalOutput(explicitZero)},explicitFive:{usage:explicitFive,provisional:isProvisionalOutput(explicitFive)},missingReceipt:{usage:missing,provisional:isProvisionalOutput(missing)}},null,2));'
```

Literal input cases and resulting normalized state:

| Input | Result |
|---|---|
| `message_start` usage `{input_tokens:10, cache_read_input_tokens:2, output_tokens:1}`, then no receipt | `{prompt_tokens:10, completion_tokens:1, cache_read_input_tokens:2}`, provisional `true` |
| Same start, observed content length `80`, snapshot refresh | `{prompt_tokens:10, completion_tokens:20, cache_read_input_tokens:2}` |
| Same start, `message_delta.usage:{output_tokens:0}` | `{prompt_tokens:10, completion_tokens:0, cache_read_input_tokens:2}`, provisional `false` |
| Same start, `message_delta.usage:{output_tokens:5}` | `{prompt_tokens:10, completion_tokens:5, cache_read_input_tokens:2}`, provisional `false` |
| Same start, `message_delta.usage:{}` | `{prompt_tokens:10, completion_tokens:1, cache_read_input_tokens:2}`, provisional `true` |

This confirms input/cache evidence survives, explicit zero is not treated as missing, and a positive start placeholder remains a plausible-looking output count when the final receipt is missing. The 80-character estimate is 20 tokens under the existing 4-character estimate; it is not provider-measured usage.

The requested real-transform temporary Vitest probe was attempted from an untracked temporary test file, then removed. Vitest rejected its `vi.mock`/import setup with `ReferenceError: Cannot access '__vi_import_0__' before initialization`; it did not execute any test. A first attempt outside the configured test inventory was also rejected as “No test files found.” Therefore no end-to-end stream run is claimed. Protocol-error and cancellation paths were inspected but not reproduced: the completion finalizer and `buildOnStreamComplete` cancellation handler are distinct; the latter uses a partial stream snapshot. The local probe establishes helper state, while the normal finalizer/persistence finding is a source trace.

## Disposition and follow-up

Verified narrow gap: clean EOF without an authoritative Claude output receipt can persist the positive `message_start` placeholder (or an undercount when observed content is longer), even though interrupted-stream snapshots refresh that count. Bounded severity: incomplete native Claude streams may receive inaccurate output-token usage and token-derived cost/quota totals. Frequency is unknown; no live provider frequency claim is made. Explicit terminal zero and positive final receipts are already handled correctly, and no general usage rewrite is warranted.

One follow-up unit, only after the concurrent #2699/#2701 stream-EOF and canonical-usage-units work is understood and serialized: update [`usageTracking.js`](../../../open-sse/utils/usageTracking.js) / [`stream.js`](../../../open-sse/utils/stream.js) finalization so provisional output is replaced by the existing estimate when Claude content was observed, otherwise output is left unknown; keep genuine `message_delta` counts, including zero, authoritative. Add literal regression cases for (1) start output `1`, content `"x"` repeated 80 times, clean EOF without `message_delta` => estimated output `20`; (2) same start, no content and no receipt => output unknown rather than `1`; (3) start output `1`, explicit final `0` => measured `0`; (4) start output `1`, explicit final `5` => measured `5`; and (5) start input/cache counters retained in all cases. Cover normal completion and the applicable interrupted snapshot/cancellation path without estimating protocol-error streams as successful usage. Add the required concise change note alongside the test. Do not duplicate the existing provisional tracking implementation or change canonical units as part of this follow-up.

## Commands and results

- `pnpm install --frozen-lockfile --prefer-offline && pnpm -C cli install --frozen-lockfile --prefer-offline && pnpm -C tests install --frozen-lockfile --prefer-offline` — passed.
- `gh api repos/cheaper-inference/OmniRoute/pulls/21336 --jq ...` and `.../files --paginate` — passed; head and four changed paths recorded above.
- GitHub compare with the supplied base — HTTP 404, as noted above.
- Direct usage helper probe shown above — passed; output recorded in the table.
- Temporary end-to-end Vitest probe — failed during Vitest mock/import initialization before executing tests; temporary file removed.
- `pnpm run check:docs` — passed: “Documentation integrity checks passed.”

Portable source links: [`usageTracking.js`](../../../open-sse/utils/usageTracking.js), [`stream.js`](../../../open-sse/utils/stream.js), [`streamingHandler.js`](../../../open-sse/handlers/chatCore/streamingHandler.js), [`requestDetail.js`](../../../open-sse/handlers/chatCore/requestDetail.js).
