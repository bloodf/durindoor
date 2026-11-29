# Required qualification protocol: frozen rows #5323, #5322, #5280, #5250, #5141, #5037, #4774

This report reconciles seven named still-open frozen qualification rows against the integrated local product. It is not a parity claim, it does not open implementation requests, and it does not redo credited work. The review lane keeps the merge lock. The November 27 freeze, the Sign-in/provider claims, and UI ownership are unchanged.

## Scope and baseline

- Local product baseline `26f1b6b750d95770b4bad80f07431fa8d9fdc583`.
- `git diff --name-only 907abff52f635f50582d2240a25716a219bea8c7 26f1b6b750d95770b4bad80f07431fa8d9fdc583` returns three documentation paths only (`2026-11-29-required-code-head-status.md`, `2026-11-29-required-proof-head-status.md`, `2026-11-29-shutdown-5131-proof.md`). No product, test, script, manifest or setting changed since the gate.
- The checkout HEAD read in this session is one documentation merge above that baseline (`git diff --name-only 26f1b6b750 HEAD` returns `2026-11-29-shutdown-5131-proof.md` only). Every product path cited below is therefore identical at the baseline and at HEAD.
- The full gate passed on `907abff52f635f50582d2240a25716a219bea8c7` only. That is historical test evidence. **No test was executed in this worker**, and no source equivalence is inferred from a test title. Every fixture named below was read as source, and every product behavior below was read from the product source.

## Frozen pins

Recovered from the stored census [2026-11-28-live-upstream-census.json](2026-11-28-live-upstream-census.json) (generated `2026-11-28T10:58:30.393823+00:00`) and from the E12/E13/E14 report sections. For all seven rows the census records `freeze_relation: same_frozen_head`, and the census `head` equals `frozen_head` equals the head recorded in E12/E13/E14. Every `updated_at` is before the November 27 cutoff. No row here is a later addition.

| PR | Head | Base | Recorded changed paths | Source section |
| --- | --- | --- | ---: | --- |
| [#5323](https://github.com/decolua/9router/pull/5323) | `6e91003d68b9f6cfbb314f66c1d6a65fd51a4d64` | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | 5 | E12 |
| [#5322](https://github.com/decolua/9router/pull/5322) | `4017124784c0693cbbd7fc59c8a24cd401645472` | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | 10 | E12 |
| [#5280](https://github.com/decolua/9router/pull/5280) | `5c5bf68846f4c8d47aeb63da8f58e7f323ba64df` | `3a978a631ad65529c06e48ce495092d5bba29f46` | 9 | E12 |
| [#5250](https://github.com/decolua/9router/pull/5250) | `2178afe8494c193094bd8f1426f391c5ec85b36a` | `3a978a631ad65529c06e48ce495092d5bba29f46` | 6 | E13 |
| [#5141](https://github.com/decolua/9router/pull/5141) | `78127501f43fe96eeb2a0ba265ba1db0f1cca41a` | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` | 2 | E13 |
| [#5037](https://github.com/decolua/9router/pull/5037) | `107080c68bd3ed7ecc3bf1a25f74e5c8937c6924` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | 4 | E13 |
| [#4774](https://github.com/decolua/9router/pull/4774) | `a52768e910a8617e530bb27bc83281d45759bc52` | `5ae63d22847e07042e235b40e1d926b65e509013` | 3 | E14 |

Source sections: E12 is [nov28-9router-existing-evidence-03.md](nov28-9router-existing-evidence-03.md), E13 is [nov28-9router-existing-evidence-04.md](nov28-9router-existing-evidence-04.md), E14 is [nov28-9router-existing-evidence-05.md](nov28-9router-existing-evidence-05.md). The frozen membership is [v5-upstream-freeze.json](v5-upstream-freeze.json) (9router master `5ae63d22847e07042e235b40e1d926b65e509013`). The freeze ledger itself is [2026-11-28-frozen-release-blockers.md](2026-11-28-frozen-release-blockers.md).

Freeze relation for 9router is 1,374 `same_frozen_head`, 1 `new_since_freeze`, 1 `changed_since_freeze`. The two post-cutoff heads recorded there (#5912, #5571) are outside this scope ID set and were not touched.

## Prior disposition ledger

Existing dispositions are evidence and are carried forward, never discarded. Where a newer dedicated qualification supersedes an older inventory row, the newer one is used and the older one is named.

| PR | Prior receipts | Newest disposition carried forward |
| --- | --- | --- |
| #5323 | [open-prs-nov25-03.md](open-prs-nov25-03.md) inventory row 88 ("Not applicable", additive dashboard TTS feature); E12 | E12 **residual** (existing custom TTS port, intentional routing difference). The older "Not applicable" row is superseded and is not reused. |
| #5322 | [open-prs-nov25-03.md](open-prs-nov25-03.md) inventory row 89 ("Not applicable", additive reporting metric); E12 | E12 **residual** (timing/reporting semantics unproved). The older "Not applicable" row is superseded and is not reused. |
| #5280 | [open-prs-nov25-03-port-1.md](open-prs-nov25-03-port-1.md) port receipt (overflow credited, generic code/type excluded); [9router-freeze-pr-dispositions-0226-0250.md](9router-freeze-pr-dispositions-0226-0250.md); E12; [qual-5280.md](qual-5280.md) | [qual-5280.md](qual-5280.md) **N/A** for the excluded facet on an established reason, overflow facet implemented. |
| #5250 | [9router-freeze-pr-dispositions-0226-0250.md](9router-freeze-pr-dispositions-0226-0250.md); [open-prs-nov25-03-port-2.md](open-prs-nov25-03-port-2.md); E13; [qual-5250.md](qual-5250.md) | [qual-5250.md](qual-5250.md) **equivalent**, three facets. |
| #5141 | [9router-freeze-pr-dispositions-0251-0275.md](9router-freeze-pr-dispositions-0251-0275.md); [1072-azure-codex-request-compat.md](1072-azure-codex-request-compat.md); E13; [2034-codex-5141-native-proof.md](2034-codex-5141-native-proof.md); [verify-frozen-5141-4774-preserved-policies-2034.md](verify-frozen-5141-4774-preserved-policies-2034.md) | [verify-frozen-5141-4774-preserved-policies-2034.md](verify-frozen-5141-4774-preserved-policies-2034.md): preserved policies are executable proofs; the ciphertext classification remains an explicit omission and is **not** a whole-head N/A. |
| #5037 | [9router-freeze-pr-dispositions-0276-0300.md](9router-freeze-pr-dispositions-0276-0300.md); [1073-nov25-pm.md](1073-nov25-pm.md); [1072-nov22-verify-9e06.md](1072-nov22-verify-9e06.md); [1072-nov22-deferred-06.md](1072-nov22-deferred-06.md); E13; [qual-5037.md](qual-5037.md) | [qual-5037.md](qual-5037.md) **unresolved**, blocked on an owner billing decision. |
| #4774 | [9router-freeze-pr-dispositions-0351-0375.md](9router-freeze-pr-dispositions-0351-0375.md); [9router-freeze-unresolved-evidence-22.md](9router-freeze-unresolved-evidence-22.md); E14; [verify-frozen-5141-4774-preserved-policies-2034.md](verify-frozen-5141-4774-preserved-policies-2034.md) | [verify-frozen-5141-4774-preserved-policies-2034.md](verify-frozen-5141-4774-preserved-policies-2034.md): preserved policies proven, residual vendor fact open. **One stated fact in that receipt is now stale; see the correction under #4774.** |

## Disposition summary

| PR | Whole-head disposition | Credited scoped slice | Smallest remaining verifiable unit |
| --- | --- | --- | --- |
| #5323 | REQUIRED / unresolved | Custom TTS model/voice separation, chat-to-speech fallback, TTS ping route, ModelsCard presence | Speech owner with UI owner: TTS-kind custom-model save/reload round trip, plus an owner decision on the 404/405 speech-first ordering |
| #5322 | REQUIRED / unresolved | Gateway tok/s metric carried to the client and displayed in request details (fork-local port, different formula) | Usage/streaming owner with Full Review: per-stream first/last output and maximum gap, plus a write/read round trip for the rate |
| #5280 | Code facets complete; one offline proof unit open | Overflow facet ported with a landed PR; generic code/type passthrough excluded on an established reason | Error/Responses owner: one fixture that shows a provider code/type is not echoed while the overflow still surfaces after selection |
| #5250 | Already present with direct evidence | All three facets (Claude non-streaming usage, request correlation, truncated EOF) | None for equivalence; adopting upstream's `truncated` request-detail status is a #2716-coordinated addition, not a parity gap |
| #5141 | REQUIRED / unresolved | UUID-identified foreign reasoning dropped before id normalization, proof-backed | Codex translator owner #2034 with Full Review #2331: vendor provenance evidence for the ciphertext format, or a standing owner-signed exclusion |
| #5037 | REQUIRED / unresolved | The 5m conversation tail and the explicit 1h system/tool markers are intact and fixture-pinned | Claude cache/pricing policy owner: one decision on the default tail TTL and its write-price budget |
| #4774 | REQUIRED / unresolved | Redundant always-on marker omitted on the Anthropic wire, none-to-low, enabled-to-max, 8192 budget preserved | GLM/thinking owner with root planning: one fact, whether the Anthropic endpoint accepts the declared GLM-5.3-Flash effort enum |

No row in this set is closed by an account-access waiver. The waiver recorded in [2026-11-28-owner-account-waiver.md](2026-11-28-owner-account-waiver.md) applies to live account checks only and closes no code gap, no unsupported capability metadata and no missing offline proof here. No absent subsystem is marked not applicable without an established product-scope reason.

---

## #5323: feat(tts): add custom TTS models from the dashboard

Frozen head `6e91003d68b9f6cfbb314f66c1d6a65fd51a4d64`, base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, 5 changed paths (E12). Prior credit: the E12 residual. The older inventory "Not applicable" row is superseded and is not reused.

**Current production wiring, read from source**

- [open-sse/handlers/ttsProviders/openrouter.js](../../../open-sse/handlers/ttsProviders/openrouter.js): `splitModelVoice` treats `vendor/model` as a model and `vendor/model/voice` as a model plus a known voice, so a dashboard-added id is never mistaken for a voice. `synthesize` posts to `chat/completions` with `modalities: ["text", "audio"]`. The dedicated speech endpoint is reached only through `synthesizeViaSpeechEndpoint`, and the trigger is narrow: `res.status === 400` and the provider message matching the pure text-to-speech refusal. When the routing policy carries `zdr` or `quantizations`, the fallback is refused rather than silently violating the policy. Any other failure throws.
- [open-sse/handlers/ttsProviders/gemini.js](../../../open-sse/handlers/ttsProviders/gemini.js): a `*-tts` id is recognized as a model, not as a voice.
- [src/app/api/models/test/ping.js](../../../src/app/api/models/test/ping.js): `pingModelByKind` probes a TTS model over `/api/v1/audio/speech`.
- `src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/page.js`: the TTS media provider page keeps its ModelsCard.

**Literal fixture coverage**

- [tests/unit/tts-custom-models.test.js](../../../tests/unit/tts-custom-models.test.js) names #5323 and carries nine cases. Eight drive real production modules: the Gemini custom-id URL and voice, the explicit model/voice pair, the OpenRouter custom model as a model, voice splitting, the chat-to-speech fallback, a chat failure that must not fall back, the TTS ping success, and a JSON error body reported as a failure.
- The ninth case is **not** a caller-contract proof. It reads `page.js` as text and asserts the presence of one string and the absence of another. That is a static source assertion, not a rendered-DOM or persistence proof.
- The persistence boundary exists in production: `ModelsCard.js` posts a custom model to `/api/models/custom` with the effective type and reloads through `GET /api/models/custom`, backed by [src/app/api/models/custom/route.js](../../../src/app/api/models/custom/route.js), which carries the `type` field on GET, POST, PATCH and DELETE.
- [tests/unit/custom-models-api.test.js](../../../tests/unit/custom-models-api.test.js) exercises that route **only** with `type: "llm"`. No fixture covers a `tts`-kind custom model through save, reload and render.

**Absent relative to the source head**

- The source tries `/audio/speech` first and falls back on 404/405. The fork is chat-first and falls back only on a 400 pure-TTS refusal. No 404/405 fallback path exists in the fork, and the fixture asserts the opposite ordering is intended.
- No fixture covers a speech-only model, a chat-audio model, a 404/405 response, the pure-TTS refusal under a routing policy, or a TTS-kind persistence round trip.

**Disposition**: REQUIRED / unresolved for the whole head. The credited scoped slice is already present with direct evidence for custom-model/voice separation, the chat-to-speech fallback, the TTS ping route and the ModelsCard presence, minus the one string-only assertion. The route ordering difference is a real behavioral difference, not a naming difference.

**Smallest remaining verifiable unit, owner**: speech owner with the UI owner. (a) One fixture that adds a custom model through `/api/models/custom` with `type: "tts"`, asserts the reload GET returns it, and asserts the ModelsCard renders it, replacing the string assertion. (b) One owner decision plus one fixture for the 404/405 speech-first ordering versus the current chat-first ordering, including the `zdr`/quantization refusal branch. Do not rebuild custom-model support.

## #5322: feat(output-rate): add output rate calculation and display in request details

Frozen head `4017124784c0693cbbd7fc59c8a24cd401645472`, base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, 10 changed paths (E12). Prior credit: the E12 residual. The older inventory "Not applicable" row is superseded and is not reused.

E12 records the source contract as `round((outputTokens-1)*1000/generationMs)` with first/last output recorded and the maximum gap tracked, and latency persisted for request details and logs. The fork has an output-rate metric, but it is a **fork-local port of OmniRoute #12631**, not the #5322 contract, and it computes a different number.

**Current production wiring, read from source**

- [open-sse/utils/generationThroughput.js](../../../open-sse/utils/generationThroughput.js): `tokensPerSecond` divides output tokens by the generation window in seconds. It does **not** subtract one token and does **not** round. It adds two local-only guards the source does not have: a minimum generation window of 250 ms and a plausibility ceiling of 5000 tokens per second. `attachTokensPerSecond` writes `tokens_per_second` with three decimals.
- Caller: [open-sse/utils/stream.js](../../../open-sse/utils/stream.js) attaches the rate to the usage object from the first token onward, using "now minus first token" as the generation-only duration.
- [open-sse/utils/usageTracking.js](../../../open-sse/utils/usageTracking.js) keeps `tokens_per_second` in the OpenAI, Claude and Gemini format allowlists, so the field survives into the stored usage row.
- [src/lib/db/repos/usageRepo.js](../../../src/lib/db/repos/usageRepo.js) stores `latencyMs` and `ttftMs` per row and aggregates them with `latencySamples`, `ttftSamples` and `timedCompletionTokens`.
- Display: `src/app/(dashboard)/dashboard/usage/components/RequestDetailsTab.js` derives the rate from the persisted `row.latency.total` minus `row.latency.ttft` and the row's output tokens, and formats TTFT next to it. This is a real caller contract for the request-details display.
- [tests/unit/generation-throughput.test.js](../../../tests/unit/generation-throughput.test.js) covers the helper and the format-retention behavior.

**Absent relative to the source head**

- The source formula and the fork formula differ. The fork does not subtract the first token and does not round, and it drops short and implausible windows the source keeps.
- The source records first output, last output and the maximum gap between output chunks. The fork records only the first-token timestamp and rates at flush time. A workspace search for `maxGap`, `max_gap` and `firstOutput` returns no product match.
- The source persists the latency for request details and logs and reloads an old ring. The fork persists latency columns, not an output-rate column, and recomputes the rate at read time instead of reloading it.

**Disposition**: REQUIRED / unresolved for the whole head. The credited scoped slice is already present with direct evidence: a gateway-measured tok/s metric that excludes TTFT, is computed on the streaming path, is carried to the client for three formats, is persisted with the usage row, and is displayed in the request details tab. That slice is a fork-local metric, not the #5322 contract, and the numbers differ. No measured rate, speedup or parity claim is made.

**Smallest remaining verifiable unit, owner**: usage/streaming owner with Full Review. (a) One fixture that records first-output and last-output timestamps plus the maximum inter-chunk gap on the streaming path and asserts the resulting per-stream rate against the source formula, including reasoning and tool output. (b) One persistence assertion that the rate survives a write and read round trip in the recent-requests list, including a non-streaming row and a historical row. The `-1` and rounding semantics need an owner decision before the fork formula is replaced.

## #5280: fix(responses): preserve Copilot context overflow errors

Frozen head `5c5bf68846f4c8d47aeb63da8f58e7f323ba64df`, base `3a978a631ad65529c06e48ce495092d5bba29f46`, 9 changed paths (E12). Prior credit: the port receipt in [open-prs-nov25-03-port-1.md](open-prs-nov25-03-port-1.md) and the dedicated qualification [qual-5280.md](qual-5280.md).

**Credited facet, implemented**

- [open-sse/config/errorConfig.js](../../../open-sse/config/errorConfig.js) defines `CONTEXT_LENGTH_EXCEEDED_CODE` and maps HTTP 413 to it.
- [open-sse/executors/github.js](../../../open-sse/executors/github.js) `parseError` normalizes the Copilot overflow rejection to that code, whether the provider reports it directly or as `invalid_request_body` with the overflow message prefix, and returns an error body carrying the canonical code. Every other provider stays on the default path.
- [src/sse/handlers/chat/contextOverflow.js](../../../src/sse/handlers/chat/contextOverflow.js) `toResponsesContextFailure` converts a final HTTP 400 carrying that code into a Responses `response.failed` stream. It refuses to convert unless the request is a stream with the OpenAI Responses source format, which is what keeps account and combo fallback working.
- Call site: [src/sse/handlers/chat.js](../../../src/sse/handlers/chat.js) imports it and applies it as the last step of the handler, after account and combo selection.
- [tests/unit/port-5280-copilot-context-overflow.test.js](../../../tests/unit/port-5280-copilot-context-overflow.test.js) is present.
- Landed via commit `8ab759481c`, shipped through #2568.

**Excluded facet, established reason**

- [open-sse/utils/error.js](../../../open-sse/utils/error.js) `createErrorResult` renders `type` and `code` only from the sanitized executor-supplied error body, falling back to the status defaults from `buildErrorBody`. The `overrides` parameter of `buildErrorBody` is documented as a security seam that never bypasses `sanitizeErrorMessage` and never injects raw or untrusted text. No arbitrary provider code or type reaches the client envelope.
- The exclusion is standing, not open: the port receipt records that copying `code` and `type` out of every provider's raw error body would change the client error contract for every provider, well beyond this PR's context-overflow intent, and the frozen row records the same exclusion.

**The one open unit**

- E13 asks for the generic passthrough to be reconciled against public-error sanitization with upstream-error-semantics cases. No fixture asserts that a provider-supplied `code` or `type` is **not** echoed while the Copilot overflow still surfaces `context_length_exceeded` after selection. [tests/unit/error-sanitize.test.js](../../../tests/unit/error-sanitize.test.js) covers message sanitization and status normalization, not this envelope contract.

**Disposition**: the code facets are fully dispositioned. The overflow facet is **ported with a landed PR**. The generic code/type passthrough is **not applicable**, on the concrete established reason above. The whole head keeps its REQUIRED qualification class only because the E13 reconciliation proof does not exist yet.

**Smallest remaining verifiable unit, owner**: Error/Responses owner. One fixture that feeds a provider error body carrying an arbitrary `code` and `type` and asserts the client envelope does not echo them, while the Copilot overflow path still yields `context_length_exceeded` and the final-after-selection `response.failed` stream. No product change and no repeat of the overflow port. Raw provider messages must not bypass sanitization.

## #5250: fix(translator): return Claude-compatible messages for non-streaming responses

Frozen head `2178afe8494c193094bd8f1426f391c5ec85b36a`, base `3a978a631ad65529c06e48ce495092d5bba29f46`, 6 changed paths (E13). Prior credit: [open-prs-nov25-03-port-2.md](open-prs-nov25-03-port-2.md) and the dedicated qualification [qual-5250.md](qual-5250.md), whose verdict is carried forward and re-verified here.

**Facet 1, Claude non-streaming usage accounting, implemented**

- [open-sse/translator/concerns/usage.js](../../../open-sse/translator/concerns/usage.js) exposes `toClaudePromptUsage`.
- It is projected at [open-sse/translator/response/openai-to-claude-json.js](../../../open-sse/translator/response/openai-to-claude-json.js) and at [open-sse/translator/response/completionProjector.js](../../../open-sse/translator/response/completionProjector.js), so a non-streaming Claude response carries the cache read and write fields instead of dropping them.
- [tests/unit/port-5250-claude-nonstream-usage.test.js](../../../tests/unit/port-5250-claude-nonstream-usage.test.js) is present.

**Facet 2, request correlation, equivalent outcome with a deliberate divergence**

- [src/sse/utils/requestCorrelation.js](../../../src/sse/utils/requestCorrelation.js) mints a server-side UUID per request. `getRequestId` never reads a client header and no production caller passes a client-supplied value; every call site uses the single-argument form. `correlateResponse` sets `x-request-id` on the response.
- The only `request-id` header the module reads comes from the **upstream provider response**, is validated, and is re-emitted as `upstream_request_id`. It is not an echo of a client value.
- [tests/unit/request-correlation.test.js](../../../tests/unit/request-correlation.test.js) asserts that a fresh server UUID is issued per request and that an inbound `x-request-id` is ignored, and that the validated provider id stays separate from the server id.
- Divergence recorded: the source reads a client-supplied `request-id` / `x-request-id` / `anthropic-request-id` and echoes it back under the `request-id` name. The fork refuses the client-supplied form by design and correlates with its own server-minted id.

**Facet 3, truncated EOF detection, equivalent outcome with a deliberate divergence**

- [open-sse/utils/stream.js](../../../open-sse/utils/stream.js) fails a cut-off Claude upstream with `incomplete_upstream_stream` and treats a native Claude stream that ends without `message_stop` as truncated.
- [open-sse/translator/response/openai-to-claude.js](../../../open-sse/translator/response/openai-to-claude.js) closes a truncated translated stream through `finalizeOnFlush`, so a cut-off answer is never presented as a complete one.
- Divergence recorded: the fork carries no `truncated` flag and no `truncated` request-detail status.

**Disposition**: already present with direct evidence for all three facets, at the behavioral-contract level. This carries forward the [qual-5250.md](qual-5250.md) verdict and its two recorded divergences. The frozen row keeps its own language and its own residual wording; nothing here repeats the recorded port.

**Smallest remaining verifiable unit, owner**: none for equivalence. If the upstream `truncated` request-detail status is wanted for display parity, it touches `open-sse/utils/sseFrames.js`, `open-sse/utils/streamHandler.js` and `open-sse/handlers/chatCore/streamingHandler.js`, which fork PR #2716 holds (see [internal/docs/pr-sweep/review-2716f.md](../../../internal/docs/pr-sweep/review-2716f.md)). That is a #2716-coordinated addition, not a #5250 parity gap, and it is not required for equivalence because the fork already fails a truncated upstream.

## #5141: fix(codex): drop Grok-encrypted reasoning items before sending to Codex

Frozen head `78127501f43fe96eeb2a0ba265ba1db0f1cca41a`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, 2 changed paths (E13). Prior credit: [1072-azure-codex-request-compat.md](1072-azure-codex-request-compat.md), [2034-codex-5141-native-proof.md](2034-codex-5141-native-proof.md) and [verify-frozen-5141-4774-preserved-policies-2034.md](verify-frozen-5141-4774-preserved-policies-2034.md).

**Current production wiring, read from source**

- [open-sse/executors/codex.js](../../../open-sse/executors/codex.js) defines `FOREIGN_REASONING_ID` as a UUID-shaped `rs_` id and exports `dropForeignReasoningItems`, which drops only reasoning items whose id matches that shape.
- `dropForeignReasoningItems` is called in the request transform **before** the replayed item ids are normalized away, which is the ordering the source contract requires.
- There is **no** `OPENAI_SEALED_REASONING` constant and **no** `gAAAAA` prefix test anywhere in the file. The ciphertext classification is genuinely not implemented, and its absence is a deliberate divergence rather than a missing helper.

**Literal fixture coverage**

- [tests/unit/codex-foreign-reasoning-5141.test.js](../../../tests/unit/codex-foreign-reasoning-5141.test.js), [tests/unit/codex-opaque-recovery-policy-5141.test.js](../../../tests/unit/codex-opaque-recovery-policy-5141.test.js) and [tests/unit/azure-codex-request-compat-1072.test.js](../../../tests/unit/azure-codex-request-compat-1072.test.js) are all present. Together they cover the real filter and transform, foreign id removal, survival of messages, tool calls and tool outputs, survival of plain reasoning, survival of id-less and unknown-id ciphertext, the one-shot `invalid_encrypted_content` recovery, and the account-switch stripping.
- The two newer proof files entered the local baseline through `fc0d7cdcdc6` ("fix(auth): land provider sign-in parity on current main (#2791)"); `tests/unit/codex-foreign-reasoning-5141.test.js` also through that commit.

**Absent relative to the source head**

- The source classifies an opaque encrypted blob by a `gAAAAA` prefix and treats a blob that does not open with that prefix as foreign. The fork keeps such reasoning, because the pinned diff establishes no exhaustive safe-format guarantee for the blob and inspecting token bytes is not authorized.

**Disposition**: REQUIRED / unresolved for the whole head. The credited scoped slice is already present with direct evidence: UUID-identified foreign reasoning is dropped before id normalization, reasoning of unknown provenance survives, plain reasoning survives, messages and tool pairs survive, the one-shot recovery remains, and no ciphertext reaches a log line or an error body. The residual is a documented policy and contract divergence in ciphertext classification, which [verify-frozen-5141-4774-preserved-policies-2034.md](verify-frozen-5141-4774-preserved-policies-2034.md) records explicitly as a contract absence and **not** a whole-head N/A.

**Smallest remaining verifiable unit, owner**: Codex translator and credential-provenance owner #2034 with Full Review #2331. Exactly one of two branches, and neither is an account-access waiver: (a) obtain supported provenance evidence that establishes the blob format exhaustively, then adopt the classification with a fixture that preserves valid and id-less reasoning across account switches; or (b) record a standing, owner-signed exclusion with its rationale and keep the explicit omission. Do not re-port the foreign-id filter and do not inspect token bytes.

## #5037: fix(claude): cache the conversation tail for 1h, not 5m

Frozen head `107080c68bd3ed7ecc3bf1a25f74e5c8937c6924`, base `87a74e1bda3677193c6f71a7e2100c90311f0689`, 4 changed paths (E13). Prior credit: [1072-nov22-verify-9e06.md](1072-nov22-verify-9e06.md), [1072-nov22-deferred-06.md](1072-nov22-deferred-06.md), [1072-close-ledger-e.md](1072-close-ledger-e.md) and the dedicated qualification [qual-5037.md](qual-5037.md), whose verdict is carried forward and re-verified here.

**Current production wiring, read from source**

- [open-sse/translator/formats/claude.js](../../../open-sse/translator/formats/claude.js) keeps both `CACHE_CONTROL_5M` and `CACHE_CONTROL_1H`. `clientMessageCacheControl` returns the 1h marker only when the client asked for 1h, and `prepareClaudeRequest` defaults the conversation TTL to 5m. The last system block and the last tool are still marked at 1h, which is separate, credited behavior.
- [open-sse/translator/request/openai-to-claude.js](../../../open-sse/translator/request/openai-to-claude.js) writes the plain ephemeral marker on the assistant anchor. That is the exact anchor the source head flips to a 1h TTL.
- The fork has **no** `markFinalToolResults` helper. A workspace search matches that name only inside documentation, never inside `open-sse/` or `src/`. The source head flips that helper too, so the fork cannot flip it mechanically: it does not have the tool-result tail behavior to begin with.

**Literal fixture coverage**

- [tests/unit/claude-cache-control.test.js](../../../tests/unit/claude-cache-control.test.js) asserts the 5m assistant tail and the 1h system and tool markers.
- [tests/unit/claude-cache-ttl-order.test.js](../../../tests/unit/claude-cache-ttl-order.test.js) is present, and [tests/translator/__snapshots__/golden-request.test.js.snap](../../../tests/translator/__snapshots__/golden-request.test.js.snap) pins the same markers.

**Why it stays open**

This is a billing-policy decision, not a parity gap. A 1h conversation-tail write costs 2x input against 1.25x for 5m. Until the owner decides, no port of this head can be accepted or refused on merit, and any approved flip changes the fork's own 5m-pinned cache tests and golden snapshot. E13 and [qual-5037.md](qual-5037.md) both require that decision to be retained rather than resolved by a generic parity port.

**Disposition**: REQUIRED / unresolved. The 5m conversation tail is intact and fixture-pinned; the source head's unconditional 1h tail is not adopted. The upstream golden snapshot and the upstream final-tool-results test have no fork counterpart, and the fork's own 5m-pinned tests and snapshot would have to change with any approved flip.

**Smallest remaining verifiable unit, owner**: Claude cache and pricing policy owner, coordinated with #2034 and Full Review #2331. One decision: the default conversation-tail TTL and its write-price budget. If 1h is approved, the flip surface is exactly the `prepareClaudeRequest` default, the `clientMessageCacheControl` selection, the OpenAI-to-Claude assistant anchor, the fork's 5m-pinned cache assertions, and the golden snapshot, plus an explicit decision on the absent `markFinalToolResults` behavior, which is new work rather than a flip. Do not change pricing-sensitive defaults through a generic parity port.

## #4774: fix(glm): omit redundant always-on thinking on Anthropic wire

Frozen head `a52768e910a8617e530bb27bc83281d45759bc52`, base `5ae63d22847e07042e235b40e1d926b65e509013`, 3 changed paths (E14). Prior credit: [9router-freeze-unresolved-evidence-22.md](9router-freeze-unresolved-evidence-22.md), E14 and [verify-frozen-5141-4774-preserved-policies-2034.md](verify-frozen-5141-4774-preserved-policies-2034.md).

**Correction to a prior receipt.** [verify-frozen-5141-4774-preserved-policies-2034.md](verify-frozen-5141-4774-preserved-policies-2034.md) recorded the residual as "`getCapabilitiesForModel("glm", "glm-5.3-flash").thinkingEfforts` is `null`, no exhaustive effort set is declared" and "`thinkingLevelsUnknown` is `undefined`". Both statements are **stale at the current baseline**. [open-sse/providers/capabilities.js](../../../open-sse/providers/capabilities.js) now declares `thinkingEfforts: ["low", "high", "max"]` for `glm-5.3-flash` with `thinkingFormat: "zai"` and `thinkingCanDisable: false`, and [tests/unit/glm-coding-effort-4774.test.js](../../../tests/unit/glm-coding-effort-4774.test.js) asserts that enum. The substance of the residual is unchanged, but the stated absence no longer holds and must not be cited as current.

**Current production wiring, read from source**

- [open-sse/translator/concerns/thinkingUnified.js](../../../open-sse/translator/concerns/thinkingUnified.js), the `zai` branch: the redundant `thinking: { type: "enabled" }` marker is written only when the model can disable thinking or the target format is not the Anthropic wire. For an always-on GLM model on the Anthropic wire the marker is omitted, which is the head's subject.
- The same file normalizes a disabled intent upstream of the branch: when a model cannot disable thinking, the intent becomes a minimal level rather than a disable, so it clamps to the floor instead of switching thinking off.
- The same file's Coding Plan mapping sets `reasoning_effort` to `low` for the `none`, `minimal` and `low` levels and to `max` for `xhigh` and `max` on `glm-5.3` and `glm-5.3-flash`.
- [open-sse/translator/concerns/thinking.js](../../../open-sse/translator/concerns/thinking.js) keeps the local budget map unchanged, with `medium` still at 8192.

**Literal fixture coverage**

- [tests/unit/glm-always-on-thinking.test.js](../../../tests/unit/glm-always-on-thinking.test.js) asserts the omitted marker, the preserved effort including the `none` intent, the Ark object effort, and that the native Z.ai marker is kept on the OpenAI transport.
- [tests/unit/glm-coding-effort-4774.test.js](../../../tests/unit/glm-coding-effort-4774.test.js) asserts the declared enum, the full intent by format by provider by model matrix, and that the literal 8192 budget survives with the output cap reconciled to 9216.
- [tests/unit/glm-5-3-flash-thinking-cannot-disable.test.js](../../../tests/unit/glm-5-3-flash-thinking-cannot-disable.test.js) asserts that no disable flag is ever emitted for GLM-5.3-Flash. That control asserts non-disableability, not the absence of an effort control, so it does not contradict the matrix above.
- [tests/unit/omni-glm-anthropic-thinking-budget.test.js](../../../tests/unit/omni-glm-anthropic-thinking-budget.test.js) is present.
- `tests/unit/glm-coding-effort-4774.test.js` entered the baseline through `fc0d7cdcdc6`; `tests/unit/glm-always-on-thinking.test.js` through `f427398291`.

**Absent relative to the source head**

- The source expects **no** effort control for GLM-5.3-Flash on the Anthropic wire. The fork still sends `reasoning_effort` for that model.
- The source removes an explicit 8192 budget. The fork preserves the literal budget and the local budget map.

**Disposition**: REQUIRED / unresolved for the whole head. The credited scoped slice is already present with direct evidence: the redundant always-on marker is omitted on the Anthropic wire, the `none` intent clamps to `low`, `xhigh` and `max` reach `max`, and the explicit 8192 budget survives with the output cap reconciled around it. The two remaining source facets are deliberate, documented divergences, not accidental gaps. Both fixtures state the boundary explicitly: Chat Completion evidence does not establish Anthropic endpoint acceptance, so the upstream Anthropic-wire expectation is neither adopted nor contradicted locally. Whole-head equivalence is unproved and no repeat marker implementation is warranted.

**Smallest remaining verifiable unit, owner**: GLM/thinking owner with root planning. One fact, not one edit: whether the Anthropic endpoint accepts the declared GLM-5.3-Flash effort enum. Until that is established, the upstream "no effort control on the Anthropic wire" expectation can be neither implemented nor refuted, and the local budget map must not be rewritten by a generic parity port.

---

## Composite-head ledger applicability

None of the seven assigned rows is a huge composite head. The recorded changed-path counts are 5, 10, 9, 6, 2, 4 and 3. There is no 300-path or 1208-path head in this scope ID set, so no incomplete hunk ledger applies here and none is claimed. The nearest composite heads in the frozen set, #5276 at 300 paths and #5266 at 1208 paths, are outside this scope ID set; their ledgers are untouched by this report and remain with the sync coordinator and its domain owners.

## Limits

- No product, test, script, manifest, setting, service, issue or pull request was changed. Only this report was written.
- No upstream intake, no fetch of a newer upstream head, no issue, no pull request, no live or provider call, no browser, no host signal, no service, no push and no merge was performed.
- The pinned upstream diff cache is not present in this checkout, so the source-side facet descriptions above are taken from the E12, E13 and E14 sections, which recorded them against the pinned heads recorded in the table above, and from the stored census. No diff was fetched, and no newer head was compared against. The pinned source content was not re-read line by line in this worker.
- The PR files API was not used. The stored census and the E-section records already fix the base and head for every row, and the census records `same_frozen_head` with the head equal to the frozen head for all seven.
- No test was executed in this worker. Every fixture named above was read as source text, and every behavior named above was read from product source. The only test evidence cited is the receipt text already recorded in the prior reports, including the historical #4959 SQLite failure and the historical #5731 gate failure, which remain historical.
- Prior passing and failing test results stay historical.
- The review merge lock, the Sign-in/provider claims, the UI ownership and the November 27 freeze are preserved. No deployment was performed.

## Validation

`timeout 295 node scripts/check-docs.mjs` exits 0 with `Documentation integrity checks passed.` It was run after this report was staged, so the new document is inside the `git ls-files` set the check reads. `git diff --cached --check` passed. These checks cover this document only.
