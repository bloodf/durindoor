# Frozen 9router PR dispositions 0926–0950

Owner freeze `2026-11-27T23:49:25.752045+00:00`. This report uses only `.orq/orders/freeze-inputs/9router-open-pr-freeze.json` rows `[925:950]` from the coordinator checkout and their exact pins. Frozen default `master`: `5ae63d22847e07042e235b40e1d926b65e509013`. No current upstream head or default queries were made. Local checkout: `aa20977606adee13cd7f7a334f63171eab2912a4`; local `origin/main`: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`. Local-main source was inspected for the unresolved route/adapter comparisons. Existing exact-head reports were read first; their recorded runtime/test evidence is reused, not represented as a new test run.

| Source PR | Full frozen head SHA | Disposition | Evidence or gap |
| --- | --- | --- | --- |
| [#2853](https://github.com/decolua/9router/pull/2853) | `72d607f7a198fa6001e7a00907220e8199382da4` | ported | [open-prs-nov25-16-port-3.md:8](open-prs-nov25-16-port-3.md) Quota duration aliases flow through `codexQuotaWindow.js` into usage and quota normalization; `port-2853-codex-usage-windows.test.js`. |
| [#2850](https://github.com/decolua/9router/pull/2850) | `7fbfedbb1a1076e3716e026b08dd724404080863` | ported | [open-prs-nov25-16-port-3.md:9](open-prs-nov25-16-port-3.md) Reactive idle-window claims, proxy gating and cooldowns in `quotaAutoPing.js`; `quota-auto-ping.test.js`, port-2850 block. |
| [#2849](https://github.com/decolua/9router/pull/2849) | `bc3c0b0597b26804c735f51239e615a8b82eb72e` | already present | [open-prs-nov25-16-port-3.md:10](open-prs-nov25-16-port-3.md) CLI/SDK fingerprint, billing version and Claude-only unprefixed session headers; local commit `48f5bd253d3`, fork PR #446; `claude-protocol-parity.test.js`. |
| [#2848](https://github.com/decolua/9router/pull/2848) | `2e8b921f78d75fedf23fad0b2e20c43891deec2c` | ported | [open-prs-nov25-17-port-1.md:9](open-prs-nov25-17-port-1.md) Usage poll sharing, hashed cache keys, five-second headers/body deadline and stale cached quota. Preserves the recorded exclusions: Retry-After policy, rate_limits parsing and concurrency cap were not adopted. Test `port-2848-claude-usage-poll-timeout.test.js`; earlier fork PR #445. |
| [#2847](https://github.com/decolua/9router/pull/2847) | `5e2d86ce65a874333eb813e8c0301ac9c595d68d` | unresolved | [open-prs-nov25-17.md:8](open-prs-nov25-17.md) previously says "Not applicable" because of presentation scope; insufficient. Exact diff changes only models/info route and models-info-capabilities.test.js: runtime capability merge, explicit context precedence, legacy arrays and non-LLM preservation. Local main materializes scoped capabilities and exposes arrays as operations. Missing proof: compare these intentional contract differences with all six source fixtures against model-metadata-resolution.test.js; runtime metadata exists, but exact parity is not established. [Immutable source comparison](https://github.com/decolua/9router/compare/90b52e06ffd666b7929554211474d01588f6b1f8...5e2d86ce65a874333eb813e8c0301ac9c595d68d). |
| [#2837](https://github.com/decolua/9router/pull/2837) | `d003ed88d75c8de189959dfa5ee33a8497f5dfa4` | not applicable | [open-prs-nov25-17.md:9](open-prs-nov25-17.md) Upstream README Roo Code to Zoo Code branding/images; local README has independent fork branding. Documentation promotion carries no gateway behavior. |
| [#2836](https://github.com/decolua/9router/pull/2836) | `52f6595fe7819147670e44be25e125b2a484d5a1` | port candidate | [open-prs-nov25-17.md:10](open-prs-nov25-17.md) previously says "Not applicable" from absence; rejected. Exact diff adds Firecrawl web/news request builder and normalizer, domain/country/time/scrape options, registry searchConfig and search-firecrawl.test.js. It also changes fetch to v2, cost/quota and formats. Local callers/normalizers lack Firecrawl search; registry already uses v2 scrape but retains different prices/quota and formats. Target a search-firecrawl offline fixture plus fetch-format/pricing reconciliation; do not silently discard fetch changes. [Immutable source comparison](https://github.com/decolua/9router/compare/79918c7830695bbca4a45c9fea4a42c3e9fd73d1...52f6595fe7819147670e44be25e125b2a484d5a1). |
| [#2833](https://github.com/decolua/9router/pull/2833) | `d75ee43d18b9e60ba8cac789feabf68cc4e967c2` | ported | [1072-nov22-port-2833.md:5](1072-nov22-port-2833.md) Atomic lifetime reservations and output caps, release on completion/cancellation/failure; expiry and per-route model policies already present. Explicit schema, migration and dashboard adaptations use policy JSON and stable key ids. Process-local reservations have a 30-minute lease. `port9r-api-key-token-quota-2833.test.js`. |
| [#2831](https://github.com/decolua/9router/pull/2831) | `a22930fd3c1b0eb9831dce4596a8a59a887146a6` | ported | [1072-nov22-deferred-12.md:5](1072-nov22-deferred-12.md) Supersedes deferred verdict at [1072-nov22-verify-9d01.md:8](1072-nov22-verify-9d01.md). Model-specific supported_reasoning_levels in buildModelsList; guarded no-auth discovery already present; universal unsupported seven-level advertisement deliberately excluded. `port9r-codex-reasoning-levels-2831.test.js`. |
| [#2829](https://github.com/decolua/9router/pull/2829) | `15032fe2ac6c1a56942278e0ad9a85f085e51376` | unresolved | [1072-nov21-open-ledger-d.md:34](1072-nov21-open-ledger-d.md) previously says "not applicable" based on separate Docker publishing; that does not dispose all behavior. Exact eight-file scope includes dependency caching/dev/production stages, ignore rules, GHCR workflow, production/dev Compose, network isolation, Caddy, Prometheus and Grafana. Local main has pnpm builder/runner and fork image; no blanket equivalence established. Next compare each deployment behavior with Dockerfile, docker-compose.yml and fork publishing workflow; target offline Docker/Compose structure checks, without running Docker. [Immutable source comparison](https://github.com/decolua/9router/compare/79918c7830695bbca4a45c9fea4a42c3e9fd73d1...15032fe2ac6c1a56942278e0ad9a85f085e51376). |
| [#2824](https://github.com/decolua/9router/pull/2824) | `f39e8ee4d115b34275683a9fde6e723e17385b14` | unresolved | [open-prs-nov25-17.md:11](open-prs-nov25-17.md) previously says "Not applicable" from missing adapter; local adapter now exists. Exact diff covers adapter registration, /v1/embeddings host resolution, encoding/dimension forwarding, response passthrough, embedding catalog/service kind and embeddingsCore tests. Local main uses /api/embed, normalizes arrays and token usage, and authenticates optional proxies. Missing proof: dispose encoding_format and numeric-string dimensions as well as catalog/host behavior against ollama-local-embeddings-adapter.test.js and ollama-local-embedding-modality.test.js; endpoint substitution alone does not prove all behavior. [Immutable source comparison](https://github.com/decolua/9router/compare/79918c7830695bbca4a45c9fea4a42c3e9fd73d1...f39e8ee4d115b34275683a9fde6e723e17385b14). |
| [#2822](https://github.com/decolua/9router/pull/2822) | `bc268c26aa3c9784cf4876125631f9135915c9d9` | already present | [1072-nov22-verify-9d01.md:7](1072-nov22-verify-9d01.md) requestLogger diagnosticHeaders calls maskSensitiveHeaders for client and target headers. This is the relevant security evidence; the Ollama explanation at [9router-provider-dispositions-2500-2999-nov27.md:105](9router-provider-dispositions-2500-2999-nov27.md) is unrelated and is not reused. No new masking test run. |
| [#2818](https://github.com/decolua/9router/pull/2818) | `947cee616aafc791a4b8a45de9176665b7ced64c` | already present | [open-prs-nov25-17.md:12](open-prs-nov25-17.md) Configured/discovered catalogs merge through src/lib/modelAutoSync/catalog.js; recorded coverage is ollama-local-resolver.test.js. Commit `1241c19f41c` and fork PR #387 are recorded at [open-prs-nov25-17-port-1.md:11](open-prs-nov25-17-port-1.md). |
| [#2812](https://github.com/decolua/9router/pull/2812) | `ef711be1650f44d83e38fa6d4685d517597bfb78` | not applicable | [open-prs-nov25-17.md:13](open-prs-nov25-17.md) Upstream README video-guide ordering prioritizes its English setup video; local fork documentation is maintained separately. No runtime change. |
| [#2811](https://github.com/decolua/9router/pull/2811) | `62a2e072719f180c981340b3ef8099572369c0b7` | already present | [open-prs-nov25-17-port-1.md:10](open-prs-nov25-17-port-1.md) Cached input details counted once by the usage extractor; commit `dac607c0b5c`; `port9r-commandcode-cache-usage-4025.test.js`. |
| [#2809](https://github.com/decolua/9router/pull/2809) | `1e0887bb84afd6bf994c5109055bb29a6532e1dc` | unresolved | [1072-azure-codex-request-compat.md:5](1072-azure-codex-request-compat.md) records "adapted" Azure parameters with tests at line 28 and deployment/URL decisions at lines 20–24. Reuse that proof. Line 26 explicitly excludes tunnel, installer and packaging changes, so the whole PR is unresolved. Exact ten-file comparison also adds fork-specific Windows INSTALL-CUSTOM.md, update-from-origin.sh, package router/rebuild/allowScripts/version edits, standalone src ESM marker, cloudflared kill state, public-DNS health lookup and optional short-link handling. Next dispose those branches against local tunnel and packaging tests, including tunnel-healthcheck.test.js; retain the Azure fixture rather than rerunning it. [Immutable source comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...1e0887bb84afd6bf994c5109055bb29a6532e1dc). |
| [#2801](https://github.com/decolua/9router/pull/2801) | `c8f6a02d88bca5c492fe422e74eb3996fe70f2a6` | already present | [open-prs-nov25-17-port-1.md:11](open-prs-nov25-17-port-1.md) Terminal content, thinking and tool calls survive stream normalization and logging; fork PR #387, commit `1241c19f41c`; `ollama-terminal-stream.test.js`. |
| [#2800](https://github.com/decolua/9router/pull/2800) | `99dc726d3ee42f15945bdad336dc2957637bdc97` | already present | [open-prs-nov25-17-port-1.md:12](open-prs-nov25-17-port-1.md) Compatible Qwen requests use OpenAI thinking format unless explicitly overridden; commit `f5ad3624742`, fork PR #381; `port-tracking-fixes.test.js`. |
| [#2799](https://github.com/decolua/9router/pull/2799) | `30785275c63f63977de760edda109d7b751f5795` | already present | [open-prs-nov25-17-port-1.md:13](open-prs-nov25-17-port-1.md) Fusion tool results become user turns and trailing assistant/model turns close; commit `74667636a18`, fork PR #443; `combo-fusion.test.js`. |
| [#2798](https://github.com/decolua/9router/pull/2798) | `6584cf35436c8b6ad225bcc04e06d4d4436384ad` | unresolved | [open-prs-nov25-17.md:18](open-prs-nov25-17.md) previously says "Not applicable" and "Test-only"; exact single-file diff changes runtime testVercelRelay to 30 seconds and api.ipify.org /?format=json. Both values already appear in local-main proxy-pools/[id]/test route, with additional outbound guards and relay secret. Missing recorded behavioral test proof: stub guarded relay fetch through POST, assert target/path and 30-second abort. Reclassify only after that offline test or an existing exact behavior receipt is found. [Immutable source comparison](https://github.com/decolua/9router/compare/79918c7830695bbca4a45c9fea4a42c3e9fd73d1...6584cf35436c8b6ad225bcc04e06d4d4436384ad). |
| [#2796](https://github.com/decolua/9router/pull/2796) | `af77163baa5b347a21fe080dfc5a670829084132` | ported | [open-prs-nov25-17-port-1.md:14](open-prs-nov25-17-port-1.md) Executor also strips content from copied additional_tools items, beyond native passthrough port in fork PR #442; `port-2796-codex-executor-additional-tools.test.js`. |
| [#2787](https://github.com/decolua/9router/pull/2787) | `94eaf25b5693b809e0324d394e90619537d0be90` | already present | [open-prs-nov25-17-port-1.md:15](open-prs-nov25-17-port-1.md) GPT-5.6 max effort survives all three input shapes; older GPT-5.5 maps to xhigh. `codex-fast-capacity.test.js` and `codex-gpt56-effort-matrix.test.js`. |
| [#2786](https://github.com/decolua/9router/pull/2786) | `f3705be2293f0f50547f1ed588e99a0909f9fad4` | unresolved | [open-prs-nov25-17.md:21](open-prs-nov25-17.md) previously says "Not applicable" from absent resolver; rejected. Exact route-only diff adds OpenCode /zen/v1/models and keyed compatible /models resolvers, five-second abort and prefix matching, plus changes compatible fallback/curation behavior. Local modelListCore/modelCatalogSources already handle compatible and OpenCode discovery through a different pipeline. Missing proof: compare authenticated discovery, failure/static fallback, explicit enabledModels and curated-model precedence; target port-4145-opencode-zen-catalog.test.js and port9r-curated-compatible-models-3880.test.js. Do not infer parity from discovery existing. [Immutable source comparison](https://github.com/decolua/9router/compare/79918c7830695bbca4a45c9fea4a42c3e9fd73d1...f3705be2293f0f50547f1ed588e99a0909f9fad4). |
| [#2784](https://github.com/decolua/9router/pull/2784) | `8b2d316ce4a668420c909a0a5a5a4ae5496f84cb` | port candidate | [open-prs-nov25-17.md:22](open-prs-nov25-17.md) previously says "Not applicable" on provider-only scope; rejected. Exact diff adds configurable errorCooldownPolicy, persistent per-connection policy and UI, propagates error codes/reset metadata across every modality, and prevents stale success clearing newer locks. Local main has no open-sse/services/errorCooldownPolicy.js; centralized fallback alone does not implement the feature. Additional source behavior includes network retry removal, compatible Responses User-Agent, RTK instructions assignment and native Responses thinking shape. Target source error-cooldown-policy, db-concurrent, base-executor-retry, minimax-tts, system-inject and thinking-effort-openai-max-clamp fixtures plus policy UI/API validation. Full inventory below remains in scope; no UI or modality parity is claimed. [Immutable source comparison](https://github.com/decolua/9router/compare/79918c7830695bbca4a45c9fea4a42c3e9fd73d1...8b2d316ce4a668420c909a0a5a5a4ae5496f84cb). |
| [#2783](https://github.com/decolua/9router/pull/2783) | `0d2a3bb454f9a37aefa0a2b67511296630fea0e2` | ported | [open-prs-nov25-17-port-1.md:16](open-prs-nov25-17-port-1.md) Structured format round-trip, removal of Responses text from Chat, exact JSON fence unwrapping in both reply paths and no-fence prompts. Client strict/name remain unchanged by deliberate adaptation; streaming unchanged. `port-2783-structured-output-hop.test.js`, `port-2783-json-mode-fence.test.js`. |

## Counts and missing proof

25 unique source PRs and 25 full 40-character frozen heads: 7 ported, 8 already present, 2 not applicable, 2 port candidates and 6 unresolved. Only 17 rows have reusable final dispositions. The other 8 are root-planning work, not completion. Pending inventories do not count as parity. The recorded #2848 and #2783 adaptations retain their stated exclusions; this report does not upgrade them to literal upstream identity.

The two not-applicable rows are upstream README promotion/branding decisions, not absence-based exclusions. No performance exclusion is used. The broad provider-disposition report is not authority for missing non-provider scope. The earlier 0026–0050 report is outside this unit's sole authorized file; its receipt is not changed here.

## Exact-source retrieval and limits

REST attempts ran once per selected PR, sequentially, in a credential-stripped environment. The exact Python operation was `urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "frozen-disposition-audit"}), timeout=20).read()`, with `url = "https://api.github.com/repos/decolua/9router/compare/" + baseSha + "..." + headSha`. For each of #2847, #2836, #2829, #2824, #2809, #2798, #2786 and #2784 the output was `HTTP Error 403: rate limit exceeded`. The immutable comparison links in those rows give the exact base/head pairs used by that failed operation. There was no REST retry or credential fallback.

The bounded public fallback was `urllib.request.urlopen("https://github.com/decolua/9router/compare/" + baseSha + "..." + headSha + ".diff", timeout=20).read()`. All eight succeeded and were cached privately under `/var/tmp/9r-0926-cache/`. Each source was inspected in table order. These are exact frozen-base comparisons, not the latest PR diff. The cache is an inspection aid, not a committed runtime receipt.

No new runtime tests, provider requests, installs, browser sessions, listeners or host-service changes were made. Fresh validation is limited to Markdown checking, whitespace and offline PR/SHA inventory validation. Passing documentation checks does not close the eight gaps. No API-key secrets, failure baseline, OmniRoute scope or GitHub state changed.

## Full source scope retained for planning

#2829 has exactly eight changed paths: `.dockerignore`, `.github/workflows/docker.yml`, `Caddyfile`, `DOCKER.md`, `Dockerfile`, `docker-compose.dev.yml`, `docker-compose.yml`, `prometheus.yml`. Different publishing ownership alone leaves the production/dev, monitoring, reverse-proxy and build changes unresolved.

#2809 has exactly ten changed paths: `INSTALL-CUSTOM.md`, `open-sse/executors/azure.js`, `package.json`, `scripts/copy-standalone-assets.mjs`, `scripts/update-from-origin.sh`, `src/lib/tunnel/cloudflare/cloudflared.js`, `src/lib/tunnel/cloudflare/healthCheck.js`, `src/lib/tunnel/cloudflare/manager.js`, `tests/unit/azure-executor.test.js`, `tests/unit/tunnel-healthcheck.test.js`. Its installer names a personal fork and branch, which is a concrete adaptation concern; tunnel and packaging behavior still require individual decisions.

#2784 includes the following complete changed-path inventory. All remain covered by its port-candidate disposition, including translations, UI and unrelated runtime fixes. Each behavior needs comparison before a final disposition.

```text
open-sse/executors/base.js
open-sse/executors/default.js
open-sse/handlers/chatCore.js
open-sse/handlers/embeddingsCore.js
open-sse/handlers/fetch/index.js
open-sse/handlers/imageGenerationCore.js
open-sse/handlers/search/chatSearch.js
open-sse/handlers/search/index.js
open-sse/handlers/sttCore.js
open-sse/handlers/ttsCore.js
open-sse/handlers/ttsProviders/_base.js
open-sse/handlers/ttsProviders/elevenlabs.js
open-sse/handlers/ttsProviders/gemini.js
open-sse/handlers/ttsProviders/minimax.js
open-sse/handlers/ttsProviders/openai.js
open-sse/handlers/ttsProviders/openrouter.js
open-sse/handlers/videoCore.js
open-sse/rtk/systemInject.js
open-sse/services/accountFallback.js
open-sse/services/errorCooldownPolicy.js
open-sse/translator/concerns/thinkingUnified.js
open-sse/utils/error.js
public/i18n/literals/ar.json
public/i18n/literals/bn.json
public/i18n/literals/cs.json
public/i18n/literals/da.json
public/i18n/literals/de.json
public/i18n/literals/el.json
public/i18n/literals/es.json
public/i18n/literals/fa.json
public/i18n/literals/fi.json
public/i18n/literals/fr.json
public/i18n/literals/he.json
public/i18n/literals/hi.json
public/i18n/literals/hu.json
public/i18n/literals/id.json
public/i18n/literals/it.json
public/i18n/literals/ja.json
public/i18n/literals/km.json
public/i18n/literals/ko.json
public/i18n/literals/nl.json
public/i18n/literals/no.json
public/i18n/literals/pl.json
public/i18n/literals/pt-BR.json
public/i18n/literals/pt-PT.json
public/i18n/literals/ro.json
public/i18n/literals/ru.json
public/i18n/literals/sv.json
public/i18n/literals/th.json
public/i18n/literals/tl.json
public/i18n/literals/tr.json
public/i18n/literals/uk.json
public/i18n/literals/ur.json
public/i18n/literals/vi.json
public/i18n/literals/zh-CN.json
public/i18n/literals/zh-TW.json
src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js
src/app/(dashboard)/dashboard/providers/[id]/page.js
src/app/(dashboard)/dashboard/providers/components/ConnectionsCard.js
src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js
src/app/api/models/availability/route.js
src/app/api/providers/[id]/route.js
src/app/api/providers/[id]/test/testUtils.js
src/app/api/v1beta/models/[...path]/route.js
src/i18n/runtime.js
src/i18n/useRuntimeTranslation.js
src/lib/db/repos/connectionsRepo.js
src/shared/components/EditConnectionModal.js
src/shared/components/ErrorCooldownPolicyForm.js
src/shared/components/ErrorCooldownSummary.js
src/shared/components/index.js
src/sse/handlers/chat.js
src/sse/handlers/embeddings.js
src/sse/handlers/fetch.js
src/sse/handlers/imageGeneration.js
src/sse/handlers/search.js
src/sse/handlers/stt.js
src/sse/handlers/tts.js
src/sse/handlers/videoGeneration.js
src/sse/services/auth.js
tests/unit/base-executor-retry.test.js
tests/unit/db-concurrent.test.js
tests/unit/error-cooldown-policy.test.js
tests/unit/minimax-tts.test.js
tests/unit/system-inject.test.js
tests/unit/thinking-effort-openai-max-clamp.test.js
```

## Finite completion boundary

Root planning must close the two candidates and six unresolved rows with a port or a justified disposition for every behavior in the pinned source. This report does not authorize implementation. After all pre-freeze items close, later arrivals belong in one post-v5 tracker backlog list, with no work before release.

## Validation

The required isolated evidence command passed: `test -s internal/docs/port-reports/9router-freeze-pr-dispositions-0926-0950.md && node scripts/check-docs.mjs && git diff --check`, through the coordinator's run-isolated-evidence.py with a 295-second timeout. The checker reported `Documentation integrity checks passed.` Offline validation confirmed exactly 25 unique PR numbers, 25 unique full 40-character SHAs, exact equality and order against snapshot rows `[925:950]`, and no local Markdown line-anchor fragments. No runtime parity claim follows from these checks.
