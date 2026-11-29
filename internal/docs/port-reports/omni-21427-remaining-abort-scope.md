# OmniRoute #21427: remaining abort-scope verification

Status: read-only verification of residuals left after the bounded wait/persistence implementation. Not a full #21427 port. Not a parity claim. No GitHub write, no push, no PR, no CI run.

## Targets and source identity

| Item | Value |
| --- | --- |
| Verification worktree | `/home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-verify-omni--eda2d0b9c04a24a7` |
| Verification branch | `orq/tp5znk/verify-omni-21427-remaining-abort-scope-a1` |
| Local HEAD at start | `e69356476969acd969e167979ca903c82e9bfdde` |
| Frozen bounded implementation (PR2710) | `1b423941a00351f50181cc1caa36cf2659bc5ca6`, not modified, not re-tested |
| Upstream pinned source | `af7b59d871fc3ac6ed2f69c410fe5db644eded0f` (`fix(sse): propagate client abort to token refresh retries and quota-share pre-hook`) |
| Upstream compare head | `ac29c6493b2f2cb8c01f4a0d5cb8c27aee371aa6` (`fix(sse): persist proactive refresh on abort and preserve deadline abort reasons`) |
| Report read | `internal/docs/port-reports/1073-omni-21427-abort-refresh-waits.md` (the file sits at the port-reports root, not in a `1073/` subdirectory) |

Upstream drift, recorded separately from the local result: `git diff --stat af7b59d8 ac29c649` = 5 files, 173 insertions, 78 deletions. Changed: `open-sse/executors/base.ts` (122 lines), `open-sse/handlers/chatCore/streamingResponse.ts` (62), `open-sse/services/tokenRefresh/circuitBreaker.ts` (5), `open-sse/utils/clientAbort.ts` (9), and the client-abort test file (53). Upstream `ac29` adds `isDeadlineAbortReason` (matches `TimeoutError` and `BodyTimeoutError`) and makes `createClientAbortError` keep such reasons instead of rewriting them to a generic abort.

Upstream files `open-sse/services/combo/comboAbortReasons.ts` and `open-sse/services/tokenRefresh/passiveCodex.ts` exist at the `ac29` head and are referenced by the hedge and passive-Codex slices. They do not exist in this worktree.

## Commands and literal results

1. `git status --short --branch` → `## orq/tp5znk/verify-omni-21427-remaining-abort-scope-a1` plus `?? .omc/` (pre-existing untracked directory, not touched).
2. `git cat-file -t af7b59d871fc3ac6ed2f69c410fe5db644eded0f` / `-t ac29c6493b2f2cb8c01f4a0d5cb8c27aee371aa6` / `-t 1b423941a00351f50181cc1caa36cf2659bc5ca6` → `commit` for each.
3. `git diff --stat af7b59d8… ac29c649…` → 5 files, 173 insertions(+), 78 deletions(-) (see drift above).
4. `ls node_modules` in worktree → absent. `node_modules/undici` in the main checkout (read-only inspection) → directory with no `package.json`. No install was run.
5. Offline deadline probe (`scratchpad/probe/deadline-probe.mjs`, run with `env -i`, `HOME`/`DATA_DIR`/`TMPDIR`/`XDG_CACHE_HOME` under `/var/tmp/omni21427-h`, `timeout --kill-after=5 120`, loopback-only server that never responds). Output saved at `/var/tmp/omni21427-h/probe-run1.json`. Literal results:

| Case | Path | Observed at `sendRequest` boundary |
| --- | --- | --- |
| A caller abort, reason `AbortError("caller")` | fetch (`globalFetch`) | `name: AbortError`, `message: caller`, DOMException; `timeoutReason: null` |
| B header connect deadline | fetch | `name: TimeoutError`, `message: fetch connect timeout`; `timeoutReason: TimeoutError` |
| C header connect deadline | transport | `name: TimeoutError`, `message: fetch connect timeout` |
| D caller abort, reason `BodyTimeoutError` | fetch | `name: BodyTimeoutError`, `message: body timed out` (preserved by native fetch) |
| E caller abort, reason `BodyTimeoutError` | transport | `name: AbortError`, `message: Provider request aborted` (collapsed) |
| F `requestAbortError(TimeoutError)` | helper | `name: AbortError`, `message: Provider request aborted` |
| F `requestAbortError(AbortError "a")` | helper | passthrough, `message: a` |

Probe harness limits, all in scratchpad, none in repo:
- `undici`, `socks-proxy-agent` and other missing bare packages were replaced by stub modules via a Node resolve hook, because no readable `node_modules` provides them. No probe path uses a proxy, dispatcher or connector.
- The module-load fetch patch was undone (`globalThis.fetch = nativeFetch`) after importing `sendRequest.js`. Without this, the stub dispatcher made every fetch fail with `agent.dispatch is not a function`; that run was discarded.
- Code under test is the real `open-sse/executors/sendRequest.js` and `createRequestSender`, unmodified.

6. Static reads, not probed: `open-sse/executors/base.js:709-716` (`if (!isConnectTimeout && (error?.name === "AbortError" || signal?.aborted))` → `requestAbortError(signal?.reason)`, `errorKind = "aborted"`); `open-sse/services/tokenRefresh.js:504-506` (`refreshWithRetry` throws `requestAbortError` before the first `refreshFn` when pre-aborted).

7. Producers grep: `AbortSignal.timeout(` is composed with caller signals in `open-sse/handlers/imageGenerationCore.js:148` and `open-sse/handlers/imageProviders/_base.js:62`. `new DOMException(..., "TimeoutError")` aborts exist in `open-sse/executors/websession-utils.js:45` and `open-sse/services/quota/transport.js:130`.

8. Upstream hedge consumer read: `git show ac29c649…:open-sse/handlers/chatCore/streamingResponse.ts` lines 768-774: `isHedgeCancelledSignal(refreshSignal)` → 599 `hedge_cancelled`.

## Residual classification

| Behavior | Status | Evidence |
| --- | --- | --- |
| Caller abort on fetch path keeps caller reason and AbortError | already-present | probe A |
| Connect deadline on fetch path keeps `TimeoutError` and reports `timeoutReason` | already-present | probe B |
| Connect deadline on transport path keeps `TimeoutError` | already-present | probe C |
| `BodyTimeoutError` as abort reason on fetch path is preserved | already-present (natively by fetch) | probe D |
| `BodyTimeoutError` as abort reason on transport path is rewritten to `AbortError` | **confirmed gap** | probe E; `sendRequest.js:117-127` `runTransport` `abortCause` → `requestAbortError` |
| `requestAbortError` rewrites `TimeoutError` and any non-`AbortError` reason | **confirmed gap** (helper behavior) | probe F; `sendRequest.js:19-22` |
| Executor boundary collapses a deadline reason to `AbortError` with `errorKind: "aborted"` | **candidate, static only** | `base.js:713-714`; BaseExecutor runtime path not executed in this unit |
| Live producer of deadline-reason abort reaching executor | **candidate, unverified** | `imageGenerationCore.js:148` and `_base.js:62` compose `AbortSignal.timeout` with caller signal; whether that timeout reason reaches `requestAbortError` at runtime was not probed |
| Upstream `createClientAbortError` deadline preservation | upstream-only as a function; local behavior is the collapse above | `ac29` `clientAbort.ts` diff |
| Pre-abort guard before first `refreshFn` (`circuitBreaker.ts` upstream microtask check) | already-present (behavior) | `tokenRefresh.js:506` static; upstream microtask form not needed locally |
| Hedge sibling cancel (`isHedgeCancelledSignal`, 599 `hedge_cancelled`) | **unresolved** (no local hedge dispatch or `comboAbortReasons` module found) | `grep -rn -i hedge open-sse src` returns no hedge concept; `combo.js:1761` is a sequential attempt with `Combo timeout` `AbortError`; `combo.js:2246` `drainCancelledPanelCalls` is panel drain, not a hedge sibling. No port candidate identified. |
| Passive Codex refresh gate (`OMNIROUTE_TOKEN_REFRESH_PASSIVE_PROVIDERS`) | **unresolved** (no local gate or `passiveCodex` module found) | `grep -rn 'OMNIROUTE_TOKEN_REFRESH\|TOKEN_REFRESH_PASSIVE' open-sse src` empty; `grep -rln -i passive open-sse/services open-sse/handlers open-sse/executors` hits only `combo.js` and `comboRoutingPolicy.js` (recovery-score comments) |
| Detached refresh and persistence (`providerCredentials.js`, detached `chatCore.js` fallback) | already-present, carried from report1073 | not re-verified in this unit |
| authGemini / Antigravity claims in report1073 | carried from report1073, not re-verified | out of this unit's probe scope |
| review2633 image/media claims in report1073 | carried from report1073, not re-verified | out of this unit's probe scope |

## What this unit does and does not conclude

- Conclusion: the `BodyTimeoutError` / deadline-reason residual is real at the local helper level (`requestAbortError`) and on the transport path of `sendRequest`. It is not triggered on the fetch path, which passes the native reason through. The executor-level effect (`base.js:713-714`) is not runtime-verified here.
- Not concluded: that any current local caller aborts with a `BodyTimeoutError` reason. No such producer was found. `TimeoutError` producers do exist (composed `AbortSignal.timeout` in image paths). Whether those reach the collapsing branch at runtime is open.
- Hedge and passive-Codex slices remain **unresolved**, not NA. Missing modules alone do not decide that; the absence was checked against combo, sequential attempt and refresh-gate code, and no port candidate was identified.
- Protected policies unchanged: proactive-persist policy in `base.js` comments, PR2710 frozen head, `providerCredentials.js`, `tests/__baseline__/known-fails.txt`, and all files under `src/**`, `open-sse/**`, `tests/**`, `scripts/**`, `website/**` (no edits in this unit).

## Next step needed to close the gaps

1. Runtime-probe `BaseExecutor.execute` with a caller signal aborted by `AbortSignal.timeout` (`TimeoutError` reason) on a transport and a fetch path, in a stubbed-deps harness, to see the `errorKind` and final `name`.
2. Decide the fix owner before any change: `requestAbortError` must keep `TimeoutError` / `BodyTimeoutError` (matching upstream `isDeadlineAbortReason`) in both `sendRequest.js` and `base.js`. No change made here; needs coordination because it changes signatures and error classification.
3. Hedge: identify whether any local combo path issues a hedge-sibling cancel. If none, record hedge as not ported and out of #21427 scope with that reason.
4. Passive Codex: identify whether local Codex proactive refresh is ever gated off by a passive mode. If not, record as not applicable only after that check, not from the file absence.
