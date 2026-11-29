# Verification: decolua/9router #576 pre-response TTFT fallback

Date: 2026-11-27. Scope: read-only offline verification. No implementation, no tracked tests, no issues or PRs, no frozen-head changes.

## Pins

- Local branch `orq/tp5znk/verify-9r-576-precommit-ttft-a1`, HEAD at start `de463e2da47b46311f5a4ad439ba3cf09e025bfc`.
- Upstream #576 head `9a2226ed64d911a4755ae02ba3ed7ef8b7e714a4`, base `b7d85ae4636efbb33ddbb610092a789ff188050d`. Diff evidence reused from [census correction §4.1](9router-provider-dispositions-1-1999-nov27.md) and not re-fetched. That diff adds a `raceTtftDeadline` first-read race in `chatCore.js`, a `408`/`ttft_timeout` result before the streaming response is returned, `ttftTimeoutMs`/`ttftCooldownMs` settings, and cooldown classification in `accountFallback.js`.

## Preserved prior dispositions (not reopened)

- [1072-close-v1-port-2.md:8](1072-close-v1-port-2.md): out of scope, because it adds new configurable settings and a new fallback feature.
- [1072-close-a-port-2.md:16](1072-close-a-port-2.md): remaining. Pre-response fallback is absent, and a safe design must own and cancel the reader before exposure.
- [1072-nov22-deferred-39.md:9](1072-nov22-deferred-39.md): split.
- [1072-close-verify-1.md:23](1072-close-verify-1.md): deferred.
- Census correction §4.1: needs integration verification. This report addresses that item only.

The probe below does not turn the policy difference into a defect. It only establishes runtime behavior.

## Source boundary (read, not modified)

- [streamingHandler.js:267](../../../open-sse/handlers/chatCore/streamingHandler.js) calls `pipeWithDisconnect`. The TTFT timer is armed when the pipe is built.
- [streamingHandler.js:291-294](../../../open-sse/handlers/chatCore/streamingHandler.js) returns `{ success: true, response }` synchronously. It does not wait for the first upstream byte.
- [chatCore.js:2147](../../../open-sse/handlers/chatCore.js) returns that result directly from the streaming branch. In the paths read, the account-fallback decision (`checkFallbackError`, around [chatCore.js:1903](../../../open-sse/handlers/chatCore.js)) runs only on non-OK provider responses, before streaming is handed over.
- [streamHandler.js:329](../../../open-sse/utils/streamHandler.js) `pipeWithDisconnect` arms a first-byte deadline (`ttftTimeoutMs`, default `STREAM_FIRST_CHUNK_TIMEOUT_MS`). The first nonempty upstream byte disarms it. This is the existing watchdog and is not generic timeout absence.

## Runtime probe 1: exported `pipeWithDisconnect`

Private probe, not tracked: `/srv/work/tmp/claude-1000/-home-cortexos--local-share-t3-cortexos-worktrees-durindoor-sync-orq-tp5znk-verify-9r-57-4a44da9f5dabf9ea/5c94b8d7-a326-4c6d-9048-279b1aebcb80/scratchpad/probe/ttft-probe.mjs`

Command:

```sh
env -i PATH="$PATH" HOME=/var/tmp/probe-home TMPDIR=/var/tmp/probe-tmp timeout 120 node ttft-probe.mjs <worktree>
```

Node v24.22.2. No install, no network, no credentials. The probe ran the real exported function with TTFT = 50 ms and stall = 60000 ms. The controller was a logging mock. On abort the mock errored the upstream source, mirroring a fetch signal abort.

| Case | Observed (literal) | Reading |
| --- | --- | --- |
| 1. Header-only upstream, no bytes | Log empty at return. At about 50 ms: `error:stream ttft timeout (50ms)`, `abort`, `error:upstream fetch aborted`. Client read: `{"done":true}`. | Pipe returns before the TTFT deadline. The TTFT error fires after exposure. No second account is tried inside this function. |
| 2. Caller cancels before TTFT | `disconnect:client gone` only, nothing after 90 ms | Caller-abort path clears timers. No TTFT error and no cooldown signal from this layer. |
| 3. Upstream EOF, zero bytes | Client `{"done":true}`, log `complete` | Zero-byte EOF completes as success at this layer. Observation only; the empty-stream guard is elsewhere. |
| 4. One byte, then silence 90 ms (TTFT 50 ms) | Frame `data: x\n\n`, no TTFT error | First byte disarms TTFT, as designed. The 60 s stall window was not exercised. |

The timing flag `case1_returnedImmediately` read `false`. That is a probe threshold artifact (`<10 ms`, including first-call debug output), not a finding. The structural evidence is the empty log at return and the `getReader` check passing.

## Findings

**G1 (present, not a confirmed defect): pre-response stall is not rotated.** For account A with headers and no body, the gateway returns a success response to the client before the first byte. After TTFT, the client gets an in-stream error. No alternate account is attempted for that request.

- Command: the probe command above, case 1.
- Expected under the #576 contract: account rotation before client exposure.
- Actual: `{"done":true}` after `error:stream ttft timeout (50ms)`, with no retry.
- Classification: the behavior is present as recorded. The scope disposition stays with the prior out-of-scope and remaining records above. Changing it requires an owner decision on a new fallback feature and its settings. Not a bug on this evidence alone.

## Protected controls

- Existing first-byte watchdog, shown by cases 2 and 4. Unchanged. No edits were made.
- [stream-first-chunk-timeout.test.js](../../../tests/unit/stream-first-chunk-timeout.test.js) is the existing protected test. It was not run in this worktree because `tests/node_modules` is absent and installing was out of scope.
- Intentional prior non-ports (above) are preserved.

## Unverified (not claimed as verified or as gaps)

- Two-account end-to-end through `chatCore`: exactly one client response, account B's first frame intact, account A canceled, and correct cooldown only. Not run. `streamingHandler.js` imports `@/lib/...` aliases and DB modules, and `chatCore` requires the full provider stack. A faithful probe needs the test harness and its dependencies, which this worktree does not have.
- Stall after output with the 60 s window, EOF after output, and timeout after output at the `chatCore` level. Not run at that level.
- Cooldown classification for a pre-response TTFT error. Not reached without the `chatCore` harness.
- Current ownership: the cited ledgers record no owner for #576. Affected files are listed above. The auth lane is not confirmed to own `accountFallback.js` in this unit.

## Scope limits

Offline source and probe evidence for #576 only. No global parity claim. No live provider, gateway, credential, or service was used. Environment was `env -i` with private HOME, DATA_DIR and TMPDIR under `/var/tmp`, a 120 s ceiling, and one worker.
