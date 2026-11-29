# Frozen 9router PR dispositions 1–25

This report covers only immutable snapshot `rows[0:25]`, defined at `2026-11-27T23:49:25.752045+00:00`. The snapshot was read from the coordinator checkout at `/home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/freeze-inputs/9router-open-pr-freeze.json`; this worktree has no local copy. All 25 heads and bases match the supplied pins. Frozen upstream default is `master` at `5ae63d22847e07042e235b40e1d926b65e509013`.

Local inspection uses HEAD `e08b599d9349ddfec960b6b0cbe847ac555768e5`. The existing local `origin/main` ref is `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`; it was not refreshed. Existing exact-head report rows are reused. Their historical test results are attributed evidence, not tests rerun by this pass. Provider-only exclusions are reopened wherever the complete behavior lacks a justified disposition.

| Row | Source PR | Full head SHA | Disposition | Evidence or concrete remaining gap |
| ---: | --- | --- | --- | --- |
| 1 | [#5906](https://github.com/decolua/9router/pull/5906) | `409f7623346382a3d544d0f32bf559d409e7a3fe` | unresolved | [Lane E, row E1](1072-nov27-e.md#final-dispositions) and [post-2690 row parity-spend-observability-review](1072-1073-post-2690-dispositions.md) exclude spend budgets, price presentation and metrics by lane. That is not a whole-PR disposition under this freeze. The 56-file pinned comparison adds UTC day/month spend enforcement with a spend cache, pricing eligibility and overrides, API-key DB schema/repositories and API controls, endpoint/provider price UI, OpenTelemetry counters and gauge, metrics authentication/export configuration and startup hooks, dependencies, screenshots and tests. Local `src/sse/services/apiKeyPolicy.js` already enforces windowed budgets and lifetime costs, but equivalence of pricing eligibility, resets, refusal formats and metrics is unproved. Root target: compare `src/sse/services/keySpendLimit.js` with local policy and limit services, then independently plan DB/API/UI/pricing/observability behavior. Test targets: upstream key-spend-limit, key-limit-api/db/view/metrics, key-pricing, pricing-resolve/source and otel-metrics-config/recording suites. No performance exclusion or zero-gap claim is reused. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...409f7623346382a3d544d0f32bf559d409e7a3fe). |
| 2 | [#5904](https://github.com/decolua/9router/pull/5904) | `b2b7ce1c6f9437ea344c9e05d1cd743d79892eea` | already present | [Streaming review, per-head #5904 row](parity-stream-usage-review.md#per-head-final-dispositions) establishes the existing #5890 terminal hold and single completion. [Alias port, Behavior and Evidence](parity-stream-cache-creation-alias.md#behavior) closes the top-level cache-creation gap with inline/trailer gateway fixtures and 36 passing tests. [Post-2690 section 1, item 1](1072-1073-post-2690-dispositions.md) records the nonstreaming alias follow-up landed in local PR #2690, merge `29490b783e83176d4d6a4162f76ee3dc79db66ea`. Both files in the immutable comparison concern this translator and its trailer regression suite. Finite nonnegative numeric validation and canonical-field precedence deliberately replace upstream coercion of numeric strings, booleans and objects, as documented in the alias report. No second terminal state machine is required. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...b2b7ce1c6f9437ea344c9e05d1cd743d79892eea). |
| 3 | [#5903](https://github.com/decolua/9router/pull/5903) | `6a8ac8414c04ceb647cfc7de3995b41a31ce1568` | already present | [1072-nov27-d.md, row 5](1072-nov27-d.md). [openai-responses.js](../../../open-sse/translator/request/openai-responses.js) already maps `text.format` (`json_schema` and `json_object`) to `response_format` and deletes `text`, covered by [port9r-structured-output-4667.test.js](../../../tests/unit/port9r-structured-output-4667.test.js). |
| 4 | [#5902](https://github.com/decolua/9router/pull/5902) | `6350bfd1be680684c18e8df8354cf5317ff71434` | ported | [1072-nov27-d.md, row 4 and follow-up](1072-nov27-d.md). Updated `normalizeCodeBuddyResponse` in [codebuddy-protocol.js](../../../open-sse/executors/codebuddy-protocol.js) on top of [sseFrames.js](../../../open-sse/utils/sseFrames.js) to strip `content-encoding`, deduplicate `[DONE]`, and emit one terminal `stop`/`tool_calls` chunk before `[DONE]` when a clean stream omitted `finish_reason`. Verified by [port9r-codebuddy-sse-finish-5902.test.js](../../../tests/unit/port9r-codebuddy-sse-finish-5902.test.js). |
| 5 | [#5901](https://github.com/decolua/9router/pull/5901) | `f4e2d490fc31739eb3c163538f78ed93b835f182` | port candidate | [Batch d, row 3](1072-nov27-d.md) records the backend deployment-pool port and `tests/unit/port9r-azure-deployment-pool-5901.test.js`, but explicitly omits the modal UI. The eight-file pinned comparison also adds `AzureDeploymentPoolFields.js`, add-key pool serialization, edit initialization/save, and empty-pool validation. Local `src/shared/components/EditConnectionModal.js` has no `deploymentMode` control and the shared upstream fields component is absent. The candidate is the remaining add/edit experience, not another routing port. Targets: local Azure add-key form and EditConnectionModal, with save/reopen, fixed/pool switching, comma deduplication and empty-pool tests. Existing backend coverage remains reusable; UI parity is unproved. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...f4e2d490fc31739eb3c163538f78ed93b835f182). |
| 6 | [#5900](https://github.com/decolua/9router/pull/5900) | `063df102846fa0ca10e844e6035bb2ab3e8e4f59` | ported | [1072-nov27-d.md, row 2](1072-nov27-d.md). Added `withCompatibleVision` in [modelCatalogSources.js](../../../src/shared/models/modelCatalogSources.js) and prefixed-id live capability enrichment in [modelListCore.js](../../../src/shared/models/modelListCore.js). Dispatch-time modality probing was already present in [nodeModalities.js](../../../open-sse/providers/nodeModalities.js) ([port9r-node-modalities-5818.test.js](../../../tests/unit/port9r-node-modalities-5818.test.js)). Verified by [port9r-compatible-vision-metadata-5900.test.js](../../../tests/unit/port9r-compatible-vision-metadata-5900.test.js). |
| 7 | [#5899](https://github.com/decolua/9router/pull/5899) | `40c1947a1244cc31d070c2685dd1ae1ef0b485f7` | ported | [1072-nov27-d.md, row 1](1072-nov27-d.md). Added `getResponsesEventError` and `claudeResponsesError` in [error.js](../../../open-sse/utils/error.js), failed Responses SSE recording in [streamToJsonConverter.js](../../../open-sse/transformer/streamToJsonConverter.js), forced-SSE error surfacing in [sseToJsonHandler.js](../../../open-sse/handlers/chatCore/sseToJsonHandler.js), and flat `error` stream frame interception in [stream.js](../../../open-sse/utils/stream.js). Verified by [port9r-claude-responses-failures-5899.test.js](../../../tests/unit/port9r-claude-responses-failures-5899.test.js). |
| 8 | [#5898](https://github.com/decolua/9router/pull/5898) | `69b57b47b8cc8a7dbee29f71edfcf9b6a33f125a` | ported | [1072-nov27-c.md, row 5](1072-nov27-c.md). `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js` now exports `getQuotaAvailability` and `getEarliestQuotaResetTime` and preserves relative order for undated accounts after dated ones in `sortVisibleConnections`. `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js` excludes accounts with unknown/unreported quota from bulk Enable available and Disable empty actions and disables Expiring when no reset times exist; its single-render `quota.message` banner and [misc.js](../../../open-sse/services/usage/misc.js) spend/estimate fallback were already intact. Regression coverage in [port9r-5898-unreported-quota-availability.test.js](../../../tests/unit/port9r-5898-unreported-quota-availability.test.js). |
| 9 | [#5897](https://github.com/decolua/9router/pull/5897) | `fcdebe2088d32a9389d53aa316a86535a037f243` | ported | [1072-nov27-c.md, row 4](1072-nov27-c.md). `startCodexProxy` in [server.js](../../../src/lib/oauth/utils/server.js) now binds `0.0.0.0` when `CODEX_OAUTH_CALLBACK_BIND_ALL=true` and keeps `127.0.0.1` by default, while retaining the existing `isLoopbackOrigin` HTTP 403 guard on callback routes. Documented in [codex.mdx](../../../docs/providers/codex.mdx) and [environment.mdx](../../../docs/reference/environment.mdx); regression coverage in [port9r-5897-codex-oauth-callback-bind.test.js](../../../tests/unit/port9r-5897-codex-oauth-callback-bind.test.js). |
| 10 | [#5896](https://github.com/decolua/9router/pull/5896) | `aff7f53670f8e1f7b12e476982e034662a585a96` | unresolved | [Batch c, row 3](1072-nov27-c.md) records managed-venv and execFileSync alternatives to pipx probing, but excludes the Token Saver behavior. The four-file comparison resolves the Headroom executable symlink before finding adjacent Python, invokes Python safely, and retains the final extras install/uninstall log while ignoring stale poll responses. Local `src/lib/headroom/detect.js` and `pythonEnv.js` use a managed venv; the local Token Saver is `TokenSaverClient.jsx`, so a missing upstream .js filename proves nothing. Root target: establish whether pipx installs are supported and compare local extras polling/final-log behavior. Tests: symlinked executable with spaces, install/uninstall success/failure, stale response after final refresh or unmount. The two upstream Headroom test files belong to this same unresolved scope. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...aff7f53670f8e1f7b12e476982e034662a585a96). |
| 11 | [#5895](https://github.com/decolua/9router/pull/5895) | `75af2797f43e094b8643c21a2ae0f57547576e81` | unresolved | [Batch c, row 2](1072-nov27-c.md) records GLM hyphen normalization and `tests/unit/port9r-5895-hyphenated-glm-limits.test.js`. The six-file comparison additionally increments catalog schema version to 3, indexes limits for non-registry models.dev gateways, selects the compatible connection public alias for catalog lookup, and tests provider scope and combo context. Absence of upstream catalogOverride.js and modelCatalog/sync.js does not justify excluding those behaviors. Root target: local `src/shared/models/modelListCore.js` and model metadata loaders. Test a custom gateway alias with provider-specific limits, two gateways sharing an ID, combo context publication and stale persisted catalog data. GLM behavior is closed; the catalog pipeline adaptation remains unproved. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...75af2797f43e094b8643c21a2ae0f57547576e81). |
| 12 | [#5894](https://github.com/decolua/9router/pull/5894) | `fe19cd2c702c586493bdc1c9ae39e3fd3d931818` | ported | [1072-nov27-c.md, row 1](1072-nov27-c.md). [antigravity.js](../../../open-sse/executors/antigravity.js) now awaits `getGeminiThoughtSignature` from [thoughtSignatureStore.js](../../../open-sse/services/thoughtSignatureStore.js) in `AntigravityExecutor.execute` before dispatch on non-image requests, restoring persisted SQLite tool-call signatures on a cold RAM cache while preserving explicit non-default signatures, model-family scoping, and input immutability. Regression coverage in [port9r-5894-antigravity-persisted-signatures.test.js](../../../tests/unit/port9r-5894-antigravity-persisted-signatures.test.js). |
| 13 | [#5891](https://github.com/decolua/9router/pull/5891) | `5996db2122ff6bce5ec9dd11262dbe91893f50d0` | port candidate | [Batch b, row 4](1072-nov27-b.md) excludes dashboard locale persistence only by lane. The six-file comparison reads supported localStorage preference before a safely decoded cookie, checks locale POST success before saving, and shares preference logic across runtime, header, switcher and profile. Local runtime.js and LanguageSwitcher.js still read LOCALE_COOKIE directly. Targets: `src/i18n/runtime.js`, a shared preference helper, both controls and profile initialization. Test targets: localStorage precedence, blocked storage, malformed cookie, failed POST, reload and hydration. The upstream locale-preference suite supplies the cases; no browser proof is claimed. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...5996db2122ff6bce5ec9dd11262dbe91893f50d0). |
| 14 | [#5890](https://github.com/decolua/9router/pull/5890) | `f5417e79e9c5a35f4c2a408cbce6a5a2a3bc8b2f` | ported | [1072-nov27-b.md, row 3](1072-nov27-b.md). [stream.js](../../../open-sse/utils/stream.js), [openai-to-claude.js](../../../open-sse/translator/response/openai-to-claude.js), and [usageTracking.js](../../../open-sse/utils/usageTracking.js) defer direct OpenAI-to-Claude terminal events when `finish_reason` lacks valid usage (regardless of `parsed.id` or `providerBody`), attach trailing usage-only cache counts without padding measured usage, clamp negative uncached `input_tokens` to 0, preserve estimated fallback when no trailer arrives, and finalize after the bounded 3 s wait. Regression coverage in [port9r-5890-claude-stream-usage.test.js](../../../tests/unit/port9r-5890-claude-stream-usage.test.js). |
| 15 | [#5889](https://github.com/decolua/9router/pull/5889) | `75b6879cf1814653718ba330f845642ff37fd3af` | ported | [1072-nov27-b.md, row 2](1072-nov27-b.md). [minimaxCodeBudget.js](../../../open-sse/services/minimaxCodeBudget.js) and [minimax-code.js](../../../open-sse/executors/minimax-code.js) now support `MINIMAX_CODE_RESPONSE_HEADERS_TIMEOUT_MS`, pass `headerTimeoutMs` through `requestPolicy` so delayed headers are not aborted at the 60 s `FETCH_CONNECT_TIMEOUT_MS` default, and report the elapsed response-headers limit on connect timeout. [base.js](../../../open-sse/executors/base.js) surfaces `sender.timeoutReason` even when `fetch` rejects with a generic `AbortError`. Documented in [minimax-code.mdx](../../../docs/providers/minimax-code.mdx); regression coverage in [port9r-5889-minimax-header-timeout.test.js](../../../tests/unit/port9r-5889-minimax-header-timeout.test.js). |
| 16 | [#5888](https://github.com/decolua/9router/pull/5888) | `d9655fcaf3700d26bc84a1ffede09eed9f1f72be` | ported | [1072-nov27-b.md, row 1](1072-nov27-b.md). [firecrawl.js](../../../open-sse/providers/registry/firecrawl.js) already pointed at `/v2/scrape`, and now restricts `fetchConfig.formats` to `["markdown", "html"]`. [fetch/index.js](../../../open-sse/handlers/fetch/index.js) enforces those Firecrawl v2 formats locally even when `providerConfig.formats` is omitted and reads `d[fmt]` instead of falling back from `markdown` to `html`. Regression coverage in [port9r-5888-firecrawl-v2-formats.test.js](../../../tests/unit/port9r-5888-firecrawl-v2-formats.test.js). |
| 17 | [#5887](https://github.com/decolua/9router/pull/5887) | `9117f9e12c020cc502c797daefbe4566093d2df9` | unresolved | [Batch b, row 5](1072-nov27-b.md) justifies keeping the deliberate #5604 keyless Keenable integration instead of replacing it with an API-key-only provider. That resolves the competing auth design, not every hunk. The 12-file comparison also adds search/fetch request and response handling, redirect refusal, provider test/validation changes, skill instructions, registry generation, alias baseline data and tests. In particular `src/app/api/providers/validate/route.js` adds generic `cfg.validateMethod || cfg.method` selection, which may affect other providers. Root targets: compare that generic method behavior with local providerProbe.js and compare keyless search/fetch error and redirect handling. Tests: GET validation overriding POST transport, upstream 3xx refusal, malformed fetch result and search domain/offset restrictions. Registry, skills and baseline changes are supporting artifacts, not authorization to modify local baselines. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...9117f9e12c020cc502c797daefbe4566093d2df9). |
| 18 | [#5885](https://github.com/decolua/9router/pull/5885) | `5cea59eb73b482a3bcf652391064564200486090` | already present | [1072-nov27-b.md, row 6](1072-nov27-b.md). Upstream makes no transport code change and only updates absent `gitbook/content/en/integration/codex.md` and `gitbook/content/en/providers/subscription.md` plus a test pinning `parallel_tool_calls: false` on Responses Lite. [codex.js](../../../open-sse/executors/codex.js) already sets `parallel_tool_calls = false` on non-delegation Responses Lite requests, covered by [codex-parity-pass.test.js](../../../tests/unit/codex-parity-pass.test.js). |
| 19 | [#5884](https://github.com/decolua/9router/pull/5884) | `d363dd0365d6ba523d97dead76180e5127d05cbb` | port candidate | [Batch b, row 7](1072-nov27-b.md) and [post-2690 parity-cache-ttl row](1072-1073-post-2690-dispositions.md) are superseded for backend status by [backend report, Limits and upstream differences](claude-cache-ttl-backend-nov27.md#limits-and-upstream-differences). Commit `59c4cfb6b84bc8cc30fc68948cb1cef1c654233c` implements TTL environment/setting parsing, persisted-setting precedence, dispatch/translator plumbing and native passthrough with focused tests. The 12-file comparison also contains dashboard controls, endpoint choices, settings defaults, README/env documentation, translator signatures and a transport test adjustment. The dashboard control remains explicitly pending. Root target: local TokenSaverClient.jsx plus its endpoint choices, with save/reload and environment-vs-persisted-setting tests. The [anchor scope report, disposition and helper provenance](parity-claude-cache-anchor-scope.md) justifies preserving local default anchors and caller-marker handling: speculative final-user-turn injection predates #5884 and is deliberately rejected. Its six-file, 85-test verification is reusable; the helper name is not itself a missing feature. The remaining #5884 candidate is the dashboard control and its documentation, not automatic final-tool-result injection. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...d363dd0365d6ba523d97dead76180e5127d05cbb). |
| 20 | [#5882](https://github.com/decolua/9router/pull/5882) | `dd67a0af2d579f9ed860eecba007c2598ae8fedb` | port candidate | [Evening final rows](1072-nov26-eve-port.md), #5882 key validation, TLS, and Toolbox/model/Cowork rows, close only key validation and the curve mismatch: local proxyFetch.js does not pin X25519, so P-256 is already available. The 20-file comparison also adds fixed-host HTTPS transport and redirect refusal, Toolbox search/fetch and result/error normalization, static and live chat-only models, Cowork catalog merge/dedup and permission lists, skill descriptions, provider image, generated registry/snapshots and tests. The earlier new-feature exclusion is not applicable to this whole-PR freeze. Root targets: registry/aimlapi.js, provider model resolver, search/fetch handlers and cowork-mcp-registry route. Tests: key rejection, allowed host and redirect policy, tool failure/Markdown output, model-type filtering and catalog URL dedup/permissions. Reuse the existing key-validation test; do not infer host-lock parity from the curve policy. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...dd67a0af2d579f9ed860eecba007c2598ae8fedb). |
| 21 | [#5881](https://github.com/decolua/9router/pull/5881) | `5988681ab069c5dde4617054ceb1fb6d4ccda4ff` | already present | [1072-nov26-eve.md, row New head #5881](1072-nov26-eve.md). [Capabilities](../../../open-sse/providers/capabilities.js) uses the 200000-token constant in [Command Code configuration](../../../open-sse/config/commandcode.js); [test](../../../tests/unit/port9r-commandcode-max-tokens-4691.test.js) checks the published cap. |
| 22 | [#5880](https://github.com/decolua/9router/pull/5880) | `0fb48268c278b734f2205b05476d8afeadbe8d2d` | already present | [Evening intake, New head #5880](1072-nov26-eve.md) excluded accounting by lane. Its two-file pinned comparison instead matches the existing [November 22 verification, #4772 row](1072-nov22-verify-9e05.md): canonicalizeUsage folds cache onto exclusive input_tokens instead of an already folded prompt_tokens. Local `open-sse/utils/usageTracking.js` computes basePrompt from input_tokens for exclusive-cache usage. An offline node assertion in this pass confirmed `{prompt_tokens:330,input_tokens:100,completion_tokens:7,cache_read_input_tokens:200,cache_creation_input_tokens:30}` yields prompt 330, cached 200, creation 30 and total 337. Upstream claude-usage-double-count tests cover this accounting behavior. This is executed local numeric proof, not a live-provider claim. [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...0fb48268c278b734f2205b05476d8afeadbe8d2d). |
| 23 | [#5879](https://github.com/decolua/9router/pull/5879) | `5ab5ae5ec3cc6335fc18b7e31ec3c3b05fa815ff` | ported | [1072-nov26-eve.md, row New head #5879](1072-nov26-eve.md). [Cloaking](../../../open-sse/utils/claudeCloaking.js) normalizes repeated suffixes in declared tool history, references and choices, and recovers stacked suffixes on fallback. [Regression test](../../../tests/unit/port9r-5879-cloak-history.test.js). |
| 24 | [#5878](https://github.com/decolua/9router/pull/5878) | `ae751718094377841d85e0cba2edb58d4db5aa82` | already present | [1072-nov26-eve-port.md, row #5878](1072-nov26-eve-port.md). Upstream converts an injected provider effort to `output_config.effort` on Claude native passthrough and leaves explicit client thinking or effort alone. Locally, [provider model config](../../../open-sse/config/providerModels.js) skips the unlevelled-thinking rewrite on passthrough, and [chat core](../../../open-sse/handlers/chatCore.js) runs `applyThinking` on the passthrough body before `normalizeClaudePassthrough`. The upstream cases were ported as a [regression test](../../../tests/unit/port9r-5878-claude-passthrough-provider-effort.test.js); it passed on unchanged code. |
| 25 | [#5877](https://github.com/decolua/9router/pull/5877) | `5179f915178c8d4556a297473f56a3f9eea2bc61` | ported | [1072-nov26-pm.md, row Open PR fetch #5877](1072-nov26-pm.md). [The registry](../../../open-sse/providers/registry/commandcode.js) now includes the three DeepSeek V4.1 Flash IDs. [The picker](../../../src/shared/components/ModelSelectModal.js) prefers the connected account catalog when available and falls back to the registry when it is empty. [The focused test](../../../tests/unit/port9r-commandcode-catalog-5877.test.js) exercises both paths and the fallback IDs. |

## Counts and limits

Exactly 25 unique source PRs and 25 full 40-character head SHAs are recorded. Counts are 11 ported, 6 already present, 4 port candidates and 4 unresolved. There are no whole-PR not-applicable rows. Seventeen rows have reusable behavioral dispositions; eight remain open for root planning. Candidate and unresolved rows are not done, and this report does not assert that the finite release boundary has been met.

Immutable GitHub base-to-head comparisons were read sequentially for #5906, #5904, #5901, #5896, #5895, #5891, #5887, #5884, #5882 and #5880. Each returned fewer than 300 changed files. No latest-PR diff, default-head query, provider call or GitHub write was used. The private comparison cache is `/var/tmp/durindoor-freeze-6b3MRC/diff-<PR>.json`; immutable comparison links above remain the source reference after that temporary cache expires. Binary screenshot and provider-image contents were not rendered. Their paths are included in the inventories below, but visual proof remains unavailable. The initial git object lookup for #5906 failed because the local partial clone could not obtain that upstream object; immutable API comparisons supplied the source instead.

Full runtime parity, UI behavior, complete test-suite execution and exact-current-main parity are not newly proved here. Only the #5880 accounting assertion ran locally. Dependencies were not installed or modified. No implementation, baseline, Omni disposition or post-freeze backlog work belongs to this unit. After release, later work belongs to one tracker backlog list; this report starts none.

## Complete changed-path inventories for open rows

These inventories keep supporting files and non-provider behavior visible. Each block comes from its pinned comparison, not a PR title. Test targets above are planning targets unless an existing report explicitly records their execution.

### #5906, 56 paths

```text
.env.example
.github/issue-assets/key-spend-limit-and-price-override/01-cost-limit-off.png
.github/issue-assets/key-spend-limit-and-price-override/02-confirm-popup-all-priced.png
.github/issue-assets/key-spend-limit-and-price-override/03-confirm-popup-unpriced.png
.github/issue-assets/key-spend-limit-and-price-override/04-cost-limit-greyed-unpriced.png
.github/issue-assets/key-spend-limit-and-price-override/05-cost-limit-on-enforced.png
.github/issue-assets/key-spend-limit-and-price-override/06-price-chip-unpriced.png
.github/issue-assets/key-spend-limit-and-price-override/07-price-card-unpriced.png
.github/issue-assets/key-spend-limit-and-price-override/08-price-card-override.png
.github/issue-assets/key-spend-limit-and-price-override/09-price-chip-after-override.png
open-sse/config/pricingSources.js
open-sse/config/runtimeConfig.js
open-sse/handlers/chatCore.js
open-sse/handlers/chatCore/requestDetail.js
open-sse/providers/pricing.js
package.json
src/app/(dashboard)/dashboard/endpoint/EndpointPageClient.js
src/app/(dashboard)/dashboard/endpoint/components/KeyLimitControls.js
src/app/(dashboard)/dashboard/providers/[id]/ModelRow.js
src/app/(dashboard)/dashboard/providers/[id]/page.js
src/app/api/keys/[id]/route.js
src/app/api/keys/route.js
src/app/api/pricing/resolve/route.js
src/app/metrics/route.js
src/instrumentation.js
src/lib/db/index.js
src/lib/db/repos/apiKeysRepo.js
src/lib/db/repos/pricingRepo.js
src/lib/db/repos/usageRepo.js
src/lib/db/schema.js
src/lib/localDb.js
src/lib/observability/metrics.js
src/lib/observability/metricsConfig.js
src/shared/components/PriceCard.js
src/shared/components/PriceChip.js
src/shared/components/index.js
src/shared/constants/keyAccess.js
src/shared/utils/keyAccess.js
src/shared/utils/keyLimit.js
src/shared/utils/keyLimitView.js
src/shared/utils/keyPricing.js
src/shared/utils/priceChipView.js
src/sse/services/keyAccess.js
src/sse/services/keySpendLimit.js
tests/unit/key-limit-api.test.js
tests/unit/key-limit-db.test.js
tests/unit/key-limit-metrics.test.js
tests/unit/key-limit-view.test.js
tests/unit/key-limit.test.js
tests/unit/key-pricing.test.js
tests/unit/key-spend-limit.test.js
tests/unit/otel-metrics-config.test.js
tests/unit/otel-metrics-recording.test.js
tests/unit/price-chip-view.test.js
tests/unit/pricing-resolve.test.js
tests/unit/pricing-source.test.js
```

### #5901, 8 paths

```text
open-sse/executors/azure.js
open-sse/providers/azureDeployment.js
src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js
src/app/api/v1/models/route.js
src/shared/components/AzureDeploymentPoolFields.js
src/shared/components/EditConnectionModal.js
src/sse/services/auth.js
tests/unit/azure-deployment-pool.test.js
```

### #5896, 4 paths

```text
src/app/(dashboard)/dashboard/token-saver/TokenSaverClient.js
src/lib/headroom/detect.js
tests/unit/headroom-detect.test.js
tests/unit/headroom-pipx.test.js
```

### #5895, 6 paths

```text
open-sse/providers/capabilities.js
open-sse/providers/catalogOverride.js
src/app/api/v1/models/route.js
src/lib/modelCatalog/sync.js
tests/unit/model-catalog-scope.test.js
tests/unit/v1-models-combo-context.test.js
```

### #5891, 6 paths

```text
src/app/(dashboard)/dashboard/profile/page.js
src/i18n/preference.js
src/i18n/runtime.js
src/shared/components/HeaderLanguage.js
src/shared/components/LanguageSwitcher.js
tests/unit/locale-preference.test.js
```

### #5887, 12 paths

```text
open-sse/handlers/fetch/index.js
open-sse/handlers/search/callers.js
open-sse/handlers/search/index.js
open-sse/handlers/search/normalizers.js
open-sse/providers/registry/index.js
open-sse/providers/registry/keenable.js
skills/9router-web-fetch/SKILL.md
skills/9router-web-search/SKILL.md
src/app/api/providers/[id]/test/testUtils.js
src/app/api/providers/validate/route.js
tests/__baseline__/alias-baseline.json
tests/unit/keenable-web-provider.test.js
```

### #5884, 12 paths

```text
.env.example
README.md
open-sse/config/runtimeConfig.js
open-sse/handlers/chatCore.js
open-sse/translator/formats/claude.js
open-sse/translator/index.js
src/app/(dashboard)/dashboard/endpoint/endpointConstants.js
src/app/(dashboard)/dashboard/token-saver/TokenSaverClient.js
src/lib/db/repos/settingsRepo.js
src/sse/handlers/chat.js
tests/unit/claude-cache-ttl.test.js
tests/unit/minimax-transport-target-format.test.js
```

### #5882, 20 paths

```text
open-sse/executors/aimlapi.js
open-sse/executors/index.js
open-sse/handlers/fetch/index.js
open-sse/handlers/search/callers.js
open-sse/handlers/search/index.js
open-sse/handlers/search/normalizers.js
open-sse/providers/registry/aimlapi.js
open-sse/providers/registry/index.js
public/providers/aimlapi.png
skills/9router-web-fetch/SKILL.md
skills/9router-web-search/SKILL.md
src/app/api/cli-tools/cowork-mcp-registry/route.js
src/app/api/providers/[id]/models/route.js
src/app/api/providers/[id]/test/testUtils.js
src/app/api/providers/validate/route.js
src/shared/constants/coworkPlugins.js
src/shared/constants/skills.js
tests/translator/__snapshots__/golden-url-header.test.js.snap
tests/unit/aimlapi-provider.test.js
tests/unit/aimlapi-transport.test.js
```

## Verification

Offline validation compares table order, PR uniqueness and every full SHA against the first 25 immutable snapshot rows. It also checks that only this authorized report is staged. `git diff --check` must pass. The required evidence command is:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'test -s internal/docs/port-reports/9router-freeze-pr-dispositions-0001-0025.md && node scripts/check-docs.mjs && git diff --check'
```

The preceding attempt reported broken links in `omni-nov27-160-commits-batch-2.md`, outside this unit's single authorized path. No filename shims or unrelated link edits are authorized. The first staged run exited 1 because the checker parsed two inline links containing parenthesized dashboard paths as truncated targets. Those paths now use code formatting. The final result is recorded below.

Final evidence command exited 0 with `Documentation integrity checks passed.` The offline validator `/var/tmp/durindoor-freeze-6b3MRC/validate.py` exited 0 after checking all 25 ordered PRs, full pinned heads and bases, disposition counts, staged path isolation and whitespace. Both ran with private HOME, DATA_DIR, TMPDIR and cache directories in an empty environment and a command ceiling below or equal to 300 seconds. The earlier external Omni-link failure did not recur in this checkout; no Omni report was edited. Raw gate outputs remain in the private run directory.
