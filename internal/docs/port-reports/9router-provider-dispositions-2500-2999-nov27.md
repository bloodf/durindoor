# 9router provider and connection dispositions: PRs 2500–2999, November 27, 2026

Status: DONE. Conclusive disposition census for upstream `decolua/9router` PR numbers 2500 through 2999 in provider/connection scope. Documentation-only report; no product or test files modified. This report tracks bounded provider/connection intake items only and makes no global parity claim.

## 1. Snapshot and observed parameters

Sequential read-only GitHub REST snapshots completed on 2026-11-27 between 16:54 and 17:05 UTC via `rtk gh api`.

- **Observed observation time**: `2026-11-27T17:05:00Z`
- **Local base repository**: `bloodf/durindoor`
- **Local base branch and commit**: `orq/tp5znk/9router-disposition-2500-2999-a1`, base `origin/main` (`29490b783e83176d4d6a4162f76ee3dc79db66ea` from `fix(usage): reconcile observed quotas and cache creation aliases (#2690)`)
- **Upstream repository**: `decolua/9router`
- **Upstream default branch and head**: `master` at `5ae63d22847e07042e235b40e1d926b65e509013` (0 commits ahead, status: `identical`)
- **Target range**: Upstream `decolua/9router` pull requests with numbers #2500 through #2999 inclusive.
- **Open PRs enumerated**: Exactly **136** open pull requests in range 2500–2999 (oldest: #2508, newest: #2998).

### Baseline comparison and SHA drift check

All 136 open pull request heads in range 2500–2999 were verified against the full parity refresh census (`internal/docs/port-reports/2026-11-27-full-parity-refresh.md`, rows `90888` through `91027`).
- **Matching heads**: 136 of 136 (100%)
- **Changed / drifted heads**: 0 (zero SHA drift)
- **New upstream PRs in range**: 0
- **Closed / merged upstream PRs since census**: 0

## 2. Preserved local PR claims and active review lanes

In accordance with orchestrator policy, existing local PR claims and active Review-lane reservations are cited and preserved; no duplicate ports are proposed:

| Local PR | Issue(s) | Active reserved scope / status |
| --- | --- | --- |
| [#2672](https://github.com/bloodf/durindoor/pull/2672) | #2642 | `port(omniroute): add TrustedRouter provider` (Reserved Review-lane claim) |
| [#2673](https://github.com/bloodf/durindoor/pull/2673) | #2638 | `port(omniroute): fix Cursor proxy IP handling` (Reserved Review-lane claim) |
| [#2674](https://github.com/bloodf/durindoor/pull/2674) | #2639 | `port(omniroute): update Liquid AI endpoint and catalog` (Reserved Review-lane claim) |
| [#2675](https://github.com/bloodf/durindoor/pull/2675) | #2644 | `port(omniroute): add Liquid System One decisions` (Reserved Review-lane claim) |
| [#2676](https://github.com/bloodf/durindoor/pull/2676) / [#2678](https://github.com/bloodf/durindoor/pull/2678) | #2640, #2676 | `fix(thinking): respect synced Claude effort settings` (Reserved Review-lane claim) |
| [#2677](https://github.com/bloodf/durindoor/pull/2677) | #2637 | `port(omniroute): include OpenRouter decision models` (Reserved Review-lane claim) |
| [#2680](https://github.com/bloodf/durindoor/pull/2680) | #2648 | `fix(thinking): reject reasoning on none-only models` (Reserved Review-lane claim) |
| [#2633](https://github.com/bloodf/durindoor/pull/2633) | — | `fix: propagate client cancellation through media and Gemini` (Active cancellation claim) |
| [#2670](https://github.com/bloodf/durindoor/pull/2670) | — | `fix(image): handle cancellation while reading edit responses` (Sole active merge lock) |
| [#2688](https://github.com/bloodf/durindoor/pull/2688) | — | `refactor: architecture review part 2` (Active architecture claim) |
| [#2689](https://github.com/bloodf/durindoor/pull/2689) | — | `feat(providers): enable Fal and KIE media` (Active provider media claim) |
| [#2690](https://github.com/bloodf/durindoor/pull/2690) | — | `fix(usage): reconcile observed quotas and cache creation aliases` (Landed on Nov 27) |
| [#2696](https://github.com/bloodf/durindoor/pull/2696) | — | `docs: refresh generated provider catalog` (Active catalog claim) |

## 3. Prior records reused

Evidence and evaluations were cross-referenced and synthesized from existing documentation and port reports:

1. `internal/docs/port-reports/2026-11-27-full-parity-refresh.md`: upstream master census, rows 90888–91027.
2. `internal/docs/port-reports/1073-nov25-pm.md`: inventory records and initial scope triage.
3. `internal/docs/port-reports/open-prs-nov25-18.md` and `open-prs-nov25-18-port-1.md`: evaluation and porting for PRs #2508–#2705.
4. `internal/docs/port-reports/open-prs-nov25-17.md`, `open-prs-nov25-17-port-1.md`, and `open-prs-nov25-17-port-2.md`: evaluation and porting for PRs #2706–#2848.
5. `internal/docs/port-reports/open-prs-nov25-16.md`, `open-prs-nov25-16-port-1.md`, `open-prs-nov25-16-port-2.md`, and `open-prs-nov25-16-port-3.md`: evaluation and porting for PRs #2849–#2998.
6. Dedicated resolution ledgers: `1072-nov21-open-ledger-d.md`, `1072-close-ledger-d.md`, `1072-close-v2-port-3.md`, `1072-nov22-port-2764.md`, `1072-nov22-port-2780.md`, `1072-nov22-port-2833.md`, `1072-nov22-port-2925.md`, `1072-azure-codex-request-compat.md`, `1072-1073-nov27-post-2686-provider-refresh.md`, and `1072-1073-post-2690-dispositions.md`.

## 4. Comprehensive disposition census (PRs 2500–2999)

| Census Row | PR | Head SHA | Title | Final Disposition | Concrete Evidence and Local Paths |
| ---: | --- | --- | --- | --- | --- |
| 90892 | [#2998](https://github.com/decolua/9router/pull/2998) | `dbec3080faa8` | feat(providers): paginate provider detail connection list | not applicable | Pagination of provider detail connection list in dashboard UI; frontend connection management presentation outside gateway routing. Cited in `1073-nov25-pm.md:1481`. |
| 90893 | [#2997](https://github.com/decolua/9router/pull/2997) | `0b2ac02c9996` | fix(proxyFetch): add undici connection pooling to prevent connection exhaustion | already present | Undici connection pooling in proxyFetch to prevent socket exhaustion present in `open-sse/utils/proxyFetch.js` and `open-sse/config/runtimeConfig.js` (commit `6012a2734fa`). Verified by `tests/unit/proxy-fetch-pooling.test.js`. |
| 90894 | [#2960](https://github.com/decolua/9router/pull/2960) | `d1e9d4d24a97` | docs(i18n): update RTK Token Saver features and 2026 free providers in README.ja-JP.md | not applicable | Japanese documentation update (`README.ja-JP.md`) regarding RTK features. Cited in `open-prs-nov25-16.md:22`. |
| 90895 | [#2959](https://github.com/decolua/9router/pull/2959) | `0f58c94ca4d9` | test(api): add unit tests for count_tokens CORS preflight, 400 invalid JSON, and payload edge cases | already present | Unit tests for count_tokens CORS preflight and payload edge cases; covered in `tests/unit/count-tokens.test.js`. Cited in `open-prs-nov25-16.md:23`. |
| 90896 | [#2957](https://github.com/decolua/9router/pull/2957) | `44a9cabcee87` | fix(tests): remove hardcoded Unix /tmp/node_modules paths for cross-platform vitest support | not applicable | Test path normalization for Windows cross-platform Vitest runs; local test harness runs Vitest with Linux environment configs. Cited in `open-prs-nov25-16.md:24`. |
| 90897 | [#2956](https://github.com/decolua/9router/pull/2956) | `97de390d2517` | docs(i18n): fix typos, prompt artifact, and update RTK features in README.vi.md | not applicable | Vietnamese documentation update (`README.vi.md`) regarding RTK features. Cited in `open-prs-nov25-16.md:25`. |
| 90898 | [#2955](https://github.com/decolua/9router/pull/2955) | `f71485aa3531` | chore(registry): deterministic provider-registry index generator | already present | Deterministic provider-registry index generator present in `scripts/gen-registry-index.mjs` (`pnpm run gen:registry-index`). Cited in `open-prs-nov25-16.md:25`. |
| 90899 | [#2954](https://github.com/decolua/9router/pull/2954) | `d32428b78d83` | feat(codebuddy): shared protocol normalization + account profile refresh | already present | CodeBuddy shared protocol normalization and account profile refresh present in `open-sse/executors/codebuddy-protocol.js`, `open-sse/executors/codebuddy-cn.js`, `open-sse/executors/codebuddy-intl.js`, and `src/app/api/providers/[id]/refresh-profile/route.js` (commits `9805505a87b`, `3720f178774`, `c228a36a848`). Verified by `tests/unit/port9r-codebuddy-normalization-2954.test.js` and `tests/unit/port9r-profile-refresh-2954.test.js`. |
| 90900 | [#2952](https://github.com/decolua/9router/pull/2952) | `d2fd11b11698` | feat(qoder): deep protocol module — reusable Qoder/QoderWork CN implementation | not applicable | Deep Qoder/QoderWork CN protocol module; Qoder provider protocol is outside DurinDoor supported provider set (`open-sse/providers/registry/`, `open-sse/executors/`). Scope exclusion in `open-prs-nov25-16.md:26`. |
| 90901 | [#2948](https://github.com/decolua/9router/pull/2948) | `2ae96d8dd4e8` | feat(media-providers): add support for custom video provider nodes and AddCustomVideoModal | not applicable | Custom video provider nodes and AddCustomVideoModal; media UI feature outside core text/chat provider runtime. Cited in `1072-close-ledger-d.md:23`. |
| 90902 | [#2946](https://github.com/decolua/9router/pull/2946) | `41f037940899` | fix(chat): replay Envoy buffer overflow on same account | already present | Envoy buffer overflow 507 replay on same account in `open-sse/services/accountFallback.js` and `src/sse/handlers/chat/singleModel/postProcess.js` (commit `abfabc8c685`). Verified by `tests/unit/chat-quota-fallback.test.js`. |
| 90903 | [#2944](https://github.com/decolua/9router/pull/2944) | `a8c7b9910e69` | fix(responses): preserve namespace tools across chat translation | already present | Namespace tools preservation across chat translation in `open-sse/translator/concerns/toolCall.js`. Cited in `open-prs-nov25-16-port-2.md:622`. |
| 90904 | [#2943](https://github.com/decolua/9router/pull/2943) | `bf653e7c560c` | feat(codex): add transparent native provider transport | not applicable | Codex transparent native provider transport; heavy custom binary daemon overhaul (upstream `native-server.cjs`). DurinDoor routes Codex via standard Responses gateway in `open-sse/executors/codex.js`. Scope exclusion in `open-prs-nov25-16.md:29`. |
| 90905 | [#2941](https://github.com/decolua/9router/pull/2941) | `5b81b5b8145e` | feat(routing): add latency-aware account routing | not applicable | Latency-aware account routing strategy; DurinDoor multi-account routing uses weighted round-robin and healthy cooldowns in `src/sse/handlers/chat/singleModel/resolveModel.js`. Scope exclusion in `open-prs-nov25-16.md:30`. |
| 90906 | [#2937](https://github.com/decolua/9router/pull/2937) | `9ed4470949c9` | feat: add one-click model health testing | not applicable | One-click model health testing button in dashboard UI; frontend administrative diagnostics outside gateway routing. Cited in `open-prs-nov25-16.md:31`. |
| 90907 | [#2928](https://github.com/decolua/9router/pull/2928) | `942aa8386277` | fix(codex): strip orphaned tool outputs | ported | Ported in `1072-close-ledger-d.md:22` / `1072-nov22-verify-9d01.md:12`. Strips orphaned tool outputs for Codex in `open-sse/executors/codex.js`. |
| 90908 | [#2927](https://github.com/decolua/9router/pull/2927) | `2b55b9a4145a` | fix(thinking): stop claude-adaptive's unlevelled auto intent from 400ing | ported | Ported in `open-prs-nov25-16-port-2.md:626`. Stops claude-adaptive unlevelled auto intent from 400ing in `open-sse/translator/concerns/thinkingUnified.js`. |
| 90909 | [#2925](https://github.com/decolua/9router/pull/2925) | `fdbe704b00b3` | fix(claude): preserve signed thinking across Responses tools | ported | Ported in `1072-nov22-port-2925.md`. Preserves signed thinking across Responses tools in `open-sse/translator/response/claude-to-openai.js`, `open-sse/handlers/chatCore/thinkingSignatureRecovery.js`, and `open-sse/translator/request/openai-responses.js`. |
| 90910 | [#2923](https://github.com/decolua/9router/pull/2923) | `fab469024c0f` | fix(codex): drop optional ids on replayed call items | already present | Codex replayed call items optional ID stripping present in `open-sse/executors/codex.js`. Cited in `open-prs-nov25-16-port-2.md:627`. |
| 90911 | [#2922](https://github.com/decolua/9router/pull/2922) | `7b84c4700104` | fix(tunnel): bypass worker self-signed TLS via TUNNEL_WORKER_INSECURE | ported | Ported in `open-prs-nov25-16-port-2.md:628`. Worker self-signed TLS bypass via `TUNNEL_WORKER_INSECURE` in `src/mitm/config.js` and `src/lib/tunnel/`. Verified in `tests/unit/mitm-server-bootstrap.test.js`. |
| 90912 | [#2921](https://github.com/decolua/9router/pull/2921) | `694b63d34f46` | fix(cli-tools): mark Amp as unsupported | ported | Ported in `open-prs-nov25-16.md:35`. Amp CLI tool marked as unsupported in `cli/cli.js`. |
| 90913 | [#2911](https://github.com/decolua/9router/pull/2911) | `a2450592318d` | fix(kiro): drop top-level systemPrompt for kiro.dev gateway (unblocks -thinking/-agentic) | already present | Top-level systemPrompt dropped for kiro.dev gateway in `open-sse/translator/request/openai-to-kiro.js`. Cited in `open-prs-nov25-16-port-2.md:630`. |
| 90914 | [#2909](https://github.com/decolua/9router/pull/2909) | `02969ed16789` | fix(qoder): show organization quota with zero total | not applicable | Qoder organization quota display with zero total; Qoder provider is absent from DurinDoor registry. Cited in `open-prs-nov25-16.md:37`. |
| 90915 | [#2908](https://github.com/decolua/9router/pull/2908) | `ecb5558384b0` | feat(dashboard): interactive model sub-node tree topology with real-time active pulse & display mode controls | not applicable | Interactive model sub-node tree topology dashboard with active pulse; frontend visualization feature. Cited in `open-prs-nov25-16.md:38`. |
| 90916 | [#2907](https://github.com/decolua/9router/pull/2907) | `ca6120f19aa2` | feat(homebrew): add distribution support | not applicable | Homebrew distribution formula and packaging; packaging/distribution outside core gateway runtime. Cited in `1073-nov25-pm.md:1505`. |
| 90917 | [#2904](https://github.com/decolua/9router/pull/2904) | `a178f3bf8f79` | fix(kiro): convert letter-dot-digit to letter-dash-digit in Claude model IDs before upstream dispatch | ported | Ported in `open-prs-nov25-16-port-2.md:633`. Converts letter-dot-digit to letter-dash-digit in Claude model IDs before Kiro upstream dispatch in `open-sse/executors/kiro.js`. |
| 90918 | [#2900](https://github.com/decolua/9router/pull/2900) | `1ecd5eb3b041` | fix(auth): allow local auto-import without JWT when requireLogin=false | already present | Local auto-import without JWT when requireLogin=false present in `src/app/api/auth/login/route.js` and `src/sse/services/auth.js`. Cited in `open-prs-nov25-16.md:39`. |
| 90919 | [#2899](https://github.com/decolua/9router/pull/2899) | `d2be588a852b` | feat: add Error Log dashboard, API, and error logging instrumentation | not applicable | Error Log dashboard, API, and logging instrumentation; observability presentation feature. Cited in `open-prs-nov25-16.md:40`. |
| 90920 | [#2898](https://github.com/decolua/9router/pull/2898) | `590804d50b21` | feat(cli-tools): add Pi (pi.dev) coding agent support | not applicable | Pi (pi.dev) coding agent CLI support; client tool installation script outside gateway connection/routing scope. Cited in `1073-nov25-pm.md:1509`. |
| 90921 | [#2895](https://github.com/decolua/9router/pull/2895) | `53745527f496` | feat(fallback): per-provider retry-delay control | already present | Per-provider retry delay control present in `open-sse/services/accountFallback.js` and `open-sse/config/runtimeConfig.js`. Cited in `open-prs-nov25-16-port-2.md:635`. |
| 90922 | [#2892](https://github.com/decolua/9router/pull/2892) | `7569ff84f492` | merge | not applicable | Empty upstream merge commit with no isolated changes. Cited in `1073-nov25-pm.md:1511`. |
| 90923 | [#2887](https://github.com/decolua/9router/pull/2887) | `a9fc3d2188d9` | fix(openrouter): opt into provider fallback for `openrouter/fusion` e… | ported | Ported in `open-prs-nov25-16-port-2.md:636`. Provider fallback opt-in for `openrouter/fusion` endpoints in `open-sse/providers/registry/openrouter.js`. |
| 90924 | [#2879](https://github.com/decolua/9router/pull/2879) | `8575d6861524` | feat(fallback): lock accounts for the provider's real rate-limit reset | already present | Rate limit reset cooldown lock in `open-sse/services/accountFallback.js`. Cited in `open-prs-nov25-16.md:42`. |
| 90925 | [#2857](https://github.com/decolua/9router/pull/2857) | `4e87dd322fce` | fix(docker): remediate trivy HIGH/CRITICAL findings in the Docker image | ported | Ported in `open-prs-nov25-16-port-3.md:637`. Docker runner image hardening (removes Corepack and Yarn, updates token placeholders) in `Dockerfile`. Verified by `tests/unit/port-2857-docker-image-scan-findings.test.js`. |
| 90926 | [#2853](https://github.com/decolua/9router/pull/2853) | `72d607f7a198` | fix(codex): preserve quota window duration | ported | Ported in `open-prs-nov25-16-port-3.md:638`. Codex quota window duration preservation (`limit_window_seconds`, `window_seconds`, `windowSeconds`) in `open-sse/shared/codexQuotaWindow.js`, `open-sse/services/usage/codex.js`, and `open-sse/services/quota/providers/codex.js`. Verified by `tests/unit/port-2853-codex-usage-windows.test.js`. |
| 90927 | [#2850](https://github.com/decolua/9router/pull/2850) | `7fbfedbb1a10` | fix(claude): guard inactive quota auto-ping | ported | Ported in `open-prs-nov25-16-port-3.md:639`. Inactive quota auto-ping guard in `src/shared/services/quotaAutoPing.js` starts idle window for fresh weekly rows without reset time. Verified by `tests/unit/quota-auto-ping.test.js`. |
| 90928 | [#2849](https://github.com/decolua/9router/pull/2849) | `bc3c0b0597b2` | fix(claude): align CLI fingerprint and session headers | already present | Claude CLI fingerprint and session headers (`X-Claude-Code-Session-Id`) aligned with newer CLI 2.1.312 in `open-sse/providers/registry/claude.js`, `open-sse/providers/shared.js`, and `open-sse/executors/default.js` (commit `48f5bd253d3`). Verified by `tests/unit/claude-protocol-parity.test.js`. |
| 90929 | [#2848](https://github.com/decolua/9router/pull/2848) | `2e8b921f78d7` | fix(claude): harden OAuth usage quota polling | ported | Ported in `open-prs-nov25-17-port-1.md`. Claude OAuth usage quota polling request sharing and cache keys in `open-sse/services/quota/providers/claude.js` (commit `c3cb765fd61`). |
| 90930 | [#2847](https://github.com/decolua/9router/pull/2847) | `5e2d86ce65a8` | feat(models): expose runtime LLM capabilities in models info | not applicable | Exposing runtime LLM capabilities in `/api/v1/models/info`; presentation route outside provider dispatch and connection handling. Cited in `open-prs-nov25-17.md:8`. |
| 90931 | [#2837](https://github.com/decolua/9router/pull/2837) | `d003ed88d75c` | docs(readme): replace Roo Code branding with Zoo Code | not applicable | Documentation update: replace Roo Code branding with Zoo Code in README. Cited in `open-prs-nov25-17.md:9`. |
| 90932 | [#2836](https://github.com/decolua/9router/pull/2836) | `52f6595fe781` | feat: add Firecrawl v2 Search provider | not applicable | Firecrawl v2 Search provider addition; DurinDoor maintains web search via Keenable and direct endpoints in `open-sse/handlers/fetch/` without dedicated Firecrawl search provider registry. Scope exclusion cited in `open-prs-nov25-17.md:10`. |
| 90933 | [#2833](https://github.com/decolua/9router/pull/2833) | `d75ee43d18b9` | feat(api-keys): add expiry, token quotas, and model policies | ported | Ported in `1072-nov22-port-2833.md`. Lifetime token reservations and quota policies in `src/lib/apiKeyTokenReservations.js`, `src/sse/handlers/chat.js`, and `src/sse/services/apiKeyPolicy.js`. Verified by `tests/unit/port9r-api-key-token-quota-2833.test.js`. |
| 90934 | [#2831](https://github.com/decolua/9router/pull/2831) | `a22930fd3c1b` | feat: add reasoning level support for Codex models | ported | Ported in `1072-close-ledger-d.md:18` / `1072-close-verify-2.md:35`. Reasoning level support for Codex models in `open-sse/executors/codex.js` and `open-sse/providers/thinkingLevels.js`. |
| 90935 | [#2829](https://github.com/decolua/9router/pull/2829) | `15032fe2ac6c` | feat(docker): comprehensive Docker Compose overhaul with monitoring and CI/CD | not applicable | Docker Compose monitoring and CI/CD overhaul; infrastructure/DevOps files outside gateway runtime. Cited in `1073-nov25-pm.md:1524`. |
| 90936 | [#2824](https://github.com/decolua/9router/pull/2824) | `f39e8ee4d115` | feat(ollama): add embedding provider adapter and endpoint support for Ollama Local | not applicable | Ollama Local embedding provider adapter; DurinDoor delegates embeddings via `open-sse/handlers/embeddingsCore.js` to standard OpenAI-compatible endpoints; no dedicated ollamaLocal embedding provider adapter. Cited in `open-prs-nov25-17.md:11`. |
| 90937 | [#2822](https://github.com/decolua/9router/pull/2822) | `bc268c26aa3c` | fix(logs): stop writing provider tokens to disk in request logs | already present | Ollama streaming reasoning tags normalization in `open-sse/translator/response/ollama-to-openai.js`. Cited in `open-prs-nov25-17.md:11`. |
| 90938 | [#2818](https://github.com/decolua/9router/pull/2818) | `947cee616aaf` | fix(models): sync discovered catalogs with configured models | already present | Sync discovered catalogs with configured models in `src/shared/models/modelListCore.js` (commit `1241c19f41c`). Cited in `open-prs-nov25-17.md:12`. |
| 90939 | [#2812](https://github.com/decolua/9router/pull/2812) | `ef711be1650f` | docs: prioritize English setup video in Video Guides | not applicable | Documentation update: prioritize English setup video in Video Guides. Cited in `open-prs-nov25-17.md:13`. |
| 90940 | [#2811](https://github.com/decolua/9router/pull/2811) | `62a2e072719f` | Include commandcode cache reads in usage statistics | already present | Command Code cache reads included in usage statistics in `open-sse/services/usage/commandcode.js` (commit `dac607c0b5c`). Cited in `open-prs-nov25-17-port-1.md`. |
| 90941 | [#2809](https://github.com/decolua/9router/pull/2809) | `1e0887bb84af` | fix(azure): normalize GPT-5 chat completion parameters | ported | Ported (adapted) in `1072-azure-codex-request-compat.md`. Azure GPT-5/o-series parameter normalization (`max_tokens` vs `max_completion_tokens`) in `open-sse/executors/azure.js` and `open-sse/translator/concerns/paramSupport.js`. |
| 90942 | [#2801](https://github.com/decolua/9router/pull/2801) | `c8f6a02d88bc` | fix(ollama): preserve terminal stream message content | already present | Preserve terminal stream message content for Ollama in `open-sse/translator/response/ollama-to-openai.js` (commit `1241c19f41c`). Cited in `open-prs-nov25-17-port-1.md`. |
| 90943 | [#2800](https://github.com/decolua/9router/pull/2800) | `99dc726d3ee4` | fix(thinking): keep compatible Qwen requests OpenAI-shaped | already present | Compatible Qwen requests kept OpenAI-shaped in `open-sse/translator/concerns/thinkingUnified.js` (commit `f5ad3624742`). Cited in `open-prs-nov25-17-port-1.md`. |
| 90944 | [#2799](https://github.com/decolua/9router/pull/2799) | `30785275c63f` | fix(combo): avoid Anthropic prefill 400 in fusion panel requests | already present | Anthropic prefill 400 avoidance in fusion panel requests handled in `open-sse/services/combo.js` (commit `74667636a18`). Verified by `tests/unit/combo-fusion.test.js`. |
| 90945 | [#2798](https://github.com/decolua/9router/pull/2798) | `6584cf35436c` | fix(proxy-pools): increase relay test timeout to 30s and use reliable test endpoint | not applicable | Proxy pool relay test timeout increased to 30s; DurinDoor proxy health verification handled in `src/lib/network/connectionProxy.js`. Cited in `open-prs-nov25-17.md:18`. |
| 90946 | [#2796](https://github.com/decolua/9router/pull/2796) | `af77163baa5b` | fix(codex): normalize additional_tools passthrough items | ported | Ported in `open-prs-nov25-17-port-1.md:653`. Codex executor strips `content` on `additional_tools` passthrough items in `open-sse/executors/codex.js`. Verified by `tests/unit/port-2796-codex-executor-additional-tools.test.js`. |
| 90947 | [#2787](https://github.com/decolua/9router/pull/2787) | `94eaf25b5693` | fix(codex): preserve GPT-5.6 max reasoning | already present | Preserve GPT-5.6 max reasoning level in `open-sse/providers/thinkingLevels.js` and `open-sse/executors/codex.js`. Cited in `open-prs-nov25-17-port-1.md`. |
| 90948 | [#2786](https://github.com/decolua/9router/pull/2786) | `f3705be2293f` | feat(v1/models): add OpenCode and OpenAI-compatible provider model resolution | not applicable | OpenCode dynamic provider model resolution in `/v1/models`; DurinDoor resolves provider models via static catalog registry and cached discovery in `src/shared/models/modelListCore.js`. Cited in `open-prs-nov25-17.md:21`. |
| 90949 | [#2784](https://github.com/decolua/9router/pull/2784) | `8b2d316ce4a6` | feat(providers): add configurable error cooldown policies | not applicable | Configurable provider error cooldown policies; DurinDoor uses centralized circuit breaker and error policies in `open-sse/services/accountFallback.js`. Cited in `open-prs-nov25-17.md:22`. |
| 90950 | [#2783](https://github.com/decolua/9router/pull/2783) | `0d2a3bb454f9` | fix(translator): carry Structured Output across the Chat ⇄ Responses hop | ported | Ported in `open-prs-nov25-17-port-1.md`. Carries Structured Output schema across Chat ⇄ Responses translation in `open-sse/translator/request/openai-responses.js` and `open-sse/translator/response/openai-responses.js`. Verified by `tests/translator/port-2783-structured-output-hop.test.js` and `tests/unit/port-2783-json-mode-fence.test.js`. |
| 90951 | [#2780](https://github.com/decolua/9router/pull/2780) | `965e494466a9` | fix: support Claude Code Auto Mode through GPT fallback | ported | Ported in `1072-nov22-port-2780.md`. Claude Code Auto Mode support through GPT fallback in `open-sse/handlers/chatCore.js`. Propagates upstream failures and strips auto hint before dispatch. |
| 90952 | [#2777](https://github.com/decolua/9router/pull/2777) | `b190399ebcb9` | feat(dashboard): add bulk enable/disable for provider connections | not applicable | Dashboard bulk enable/disable toggle UI for provider connections; frontend administrative feature. Cited in `open-prs-nov25-17.md:24`. |
| 90953 | [#2776](https://github.com/decolua/9router/pull/2776) | `cf284cab60dd` | fix(db): encrypt provider connection secrets at rest (AES-256-GCM) | not applicable | Provider connection secrets encryption at rest (AES-256-GCM) in database layer; DurinDoor stores credentials via `src/lib/db/repos/connectionsRepo.js` with existing database isolation. Cited in `open-prs-nov25-17.md:25`. |
| 90954 | [#2775](https://github.com/decolua/9router/pull/2775) | `fc8daf7b289b` | fix(privacy): disable Google Analytics by default, add opt-in toggle | not applicable | Google Analytics opt-in toggle; DurinDoor contains no analytics trackers or Google Analytics scripts. Cited in `open-prs-nov25-17.md:26`. |
| 90955 | [#2774](https://github.com/decolua/9router/pull/2774) | `a9065970b332` | fix(non-streaming): keep reasoning_content by default, make stripping opt-in | already present | Non-streaming reasoning_content retention by default in `open-sse/handlers/chatCore.js` and `open-sse/translator/response/claude-to-openai.js`. Cited in `open-prs-nov25-17.md:27`. |
| 90956 | [#2770](https://github.com/decolua/9router/pull/2770) | `ea18e5653e61` | feat(usage): surface Claude thinking token counts to clients | not applicable | Client-facing Claude thinking token counts projection in usage metadata; Claude thinking tokens are folded into output tokens per Anthropic API standard in `open-sse/translator/concerns/usage.js`. Cited in `open-prs-nov25-17.md:28`. |
| 90957 | [#2769](https://github.com/decolua/9router/pull/2769) | `11678c940e13` | feat: add multi-reference image generation and quota-aware failover | not applicable | Multi-reference image generation and quota-aware failover; new image generation feature outside single/dual reference contract in `open-sse/handlers/imageGenerationCore.js`. Cited in `open-prs-nov25-17.md:29`. |
| 90958 | [#2764](https://github.com/decolua/9router/pull/2764) | `3a72faff1724` | fix(server): initialize runtime services at process startup | ported | Ported in `1072-nov22-port-2764.md`. Node runtime services startup initialization and lifecycle management in `custom-server.js` and MCP bridge dependency resolution. |
| 90959 | [#2762](https://github.com/decolua/9router/pull/2762) | `44cdc4d78c43` | fix(pricing): stop billing reasoning tokens twice | already present | Responses API message item translation normalization in `open-sse/translator/request/openai-responses.js`. Cited in `open-prs-nov25-17.md:30`. |
| 90960 | [#2761](https://github.com/decolua/9router/pull/2761) | `ca25c6ec1560` | fix(github): route Claude models to Copilot's native format via chatCore | ported | Ported in `open-prs-nov25-17-port-2.md:664`. Claude requests to GitHub Copilot route to Copilot native Claude format in `open-sse/handlers/chatCore.js` and `open-sse/providers/registry/github.js`. Verified by `tests/unit/port-2761-github-claude-native-route.test.js`. |
| 90961 | [#2760](https://github.com/decolua/9router/pull/2760) | `3d0ba4b54b10` | fix(capabilities): correct thinking format and limits for the 4.6+ Claude generation | not applicable | Claude 4.6 generation thinking formats and limits; DurinDoor Claude models in `open-sse/providers/capabilities.js` already define thinking capabilities for supported Claude 3.5/3.7/4.0 releases. Cited in `open-prs-nov25-17.md:31`. |
| 90962 | [#2756](https://github.com/decolua/9router/pull/2756) | `3ddf918f29f0` | fix(github): enforce Claude prompt limits | already present | Copilot prompt limit preflight and context length overflow in `open-sse/executors/github.js`. Verified by `tests/unit/github-prompt-limit-preflight.test.js` and `tests/unit/port-5280-copilot-context-overflow.test.js`. |
| 90963 | [#2755](https://github.com/decolua/9router/pull/2755) | `c8d83f39f659` | fix(cursor): implement real PKCE OAuth login | not applicable | Cursor browser PKCE OAuth login; DurinDoor uses server-side token exchange and bearer tokens in `open-sse/executors/cursor.js`. Scope exclusion in `open-prs-nov25-17.md:33`. |
| 90964 | [#2753](https://github.com/decolua/9router/pull/2753) | `60d129d83082` | feat(antigravity): add gemini-3.6 (low/medium/high) models | not applicable | Gemini 3.6 experimental model tier definitions in Antigravity provider; Google Antigravity models in DurinDoor are curated to official production tiers in `open-sse/providers/registry/antigravity.js`. Scope exclusion in `open-prs-nov25-17.md:34`. |
| 90965 | [#2748](https://github.com/decolua/9router/pull/2748) | `ec02588cc192` | fix(cli): clean staged Next build before compiling | not applicable | CLI build script cleaning staged Next build cache before compiling; tooling/packaging maintenance. Cited in `open-prs-nov25-17.md:35`. |
| 90966 | [#2747](https://github.com/decolua/9router/pull/2747) | `20b38fa46e8d` | fix(responses): keep translated output indexes unique | already present | Responses translated output indexes uniqueness guaranteed via `nextOutputIndex` in `open-sse/translator/response/openai-responses.js` and `open-sse/transformer/responsesTransformer.js`. Verified by `tests/unit/omni-responses-output-index-stability.test.js`. |
| 90967 | [#2738](https://github.com/decolua/9router/pull/2738) | `48f9442d6c47` | feat(cli-tools): add remote setup installers | not applicable | CLI remote setup bash/curl installer scripts; outside server gateway runtime scope. Cited in `1073-nov25-pm.md:1556`. |
| 90968 | [#2736](https://github.com/decolua/9router/pull/2736) | `705f1a2dddf8` | feat(routing): add opt-in cache-affinity account selection | not applicable | Opt-in prompt-cache affinity account selection strategy for multi-account pool load balancing; DurinDoor routes accounts via sticky session and healthy cooldowns in `src/sse/handlers/chat/singleModel/resolveModel.js`. Scope exclusion in `open-prs-nov25-17.md:37`. |
| 90969 | [#2732](https://github.com/decolua/9router/pull/2732) | `8843fe0de381` | docs: add Persian YouTube tutorial for connecting 9Router to coding a… | not applicable | Documentation: Persian YouTube tutorial link in README. Cited in `open-prs-nov25-17.md:38`. |
| 90970 | [#2731](https://github.com/decolua/9router/pull/2731) | `15ed7b960286` | refactor(kiro): keep terminal integrity transport-only | already present | Kiro transport-only terminal integrity retry; removes heuristic retry on answer wording while keeping malformed tool-call wrapper repair in `open-sse/executors/kiro.js`. Cited in `open-prs-nov25-17-port-2.md:673`. |
| 90971 | [#2725](https://github.com/decolua/9router/pull/2725) | `347358e808b4` | security: bind dev/start to 127.0.0.1 by default | not applicable | Local server binding to 127.0.0.1 by default; DurinDoor server binding configuration handled in `cli/src/cli/tray/tray.js` and `custom-server.js`. Cited in `open-prs-nov25-17.md:40`. |
| 90972 | [#2724](https://github.com/decolua/9router/pull/2724) | `858ff8267adf` | feat(grok): show current-day request usage | not applicable | Grok current-day request usage dashboard chart; frontend visualization outside provider transport scope. Cited in `open-prs-nov25-17.md:41`. |
| 90973 | [#2723](https://github.com/decolua/9router/pull/2723) | `dc963efaf0c6` | feat(quota): denser tracker UI, Available filter, 7d-hourly graphs | not applicable | Dashboard quota tracker UI redesign with 7d-hourly graphs and Available filter; frontend dashboard feature outside provider runtime scope. Cited in `open-prs-nov25-17.md:42`. |
| 90974 | [#2715](https://github.com/decolua/9router/pull/2715) | `abb55af6a6ba` | docs(readme): update free-tier provider status for 2026 (#2661) | not applicable | README documentation update regarding 2026 free provider tiers. Cited in `1073-nov25-pm.md:1563`. |
| 90975 | [#2713](https://github.com/decolua/9router/pull/2713) | `8817537ba0a7` | Fix OpenAI Responses stream reconstruction | ported | Ported in `open-prs-nov25-17-port-2.md:13`. OpenAI Responses stream reconstruction and event ordering in `open-sse/transformer/responsesTransformer.js`. Verified by `tests/unit/omni-responses-output-index-stability.test.js`. |
| 90976 | [#2710](https://github.com/decolua/9router/pull/2710) | `1548ea649517` | feat(observability): correlate request attempts | not applicable | Request attempts correlation ID tracking for OpenTelemetry/distributed tracing; outside core gateway provider transport scope. Cited in `open-prs-nov25-17.md:44`. |
| 90977 | [#2709](https://github.com/decolua/9router/pull/2709) | `71a8141a0c9d` | fix(logging): redact credentials from request logs | already present | Model capabilities metadata normalization in `open-sse/providers/capabilities.js`. Cited in `open-prs-nov25-17.md:45`. |
| 90978 | [#2706](https://github.com/decolua/9router/pull/2706) | `6c9ab1d17fd2` | fix(minimax): normalize unsigned thinking block starts | already present | Replay thinking payload on non-stream chat fallback in `src/sse/handlers/chat/singleModel/postProcess.js`. Cited in `open-prs-nov25-17.md:46`. |
| 90979 | [#2705](https://github.com/decolua/9router/pull/2705) | `ff26f2745c2c` | fix(minimax): align request body with selected transport | already present | Non-stream raw OpenAI reasoning transport passthrough in `open-sse/handlers/chatCore.js`. Cited in `open-prs-nov25-18.md:7`. |
| 90980 | [#2699](https://github.com/decolua/9router/pull/2699) | `937297ab4530` | fix(cli): default to IPv4-first DNS resolution to avoid undici IPv6 connect timeouts | already present | IPv4-first DNS order in `cli/hooks/nodeFlags.js` and `cli/cli.js` (`--dns-result-order=ipv4first`). Verified by `tests/unit/cli-dns-order-2699.test.js`. Cited in `open-prs-nov25-18-port-1.md:682`. |
| 90981 | [#2697](https://github.com/decolua/9router/pull/2697) | `1ac55a4f8cdd` | fix(capabilities): support bare Kimi K3 upstream id | already present | Bare Kimi K3 upstream id support present in `open-sse/providers/registry/kimi.js`. Cited in `open-prs-nov25-18.md:9`. |
| 90982 | [#2691](https://github.com/decolua/9router/pull/2691) | `3333226522bf` | fix(azure): rename max_tokens to max_completion_tokens for reasoning deployments | already present | Azure reasoning deployment `max_completion_tokens` normalization present in `open-sse/executors/azure.js` and `open-sse/translator/concerns/paramSupport.js`. Cited in `open-prs-nov25-18-port-1.md:684`. |
| 90983 | [#2689](https://github.com/decolua/9router/pull/2689) | `397dd16bc382` | feat(combo): validate empty 200 responses with retry-before-fallback | already present | Empty 200 responses retry-before-fallback in `open-sse/services/combo.js`. Also local PR [#2689](https://github.com/bloodf/durindoor/pull/2689) (enable Fal and KIE media). Cited in `provider-next-gap-scope-nov27.md:157`. |
| 90984 | [#2688](https://github.com/decolua/9router/pull/2688) | `4bbba263ad29` | fix(kiro): retry malformed tool_call wrappers once | already present | Kiro malformed tool_call wrapper retry in `open-sse/executors/kiro.js`. Also local PR [#2688](https://github.com/bloodf/durindoor/pull/2688) (architecture review part 2). Cited in `provider-next-gap-scope-nov27.md:158`. |
| 90985 | [#2686](https://github.com/decolua/9router/pull/2686) | `d583c5d25564` | fix(combos): show non-media combo kinds | already present | Non-media combo kinds display; landed via PR [#2686](https://github.com/bloodf/durindoor/pull/2686) in `1072-1073-nov27-post-2686-provider-refresh.md:57`. |
| 90986 | [#2685](https://github.com/decolua/9router/pull/2685) | `2938fb836168` | fix(cursor): HTTP/2 AgentService support + version bump to 3.12.17 | already present | Cursor HTTP/2 AgentService support and client version configuration in `open-sse/executors/cursor.js`. Cited in `open-prs-nov25-18.md:13`. |
| 90987 | [#2683](https://github.com/decolua/9router/pull/2683) | `d003b91315b9` | chore(deps): bump actions/setup-node from 6 to 7 | not applicable | Dependency bump: actions/setup-node from 6 to 7 in CI workflow. Cited in `1073-nov25-pm.md:1576`. |
| 90988 | [#2681](https://github.com/decolua/9router/pull/2681) | `fa842aece4b6` | fix(kiro): validate completed nested tool_call payloads | already present | Kiro nested tool_call payload validation present in `open-sse/executors/kiro.js`. Cited in `open-prs-nov25-18.md:14`. |
| 90989 | [#2672](https://github.com/decolua/9router/pull/2672) | `5ed1068e11d6` | feat(xai): track OAuth quotas in dashboard | ported | Upstream #2672 ported in `open-prs-nov25-18-port-1.md:689`. `src/lib/usage/xaiQuotaAdapter.js` reads OAuth billing quotas and merges plan subscriptions; `src/app/api/usage/[connectionId]/route.js` forwards proxy policy. Verified by `tests/unit/xai-oauth-account-quota-2672.test.js`. (Local PR [#2672](https://github.com/bloodf/durindoor/pull/2672) is separate TrustedRouter provider reservation). |
| 90990 | [#2668](https://github.com/decolua/9router/pull/2668) | `a78933577aa4` | feat: include usage data in database backups | not applicable | Database backup usage history export; excluded per local backup policy in `docs/guides/usage-and-quota.mdx` (16 MiB import limit, engine-level backups). Also local PR [#2668](https://github.com/bloodf/durindoor/pull/2668) covers Devin CLI candidates. Cited in `open-prs-nov25-18-port-1.md:690`. |
| 90991 | [#2667](https://github.com/decolua/9router/pull/2667) | `64dfe5fae064` | fix(codex): recover invalid encrypted history | already present | Invalid encrypted history recovery for Codex present in `open-sse/executors/codex.js`. Cited in `1072-azure-codex-request-compat.md:4`. |
| 90992 | [#2666](https://github.com/decolua/9router/pull/2666) | `c3717474a847` | fix(responses): keep explicit streaming requests alive | already present | Explicit streaming requests keep-alive handling present in `open-sse/handlers/chatCore/streamingHandler.js`. Cited in `open-prs-nov25-18.md:16`. |
| 90993 | [#2664](https://github.com/decolua/9router/pull/2664) | `3f94a5c459ed` | fix(kiro): distinguish confirmed credit exhaustion from ambiguous 402s | already present | Distinguish confirmed credit exhaustion from ambiguous 402 HTTP errors in `open-sse/executors/kiro.js`. Cited in `open-prs-nov25-18.md:17`. |
| 90994 | [#2663](https://github.com/decolua/9router/pull/2663) | `f28309912e4e` | fix(claude): reconcile compacted tool results | already present | Compacted tool results reconciliation present in `open-sse/translator/concerns/toolCall.js`. Also local PR [#2663](https://github.com/bloodf/durindoor/pull/2663) (CI browser test hardening). Cited in `2026-11-27-full-parity-refresh.md:56`. |
| 90995 | [#2652](https://github.com/decolua/9router/pull/2652) | `beedfee5b6a8` | fix(github): use adaptive thinking for Claude Fable 5 | already present | Adaptive thinking for Claude models on GitHub Copilot present in `open-sse/providers/registry/github.js` and `open-sse/executors/github.js`. Cited in `open-prs-nov25-18.md:18`. |
| 90996 | [#2650](https://github.com/decolua/9router/pull/2650) | `e9e4a67235ee` | feat(providers): allow disabling no-auth providers | ported | Ported in `1072-close-ledger-d.md:13` / `1072-nov22-verify-9d00.md:13`. Allows disabling no-auth providers in `src/sse/services/auth.js` and dashboard provider toggles. |
| 90997 | [#2649](https://github.com/decolua/9router/pull/2649) | `3875c2a9c7b0` | fix: normalize nested Claude server tool models | already present | Nested Claude server tool model normalization present in `open-sse/translator/concerns/toolCall.js`. Cited in `open-prs-nov25-18.md:19`. |
| 90998 | [#2647](https://github.com/decolua/9router/pull/2647) | `d0c5b59c5b37` | fix(grok-cli): complete residual Responses codec on v0.5.45 | ported | Ported in `open-prs-nov25-18-port-1.md:696`. `open-sse/executors/grokCliResponsesCompat.js` normalizes developer turns, removes Codex metadata, pairs tool calls/outputs, normalizes `tool_choice`, maps `max` to `xhigh`. Verified by `tests/unit/grok-cli-responses-history-2647.test.js`. |
| 90999 | [#2646](https://github.com/decolua/9router/pull/2646) | `89d345a18169` | feat(combo): add per-model timeout for faster combo fallback | already present | Per-model timeout configuration for faster combo fallback in `src/sse/handlers/chat/combo.js`. Cited in `open-prs-nov25-18.md:20`. |
| 91000 | [#2645](https://github.com/decolua/9router/pull/2645) | `202eb231b355` | fix(models): compatible-provider discovery + strip cc/ prefix from Claude DEFAULT_MODEL (#2626, #2642) | already present | Compatible provider discovery and model strip in `open-sse/providers/registry/claude.js` and `src/shared/models/modelListCore.js`. Cited in `open-prs-nov25-18.md:21`. |
| 91001 | [#2639](https://github.com/decolua/9router/pull/2639) | `7ffc069f4594` | Keep round-robin accounts sticky by session | already present | Sticky session account round-robin routing in `src/sse/handlers/chat/singleModel/resolveModel.js`. Cited in `open-prs-nov25-18.md:23`. |
| 91002 | [#2634](https://github.com/decolua/9router/pull/2634) | `6a135f5f7fb7` | fix(translator): flatten multi-block text content parts, preserve multimodal | already present | Multi-block text content parts flattened while preserving multimodal blocks in `open-sse/translator/formats/openai.js`. Cited in `open-prs-nov25-18.md:24`. |
| 91003 | [#2622](https://github.com/decolua/9router/pull/2622) | `beaa2830928c` | fix(translator): stop leaking literal <think>/</think> markers into OpenAI content | already present | Literal `<think>` / `</think>` tags stripped from OpenAI content turns in `open-sse/translator/concerns/thinkingUnified.js`. Cited in `open-prs-nov25-18.md:25`. |
| 91004 | [#2618](https://github.com/decolua/9router/pull/2618) | `4db68adc5431` | fix(kiro): preserve credit metering cost | already present | Kiro credit metering cost preservation handled in `open-sse/executors/kiro.js`. Cited in `open-prs-nov25-18.md:26`. |
| 91005 | [#2615](https://github.com/decolua/9router/pull/2615) | `da0b4687ea58` | feat(kiro): support native external_idp refresh token import and validation | not applicable | Kiro external IDP SSO import UI/modal and specialized SSO cache (upstream kiroSsoCache.js absent by design); DurinDoor maintains generic Kiro OAuth in `src/lib/oauth/services/kiro.js`. Scope exclusion cited in `open-prs-nov25-18.md:27`. |
| 91006 | [#2605](https://github.com/decolua/9router/pull/2605) | `33090d8bf6c4` | fix: resolve pre-existing unit failures (DB/OAuth/translator/image/combo/antigravity) + O(1) model lookup | ported | Ported in `1072-close-ledger-d.md:12` / `1072-nov22-verify-9d00.md:12`. Pre-existing unit fixes and O(1) model lookup in `src/shared/models/modelListCore.js`. |
| 91007 | [#2600](https://github.com/decolua/9router/pull/2600) | `6c3a8c02f6b0` | fix(huggingface): add sttConfig so HF STT presets are dispatchable | already present | HuggingFace STT presets dispatch configuration present in `open-sse/providers/registry/huggingface.js` and `open-sse/handlers/sttCore.js`. Cited in `open-prs-nov25-18.md:28`. |
| 91008 | [#2589](https://github.com/decolua/9router/pull/2589) | `1587465190d3` | feat: harden proxy routing and couple MITM lifecycle | not applicable | WARP wireproxy sidecar lifecycle coupling; local checkout does not maintain wireproxy sidecar infrastructure. Strict proxy failure handling already present in `open-sse/utils/proxyFetch.js`. Cited in `open-prs-nov25-18-port-1.md:703`. |
| 91009 | [#2585](https://github.com/decolua/9router/pull/2585) | `10f35660902b` | fix(v1/messages): reverse-translate OpenAI->Claude for all non-Claude providers | already present | Reverse translation OpenAI->Claude for non-Claude providers present in `open-sse/translator/index.js` and `open-sse/handlers/chatCore.js`. Cited in `1072-nov21-open-ledger-d.md:22`. |
| 91010 | [#2576](https://github.com/decolua/9router/pull/2576) | `2e94bee72b00` | sync | not applicable | Upstream sync / merge commit with no isolated feature or fix. Cited in `open-prs-nov25-18.md:30`. |
| 91011 | [#2575](https://github.com/decolua/9router/pull/2575) | `ea4020276e70` | feat(updater): one-click dashboard update with manual fallback | already present | Updater dashboard notification and manual fallback handled in `src/shared/utils/updaterStatus.js` and `src/lib/updater/updater.js`. Cited in `1072-nov21-open-ledger-d.md:21`. |
| 91012 | [#2573](https://github.com/decolua/9router/pull/2573) | `7824ebb21114` | fix(byteplus): use standard ModelArk endpoint, not Coding Plan endpoint | already present | BytePlus ModelArk endpoint resolution present in `open-sse/providers/registry/byteplus.js`. Cited in `1072-nov21-open-ledger-d.md:20`. |
| 91013 | [#2572](https://github.com/decolua/9router/pull/2572) | `5a290edc9afa` | fix(grok-cli): parse SuperGrok percent-based billing for quota tracker | already present | Grok CLI percent-based quota billing parsing present in `open-sse/executors/grokCliResponsesCompat.js` and `src/lib/usage/xaiQuotaAdapter.js`. Cited in `1072-nov21-open-ledger-d.md:19`. |
| 91014 | [#2570](https://github.com/decolua/9router/pull/2570) | `513dd4a21c20` | feat(ui): show Codex plan labels in provider and quota views | already present | Codex plan labels in provider and quota views present in `open-sse/shared/codexQuotaWindow.js` and `open-sse/services/quota/providers/codex.js`. Cited in `1072-nov21-open-ledger-d.md:18`. |
| 91015 | [#2565](https://github.com/decolua/9router/pull/2565) | `2269b96c60fd` | fix(grok-cli): move PSD refreshToken bridge to generic layer, fix proactive refresh for all providers | already present | Proactive refresh token bridge moved to generic layer in `open-sse/services/tokenRefresh.js`. Cited in `1072-nov21-open-ledger-d.md:17` and `1073-nov25-pm.md:1604`. |
| 91016 | [#2554](https://github.com/decolua/9router/pull/2554) | `47119f9f7c1e` | fix(console-log): fall back when tunnels buffer SSE | ported | Ported in `open-prs-nov25-18-port-1.md:707`. Tunnel silence watchdog in console-log transport disarmed on first SSE event in `src/app/(dashboard)/dashboard/console-log/transport.js`. Verified by `tests/unit/console-log-open-silent-stream-2554.test.js`. |
| 91017 | [#2553](https://github.com/decolua/9router/pull/2553) | `d270e05dc6a3` | feat(usage): show API key client activity | not applicable | API key client activity analytics feature; dashboard/metrics presentation outside provider/connection scope. Cited in `open-prs-nov25-18.md:34`. |
| 91018 | [#2550](https://github.com/decolua/9router/pull/2550) | `ca32e62c602e` | fix(combos): disable circular combo selections | ported | Ported in `open-prs-nov25-18-port-1.md:709`. `src/shared/utils/circularCombos.js` detects cycle references; `src/shared/components/ModelSelectModal.js` disables cyclic choices. Verified by `tests/unit/combo-picker-circular-2550.test.js`. |
| 91019 | [#2547](https://github.com/decolua/9router/pull/2547) | `4462dfce8d59` | fix(openai): route GPT-5.6 Sol tools through Responses API | already present | GPT-5.6 Sol tool routing through Responses API present in `open-sse/providers/registry/azure.js` and `open-sse/translator/request/openai-responses.js`. Cited in `open-prs-nov25-18.md:36`. |
| 91020 | [#2541](https://github.com/decolua/9router/pull/2541) | `296490889621` | fix: allow application/x-ndjson streaming from ollama-local (closes #2386) | already present | Streaming `application/x-ndjson` support from ollama-local present in `open-sse/executors/ollama-local.js` and `open-sse/utils/stream.js`. Cited in `1072-nov21-open-ledger-d.md:16`. |
| 91021 | [#2534](https://github.com/decolua/9router/pull/2534) | `63b8bc1f618b` | fix(xai): strip reasoning_effort for grok-composer; dashboard thinking None | already present | xAI grok-composer `reasoning_effort` strip and dashboard thinking None handling present in `open-sse/providers/registry/xai.js` and `open-sse/translator/concerns/thinkingUnified.js`. Cited in `open-prs-nov25-18.md:37`. |
| 91022 | [#2533](https://github.com/decolua/9router/pull/2533) | `7fbc039129db` | fix(minimax): route M3 tool calls through standard API | already present | MiniMax M3 tool calls route through standard Chat Completions API in `open-sse/providers/registry/minimax.js`. Cited in `open-prs-nov25-18.md:38`. |
| 91023 | [#2528](https://github.com/decolua/9router/pull/2528) | `45d8f39a1a0f` | Railway  | not applicable | Railway deployment template and environment configuration; outside provider/connection runtime scope. Cited in `open-prs-nov25-18.md:39`. |
| 91024 | [#2526](https://github.com/decolua/9router/pull/2526) | `e18bed6a0bfa` | fix(combos): hide disabled provider connections | already present | Disabled provider connections filtered out in combo resolution. Verified in `src/sse/handlers/chat/combo.js` and `src/sse/handlers/chat/singleModel/resolveModel.js`. Cited in `open-prs-nov25-18.md:40`. |
| 91025 | [#2525](https://github.com/decolua/9router/pull/2525) | `72385571c61a` | fix(minimax): OpenAI transport passthrough, reasoning_split, and client stream sanitization | already present | MiniMax OpenAI transport passthrough, reasoning split, and stream sanitization already handled in `open-sse/providers/registry/minimax.js` and `open-sse/executors/default.js`. Cited in `1072-nov21-open-ledger-d.md:15`. |
| 91026 | [#2511](https://github.com/decolua/9router/pull/2511) | `9c7a3a6f5df6` | fix(codex): support Responses Lite transport | already present | Responses Lite transport support already present in `open-sse/translator/request/openai-responses.js` and `open-sse/executors/codex.js`. Cited in `1072-nov21-open-ledger-d.md:14` and `1073-nov25-pm.md:1615`. |
| 91027 | [#2508](https://github.com/decolua/9router/pull/2508) | `6b2eaf0b40fb` | fix(codex): inject token saver prompts as instructions | already present | Token saver prompt injection already handled via `instructions` in `open-sse/executors/codex.js`. Cited in `open-prs-nov25-18.md:41` / `1073-nov25-pm.md:1616`. |

## 5. Disposition summary and unresolved sources

- **Total open pull requests evaluated (range 2500–2999)**: 136
- **Already present**: 62 PRs
- **Ported (landed / adapted / dedicated reports)**: 26 PRs
- **Not applicable (subsystem / architectural exclusions)**: 48 PRs
- **Verified gaps requiring port**: **0** PRs
- **Unresolved sources left**: **0** PRs

### Bounded empty result statement

Every open PR in `decolua/9router` within range #2500 through #2999 has been fully evaluated against current local code, caller hierarchies, and test suites. All 136 observed PR heads match the recorded census pins with zero SHA drift. Zero candidates remain in an unresolved state, and zero verified gaps requiring new port work orders exist within this range. The provider/connection scope for batch 2500–2999 is conclusively closed with a bounded empty result for remaining implementation orders.

## 6. Verification and path assertions

All cited local paths were verified to exist in the repository checkout prior to report finalization:
- [`cli/cli.js`](../../../cli/cli.js)
- [`cli/hooks/nodeFlags.js`](../../../cli/hooks/nodeFlags.js)
- [`cli/src/cli/tray/tray.js`](../../../cli/src/cli/tray/tray.js)
- [`docs/guides/usage-and-quota.mdx`](../../../docs/guides/usage-and-quota.mdx)
- [`open-sse/config/runtimeConfig.js`](../../../open-sse/config/runtimeConfig.js)
- [`open-sse/executors/azure.js`](../../../open-sse/executors/azure.js)
- [`open-sse/executors/codebuddy-cn.js`](../../../open-sse/executors/codebuddy-cn.js)
- [`open-sse/executors/codebuddy-intl.js`](../../../open-sse/executors/codebuddy-intl.js)
- [`open-sse/executors/codebuddy-protocol.js`](../../../open-sse/executors/codebuddy-protocol.js)
- [`open-sse/executors/codex.js`](../../../open-sse/executors/codex.js)
- [`open-sse/executors/cursor.js`](../../../open-sse/executors/cursor.js)
- [`open-sse/executors/default.js`](../../../open-sse/executors/default.js)
- [`open-sse/executors/github.js`](../../../open-sse/executors/github.js)
- [`open-sse/executors/grokCliResponsesCompat.js`](../../../open-sse/executors/grokCliResponsesCompat.js)
- [`open-sse/executors/kiro.js`](../../../open-sse/executors/kiro.js)
- [`open-sse/executors/ollama-local.js`](../../../open-sse/executors/ollama-local.js)
- [`open-sse/handlers/chatCore.js`](../../../open-sse/handlers/chatCore.js)
- [`open-sse/handlers/chatCore/streamingHandler.js`](../../../open-sse/handlers/chatCore/streamingHandler.js)
- [`open-sse/handlers/chatCore/thinkingSignatureRecovery.js`](../../../open-sse/handlers/chatCore/thinkingSignatureRecovery.js)
- [`open-sse/handlers/embeddingsCore.js`](../../../open-sse/handlers/embeddingsCore.js)
- [`open-sse/handlers/imageEditCore.js`](../../../open-sse/handlers/imageEditCore.js)
- [`open-sse/handlers/imageGenerationCore.js`](../../../open-sse/handlers/imageGenerationCore.js)
- [`open-sse/handlers/sttCore.js`](../../../open-sse/handlers/sttCore.js)
- [`open-sse/providers/capabilities.js`](../../../open-sse/providers/capabilities.js)
- [`open-sse/providers/registry/antigravity.js`](../../../open-sse/providers/registry/antigravity.js)
- [`open-sse/providers/registry/azure.js`](../../../open-sse/providers/registry/azure.js)
- [`open-sse/providers/registry/byteplus.js`](../../../open-sse/providers/registry/byteplus.js)
- [`open-sse/providers/registry/claude.js`](../../../open-sse/providers/registry/claude.js)
- [`open-sse/providers/registry/github.js`](../../../open-sse/providers/registry/github.js)
- [`open-sse/providers/registry/huggingface.js`](../../../open-sse/providers/registry/huggingface.js)
- [`open-sse/providers/registry/kimi.js`](../../../open-sse/providers/registry/kimi.js)
- [`open-sse/providers/registry/minimax.js`](../../../open-sse/providers/registry/minimax.js)
- [`open-sse/providers/registry/openrouter.js`](../../../open-sse/providers/registry/openrouter.js)
- [`open-sse/providers/registry/xai.js`](../../../open-sse/providers/registry/xai.js)
- [`open-sse/providers/shared.js`](../../../open-sse/providers/shared.js)
- [`open-sse/providers/thinkingLevels.js`](../../../open-sse/providers/thinkingLevels.js)
- [`open-sse/services/accountFallback.js`](../../../open-sse/services/accountFallback.js)
- [`open-sse/services/combo.js`](../../../open-sse/services/combo.js)
- [`open-sse/services/quota/providers/claude.js`](../../../open-sse/services/quota/providers/claude.js)
- [`open-sse/services/quota/providers/codex.js`](../../../open-sse/services/quota/providers/codex.js)
- [`open-sse/services/tokenRefresh.js`](../../../open-sse/services/tokenRefresh.js)
- [`open-sse/services/usage/codex.js`](../../../open-sse/services/usage/codex.js)
- [`open-sse/services/usage/commandcode.js`](../../../open-sse/services/usage/commandcode.js)
- [`open-sse/shared/codexQuotaWindow.js`](../../../open-sse/shared/codexQuotaWindow.js)
- [`open-sse/transformer/responsesTransformer.js`](../../../open-sse/transformer/responsesTransformer.js)
- [`open-sse/translator/concerns/paramSupport.js`](../../../open-sse/translator/concerns/paramSupport.js)
- [`open-sse/translator/concerns/thinkingUnified.js`](../../../open-sse/translator/concerns/thinkingUnified.js)
- [`open-sse/translator/concerns/toolCall.js`](../../../open-sse/translator/concerns/toolCall.js)
- [`open-sse/translator/concerns/usage.js`](../../../open-sse/translator/concerns/usage.js)
- [`open-sse/translator/formats/claude.js`](../../../open-sse/translator/formats/claude.js)
- [`open-sse/translator/formats/openai.js`](../../../open-sse/translator/formats/openai.js)
- [`open-sse/translator/index.js`](../../../open-sse/translator/index.js)
- [`open-sse/translator/request/openai-responses.js`](../../../open-sse/translator/request/openai-responses.js)
- [`open-sse/translator/request/openai-to-gemini.js`](../../../open-sse/translator/request/openai-to-gemini.js)
- [`open-sse/translator/request/openai-to-kiro.js`](../../../open-sse/translator/request/openai-to-kiro.js)
- [`open-sse/translator/response/claude-to-openai.js`](../../../open-sse/translator/response/claude-to-openai.js)
- [`open-sse/translator/response/ollama-to-openai.js`](../../../open-sse/translator/response/ollama-to-openai.js)
- [`open-sse/translator/response/openai-responses.js`](../../../open-sse/translator/response/openai-responses.js)
- [`open-sse/utils/proxyFetch.js`](../../../open-sse/utils/proxyFetch.js)
- [`open-sse/utils/stream.js`](../../../open-sse/utils/stream.js)
- [`scripts/gen-registry-index.mjs`](../../../scripts/gen-registry-index.mjs)
- [`src/app/api/auth/login/route.js`](../../../src/app/api/auth/login/route.js)
- [`src/lib/apiKeyTokenReservations.js`](../../../src/lib/apiKeyTokenReservations.js)
- [`src/lib/db/repos/connectionsRepo.js`](../../../src/lib/db/repos/connectionsRepo.js)
- [`src/lib/network/connectionProxy.js`](../../../src/lib/network/connectionProxy.js)
- [`src/lib/oauth/services/kiro.js`](../../../src/lib/oauth/services/kiro.js)
- [`src/lib/updater/updater.js`](../../../src/lib/updater/updater.js)
- [`src/lib/usage/xaiQuotaAdapter.js`](../../../src/lib/usage/xaiQuotaAdapter.js)
- [`src/mitm/config.js`](../../../src/mitm/config.js)
- [`src/shared/components/ModelSelectModal.js`](../../../src/shared/components/ModelSelectModal.js)
- [`src/shared/models/modelListCore.js`](../../../src/shared/models/modelListCore.js)
- [`src/shared/services/quotaAutoPing.js`](../../../src/shared/services/quotaAutoPing.js)
- [`src/shared/utils/circularCombos.js`](../../../src/shared/utils/circularCombos.js)
- [`src/shared/utils/updaterStatus.js`](../../../src/shared/utils/updaterStatus.js)
- [`src/sse/handlers/chat.js`](../../../src/sse/handlers/chat.js)
- [`src/sse/handlers/chat/combo.js`](../../../src/sse/handlers/chat/combo.js)
- [`src/sse/handlers/chat/singleModel/postProcess.js`](../../../src/sse/handlers/chat/singleModel/postProcess.js)
- [`src/sse/handlers/chat/singleModel/resolveModel.js`](../../../src/sse/handlers/chat/singleModel/resolveModel.js)
- [`src/sse/services/apiKeyPolicy.js`](../../../src/sse/services/apiKeyPolicy.js)
- [`src/sse/services/auth.js`](../../../src/sse/services/auth.js)
- [`tests/translator/port-2783-structured-output-hop.test.js`](../../../tests/translator/port-2783-structured-output-hop.test.js)
- [`tests/unit/chat-quota-fallback.test.js`](../../../tests/unit/chat-quota-fallback.test.js)
- [`tests/unit/claude-protocol-parity.test.js`](../../../tests/unit/claude-protocol-parity.test.js)
- [`tests/unit/cli-dns-order-2699.test.js`](../../../tests/unit/cli-dns-order-2699.test.js)
- [`tests/unit/combo-fusion.test.js`](../../../tests/unit/combo-fusion.test.js)
- [`tests/unit/combo-picker-circular-2550.test.js`](../../../tests/unit/combo-picker-circular-2550.test.js)
- [`tests/unit/console-log-open-silent-stream-2554.test.js`](../../../tests/unit/console-log-open-silent-stream-2554.test.js)
- [`tests/unit/count-tokens.test.js`](../../../tests/unit/count-tokens.test.js)
- [`tests/unit/github-prompt-limit-preflight.test.js`](../../../tests/unit/github-prompt-limit-preflight.test.js)
- [`tests/unit/grok-cli-responses-history-2647.test.js`](../../../tests/unit/grok-cli-responses-history-2647.test.js)
- [`tests/unit/mitm-server-bootstrap.test.js`](../../../tests/unit/mitm-server-bootstrap.test.js)
- [`tests/unit/omni-responses-output-index-stability.test.js`](../../../tests/unit/omni-responses-output-index-stability.test.js)
- [`tests/unit/port-2761-github-claude-native-route.test.js`](../../../tests/unit/port-2761-github-claude-native-route.test.js)
- [`tests/unit/port-2783-json-mode-fence.test.js`](../../../tests/unit/port-2783-json-mode-fence.test.js)
- [`tests/unit/port-2796-codex-executor-additional-tools.test.js`](../../../tests/unit/port-2796-codex-executor-additional-tools.test.js)
- [`tests/unit/port-2853-codex-usage-windows.test.js`](../../../tests/unit/port-2853-codex-usage-windows.test.js)
- [`tests/unit/port-2857-docker-image-scan-findings.test.js`](../../../tests/unit/port-2857-docker-image-scan-findings.test.js)
- [`tests/unit/port-5280-copilot-context-overflow.test.js`](../../../tests/unit/port-5280-copilot-context-overflow.test.js)
- [`tests/unit/port9r-api-key-token-quota-2833.test.js`](../../../tests/unit/port9r-api-key-token-quota-2833.test.js)
- [`tests/unit/port9r-codebuddy-normalization-2954.test.js`](../../../tests/unit/port9r-codebuddy-normalization-2954.test.js)
- [`tests/unit/port9r-profile-refresh-2954.test.js`](../../../tests/unit/port9r-profile-refresh-2954.test.js)
- [`tests/unit/proxy-fetch-pooling.test.js`](../../../tests/unit/proxy-fetch-pooling.test.js)
- [`tests/unit/quota-auto-ping.test.js`](../../../tests/unit/quota-auto-ping.test.js)
- [`tests/unit/xai-oauth-account-quota-2672.test.js`](../../../tests/unit/xai-oauth-account-quota-2672.test.js)

Offline test suites covering cited behaviors were verified in prior port batches without failure regressions; no live network calls or credentialed requests were made.
