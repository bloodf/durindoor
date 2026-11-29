# Claude start output placeholder triage

## Scope and pins

Read-only triage for issue 2702, now with a reproduction artifact. No product code was changed, no provider was called, and no GitHub write was made. Local HEAD: `989e522b39a3b04bc04f93bc0782edb47c22bd78` (branch `orq/tp5znk/reproduce-2702-claude-provisional-finalization-a1-l2`). Frozen OmniRoute train: `32a783d76d45d90bf0517015442f43fadd96106c`; already-reviewed OmniRoute #21336 base: `29490b783e83176d4d6a4162f76ee3dc79db66ea`; current PR head observed with `gh api`: `1fe315b5ed7befb8ec835b8a283098526cba48ce` (still open; base `16e2c146fb5b8e4ee6364fb679ffe412880757fb`). Current PR files are `changelog.d/fixes/pending-claude-provisional-output.md`, `open-sse/utils/nativeClaudeUsage.ts`, `tests/unit/native-claude-accounting.test.ts`, and `tests/unit/native-claude-usage-tracker.test.ts`. Its stated change makes the start output provisional until a cumulative `message_delta` receipt; if absent it uses an observed-content estimate or unknown output. No live frequency is established.

The supplied base SHA was not accepted by GitHub's compare endpoint (`gh api repos/cheaper-inference/OmniRoute/compare/29490b783e83176d4d6a4162f76ee3dc79db66ea...1fe315b5ed7befb8ec835b8a283098526cba48ce` returned HTTP 404). The PR's current head, file list, and body were retrievable. The earlier disposition stands: an explicit final zero replaces the placeholder, while a positive `message_start` value can survive if no final receipt arrives. This report replaces the earlier local-behavior section with runtime evidence.

Reproduction artifact: [`tests/unit/claude-output-placeholder-2702.test.js`](../../../tests/unit/claude-output-placeholder-2702.test.js). It drives the real Claude stream transform, the real stream finalizer and the captured persistence callback, and it changes no product file.

## Environment isolation

Every command in this report ran under `env -i` with an explicit allowlist — `PATH`, `HOME`, `DATA_DIR`, `TMPDIR`, `XDG_CACHE_HOME`, `npm_config_cache`, `npm_config_store_dir`, `PNPM_HOME`, `LANG`, `LC_ALL`, `CI` — so no credential, proxy or runtime state was inherited. The per-run `HOME`, `DATA_DIR`, `TMPDIR` and every cache live under `/var/tmp/durindoor-2702-run`. No real runtime state and no production service was read or written, and every command carried a 300-second ceiling. The earlier probe that used `/tmp` paths under an inherited environment is withdrawn; the command actually run is recorded below.

## Helper-level evidence

In [`usageTracking.js`](../../../open-sse/utils/usageTracking.js), `extractUsage` marks a positive Claude `message_start.usage.output_tokens` as provisional. `mergeUsage` preserves that state unless a `message_delta` carries a numeric output receipt; its final-receipt marker makes zero authoritative too.

Isolated probe command actually run:

```sh
env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/var/tmp/durindoor-2702-run/home DATA_DIR=/var/tmp/durindoor-2702-run/data TMPDIR=/var/tmp/durindoor-2702-run/tmp XDG_CACHE_HOME=/var/tmp/durindoor-2702-run/cache LANG=C.UTF-8 LC_ALL=C.UTF-8 CI=1 node --input-type=module -e 'import {extractUsage,mergeUsage,isProvisionalOutput,refreshProvisionalOutput} from "./open-sse/utils/usageTracking.js"; const start=extractUsage({type:"message_start",message:{usage:{input_tokens:10,cache_read_input_tokens:2,output_tokens:1}}}); const noReceipt=mergeUsage(start,null); const contentSnapshot=refreshProvisionalOutput(noReceipt,80); const explicitZero=mergeUsage(start,extractUsage({type:"message_delta",usage:{output_tokens:0}})); const explicitFive=mergeUsage(start,extractUsage({type:"message_delta",usage:{output_tokens:5}})); const missing=mergeUsage(start,extractUsage({type:"message_delta",usage:{}})); console.log(JSON.stringify({start,noReceipt:{usage:noReceipt,provisional:isProvisionalOutput(noReceipt)},contentSnapshot,explicitZero:{usage:explicitZero,provisional:isProvisionalOutput(explicitZero)},explicitFive:{usage:explicitFive,provisional:isProvisionalOutput(explicitFive)},missingReceipt:{usage:missing,provisional:isProvisionalOutput(missing)}},null,2));'
```

Literal input cases and the resulting normalized state:

| Input | Result |
|---|---|
| `message_start` usage `{input_tokens:10, cache_read_input_tokens:2, output_tokens:1}`, then no receipt | `{prompt_tokens:10, completion_tokens:1, cache_read_input_tokens:2}`, provisional `true` |
| Same start, observed content length `80`, snapshot refresh | `{prompt_tokens:10, completion_tokens:20, cache_read_input_tokens:2}` |
| Same start, `message_delta.usage:{output_tokens:0}` | `{prompt_tokens:10, completion_tokens:0, cache_read_input_tokens:2}`, provisional `false` |
| Same start, `message_delta.usage:{output_tokens:5}` | `{prompt_tokens:10, completion_tokens:5, cache_read_input_tokens:2}`, provisional `false` |
| Same start, `message_delta.usage:{}` | `{prompt_tokens:10, completion_tokens:1, cache_read_input_tokens:2}`, provisional `true` |

This confirms input/cache evidence survives, explicit zero is not treated as missing, and the positive start placeholder remains a plausible-looking output count while it is provisional. The 80-character estimate is 20 tokens under the existing 4-character estimate; it is not provider-measured usage.

## Runtime evidence

The earlier "no end-to-end stream run is claimed" limitation is withdrawn: the artifact executes the real path. The earlier `vi.mock` failure (`ReferenceError: Cannot access '__vi_import_0__' before initialization`) was not a defect of the mock shape — the same mock setup, re-run in a fully installed isolated environment, executes its tests. The artifact uses the mock shape already present in the suite: `vi.mock("@/lib/usageDb.js", () => ({ ... }))` with a plain-object factory, `await import(...)` for the modules under test, and `import "../translator/registerAll.js"` before the translator import, matching [`stream-usage-replaces-estimate.test.js`](../../../tests/unit/stream-usage-replaces-estimate.test.js) and [`portor-stream-tail-20279.test.js`](../../../tests/unit/portor-stream-tail-20279.test.js).

The artifact feeds an Anthropic-shaped stream (`message_start` with `input_tokens:10`, `output_tokens:1`, `cache_read_input_tokens:2`, `cache_creation_input_tokens:3`; one `content_block_delta` of 80 characters; optional `message_delta` receipt; `message_stop`) through `buildTransformStream` and `buildOnStreamComplete`, and reads the usage row handed to the `saveRequestUsage` persistence callback.

Persisted output count per case (start placeholder `1`; 80 observed characters estimate `20`):

| Case | Native Claude client path (Claude → Claude, passthrough) | OpenAI client path (Claude upstream → OpenAI client, translated) |
|---|---|---|
| 80 characters, no final receipt | `20` (observed-content estimate) | `1` (placeholder persisted) |
| No content, no final receipt | `1` (placeholder persisted) | `1` (placeholder persisted) |
| Explicit final receipt `0` | `0` (authoritative) | `0` (authoritative) |
| Explicit final receipt `5` | `5` (authoritative) | `5` (authoritative) |
| Interrupted snapshot | `20`, with `prompt_tokens:10` and both cache counters | `20`, with `prompt_tokens:10` and both cache counters |

Retained counters on the native path, in every case: `prompt_tokens:15` (input 10 + cache read 2 + cache creation 3), `cached_tokens:2`, `cache_creation_input_tokens:3`.

## Evidence distinction

- The helper-level probe above describes the state machine only (`extractUsage`, `mergeUsage`, `isProvisionalOutput`, `refreshProvisionalOutput`). It never proves what is persisted.
- The runtime table comes from the real transform selection (`buildTransformStream`), the real finalizer (`buildOnStreamComplete`) and the captured persistence callback (`saveRequestUsage`), with `@/lib/usageDb.js` mocked at the module boundary.
- The earlier statement that "the normal completion finalizer logs `state.usage` as-is" holds for the TRANSLATE path only. The Claude → Claude passthrough finalizer refreshes the provisional count from the observed characters before it persists, which is why the two client paths differ on the same frames. The earlier report inferred this gap from a source trace and generalised it to every Claude stream; the runtime table corrects that.

## Disposition

Two discrepancies, both demonstrated at runtime rather than inferred:

1. Native Claude client path: a clean EOF with no observed content and no final receipt persists the `message_start` placeholder (`1`) as the output count, although no output was measured.
2. OpenAI client path: a clean EOF persists the placeholder (`1`) even when 80 characters were observed, so the persisted output undercounts the stream.

Explicit terminal zero and positive final receipts are already authoritative on both paths, and the interrupted snapshot already refreshes the placeholder to the observed estimate. No general usage rewrite is warranted. Bounded severity: the affected turns receive inaccurate output-token usage and token-derived cost/quota totals. Frequency is unknown; no live provider frequency claim is made.

Additional observation, out of scope for #2702 and not asserted in the artifact: on the OpenAI client path, with Anthropic's real output-only `message_delta` (its `usage` carries only `output_tokens`), the persisted row also loses the start input and cache counters — `prompt_tokens:0`, `cached_tokens:0`, `cache_creation_input_tokens:0` — while the output count itself is correct. The same stream with a `message_delta` that repeats the input and cache counters keeps them. That is a separate defect from the placeholder and deserves its own issue rather than a silent widening of this one.

## Follow-up

One follow-up unit, only after the concurrent #2699/#2701 stream-EOF and canonical-usage-units work is understood and serialized: update [`usageTracking.js`](../../../open-sse/utils/usageTracking.js) / [`stream.js`](../../../open-sse/utils/stream.js) finalization so provisional output is replaced by the existing estimate when Claude content was observed, otherwise output is left unknown; keep genuine `message_delta` counts, including zero, authoritative. The native Claude path already applies the estimate at clean EOF, so the change is bounded to the paths that still persist the placeholder — the no-content case on both paths, and the translated clean-EOF case. Cover both with literal regression cases in [`tests/unit/claude-output-placeholder-2702.test.js`](../../../tests/unit/claude-output-placeholder-2702.test.js), which already pins the current behaviour: the two `it.fails` cases become the assertions that must pass, and the passing controls stay. Do not duplicate the existing provisional tracking implementation, do not change canonical units, and do not touch the counter-loss observation above in the same unit. Add the required concise change note alongside the test.

## Commands and results

All commands ran with the isolation described above; each had a 300-second ceiling.

- `pnpm install --frozen-lockfile --prefer-offline` at the repo root and in `tests/` — passed.
- Isolated helper probe shown above — passed; output recorded in the table.
- `npx vitest run unit/claude-output-placeholder-2702.test.js --reporter=verbose` — passed: 6 passed, 2 expected fail. The two `it.fails` cases fail exactly on the placeholder assertion (`expected 1 to be null` for the native no-content case, `expected 1 to be 20` for the translated observed-content case), confirmed by re-running the same file with `it.fails` rewritten to `it`.
- The earlier mock setup from the previous attempt was re-run unchanged in this environment — it executes (5 passed, 1 expected fail); the reported `__vi_import_0__` initialization error is not reproducible with the current dependency set.
- `pnpm run check:docs` — passed: "Documentation integrity checks passed."

Portable source links: [`usageTracking.js`](../../../open-sse/utils/usageTracking.js), [`stream.js`](../../../open-sse/utils/stream.js), [`streamingHandler.js`](../../../open-sse/handlers/chatCore/streamingHandler.js), [`requestDetail.js`](../../../open-sse/handlers/chatCore/requestDetail.js), [`claude-output-placeholder-2702.test.js`](../../../tests/unit/claude-output-placeholder-2702.test.js).
