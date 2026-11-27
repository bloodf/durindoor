# OmniRoute #19723 retry, abort and provider-scope parity

Read-only exact-source parity pass. No source, test, script, website or frozen-head change was made. No issues, PRs, live provider calls, installs, merges or generated files.

## Identity and drift

| Field | Value |
| --- | --- |
| Source | cheaper-inference/OmniRoute [#19723](https://github.com/cheaper-inference/OmniRoute/pull/19723), `fix: executors: 5 fixes`, open |
| Source head (resolved now with `gh api`) | `df8c91dd298e0b51661ca629be718311b9c1f488` |
| Source head (observed by the order) | `df8c91dd298e` — matches the resolved full SHA, no drift |
| Source base | `c71f0065a7efe9230ec23b96a12253b050c4d7ad` |
| Source branch | `pr/fix/or9r-bundle-b-open-sse-executors` |
| Source patch | 17 files, +856/-4 (4 changelog fragments, 4 source files under `open-sse/executors/`, 9 tests) |
| Target | worktree `orq-tp5znk-omni-19723-r-0e385f80597f0ad1`, branch `orq/tp5znk/omni-19723-retry-abort-scope-a1`, HEAD `4224bab44f96f7d2b8e11655987a256f39857cb1`, clean |

**Drift recorded separately.** The earlier census and pending-PR inventories record `4f71d4929d61` for #19723 ([2026-11-25-pending-open-prs.md:1021](2026-11-25-pending-open-prs.md), [2026-11-24-upstream-census.md:1945](2026-11-24-upstream-census.md)). The census of 2026-11-27 ([2026-11-27-provider-incremental-census.md:60](2026-11-27-provider-incremental-census.md)) already marks it `changed head` at `df8c91dd298e`. This pass uses only `df8c91dd298e0b51661ca629be718311b9c1f488`. Dispositions from the `4f71d4929d61` inventory are not carried forward.

**Target note.** The target is this worktree's HEAD, not a fetched `origin/main`. The `open-sse/` executors are `.js` files in the target and `.ts` in the source (the repo's `.js` port convention). Line numbers below refer to the files as named.

## Prior dispositions reused

- Bedrock system fold was already ported under `#19723` earlier: [open-prs-nov25-26-port-1.md:10](open-prs-nov25-26-port-1.md) ("ported in this change"), and the target test `tests/unit/portor-19723-bedrock-system-fold.test.js` exists.
- #21427 (token-refresh abort propagation) is owned by the refresh lane: [1073-omni-21427-abort-refresh-waits.md](1073-omni-21427-abort-refresh-waits.md) and [1072-1073-nov27-post-2686-provider-refresh.md:145](1072-1073-nov27-post-2686-provider-refresh.md). #19723 does not touch `tokenRefresh`, so no overlap is ported here.
- The census routes #19723 to the xKiro and refresh owners ([2026-11-27-provider-incremental-census.md:60](2026-11-27-provider-incremental-census.md), [:87](2026-11-27-provider-incremental-census.md)). This pass follows that route and does not start a new unit for xKiro or refresh.
- #5251 (propagate request cancellation through upstream requests) is recorded as already present in [1072-nov22-verify-9e07.md:13](1072-nov22-verify-9e07.md).

## Dispositions

Candidate means not yet ported in the target. "Already present" means the target already has the behavior, so no port.

### D1. Bedrock system fold for no-system models — already present

- Source: `open-sse/executors/bedrock.ts:521-547` (pattern list at `:521`, `foldSystemIntoFirstUserTurn` at `:529`, `placeSystemBlocks` at `:537`), call at `:638`.
- Target: `open-sse/executors/bedrock.js:140-164` (`NO_SYSTEM_MODEL_PATTERNS`, `placeSystemBlocks`), call at `:308`.
- Behavior: the same four model families (Titan text, Cohere command text, Mistral 7B instruct, Mixtral 8x7B instruct) fold system text into the first user turn, and every other model keeps `payload.system`. Regex patterns match the source.
- Evidence: `tests/unit/portor-19723-bedrock-system-fold.test.js` (prior port).
- Disposition: already present. No port.

### D2. 429 and WAF same-URL retry waits: abort and body release — already present

- Source: `open-sse/executors/base.ts:343` (`waitBeforeRetry`), call sites `:1879` (WAF) and `:1910` (429).
- Target: `open-sse/executors/base.js:83-97` (`waitForRetryDelay`, abort-aware, clears timer and listener). The 429 and transport retries share `tryRetry` at `:398-455`: `cancelDiscardedResponse(response)` at `:452`, then `await waitForRetryDelay(waitMs, signal)` at `:453`. The AgentRouter WAF retry at `:643-656` calls `cancelDiscardedResponse(response)` at `:653` and then `waitForRetryDelay(...)` at `:654`.
- Release helper: `open-sse/executors/sendRequest.js:62-68` (`cancelDiscardedResponse`).
- Behavior: the wait rejects on client abort, and the discarded body is cancelled before the wait. The source's new `waitBeforeRetry` duplicates the target's `waitForRetryDelay` and `cancelDiscardedResponse`.
- Existing evidence: the 429 non-stream `ThrottlingException` test at `tests/unit/review-x-executor-send-2.test.js:306-314`.
- Disposition: already present. No port. The source's `base.ts` change is a re-implementation of an existing primitive and must not be copied.

### D3. Field-downgrade learned table (provider and model, one hour, memory only) — candidate gap

- Source: `open-sse/executors/base/fieldDowngradeRecovery.ts:158` (`LEARNED_TTL_MS`), `:165` (`getLearnedStrippedFields`), `:181` (`learnStrippedFields`), `:216-222` (`applyFieldDowngradeRecovery` records only on `response.ok`). Read before the first send: `base.ts:932`, with the forced-tier exemption at `:929` and `:933`.
- Target: the strip is per execute only. `open-sse/executors/base.js:332` (`const strippedFields = new Set()`), `:512-515` (re-strip on each URL iteration), `:571-606` (the 400/422 round loop; `strippedFields.add(field)` at `:589`; cancel and resend at `:601-602`). Nothing reads or writes a learned table. A search of `open-sse` and `src` for `learnedFields`, `LEARNED_TTL`, and `getLearnedStrippedFields` returns no matches.
- Candidate call path: a read at the top of `execute`, before the URL loop at `:457`, seeding `strippedFields`. A write after the round loop when the final response is ok and fields were dropped in that execute.
- Constraints for any port: keep `this.config?.quirks?.allowFieldStripping !== false` (`:571`), keep the Azure and OpenAI token-limit exemption (`:581`), and keep the `claudeFast` skip. Do not learn `service_tier` from a protected or forced tier (source `base.ts:929` and `:933`).
- Disposition: candidate gap. Not ported.

### D4. Reapply stripped fields after Claude thinking injection — not applicable in target

- Source: `base.ts:1529` (`reapplyStrippedFields` after a header-driven thinking injection), introduced by the `x-omniroute-thinking` path.
- Target: no such header-driven injection. A search of `open-sse` and `src` for `x-omniroute-thinking` returns no matches. Thinking is set in `open-sse/executors/default.js:463-464`, inside `applyRequestDefaults`, which runs during `transformRequest` at `base.js:466-468`, before the strip loop at `:512-515`. Nothing mutates `requestBody` between `:512` and the send except the `max_tokens` rename at `:540-546`, which does not touch a stripped field.
- Disposition: not applicable. Would only become relevant if D3 is ported together with a post-strip injection point.

### D5. Kiro AWS EventStream exception inside HTTP 200 — candidate gap

- Source: `open-sse/executors/kiro.ts:202` (`kiroExceptionStatus`), `:726` (`failStream`: error chunk with mapped `status_code`, `finishEmitted`, `[DONE]`, `terminate`), `:801` (exception frame before the start chunk, `kiro_stream_exception`).
- Target: `open-sse/executors/kiro.js:918-924` emits one error chunk on `messageType === "exception"`, with message "Kiro upstream stream failed" and type `provider_error`. It has no `status_code`, uses no mapped status, and `continue`s the parse loop instead of terminating. There is no `kiro_stream_exception` code.
- Gap: (a) status mapping (429/401/403/400/404/409, unknown 502), so failover can classify it; (b) terminate after the error, so a later frame cannot make a normal stop. Not verified here: whether the target readiness gate treats an error-only first frame as a failover signal. That must be checked by the Kiro owner before porting.
- Disposition: candidate gap. Not ported.

### D6. Kiro stop reason mapping (`MAX_TOKENS`, `MODEL_CONTEXT_WINDOW_EXCEEDED`, `CONTENT_FILTERED`, `GUARDRAIL_INTERVENED`, nested `metadataEvent`) — candidate gap

- Source: `kiro.ts:179` (`KIRO_STOP_REASON_FINISH`), `:193` (`readKiroStopReason`, uppercase, nested `metadataEvent` or `messageStopEvent`), `:1105` (read on those events), `:228` (finish_reason from the map, with `tool_calls` fallback).
- Target: `open-sse/executors/kiro.js:46` (`KIRO_TRUNCATION_STOP_REASONS` = lowercase `model_context_window_exceeded`, `max_tokens`), `:1173` (`stopReason` read only from `messageStopEvent`, not uppercased, no `metadataEvent` nesting), `:1269` and `:1335` (`length` only for that set, otherwise `stop`). No `content_filter` mapping exists.
- Casing: the source uppercases and the target compares lowercase. The target's existing test `tests/unit/kiro-credit-usage.test.js:225` uses lowercase. Which casing live Kiro sends is not established in this pass (no live calls allowed). Any port must check casing before mapping.
- Disposition: candidate gap, casing unverified. Not ported.

### D7. Kiro MALFORMED stop reason becomes an error — candidate gap

- Source: `kiro.ts:1276` (`state.stopReason?.startsWith("MALFORMED")` fails the stream with 502 `kiro_malformed_stop`).
- Target: no MALFORMED handling. A search of `open-sse/executors/kiro.js` for `MALFORMED` or `malformed` finds only unrelated `malformed tool_call wrapper` and `malformed data` lines (`:171`, `:612`, `:638`, `:1043`, `:1048`).
- Disposition: candidate gap. Not ported. Depends on D6 casing evidence.

### D8. Kiro stream cut before stop event — already present for failing; status mapping candidate; relaxation not endorsed

- Source: `kiro.ts:188` (`kiroStreamCutShort`: a stream is complete if a trailing accounting frame arrived, even with no stop event), `:1286` (fails with 502 `kiro_incomplete_stream`).
- Target: `open-sse/executors/kiro.js:1294-1307` (`flush`) already fails when EOF arrives without `messageStopEvent` (`rawTerminalSeen`), with error `Kiro stream ended before messageStopEvent` and type `stream_error`. The comment at `:1306` ("Emit finish only for a raw application terminal, never arbitrary EOF") records an intentional stricter policy.
- Divergence: the PR relaxes the rule so accounting frames count as completion. That contradicts the target's policy. Do not port the relaxation without a Kiro-owner decision. The only low-risk candidate is the 502 and `kiro_incomplete_stream` code on the existing failure.
- Disposition: already present for failing the stream. Status-code mapping is a candidate. Relaxation is not endorsed.

### D9. Kiro tests in the PR — not ported

- The PR's test edits (`executor-kiro.test.ts` adding `messageStopEvent`; new `kiro-stream-terminal-and-exceptions.test.ts`) encode the relaxed policy in D8 and the uppercase casing in D6. They are not carried to the target. A port would need its own tests after the owner decides D5 to D8.

## Candidate gaps, in order of safety

1. D3 learned field table. Self-contained; needs explicit gating on `allowFieldStripping` and the token-limit exemption. Owner: executor base lane.
2. D5 Kiro exception status mapping and termination. Depends on the readiness-gate check. Owner: Kiro lane.
3. D6 and D7 Kiro stop-reason map and MALFORMED. Depends on casing evidence. Owner: Kiro lane.
4. D8 status code on the existing cut-stream failure. Small. Owner: Kiro lane.

No candidate was implemented.

## Verification

- Source resolved: `gh api repos/cheaper-inference/OmniRoute/pulls/19723` gives head `df8c91dd298e0b51661ca629be718311b9c1f488`. Patch fetched with `gh api` (diff media type) and read in full.
- Target: `git status --short --branch` clean; HEAD `4224bab44f96f7d2b8e11655987a256f39857cb1`.
- Tests: none run. The target has no `node_modules`, so the PR's Vitest and `node:test` suites cannot run without installs, and this pass does not install. Dispositions rest on source reading and target reading, plus the existing prior-port tests named above.
- `scripts/check-docs.mjs` (Node built-ins only, no install): run under `env -i` with private `HOME`, `DATA_DIR`, `TMPDIR` and `XDG_CACHE_HOME` under `/var/tmp/omni19723-verify`, no credentials, 295s ceiling. Result: exit 0, "Documentation integrity checks passed."
- Order evidence payload `test -s internal/docs/port-reports/omni-19723-retry-abort-scope.md && git diff --check`: the payload itself passes (file non-empty, `git diff --check` exit 0, no trailing whitespace). The wrapped runner `run-isolated-evidence.py` exits 1 before running it, with: "AI-attributed unit commit(s): d7ad9d883fff, cd37572a17aa, 3f0b7512cf4f, 3cd0ca0fb00b. Correct only own unpublished unit metadata." Those commits predate this pass and are not rewritten here.

## Owners and what this pass did not do

- No executor, test, script or website file was changed. No issue or PR was opened, closed or commented. No live provider was called.
- Owners keep implementation: Kiro (xKiro lane) for D5 to D9, executor base for D3, refresh lane for #21427.
