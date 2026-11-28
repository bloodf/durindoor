# #2720 and #2716 stream boundary comparison

## Recommendation and limits

Preserve both changes. Integrate the #2716 observer refactor as its own bounded change, then implement and verify the pre-response account boundary specified by #2720. #2716 does not establish #2720 coverage. It changes how already flowing client frames are decoded and observed, not when an account attempt becomes a returned success response.

This is a source comparison and integration recommendation, not approval, a merge instruction, or full CI evidence. The review lane retains the sole train lock. No branch, HEAD, PR, product source, test, dependency, credential, or production state was changed by this comparison.

## Frozen inputs

| Input | Exact source inspected |
| --- | --- |
| Current integration and this checkout | `e5cba56aec144291da97ce7dc9cb3839ef12a30f` |
| Public Mac #2716, stacked on #2705 | `0ac700cc869ef7f5d756bcae52da79783ac77adb`, local commit object; immediate parent `9c17c8323a8fb81c65a498590d4583aa9ee5e743` |
| Lane #2720 handler reproduction | `a2aba85477bd2186f850cb416b28cf38041584e4`, already an ancestor of this checkout; tracked reproduction and test inspected |
| Pre-freeze 9router #576 | Base `b7d85ae4636efbb33ddbb610092a789ff188050d`, head `9a2226ed64d911a4755ae02ba3ed7ef8b7e714a4` |

The Mac commit is not an ancestor of current integration. Its immediate-parent diff changes nine files, including `streamHandler.js`, `sseFrames.js`, the empty-terminal guard, terminal tracker, timeline adapters, and `tests/unit/s2302.test.js`. The four boundary files `streamHandler.js`, `streamingHandler.js`, `emptyStreamTerminal.js`, and `streamTerminal.js` are identical between current integration and the Mac commit's immediate parent. This narrows the comparison without asserting that the whole #2705 stack is present or safe to omit.

Local `git show` of the frozen upstream SHA triggered a missing-object lookup and failed with `fatal: remote error: upload-pack: not our ref 9a2226ed64d911a4755ae02ba3ed7ef8b7e714a4`. The exact SHA was subsequently read through the GitHub connector. The exact base-to-head comparison reports nine commits and eight changed files. Both pinned versions of the upstream core, streaming handler, and account-fallback module were read. No newer upstream head was queried.

The upstream head's own first-parent diff deletes `.sisyphus/evidence` patch text. Those deleted embedded patches are not the executable feature diff. Use the pinned base-to-head comparison and pinned source, consistent with [9router-provider-dispositions-1-1999-nov27.md:123-128](9router-provider-dispositions-1-1999-nov27.md).

## Current call graph and commit boundary

Line numbers below refer to current integration unless an exact different SHA is stated. Links name tracked files and display line numbers explicitly, without Markdown line anchors.

1. Public `handleChat` enters the single-model account path. Account dispatch calls `handleChatCore` through the existing retry wrapper at [dispatch.js:254](../../../src/sse/handlers/chat/singleModel/dispatch.js). The repaired reproduction imports that public handler at [bugs-ttft-account-failover.test.js:21](../../../tests/translator/bugs-ttft-account-failover.test.js), with real selection, translation, and private SQLite state.
2. The streaming branch calls `handleStreamingResponse` at [chatCore.js:2144-2148](../../../open-sse/handlers/chatCore.js). That handler builds the translation or passthrough transform, empty-terminal guard, and terminal tracker at [streamingHandler.js:215-242](../../../open-sse/handlers/chatCore/streamingHandler.js). It connects the pipeline at lines 267-270 and returns `{ success: true, response: new Response(...) }` at lines 291-295. It does not await a first-byte verdict.
3. The physical pipeline is raw provider body, activity/watchdog tap, translation or passthrough transform, optional empty-terminal guard, then disconnect-aware client stream. See [streamHandler.js:404-445](../../../open-sse/utils/streamHandler.js). Raw-byte activity and client-format terminal evidence have different owners.
4. Account post-processing sees `result.success` at [postProcess.js:99](../../../src/sse/handlers/chat/singleModel/postProcess.js), then `handleSuccess` holds the client-format stream with `holdForEarlyEof` at lines 45-60. That hold calls `peekStreamForContent` at lines 31-42. Only `empty` or `error`, excluding request-scoped failures, marks the hold as failed. A peek timeout returns the replaying response as success. Early EOF can select one sibling, with the original held response retained as a fallback.
5. A failure result instead reaches abort, partial-output, pin, local-admission, and provider-failure checks before `markAccountUnavailable` at [postProcess.js:104-175](../../../src/sse/handlers/chat/singleModel/postProcess.js). A TTFT failure that should rotate accounts must arrive here before returning the successful stream. An error frame generated later by the client stream cannot retroactively re-enter this account decision.

There are two distinct meanings of commitment. Returning the response ends the account loop's opportunity to select B, even if the HTTP adapter has not physically flushed headers. Successful quota/accounting settlement is a separate decision. Current [chatCore.js:2014-2020](../../../open-sse/handlers/chatCore.js) settles success through its completion callback. Do not move that callback to first raw byte merely because upstream #576 does so.

## #2716 decode-once processing

At `0ac700cc`, [sseFrames.js:172-227](../../../open-sse/utils/sseFrames.js) introduces a `WeakMap` keyed by emitted byte-array identity, `encodeObservedSseFrames`, and `createSseFrameDispatcher`. A dispatcher incrementally decodes bytes, assembles frames with preserved wire text, parses JSON, and distributes the same observation to synchronous consumers. It supports legacy independent data lines after multiline parsing fails.

At that SHA, [emptyStreamTerminal.js:29-120](../../../open-sse/utils/emptyStreamTerminal.js) becomes the decoder for guarded output. It retains parsed observations alongside held terminal text. Encoded forwarded frames carry their observations through the `WeakMap`. The downstream dispatcher can reuse them rather than decoding and parsing them again. Unguarded chunks use the downstream dispatcher normally. This is shared observation within these stages, not proof of one decoder across translators, content peeks, and the entire request.

At `0ac700cc`, [streamHandler.js:155-190](../../../open-sse/utils/streamHandler.js) feeds those batches to `observeParsedClientFrame` and the timeline byte callback, while still enqueuing bytes. EOF flushes observations before deciding whether recovery is needed at lines 249-263. Network-close handling flushes the unterminated final frame before synthesizing recovery at lines 304-314. `terminalEmitted` prevents duplicate synthesized terminals. These are behavior-sensitive hunks despite the performance title.

At that SHA, [streamTerminal.js:376-479](../../../open-sse/utils/streamTerminal.js) accepts parsed observations while retaining the string entry point. A finish reason remains distinct from the final client terminal. [timelineFrameObserver.js:5-34](https://github.com/bloodf/durindoor/blob/0ac700cc869ef7f5d756bcae52da79783ac77adb/open-sse/handlers/chatCore/timelineFrameObserver.js) consumes shared text for legacy line and NDJSON views and shared frames for SSE views. [proxyTimeline.js:40-49](../../../open-sse/handlers/chatCore/proxyTimeline.js) accepts batches on bytes, end, and abort.

One integration detail needs explicit review: current [streamingHandler.js:250-258](../../../open-sse/handlers/chatCore/streamingHandler.js) wraps `onClientEnd` and `onClientAbort` in zero-argument functions. #2716 changes the timeline adapter to accept a trailing batch but does not change these wrappers. A batch supplied by `streamHandler` is discarded here. The new adapter's standalone fallback decoder does not necessarily contain the unfinished frame from preceding shared batches. Preserve the trailing batch through both wrappers and test an actual traced handler, not only direct utility composition. This is a source-identified risk, not an executed failure in this comparison.

## #576 precommit reader and replay

At the frozen upstream head, [upstream chatCore.js:239-284](https://github.com/decolua/9router/blob/9a2226ed64d911a4755ae02ba3ed7ef8b7e714a4/open-sse/handlers/chatCore.js) subtracts elapsed request time from the configured TTFT budget. Expired budget or a timed-out first read yields `408` and `ttft_timeout` before calling its streaming handler. It also records a shared request-detail ID and timeout outcome. At lines 287-321, `raceTtftDeadline` acquires the raw provider reader and reconstructs a response that replays its first read before continuing with that same reader.

The helper's implementation races the first read, not a parsed token. An empty chunk or `done: true` resolves that read too. Its catch maps read failure to timeout. Its timer aborts the controller, but it has no explicit settled guard, no reader-lock release, no explicit cancellation of the losing reader in the timeout branch, and no direct client-abort listener in the race. A late first-read resolution can still build a replay stream after the promise already resolved as timed out. These source facts require adaptation rather than a literal transplant.

The frozen [upstream streamingHandler.js:42-65](https://github.com/decolua/9router/blob/9a2226ed64d911a4755ae02ba3ed7ef8b7e714a4/open-sse/handlers/chatCore/streamingHandler.js) defers `onRequestSuccess` to the first transformed wrapper chunk. Its [accountFallback.js:21-28](https://github.com/decolua/9router/blob/9a2226ed64d911a4755ae02ba3ed7ef8b7e714a4/open-sse/services/accountFallback.js) adds `ttft_timeout` classification and a configurable cooldown with a 15000 ms default. The complete range also wires stored settings through the caller and auth service and changes UI and local DB settings. Those broader settings and UI changes are outside the minimal stream-boundary integration proposed here.

## Conflicting hunks and ownership

| Boundary | Concrete overlap or conflict | Required resolution |
| --- | --- | --- |
| `streamHandler.js` imports, forwarding, EOF, and catch | #2716 replaces the terminal text decoder with a dispatcher and carries trailing batches through recovery. #2720 is a reproduction, not an implementation patch against these hunks. | Preserve all #2716 forwarding and final-frame logic. Any later TTFT patch touching these regions must retain them. There is no demonstrated textual conflict between the reproduction and Mac patch. |
| Raw body ownership | A new precommit reader and `providerResponse.body.pipeThrough(...)` cannot independently consume the original locked body. | One raw reader owns the precommit phase. On success it supplies a replay wrapper to the existing pipe. Never acquire a second reader on the original body. |
| Buffered output ownership | Existing early-EOF peek already reads the translated client stream. Its timeout can leave a read in flight. | Keep its replay contract. [streamContentPeek.js:117-162](../../../open-sse/utils/streamContentPeek.js) drains buffered chunks, then the pending read, then live reads. A replacement must preserve that ordering and exact bytes. |
| Decoded observation reuse | #2716 caches by byte-array identity. Copying or re-encoding cached guard output loses cache reuse; replaying parsed observations alongside normal downstream observation can double-count. | Replay original byte arrays. Let the downstream dispatcher observe each emitted chunk once. A precommit raw read must not emit client timeline events. |
| Terminal and success decisions | Upstream first-byte success differs from current coherent-terminal accounting. Empty-stream recovery can synthesize client bytes after upstream failure. | Keep accounting and retry classification separate from observer processing. Never treat synthetic recovery, keepalives, or observation as successful provider generation. |

The current first-byte watchdog is already present at [streamHandler.js:363-401](../../../open-sse/utils/streamHandler.js). Nonempty raw chunks disarm it at line 420, while inter-chunk stall detection continues. EOF clears both watchdogs and arms client-drain protection at line 424. Complete, error, disconnect, and abort clear all three timers at lines 395-398. #2716 leaves that raw watchdog stage intact, shifted to lines 391-452 at its SHA.

The disconnect stream owns the transformed reader, not the raw reader. Current catch cancels it at [streamHandler.js:251](../../../open-sse/utils/streamHandler.js), and client cancellation does so at lines 294-298. Existing code does not explicitly release that reader lock. Adding a precommit raw reader creates an additional cleanup obligation. It must settle once, clear its own timer and abort listener, consume or suppress the losing read rejection, cancel upstream without awaiting an unresponsive cancellation indefinitely, and release ownership after pending reads settle. Abort upstream before releasing account capacity, consistent with [streamHandler.js:66-79](../../../open-sse/utils/streamHandler.js).

The existing content peek clears its deadline and grace timers in [streamContentPeek.js:315-317](../../../open-sse/utils/streamContentPeek.js). It deliberately transfers an outstanding read to replay on timeout at lines 270-279. Turning a peek timeout into an account failure requires disposing of that replay and its pending read instead of returning it to the client. Merely lengthening the early-EOF hold leaves timeout classification, synthesized error handling, and cooldown semantics unresolved.

## Minimal integration ordering

1. Retain the repaired #2720 reproduction and protected first-byte watchdog test. Review #2716 with its #2705 stack prerequisite resolved by the train owner. Integrate its shared dispatcher, guard, tracker, and timeline adapters together. Include forwarding of trailing batches through the actual handler callbacks.
2. Add one explicit pre-response gate before `handleStreamingResponse` is called. Keep it inside the account attempt so a classified TTFT timeout returns an ordinary failure result to `processAttemptResult`. Use one deadline with a defined start point. Do not silently equate upstream request-start TTFT with the current pipe's post-header first-byte timeout.
3. Make that gate own the raw reader until success, timeout, EOF, read error, or client abort. Ignore zero-length chunks for first-byte success. Replay every consumed original byte array before unread bytes, without decoding or emitting timeline observations. Transfer reader ownership once to the existing pipeline. Classify EOF, transport error, client abort, and TTFT separately. After handoff, the current stall, drain, translation, terminal guard, and disconnect stages retain ownership.
4. Route only a genuine precommit timeout to the selected cooldown and sibling fallback policy. Preserve pinned connections, partial-output protection, request-scoped refusals, abort handling, quota release, and attempt accounting. Do not reset a full TTFT budget on replay or leave competing precommit and post-handoff first-byte deadlines. Stop retrying once client output is exposed. Keep the existing content hold for its distinct early-EOF purpose.
5. Run combined offline regressions on the resulting exact head in the review lane's private environment. Change the desired #2720 `it.fails` row to a normal passing assertion only with the implementation and observed behavior. A patch applying cleanly is not compatibility evidence.

## Required combined regressions

| Test group | Required observable assertions |
| --- | --- |
| Public two-account boundary | Silent A remains pending at 49 ms for a 50 ms deadline, then A aborts exactly once, B is selected once, and only B's content and terminal reach the caller. Check actual cooldown state, reservation release, and attempts. Exercise exhausted and pinned accounts too. |
| Replay and no retry after output | Preserve split UTF-8, CRLF boundaries, multiline data, original chunk bytes, and an in-flight first read. One content byte followed by silence never rotates accounts. Include zero-length chunks, zero-byte EOF, read rejection, deadline races, and delayed resolution after timeout. |
| Cleanup | Client abort during the pending gate produces no B attempt and no provider cooldown. EOF, timeout, read failure, cancellation after handoff, and a client that stops reading leave no late abort, duplicate finalization, or unhandled rejection. Check raw reader ownership and cancellation separately from the client-format reader. |
| Terminals and observers | Across OpenAI, Claude, and Responses, preserve terminal semantics, finish-reason versus final-marker behavior, empty-success replacement, malformed streams, and synthesized recovery exactly once. An unterminated final terminal must be observed before recovery. A throwing observer must not drop bytes. |
| Decode-once through the real handler | Preserve #2716 decode and JSON-parse counts, shared observation identity, SSE-line and NDJSON compatibility, and byte output. Exercise traced handler end and abort wrappers with a trailing batch. Content peeks and replay must neither duplicate timeline events nor discard terminal observations. |

Existing focused starting points are [bugs-ttft-account-failover.test.js:110-197](../../../tests/translator/bugs-ttft-account-failover.test.js), [stream-first-chunk-timeout.test.js:1](../../../tests/unit/stream-first-chunk-timeout.test.js), and Mac `0ac700cc` [s2302.test.js:26-231](https://github.com/bloodf/durindoor/blob/0ac700cc869ef7f5d756bcae52da79783ac77adb/tests/unit/s2302.test.js). They are not a substitute for the combined handler cases above.

## Evidence actually executed

No regression test was executed in this comparison. No dependencies were installed. The repaired reproduction's tracked report records an earlier isolated execution at [reproduce-9r-576-two-account-precommit.md:9-34](reproduce-9r-576-two-account-precommit.md). It reports two files passed, eight passing tests, and one expected failure. Its explicit observed case returns A's HTTP 200 at 10 ms, emits a stream error and `[DONE]` at 50 ms, aborts A, and never attempts B. The desired pending-at-49-ms assertion remains `it.fails`. That earlier report does not establish timeout cooldown state or compatibility with #2716.

The comparison inspected #2716 test source, including decode counts, empty-stream replacement, observer fail-open behavior, and trailing-terminal cases. Those are proposed or existing assertions at the frozen Mac SHA, not test passes witnessed here. The current checkout does not contain that new `s2302.test.js` file.

Documentation validation uses the requested isolated command below. The wrapper has a 295-second ceiling and invokes a credential-stripped private environment. It does not run application regressions or confer full CI approval.

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'umask 077
p=$(mktemp -d /var/tmp/dd-stream-boundary.XXXXXXXX) || exit 1
trap '\''rm -rf -- "$p"'\'' EXIT
mkdir -p "$p/home" "$p/data" "$p/tmp" "$p/cache" || exit 1
env -i PATH="$PATH" HOME="$p/home" DATA_DIR="$p/data" TMPDIR="$p/tmp" XDG_CACHE_HOME="$p/cache" LANG=C.UTF-8 CI=true timeout 300 node scripts/check-docs.mjs'
```

Validation result: the post-write invocation exited 0 with `Documentation integrity checks passed.` A read-only status check showed only this new report, and HEAD remained `e5cba56aec144291da97ce7dc9cb3839ef12a30f`. No application regression or full CI result is claimed.
