# #1072/#1073: OmniRoute #21439 Antigravity signature scope (read-only disposition)

Status: **disposition only. No product change, no test change, no port.** Every candidate below is either already present, verified missing and claimed by the auth lane, or not applicable by diff. Parity with OmniRoute #21439 is **not** complete. Verified missing behavior is recorded as open.

## Source identity and drift

| Item | Value |
| --- | --- |
| Upstream repo | `cheaper-inference/OmniRoute` |
| PR | [#21439](https://github.com/cheaper-inference/OmniRoute/pull/21439), open, draft: false, merged: false, last updated 2026-11-27T17:33:54Z |
| Title | `fix(antigravity): persist non-streaming thoughtSignature and fix gemini-4 tool-call translation` |
| Base | `release/v3.8.55` (parent of the first PR commit: `b15b2ee6ac0f57af254be4a3cc60ba8a6cc9a523`) |
| Requested exact head | `d0d21fbacf49bff1a1c36c2e8f0e6cfcce9ebe90` (first commit, title above) |
| **Current PR head** | `35e01594ad13a7ffc0cd44d6598f6d862dfcff9f`, titled `fix(antigravity): preserve unsigned tool media, order function responses last, and randomize fallback IDs` |
| Drift | Head moved one commit ahead of the requested SHA. `compare d0d21fba...35e01594` reports `ahead_by: 1, behind_by: 0`. This report reviews both commits; findings name which commit they come from. |
| Local branch | `orq/tp5znk/omni-21439-antigravity-signature-scope-a1-l3` |
| Local HEAD at inspection | `056d10250eca80fd1da37142494beb53cff055ae` |
| Local tree | Clean tracked tree, plus an untracked `.omc/` directory that was already present. |

Upstream evidence was read with read-only `gh api` calls: PR metadata, `pulls/21439/commits`, `pulls/21439/files`, `compare` diffs (`b15b2ee…d0d21fba` for commit 1, `d0d21fba…35e01594` for commit 2). No GitHub writes were made.

Upstream touched files:

- Commit 1 (`d0d21fba`): `open-sse/executors/antigravity.ts`, `open-sse/executors/antigravity/sseCollect.ts`, `open-sse/translator/helpers/geminiTrailingModelTurn.ts`, `open-sse/translator/request/openai-to-gemini.ts`, and four unit test files including a new 610-line `tests/unit/antigravity-thought-signature-and-gemini4-21395.test.ts`.
- Commit 2 (`35e01594`): `open-sse/executors/antigravity/sseCollect.ts`, `open-sse/translator/request/openai-to-gemini.ts`, and the new test file.

## Local shape is different from upstream

Upstream is TypeScript and has an `antigravity/sseCollect.ts` collector and a `collectStreamToResponse` path. The local integration is JavaScript with no such files (`open-sse/executors/antigravity/` does not exist; `open-sse/executors/antigravity.js` is the executor). The local equivalents are:

- Executor: [`open-sse/executors/antigravity.js`](../../../open-sse/executors/antigravity.js). Non-stream requests use `generateContent` through the same `buildUrl`. Signature backfill from store runs in `transformRequest` near lines 325–345 and 480–520.
- Native Gemini non-stream collector: [`open-sse/utils/antigravityGeminiNative.js`](../../../open-sse/utils/antigravityGeminiNative.js) (`collectAntigravityGeminiSSE`), used by [`open-sse/handlers/chatCore/sseToJsonHandler.js`](../../../open-sse/handlers/chatCore/sseToJsonHandler.js) for `geminiNativeResponse` clients.
- OpenAI-format non-stream collector: `parseGeminiSSEToOpenAIResponse` in `sseToJsonHandler.js`, which calls [`open-sse/translator/response/gemini-to-openai.js`](../../../open-sse/translator/response/gemini-to-openai.js) `geminiToOpenAIResponse` / `emitFunctionCall`.
- Signature store: [`open-sse/services/thoughtSignatureStore.js`](../../../open-sse/services/thoughtSignatureStore.js) with the Gemini view in [`open-sse/services/geminiThoughtSignatureStore.js`](../../../open-sse/services/geminiThoughtSignatureStore.js).
- Gemini request translator: [`open-sse/translator/request/openai-to-gemini.js`](../../../open-sse/translator/request/openai-to-gemini.js), with Gemini 4 request rules in [`open-sse/translator/formats/gemini.js`](../../../open-sse/translator/formats/gemini.js) (`applyGemini4RequestRules`, `moveFunctionResponsesLast`).

The local translator has no `signaturelessToolCallMode`, no `supportsSignatureBypass` option, no `ANTIGRAVITY_ALLOW_SIGNATURE_BYPASS` gate, and no `geminiTrailingModelTurn` helper. Those upstream names therefore do not map one-to-one, and the port must be designed against local contracts, not copied.

## Method

Temporary offline probes were run from a private scratch directory (not committed):

- Environment: `env -i` with only `PATH`, a private `HOME`, `DATA_DIR`, `TMPDIR` and `XDG_CACHE_HOME` created with `mktemp -d /var/tmp/omni21439.XXXXXX`, `NODE_NO_WARNINGS=1`, wrapped in `timeout 300`. No keys, no network calls, no live provider traffic.
- Node v24.22.2 loaded the local source files directly. Dependencies were **not installed** (`node_modules` is absent, and no `pnpm install` was run). A probe-only ESM loader mapped `@/` to `src/` and stubbed the absent bare packages `undici`, `uuid`, `ws` and `socks-proxy-agent`. The stubs are not used by the signature, translator or store code under test. This is a limitation: the probes exercise translator and store code, not the full executor transport.
- The probe source is retained privately under the session scratchpad, not in the repository.

## Probe results

Literal outputs from the two probe runs:

```
P1 nonstream signed functionCall (no session scope), call id "call_A", signature "SIG_ACCT_A"
   store lookup, no session:            "SIG_ACCT_A"
   store lookup, other session:         "SIG_ACCT_A"      <- cross-scope read
   store lookup, claude family:         null              <- family isolation holds
   emitted tool id: agsig1_… (signature carried in transport id)

P2 explicit scope "acct-A", id "call_S", signature "SIG_SCOPED_A"
   lookup scope "acct-B":               "SIG_SCOPED_A"    <- scope not enforced
   lookup scope "acct-A":               "SIG_SCOPED_A"

P3 two non-stream responses, same functionCall name "run", no provider id, same millisecond
   emitted raw id (both):               "run_1795807097266_0"
   store lookup after both:             "SIG_RESP_2"      <- first signature overwritten

P4 native collector (collectAntigravityGeminiSSE), functionCall id "call_N", sig "SIG_NATIVE"
   native output keeps sig inline:      thoughtSignature "SIG_NATIVE"
   store lookup:                        null              <- not persisted (client holds it)

P5 two parallel functionCalls par_A, par_B, no stored signature, target gemini-4-neon
   par_A thoughtSignature:              "CiQBjz1rX/Al…" (DEFAULT_THINKING_GEMINI_CLI_SIGNATURE)
   par_B thoughtSignature:              "CiQBjz1rX/Al…"   <- sibling also sentinel-signed
   roles:                               user(text), model(functionCall,functionCall), user(functionResponse,functionResponse)

P6 history ending with an assistant turn
   gemini-3-pro-agent contents roles:   user, model, user("Continue")
   gemini-4-neon contents roles:        user, model, user("Continue")

P7 tool result = [image_url data URI, text "desc"]
   final content parts:                 inlineData, functionResponse   <- media kept, functionResponse last

Family: signatureFamily("gemini-4-neon") = "gemini", signatureFamily("gemini-3.1-pro") = "gemini".
```

## Candidate dispositions

Each row is one behavior from #21439. Status values: **present** (local already does it, with evidence), **verified missing** (reproduced, not implemented), **not applicable** (concrete reason), **auth-claimed** (overlaps the auth lane's active Gemini/Antigravity replay work).

| # | Upstream behavior | Local result | Status |
| --- | --- | --- | --- |
| 1 | Persist `thoughtSignature` on non-stream Antigravity responses | OpenAI-format non-stream path stores signatures in `emitFunctionCall` and encodes them in the tool id (P1). Prior port [`1073-gemini-nonstream-pending-thought-signature-2518.md`](1073-gemini-nonstream-pending-thought-signature-2518.md) already captures pending signatures. | **present** for the OpenAI-format path |
| 1b | Same, for native Gemini non-stream clients | Signature is returned inline (P4) but not written to the store, so replay depends on the client keeping it. | **verified missing**, auth-claimed |
| 2 | Scope signature namespace by account and model family | Family is enforced (`claude` vs `gemini`, P1). The account scope is not enforced: a row is always also written under the bare tool-call id, and reads fall back to it (P1, P2). Non-stream writes use no session scope at all. | **verified missing**, auth-claimed |
| 3 | Fallback tool-call ids must not collide (upstream uses `randomUUID`) | Local fallback is `${name}_${Date.now()}_${index}`. Two responses in the same millisecond produce the same raw id and the second signature overwrites the first (P3). Upstream commit 2 changed this to `randomUUID`. | **verified missing**, auth-claimed |
| 4 | Parallel siblings after the first call stay unsigned (upstream #21395 contract) | Every sibling `functionCall` gets the default sentinel signature (P5). The sentinel is not the stored signature. Whether Google rejects sentinel-signed siblings is **not verified**: no live calls were made. | **verified divergence**, blocked on auth coordination |
| 5 | Signature bypass sentinel gated by `ANTIGRAVITY_ALLOW_SIGNATURE_BYPASS` (default off for thinking Gemini) | Local always applies the sentinel to replayed calls and has no such gate. | **verified divergence**, auth-claimed, not assessed for live effect |
| 6 | `gemini-4` counted as a thinking Gemini model in request translation | Local applies Gemini 4 request rules and the sentinel to `gemini-4-neon` (P5). | **present** in effect |
| 7 | Trailing model turns stripped for rejecting families (`geminiTrailingModelTurn`, gemini-4 regex, provider-prefixed model names) | No helper exists. Local keeps the model turn and appends a `user` turn with `Continue` for every model tested (P6). The wire differs from upstream's stripping. No evidence that either form is required. | **present by different mechanism**; upstream stripping not replicated |
| 8 | Tool-result media stays as a media part and `functionResponse` parts come last (commit 2) | Media parts precede `functionResponse`, and `moveFunctionResponsesLast` orders them last (P7; `normalizeGeminiContents` in `openai-to-gemini.js`). | **present** |
| 9 | Error preservation | Neither commit changes an error path. Error handling in the local tree is untouched by this PR. | **not applicable** (no behavior change in PR) |
| 10 | Model-family conversion for signatures | Verified by P1 and the `signatureFamily` probe. | **present** |

## Ownership and coordination

- The auth lane has claimed this unit's implementation in its final update, because the work directly overlaps its active Gemini replay and non-stream signature code. That claim is recorded here, not acted on.
- Items 1b, 2, 3, 4 and 5 are **verified missing or divergent, auth-owned/claimed**. This report does not implement them and does not reassign them.
- Any change to the signature store, the non-stream collectors or the request translator must first be coordinated through the root lane with auth, using the paths and probe results above.
- Ownership of the exact translated/non-stream paths is still uncertain at the boundary between `open-sse/translator/response/gemini-to-openai.js` and the executor. This report flags it, but does not decide it.
- A prior note in [`1073-antigravity-signatureless-history-2927.md`](1073-antigravity-signatureless-history-2927.md) observed that the Antigravity Gemini delegation does not pass credentials to the CLI converter, so a session-scoped lookup does not receive the client's session. That observation still applies to item 2 and was not re-tested.

## Not repeated

Existing offline coverage was not rerun. Prior recorded work covers the same Gemini signature replay and non-stream pending-signature areas: [`1073-gemini-nonstream-pending-thought-signature-2518.md`](1073-gemini-nonstream-pending-thought-signature-2518.md), [`1073-antigravity-signatureless-history-2927.md`](1073-antigravity-signatureless-history-2927.md) and [`1073-march-existing-gemini-signature-replay.md`](1073-march-existing-gemini-signature-replay.md). The upstream test file (`tests/unit/antigravity-thought-signature-and-gemini4-21395.test.ts`) was not run, because it targets TypeScript sources that do not exist locally.

## Limits

- No dependencies were installed. Stubs replaced `undici`, `uuid`, `ws` and `socks-proxy-agent` in the probe loader only.
- Probes call translator, store and collector functions directly. They do not exercise the full executor transport, retry paths, or the handler's SSE-to-JSON wrapper.
- No live provider calls were made. The live effect of sentinel-signed siblings (item 4) and of cross-scope reads (item 2) is unverified.
- The head moved after the requested SHA. This report reviewed both `d0d21fb…` and `35e01594…`. If the PR moves again, the dispositions above must be rechecked.

Refs #1072 #1073
