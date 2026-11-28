# Frozen UI, usage, and TTS qualification (2026-11-28)

Independent source comparison of four immutable `decolua/9router` compare diffs against local `4697907ce0b7563b720f70c60b11deecb3e4fd19`. Each diff was fetched with `gh api -H "Accept: application/vnd.github.v3.diff" repos/decolua/9router/compare/{base}...{head}`. Prior inventory rows that marked these heads "not applicable" or "pending" were not used as proof. No account, provider, or browser session was contacted.

Held-path check for every head: provider registry, combo routing, playground, catalog generators, `ModelsCard` implementation, modal components, and story inventory. A head overlaps a held path only when the frozen diff edits that path.

## Summary

| Head | Frozen base...head | Classification | What is already local | What is still missing |
| --- | --- | --- | --- | --- |
| [#5335](https://github.com/decolua/9router/pull/5335) | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...6d04174b0e26de70f7e60a4fb0ea6b6e4f211eed` | actual gap | Hide button, reset column, card-level Unlimited | Narrow stack layout; table Unlimited label |
| [#5323](https://github.com/decolua/9router/pull/5323) | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...6e91003d68b9f6cfbb314f66c1d6a65fd51a4d64` | actual gap | Gemini `*-tts` parse, TTS ping, TTS `ModelsCard` | OpenRouter speech-first order; one-segment model ids |
| [#5322](https://github.com/decolua/9router/pull/5322) | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...4017124784c0693cbbd7fc59c8a24cd401645472` | actual gap | Aggregate `latencyMs` / `ttftMs` and a different tok/s | Output-chunk window, max gap, ring reload of per-request rate |
| [#5010](https://github.com/decolua/9router/pull/5010) | `87a74e1bda3677193c6f71a7e2100c90311f0689...5fbca0f1568681a0c51cd87e9e7993745d082b47` | actual gap | SSE live overlay on the usage page | Live/pause toggle, `AnimatedNumber`, animation lifecycle |

## #5335

- Immutable compare: `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...6d04174b0e26de70f7e60a4fb0ea6b6e4f211eed` (118 lines, one file).
- Local reference: `4697907ce0b7563b720f70c60b11deecb3e4fd19`.
- Classification: **actual gap**.
- Frozen hunk: `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaTable.js` only. Below the `sm` breakpoint it wraps each row, puts the percentage and hide button on the name line (`sm:hidden`), makes the meter full width (`order-last w-full`), moves the reset countdown into that meter row, and hides the desktop reset column and desktop hide button (`hidden sm:block` / `hidden sm:inline-flex`). Unlimited still renders the word `Unlimited` and skips the meter. The hunk does not change sort, pagination, or the hide callback.

Local `QuotaTable.js` is a `DataTable`, not that flex row.

- Hide is present. `QuotaTable.js:144-149` adds a hide column when `onHideQuota` is a function, and `ProviderGroupCard.js:124` passes `handleHideQuota`. The control is `IconButton` with `label={`Hide quota ${quota.name}`}` and icon `visibility_off`. It is not split into a mobile control and a `sm:inline-flex` control.
- Reset is present. `QuotaTable.js:112-142` renders countdown, `Never expires`, a details link, and `N/A`. `formatResetTime` comes from `./utils`.
- Unlimited is present on the card, not on the table. `QuotaProgressBar.js:35-55` takes `unlimited`, prints `Unlimited`, and omits the meter. `quotaParsers.js:387-399` copies `unlimited` onto normalized rows for `opendesign-go`, `deeprelay`, and the generic fallback. `QuotaTable.js:76-110` never reads `quota.unlimited`. A window row still draws a meter and a percentage. A zero `total` is printed as `∞` inside the used/total string (`QuotaTable.js:95`), which is not the frozen `Unlimited` label.
- Narrow layout is absent. `QuotaTable.js` has no `sm:hidden`, `sm:flex-nowrap`, or `order-last`. `DataTable.jsx:77` puts the table in `overflow-x-auto`, so a narrow viewport scrolls the columns instead of stacking them.

Tests that touch this table do not cover the frozen classes. `tests/unit/quota-meter-2700.test.js:36-51` asserts bounded meters and that unreported, credit-balance, and spend rows omit the meter. `tests/unit/quota-meter-2700.test.js:30-34` asserts `Unlimited` on `QuotaProgressBar` only. No test renders the `sm:` stack or a table row with `unlimited: true`.

Held-path overlap: none. The frozen diff does not touch provider, combo, playground, catalog, `ModelsCard`, a modal, or a story.

Bounded next step: teach `QuotaTable` to treat `quota.unlimited` like the card (word `Unlimited`, no meter) and to stack name, percentage, hide, meter, and reset below `sm` without dropping the existing hide, reset, credit, spend, or merged-row behavior. Do not replace `DataTable` accessibility (`role="meter"`, caption, hide label) with the frozen class string.

## #5323

- Immutable compare: `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...6e91003d68b9f6cfbb314f66c1d6a65fd51a4d64` (194 lines, five files).
- Local reference: `4697907ce0b7563b720f70c60b11deecb3e4fd19`.
- Classification: **actual gap**. The credited custom-TTS port is in tree for Gemini, the dashboard models card, and the ping. The OpenRouter call order in the frozen head is not what local runs.

Frozen files: `open-sse/handlers/ttsProviders/gemini.js`, `open-sse/handlers/ttsProviders/openrouter.js`, `src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/page.js`, `src/app/api/models/test/ping.js`, `tests/unit/gemini-tts.test.js`. The compare contains no reload-policy hunk.

Present locally:

- Gemini. `open-sse/handlers/ttsProviders/gemini.js:21-37` has `MODEL_ID_PATTERN = /^gemini-[a-z0-9.\-]+-tts$/i` and, after the known-model loop, accepts an unknown `gemini-…-tts` id as the model and the remainder as the voice (default `Kore`). `tests/unit/tts-custom-models.test.js:45-74` sends `gemini-9.9-custom-tts` and `gemini-9.9-custom-tts/Puck` to `generateContent` with voice `Kore` or `Puck`. `tests/unit/gemini-tts.test.js:53-78` covers a catalogued `gemini-3.8-flash-tts` PCM wrap and a known model/voice pair. It does not itself assert an id outside the catalog.
- Ping. `src/app/api/models/test/ping.js:156-174` POSTs `{ model, input: "Test.", response_format: "mp3" }` to `/api/v1/audio/speech` with a 30s timeout and rejects a short or JSON body (`buf[0] === 0x7b`). `tests/unit/tts-custom-models.test.js:132-160` covers success and a JSON error body.
- Media-providers UI. `src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/page.js:124-133` keeps `ModelsCard` for every kind except `webSearch` and `webFetch`, including `tts`. `tests/unit/tts-custom-models.test.js:162-169` reads that source and asserts the `kind !== "tts"` exclusion is gone.
- Reload. The frozen diff does not define a reload policy, so none is missing from it. Local custom-model deletion refreshes in place: `src/app/(dashboard)/dashboard/providers/components/ModelsCard.js:331-338` drops acknowledged rows, dispatches `customModelChanged`, and calls `fetchData()`. That refresh is local behavior, not a port of a frozen hunk.

OpenRouter order does not match. Frozen `synthesize` calls `${BASE}/audio/speech` first and uses chat completions only when speech returns 404 or 405. Any other speech status throws. Local `open-sse/handlers/ttsProviders/openrouter.js:65-89` calls chat completions first (`stream: true`, `stream_options.include_usage`), and calls `synthesizeViaSpeechEndpoint` (`openrouter.js:33-50`) only when chat returns 400 and the message matches `/text-to-speech model/i`. A 404 or 405 from chat does not fall through. A speech success is never tried when chat returns 200. `openrouter.js:86-87` also refuses that fallback when the routing policy set `zdr` or `quantizations`. `tests/unit/tts-custom-models.test.js:76-129` locks this order: one chat call for `vendor/custom-tts`, and a second call to `/audio/speech` only after the text-to-speech refusal string.

`splitModelVoice` also differs for a single path segment. Frozen returns `{ ttsModel: input, voice: undefined }` whenever the trailing token is not a known voice on a 3+ segment id. Local `openrouter.js:19-26` does that only when `parts.length >= 2`. A one-segment id becomes `{ ttsModel: fallbackModel, voice: input }`, so a custom id with no slash is still read as a voice.

Held-path overlap: the frozen page hunk renders `ModelsCard` for TTS. It does not edit `ModelsCard`, a provider registry file, combo routing, playground, a catalog generator, a modal, or a story. Local `TtsExampleCard.stories.jsx` is outside this diff.

Bounded next step: do not make `/audio/speech` the primary OpenRouter call. The local chat-first path exists so the SSE usage receipt survives (`openrouter.js:1-7` and `93-148`). If speech-only coverage is required, add the frozen 404/405 case as an extra fallback after the current 400 refusal check, and treat a one-segment id that is not a known voice as the model. Leave Gemini, ping, and the TTS `ModelsCard` condition as they are.

## #5322

- Immutable compare: `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...4017124784c0693cbbd7fc59c8a24cd401645472` (689 lines, ten files).
- Local reference: `4697907ce0b7563b720f70c60b11deecb3e4fd19`.
- Classification: **actual gap**.
- Frozen behavior: stamp TTFT, last token, and max gap on parsed output chunks (`isOutputChunk` in `open-sse/utils/streamHelpers.js`), not on the first network byte. `latency.generation` is first output chunk to last output chunk. `outputTokensPerSecond` is `Math.round((outTok - 1) * 1000 / generation)` and returns null when `generation` is missing or `outTok <= 1`. That object is stored on the usage row as `meta.latency`, reloaded into the recent ring, and shown as tok/s plus max gap in `RequestDetailsTab` and as a tok/s column in `UsageStats`.

Aggregate latency is local, and it is a different measurement.

- `src/lib/db/repos/usageRepo.js:517-523` sums `latencyMs`, `ttftMs`, sample counts, and `timedCompletionTokens` (`latencyMs > ttftMs`).
- `src/shared/utils/usageFormat.js:19-27` `deriveLatencyRates` divides summed output tokens by summed decode time. `OverviewCards.js:55` shows that as `Output speed`.
- `open-sse/utils/generationThroughput.js:22-39` `tokensPerSecond` is `outputTokens / (generationMs / 1000)` where generation is total minus TTFT, with a 250ms floor and a 5000 tok/s ceiling. It does not subtract the first token and does not read a first-to-last output window. `tests/unit/generation-throughput.test.js` covers that helper.
- `open-sse/utils/stream.js:542-545` and `stream.js:1701` set `ttftAt` on the first transformed byte. `open-sse/handlers/chatCore/streamingHandler.js:343-346` stores only `{ ttft, total }`. There is no `generation`, `maxGap`, `firstTokenAt`, or `isOutputChunk` in `open-sse/`.
- `open-sse/handlers/chatCore/requestDetail.js:113-137` `formatDoneLine` has TTFT and token counts. It has no `MAX GAP` and no `(N tok/s)`. `saveUsageStats` at `requestDetail.js:216-217` writes `latencyMs` and `ttftMs` columns, not `meta.latency`.
- Ring reload does not restore a per-request rate. `usageRepo.js:257-262` selects `meta` but keeps only `completedAt`. `getActiveRequests` at `usageRepo.js:491-501` maps prompt, completion, and cached tokens. It does not set `outputRate`.
- `RequestDetailsTab.js:127-138` `getTokensPerSecond` uses `(latency.total - latency.ttft)` and every output token. The list cell (`RequestDetailsTab.js:359-366`) and the detail latency line (`RequestDetailsTab.js:467-471`) print that figure. Neither prints `latency.maxGap`.
- Recent requests have no tok/s column. `RequestsPanel.jsx:54-65` columns are status, model, API key, In / Out, cache, and when. `UsageStats.js` no longer owns that table; it passes `stats.recentRequests` into `RequestsPanel` (`UsageStats.js:415`).

No local test matches `tests/unit/stream-output-timing.test.js` or `tests/unit/recent-requests-output-rate.test.js`. A search for `isOutputChunk`, `maxGapMs`, and `outputTokensPerSecond` returns no local definitions.

Held-path overlap: none. The frozen `saveUsageStats` signature adds `latency`. Local `requestDetail.js:176` already accepts `latency` and also `comboId` / `comboName`. The frozen diff does not change combo selection, provider registry, playground, catalog, `ModelsCard`, a modal, or a story.

Bounded next step: add output-chunk timing (`isOutputChunk`, `generation`, `maxGap`) beside the existing `ttft`/`total` stamps, persist that object where `ensureRingInitialized` can reload it, and show per-request tok/s and max gap. Keep `deriveLatencyRates` and `tokensPerSecond` as the aggregate and response-usage figures. Do not replace them with `(outTok - 1) / generation`.

## #5010

- Immutable compare: `87a74e1bda3677193c6f71a7e2100c90311f0689...5fbca0f1568681a0c51cd87e9e7993745d082b47` (269 lines, four files).
- Local reference: `4697907ce0b7563b720f70c60b11deecb3e4fd19`.
- Classification: **actual gap**.
- Frozen behavior: new `src/shared/components/AnimatedNumber.js` eases a number over 600ms with `requestAnimationFrame` and ease-out cubic, snaps when `prefers-reduced-motion` matches or the delta exceeds `snapAfter`, and cancels the frame on cleanup. `OverviewCards` animates request and token counts (`snapAfter` 2_000_000) and snaps cost (`snapAfter` 0.005). `UsageStats` adds `liveMode`, off by default. While on, it polls `GET /api/usage/stats?period=` every 2500ms with `cache: "no-store"`, skips `document.hidden`, aborts the in-flight request on cleanup, and catches up on `visibilitychange`. The button is `aria-pressed`. The existing SSE effect is left in place for active and recent requests. The barrel exports `AnimatedNumber`.

SSE live overlay is local. It is not the frozen toggle.

- `UsageStats.js:214-248` opens `EventSource(/api/usage/stream?period=…)` for the current period and writes `liveOverlayRef` (`activeRequests`, `activeSessions`, `recentRequests`, `errorProvider`, `pending`). Preset periods replace `stats` with the SSE payload (`UsageStats.js:234-236`). Custom ranges keep the REST body and merge the overlay through `mergeUsageResponse` (`src/shared/utils/requestFreshness.js:16-18`). Cleanup sets `closed` and `es.close()`. There is no `liveMode`, no 2500ms interval, no `document.hidden` skip, and no Live button. `UsageStats.js:113-135` state has no pause flag.
- `src/shared/ui/v5/usage/ReviewUsageStats.jsx:217-238` repeats that SSE overlay. It also has no live toggle and no `AnimatedNumber`.
- `OverviewCards.js:32-56` renders six static `StatCard`s, including aggregate output speed. Values are `fmt` / `formatCompactToken` / `formatTps` strings, not animated. `src/shared/components/index.js:1-47` does not export `AnimatedNumber`. No `AnimatedNumber.js` file exists.
- Animation lifecycle from the frozen component is absent on these counters. Quota meters use `motion-reduce:transition-none` (`QuotaTable.js:100`, `QuotaProgressBar.js:51`). That is bar width, not counter easing, and it does not implement snap-after or rAF cancellation.

Tests for the overlay: `tests/unit/g2-requestspanel-feedback.test.js:53` ("keeps a custom date range authoritative while SSE updates its live overlay"), `tests/unit/usage-stats-sse-refresh.test.js`, and `tests/unit/v5-usage-preservation.test.js`. None assert a live toggle, `aria-pressed`, a 2500ms poll, or an animated number.

Held-path overlap: none. The frozen files are `OverviewCards.js`, `AnimatedNumber.js`, `UsageStats.js`, and `src/shared/components/index.js`. No provider, combo, playground, catalog, `ModelsCard`, modal, or story file is in the diff.

Bounded next step: add an opt-in stats poll and `AnimatedNumber` on top of the current SSE overlay. Default the toggle off. Honor `prefers-reduced-motion` and the frozen snap thresholds. Do not remove `EventSource` or the custom-range merge in `UsageStats.js:214-248`.

## Method

Compared on `4697907ce0b7563b720f70c60b11deecb3e4fd19` before this report commit. Codegraph had no index in this worktree (`codegraph status`: `initialized: false`), so symbol checks used `rg` against the named files. Classifications are `implemented`, `actual gap`, or `unresolved`. All four heads resolved to a file-level comparison. Nothing above is unresolved.
