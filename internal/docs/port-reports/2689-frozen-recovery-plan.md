# #2689 frozen draft recovery plan

Frozen source: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` → `8f4fc37ee778aeb99f59e450de5ff932e95dae1b` (779 paths). Current main at inventory time: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8` (2026-11-28T04:23:35Z). Decision #22: keep #2689 open, draft and unqualified; recover independent current-main vertical slices. Per-path exact blobs, source commits, dispositions and evidence are in [the inventory](2689-frozen-recovery-inventory.json).

## Recovery order

Every new slice starts at the then-current `main` and carries frozen source for its assigned paths. Preserve every test. Resolve drift for each path before READY; different blobs do not prove supersession. Do not force-push the frozen draft.

1. **Architecture and safety fixes first.** Prioritize state isolation, account scoping, replay/dispatch guards and timeout/error policy with their tests and docs. Split mixed commits into the smallest independent vertical slices.
2. **Provider/auth slices.** Keep each implementation with its tests, fixtures and docs. #2722 claims exactly five paths listed in the inventory (open PR head `886df9aa50e47cf64e4ef7d9eacb3f049ba39326`). #2719 is open at `bf9b826e3ec31f301c582b39ef83b8ae47eedbd3`, but its exact changed paths do not overlap this inventory. Signature (`9bd0a92`), Zai (`eb93ade`, `e6b7725`, `b3beedef`, `21a0d5e`) and Bedrock timeout (`1d128e86`) are unresolved ownership leads: supplied hashes did not identify an open PR in the read; no path is claimed for them. Bedrock timeout remains a separate parent-dependent patch.
3. **One final registration slice (`slice-REGISTRATION-FINAL`).** It contains only the registration/catalog/routing/import residual rows assigned to that ID. Prerequisites: provider source slices resolved; re-read current main and existing queued batch ownership. Do not duplicate registration work.
4. **Remaining coherent slices.** Numeric `slice-NNN` IDs are initial path-group anchors based on latest Git source commit recorded for each path, not author identity. Split mixed source/test/docs units while preserving a disjoint exact union. Paths without source commits require owner review before a candidate is opened.

## Slice groups

The following exact path groups comprise all slice dispositions; claimed rows and landed-identical rows are excluded. Source commit lists and blob IDs are in the JSON.

### slice-001 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `0078e8de6ab21effe158bb16a9584c37706d8a13`

Paths: `internal/docs/port-reports/provider-signin-cursor-parity.md`, `src/lib/oauth/providerParity/cursor/index.js`, `src/lib/oauth/providerParity/cursor/registration.json`, `src/lib/oauth/services/cursor.js`, `src/lib/oauth/services/cursorLogin.js`, `tests/unit/provider-signin-cursor-parity.test.js`

### slice-002 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `008a493e9156e461462ec31dc3313a5741cc3af2`, `277707935d6a54f165bbfd931cd9c1fffccba431`

Paths: `internal/docs/port-reports/provider-signin-trae-parity.md`, `open-sse/executors/trae.js`, `src/lib/oauth/providerParity/trae/callback.js`, `src/lib/oauth/providerParity/trae/registration.json`, `tests/unit/provider-signin-trae-parity.test.js`

### slice-003 (8 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `02c4529167800475bc5ba3b7d4cb6c5ad9defd3f`

Paths: `internal/docs/port-reports/native-upstage-embedding.md`, `open-sse/services/providerParity/native-upstage-embedding/adapter.js`, `open-sse/services/providerParity/native-upstage-embedding/config.js`, `open-sse/services/providerParity/native-upstage-embedding/http.js`, `open-sse/services/providerParity/native-upstage-embedding/index.js`, `open-sse/services/providerParity/native-upstage-embedding/registration.json`, `open-sse/services/providerParity/native-upstage-embedding/request.js`, `tests/unit/native-upstage-embedding.test.js`

### slice-004 (15 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `061402c246f0ebe76f7b034d7295f9225b4b671a`, `d3d08fb6e1d9b0da21fe88bc4ae8ae929c492b7b`, `45e02689442a2a00aad4509811063d00c8469210`, `621e797982b962f67f7c7aaaaff9e94c87a267de`

Paths: `internal/docs/port-reports/native-dashscope-image.md`, `internal/docs/port-reports/native-dashscope-tts.md`, `internal/docs/port-reports/native-dashscope-video.md`, `open-sse/services/providerParity/native-dashscope-image/image.js`, `open-sse/services/providerParity/native-dashscope-image/index.js`, `open-sse/services/providerParity/native-dashscope-image/regions.js`, `open-sse/services/providerParity/native-dashscope-image/registration.json`, `open-sse/services/providerParity/native-dashscope-tts/config.js`, `open-sse/services/providerParity/native-dashscope-tts/index.js`, `open-sse/services/providerParity/native-dashscope-tts/registration.json`, `open-sse/services/providerParity/native-dashscope-tts/tts.js`, `open-sse/services/providerParity/native-dashscope-video/config.js`, `open-sse/services/providerParity/native-dashscope-video/index.js`, `open-sse/services/providerParity/native-dashscope-video/registration.json`, `tests/unit/native-dashscope-region-parity.test.js`

### slice-005 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `0a509a39fa6d051eb2e171b8b398e9a2c3478a27`, `71f0bbb43d0115d738a1359356963a681f83b5f1`

Paths: `internal/docs/port-reports/native-pollinations-tts-stt.md`, `open-sse/services/providerParity/native-pollinations-tts-stt/http.js`, `open-sse/services/providerParity/native-pollinations-tts-stt/registration.json`, `open-sse/services/providerParity/native-pollinations-tts-stt/tts.js`, `tests/unit/pollinations-audio-original-contract.test.js`

### slice-006 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `0b7626f16631d06557419af1c1bbcc3768ec43c5`

Paths: `internal/docs/port-reports/native-together-rerank.md`, `open-sse/services/providerParity/native-together-rerank/adapter.js`, `open-sse/services/providerParity/native-together-rerank/config.js`, `open-sse/services/providerParity/native-together-rerank/index.js`, `open-sse/services/providerParity/native-together-rerank/registration.json`, `open-sse/services/providerParity/native-together-rerank/service.js`, `tests/unit/native-together-rerank.test.js`

### slice-007 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `0fc245dc6a3200dcd4dff4f165d79704b96ad1d1`, `8eae8304a6d4974cf36c696bda82f1043f852992`

Paths: `open-sse/services/providerParity/native-lmarena-image/config.js`

### slice-008 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `17f7b6591256430b5d5d08347e93b7d5b7a81693`, `42175e582bd2cefadfc1542b2efb1aa4bbe8ebe0`

Paths: `open-sse/services/providerParity/native-fal-realtime/msgpack.js`, `open-sse/services/providerParity/native-fal-realtime/realtime.js`, `open-sse/services/providerParity/native-fal-realtime/schema.js`, `open-sse/services/providerParity/native-fal-realtime/socket.js`

### slice-009 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `1972d33ede68a62dc26bc2af609abed9d6614397`

Paths: `open-sse/services/providerParity/native-uc-chat/protocol.js`, `open-sse/services/providerParity/native-uc-chat/toolDialect.js`

### slice-010 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `1a2b9518632323e7ba8002991dc29183f862334a`, `3b6970fb055b6283f2804648e3794bbbd097acd6`, `97e142c354ef20fa7b1b36f40cd6d834c3503b79`, `a883d041e5c9473100268a85dee6586f9bcfea54`

Paths: `internal/docs/port-reports/native-image-upscale.md`, `tests/unit/syntx-upscale-options.test.js`

### slice-011 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `1ae0a4b4551a18a2a29410a6632ce369a65775d1`

Paths: `internal/docs/port-reports/provider-signin-gapgpt-parity.md`, `src/lib/oauth/providerParity/gapgpt/config.js`, `src/lib/oauth/providerParity/gapgpt/index.js`, `src/lib/oauth/providerParity/gapgpt/loopback.js`, `src/lib/oauth/providerParity/gapgpt/provider.js`, `src/lib/oauth/providerParity/gapgpt/registration.json`, `tests/unit/provider-signin-gapgpt-parity.test.js`

### slice-012 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `1cce5b70241acd10e733a83d7012a190bb618e97`

Paths: `src/lib/oauth/kiroExternalIdp.js`, `src/lib/oauth/providerParity/kiro/index.js`, `src/lib/oauth/providerParity/kiro/registration.json`, `tests/unit/provider-signin-kiro-parity.test.js`

### slice-013 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `1e3c7a5fb512e29b6257cc30c7f97c09b00b2bdd`

Paths: `internal/docs/port-reports/native-sensenova-image.md`, `open-sse/services/providerParity/native-sensenova-image/config.js`, `open-sse/services/providerParity/native-sensenova-image/http.js`, `open-sse/services/providerParity/native-sensenova-image/image.js`, `open-sse/services/providerParity/native-sensenova-image/index.js`, `open-sse/services/providerParity/native-sensenova-image/registration.json`, `tests/unit/native-sensenova-image.test.js`

### slice-014 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `1ef52f019e6b9eafadbe6410e239fd57c1e7dc46`, `287166c7229cb5d6efdf79d4d21ff80a0003d19c`

Paths: `open-sse/services/providerParity/native-firecrawl-search/service.js`

### slice-015 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `2227b3d3b928ff64bc849235e0bea7ae8c246c1e`, `7b81d9914c8d354bbd5977201ab597de0342f4c0`

Paths: `open-sse/services/providerParity/native-elevenlabs-music/index.js`

### slice-016 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `22c352f6acdf2b21435a4eba8ebe76973d0b1ef6`

Paths: `open-sse/translator/request/openai-to-gemini.js`, `open-sse/translator/response/gemini-to-claude.js`

### slice-017 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `26a06e0bee50f1de9b23317e1c034f5d60751720`, `67cbace26e808266c18c260cbd0c68fb5a5d9502`

Paths: `internal/docs/port-reports/provider-signin-iflow-parity.md`, `src/lib/oauth/providerParity/iflow/registration.json`, `tests/unit/provider-signin-iflow-parity.test.js`

### slice-018 (30 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `2798fdf502a676aa51ce0385e34bc74a1615bf35`, `0a35480c1622d6107a2fe148f5ec120fc5ae06d6`, `b5e52b4591205510ce85bf062de30092d877e133`, `277cf76587dafb9ddfd3f94dc5826663fc90f2a2`, `dae91d14a9bb3b5f89b4e102f712650fb0cc6b42`, `ab24ef03259d2ec826744a2fefe5fa9185077de3`, `a9752d6f7c7a042b818d1d9d0988b8f64730a9f2`, `da2594fb45ec4092747609cfb440e0f2630b50a9`, `63c1a734b46c2c7c7f7445e5db5de6e72e216ffc`, `67a9034e9805b8ba00eec3f7bddb95b74b78cef2`, `85cb28dd2e42d48532848a95208fec191c365e77`, `9e4f62c6b513e76d7e3dd4918fe29a5376028ab7`, `78ed18c37c8aee17787636fe55b1a2278ef7c3d6`, `880f8e487ed00b15bd4fab3cc76ef5f42e250658`, `6e7afef8f2346e834d640a1709ec209e7684fd36`, `ec1a9e89f5f32efa3b5972c12d99085f772be1e6`, `32fe653fc81912114c65a640cc2bd9e39c0ac3c5`, `9a72626a26afa2affce697712afa1ae51422c9f9`, `074bf8d5f2c9d67e987dd3883ecf526dab1f6129`, `991f14a90adbb97b16df9a965d0f89514b29b0bf`

Paths: `docs/providers/haiper.md`, `docs/providers/kie-audio.md`, `docs/providers/leonardo.md`, `docs/providers/web-cookie.mdx`, `extensions/provider-cookie-capture/manifest.json`, `open-sse/handlers/imageEditCore.js`, `src/app/(dashboard)/dashboard/providers/[id]/hooks/useProviderDetail.js`, `src/app/(dashboard)/dashboard/providers/[id]/sections/ProviderDetailSections.jsx`, `src/shared/models/modelListCore.js`, `src/sse/handlers/chat/singleModel/resolveModel.js`, `src/sse/handlers/imageEdit.js`, `src/sse/handlers/stt.js`, `src/sse/handlers/video.js`, `src/sse/services/auth.js`, `tests/unit/media-async-usage.test.js`, `tests/unit/media-direct-video-usage.test.js`, `tests/unit/native-haiper-video-image.test.js`, `tests/unit/native-kie-tts-stt.test.js`, `tests/unit/native-kie-video-image.test.js`, `tests/unit/native-leonardo-image-edits.test.js`, `tests/unit/native-leonardo-video-image.test.js`, `tests/unit/native-veoaifree-web-video.test.js`, `tests/unit/omni-existing-image-model-kind.test.js`, `tests/unit/omniroute-batch-c-provider-fixes.test.js`, `tests/unit/omniroute-simple-c-providers.test.js`, `tests/unit/omniroute-websession-runtime.test.js`, `tests/unit/provider-cookie-import-contracts.test.js`, `tests/unit/register-native-02-original-contract.test.js`, `tests/unit/register-native-03.test.js`, `tests/unit/veoaifree-web-session-selection.test.js`

### slice-019 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `287166c7229cb5d6efdf79d4d21ff80a0003d19c`

Paths: `internal/docs/port-reports/native-firecrawl-search.md`, `open-sse/services/providerParity/native-firecrawl-search/adapter.js`, `open-sse/services/providerParity/native-firecrawl-search/config.js`, `open-sse/services/providerParity/native-firecrawl-search/index.js`, `open-sse/services/providerParity/native-firecrawl-search/registration.json`, `tests/unit/native-firecrawl-search.test.js`

### slice-020 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `287f64e2629b3edfb26ee83f476459ed5db40fc3`

Paths: `internal/docs/port-reports/cpa-codex-quota-dbe641f.md`, `open-sse/executors/codex.js`, `open-sse/shared/codexQuotaWindow.js`, `open-sse/utils/error.js`, `tests/unit/cpa-codex-quota-parity.test.js`

### slice-021 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `2a3bfa4fa1f333e7883d24ef1f334b9b29bb2a00`

Paths: `internal/docs/port-reports/provider-signin-claude-parity.md`, `src/lib/oauth/providerParity/claude/exchange.js`, `src/lib/oauth/providerParity/claude/registration.json`, `tests/unit/provider-signin-claude-parity.test.js`

### slice-022 (16 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `2a665d7161b317d5958dcdd985b122228654887d`, `804f943aab4ef8ad5f14de01142a9088b4f41cbc`, `dae91d14a9bb3b5f89b4e102f712650fb0cc6b42`, `85cb28dd2e42d48532848a95208fec191c365e77`, `277cf76587dafb9ddfd3f94dc5826663fc90f2a2`, `2798fdf502a676aa51ce0385e34bc74a1615bf35`, `78ed18c37c8aee17787636fe55b1a2278ef7c3d6`, `da2594fb45ec4092747609cfb440e0f2630b50a9`, `a9752d6f7c7a042b818d1d9d0988b8f64730a9f2`, `abd5ae8d3ed8419286be2d6c1d1266a9a27d847e`, `7031d1d9230436c453fb44a2c3533d7bf15aa52a`, `f06fa12d7694f8531917c622e80ca496f7439764`, `f6d1ff57638f427289854081d5839c08cc62a572`, `3a850e97702b926c4d8db4f25d0657024db27b75`

Paths: `docs/providers/api-key-providers.mdx`, `docs/providers/deapi.md`, `docs/providers/novita-video.md`, `open-sse/AGENT-INDEX.md`, `open-sse/handlers/embeddingProviders/index.js`, `open-sse/handlers/embeddingsCore.js`, `open-sse/handlers/imageProviders/index.js`, `open-sse/handlers/sttCore.js`, `open-sse/handlers/ttsProviders/index.js`, `open-sse/handlers/videoProviders/index.js`, `src/sse/handlers/tts.js`, `tests/unit/native-deapi-embedding.test.js`, `tests/unit/native-deapi-tts-stt.test.js`, `tests/unit/native-deapi-video-image.test.js`, `tests/unit/native-novita-video.test.js`, `tests/unit/register-native-05.test.js`

### slice-023 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `2bce18c17cd042f7a96f0a11509d7a602e558407`

Paths: `internal/docs/port-reports/provider-signin-kimi-parity.md`, `src/lib/oauth/providerParity/kimi/config.js`, `src/lib/oauth/providerParity/kimi/identity.js`, `src/lib/oauth/providerParity/kimi/index.js`, `src/lib/oauth/providerParity/kimi/registration.json`, `tests/unit/provider-signin-kimi-parity.test.js`

### slice-024 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `2ceabcaaae0fc529c7e66c17ec11f3a878f16e0c`

Paths: `internal/docs/port-reports/native-nanogpt-image.md`, `open-sse/services/providerParity/native-nanogpt-image/config.js`, `open-sse/services/providerParity/native-nanogpt-image/http.js`, `open-sse/services/providerParity/native-nanogpt-image/image.js`, `open-sse/services/providerParity/native-nanogpt-image/index.js`, `open-sse/services/providerParity/native-nanogpt-image/registration.json`, `tests/unit/native-nanogpt-image.test.js`

### slice-025 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `317aab1bb556d39b1feb92911af6a74e595e5a9b`, `59d3d2678e428e841c4207521270f7b6a286227b`, `54375efc394248e0fbdfabd7c5f14114b3daeb58`, `5aa5d24d1b941d16a610ff0f94a66f14f63d5198`, `8a6ec64bd0752166ea7e6514898a762946b88ed0`, `9df8363de9ff90d00029b1ce8a07744ec8535970`, `4b1737339975876d3b9c01cf5b41d13da14a4749`, `dae91d14a9bb3b5f89b4e102f712650fb0cc6b42`

Paths: `docs/providers/minimax-code.mdx`, `internal/docs/port-reports/provider-signin-minimax-code-parity.md`, `open-sse/handlers/chatCore.js`, `tests/unit/minimax-code-budget.test.js`

### slice-026 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `34d7640ca3616e99f788b439ff5da831cb42c6eb`

Paths: `internal/docs/port-reports/provider-signin-windsurf-parity.md`, `tests/unit/provider-signin-windsurf-parity.test.js`

### slice-027 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `365058835c537fa50659c916b47763d29abd0ead`

Paths: `internal/docs/port-reports/provider-signin-kimchi-parity.md`, `src/lib/oauth/services/kimchi.js`, `tests/unit/provider-signin-kimchi-parity.test.js`

### slice-028 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `3b6970fb055b6283f2804648e3794bbbd097acd6`, `a883d041e5c9473100268a85dee6586f9bcfea54`

Paths: `open-sse/services/providerParity/native-image-upscale/stability.js`, `open-sse/services/providerParity/native-image-upscale/topaz.js`

### slice-029 (11 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `3bd414d6891ca427bbcbe35dfdce6bb6d85d6c06`, `42175e582bd2cefadfc1542b2efb1aa4bbe8ebe0`

Paths: `internal/docs/port-reports/native-fal-http-websocket.md`, `internal/docs/port-reports/native-fal-realtime.md`, `open-sse/services/providerParity/native-fal-http-websocket/config.js`, `open-sse/services/providerParity/native-fal-http-websocket/endpoint.js`, `open-sse/services/providerParity/native-fal-http-websocket/httpWebsocket.js`, `open-sse/services/providerParity/native-fal-http-websocket/index.js`, `open-sse/services/providerParity/native-fal-http-websocket/realtimeAlias.js`, `open-sse/services/providerParity/native-fal-http-websocket/registration.json`, `open-sse/services/providerParity/native-fal-http-websocket/reply.js`, `open-sse/services/providerParity/native-fal-http-websocket/schema.js`, `tests/unit/native-fal-http-websocket.test.js`

### slice-030 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `3ec1ddba5d63e46a1d9a987d54d1983a31e0028a`, `599d391e52fd370105f20b327cedb3bae5d8fb6d`

Paths: `internal/docs/port-reports/provider-signin-gitlab-parity.md`, `open-sse/executors/gitlab.js`, `src/lib/oauth/providerParity/gitlab/directAccess.js`, `src/lib/oauth/providerParity/gitlab/oauthBinding.js`, `src/lib/oauth/providerParity/gitlab/registration.json`, `tests/unit/provider-signin-gitlab-parity.test.js`

### slice-031 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `3ed8334cf592c809558ecdeffc1882c51d142c4a`, `8a15a7e1bd4e3427f0ba3d547a84c627e597f656`, `f98daacf706ce424759444351098578b53be5809`

Paths: `internal/docs/media-credential-verification-2034.md`

### slice-032 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `41a43cd8965e2bf3a5ac6f83529b551f2f390537`, `94f2cbc6387b96eb6d1bd60d1603d77107a7085e`

Paths: `open-sse/services/providerParity/native-soniox-tts-stt/stt.js`

### slice-033 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `42175e582bd2cefadfc1542b2efb1aa4bbe8ebe0`

Paths: `open-sse/services/providerParity/native-fal-realtime/config.js`, `open-sse/services/providerParity/native-fal-realtime/index.js`, `open-sse/services/providerParity/native-fal-realtime/realtimeSchema.json`, `open-sse/services/providerParity/native-fal-realtime/registration.json`, `tests/unit/native-fal-realtime.test.js`

### slice-034 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `45e02689442a2a00aad4509811063d00c8469210`

Paths: `open-sse/services/providerParity/native-dashscope-tts/http.js`, `tests/unit/native-dashscope-tts.test.js`

### slice-035 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `4a1b91c17f9339bcf9bf4bdfa09e7e524ab0783c`, `1972d33ede68a62dc26bc2af609abed9d6614397`

Paths: `open-sse/services/providerParity/native-uc-chat/attachmentExecutor.js`, `open-sse/services/providerParity/native-uc-chat/attachments.js`, `open-sse/services/providerParity/native-uc-chat/config.js`, `open-sse/services/providerParity/native-uc-chat/index.js`, `open-sse/services/providerParity/native-uc-chat/registration.json`, `tests/unit/uc-chat-attachments.test.js`

### slice-036 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `4a4a22b4758ba5b549b9037f680ed0d350ce6b20`, `59d3d2678e428e841c4207521270f7b6a286227b`, `58b99aae0751fed0e9a1ade5caa2ff988555301c`

Paths: `open-sse/executors/base.js`

### slice-037 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `4b1737339975876d3b9c01cf5b41d13da14a4749`

Paths: `open-sse/handlers/chatCore/antigravityGeminiNative.js`, `open-sse/handlers/chatCore/emptyStreamGuard.js`, `open-sse/translator/formats/gemini.js`, `open-sse/utils/antigravityGeminiNative.js`, `open-sse/utils/stream.js`, `tests/unit/cpa-gemini-replay-parity.test.js`

### slice-038 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `4c59a8ea8c36f3fea95643d1c467d9dbcace68de`

Paths: `open-sse/services/providerParity/native-nanogpt-tts-stt/http.js`, `tests/unit/native-nanogpt-tts-stt.test.js`

### slice-039 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `4cbe54038667656b3df984f8195eaf5d7e4b0332`, `5d009db066f69cf5d2dbc45983f09f174a5af956`, `c27b7a7c3c4c98fdd0b067ed741f87646df738ae`

Paths: `internal/docs/port-reports/native-ocr-vertex-deepseek-ocr.md`, `tests/unit/native-ocr-foundation.test.js`

### slice-040 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `4d47612c27aee7ecd91344e6a503f947b338de68`, `1a2b9518632323e7ba8002991dc29183f862334a`, `3b6970fb055b6283f2804648e3794bbbd097acd6`, `a883d041e5c9473100268a85dee6586f9bcfea54`

Paths: `open-sse/services/providerParity/native-image-upscale/syntx.js`

### slice-041 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `4e0aa07d77c38638a65bc899381e4887cbdb12fc`, `ab24ef03259d2ec826744a2fefe5fa9185077de3`, `da2594fb45ec4092747609cfb440e0f2630b50a9`, `eb8e8892cca42ec5cbee073700cbe1c1a6bee399`, `4c33b57a3a4a87119bb9038af420d1d00761c6d8`

Paths: `docs/providers/vertex-media.md`, `internal/docs/port-reports/native-vertex-tts-stt.md`, `open-sse/services/providerParity/native-vertex-tts-stt/config.js`, `open-sse/services/providerParity/native-vertex-tts-stt/registration.json`, `tests/unit/native-vertex-tts-stt.test.js`, `tests/unit/vertex-retired-transcription.test.js`

### slice-042 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `4e157cfdedd06abfa89186ee73579e5b0d8a2be2`

Paths: `internal/docs/port-reports/native-google-music.md`, `open-sse/services/providerParity/native-google-music/config.js`, `open-sse/services/providerParity/native-google-music/discovery.js`, `open-sse/services/providerParity/native-google-music/registration.json`, `open-sse/services/providerParity/native-google-music/transport.js`, `tests/unit/native-google-music.test.js`

### slice-043 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `4faff019889445f2c0f4d9647acb565866d8dc3b`

Paths: `internal/docs/port-reports/native-bedrock-embedding.md`, `open-sse/services/providerParity/native-bedrock-embedding/http.js`, `open-sse/services/providerParity/native-bedrock-embedding/index.js`, `open-sse/services/providerParity/native-bedrock-embedding/registration.json`, `tests/unit/native-bedrock-embedding.test.js`

### slice-044 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `50196b2c89981a686fd3a243643e4fb09c932cbb`

Paths: `src/lib/oauth/providerParity/cline/exchange.js`, `src/lib/oauth/providerParity/cline/headers.js`, `src/lib/oauth/providerParity/cline/registration.json`

### slice-045 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `518a8138cdc1727d8edae495ae324f0cb0757dce`, `96935b37025b8cd134605748d986946ba557a3a9`, `b0a15920cd4a96e1dca5207422675f0e2605b2e0`

Paths: `internal/docs/windsurf-2034.md`, `tests/unit/windsurf-combo-replay-2034.test.js`

### slice-046 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `51c8d1acff25b8e8a9c91e46fdea9d2bbfc3cbef`, `d20ccbef92488a9a263d6c93817a66270800d8d7`, `a47e13084d881cdd31b521daf385a0378d59ac26`

Paths: `tests/helpers/README.md`, `tests/helpers/upscale-staging-guard.js`, `tests/unit/upscale-staging-runtime-strings.test.js`

### slice-047 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `5454c8b16c9485e2f758cee2a4c7c028b83eb1a1`

Paths: `internal/docs/port-reports/provider-signin-zed-parity.md`, `tests/unit/provider-signin-zed-parity.test.js`

### slice-048 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `546d514ea0e5a0521c5271521bbb87adcdf618ae`, `4a1b91c17f9339bcf9bf4bdfa09e7e524ab0783c`, `c1abe99f6efa60a1dc8a473aa9f936a52fb69834`, `1972d33ede68a62dc26bc2af609abed9d6614397`

Paths: `open-sse/services/providerParity/native-uc-chat/executor.js`, `tests/unit/uc-chat-stream-integrity.test.js`

### slice-049 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `5829302f9c552595a7f6b69426b5f823ba43d7f8`

Paths: `internal/docs/port-reports/native-topaz-image.md`, `open-sse/services/providerParity/native-topaz-image/config.js`, `open-sse/services/providerParity/native-topaz-image/http.js`, `open-sse/services/providerParity/native-topaz-image/image.js`, `open-sse/services/providerParity/native-topaz-image/index.js`, `open-sse/services/providerParity/native-topaz-image/registration.json`, `tests/unit/native-topaz-image.test.js`

### slice-050 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `58b99aae0751fed0e9a1ade5caa2ff988555301c`, `da2594fb45ec4092747609cfb440e0f2630b50a9`, `abd32b7d6df4321130532edb10256fd62a53f231`, `a34a20b69d978a55335e9db69a399644bd5cbb43`, `9ce0d797d8baaf5a26d2c3742709e1a033038135`

Paths: `docs/providers/connecting-accounts.mdx`, `internal/docs/port-reports/provider-signin-copilot-parity.md`, `open-sse/executors/ghe-copilot.js`, `open-sse/executors/github.js`, `src/lib/oauth/gheCopilotProvider.js`, `src/lib/oauth/providerParity/copilot/gheConnection.js`, `tests/unit/ghe-origin-completion-2034.test.js`

### slice-051 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `59d3d2678e428e841c4207521270f7b6a286227b`, `e4af22356e9a057e6c20f262ebdeb61e369a2bbc`, `82e152b9d7008c3e8647d1bab90927bbbff972c6`, `54375efc394248e0fbdfabd7c5f14114b3daeb58`

Paths: `open-sse/services/combo.js`, `tests/unit/minimax-code-provider.test.js`

### slice-052 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `5aa5d24d1b941d16a610ff0f94a66f14f63d5198`

Paths: `src/lib/oauth/providerParity/minimax-code/registration.json`, `src/lib/oauth/providerParity/minimax-code/web.js`, `src/lib/oauth/services/minimax-code.js`

### slice-053 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `5d009db066f69cf5d2dbc45983f09f174a5af956`

Paths: `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/adapter.js`, `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/auth.js`, `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/config.js`, `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/index.js`, `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/ocr.js`, `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/registration.json`, `tests/unit/native-ocr-vertex-deepseek-ocr.test.js`

### slice-054 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `5ff1ff9ba4dcd6bc7f360757395fd057a8915477`, `61b2a634d6afca947948c12028d667506596484a`, `77b386d9d7f43166fc67e78c13d052f8b9cc0bc3`

Paths: `internal/docs/port-reports/native-deepgram-tts.md`, `internal/docs/port-reports/native-fishaudio-tts.md`, `open-sse/services/providerParity/native-deepgram-tts/http.js`, `open-sse/services/providerParity/native-fishaudio-tts/http.js`, `tests/unit/private-audio-503-replay.test.js`

### slice-055 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `617b9c8d8631e4864165f2d31b1d6741bd172078`

Paths: `internal/docs/port-reports/native-duckduckgo-search-search.md`, `open-sse/services/providerParity/native-duckduckgo-search-search/adapter.js`, `open-sse/services/providerParity/native-duckduckgo-search-search/config.js`, `open-sse/services/providerParity/native-duckduckgo-search-search/index.js`, `open-sse/services/providerParity/native-duckduckgo-search-search/registration.json`, `open-sse/services/providerParity/native-duckduckgo-search-search/service.js`, `tests/unit/native-duckduckgo-search-search.test.js`

### slice-056 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `61b2a634d6afca947948c12028d667506596484a`

Paths: `open-sse/services/providerParity/native-deepgram-tts/config.js`, `open-sse/services/providerParity/native-deepgram-tts/discovery.js`, `open-sse/services/providerParity/native-deepgram-tts/index.js`, `open-sse/services/providerParity/native-deepgram-tts/registration.json`, `open-sse/services/providerParity/native-deepgram-tts/tts.js`

### slice-057 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `621e797982b962f67f7c7aaaaff9e94c87a267de`

Paths: `open-sse/services/providerParity/native-dashscope-video/request.js`, `tests/unit/native-dashscope-video.test.js`

### slice-058 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `650614cfcdea9c75cdce8cd8c17d0fa83c1dab61`

Paths: `internal/docs/port-reports/native-revai-stt.md`, `open-sse/services/providerParity/native-revai-stt/config.js`, `open-sse/services/providerParity/native-revai-stt/http.js`, `open-sse/services/providerParity/native-revai-stt/index.js`, `open-sse/services/providerParity/native-revai-stt/registration.json`, `open-sse/services/providerParity/native-revai-stt/stt.js`, `tests/unit/native-revai-stt.test.js`

### slice-059 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `67cbace26e808266c18c260cbd0c68fb5a5d9502`

Paths: `src/lib/oauth/providerParity/iflow/cookie.js`

### slice-060 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `69e161a123fa0124ec38041045446687702cf869`

Paths: `internal/docs/port-reports/provider-signin-codebuddy-parity.md`, `src/lib/oauth/providerParity/codebuddy/registration.json`, `src/lib/oauth/providerParity/codebuddy/state.js`, `tests/unit/provider-signin-codebuddy-parity.test.js`

### slice-061 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `69fdd78e537a0a666bc30ca2af98a7a4c58b1412`, `4b1737339975876d3b9c01cf5b41d13da14a4749`

Paths: `internal/docs/port-reports/cpa-gemini-replay-dbe641f.md`, `internal/docs/port-reports/cpa-gemini-replay-retained-2034.md`, `src/app/api/v1beta/models/[...path]/geminiBridge.js`, `src/app/api/v1beta/models/[...path]/route.js`, `tests/unit/cpa-gemini-replay-retained.test.js`

### slice-062 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `6e00cda503a4456d509671fa3f673906653f3826`

Paths: `internal/docs/port-reports/native-hyperbolic-tts.md`, `open-sse/services/providerParity/native-hyperbolic-tts/config.js`, `open-sse/services/providerParity/native-hyperbolic-tts/http.js`, `open-sse/services/providerParity/native-hyperbolic-tts/index.js`, `open-sse/services/providerParity/native-hyperbolic-tts/registration.json`, `open-sse/services/providerParity/native-hyperbolic-tts/tts.js`, `tests/unit/native-hyperbolic-tts.test.js`

### slice-063 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `6e7afef8f2346e834d640a1709ec209e7684fd36`, `78ed18c37c8aee17787636fe55b1a2278ef7c3d6`, `b8c83f65c0968c87d7b24a03a70c6a9c62c62c74`, `2c2ed5be6fef6c3d6c73b9789c3f4598b8fd1085`

Paths: `internal/docs/port-reports/register-native-02-coverage.md`, `tests/unit/native-fal-ai-music.test.js`, `tests/unit/native-fal-ai-video.test.js`

### slice-064 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `6ef5e20b9e3d8121745c20e9c865b5483ec3b81f`

Paths: `internal/docs/port-reports/native-gladia-stt.md`, `open-sse/services/providerParity/native-gladia-stt/config.js`, `open-sse/services/providerParity/native-gladia-stt/http.js`, `open-sse/services/providerParity/native-gladia-stt/index.js`, `open-sse/services/providerParity/native-gladia-stt/registration.json`, `open-sse/services/providerParity/native-gladia-stt/stt.js`, `tests/unit/native-gladia-stt.test.js`

### slice-065 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `70af90731070fdb2a0c05efdd3fe1e7f69e27d50`

Paths: `internal/docs/port-reports/provider-signin-kilocode-parity.md`, `src/lib/oauth/providerParity/kilocode/errors.js`, `src/lib/oauth/providerParity/kilocode/registration.json`, `tests/unit/provider-signin-kilocode-parity.test.js`

### slice-066 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `71f0bbb43d0115d738a1359356963a681f83b5f1`

Paths: `open-sse/services/providerParity/native-pollinations-tts-stt/config.js`, `open-sse/services/providerParity/native-pollinations-tts-stt/index.js`, `open-sse/services/providerParity/native-pollinations-tts-stt/stt.js`, `tests/unit/native-pollinations-tts-stt.test.js`

### slice-067 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `76eb7885f86215a78fe11ed2ef50a9ce233025e0`

Paths: `open-sse/services/providerParity/native-xiaomi-tts/config.js`, `open-sse/services/providerParity/native-xiaomi-tts/index.js`, `open-sse/services/providerParity/native-xiaomi-tts/registration.json`, `open-sse/services/providerParity/native-xiaomi-tts/tts.js`

### slice-068 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `77b386d9d7f43166fc67e78c13d052f8b9cc0bc3`

Paths: `open-sse/services/providerParity/native-fishaudio-tts/config.js`, `open-sse/services/providerParity/native-fishaudio-tts/index.js`, `open-sse/services/providerParity/native-fishaudio-tts/registration.json`, `open-sse/services/providerParity/native-fishaudio-tts/tts.js`, `open-sse/services/providerParity/native-fishaudio-tts/voices.js`

### slice-069 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `78ed18c37c8aee17787636fe55b1a2278ef7c3d6`, `e55ee74f9e430bf168e7ed501a001e1ac7523a80`, `39e5c34a0da4d46299e1d33623b1634833e0cb76`, `e63b7c7b54ab47db04be7943dbb9034deb6a587a`, `a9752d6f7c7a042b818d1d9d0988b8f64730a9f2`, `7264805f80fe48fe5789b6545456fba8b7216f46`, `da2594fb45ec4092747609cfb440e0f2630b50a9`

Paths: `internal/docs/parity-omni-c71f006-refresh.md`, `internal/docs/port-reports/provider-native-capabilities-1127.md`, `open-sse/handlers/musicGenerationCore.js`, `src/sse/handlers/music.js`

### slice-070 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `7b81d9914c8d354bbd5977201ab597de0342f4c0`

Paths: `internal/docs/port-reports/native-elevenlabs-music.md`, `open-sse/services/providerParity/native-elevenlabs-music/config.js`, `open-sse/services/providerParity/native-elevenlabs-music/registration.json`, `open-sse/services/providerParity/native-elevenlabs-music/transport.js`, `tests/unit/native-elevenlabs-music.test.js`

### slice-071 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `7ecebc7e8c31a6d93301ac7b7b6e78ad8c5224c4`

Paths: `internal/docs/port-reports/provider-signin-qwen-parity.md`, `src/lib/oauth/providerParity/qwen/index.js`, `src/lib/oauth/providerParity/qwen/registration.json`, `src/lib/oauth/services/qwen.js`, `tests/unit/provider-signin-qwen-parity.test.js`

### slice-072 (11 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `804f943aab4ef8ad5f14de01142a9088b4f41cbc`, `5213f6ea40441560bf92e7177ba299443002bcfa`, `1bc724a59219cd639f58f8c0cc8d01ff8d0ebf6d`, `d479ebbfe02db45c094dfa6a78cc4b35f685af1f`, `89ca6161a6323150fdd857000566a4e6f74d3ade`

Paths: `docs/providers/deepinfra.md`, `docs/providers/runwayml.md`, `docs/providers/segmind.md`, `open-sse/handlers/rerankCore.js`, `src/sse/handlers/embeddings.js`, `src/sse/handlers/rerank.js`, `tests/unit/native-deepinfra-embedding-rerank.test.js`, `tests/unit/native-deepinfra-video.test.js`, `tests/unit/native-runwayml-video.test.js`, `tests/unit/native-segmind-video.test.js`, `tests/unit/register-native-04.test.js`

### slice-073 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `820c77a02f9db7de8f2353178511600c23ce9f7e`, `e730c0eec6727acad18a75f9662b0d43abf32c20`, `c5d227674708514c292868e167bdbdddd70eb647`

Paths: `internal/docs/port-reports/provider-signin-xai-grok-cli-parity.md`, `src/lib/oauth/services/xai.js`, `tests/unit/provider-signin-xai-grok-cli-parity.test.js`

### slice-074 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `825b4178123fec49ecd39885de525d99c2268031`, `1eac9c08d72fffd27611c503078de2c3fc4e936f`

Paths: `internal/docs/port-reports/provider-signin-codex-exchange-parity.md`, `internal/docs/port-reports/provider-signin-codex-parity.md`, `internal/docs/port-reports/provider-signin-codex-restoration.md`, `src/lib/oauth/codexImportRecord.js`, `src/lib/oauth/providerParity/codex/index.js`, `src/lib/oauth/providerParity/codex/registration.json`, `tests/unit/provider-signin-codex-exchange-parity.test.js`

### slice-075 (8 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `829b099e5e6960e756fe94688ff1e2a470dfb12e`

Paths: `internal/docs/port-reports/native-nanogpt-embedding.md`, `open-sse/services/providerParity/native-nanogpt-embedding/adapter.js`, `open-sse/services/providerParity/native-nanogpt-embedding/config.js`, `open-sse/services/providerParity/native-nanogpt-embedding/http.js`, `open-sse/services/providerParity/native-nanogpt-embedding/index.js`, `open-sse/services/providerParity/native-nanogpt-embedding/registration.json`, `open-sse/services/providerParity/native-nanogpt-embedding/request.js`, `tests/unit/native-nanogpt-embedding.test.js`

### slice-076 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `8317e228966b3c9c10a5611ed712af627c4cdd9d`, `0a35480c1622d6107a2fe148f5ec120fc5ae06d6`

Paths: `src/lib/providers/cookieImport/README.md`, `src/lib/providers/cookieImport/handlers.js`, `src/shared/utils/cookieImportParser.js`

### slice-077 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `84b4a16baf8a61e975da3c46b8b7879734122c9e`, `4e157cfdedd06abfa89186ee73579e5b0d8a2be2`, `8b687a04208c864b640e72fff002a6611d03e05a`

Paths: `internal/docs/port-reports/native-audio-503-contract.md`, `open-sse/services/providerParity/native-google-music/index.js`, `open-sse/services/providerParity/native-huggingface-tts/http.js`, `tests/unit/native-audio-503-contract.test.js`, `tests/unit/native-huggingface-tts.test.js`

### slice-078 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `84c5b3a9fcffb40a2ac654bbe3fe40303efa4c93`, `50196b2c89981a686fd3a243643e4fb09c932cbb`

Paths: `internal/docs/port-reports/provider-signin-cline-parity.md`, `tests/unit/provider-signin-cline-parity.test.js`

### slice-079 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `868674fbb03b12b3b7d64e1fca9cf37ec94f0c0a`

Paths: `open-sse/services/providerParity/native-mistral-stt/config.js`

### slice-080 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `89bb8bc51fd95644a63a9121223cc9fbcdd47ba6`

Paths: `internal/docs/port-reports/native-speechmatics-stt.md`, `open-sse/services/providerParity/native-speechmatics-stt/config.js`, `open-sse/services/providerParity/native-speechmatics-stt/http.js`, `open-sse/services/providerParity/native-speechmatics-stt/index.js`, `open-sse/services/providerParity/native-speechmatics-stt/registration.json`, `open-sse/services/providerParity/native-speechmatics-stt/stt.js`, `tests/unit/native-speechmatics-stt.test.js`

### slice-081 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `8a6ec64bd0752166ea7e6514898a762946b88ed0`, `9df8363de9ff90d00029b1ce8a07744ec8535970`

Paths: `internal/docs/compression-pipeline-2289.md`, `tests/unit/arch-2289-compression-pipeline.test.js`

### slice-082 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `8b687a04208c864b640e72fff002a6611d03e05a`

Paths: `internal/docs/port-reports/native-huggingface-tts.md`, `open-sse/services/providerParity/native-huggingface-tts/config.js`, `open-sse/services/providerParity/native-huggingface-tts/index.js`, `open-sse/services/providerParity/native-huggingface-tts/registration.json`, `open-sse/services/providerParity/native-huggingface-tts/tts.js`

### slice-083 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `8c93a2295e484cca9f16573fbe6f037abde05f08`

Paths: `internal/docs/port-reports/provider-signin-muse-code-parity.md`, `src/lib/oauth/providerParity/muse-code/device.js`, `src/lib/oauth/providerParity/muse-code/registration.json`, `tests/unit/provider-signin-muse-code-parity.test.js`

### slice-084 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `8e1d8f14be2efedeb095372eb74dee4faf21a304`

Paths: `internal/docs/port-reports/native-jina-search-search.md`, `open-sse/services/providerParity/native-jina-search-search/adapter.js`, `open-sse/services/providerParity/native-jina-search-search/config.js`, `open-sse/services/providerParity/native-jina-search-search/index.js`, `open-sse/services/providerParity/native-jina-search-search/registration.json`, `open-sse/services/providerParity/native-jina-search-search/service.js`, `tests/unit/native-jina-search-search.test.js`

### slice-085 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `8eae8304a6d4974cf36c696bda82f1043f852992`

Paths: `internal/docs/port-reports/native-lmarena-image.md`, `open-sse/services/providerParity/native-lmarena-image/adapter.js`, `open-sse/services/providerParity/native-lmarena-image/contract.js`, `open-sse/services/providerParity/native-lmarena-image/index.js`, `open-sse/services/providerParity/native-lmarena-image/registration.json`, `tests/unit/native-lmarena-image.test.js`

### slice-086 (8 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `91416a37f425fcea61ab5ed5227cced3181f7422`

Paths: `internal/docs/port-reports/native-clova-studio-embedding.md`, `open-sse/services/providerParity/native-clova-studio-embedding/adapter.js`, `open-sse/services/providerParity/native-clova-studio-embedding/config.js`, `open-sse/services/providerParity/native-clova-studio-embedding/http.js`, `open-sse/services/providerParity/native-clova-studio-embedding/index.js`, `open-sse/services/providerParity/native-clova-studio-embedding/registration.json`, `open-sse/services/providerParity/native-clova-studio-embedding/request.js`, `tests/unit/native-clova-studio-embedding.test.js`

### slice-087 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `9458ebaffad03dd98625e802ed0766db10cf700e`, `e61779826971162b2d47c9bf0a45f17fed8d8d38`, `dd2154ace984fb158019f9929eaf489ec3efa3e3`, `a9752d6f7c7a042b818d1d9d0988b8f64730a9f2`, `7264805f80fe48fe5789b6545456fba8b7216f46`, `2cf3c6f43e375c345652cc74fed18c01cee46f06`, `8a37c4009b2343a82c5a7d9202a607bc6254bc80`, `5ec3187857946a1543b2f2e944ee516af5a1f211`

Paths: `internal/docs/README.md`

### slice-088 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `94f2cbc6387b96eb6d1bd60d1603d77107a7085e`

Paths: `internal/docs/port-reports/native-soniox-tts-stt.md`, `open-sse/services/providerParity/native-soniox-tts-stt/config.js`, `open-sse/services/providerParity/native-soniox-tts-stt/http.js`, `open-sse/services/providerParity/native-soniox-tts-stt/index.js`, `open-sse/services/providerParity/native-soniox-tts-stt/registration.json`, `open-sse/services/providerParity/native-soniox-tts-stt/tts.js`, `tests/unit/native-soniox-tts-stt.test.js`

### slice-089 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `96935b37025b8cd134605748d986946ba557a3a9`, `b0a15920cd4a96e1dca5207422675f0e2605b2e0`, `54375efc394248e0fbdfabd7c5f14114b3daeb58`, `287f64e2629b3edfb26ee83f476459ed5db40fc3`, `4ca6ad14772a2d55e549c4d9c0488acf72244e5c`, `60e6b0743b1649f93873736939872a1bc0c8bfdf`

Paths: `open-sse/executors/windsurf.js`, `src/sse/handlers/chat/singleModel/postProcess.js`, `tests/unit/windsurf-gateway-accounting-2034.test.js`

### slice-090 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `97e142c354ef20fa7b1b36f40cd6d834c3503b79`, `a883d041e5c9473100268a85dee6586f9bcfea54`

Paths: `open-sse/services/providerParity/native-image-upscale/index.js`

### slice-091 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `988c144eb425f7c62b69f7f3eb3bb4eb5c7fb5ec`

Paths: `open-sse/services/providerParity/native-google-stt/config.js`, `open-sse/services/providerParity/native-google-stt/socket.js`, `tests/unit/native-google-stt.test.js`

### slice-092 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `991f14a90adbb97b16df9a965d0f89514b29b0bf`, `05dffb513b47d4652c1a5721bb6f30e50c45db7a`, `85cb28dd2e42d48532848a95208fec191c365e77`, `4e0aa07d77c38638a65bc899381e4887cbdb12fc`, `ab24ef03259d2ec826744a2fefe5fa9185077de3`, `da2594fb45ec4092747609cfb440e0f2630b50a9`, `78ed18c37c8aee17787636fe55b1a2278ef7c3d6`

Paths: `internal/docs/port-reports/media-registration-clock-isolation.md`, `tests/unit/provider-media-registration-1127.test.js`, `tests/unit/register-native-01.test.js`, `tests/unit/register-native-02.test.js`

### slice-093 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `9ce0d797d8baaf5a26d2c3742709e1a033038135`

Paths: `src/lib/oauth/providerParity/copilot/index.js`, `src/lib/oauth/services/github.js`

### slice-094 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `9cfc947a5213324fef7180ad7e25f1263a2631e5`, `d96aa436d71efd5b64809f6358aa8197c4d212be`, `b18f7a5ceed2d3f3dde01b0cee91e2cf8733a782`

Paths: `internal/docs/port-reports/native-codex-search-search.md`, `internal/docs/port-reports/native-zai-search-search.md`, `open-sse/services/providerParity/native-codex-search-search/adapter.js`, `open-sse/services/providerParity/native-zai-search-search/adapter.js`, `open-sse/services/providerParity/native-zai-search-search/service.js`, `tests/unit/native-search-shared-sse.test.js`

### slice-095 (12 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `9df8363de9ff90d00029b1ce8a07744ec8535970`

Paths: `open-sse/handlers/chatCore/compressionHook.js`, `open-sse/services/compression/engines/headroomAdapter.js`, `open-sse/services/compression/fidelityGate.js`, `open-sse/services/compression/stage.js`, `open-sse/services/compression/telemetry.js`, `src/app/api/pxpipe/status/route.js`, `src/app/api/settings/route.js`, `src/instrumentation.node.js`, `src/lib/auth/settingsReauth.js`, `src/lib/db/repos/settingsRepo.js`, `src/shared/utils/compressionConfig.js`, `src/sse/handlers/chat/singleModel/dispatch.js`

### slice-096 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `a269ea10663b51b0417a6430b74ac5da23056f6e`, `287f64e2629b3edfb26ee83f476459ed5db40fc3`, `60e6b0743b1649f93873736939872a1bc0c8bfdf`

Paths: `open-sse/executors/vertex.js`, `open-sse/handlers/chatCore/sseToJsonHandler.js`, `open-sse/translator/concerns/geminiTrailingModelTurn.js`, `tests/unit/antigravity-signature-scope-21439-3366.test.js`

### slice-097 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `a34a20b69d978a55335e9db69a399644bd5cbb43`, `9ce0d797d8baaf5a26d2c3742709e1a033038135`

Paths: `tests/unit/provider-signin-copilot-parity.test.js`

### slice-098 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `a3a37f22c99383a4d7d4b9398fef880bc17adf56`, `0679aa2cd439b90cd7c79f03030b437b075c77d9`, `317aab1bb556d39b1feb92911af6a74e595e5a9b`, `4a4a22b4758ba5b549b9037f680ed0d350ce6b20`, `59d3d2678e428e841c4207521270f7b6a286227b`, `54375efc394248e0fbdfabd7c5f14114b3daeb58`, `5aa5d24d1b941d16a610ff0f94a66f14f63d5198`

Paths: `internal/docs/minimax-code-2034.md`, `open-sse/executors/minimax-code.js`, `tests/unit/port9r-5889-minimax-header-timeout.test.js`, `tests/unit/provider-signin-minimax-code-parity.test.js`

### slice-099 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `a484af24604468a7f41556f3a4f023bcb3ba0949`, `85cb28dd2e42d48532848a95208fec191c365e77`, `803e2c02435d7d6a18c827c927e64933ac1aecd5`

Paths: `internal/docs/port-reports/cpa-auth-lifecycle-dbe641f.md`, `open-sse/services/refreshSerializer.js`, `src/lib/db/repos/connectionsRepo.js`, `src/shared/services/initializeApp.js`, `src/shared/services/providerCredentials.js`, `src/sse/services/backgroundTokenRefresh.js`, `tests/unit/cpa-auth-lifecycle-parity.test.js`

### slice-100 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `a53d9debbe1c9cb997673e76b19514edea891ecb`

Paths: `internal/docs/port-reports/provider-signin-qoder-parity.md`, `src/lib/oauth/providerParity/qoder/modes.js`, `src/lib/oauth/providerParity/qoder/registration.json`, `src/lib/oauth/services/qoder.js`, `tests/unit/provider-signin-qoder-parity.test.js`

### slice-101 (12 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `a5758f65473ab1393ff4da67e616420c80c2e42e`

Paths: `internal/docs/port-reports/native-syntx-chat-auth.md`, `open-sse/services/providerParity/native-syntx-chat-auth/auth.js`, `open-sse/services/providerParity/native-syntx-chat-auth/chat.js`, `open-sse/services/providerParity/native-syntx-chat-auth/config.js`, `open-sse/services/providerParity/native-syntx-chat-auth/executor.js`, `open-sse/services/providerParity/native-syntx-chat-auth/images.js`, `open-sse/services/providerParity/native-syntx-chat-auth/index.js`, `open-sse/services/providerParity/native-syntx-chat-auth/models.js`, `open-sse/services/providerParity/native-syntx-chat-auth/registration.json`, `open-sse/services/providerParity/native-syntx-chat-auth/sessions.js`, `open-sse/services/providerParity/native-syntx-chat-auth/transport.js`, `tests/unit/native-syntx-chat-auth.test.js`

### slice-102 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `a883d041e5c9473100268a85dee6586f9bcfea54`

Paths: `open-sse/services/providerParity/native-image-upscale/adobeFirefly.js`, `open-sse/services/providerParity/native-image-upscale/config.js`, `open-sse/services/providerParity/native-image-upscale/http.js`, `open-sse/services/providerParity/native-image-upscale/media.js`, `open-sse/services/providerParity/native-image-upscale/registration.json`, `open-sse/services/providerParity/native-image-upscale/request.js`, `open-sse/services/providerParity/native-image-upscale/result.js`

### slice-103 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `af0f131ca01891f9df840f68d80d57445e6e3712`

Paths: `internal/docs/port-reports/provider-signin-clinepass-parity.md`, `src/lib/oauth/providerParity/clinepass/exchange.js`, `src/lib/oauth/providerParity/clinepass/registration.json`, `tests/unit/provider-signin-clinepass-parity.test.js`

### slice-104 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `b0a15920cd4a96e1dca5207422675f0e2605b2e0`

Paths: `tests/unit/windsurf-error-boundary.test.js`, `tests/unit/windsurf-runtime.test.js`

### slice-105 (9 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `b12b5ae24e1aa7a715900d2e600f4bfe30c32cde`

Paths: `docs/providers/zed-hosted.mdx`, `internal/docs/zed-hosted-followup-2034.md`, `open-sse/executors/zed-hosted.js`, `open-sse/shared/zedHostedAuth.js`, `src/lib/oauth/providerParity/zed-hosted/registration.json`, `src/lib/oauth/zedHostedProvider.js`, `tests/unit/zed-hosted-followup.test.js`, `tests/unit/zed-hosted-oauth-route.test.js`, `tests/unit/zed-hosted-provider.test.js`

### slice-106 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `b18f7a5ceed2d3f3dde01b0cee91e2cf8733a782`

Paths: `open-sse/services/providerParity/native-zai-search-search/config.js`, `open-sse/services/providerParity/native-zai-search-search/index.js`, `open-sse/services/providerParity/native-zai-search-search/registration.json`, `tests/unit/native-zai-search-search.test.js`

### slice-107 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `b19d3328cf450d5e6e465280781ae1ba1631b159`, `61b2a634d6afca947948c12028d667506596484a`, `77b386d9d7f43166fc67e78c13d052f8b9cc0bc3`

Paths: `tests/unit/native-deepgram-tts.test.js`, `tests/unit/native-fishaudio-tts.test.js`

### slice-108 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `b22e9c4d32375cc518981fbc19ab1aaa1fe80a20`, `988c144eb425f7c62b69f7f3eb3bb4eb5c7fb5ec`

Paths: `internal/docs/port-reports/native-google-stt.md`, `open-sse/services/providerParity/native-google-stt/convert.js`, `open-sse/services/providerParity/native-google-stt/index.js`, `open-sse/services/providerParity/native-google-stt/registration.json`, `open-sse/services/providerParity/native-google-stt/request.js`, `open-sse/services/providerParity/native-google-stt/stt.js`, `tests/unit/gemini-live-audio-inputs.test.js`

### slice-109 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `b49c0e86ab42693752b73104af9c1485ede15468`, `546d514ea0e5a0521c5271521bbb87adcdf618ae`, `4a1b91c17f9339bcf9bf4bdfa09e7e524ab0783c`, `c1abe99f6efa60a1dc8a473aa9f936a52fb69834`, `1972d33ede68a62dc26bc2af609abed9d6614397`, `324e8310bc5120489c88944ab4c8ce5e10dfabe5`

Paths: `internal/docs/port-reports/native-uc-chat.md`, `open-sse/services/providerParity/native-uc-chat/stream.js`, `open-sse/services/providerParity/native-uc-chat/ws.js`, `tests/unit/uc-keepalive-fragments.test.js`

### slice-110 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `b8d8aa9beff7f76f69344668640cb8e0200f2d07`

Paths: `internal/docs/port-reports/native-siliconflow-rerank.md`, `open-sse/services/providerParity/native-siliconflow-rerank/adapter.js`, `open-sse/services/providerParity/native-siliconflow-rerank/config.js`, `open-sse/services/providerParity/native-siliconflow-rerank/index.js`, `open-sse/services/providerParity/native-siliconflow-rerank/registration.json`, `open-sse/services/providerParity/native-siliconflow-rerank/service.js`, `tests/unit/native-siliconflow-rerank.test.js`

### slice-111 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `c1abe99f6efa60a1dc8a473aa9f936a52fb69834`, `1972d33ede68a62dc26bc2af609abed9d6614397`

Paths: `tests/unit/native-uc-chat.test.js`, `tests/unit/uc-chat-reauth-contract.test.js`

### slice-112 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `c1b8ba77aa877b6bc938bb025af9095020f5ffb9`, `4faff019889445f2c0f4d9647acb565866d8dc3b`

Paths: `open-sse/services/providerParity/native-bedrock-embedding/adapter.js`, `open-sse/services/providerParity/native-bedrock-embedding/config.js`, `open-sse/services/providerParity/native-bedrock-embedding/discovery.js`, `open-sse/services/providerParity/native-bedrock-embedding/request.js`

### slice-113 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `c27b7a7c3c4c98fdd0b067ed741f87646df738ae`

Paths: `internal/docs/port-reports/native-ocr-foundation.md`, `open-sse/services/providerParity/native-ocr-foundation/config.js`, `open-sse/services/providerParity/native-ocr-foundation/http.js`, `open-sse/services/providerParity/native-ocr-foundation/index.js`, `open-sse/services/providerParity/native-ocr-foundation/registration.json`, `open-sse/services/providerParity/native-ocr-foundation/request.js`

### slice-114 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `c3d46266e645159941c71b62d84daa21d3f72edc`

Paths: `internal/docs/port-reports/native-ocr-mistral.md`, `open-sse/services/providerParity/native-ocr-mistral/adapter.js`, `open-sse/services/providerParity/native-ocr-mistral/config.js`, `open-sse/services/providerParity/native-ocr-mistral/index.js`, `open-sse/services/providerParity/native-ocr-mistral/registration.json`, `tests/unit/native-ocr-mistral.test.js`

### slice-115 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `c75136a81cf9da86733a6c2eef51c1a93f1fdce2`, `f7f9edaf6b41cdba05b259a533098d7a0b30d17b`, `58b99aae0751fed0e9a1ade5caa2ff988555301c`, `a34a20b69d978a55335e9db69a399644bd5cbb43`, `9ce0d797d8baaf5a26d2c3742709e1a033038135`

Paths: `internal/docs/port-reports/register-auth-01-parity.md`, `src/lib/oauth/providerParity/copilot/registration.json`, `tests/unit/api-providers-id-models.test.js`, `tests/unit/gemini-cli-signin-parity.test.js`

### slice-116 (10 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `c8d758aa79e9c3c6e55318841d6bddd2a044e25b`, `057c90de404ceb2e2df45e559edf60e5e397bce5`

Paths: `internal/docs/port-reports/native-uc-signin.md`, `open-sse/services/providerParity/native-uc-signin/config.js`, `open-sse/services/providerParity/native-uc-signin/cookieImport.js`, `open-sse/services/providerParity/native-uc-signin/index.js`, `open-sse/services/providerParity/native-uc-signin/registration.json`, `open-sse/services/providerParity/native-uc-signin/session.js`, `open-sse/services/providerParity/native-uc-signin/signin.js`, `open-sse/services/providerParity/native-uc-signin/transport.js`, `tests/unit/native-uc-signin.test.js`, `tests/unit/uc-signin-source-contract.test.js`

### slice-117 (11 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `cad531d755b5b096bcf47927f9d9e2ffdfbb1b9e`

Paths: `internal/docs/port-reports/native-syntx-media.md`, `open-sse/services/providerParity/native-syntx-media/adapters.js`, `open-sse/services/providerParity/native-syntx-media/auth.js`, `open-sse/services/providerParity/native-syntx-media/config.js`, `open-sse/services/providerParity/native-syntx-media/download.js`, `open-sse/services/providerParity/native-syntx-media/http.js`, `open-sse/services/providerParity/native-syntx-media/index.js`, `open-sse/services/providerParity/native-syntx-media/job.js`, `open-sse/services/providerParity/native-syntx-media/providerOptions.js`, `open-sse/services/providerParity/native-syntx-media/registration.json`, `tests/unit/native-syntx-media.test.js`

### slice-118 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `cb1d0b8d96829619bf51ae775c19c284f6e8eccb`

Paths: `internal/docs/port-reports/native-kimi-search-search.md`, `open-sse/services/providerParity/native-kimi-search-search/adapter.js`, `open-sse/services/providerParity/native-kimi-search-search/config.js`, `open-sse/services/providerParity/native-kimi-search-search/index.js`, `open-sse/services/providerParity/native-kimi-search-search/registration.json`, `open-sse/services/providerParity/native-kimi-search-search/service.js`, `tests/unit/native-kimi-search-search.test.js`

### slice-119 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `cb630422f1a56eddb5ac0a91312e488fddbca6d1`, `9c6823c3347f4b45338e16954a3445d5acda8b4e`, `f12d80a88414791b4699505f4480322a56eb883d`

Paths: `internal/docs/cli-oauth-flow-ownership-2034.md`, `tests/unit/cli-provider-flow-ownership.test.js`

### slice-120 (8 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `d172a844eed590c72a92818ccf3af84f6b4b536e`

Paths: `internal/docs/port-reports/native-mixedbread-embedding.md`, `open-sse/services/providerParity/native-mixedbread-embedding/adapter.js`, `open-sse/services/providerParity/native-mixedbread-embedding/config.js`, `open-sse/services/providerParity/native-mixedbread-embedding/http.js`, `open-sse/services/providerParity/native-mixedbread-embedding/index.js`, `open-sse/services/providerParity/native-mixedbread-embedding/registration.json`, `open-sse/services/providerParity/native-mixedbread-embedding/request.js`, `tests/unit/native-mixedbread-embedding.test.js`

### slice-121 (16 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `d361140a0d738e614ea36e9d4abd7108de7079eb`, `8317e228966b3c9c10a5611ed712af627c4cdd9d`, `2798fdf502a676aa51ce0385e34bc74a1615bf35`, `0a35480c1622d6107a2fe148f5ec120fc5ae06d6`, `b5e52b4591205510ce85bf062de30092d877e133`

Paths: `docs/providers/cookie-capture-extension.mdx`, `docs/providers/veoaifree-web.md`, `extensions/provider-cookie-capture/README.md`, `extensions/provider-cookie-capture/capture.js`, `extensions/provider-cookie-capture/providers.js`, `internal/docs/provider-cookie-capture-extension-2034.md`, `src/app/(dashboard)/dashboard/providers/[id]/CookieImportModal.js`, `src/app/(dashboard)/dashboard/providers/[id]/CookieImportModal.stories.jsx`, `src/lib/providers/cookieImport/contract.js`, `src/shared/constants/providers.js`, `src/shared/utils/cookieImportContract.js`, `tests/unit/provider-cookie-capture-extension.test.js`, `tests/unit/veoaifree-capture-completeness.test.js`, `tests/unit/veoaifree-cookie-name-contract.test.js`, `tests/unit/veoaifree-existing-session-picker.test.js`, `tests/unit/veoaifree-web-session-capture.test.js`

### slice-122 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `d3d08fb6e1d9b0da21fe88bc4ae8ae929c492b7b`

Paths: `open-sse/services/providerParity/native-dashscope-image/config.js`, `open-sse/services/providerParity/native-dashscope-image/http.js`, `tests/unit/native-dashscope-image.test.js`

### slice-123 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `d5c9a6d2e57fbc23b003ac3fec513ef7f21f4957`, `c27b7a7c3c4c98fdd0b067ed741f87646df738ae`

Paths: `open-sse/services/providerParity/native-ocr-foundation/adapter.js`, `open-sse/services/providerParity/native-ocr-foundation/core.js`

### slice-124 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `d60402096d351a1e00547c79a6fbca4c4894fa67`, `f12d80a88414791b4699505f4480322a56eb883d`

Paths: `cli/src/cli/api/client.js`, `cli/src/cli/utils/oauthFlow.js`

### slice-125 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `d688edf54f512b64ad27322190f1da3586adc02a`

Paths: `open-sse/services/providerParity/native-ttoken/config.js`, `open-sse/services/providerParity/native-ttoken/registration.json`, `tests/unit/native-ttoken-staged.test.js`

### slice-126 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `d96aa436d71efd5b64809f6358aa8197c4d212be`

Paths: `open-sse/services/providerParity/native-codex-search-search/config.js`, `open-sse/services/providerParity/native-codex-search-search/index.js`, `open-sse/services/providerParity/native-codex-search-search/registration.json`, `open-sse/services/providerParity/native-codex-search-search/service.js`, `tests/unit/native-codex-search-search.test.js`

### slice-127 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `dbca4a38e8c004d29954f742cf567cb811dee69d`

Paths: `internal/docs/port-reports/native-xquik-search.md`, `open-sse/services/providerParity/native-xquik-search/adapter.js`, `open-sse/services/providerParity/native-xquik-search/config.js`, `open-sse/services/providerParity/native-xquik-search/index.js`, `open-sse/services/providerParity/native-xquik-search/registration.json`, `open-sse/services/providerParity/native-xquik-search/service.js`, `tests/unit/native-xquik-search.test.js`

### slice-128 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `dd2154ace984fb158019f9929eaf489ec3efa3e3`, `67a9034e9805b8ba00eec3f7bddb95b74b78cef2`

Paths: `docs/features/error-rules-and-egress-cooldown.mdx`, `open-sse/services/accountFallback.js`, `open-sse/services/anthropicAccountCredit.js`, `src/sse/services/auth/accountErrors.js`

### slice-129 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `dd57e0b1e2c1d26c441a4ee8eeb1acae79bd140c`, `fdda816afc1bdfbef1ec509e3f765b82fcf7512b`, `d688edf54f512b64ad27322190f1da3586adc02a`

Paths: `open-sse/services/providerParity/native-ttoken/README.md`, `tests/unit/native-ttoken-provider.test.js`

### slice-130 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `e18edc127ab184f872c9ee131ed370c30de39c40`, `868674fbb03b12b3b7d64e1fca9cf37ec94f0c0a`

Paths: `internal/docs/port-reports/native-mistral-stt.md`, `open-sse/services/providerParity/native-mistral-stt/http.js`, `open-sse/services/providerParity/native-mistral-stt/index.js`, `open-sse/services/providerParity/native-mistral-stt/registration.json`, `open-sse/services/providerParity/native-mistral-stt/stt.js`, `tests/unit/mistral-stt-source-contract.test.js`, `tests/unit/native-mistral-stt.test.js`

### slice-131 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `e4af22356e9a057e6c20f262ebdeb61e369a2bbc`

Paths: `internal/docs/combo-runtime-2266.md`, `open-sse/services/combo/affinity.js`, `open-sse/services/combo/planning.js`, `open-sse/services/combo/rotation.js`, `open-sse/services/combo/runtimeState.js`, `open-sse/services/combo/scoring.js`, `tests/unit/arch-2266-combo-runtime.test.js`

### slice-132 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `e67f61331e0bb8642529eed89c7c97c4abe1bb4e`, `fcebdf03a5d3dad47947f7770910c6261ae42a3a`, `a269ea10663b51b0417a6430b74ac5da23056f6e`, `22c352f6acdf2b21435a4eba8ebe76973d0b1ef6`, `956eb188d826ce31db887a8470866a1e65b58df7`

Paths: `internal/docs/port-reports/2034-agy-signature-isolation-completion.md`, `internal/docs/port-reports/2034-agy-signature-scope-21439-3366.md`, `open-sse/services/thoughtSignatureStore.js`, `tests/unit/antigravity-signature-isolation-completion.test.js`, `tests/unit/antigravity-thought-signature-family.test.js`

### slice-133 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `e730c0eec6727acad18a75f9662b0d43abf32c20`, `c5d227674708514c292868e167bdbdddd70eb647`

Paths: `src/lib/oauth/providerParity/xai-grok-cli/device.js`, `src/lib/oauth/providerParity/xai-grok-cli/discovery.js`, `src/lib/oauth/providerParity/xai-grok-cli/index.js`, `src/lib/oauth/providerParity/xai-grok-cli/oauthError.js`, `src/lib/oauth/providerParity/xai-grok-cli/registration.json`

### slice-134 (5 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `e8efe1ac231ab0264340ad5df2deecdf7e70a7c5`, `1cce5b70241acd10e733a83d7012a190bb618e97`

Paths: `internal/docs/port-reports/provider-signin-kiro-parity.md`, `src/app/api/oauth/kiro/api-key/route.js`, `src/lib/oauth/kiroRefreshFailure.js`, `src/lib/oauth/services/kiro.js`, `tests/unit/provider-signin-kiro-continuity.test.js`

### slice-135 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `ea5417229293ac757525717b2f2cc320f305bfb9`

Paths: `internal/docs/port-reports/native-ocr-azure-document-intelligence.md`, `open-sse/services/providerParity/native-ocr-azure-document-intelligence/adapter.js`, `open-sse/services/providerParity/native-ocr-azure-document-intelligence/config.js`, `open-sse/services/providerParity/native-ocr-azure-document-intelligence/index.js`, `open-sse/services/providerParity/native-ocr-azure-document-intelligence/registration.json`, `tests/unit/native-ocr-azure-document-intelligence.test.js`

### slice-136 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `f11da73a6de8eb2fa09f7faba8f0101282a09a27`, `a47e13084d881cdd31b521daf385a0378d59ac26`, `97e142c354ef20fa7b1b36f40cd6d834c3503b79`, `a883d041e5c9473100268a85dee6586f9bcfea54`

Paths: `tests/unit/native-image-upscale.test.js`, `tests/unit/upscale-staging-reference-boundary.test.js`

### slice-137 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `f12d80a88414791b4699505f4480322a56eb883d`

Paths: `cli/README.md`, `cli/src/cli/menus/providers.js`

### slice-138 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `f1e629361c700378d744cf8cd22d429822cb55b2`, `061402c246f0ebe76f7b034d7295f9225b4b671a`, `621e797982b962f67f7c7aaaaff9e94c87a267de`

Paths: `open-sse/services/providerParity/native-dashscope-video/adapter.js`, `open-sse/services/providerParity/native-dashscope-video/job.js`

### slice-139 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `f41af701d559c4445e7c5be56cfab5dd80a3787c`

Paths: `internal/docs/port-reports/provider-signin-gemini-cli-parity.md`, `src/lib/oauth/providerParity/gemini-cli/index.js`, `src/lib/oauth/providerParity/gemini-cli/registration.json`

### slice-140 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `f67094fa4e15c5c0eb1ee51dd65c2eee48cd3ed0`

Paths: `internal/docs/port-reports/provider-signin-devin-parity.md`, `src/lib/oauth/providerParity/devin/import.js`, `src/lib/oauth/providerParity/devin/registration.json`, `tests/unit/provider-signin-devin-parity.test.js`

### slice-141 (9 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `f7188bc8dd7d683cdacd89ef70344415c71dd1cc`, `4c59a8ea8c36f3fea95643d1c467d9dbcace68de`

Paths: `internal/docs/port-reports/native-nanogpt-tts-stt.md`, `open-sse/services/providerParity/native-nanogpt-tts-stt/config.js`, `open-sse/services/providerParity/native-nanogpt-tts-stt/index.js`, `open-sse/services/providerParity/native-nanogpt-tts-stt/pcm.js`, `open-sse/services/providerParity/native-nanogpt-tts-stt/registration.json`, `open-sse/services/providerParity/native-nanogpt-tts-stt/stt.js`, `open-sse/services/providerParity/native-nanogpt-tts-stt/subtitles.js`, `open-sse/services/providerParity/native-nanogpt-tts-stt/tts.js`, `tests/unit/nanogpt-native-audio-formats.test.js`

### slice-142 (7 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `f73e49c4197e3588be7797a795bab7aaecfe230b`, `01dbc0fee65d87d561bc980f0b6fcff0e6c99a3d`

Paths: `internal/docs/port-reports/native-fireworks-image.md`, `open-sse/services/providerParity/native-fireworks-image/config.js`, `open-sse/services/providerParity/native-fireworks-image/image.js`, `open-sse/services/providerParity/native-fireworks-image/index.js`, `open-sse/services/providerParity/native-fireworks-image/registration.json`, `tests/unit/fireworks-image-source-contract.test.js`, `tests/unit/native-fireworks-image.test.js`

### slice-143 (12 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `f7f9edaf6b41cdba05b259a533098d7a0b30d17b`, `85cb28dd2e42d48532848a95208fec191c365e77`, `277cf76587dafb9ddfd3f94dc5826663fc90f2a2`, `803e2c02435d7d6a18c827c927e64933ac1aecd5`, `05dffb513b47d4652c1a5721bb6f30e50c45db7a`, `abd32b7d6df4321130532edb10256fd62a53f231`, `3527c0e43c94574721bf27578541ff268cd597ca`, `e61779826971162b2d47c9bf0a45f17fed8d8d38`, `d361140a0d738e614ea36e9d4abd7108de7079eb`, `8317e228966b3c9c10a5611ed712af627c4cdd9d`, `2798fdf502a676aa51ce0385e34bc74a1615bf35`, `ff803338a8e4387121fd10c722b806504868a372`, `dae91d14a9bb3b5f89b4e102f712650fb0cc6b42`, `67a9034e9805b8ba00eec3f7bddb95b74b78cef2`, `37306e13a78c7fa9b7be70f0494e35c4743f3af9`, `0a35480c1622d6107a2fe148f5ec120fc5ae06d6`, `825b4178123fec49ecd39885de525d99c2268031`, `1eac9c08d72fffd27611c503078de2c3fc4e936f`, `f41af701d559c4445e7c5be56cfab5dd80a3787c`

Paths: `docs/providers/claude-code.mdx`, `docs/providers/codex.mdx`, `docs/providers/gemini-cli.mdx`, `open-sse/services/tokenRefresh/providers.js`, `src/app/api/oauth/[provider]/[action]/route.js`, `src/app/api/providers/[id]/models/modelsConfig.js`, `src/lib/oauth/providers.js`, `tests/e2e/storybook-surfaces.json`, `tests/unit/codex-refresh-token.test.js`, `tests/unit/provider-signin-codex-parity.test.js`, `tests/unit/provider-signin-gemini-cli-parity.test.js`, `tests/unit/register-auth-01-parity.test.js`

### slice-144 (6 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `f98daacf706ce424759444351098578b53be5809`, `67a9034e9805b8ba00eec3f7bddb95b74b78cef2`, `85cb28dd2e42d48532848a95208fec191c365e77`, `dae91d14a9bb3b5f89b4e102f712650fb0cc6b42`, `277cf76587dafb9ddfd3f94dc5826663fc90f2a2`

Paths: `docs/operations/provider-test-unavailable.md`, `src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js`, `src/app/(dashboard)/dashboard/providers/components/ConnectionsCard.js`, `src/app/api/providers/validate/route.js`, `src/shared/components/EditConnectionModal.js`, `tests/unit/media-credential-validation-contract.test.js`

### slice-145 (8 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `fb85166de7b757bb2f4535da611e81afe3c2ceb0`, `9049cd91f58d7e69995146017669287c3c6abf29`

Paths: `internal/docs/port-reports/native-ideogram-image.md`, `open-sse/services/providerParity/native-ideogram-image/config.js`, `open-sse/services/providerParity/native-ideogram-image/http.js`, `open-sse/services/providerParity/native-ideogram-image/image.js`, `open-sse/services/providerParity/native-ideogram-image/index.js`, `open-sse/services/providerParity/native-ideogram-image/registration.json`, `tests/unit/ideogram-native-request-contract.test.js`, `tests/unit/native-ideogram-image.test.js`

### slice-146 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `fcb7c47ddb9318f8f4eaf84d2df56adedfc6b425`, `dd2154ace984fb158019f9929eaf489ec3efa3e3`

Paths: `internal/docs/anthropic-usage-limit-2034.md`, `tests/unit/anthropic-credit-quota-21440.test.js`

### slice-147 (3 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `fcebdf03a5d3dad47947f7770910c6261ae42a3a`, `a269ea10663b51b0417a6430b74ac5da23056f6e`, `69fdd78e537a0a666bc30ca2af98a7a4c58b1412`, `4b1737339975876d3b9c01cf5b41d13da14a4749`, `60e6b0743b1649f93873736939872a1bc0c8bfdf`

Paths: `open-sse/executors/antigravity.js`, `open-sse/handlers/chatCore/nonStreamingHandler.js`, `open-sse/translator/response/gemini-to-openai.js`

### slice-148 (4 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `fcefe8bd8d9a85a9a21ca6ad977a130611712111`, `76eb7885f86215a78fe11ed2ef50a9ce233025e0`

Paths: `internal/docs/port-reports/native-xiaomi-tts.md`, `open-sse/services/providerParity/native-xiaomi-tts/http.js`, `tests/unit/native-xiaomi-tts.test.js`, `tests/unit/xiaomi-503-replay.test.js`

### slice-149 (2 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `fdda816afc1bdfbef1ec509e3f765b82fcf7512b`, `d688edf54f512b64ad27322190f1da3586adc02a`

Paths: `open-sse/services/providerParity/native-ttoken/discovery.js`, `open-sse/services/providerParity/native-ttoken/index.js`

### slice-150 (1 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `fe17edc3270394da5a018002cfcb2ab9ddfc7732`

Paths: `tools/oxlint/anti-slop/index.bundle.js`

### slice-REGISTRATION-FINAL (23 paths)

Prerequisite: start from current main; preserve frozen source, tests and docs; verify current ownership before opening a candidate. Author set unresolved pending private native provenance mapping; reviewer family must be independent once that mapping is available.

Source commits: `2a665d7161b317d5958dcdd985b122228654887d`, `804f943aab4ef8ad5f14de01142a9088b4f41cbc`, `2798fdf502a676aa51ce0385e34bc74a1615bf35`, `78ed18c37c8aee17787636fe55b1a2278ef7c3d6`, `da2594fb45ec4092747609cfb440e0f2630b50a9`, `abd5ae8d3ed8419286be2d6c1d1266a9a27d847e`, `dae91d14a9bb3b5f89b4e102f712650fb0cc6b42`, `85cb28dd2e42d48532848a95208fec191c365e77`, `277cf76587dafb9ddfd3f94dc5826663fc90f2a2`, `ed6d8432e998ecb3fad872bdf7100ae3f001db14`, `232a55f04de6d1c2b3b34d5b9f6202a7a48ba55e`, `7be9a7418e713d9c00408049f30bf1cbb77802f4`, `f7f9edaf6b41cdba05b259a533098d7a0b30d17b`, `8317e228966b3c9c10a5611ed712af627c4cdd9d`, `4e0aa07d77c38638a65bc899381e4887cbdb12fc`, `fe17edc3270394da5a018002cfcb2ab9ddfc7732`, `324e8310bc5120489c88944ab4c8ce5e10dfabe5`, `1972d33ede68a62dc26bc2af609abed9d6614397`

Paths: `docs/providers/catalog.mdx`, `docs/providers/meta.json`, `internal/docs/port-reports/native-lmarena-chat-catalog.md`, `open-sse/providers/registry/codex.js`, `open-sse/providers/registry/deapi.js`, `open-sse/providers/registry/deepinfra.js`, `open-sse/providers/registry/fal-ai.js`, `open-sse/providers/registry/haiper.js`, `open-sse/providers/registry/index.js`, `open-sse/providers/registry/kie.js`, `open-sse/providers/registry/leonardo.js`, `open-sse/providers/registry/novita.js`, `open-sse/providers/registry/runwayml.js`, `open-sse/providers/registry/segmind.js`, `open-sse/providers/registry/veoaifree-web.js`, `open-sse/providers/registry/vertex.js`, `open-sse/services/providerParity/native-lmarena-chat-catalog/config.js`, `open-sse/services/providerParity/native-lmarena-chat-catalog/contract.js`, `open-sse/services/providerParity/native-lmarena-chat-catalog/index.js`, `open-sse/services/providerParity/native-lmarena-chat-catalog/registration.json`, `open-sse/services/providerParity/native-lmarena-chat-catalog/resolver.js`, `open-sse/services/providerParity/native-uc-chat/catalog.js`, `tests/unit/native-lmarena-chat-catalog.test.js`

## Reduced gate evidence for each candidate

Run each exact PR head from a clean checkout of main. Use private HOME, TMPDIR, caches and reports; keep each command under 300 seconds. Do not run full mode, browser, e2e or complete inventory before v5 is declared complete. Record:

- Root lint, typecheck, root build, and CLI build: `pnpm lint`; the repository typecheck command from the exact main gate; `pnpm build`; `pnpm -C cli run build`.
- Docs/catalog/inventory checks applicable to the slice: `pnpm run check:docs`, `pnpm run check:agent-index`, `pnpm run check:registry-index`, `pnpm run check:provider-catalog`, plus specific catalog/inventory checks identified by changed paths.
- Related tests for exact changed paths: `node scripts/run-related-tests.mjs "$ORQ_CHANGED_FILES"`; focused explicit files, if needed: `cd tests && node node_modules/vitest/vitest.mjs run <explicit-files> --maxWorkers=2`.
- Exact base/head range and PR-title commitlint: `npx commitlint --from=<current-main-base> --to=<exact-head>` and `printf %s <PR-title> | npx commitlint`. Subject ≤100 chars, Conventional Commit, includes `Refs #2689` and `Refs #2034`, no closing keywords.
- Independent review by a different family than the verified author set. Keep actual family/model/provider names and mapping only in private `~/checkpoint-evidence`; public inventory uses opaque author sets. No live qualification claim until current evidence and ownership are rechecked.

## Reconciliation and release of #2689

Before READY, recompute current-main inventory and exact blob/path union. No path may belong to two open candidates. Keep one disposition and evidence per row; use `landed-superseded` only with specific main commit/PR proof and `dropped` only with source-backed reason or owner decision. Keep deletions explicit. The frozen #2689 stays draft until every path is landed or dropped and the final residual diff is explained.
