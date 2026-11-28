# Frozen 9router unresolved evidence 25

Frozen at `2026-11-27T23:49:25.752045Z`, upstream master `5ae63d22847e07042e235b40e1d926b65e509013`. Scope is the three rows below, taken from [the primary batch report](9router-freeze-pr-dispositions-0376-0400.md), lines 24 to 26. No newer upstream work was searched.

Method: each pinned head was fetched into a private bare repository and compared with the base recorded in [the frozen snapshot](v5-freeze-9router-open-prs.json). Local code and test assertions were read at `bfe6f6eb8535855978614f6ffa2f7a6e7fe3f985`. No product test was run, and no live provider was contacted. These dispositions do not qualify the product or declare parity complete.

| Source PR | Frozen base and head | Disposition |
|---|---|---|
| [#4719](https://github.com/decolua/9router/pull/4719) | `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8` to `ac5614b0a054cedd18c20cb31e45ded56457d741` | port candidate: retained Cursor sessions and cross-turn conversation state are absent locally. |
| [#4718](https://github.com/decolua/9router/pull/4718) | `3a978a631ad65529c06e48ce495092d5bba29f46` to `4b476f95a30ef15c35c716e23a959829fff4dc38` | port candidate: media nested in Claude `tool_result` is not stripped; soft pin fallback is not applicable to the local strict pin. |
| [#4717](https://github.com/decolua/9router/pull/4717) | `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8` to `1d9e5dcca411d506f4f7fac3b5eb3607bb4e1544` | unresolved: `/v1/responses` forwarding is present, but upstream's wider request matching is not. |

## #4719: Cursor retained sessions

Changed upstream paths: `open-sse/executors/cursor.js`, `open-sse/services/cursorContext.js` (new), `open-sse/utils/cursorConversationState.js` (new), `open-sse/utils/cursorProtobuf.js` and `tests/unit/cursor-conversation-state.test.js` (new).

| Upstream behavior | Local evidence |
|---|---|
| Keep the HTTP/2 session open across a tool call and write the MCP result back to it | Absent. [cursor.js](../../../open-sse/executors/cursor.js), lines 1186 to 1189, creates a new random conversation ID for the run. |
| Persist checkpoint, blobs and lineage per owner; archive old turns | Absent. A search for `checkpoint` and `lineage` in the Cursor executor and protobuf files found nothing. The blob store at `cursor.js` line 1260 belongs to one run. Line 302 onward replays history inside the user text. |
| Answer KV get and set messages | Present within one run: `cursor.js` lines 1350 to 1353. [port9r-cursor-agent-kv-3276.test.js](../../../tests/unit/port9r-cursor-agent-kv-3276.test.js), lines 30 to 52, asserts set then get and an empty reply for an unknown blob. |
| Reject native IDE exec requests so the turn continues | Present in a different form: `cursor.js` line 420 onward. [cursor-agent-exec-request.test.js](../../../tests/unit/cursor-agent-exec-request.test.js), line 186, asserts that later text still arrives. Upstream's per-variant payloads were not compared. |
| Retry empty turns | A narrower form is present: the same test file, lines 571 to 627, asserts one tail-only retry for long sessions and none after output. |
| Infer the context window and scale usage; send heartbeats and SSE keepalives in the executor | A search for `inferContextWindow`, `scaleCursor`, `heartbeat` and `keepalive` in the same files found nothing. `cursor.js` calls `estimateUsage` at lines 1516, 1845 and 2077. |

Not compared line by line: upstream's error-to-status classification, retry timing and tool-omission handling in the 879 added lines of the executor.

Focused test target: two turns with one tool call, asserting that the second request reuses the conversation and session, and that a different account, model or client session does not. Upstream's new test covers the state module only.

Smallest remaining gap: decide whether DurinDoor should hold server-side Cursor state at all, then port session ownership and checkpoint reuse with the isolation test above.

## #4718: `x-connection-id` account pinning

Changed upstream paths: `src/sse/handlers/chat.js`, `open-sse/services/combo.js`, `open-sse/translator/concerns/modality.js`, the dashboard `ConnectionRow.js` and `page.js`, and two gitbook pages. The head also carries a nested media fix that the title does not mention.

| Upstream behavior | Disposition and local evidence |
|---|---|
| Chat reads `x-connection-id` | Present: [admission.js](../../../src/sse/handlers/chat/singleModel/admission.js), lines 104 to 132. |
| Preferred account with fallback; unknown ID ignored | Not applicable. The local pin is strict: unknown or wrong-provider IDs return 400 and a failed pin does not rotate. <a href="../../../src/app/(dashboard)/dashboard/playground/playgroundConnectionPinning.test.js">playgroundConnectionPinning.test.js</a>, lines 182 to 221, asserts both. |
| Pin applies softly to combo and fusion legs | Not applicable for the soft form. Local admission validates the pin against each leg's provider (`admission.js`, lines 119 to 127). No combo-with-pin assertion was read. |
| Detect vision need from images inside `tool_result` | Present: [combo.js](../../../open-sse/services/combo.js), lines 523 to 557 and 617 to 623. [1090-nested-vision.test.js](../../../tests/unit/1090-nested-vision.test.js), lines 52 to 69, asserts routing and rejection. |
| Strip unsupported media inside Claude `tool_result` | Gap, from source reading. [modality.js](../../../open-sse/translator/concerns/modality.js), lines 54 to 62 and 123 to 132, filters top-level blocks only. [chatCore.js](../../../open-sse/handlers/chatCore.js), line 731, calls it. [modality-strip.test.js](../../../tests/unit/modality-strip.test.js) never mentions `tool_result`. |
| Copyable connection ID chip and page hint | Absent: <a href="../../../src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js">ConnectionRow.js</a> has no copy control, and a search of the providers dashboard for `x-connection-id` found nothing. The upstream wording describes fallback, which is false here. |
| Chat pinning guide | A search of `docs/` found pinning text for account-bound and native operations, for example [api.mdx](../../../docs/reference/api.mdx), line 165, and no chat guide. Upstream's text describes fallback and cannot be copied. |

Focused test target: a Claude request with an image inside `tool_result` and `vision: false`, asserting that the image is gone, the `tool_result` and its text remain, and an emptied result gets a placeholder. A provider-specific translator may handle the image later; that was not traced, so no upstream failure is claimed.

Smallest remaining gap: nested stripping in `modality.js` with that test. The copy control and a strict-semantics guide are separate, optional dashboard and documentation work.

## #4717: Kiro Responses endpoint in MITM

Changed upstream paths: `src/mitm/config.js`, `src/mitm/handlers/kiro.js`, `open-sse/providers/registry/xiaomi-tokenplan.js` and `src/shared/constants/cliTools.js`.

| Upstream behavior | Local evidence |
|---|---|
| Intercept `/v1/responses`, remap the model and pipe SSE | Present: [config.js](../../../src/mitm/config.js), lines 30 to 51, and [kiro.js](../../../src/mitm/handlers/kiro.js), lines 478 to 515. [port9r-kiro-responses-wildcard-3919.test.js](../../../tests/unit/port9r-kiro-responses-wildcard-3919.test.js), lines 30 to 59, asserts classification, remap, SSE pass-through and the error reply. |
| Also match any URL containing `/responses`, and `x-amz-target` containing `CreateResponse` | Absent. Local classification and dispatch require the URL to equal `/v1/responses`. No Kiro capture was read that shows which form the client sends. |
| Add `mimo-v2.6-pro` and `mimo-v2.6-flash` to the Xiaomi token plan | Present by source: [xiaomi-tokenplan.js](../../../open-sse/providers/registry/xiaomi-tokenplan.js), lines 54 and 55. No catalog assertion for this provider was found. |
| Add `minimax-m2.5` and `glm-5` to the Kiro MITM picker | Present by source: [cliTools.js](../../../src/shared/constants/cliTools.js), lines 45 and 53. No assertion for these picker rows was found. |

Focused test target: classification and dispatch for bare `/responses` and for a `CreateResponse` target, with unrelated Kiro targets still passed through.

Smallest remaining gap: obtain a sanitized Kiro request showing the path and `x-amz-target`. Widen matching only for a form that capture confirms.

## Ownership

The coordinator plan lists no unit whose paths include `cursor.js`, `cursorProtobuf.js`, `modality.js`, `mitm/config.js`, the Kiro handler or `ConnectionRow.js`. Two units list `admission.js` (`review4-model-policy-precedence` and `visibility-gateway-auto`), and the ledger's last entry for each is integrated. No active owner was found for any of the three gaps. Other thread and branch claims were not exhaustively searched. No issue or unit was created.

Counts: 2 port candidate, 1 unresolved.
