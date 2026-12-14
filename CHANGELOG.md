# 5.0.1

## Maintenance

- Bound PostgreSQL transfers during usage history migrations (#2964)


# 5.0.0

## Breaking

- fix(security): OIDC dashboard login now requires an allowlist (#2195). **Upgrade note:** if you use `authMode` `oidc` or `both`, set at least one of the new settings `oidcAllowedSubjects`, `oidcAllowedEmails` or `oidcAllowedDomains` (Profile > OIDC Dashboard Login) before upgrading, or sign in with a password, from loopback, or with the CLI token afterwards to set them. While all three are empty every OIDC login is refused and the server logs a warning. Email and domain entries only match id_tokens with `email_verified: true`. OIDC sessions are now bound to the server-side session epoch, so a password change or reset ends them.
- fix(security): The OIDC connection test only sends the stored client secret when the tested issuer equals the saved issuer, and OIDC discovery, token and JWKS fetches use the resolving SSRF guard with per-hop redirect checks (#2196).
- chore(runtime): The runtime is Node.js 24.22.2; the root and CLI `engines` fields allow the supported 24.x range `>=24.22.2 <25`, the package manager is pnpm 12.18.0, and the Docker image is `node:24.22.2-alpine`. npm is no longer the package manager: both packages pin `packageManager` to pnpm 12.18.0 and install from `pnpm-lock.yaml`.
- fix(security): Enforce accepted-principal ownership for native Anthropic files/batches and encoded public API routing. Anthropic files and batches created before the upgrade have no recorded owner, so after the upgrade they return 403 to all callers, including operators.
- fix(providers): Sarvam now lists only `sarvam-105b` and `sarvam-105b-conversations`, which Sarvam documents as the models its chat endpoint serves, and discovers its catalog live from `/v1/models`. The unserved `sarvam-30b` and its unverified limits were removed. Documented context sizes (128K and 32K) are declared and the free-credit notice reads ₹100 (#768, #1578).

## Highlights

- feat(ui): make V5 the default dashboard interface (#2347)
- **Upstream ports**: normalize Antigravity ProtoJSON integer constraints, use official Qwen 3.8 reasoning effort and capability limits, resolve Bedrock Claude adaptive thinking ids, and discard empty streamed tool-call placeholders (#1072).
- sync(upstream): Integrate the upstream v0.5.119 provider, catalog, and protocol updates recorded in the upstream sync ledger (#1072).
- fix(providers): Route OpenAI Responses clients (Codex) of Kimi Coding API Key to the native `https://api.kimi.com/coding/v1/responses` endpoint instead of translating to Messages; Chat and Claude clients keep their current transport (upstream 9router 3125ac2, #1368).
- fix(security): Scope account-backed media-provider voice lists to a key's provider accounts; send the public voice list's internal call to the configured server address; record MiniMax voice clone ownership; store local files under `DATA_DIR` while keeping files under `~/.9router/files` readable (#1115).
- fix(security): Require exactly one resource identifier on tracked native operations; repeated query or JSON body identifiers return 400. Add a route-level authorization matrix for files, batches, media jobs and native resources across path spellings and identities (#1115).
- fix(providers): Enforce the OrcaRouter HTTPS origin policy before authenticated health probes, document origin overrides, and cover the existing 1,000,000-token DeepSeek V4 Pro seed limit with a regression test (#1224).
- fix(translator): Parse Anthropic SSE when a provider that forces SSE on a Claude transport (Kimi Coding, Kimi Coding API Key, OpenCode Free `union-alpha`) serves a non-streaming request, instead of failing with 502 and a 30s cooldown on each failure. Claude clients keep signed thinking, tool_use, stop_reason, and cache usage.
- fix(deps): clear runtime `npm audit` high findings: `undici` floor ^7.30.1 with an override (#1360, upstream 08ef047), `node-forge` 1.4.0→1.4.2 in root and CLI, `body-parser` 2.3.0→2.4.0, `qs` 6.16.0→6.17.1, and dev `zod` 4.4.3→4.6.7, CLI `brace-expansion` 5.0.7→5.0.12, Storybook 10.6.2→10.6.5 (#1302, #1310). The `tests/` lockfile is unchanged because happy-dom 20.14 previously regressed the full suite.
- **DB**: strip NUL bytes from bound strings at the shared driver bind boundary so a value carrying raw binary no longer aborts the write on better-sqlite3 ("String contains null byte"), gets silently truncated at the first NUL on node:sqlite, or is rejected by PostgreSQL TEXT. Credential and other stored secrets are unchanged except that any embedded NUL is removed (#1358 / upstream 5a4e812).
- Provider model discovery now uses `${base}/models`, the same base as chat, so root-configured base URLs no longer get `/v1` added implicitly during discovery.

## Notes

- Anthropic native files and message batches created before this upgrade have no recorded owner. After the upgrade they return 403 to all callers, including operators; there is no operator bypass for unowned resources.

## Features

- feat(providers): add MIAPI SimpleLLM and AIHubMix chat connections (#2930)
- feat(providers): activate staged media, speech and discovery integrations (#2882)
- feat(providers): activate native media and search providers (#2874)
- feat(webhooks): audit operator changes atomically (#2868)
- feat(providers): land parity ports and storybook inventory (#2793)
- feat(opencode): add Gemini routing and fresh TLS lifetimes (#2747)
- feat(providers): enable Agnes and Vertex media, fix Firefly cleanup (#2687)
- feat(providers): enable Alibaba video and stage native media contracts (#2685)
- feat(providers): enable native media flows and guarded Firefly sessions (#2682)
- feat(providers): enable web sessions and fix Antigravity OAuth (#2667)
- feat(db): add per-handle SQLite exclusive-lock release contract (#2481)
- feat(i18n): key the request details drawer title (#2427)
- feat(antigravity): count tokens with the native request (#2378)
- feat(antigravity): return Gemini-native responses with every candidate (#2376)
- feat(copilot-m365): port turn limits, abort and refresh breaker (#2373)
- feat(copilot-m365): port image generation, composer and connect dialog (#2363)
- feat(antigravity): persist per-connection capability hints (#2361)
- feat(deepseek-web): capture the session token with extension and import (#2359)
- feat(hyperagent): port chat dispatch (#2358)
- feat(providers): TwinMind chat, Qoder queue status, MiniMax Code budgets (#2356)
- feat(providers): serialize Antigravity refresh and add M365 sign-in (#2354)
- feat(zed-hosted): show usage and quota (#2353)
- feat(notrack-web): capture the optional nt_session cookie (#2348)
- feat(ui): make V5 the default dashboard interface (#2347)
- feat(muse-spark-web): dispatch via the browser token flow behind opt-in (#2342)
- feat(providers): register opt-in sign-in providers and ZCode (#2337)
- feat(providers): register web provider batch C and sync five catalogs (#2328)
- feat(providers): stage opt-in sign-in providers and CLIProxyAPI parity (#2327)
- feat(providers): register web session and API providers batches A and B (#2323)
- feat(dashboard): start V5 integration and reviewable bulk changes (#2320)
- feat(providers): stage nine more web and API providers (#2163)
- feat(providers): stage ten providers and guarded HuggingChat dispatch (#2162)
- feat(providers): stage five web session providers and guarded ZCode (#2159)
- feat(providers): stage the Claude Web session provider (#2158)
- feat(usage): wire opt-in key-scoped session message capture (#2155)
- feat(usage): expire session captures on read and add acceptance audits (#2152)
- feat(website): improve gateway landing and documentation (#2144)
- feat(usage): add bounded session capture storage (#2147)
- feat(providers): register MNN AI and ChatGPT plan connections (#2145)
- feat(providers): show readiness and circuit diagnostics (#2141)
- feat(routing): preserve access controls for nested vision (#2138)
- feat(providers): add Y-API and isolate account model catalogs (#2133)
- feat(providers): add NoTrack and improve web session routing (#2132)
- feat(providers): add Grokified and improve web session usage (#2129)
- feat(providers): add dashboard and browser cookie import (#2128)
- feat(providers): add EmpirioLabs AI inference (#2115)
- feat(providers): add authenticated cookie import (#2113)
- feat(providers): add Runcrate inference (#2111)
- feat(providers): add provider connections and tighten quota accounting (#2110)
- feat(gateway): add safe key rotation and upstream compatibility fixes (#2088)
- feat(providers): add Arcee Platform inference (#2087)
- feat(providers): add Openference OAuth and Replicate inference (#2086)
- feat(providers): add Hetzner Inference (#2074)
- feat(providers): add NLP Cloud and X-Kiro (#2071)
- feat(gemini): add stateless Interactions inference (#2064)
- feat(providers): add network node dashboard (#2041)
- feat(providers): add network Ollama and LAN OpenAI-compatible providers (#2030)
- feat(providers): separate native readiness from credential validation
- feat: show model list provenance and discovery freshness
- feat(monitoring): extend operational metrics for issue #1129 (#1656)
- feat(dashboard): improve bulk connection workflows (#1648)
- feat(routing): wire per-connection circuit recovery into chat (#1654)
- feat(usage): wire documented Gemini and xAI quota adapters (#1666)
- feat(intake): add manual two-upstream provenance reports (#1664)
- feat(monitoring): expose aggregate admission queue depth (#1645)
- feat(monitoring): add authenticated aggregate metrics export (#1629)
- feat(catalog): Haiku 5.5 default effort and Anthropic lifecycle on /v1/models (#1612)
- feat(stt): add Deepgram diarization and verbose_json segments (#1615)
- feat(guardrails): mask PII and credentials in provider responses, including streaming (#1605)
- feat(codex): list gpt-6.1-terra (#1587)
- feat(stt): add Codex OAuth transcription via ffmpeg (#1595)
- feat(routing): include nested tool-output images in capability admission (#1588)
- feat(opencode-go): add claude-haiku-5-5 and kimi-k3.1-pro (#1567)
- feat(ui): restore and harden v5 admin Storybook review (#1313)
- feat(auth): add admin scope to API keys for management changes (#1443)
- feat(accounting): attribute durable paid usage and enforce per-key dollar budgets (#1275)
- feat(minimax): add GA MiniMax-M3.1-Flash and flag retiring models (#1413)
- feat(claude-code): upgrade client fingerprint to 2.1.312 (#1372)
- feat(openai): add gpt-6.1-terra and flag deprecated audio models (#1414)
- feat(providers): add Kimi Platform K3.1 Pro, Highspeed, and K2 catalog models (#1377)

## Fixes

- fix(ui): resolve post-S21 model picker, auto-sync and test regressions (#2959)
- fix(cli-tools): escape hyphen in Codex profile name pattern (#2956)
- fix(release): repair Dockerfile patches, release-gate deps and CLI tarball size (#2949)
- fix(ui): resolve V5 Chrome evidence failures on login, endpoint modal, and provider models (#2945)
- fix(tests): align Antigravity Responses usage test with #2927 accounting contract (#2944)
- fix(tests): make procfs status test uid-independent and remove home networkidle waits (#2941)
- fix(stream): separate buffered tool calls when the next name arrives late (#2929)
- fix(providers): route GigaChat through its token-exchanging executor (#2928)
- fix(stream): preserve Antigravity completion after accounting trailers (#2927)
- fix(proxy): preserve normalized Gemini completion totals (#2926)
- fix(proxy): align provider streaming, usage and model compatibility (#2925)
- fix(test): keep the faked-Windows autostart marker inside the tray-host fixture
- fix(test): repair the v5 stories entry guard and launcher harnesses after #2916
- fix(ui): paint v5 modal content opaque from the first frame (#2921)
- fix(storybook): let staticDirs own public assets in static builds (#2919)
- fix(a11y): stop v5 press scale shrinking 44px footer targets (#2918)
- fix(storybook): tag generated v5 review wrappers with play-fn (#2915)
- fix(v5): recent-bucket cache completeness and disabled-thinking intent (#2914)
- fix(v5): cache-read completeness, Gemini 4 tiers, three parity reviews (#2913)
- fix(a11y): size Azure deployment-mode control consistently (#2911)
- fix(keys): stop the limits card listing a revoked key until its next poll (#2908)
- fix(a11y): repair archive control targets and focus measurement (#2907)
- fix(a11y): repair the hovered sidebar caption contrast in the v5 archive (#2906)
- fix(a11y): repair archived Storybook semantics and contrast (#2905)
- fix(e2e): raise Node heap ceiling in the QA Docker build stage (#2904)
- fix(qa): finish checkpoint isolation and provider contracts (#2903)
- fix(qa): align provider fixtures with delivered contracts (#2902)
- fix(qa): repair checkpoint contracts and isolated fixtures (#2901)
- fix(startup): wait for settings before checking API exposure (#2900)
- fix(nix): record measured dependency hashes and build evidence (#2898)
- fix(audio): isolate MiniMax custom voices across admission paths (#2891)
- fix(deps): patch glob runtime entries to use the secured matcher (#2889)
- fix(claude): isolate forwarded headers to the current request (#2890)
- fix(refresh): compose guarded persistence with shared refresh flights (#2888)
- fix(deps): raise ws, node-forge and scoped minimatch to patched security releases (#2883)
- fix(combos): preserve stored identity and validate update names (#2870)
- fix(runtime): isolate static smoke and verify owned child completion (#2869)
- fix(notrack): preserve UTF-8 text and final response events (#2867)
- fix(settings): preserve concurrent provider visibility defaults (#2866)
- fix(oauth): bound iFlow token refresh response bodies (#2865)
- fix(chat): hold header-only streams for account fallback and preserve deadlines (#2864)
- fix: preserve configuration and request data across runtime updates (#2863)
- fix: preserve configuration and request data across runtime updates (#2862)
- fix(fetch): support Context7 library references through public routes (#2861)
- fix(web): preserve provider streaming answers (#2860)
- fix(chatgpt-web): trust configured origins for cached image links (#2859)
- fix(web): isolate session history and protect provider requests (#2854)
- fix: enforce authentication, proxy and retention safeguards (#2853)
- fix: preserve combo writes and tunnel callbacks (#2852)
- fix(cli): preserve tunnel endpoints and observed autostart state (#2848)
- fix: preserve routing, media and learned pacing contracts (#2847)
- fix(auth): revoke stale password MFA continuations (#2846)
- fix(review): preserve security, quota and request validation contracts (#2844)
- fix(packaging): include the shared SSRF guard in standalone sidecars (#2843)
- fix(core): preserve routing state, updater pins and isolated billing tests (#2842)
- fix(website-tests): wait for asserted homepage readiness (#2841)
- fix(cli): preserve package boundaries and verified port ownership (#2833)
- fix: retain reasoning for unlisted OpenAI models (#2635)
- fix(ui): keep modal radio focus contained and restore Bun test types (#2795)
- fix(auth): land provider sign-in parity on current main (#2791)
- fix(translator): preserve tool identity, images and token totals (#2764)
- fix: propagate client cancellation through media and Gemini (#2633)
- fix(translator): filter empty tools in same-format OpenAI streams (#2746)
- fix(auth): validate refresh persistence on background and request paths (#2708)
- fix(storybook): reconcile Firefly review story inventory (#2695)
- fix: resolve upstream port review findings (#2627)
- fix(test): restore V5 registry coverage for the credits reset dialog (#2745)
- fix(ci): tighten browser checkpoint isolation (#2683)
- fix(usage): finalize only provisional Claude start output (#2726)
- fix(usage): reconcile exclusive cache aliases and provider allowances (#2696)
- fix(refresh): cancel request waits without cancelling shared refresh (#2710)
- fix(models): preserve policy-first inference model resolution (#2709)
- fix(zai-web): isolate request proofs and prevent uncertain replay (#2731)
- fix(antigravity): validate CLI sign-in and onboarding (#2722)
- fix: land review lane fixes for reasoning, cancellation, routing and quotas (#2711)
- fix: preserve incomplete tool-call finish reasons (#2706)
- fix(image): return 499 on image-edit body cancel and clear health after the body read (#2670)
- fix(usage): reconcile observed quotas and cache creation aliases (#2690)
- fix(ci): harden browser test discovery (#2663)
- fix(providers): fix review findings in 9router ports from #2666 (#2679)
- fix(combo): share runtime state across module instances (#2629)
- fix(image): preserve image usage and account health on cancellation (#2662)
- fix(providers): bind Antigravity refresh and stage parity additions (#2665)
- fix(ci): verify process group cleanup (#2657)
- fix(providers): keep LM Studio and Ollama modality discovery per model (#2655)
- fix(tests): make focused suites portable on macOS (#2605)
- fix(cloudflare): require the nonce on tool calls beside prose (#2604)
- fix: preserve validation for model-specific region refusals (#2603)
- fix: release pipeline, pinned actions, self-hosted relay, d17 fixes (#2600)
- fix(cli): preflight ownership before settings updates (#2599)
- fix: ignore quoted billing refusals in answers (#2594)
- fix: ChatPlayground roles, billing notice match, stream order (#2592)
- fix: verify tailscaled ownership before elevation (#2591)
- fix(auth): harden settings re-auth and rate-limit password checks (#2585)
- fix(responses): collision-free tool aliases, recover delta-only items (#2584)
- fix: cap schema ref expansion, tool id lookups, history, search limits (#2578)
- fix: record Gemini completion for Claude streams (#2577)
- fix: Codex image limits, post-auth decompression, combo rename grants (#2569)
- fix: bound CodeBuddy identity sanitizer matching (#2567)
- fix: combo failover after progress, CLI runtime installs, session ids (#2559)
- fix: command-prefix allowlist, stream budget, call ids, SSO login (#2552)
- fix: token reservation bypass, proxied probes, stale combo steps (#2539)
- fix(providers): redact jwt and storageState from provider responses (#2538)
- fix(mcp): guard OAuth fetches, operator-only stdio, SSE transport fixes (#2530)
- fix: prevent XSS in MCP OAuth callback (#2529)
- fix(providers): keep the NVIDIA registry default model first (#2112)
- fix(db): isolate async PG transactions; log swallowed repo errors (#2515)
- fix(executors): reject redirects on credentialed sends by default (#2512)
- fix(sse): read CR and multi-line frames in the stream transform (#2508)
- fix(sse): parse frames with the shared reader in four more consumers (#2506)
- fix(oauth): support native Node ESM imports of OAuth providers (#2495)
- fix(gemini-web): share one browser launch across concurrent requests (#2502)
- fix(providers): one provider-node validation for create, update and repo (#2500)
- fix: throttle agy background token refreshes (#2494)
- fix(providers): align Kimi and Cursor requests and device sign-in (#2490)
- fix(gateway): wire echoed-model fallback, Claude error types, Headroom (#2488)
- fix(proxy): validate SOCKS credentials on the HTTP/2 tunnel path (#2485)
- fix(security): web-session proxy egress and scrubbed export secrets (#2482)
- fix(gemini-web): fail closed under strictProxy for the browser transport (#2480)
- fix(providers): quota listing data and PromptQL session/abort handling (#2479)
- fix(executors): Muse Spark varints, idle timeout and context release (#2478)
- fix(auth): authenticated logout, rebinding gate and proxy fixes (#2477)
- fix(security): login limiter, MITM CA, redaction and updater fixes (#2476)
- fix(gateway): MCP bridge requests, media formats and secret redaction (#2470)
- fix(gateway): preserve media policy and stream formats (#2429)
- fix(i18n): clean up the dashboard locale observer on unmount (#2426)
- fix(skills): constrain the V5 mobile control grid (#2425)
- fix(dashboard): restore early fallback for optional reads (#2424)
- fix(i18n): preserve the latest dashboard locale on reload (#2420)
- fix(dashboard): keep combo actions in view and localize request details (#2416)
- fix(i18n): translate Vietnamese dashboard labels (#2414)
- fix(dashboard): preserve UI behavior and align the website demo (#2409)
- fix(usage): stop storing raw API keys in usage history (#2405)
- fix(usage): key last-seen and rollups by stable API key identity (#2403)
- fix: client-format error envelopes, contributor docs and updater package (#2401)
- fix(oauth): read Kiro poll bodies once and require Kimi device codes (#2398)
- fix(media): gate moderations, refresh rerank, honour pinning and aborts (#2397)
- fix(db): backfill API key ids on legacy usage rows in batches (#2396)
- fix(dev): install the realtime upgrade dispatcher in the dev server (#2395)
- fix(providers): xAI, Kiro, Kimi, Cursor and Claude upstream parity (#2394)
- fix(claude): close remaining upstream behavior differences (#2390)
- fix(providers): close Codex and Copilot upstream behavior differences (#2389)
- fix(antigravity): close remaining upstream behavior differences (#2387)
- fix(antigravity): fail sign-in on onboarding operation errors (#2384)
- fix(db): bind credential ciphertext to field, limit PG password reuse (#2383)
- fix: stop tunnel URL and PID leaks; probe the configured CLI host (#2382)
- fix(security): batch-7 usage caps, session revocation, combos and docs (#2381)
- fix(security): batch-7 deploy, settings, provider-node, prefetch fixes (#2380)
- fix(security): batch-6 hardening for MCP gateway, combos and uploads (#2377)
- fix(security): throttle legacy key guessing, gate remote dashboard shell (#2375)
- fix(auth): reject replayed TOTP codes and validate API key policy fields (#2374)
- fix: batch-5 medium bug fixes and unified SSRF address classifier (#2372)
- fix(antigravity): port CLIProxyAPI credits, replay and transport state (#2371)
- fix(antigravity): port CLIProxyAPI request envelope fixes (#2370)
- fix(providers): port CLIProxyAPI translator, model and xAI fixes (#2366)
- fix(security): batch-4 egress, MITM CA, download and config hardening (#2364)
- fix(tests): record the tested commit in V5 evidence reports (#2362)
- fix: prevent local batch runner waste and duplicate IDs (#2352)
- fix(security): gate deployed relays with a secret and enforce daily caps (#2351)
- fix(antigravity): stop onboarding when dashboard sign-in is cancelled (#2350)
- fix(security): batch-3 medium security hardening (#2349)
- fix(security): tighten Origin gates and ignore echoed model ids (#2346)
- fix(combos): reject combo cycles on save and bound nested routing (#2344)
- fix(security): harden content masking and scrub database export secrets (#2343)
- fix(security): redact observability secrets; keep proxy test schemes (#2341)
- fix(security): admin-only management reads, lockout, SSRF, CI checks (#2340)
- fix(providers): keep sign-in credentials on their origin (#2339)
- fix: restrict environment inherited by child processes (#2336)
- fix(web-session): capture timeout until body read; Grok reasoning (#2335)
- fix(promptql): dispatch from an imported playground session (#2334)
- fix(providers): keep session credentials on origin in shared transports (#2333)
- fix(providers): keep web session credentials on their own origin (#2332)
- fix(security): OIDC allowlist, encoded-path gate, WS crash, compose (#2330)
- fix(extension): read provider local storage only on its own origin (#2329)
- fix(security): require keys on remote realtime; scope CLI cleanup (#2326)
- fix(translator): keep system messages, Gemini parts; linear masking (#2325)
- fix: usage reset window, xAI ticks, media proxy, CLI configs, health (#2321)
- fix(security): loopback Host gate, combo weights and model route fixes (#2312)
- fix(antigravity): classify unterminated SSE line at EOF (#2267)
- fix(antigravity): classify unterminated SSE line at EOF (#2250)
- fix(usage): estimate usage for non-streaming replies without usage (#2168)
- fix: scope DashScope unpaid check, env-ref masking, console log rows (#2167)
- fix(chat): keep combo request data per target and port pipeline fixes (#2166)
- fix(translator): drop unpaired tool output, cap OpenRouter cache marks (#2165)
- fix(accounts): keep an OpenRouter removed-model 404 out of the account cooldown (#2161)
- fix: port request copy, Antigravity timeout, Qoder and Playground fixes (#2164)
- fix: port upstream translator, catalog, usage and console log fixes (#2160)
- fix(accounts): park unpaid DashScope keys and ignore dead-account hints (#2157)
- fix(providers): finish Cursor Composer markers and Xiaomi cache markers (#2154)
- fix(protocol): preserve chat compatibility and protected diffs (#2148)
- fix(providers): show safe connection failure guidance (#2146)
- fix(providers): isolate account catalogs and web session handling (#2143)
- fix(upstream): preserve gateway terminal responses and tool identity (#2140)
- fix(metrics): bound runtime pressure diagnostics (#2139)
- fix(media): align model discovery with transport support (#2136)
- fix(routing): reset connection circuit after credential updates (#2135)
- fix(gateway): preserve tool, reasoning and usage contracts (#2134)
- fix(gateway): preserve streaming, tool history and provider contracts (#2130)
- fix(providers): protect imported cookies from stale rotations (#2127)
- fix(providers): preserve the NVIDIA NIM validation default (#2118)
- fix(responses): retain the active watermark through replay (#2117)
- fix(gateway): preserve provider selection, quotas and stream contracts (#2116)
- fix(providers): recover expired ChatGPT and Grok web sessions (#2114)
- fix(gateway): scope OpenCode cooldowns and correct Hydrogen pricing estimates (#2108)
- fix(responses): scope replay tracking to the active stream response (#2107)
- fix(stream): preserve numeric text deltas in OpenAI output (#2101)
- fix(responses): preserve incomplete completion reasons (#2100)
- fix(gateway): preserve explicit tool settings and Google retry hints (#2099)
- fix(gateway): normalize Claude tool history and Ollama terminals (#2098)
- fix(gateway): harden remote image fetches and preserve stream output (#2097)
- fix(gateway): bound Cohere retries and scope OpenRouter capability errors (#2096)
- fix(gateway): preserve Kiro context limits and compression settings clears (#2095)
- fix(gateway): order empty-stream errors and cap Cohere retries (#2085)
- fix(gateway): bind search credentials and preserve tool fragments (#2084)
- fix(usage): attribute API-key limits to stable IDs (#2082)
- fix(stream): enforce the Antigravity terminal drain deadline (#2081)
- fix(combo): keep native output with Responses text config (#2079)
- fix(stream): finalize completed Antigravity streams (#2078)
- fix(providers): align Kiro identity and Cohere recovery (#2077)
- fix(gateway): preserve usage attribution and Claude documents (#2076)
- fix(protocol): preserve streamed content and retry downgrades (#2075)
- fix(stream): bound SSE lines and distinguish upstream stalls (#2073)
- fix(gateway): honor client stream mode and preserve response content (#2072)
- fix(gateway): preserve native responses and classify stream timeouts (#2070)
- fix(providers): enforce Adapta proxy policy and add Devin CLI agentic (#2066)
- fix(providers): discover AI Studio relay models through CLIProxyAPI (#2065)
- fix(adapta-web): enable account-scoped session requests (#2063)
- fix(providers): align web sessions and validate upstream responses (#2062)
- fix: preserve usage feedback and accounting regression coverage (#2061)
- fix(translator): preserve declared tool names and reasoning fields (#2059)
- fix(web-providers): align ChatGPT and Grok response handling (#2054)
- fix(devin-cli): align ACP prompt and stream framing (#2053)
- fix(providers): align sign-in and account-scoped requests (#2052)
- fix(compression): ignore generated fidelity placeholders (#2051)
- fix(cursor): isolate proxied catalog lookups Refs #1938 Refs #1941 (#2050)
- fix: improve provider configuration and update security dependencies (#2044)
- fix(dashboard): preserve provider RPM control in V5 (#2043)
- fix(antigravity): omit stream flag from the wire envelope (#2042)
- fix(xai): omit stop from OAuth Responses requests (#2040)
- fix(usage): avoid double-counting Claude cache tokens (#2039)
- fix(antigravity): complete OAuth project onboarding (#2038)
- fix(providers): restore registry probe, LLM7 and MiniMax test contracts (#2028)
- fix(providers): preserve connection drafts and report failed saves
- fix(providers): retain auto-ping schedule while saving (#1690)
- fix(providers): preserve Grok bulk import retry feedback
- fix(combos): retain failed bulk deletes and retry strategy cleanup
- fix(models): preserve discovery capability provenance
- fix(providers): distinguish model metadata and reset provider state by identity
- fix(providers): preserve compatible batch model identity
- fix(providers): refresh catalog freshness at the configured interval
- fix(providers): announce compatible Check failures
- fix(deps): scope root and CLI glob security upgrades
- fix(providers): preserve OAuth test metadata on transient probes (#1680)
- fix(combos): retain single-delete confirmation on failure
- fix(ui): explain invalid combo member weights (#1677)
- fix(ui): show usage reset failure and retry feedback
- fix(cli): make tray preparation lazy and add explicit headless startup
- fix(media): filter video and music picker models by service kind
- fix(ui): show routing preference save failures and retry (#1678)
- fix(accounting): preserve unknown-cost count across historical usage rebuilds (#1655) (#1657)
- fix(tooling): classify upstream executors before provider port planning (#1662)
- fix(orcarouter): align model limits and enforce safe probe origins (#1651)
- fix(ui): dismiss dashboard drawer on brand home navigation
- fix(kimchi): start release refresh at server bootstrap (#1652)
- fix(providers): avoid validating credentials on server errors (#1647)
- fix(mcp): retain failed-call key attribution without charging limits (#1653)
- fix(routing): apply fusion media admission to panels and judges (#1646)
- fix(media): reject wrong-kind models across endpoints (#1649)
- fix(stt): avoid rebilling malformed Deepgram responses (#1643)
- fix(a11y): enlarge login interactive targets (#1640)
- fix(ui): show synced image models in provider examples (#1637)
- fix(qa): include shared login mark in build context (#1638)
- fix(cli): filter non-chat models from combo creation (#1635)
- fix(admission): release slots after disconnect race (#1634)
- fix(image): reject known non-image models (#1633)
- fix(providers): distinguish catalog and inference evidence (#1632)
- fix(media): list only dispatchable media models under routable ids (#1621)
- fix(protocol): finish #1089 Claude restore, unanswered calls and gateway fixtures (#1622)
- fix(sarvam): correct the free-credit notice and declare documented context sizes (#1624)
- fix(release): pack the cli package, not the repository root (#1620)
- fix(usage): finish paid usage accounting with slow-job health and unknown-cost counts (#1616)
- fix(usage): record async media jobs at creation and stop combos after accepted jobs (#1611)
- fix(claude): drop blank thinking blocks and pin haiku-5-5 routing to /messages (#1603)
- fix(qoder): replay queued 10605 requests instead of blocking as billing (#1593)
- fix(kiro): stop sending deprecated agent fields and update the affinity contract (#1591)
- fix(security): scope media-provider voice reads and record voice clone ownership (#1581)
- fix(antigravity): floor thinkingLevel minimal to low for Gemini 3.6-3.8 Flash tiers (#1575)
- fix(usage): record accepted image jobs and keep chat rows with odd totals (#1573)
- fix(sarvam): drop unserved sarvam-30b and unverified limits, fetch live catalog (#1578)
- fix(nous): add API-key attribution tags for the Nous host (#1577)
- fix(thinking): per-transport thinking format for OpenCode Go /responses (#1576)
- fix(models): prune custom models when a provider node is deleted (#1566)
- fix(capabilities): mark glm-5.3-flash as unable to disable thinking (#1565)
- fix(providers): keep LLM|id|secret opaque in bulk add (#1564)
- fix(thinking): apply Claude 5.5 thinking rules to dotted ids on Copilot, Kiro and NanoGPT (#1551)
- fix(catalog): add claude-haiku-5-5 to anthropic and claude catalogs (#1550)
- fix(image): propagate the request abort signal into async image adapters (#1548)
- fix(stream): address port review follow-ups for tool-call ids, alias restore and combo retry (#1467)
- fix(translator): keep Chat tool-result images as Responses media and coerce Kiro descriptions (#1434)
- fix(translator): keep custom_tool_call output on the forced-SSE Responses path (#1474)
- fix(compression): keep unfenced diffs intact in caveman (#1473)
- fix(translator): sanitize dotted Chat tool names for Claude and OpenAI (#1343) (#1390)
- fix(cli): ship undici closure in standalone artifact and add installed-artifact smoke (#1273)
- fix(claude): scope OAuth and first-party Anthropic betas by route (#1475)
- fix(translator): emit Chat custom tool calls for Responses custom_tool_call output (#1446)
- fix(translator): validate and coerce Responses tool declaration schemas (#1486)
- fix(translator): parse Claude SSE on forced-stream non-streaming requests (#1518)
- fix(providers): send registry auth and pinned headers on modelsFetcher discovery (#1495)
- fix(db): harden requestDetailsRepo handoff and dispose edge cases (#1439)
- fix(translator): validate tool schemas and reject non-object Claude schemas (#1435)
- fix(cli): guard os.networkInterfaces in getLanIp without hiding network-exposed warning (#1440)
- fix(translator): end Gemini promptFeedback errors as error terminals and redact persisted errors (#1422)
- fix(stream): end translated nested response.failed as an error terminal and redact [Error] text (#1421)
- fix(translator): keep custom tool call history on Responses to Chat (#1420)
- fix(translator): lower Chat custom tool declarations to the Responses shape (#1419)
- fix(translator): restore Chat tool-name aliases on the forced-SSE JSON path (#1430)
- fix(translator): close Responses to Gemini usage and tool-call parity gaps (#1411)
- fix(fallback): match terminal billing text only in error.message on 400 (#1410)
- fix(translator): stop openai-to-gemini mutating caller tool schemas (#1409)
- fix(iflow): reuse connection rows for the same BXAuth session (#1309)
- fix(build): never use the filesystem root as the Next tracing root (#1415)
- fix(translator): clamp Responses→Chat tool names to 64 chars (#1345) (#1384)
- fix(auth): require operator principal for key and provider-node management (#1417)
- fix(startup): tolerate unavailable network interface enumeration (#1397)
- fix(website): improve marketing and documentation workflows (#1392)
- fix(translator): project non-stream Responses bodies to Gemini shape (#1385)
- fix(translator): pair tool results by call id within the current assistant turn (#1380)
- fix(translator): end Responses streams with incomplete/failed for length/error finishes (#1347)
- fix(protocol): normalize Claude tool schemas on every Claude-bound path (#1379)
- fix(translator): preserve Chat tool_choice when lowering to Responses (#1336)
- fix(protocol): normalize empty Claude tool input_schema to an object schema (#1351)
- fix(chatCore): return 502 for SSE→JSON error finish like non-stream (#1348)
- fix(translator): map Chat tool_choice strings to Gemini functionCallingConfig modes (#1337)
- fix(stream): redact translated upstream errors and preserve passthrough errors (#1276)
- fix(auth): keep reauth when the atomic fallback write throws (#1326)
- fix(auth): preserve reauth state during in-flight cooldown updates (#1308)
- fix(mcp): sanitize rendered retry and list diagnostics (#1270)
- fix(deps): update vulnerable root and website dependency closures (#1296)
- fix(security): enforce native resource ownership and encoded routing (#1271)
- fix(providers): integrate discovery and provider boundary regressions (#1298)
- fix(translator): integrate Responses media validation and tool-output compatibility (#1297)
- fix(kiro): preserve guarded image inputs
- fix(kiro): reject unsupported output ceilings
- fix(cursor): reject unsupported image inputs
- fix(audit): resolve exported provider identities
- fix(privacy): redact MiMo OAuth takeover diagnostics
- fix(crypto): publish first-start keys atomically
- fix(translator): preserve opaque thinking continuity
- fix(translator): preserve tool failure semantics across destinations
- fix(translator): preserve caller system authority
- fix(translator): reject unsupported audio blocks
- fix(cursor): reject unenforceable output caps (#1264)
- fix(provider): separate Ollama reachability from credential verification (#1285)
- fix(mcp): integrate diagnostic privacy boundaries and regressions (#1284)
- fix(executors): prevent unknown providers from falling through to OpenAI (#1283)
- fix(upstream): qualify ported ledger membership by source (#1278)
- fix(translator): preserve all Gemini system messages (#1261)

## Upstream ports

- port(omniroute): add Amux AI connection and #22372 radar dispositions (#2942)
- port(omniroute): add three authenticated chat provider connections (#2939)
- port(omniroute): connect JamAI Base with project-scoped authentication (#2938)
- port(omniroute): connect Inferbase Auto with authenticated key validation (#2937)
- port(omniroute): reject malformed OAuth callback request targets (#2936)
- port(omniroute): retain the serving model in Responses stream chunks (#2935)
- port(omniroute): count CR-delimited SSE lines within the byte limit (#2934)
- port(omniroute): connect Infron and Synap with account validation (#2933)
- port(omniroute): connect Zro with authenticated model discovery (#2932)
- port(omniroute): connect Bee with authenticated account validation (#2931)
- port(omniroute): add opt-in Entra inference authentication (#2887)
- port(upstream): #5133/#4850 - complete compression and route attribution parity (#2828)
- port(upstream): #4957 - expose Cloudflare neuron usage (#2749)
- port(upstream): #4967 - expand Turkish dictionary coverage (#2734)
- port(omniroute): stage speech synthesis adapters without transport replay (#2733)
- port(upstream): #3047 - stage TokenRouter quota adapter (#2728)
- port(omniroute): stage embedding adapters without transport replay (#2729)
- port(upstream): #3363 - stage Nous Research additions (#2707)
- port(upstream): #5904 - preserve agent messages and quota usage (#2686)
- sync: 9router #5899-#5902 provider and connection ports (#2666)
- sync: 9router Nov 27 provider, connection and stream ports (#2664)
- sync: 9router Nov 27 morning open-PR dispositions (#2656)
- sync: finish 9router Nov 26 evening open-PR rows (#2653)
- sync: 9router Nov 26 evening open-PR dispositions (#2645)
- sync: finish 9router provider and connection parity (#2643)
- sync: Nov 26 pm4 upstream ports and provider epic reconcile (#2634)
- sync: Nov 26 afternoon open-PR ports, part 3 (#2628)
- sync: Nov 26 afternoon upstream ports, part 2 (#2625)
- sync: Nov 26 afternoon open-PR ports (#2623)
- sync: Nov 26 noon upstream ports (#2622)
- sync: Nov 26 late-morning upstream ports (#2621)
- sync: Nov 26 midday upstream ports (#2607)
- sync: billing-notice quoted refusals and Nov 26 morning upstream ports (#2601)
- sync: finish open-PR ports, restore SSE usage chunk, night delta (#2595)
- sync: fifth batch of open upstream PR ports (#2586)
- sync: fourth batch of open upstream PR ports (#2576)
- sync: third batch of open upstream PR ports and Codex history fix (#2568)
- sync: second batch of open 9router PR ports (#2560)
- sync: first open upstream PR ports and Claude cache TTL ordering fix (#2558)
- sync: disposition remaining open upstream PRs and afternoon ports (#2557)
- sync: afternoon upstream ports and pending open-PR inventory (#2549)
- port(omniroute): keep long Responses call ids distinct when clamped to 64 chars (#2487)
- sync: finish morning OmniRoute rows, SSO protocol and suite timeouts (#2540)
- port(omniroute): Cline daily-limit retry hint and Kilo paid-model denial scope (#2484)
- port(omniroute): pair Kiro tool results with the preceding assistant turn (#2486)
- port(omniroute): stop repeated Gemini finish chunks from repeating tool calls or Claude events (#2493)
- port(omniroute): keep auto-combo pools inside the API key connection scope (#2496)
- port(omniroute): read Responses usage names in Gemini usageMetadata and count reasoning once (#2499)
- sync: upstream ports, provider runtime backlog and CI gate fixes (#2516)
- port(upstream): sync provider and gateway changes (#2406)
- port(upstream): sync provider and routing behavior (#2404)
- port(upstream): resolve deferred upstream PRs and port verified gaps (#2400)
- port(upstream): resolve deferred upstream PRs and port verified gaps (#2399)
- port(upstream): resolve deferred upstream PRs and port verified gaps (#2386)
- port(upstream): resolve deferred upstream PRs and port verified gaps (#2369)
- port(upstream): resolve deferred upstream PRs and port verified gaps (#2368)
- port(upstream): resolve deferred upstream PRs and port verified gaps (#2367)
- port(upstream): disposition open upstream PRs and port verified gaps (#2365)
- port(upstream): disposition open upstream PRs and port verified gaps (#2355)
- port(upstream): #5802 - resolved model and context window headers (#2169)
- port(upstream): preserve model-test transport results (#2142)
- port(upstream): preserve gateway response and tool contracts (#2137)
- port(omniroute): preserve Gemini tool values and Responses files (#2131)
- port(omniroute): harden outbound address classification (#2123)
- port(upstream): #5604 - add Keenable search and fetch (#2122)
- port(upstream): #5781 - retire obsolete models and clean Claude system metadata (#2106)
- port(upstream): #5776 - update OpenCode routes and preserve Claude system order (#2104)
- port(upstream): #5780 - update the existing NVIDIA NIM catalog (#2103)
- port(upstream): #5782 - honor image quota reset times (#2102)
- port(omniroute): advertise supported OpenCode Go Flash efforts (#2094)
- port(omniroute): preserve Responses history and Copilot endpoint routing (#2092)
- port(omniroute): preserve compression settings on partial writes (#2091)
- port(upstream): add DotHoosh and honor configured tunnel ports (#2090)
- port(upstream): keep combo refusals and single-account relay recovery (#2089)
- port(upstream): support Codex native search and Azure request compatibility (#2083)
- port(upstream): preserve buffered tools and model request controls (#2080)
- port(upstream): #5566 - map hosted Ollama metadata (#2069)
- port(upstream): preserve combo timing and DeepSeek tool calls (#2068)
- port(upstream): integrate provider, routing and translator updates (#2067)
- port(omniroute): preserve Gemini tool schemas and call pairing (#2060)
- port(upstream): #5707 - attribute built-in Nous requests (#2058)
- port(upstream): preserve JSON streams and update Grok CLI models (#2057)
- port(upstream): bound connection attempts and local database saves (#2056)
- port(upstream): sync provider, protocol and runtime fixes (#2055)
- port(upstream): sync 9router usage, compression and model-picker fixes (#2046)
- port(upstream): sync 9router protocol, media and provider changes (#2045)
- sync(upstream): merge 9router v0.5.119 (#2035)
- port(omniroute): persist playground compare selections and clarify cost
- port(omniroute): add local combo administration command
- port(omniroute): add Speka chat provider and model discovery
- port(omniroute): add payload-aware admission and pressure shedding (#1665)
- port(omniroute): add documented ZeroLimit AI provider
- port(cursor): preserve AgentService followups (#1659)
- port(omniroute): add codex-app-server provider (unverified) (#1606)
- port(omniroute): add MLX local runtime provider (#1604)
- port(omniroute): add deepai image provider (#1584)
- port(omniroute): add free-ai provider (#1583)
- port(omniroute): add pioneer provider on the Fastino host (#1580)
- port(omniroute): add opt-in PII and credential masking guardrails (#1480)
- port(omniroute): add adaptive context budgets and explicit plan precedence (#1466)
- port(upstream): cbd594ac - Cursor AgentService empty-turn, effort, Auto and proxy follow-ups (#1471)
- port(omniroute): add Void AI and Yolo-Auto providers (#1493)
- port(upstream): #1367 - keep adaptive thinking for Haiku 5 on native and translated paths (#1403)
- port(omniroute): integrate dedicated RTK into explicit compression stacks (#1454)
- port(upstream): 6994cd1f - Cursor HTTP/2 AgentService base (text, tools, empty-turn fixes) (#1470)
- port(omniroute): add NavyAI, OfoxAI, Onomeo, OpenAdapter providers (#1489)
- port(omniroute): add opt-in OpenTelemetry routing traces (#1484)
- port(omniroute): add PublicAI, Regolo, Routeway, Token Kiosk providers (#1491)
- port(upstream): 29fc880e+9c141910 - Gemini 4 Argon on Gemini and Vertex (#1476)
- port(upstream): 3125ac2 - route Responses clients to the Kimi Code /responses endpoint (#1501)
- port(upstream): be51142b+28d40159 - anchored auto-ping schedule at fixed local times (#1477)
- port(upstream): 7878f53b+fbac1220 - retire Codex gpt-5.5, add gpt-6-sol-image (#1450)
- port(upstream): 4c58e7f+1da5b0d+32c5f30+468aa7d - OpenCode capability and param rows (#1425)
- port(omniroute): Lite whitespace and format compression (#1444)
- port(omniroute): add compression fidelity evaluation and protected-block gates (#1441)
- port(upstream): ce060c79 - OpenCode free-tier TLS client via optional wreq-js (#1483)
- port(upstream): 7c42d8f - normalize OpenAI completion token caps (#1394)
- port(upstream): 5cdcddf5 - advance combo past a request-scoped 4xx (#1431)
- port(omniroute): add single-instance Kubernetes manifests (#1485)
- port(omniroute): add signed operator event webhooks (#1482)
- port(omniroute): add Magnific Mystic image provider (#1499)
- port(omniroute): add 1min.ai provider (#1497)
- port(omniroute): add Cheaper Inference provider (#1496)
- port(omniroute): add TokenReply, UC Direct, Unifically, UnoRouter providers (#1492)
- port(omniroute): add Openference, OpenVecta, Opper, Poixe AI providers (#1490)
- port(omniroute): add MegaNova AI, Mixlayer, Naga.ac, NaraRouter providers (#1488)
- port(omniroute): add Zylo API provider (#1494)
- port(omniroute): add Agnes, Agnes CN, AINative, Aion providers (#1452)
- port(omniroute): add LLM Kiwi, LLM Gateway, Logfare, Lyceum providers (#1460)
- port(omniroute): add FreeTheAi, GreenPT, HelixMind, LiteRouter providers (#1457)
- port(omniroute): add ChatAnywhere, CloudCode.ONE, Dahl, DXNT providers (#1455)
- port(omniroute): add AnyAPI, Apmix, Auriko, BeatAPI providers (#1453)
- port(omniroute): add Electron Hub, EUrouter, FastRouter, FreeInference providers (#1456)
- port(upstream): b677bfce - store model IDs in TUI combos (#1447)
- port(omniroute): add side-by-side playground comparisons (#1481)
- port(upstream): 29fc880e+eb373017 - Antigravity Gemini 4 Argon, Claude 5.5 rows and Argon rules (#1442)
- port(upstream): 783e271c+82aeb907 - Antigravity daily generation host and effort tiers (#1437)
- port(upstream): 161e3493 - Gemini image reference input and Antigravity image error status (#1448)
- port(omniroute): add bounded Responses tool-output compression (#1449)
- port(upstream): b2aaf83b - surface Qoder add-on quota and never-expires plans (#1465)
- port(upstream): b1effa03+a3bdaf6d - Command Code CLI 1.88.0 headers, Kimi K3.1 Pro (#1464)
- port(upstream): 3fd925ab+63de82b8 - CodeBuddy CN channel headers and catalog sync (#1463)
- port(upstream): 51a1827e+dbdbb648 - Copilot embeddings endpoint and catalog refresh (#1462)
- port(upstream): 3ce2b828 - normalize Anthropic ids onto Kiro aliases (#1461)
- port(upstream): f5f88039 - advertise PDF input for current Claude models (#1459)
- port(upstream): 2924e055 - map deepseek-v4.1-flash to upstream deepseek-flash (#1458)
- port(upstream): a61fc6a0 - rewrite all Hermes identity variants for Antigravity (#1451)
- port(upstream): f172c3c4 - Antigravity hub/2.24.0 client fingerprint (#1428)
- port(upstream): 8a842043 - add user-authored custom system prompt (#1432)
- port(upstream): 792f4719 a440ef43 - headroom native CommandCode, Gemini, Responses outputs (#1423)
- port(upstream): b833128+313559f - OpenCode free reasoning for MiMo and DeepSeek flash (#1426)
- port(upstream): 95c9d03e - fill missing tool-call ids on streamed passthrough fragments (#1429)
- port(upstream): 5bdcd5e - move OpenCode free tier to /inference/v1 with the v2 fingerprint (#1424)
- port(upstream): b833128+313559f - OpenCode free reasoning for MiMo and DeepSeek flash (#1426)
- port(upstream): ced0cf6 - normalize NVIDIA reasoning aliases (#1402)
- port(upstream): 08ef047 - bump undici to >=7.30.1 (#1375)
- port(upstream): 9500965 - convert Claude tool-result image parts (#1393)
- port(upstream): 56dbf46 - preserve non-stream SSE error results (#1395)
- port(upstream): b82f5c4 - treat credit exhaustion as backoff so combos try next model (#1388)
- port(upstream): 4662724 - count Ollama prompt_eval_cached_count as cached tokens (#1386)
- port(upstream): 5a4e812 - strip NUL bytes from bound DB strings (#1376)
- port(upstream): 8db1f4a - enforce Gemini protobuf type predicates on schemas (#1371)
- port(upstream): 625df74 - sanitize native Antigravity tool responses (#1280)
- port(upstream): #4532 - prevent generated Gemini tool ID collisions (#1281)

## Maintenance

- test(storybook): fix S21 story regressions and close #1067 coverage gaps (#2958)
- refactor(ui): remove DURINDOOR_UI_V5 switch and legacy runtime hooks (#2957)
- refactor(ui): remove V5 switch from primitives, shell, login and auth modals (#2955)
- refactor(ui): remove V5 switch from providers, detail views and dialogs (#2954)
- refactor(ui): remove V5 switch from media, clients, settings and dialogs (#2953)
- refactor(ui): remove V5 switch from inspection, logs, tools and access routes (#2952)
- refactor(ui): remove V5 switch from combos, model picker, usage and token saver (#2951)
- test(storybook): add missing CSF stories for uncovered V5 surfaces (#2950)
- refactor(storybook): retire v5 review boundary plugins for S21 (#2948)
- chore(e2e): align Storybook coverage gate to Chrome-only matrix (#2947)
- docs(v5): record exact-head ad5df7b9 qualification results and 2026-12-10 audit (#2946)
- test: Exercise Codex stalled-request aborts with controlled timers and bound the HTTP 500 retry-policy fixture delay without changing production deadlines, retry counts, or full-suite selection.
- perf(models): Reuse bounded compiled model glob expressions instead of recompiling each pattern for every catalog row; preserve case-insensitive matching and literal punctuation.
- perf(build): Keep runtime-only Cursor, Kiro, Cowork, and compression-root discovery out of recursive package tracing while preserving lookup order and packaged compression assets.
- perf(translator): Remove the unused Antigravity executor import and disabled cloaking block so translator initialization does not load executor-only dependencies.
- test: Anchor the dashboard JSX transform to the actual application source directory, not any ancestor named `src`; preserve full test inventory, isolation, and worker limits.
- ci: Run full local test inventory in four sequential isolated batches, preserving each command's five-minute limit and four-worker cap; fail closed on incomplete or inconsistent reports.
- chore(deps-dev): Update the test package to vitest 4.1.12 (vite 8.3.5, source-map-js 1.2.2) and happy-dom 21.0.4, clearing its `npm audit` advisories (#1412). The earlier happy-dom 20.14 overlay failures came from two tests restoring a `CSSStyleDeclaration` property descriptor that newer happy-dom rejects; those tests now restore only the value.
- chore(storybook): reconcile the V5 inventory with the Badge, Drawer, Input and Pagination sources
- test(startup): assert instrumentation keeps the caller title and custom-server owns it
- test(db): pin the v39 passkey upgrade to the current 042 migration chain
- docs(providers): open unreleased provider notices with the Not yet available admonition
- chore(storybook): reconcile stale inventory hashes after #2938 (#2943)
- refactor(core): close V5 compression, refresh, CLI and UI review slices (#2922)
- chore(storybook): reconcile V5 inventory hashes with current source (#2920)
- test(unit): run remaining stray colocated tests in the suite (#2300) (#2917)
- refactor(core): finish architecture review slices (2255-2314) (#2916)
- refactor(v5): close 2259/2291/2309 gaps and reconcile six parity rows (#2912)
- test(storybook): await Azure modal content visibility (#2910)
- test(storybook): cover Azure deployment pool workflows (#2909)
- docs(operations): record isolated Nix compile and PostgreSQL18 proofs (#2899)
- refactor(core): wire launcher, MITM and stream domain modules (#2897)
- chore(deps): update glob minimatch for cache isolation (#2893)
- chore(deps): update nodemon minimatch for cache isolation (#2857)
- refactor(ui): share request policies across dashboard actions (#2896)
- chore(deps): update estree minimatch for cache isolation (#2855)
- refactor(core): bind app runtimes and shared request policies (#2895)
- refactor(core): consolidate gateway and dashboard request boundaries (#2894)
- Bind Cloudflare to the common provider interface and 66 more (#2892)
- refactor(signatures): inject app persistence into the shared store (#2886)
- refactor(dashboard): use shared JSON client for combos and usage (#2884)
- refactor(tunnel): share provider adapters and inject usage dependencies (#2881)
- refactor(chat-core): split stream and chat-core stages behind explicit runtime contracts (#2877)
- refactor(db): separate repository concerns behind stable facades (#2880)
- refactor: separate MITM lifecycle and CLI settings boundaries (#2878)
- refactor(translator): decompose concerns and remove application helper dependency (#2879)
- refactor(auth): share guarded refresh persistence (#2876)
- refactor(open-sse): inject batch runtime and split chat-core response routing (#2873)
- refactor(chatcore): bind app persistence through an explicit runtime contract (#2872)
- test(cli-tools): isolate settings route fixture data (#2871)
- chore(deps): update scoped minimatch and glob security fixes (#2851)
- refactor(executors): share M365 Web session transport (#2743)
- refactor(executors): share Copilot, Perplexity and Kimi transport (#2742)
- docs(recovery): preserve frozen qualification history (#2845)
- docs(recovery): retain deployment validation for Compose changes (#2823)
- docs(recovery): record frozen Review 96-path census on current public main (#2822)
- refactor(ui): share switch and segment renderers (#2804)
- refactor(ui): share native Button rendering across adapters (#2802)
- refactor(select): share selected value rendering (#2803)
- refactor(ui): consolidate shared Input native renderer (#2801)
- docs(ui): record original importer disposition evidence gap (#2805)
- refactor(ui): share Badge rendering across existing adapters (#2797)
- refactor: extract dashboard components and share guarded web executors (#2738)
- test(cli): prove shutdown ownership and reconcile frozen parity evidence (#2798)
- refactor(executors): run zai-web, tinycms-web and grok-web on the WebSessionExecutor transport (#2741)
- refactor(executors): run six more web executors on the WebSessionExecutor transport (#2739)
- refactor(ui): share toggle description associations (#2748)
- test(review): record provider-wide key-policy proof and qualification (#2761)
- test: split the vitest suite into unit and integration projects (#2724)
- perf(stream): decode SSE frames once for observing stages (#2716)
- refactor: architecture review part 3 for provider pages and catalogs (#2705)
- docs: index Z.ai request proof isolation notes (#2737)
- test(providers): isolate Alibaba video fixture storage per file (#2736)
- refactor(executors): split ChatGPT Web image handling into focused modules (#2735)
- test(providers): isolate media fixture storage and close adapters safely (#2732)
- refactor(dashboard): split ProviderLimits and the profile page into focused modules (#2730)
- refactor(executors): split ChatGPT Web transport into focused modules (#2721)
- docs: record v5 upstream freeze census (#2717)
- docs(agents): use the reduced merge gate until v5 is complete (#2723)
- refactor: architecture review part 2 for streams, executors and catalogs (#2688)
- docs: record November 27 9router lane E dispositions (#2681)
- test(compression): cover headroom adapter format (#2630)
- docs(providers): record current OmniRoute sign-in comparison (#2671)
- ci: shard required website browser checks (#2650)
- refactor: architecture review fixes for logging, catalogs and staging (#2659)
- docs(port-reports): record 9router Nov 26 late delta dispositions (#2654)
- docs(handoff): architecture review work orders (#2631)
- test: make usage and fencing fixtures reproducible (#2608)
- docs: disposition open upstream PRs 1-480 (#2551)
- refactor(db): drop the @/models alias in favour of @/lib/localDb (#2520)
- refactor(cli): run the CLI only from main(), import without side effects (#2519)
- perf: defer console log formatting with ring buffer (#2518)
- refactor: repo SQL, cheap affinity prune, dead responsesHandler removed (#2517)
- docs: disposition OmniRoute UI kit adoption (#2483)
- refactor(auth): one declarative route policy table for the guard (#2514)
- refactor(combos): extract the dashboard editor (#2430)
- ci: run website browser suites during validation (#2513)
- refactor(executors): move remaining overrides onto the shared sender (#2511)
- refactor(executors): move twelve more execute() overrides onto the shared sender (#2510)
- refactor(api): thin completions route, media registry, listen config (#2509)
- refactor: shared sender for 8 executors, frozen token-saver migrations (#2507)
- perf(usage): store daily rollups as incremented rows (#2505)
- test(auth): verify account probe TLS negotiation on loopback (#2501)
- refactor(executors): shared send policy for execute() overrides (#2504)
- refactor(services): share catalog cache, signature store, media path (#2503)
- test(auth): cover agy jitter before a different provider refreshes (#2492)
- refactor(chat): split single-model handler; SSE, demo and test fixes (#2498)
- perf(usage): share stream stats; fix headroom stack body format (#2497)
- refactor(shared): keep zed auth free of the gateway egress stack (#2491)
- docs: disposition 9router v0.5.123 release commit (#2489)
- docs: update protocol conformance registration references (#2451)
- refactor(dashboard): share optional provider catalog reads (#2428)
- docs: refresh V5 integration and browser evidence (#2423)
- test(providers): cover catalog provenance fallback states (#2422)
- refactor(combos): share the connection groups JSON client (#2421)
- refactor(dashboard): share Timeline and Skills JSON reads (#2419)
- test(providers): cover auto-ping schedule transitions (#2418)
- test(providers): verify readiness and inference Storybook scenarios (#2417)
- refactor(health): use the shared HTTP client for dashboard reads (#2415)
- test(auto-configure): cover action entry story variants (#2413)
- test(storybook): select browser engines for V5 evidence (#2412)
- docs(agents): lift the product development hold (#2411)
- docs(agents): drop the owner-held local CI receipt gate (#2410)
- refactor: split realtime module and startup tasks, catch-all request id (#2408)
- refactor: split chat and auth, share image pipeline and server entry (#2407)
- refactor: split buildModelsList and route dashboard settings via store (#2402)
- refactor(api): shared handler admission and validated settings schema (#2393)
- docs(iflow): record upstream status and add offline parity tests (#2392)
- docs(qwen): record upstream status and cover retained OAuth errors (#2391)
- docs(gemini-cli): record that upstream projects retired the provider (#2388)
- refactor(api): shared CORS, translator init and route-auth primitives (#2385)
- docs(copilot-m365): describe the ported turn transport (#2379)
- docs(muse-spark-web): update the investigation status (#2360)
- docs(ui): add V5 production acceptance audit (#2357)
- docs(providers): describe opt-in HuggingChat and Muse Spark Web dispatch (#2345)
- docs(zcode): explain that connections share the local ZCode login (#2338)
- docs: add V5 production surface inventory (section 6) (#2324)
- chore: sync review integration branch (#2322)
- docs(port-report): record Nov 21 OmniRoute and 9router dispositions (#2156)
- docs(port-report): record defensive shared utilities dispositions (#2153)
- docs(port-report): record refresh retry, image edit, Vertex dispositions (#2151)
- docs(port-report): record Antigravity session and cache dispositions (#2149)
- docs(upstream): record May, June and November OmniRoute sources (#2126)
- docs(upstream): record pinned OmniRoute source dispositions (#2125)
- test(stream): verify tool fragments across Chat Completions (#2124)
- test(fetch): cover existing Jina balance fallback (#2120)
- docs(upstream): reconcile recovered September source dispositions (#2109)
- docs(upstream): reconcile historical OmniRoute dispositions (#2093)
- docs(dashboard): reconcile V5 story inventory (#2049)
- test: cover installed artifact temporary directory isolation (#2048)
- test(chat): verify malformed SSE failure accounting Closes #2014 (#2047)
- docs(providers): inventory upstream sign-in and request contracts (#2037)
- chore(upstream): sync the upstream intake branch with main (#2033)
- docs(upstream): record remaining OmniRoute port triage on #1073 (#2032)
- docs(upstream): record OmniRoute port triage on #1073 (#2031)
- docs(upstream): record 9router PR triage and OmniRoute open-PR notes (#2029)
- ci: prevent development cloud builds and gate site deployments (#2017)
- chore(tooling): add pinned CodeGraph and agent workflow guide (#1661)
- chore(toolchain): migrate to Node 24 and pnpm 12 (#1663)
- docs(roadmap): reconcile existing ports and deferred triggers (#1669)
- test(mcp): verify attribution and replay with terminal writer guard (#1658)
- test(translator): cover custom tool image output (#1660)
- ci: prepare local-first validation with manual Actions fallbacks (#1650)
- test(protocol): complete cross-format gateway fixtures and Claude matrix (#1600)
- chore(docs): regenerate generated files after merge batch (#1607)
- docs(deployment): add Node, driver and platform compatibility matrix (#1598)
- test(security): add route authorization matrix and require one native resource id (#1572)
- chore(docs): regenerate generated files after merge batch (#1590)
- test(release): smoke packed npm tarball and standalone before publish (#1574)
- test(protocol): complete cross-format conformance for Gemini clients (#1549)
- docs: preserve Claude continuation checkpoint (#1404)
- chore(docs): regenerate generated files after merge batch (#1543)
- test(protocol): unskip #1089 matrix rows already fixed by #1328, #1329 and #1350 (#1478)
- chore(docs): regenerate generated files after merge batch (#1536)
- chore(docs): regenerate generated files after merge batch (#1528)
- chore: update test package vitest and happy-dom to clear audit advisories (#1498)
- test(chat): cover account cooldown and fallback for SSE error envelopes in non-stream requests (#1445)
- test(protocol): assert #1330 non-stream error finish as shared 502 contract (#1373)
- chore(docs): regenerate generated files after merge batch (#1522)
- chore(docs): regenerate generated files after merge batch (#1521)
- chore(docs): regenerate generated files after merge batch (#1511)
- chore(docs): regenerate generated files after merge batch (#1509)
- test(protocol): tighten Responses matrix assertions for Gemini, Chat chunks, Claude delta (#1438)
- chore(docs): regenerate generated files after merge batch (#1506)
- test(protocol): add Claude Messages conformance matrix for #1089 (#1325)
- chore(docs): regenerate generated files after merge batch (#1504)
- test(e2e): point API key and timeline specs at current pages (#1416)
- chore(runtime): upgrade Node to 26 LTS (#1487)
- ci: report test progress and clean up timed-out worker fixtures (#1400)
- docs(upstream): record 9router review through 1fe586bb (v0.5.112) (#1370)
- test(protocol): finish Responses API conformance matrix for #1089 (#1323)
- test(protocol): expand Chat Completions conformance matrix for #1089 (#1322)
- chore(security): fix #1271 follow-up nits in owner JSDoc and test helper (#1321)
- ci: confine local-CI child temporary files to a private root (#1306)
- chore(deps): update dependency storybook to v10.6.2 [security] (#1315)
- chore(deps): update dependency undici to v7.30.1 [security] (#1316)
- ci(nightly): install website dependencies before the Vitest gate (#1307)
- chore: configure Renovate with preserved onboarding history (#1301)
- ci: supervise full test inventory in sequential bounded batches
- ci(fleet): scope upstream-watch helper checks (#1282)
- ci(fleet): add scoped local gates with full checkpoints (#1279)

# 4.11.0

## Features

- feat: integrate DurinDoor 4.11 improvements
- feat(website): expand the hero scene and publish the brand guide
- feat(gateway): add MCP presets and PostgreSQL-only operation (#1049)
- feat(web): rebuild DurinDoor identity, website, and documentation

## Fixes

- fix(website): restore the dimensional gateway animation

## Maintenance

- docs: separate user guides from comprehensive AI references (#1053)


# Unreleased

## Features

- feat(settings): Edit database startup credentials in Settings → Database and save a protected managed-file override applied after restart; startup selection does not migrate data or replace live cutover.
- feat(dashboard): Make Usage the home with monitoring widgets; redirect the former Monitoring page and move API key limits to API Keys and connection usage to Combos.
- feat(timeline): Add provider/connection swimlanes, live time windows, and per-trace waterfalls with grouped SSE chunks while retaining the Table view.
- feat(console-log): Add level/tag filters, highlighted search, pause/resume, wrapping, copy/download, and windowed rendering over a 2000-line ring.
- feat(providers): Add web-cookie login through a dedicated, distinct-hostname login origin for Grok Web, Perplexity Web, ChatGPT Web, HuggingChat, and Muse Spark Web, with popup and manual-paste fallbacks; leave MiMo unchanged.

## Fixes

- Support explicit PostgreSQL-only startup without SQLite configuration reads or outage fallback, including PostgreSQL proxy timeline storage and an atomic sidecar migration helper.
- Preserve large PostgreSQL query results and original error status with bounded shared-memory transfer instead of truncating timeline reads at 8 MiB.
- Refresh Codex discovery with the supported client version so GPT-6.1 Sol appears in live catalogs; preserve its provider-specific reasoning efforts without inventing a review variant.
- Add MCP server presets for vetted hosted and local servers, with credential/path guards and operator-only activation.
- fix(keys): Treat empty lifetime token/cost drafts as unlimited in committed usage instead of showing a false zero limit; retain explicit zero limits.
- fix(quota): Show omitted Claude model-scoped weekly windows as unknown, non-hideable “not reported” rows when sibling accounts report them; bypass fresh cache on account refresh without bypassing 429 cooldowns.
- fix(combos): Align Create/Edit Combo fields and model rows, box capability controls, and place actions in the shared modal footer on desktop and mobile.
- fix(skills): Offer deduplicated local, tunnel, external tunnel, Tailscale, external Tailscale, and remote browser-origin endpoints as skill copy targets.
- fix(token-saver): Separate savings-chart labels from decorative axis strokes using the established dashboard axis presentation.
- fix(providers): Keep the OrcaRouter model picker within the available mobile and narrow-tablet width and its Clear action beside the trigger above the popup, while preserving desktop popover placement.
- fix(endpoint): Preserve autosized read-only URL heights in stacked mobile rows and after font or width changes, retaining flexible desktop widths and complete native text selection.
- fix(qa): Separate native endpoint value/selection assertions, retained MCP/Combos error widgets, and unsubmitted custom-create forms from reset/submission/cancel transitions; use exact fixture-console interception with complete forwarding, while keeping source review and frozen browser/process accessibility acceptance pending.
- fix(qa): Isolate artifact identity from coverage-checker imports and measure visible clipped targets with real focus/hits; qualify chart-axis incompletes only with live fail-closed paint, text, mask, and stroke proof, never a whole-story accessibility waiver.
- fix(ui): Give native action-log, request-detail, and diagnostic disclosures and visible-model search/selection rows 44px targets while preserving native keyboard interaction.
- fix(qa): Prepare controls with native instant centered scrolling through nested scrollports before strict clipped-target measurement, preserving the 44px floor, real hits/focus, and genuine undersized or obstructed failures.
- fix(ui): Use drawer navigation on narrow dashboard layouts, keep endpoint and quota toolbars within the available width, and make request previews and API key limit tables keyboard-scrollable.
- docs(qa): Explicitly defer exhaustive Storybook catalog closure from the 4.11.0 release to separate work; mobile Drawer coverage, true-mobile verification, the full current-story matrix and final runtime validator remain incomplete, without claiming complete runtime or accessibility certification.

## Upstream ports

- port(upstream): Adopt 9router non-messages prefill preservation, real-usage Responses completion, and the three-second post-finish watchdog; skip already-covered trailing-user cleanup and release-only changes, and defer unverified catalog/provider/header residuals as recorded in the upstream sync review.
- port(omniroute): Preview the actual injected Caveman instruction in Token Saver settings (#15589); defer four changes whose runtime/schema/UI seams are absent in this fork, and skip dependency/CI/i18n-only bumps without marking them ported.

# 4.10.1

## Fixes

- Preserve strict provider/model identity and operator overrides across dashboard APIs, auto-sync, request capability resolution, and public discovery; omit unknown token capacities rather than advertise fabricated defaults.
- Enrich provider rosters from cached models.dev specifications through the existing auto-sync runner, retaining usable stale metadata on refresh failure without granting additional model access or importing transport settings.
- Share limit/capability decoding across discovery paths and expose rich OpenAI, Codex, and Anthropic model metadata, including native modalities, known input/output budgets, JSON/schema support, prompt caching, tools, and provider-scoped reasoning efforts.
- Use API-equivalent capacity for known Codex models instead of treating the 272,000-token default/compaction budget as a ceiling: GPT-6 Astra, Sol, Luna, and GPT-6.1 Sol advertise 1,050,000 context, 922,000 maximum input, and 128,000 maximum output tokens while access and efforts remain scoped.
- Correct native Kimi K3's 1,048,576-token output ceiling versus its 131,072-token default; identify Kimi Code `kimi-for-coding` as K2.8 Preview with 1,048,576 context. Keep Coding output ceilings unknown where unpublished.
- Include MiniMax `MiniMax-M3.1-Flash-Preview` with 1,000,000 context, M Plan / MiniMax Code access, image/video input, and mandatory tunable thinking; leave its unpublished output ceiling unknown.
- Distinguish native model output from tool-mediated image/video features; document Pi/OMP discovery sources and isolated, non-inference `omp models ... --json` verification.
- Preserve native Anthropic and Gemini windows through protocol-aware discovery; retain independent input/output limits without adding native output allowances to context.
- Reserve actual requested output, explicit operator caps, or documented generation defaults—not the published maximum—and carry the selected default consistently into native request shaping.
- Preserve model-info endpoint fields and image-operation arrays alongside enriched discovery metadata; include inherited scoped capacities in combo filtering and sorting without promoting transport defaults.
- Keep inherited discovered/shared capacities and defaults when a partial operator capability override wins public model-list deduplication.
- Retain safe provider attribution and thinking-budget bounds in compatible discovery; canonical unsupported flags remain authoritative over native capability hints.
- Resolve missing Pi CLI configuration limits from scoped cached discovery, shared specifications, and operator overrides while preserving hand-tuned per-model settings and unrelated provider configuration.
- Scope custom media inheritance by service kind and preserve explicitly unknown total windows through native discovery round trips without losing independent input/output ceilings.

# 4.10.0

## Features

- Add direct TypeSafe Jev and custom System One-compatible nodes with optional keys, native model registration, scoped discovery, aliases, and strict account pins (#1044).
- Discover Ollama completion/embedding capabilities and observed served windows without advertising trained windows as host limits (#1044).
- Refresh the Caveman and Ponytail upstream style prompts (#1042, #1043).

## Fixes

- Reconcile Anthropic, OpenAI, MiniMax, and xAI model capabilities, canonical aliases, lifecycle status, native formats, and provider-specific limits. Keep API and OAuth/subscription catalogs separate and unpublished ceilings unknown (#1037).
- Add allowlisted native HTTP and same-process WebSocket transports, including documented Gemini, Cohere, Together, NVIDIA, and OpenCode Zen adapters. Keep provider credentials out of realtime handoffs (#1037, #1044).
- Preserve Claude JSON schemas, Responses reasoning and non-text output, MiniMax adaptive reasoning and explicit image dimensions, and xAI JSON/multipart image edits (#1037).
- Protect trusted TTS routing, selected rerank egress, and native account/proxy policy. Account for native JSON/SSE/WS usage with terminal-event ordering, resource attribution, and deduplication; reject unregistered native models before dispatch (#1037, #1044).
- Expose video-output capability limits in combo editors and correct direction-specific Hailuo formats and resolutions (#1037).
- Separate Kimi Platform Messages from Coding subscription quotas and route OpenCode models through their declared transport (#1044).
- Ship Undici, native proxy agents, JSON editing, and streaming tokenization dependencies in standalone and CLI artifacts (#1037, #1041, #1044).

## Upstream ports

- Identify Grok CLI as 1.0.44 on chat, model/probe, billing, and OAuth requests while preserving grok-shell versus grok-pager headers (#1038).
- Route project-scoped Vertex Gemini requests at location `eu` through the EU residency endpoint without changing global, partner, or raw-key endpoints (#1039).
- Forward client-requested Claude Code timing and inline-tools betas while keeping unrelated betas blocked (#1040).


# 4.9.4

## Fixes

- fix(claude): use registered manual-code OAuth redirect


# 4.9.3

## Fixes

- fix(models): reconcile current catalogs and paginate Gemini models (#1026)

## Upstream ports

- port(upstream): ec669280 - isolate web search failures from chat (#1029)
- port(upstream): 2fd99eae - read Claude session header fallback (#1028)
- port(omniroute): avoid conversation-creating web probes (#1027)
- port(upstream): #4334 - expose and price Cline free tier (#1025)
- port(upstream): c4690307 - preserve Claude auth token on apply (#1024)
- port(upstream): #4342 - restore cloaked Claude tool names (#1023)
- port(upstream): #4492 - pin model tests to the selected connection (#1033)
- port(omniroute): preserve Poe image-only user turns (#1032)
- port(upstream): #4482 - restore trailing user turn after Claude cleanup (#1031)
- port(upstream): #4481 - preserve Claude cache usage in OpenAI responses (#1030)


# 4.9.2

## Fixes

- fix(tests): untrack an accidental tests/node_modules symlink and ignore symlinked node_modules (#1021)


# 4.9.1

## Fixes

- fix(ci): count every upstream number in combined port subjects (#998)
- fix(firecrawl): send the saved self-hosted connection's key and headers on every request (#997)

## Upstream ports

- port(omniroute): fix provider error and quota edge cases (#1004)
- port(omniroute): keep Claude URL images, Responses tool-output images, v1beta inlineData; strip ~ schema keys (#1003)
- port(omniroute): grok-cli Grok Build reasoning, web_search, schema, namespace fixes (#1002)
- port(omniroute): carry upstream status and retry hint in post-keepalive error frames (#1000)
- port(omniroute): full Anthropic model page and Responses empty-input fix (#999)
- port(upstream): #4294 - stop killing processes that are not ours (#1011)
- port(upstream): #4278 - preserve Pi model settings and resolve missing limits (#1010)
- port(upstream): #4280 - persist provider account reorder atomically (#1014)
- port(upstream): #4330 - build the OAuth redirect_uri from the public base URL (#1013)
- port(upstream): #4305 - clear Codex model locks after a reset credit is redeemed (#1012)
- port(upstream): #4048 - GPT-5.6 Codex/Kiro cannot disable thinking (#1009)
- port(upstream): #4323 - handle Claude container_upload content blocks (#1008)
- port(upstream): #4274 - disambiguate colliding tool call ids in openai to gemini (#1007)
- port(upstream): #4318 - refuse direct requests for models disabled in the dashboard (#1016)
- port(upstream): #4332 - record mid-stream stream failures as errors (#1015)
- port(upstream): #4286 - ignore published example JWT_SECRET values and fail closed (#1006)
- port(upstream): #4289 - treat documented example INITIAL_PASSWORD values like the default password (#1005)
- port(omniroute): create DATA_DIR 0700 and repair perms on existing installs (#1001)

## Maintenance

- chore(claude): present as Claude Code 2.1.282 (#1019)
- ci(website): build the website and Vercel previews only for docs and website changes (#1018)
- test(media): keep media route handler tests off the network (#1017)


# 4.9.0

## Features

- feat(laya): add a local Laya provider that replaces Jev for smart combo routing (#992)
- feat(media): dashboard-managed default routes for media endpoints called without a model (#991)

## Fixes

- fix(auth): send Local Whisper requests to the saved server URL (#993)
- fix(openrouter): list only free models when fetching an OpenRouter connection's models (#990)

## Maintenance

- docs: move dashboard help into the docs site and link the docs from the sidebar (#995)


# 4.8.1

## Fixes

- fix(docker): install cmake in the builder so koffi builds on arm64 (#988)


# 4.8.0

## Features

- feat(models): auto-sync model catalogs from provider APIs (#986)

## Fixes

- fix(providers): stop the Codex refresh serializer from self-deadlocking (#985)
- fix(auth): compare shared secrets in constant time (#976)
- fix(kimi-web): follow Kimi's new web auth flow and add a token copy helper (#961)
- fix(keys): restore missing newKeyAllowedCombos state in Add Key modal (#952)

## Upstream ports

- port(omniroute): compatible-node quota fetch, self-service usage and streaming log export (#984)
- port(omniroute): request-log detail UX and per-request tokens/sec (#983)
- port(omniroute): add GHE Copilot, Amazon Q and Muse Code OAuth providers (#974)
- port(omniroute): stream early-EOF sibling failover and keep request-scoped SSE errors out of cooldowns (#982)
- port(omniroute): operator error rules and egress-bucketed 429 cooldown (#981)
- port(omniroute): add API-key, search and fetch providers from OmniRoute (#980)
- port(upstream): #4256+#4241 - per-key model access rules, windowed limits and usage view (#979)
- port(omniroute): model exposure list, combo member sort and synced-model context override (#978)
- port(omniroute): thinking-model output floor and adaptive reasoning effort (#977)
- port(upstream): #4266 - add GPT-6 Sol and Luna to Codex (#975)
- port(upstream): #4237+#4218+#4176 - harden Qoder signing and add Qoder CN support (#973)
- port(omniroute): ChatGPT Web browser and HTTP transports, chunked session cookies (#972)
- port(upstream): b7446f8 - add the System One (Jev) decision endpoint and dashboard page (#969)
- port(upstream): 253199f - combo presets and bulk select, delete and strategy (#968)
- port(omniroute): forward Codex client version and harden Codex requests (#963)
- port(omniroute): transient 5xx retry, learned 429 caps, cooldown reset and health probes (#971)
- port(omniroute): global concurrency tier, quota-weighted accounts and per-key auto combo gate (#970)
- port(omniroute): add peak-hour protection windows and per-connection RPD/timeout overrides (#967)
- port(upstream): #4245 - Xiaomi MiMo desktop login, account clusters and v2.6 models (#966)
- port(upstream): #4265 - show and redeem free limit resets for Claude Code accounts (#964)
- port(upstream): #4258+#4262 - support Claude Opus 5.5 and spoof Claude CLI 2.1.280 (#962)
- port(omniroute): separate Claude personal and Team accounts, show weekly scoped limits (#960)
- port(upstream): #4185 - cover strict proxy enforcement for both credential paths (#959)
- port(upstream): c933eef - run Cursor's RTK tool-result compression before translation (#958)
- port(upstream): 6c9fe6f - dynamic CLI config for Pi, Crush, ForgeCode, Smelt and CodeWhale (#957)
- port(upstream): #4209 - separate Antigravity weekly and short-window quotas (#956)
- port(upstream): cf663f5 - complete the Hugging Face Inference Providers router migration (#955)
- port(upstream): #4198+#4223 - publish verified multi-platform images, runner apk mirror (#954)
- port(upstream): #4220+#4226 - drop replayed reasoning for Groq/Mistral/Cerebras, glm-5.3-flash effort (#953)
- port(upstream): #4253 - lossless header forwarding for relay proxy pools (#951)

## Maintenance

- docs(providers): add per-provider guides, troubleshooting and quota pages (#965)


# 4.7.0

## Features

- feat(openrouter): discover free models and their capabilities from the live catalog (#948)
- feat(xai): add Grok 4.7 and correct xAI model pricing and capabilities (#947)

## Fixes

- fix(db): let provider accounts be deleted on postgres and surface failed deletes (#949)

## Upstream ports

- port(upstream): #4208 - coerce non-JSON tool call arguments before upstream dispatch (#936)
- port(upstream): #4200 - translate provider-injected tool-call names to declared names (#940)
- port(upstream): #4206 - honour a visible-model allowlist on live-catalog providers (#943)
- port(upstream): #4222 - merge one assistant turn into a single chat message (#933)
- port(upstream): #4224 - match CommandCode reference protocol, buffer tool calls (#942)
- port(upstream): #4193+#4216+#4225+#4228 - per-rate usage cost split and request timing (#937)
- port(upstream): #4230 - add Jev complexity classifier to smart combo routing (#935)
- port(upstream): #4227 - add the OrcaRouter provider with API key and OAuth 2.0 PKCE (#946)
- port(upstream): #4157 - AWS SSO and static-key credentials for Bedrock (#945)
- port(upstream): #4128+#4165+#4188+#4215 - harden the opencode free-tier client fingerprint (#938)
- port(upstream): #4210 - map Claude refusal stop_reason to content_filter (#934)
- port(upstream): #4197 - avoid antigravity breaker on content-triggered 429s (#941)
- port(upstream): #4159 - honor registry validateUrl for non-openai chat formats (#944)
- port(upstream): #4229 - drop Antigravity requestType "agent" to avoid false 429s (#932)
- port(upstream): #4195 - update Docker actions for Node 24 (#939)


# 4.6.3

## Fixes

- fix(db): batch the migration backfills on PostgreSQL. Migrations 020 and 021 wrote one `UPDATE` per row. On SQLite that is microseconds per row, but on PostgreSQL every statement is a round trip through the synchronous worker bridge, and migrations run *before* the server accepts requests — so a real install with 594k `tokenSaverEvents` and 764k `usageHistory` rows was still migrating after ten minutes with no HTTP listener.

  PostgreSQL now gets one `UPDATE ... FROM (VALUES ...)` per 500-row page. SQLite deliberately keeps the simple per-row path, because `UPDATE ... FROM` with column aliases is not dependable across the better-sqlite3 / node:sqlite / sql.js adapters the project falls back through.

  Rehearsed against a restore of a real production database (594,193 token-saver events, 764,579 usage rows): **862s → 244s**, with identical backfilled values (`SUM(rtkBytesSaved) = 4402865753`) before and after the change.

  The migration is transactional, so an interrupted upgrade still rolls back cleanly to the previous schema version.

# 4.6.2

## Fixes

- fix(db): resolve the PostgreSQL sync worker in the packaged build. `resolveWorkerPath` used `fileURLToPath(new URL("./pgSyncWorker.cjs", import.meta.url))`. Webpack replaces `new URL(...)` with a shim object that is not a real `URL`, so `fileURLToPath` threw `The "path" argument must be of type string or an instance of URL. Received an instance of URL`. The PG adapter could not start its worker, `openActiveAdapter` treated the cluster as unusable, and the packaged server silently served the pre-cutover SQLite file while settings still said `postgres`.

  Only the packaged build was affected: unbundled, `new URL(...)` really is a `URL`, so source-level tests and `npm run dev` could not reproduce it. Candidates are now probed against the filesystem, which holds for both shapes.

  Verified by booting the packaged `custom-server.js` against a real PostgreSQL 17 cluster: migrations 001-022 apply and the boot log reads `[DB] Driver: pg | engine: postgres`. On 4.6.0 and 4.6.1 the same boot logged `Driver: better-sqlite3 | engine: postgres` — the silent fallback.

  Anyone on 4.6.0 or 4.6.1 with PostgreSQL should upgrade and check `GET /api/settings/database/engine` for `servingFallback: true`.

# 4.6.1

## Fixes

- fix(db): do not treat PostgreSQL 16/17 as an unusable cluster. `readClusterInfo` issued `SHOW io_method`, which only exists on PostgreSQL 18. On 16/17 that throws, the whole probe returned `null`, and `openActiveAdapter` interpreted that as "cluster unusable" — it recorded `databaseEngineError` and silently served the pre-cutover SQLite file while settings still said `postgres`, so new writes landed in a different database than the one the operator cut over to. Optional capability settings are now probed individually and an unknown parameter degrades to `null`.

  Verified against a real PostgreSQL 17.11 cluster: migrations 020-022 apply, schema version 22, and the boot probe returns a usable cluster with `ioMethod: null`.

  Anyone running 4.6.0 on PostgreSQL below 18 should upgrade before writing, and check `GET /api/settings/database/engine` for `servingFallback: true`.

# 4.6.0

## Breaking

- `GET /api/usage/history` now returns `{ rows, total, limit, offset }` instead of the full usage-stats object, and honours `limit`/`offset` (default 50, max 200). It previously ignored pagination entirely and returned stats. No in-repo consumer existed. (#925)

## Performance

- perf(db): aggregate usage metrics in SQL instead of folding them in JavaScript (#924)
- perf(db): keep every usage page under 2s at 365 days of data (#925)

  Measured on a 365-day dataset (3,467,500 rows per event table): `usage/stats(all)` 13,511ms -> 428ms, `usage/history` 13,512ms -> 54ms, `tokenSaver(all)` 6,274ms -> 36ms on SQLite. On PostgreSQL, `stats(all)`, `chart(all)` and `history` previously failed outright with `PG result too large for sync bridge` and now return in 796ms / 530ms / 124ms.

  The `lastUsed` overlay and the token-saver totals are now served from per-day summary tables maintained on write, read as interior days plus a bounded scan of only the partial boundary days so local-calendar cutoffs and future-dated rows behave exactly as before. Monitoring and the per-connection quota cards use SQL summaries instead of reducing raw history in JS.

- `npm run bench:db` gains `--days`, `--rows-per-day`, `--data-dir`, `--seed-only` and `--budget-ms`, so the 2s budget is enforced rather than asserted.

## Fixes

- fix(db): the PostgreSQL engine can now bootstrap a fresh cluster. Composite primary keys, column `CHECK` bodies, `REFERENCES` targets, partial-index `WHERE` clauses, generated migration SQL and all runtime DML quote camelCase identifiers, which PostgreSQL otherwise folds to lower case. Migrations previously failed at 007. (#924)
- fix(db): widen SQLite `INTEGER` to PostgreSQL `BIGINT` and decode int8/numeric as numbers. A 64-bit token counter overflowed 32-bit `INTEGER`, and `node-postgres` returning int8 as strings made `row.isActive === 1` false, failing every request with `Invalid API key`. (#924)
- fix(db): page the daily rollup read so it cannot exceed the 8 MiB PostgreSQL sync bridge. (#925)
- fix(db): `SCHEMA_VERSION` was not bumped for migration 020. (#925)
- fix(db): `getConnectionGroups` issued one membership query per group. (#924)
- fix(tunnel): stop probing absent tailscale sockets on the event loop. `GET /api/tunnel/status` took ~10.1s on healthy hosts because two `execSync` calls each burned a 5s timeout against a socket path that does not exist on system-managed Tailscale installs, blocking the event loop for every concurrent request. Now 80ms. (#926)

## Notes

- Monitoring health now uses a consistent rolling 7 days for requests, errors and `lastUsed`, instead of mixing a calendar window for requests with a rolling one for errors. The panel is labelled "last 7 days".
- Membership lists from `getConnectionGroups` are now ordered deterministically by `createdAt`, then `connectionId`. The previous order was whatever the query planner returned and already differed between SQLite and PostgreSQL.


# 4.5.0

## Features

- feat(api): make DurinDoor fully manageable via REST API and MCP (#879)

## Fixes

- fix(db): complete SQLite to PostgreSQL cutover and safe rollback (#888)

## Upstream ports

- port(upstream): #4148 - add an internal monitoring page with provider health and activity (#920)
- port(upstream): aa14ef7+eafac37 - normalize Muse Free tool choice and strip prior reasoning items (#919)
- port(upstream): 0c6ab4f - reuse one stable opencode session per identity to stop 429s (#917)
- port(upstream): #4146 - ensure decoy tools on free-tier requests that carry custom tools (#915)
- port(upstream): 93837af+6091ff5 - fix opencode free-tier 403 with canonical session format and cloaking (#907)
- port(upstream): 2b65c49 - route opencode Union Alpha through the Messages API (#922)
- port(upstream): 702b57c - route every opencode-go responses-only model to /responses (#910)
- port(upstream): #4145 - add the ocz alias and missing OpenCode Zen catalog models (#909)
- port(upstream): #4089 - add the ainetcafe (Kimi K3) provider (#902)
- port(upstream): 092c84e+13b468b - retry transient Command Code stream errors and keep images (#918)
- port(upstream): 367fc54+912ed29+3ac100d - widen DeepSeek effort range, vision flags and credit display (#914)
- port(upstream): #4150 - show Ollama free-plan monthly usage and reset time in the quota tracker (#906)
- port(upstream): #4154 - forward reasoning_effort to Qoder upstream models (#900)
- port(upstream): #4078 - add a cache-affinity account strategy that pins a conversation (#904)
- port(upstream): #4144 - add TOTP two-factor authentication for dashboard login (#913)
- port(upstream): #4151 - add a Claude Code auto-permission classifier compat mode (#908)
- port(upstream): 9300121 - report stream aborts after HTTP 200 in-band (#894)
- port(upstream): #4079 - log tool call names for tool-call-only stream turns (#912)
- port(upstream): #4074 - preserve and normalize usage.cost.total on chat completions (#901)
- port(upstream): #4110 - preserve function-tool strict across Claude and Chat routes (#903)
- port(upstream): #4090 - repair missing tool_call_id that makes strict upstreams reject the request (#896)
- port(upstream): c49efdf+82b1bca+f4f06f2 - keep Kiro tool names, tool-result images and thinking display (#898)
- port(upstream): #4143 - stop sending vendor-native thinking fields to OpenAI-compatible resellers (#897)
- port(upstream): #4147 - forward Retry-After and stop retrying terminal billing errors (#899)
- port(upstream): 20a43f5 - stop cooling down an account for a request-scoped 4xx (#895)
- port(upstream): #4073 - exclude inactive connections from the model picker (#916)
- port(upstream): bc3be0c+b3d6e08+f642295 - scope Antigravity thought signatures and sanitize system identity (#911)
- port(upstream): #4135 - route a bare codex-auto-review model id to the Codex provider (#905)

## Maintenance

- docs(readme): rewrite the project README with full feature and provider coverage (#921)
- docs(site): publish the documentation on fumadocs at /docs (#892)


# 4.4.0

## Features

- feat(dashboard): split MCP Gateway instances and keys into separate pages (#873)
- feat(keys): add API key groups with filter and search (#872)
- feat(dashboard): split Endpoint and API Keys into separate pages (#869)
- feat(skills): copy agent instructions with the selected endpoint and API key (#868)
- feat(providers): add a keyless Local Whisper speech-to-text provider (#866)

## Fixes

- fix(translator): downgrade forced tool_choice that Claude thinking models reject (#877)
- fix(dashboard): refuse to save gateway grants that failed to load (#876)
- fix(dashboard): wait for instances before the grants picker reports none (#875)
- fix(dashboard): load gateway instances only when the grants picker opens (#874)
- fix(quota): keep Claude quota visible through a rate-limit cooldown (#867)
- fix(endpoint): show the complete endpoint URL instead of a clipped fragment (#865)
- fix(quota): arm credential refresh timeout when the rotation lane is acquired (#864)
- fix(website): show the demo password on the login page (#861)

## Upstream ports

- port(upstream): #4041 - add a local AI Credits cutoff for GitHub Copilot (#891)
- port(upstream): #4087 - isolate video poll cooldowns and pin polls to their account (#890)
- port(upstream): #4068 - correct Grok 4.5/4.6 and Claude Opus 4 token costs (#889)
- port(upstream): #4027 - clear credential fields when an auth modal closes (#887)
- port(upstream): #3960 - add the Token Market provider (#886)
- port(upstream): #4029 - store Claude account email and real plan on OAuth connect (#885)
- port(upstream): #3967 - add Cline free-tier models and API-key auth (#884)
- port(upstream): #4056 - skip style-prompt injection on media-carrying requests (#883)
- port(upstream): #3997 - refresh credentials whose expiresAt is a numeric epoch string (#882)
- port(upstream): a7047a0 - single-source the Codex CLI version header (#881)
- port(upstream): f6e7cab - stop workos:-prefixing ClinePass API keys (#880)
- port(upstream): 628ff1ea - bound the dashboard session cookie lifetime (#863)
- port(upstream): #3947 - keep Anthropic-only tool types for DeepSeek (#862)

## Maintenance

- docs(changelog): correct when a forced tool_choice survives the thinking guard (#878)
- test(pxpipe): assert the package's result shape, not just its export (#871)
- chore(deps): update runtime and tooling packages (#870)


# Unreleased

## Features

- feat(website): publish the documentation at `/docs` on the public site. The website renders the repo-root `docs/` folder with Fumadocs, so the Markdown next to the code is still the source and GitHub still shows it. The docs pages use the dashboard's tokens, fonts, and sidebar styling, and the project icon. Search is served from `/docs-search` instead of `/api/search` because the demo patches `fetch` for every `/api/*` URL once a visitor opens it. The homepage links to the docs from the header, the quick start, the footer, and each feature card, in all six locales. Its copy was cut down: the comparison table is gone, repeated claims were merged, and it now names the three inbound request formats, the OAuth providers, Codex reset credits, realtime, the proxy timeline, and the MCP gateway. The homepage header stays on one row at every width: the language switcher is a globe with a two-letter code, the actions share one height, and the links fold into a menu below 1100px. The docs landing page has a hero with search, start-here cards, and a section grid; the sidebar carries section icons, and pages get breadcrumbs, an edit link, and previous and next cards.
- feat(providers): add a Local Whisper speech-to-text provider for a self-hosted OpenAI-compatible transcription server (faster-whisper-server, speaches, an OpenVINO/FastAPI wrapper, …). The server needs no key, so the provider is keyless; its host is the operator's, so the base URL is stored per connection and resolved at request time rather than fixed in the registry, matching `ollama-local`. Only the origin of the saved URL is honored — a stored path, query or fragment is discarded so it cannot redirect transcription audio — and the request goes through the standard outbound URL guard, which keeps loopback and LAN reachable while refusing cloud-metadata and link-local targets.
- feat(dashboard): split API-key CRUD into `/dashboard/keys`, leaving endpoint URLs and remote-access controls on `/dashboard/endpoint`. The `Require API key` toggle remains beside tunnel controls because it gates tunnel activation, and tunnel security warnings keep an in-page link to that setting.
- feat(skills): copy a ready-to-paste agent instruction that carries the endpoint and API key, not just the skill URL. The page previously copied only a raw GitHub link, so the agent still had to be told where DurinDoor lives and how to authenticate. An endpoint selector lists the local URL plus any enabled tunnel or Tailscale transport — disabled transports are omitted so a copied snippet cannot point somewhere unreachable — and a key selector lists active keys by their masked label. The credential itself is fetched from the dedicated reveal route at the moment of the copy and written straight to the clipboard, never held in page state or rendered, so it cannot leak into a screenshot or a shared screen.
- feat(keys): group API keys, then filter and search the list. Groups are organizational labels created on the API Keys page; a key can belong to several (a CI key that is also a staging key), and selecting multiple groups in the filter shows keys in ANY of them. Search matches the key name only — group membership is what the filter is for. Groups carry no authority: access stays governed by the key's policy, allowed combos, and provider-account scope, and deleting a group removes the label and its membership rows while every key survives. A key's assignment is written inside the same transaction as its other edits, so a rejected or failed update never leaves the key changed with its groups stale.
- feat(dashboard): split the MCP Gateway into an Instances page and a Gateway Keys page (`/dashboard/mcp-gateway/keys`). Registering upstream servers and minting harness keys run on different schedules — instances are configured once and tested repeatedly, keys are minted per harness and revoked independently — but they shared one page and one loader, so every key action refetched the instance list and revoking a key meant scrolling past instance configuration. Each page now loads only what it renders, with one deliberate exception: the keys page still fetches instances because a key's grants name them, and the grants picker would otherwise be empty. The sidebar entry becomes a collapsible MCP Gateway group with Instances and Keys children, and each page links to the other.
- feat(api): make every management surface reachable with the application API key, so a client or agent can configure DurinDoor the way the dashboard does. The management REST routes (`/api/providers`, `/api/keys`, `/api/combos`, `/api/usage`, `/api/settings`, `/api/models`, MCP gateway CRUD and its OAuth connect flow, …) previously accepted only a dashboard JWT, the CLI token, or a loopback caller with login disabled, so a remote script had no credential that worked. They now accept `Authorization: Bearer <durindoor-key>` as well. Raw secret reveal (`/api/keys/{id}/reveal` and the gateway equivalent) is deliberately excluded so a leaked inference key cannot dump every other credential, and `/api/shutdown`, the database export/import routes, version updates, OAuth auto-import, and the local-only process routes stay session/CLI-only. The gateway's three protocol surfaces keep gateway-key auth, while its `client-metadata` and `callback` leaves stay off the management gate because neither carries a DurinDoor credential. Auth-critical settings keys are still stripped from an API-key-authenticated `PATCH /api/settings`, because that check demands a JWT or CLI token.
- feat(mcp): expand the control MCP server from 7 tools to 17, so an agent can manage combos, quotas, keys and settings — not just read providers and toggle connections. New tools: `list_combos`, `get_combo`, `create_combo`, `update_combo`, `delete_combo`, `quota_snapshots` (provider-reported remaining allowance), `refresh_quota` (force a live re-read for one connection), `list_api_keys` (management view with usage totals; the raw secret is stripped), `get_settings`, and `update_settings`. `model_list` takes an optional `kinds` filter so image, tts, embedding, stt, imageToText, rerank and video catalogs are reachable, defaulting to `llm` as before. `update_settings` always strips secrets, the connection-scoped auto-ping keys, and every auth-critical key, and rejects a patch left with nothing to write rather than silently succeeding. Combo validation moved into one shared module, so the REST routes and the MCP tools apply the same name rules, capability normalization, connection allowlist limits, and rotation invalidation. Control-endpoint auth gains the same local semantic the LLM endpoints use: when `requireApiKey` is off, a loopback caller may omit the credential; a remote caller always authenticates.

## Fixes

- fix(db): make the opt-in PostgreSQL cutover actually complete. Rollback now uses `currentDataFile()` / `currentBackupsDir()` instead of a literal `~/.9router` (which `path.join` does not expand). Cutover checkpoints WAL, refuses to flip if the snapshot copy fails, freezes live writes while the lock is held, quotes camelCase identifiers, TRUNCATEs before mirror, asserts `COUNT(*)`, copies `_meta` except `schemaVersion`, and writes `databaseEngine` on both engines. The PG adapter rewrites SQLite DML (`INSERT OR IGNORE`, `datetime('now')`, `COLLATE NOCASE`), treats PG as transactional for quota locks, strips `postgresUrl` from settings GET/PATCH/export, and keeps get/run/all synchronous via a worker so existing repos keep working. SQLite 018 and PG 018 now share the `api-key-groups` name; the cutover log is PG 019. Rollback requires `force: true` after a cutover because PG-era writes are not copied back.
- fix(translator): stop sending Claude a forced `tool_choice` that thinking models reject. Anthropic refuses `tool_choice` of type `any` or `tool` whenever thinking is active — a forced choice prefills the assistant turn, which cannot coexist with the thinking/tool-use response format — so agentic clients got `tool_choice: type "tool" and "any" are not supported for this model` instead of a reply. Fable 5.1 could never succeed: it cannot disable thinking, and an OpenAI-format client sending `tool_choice: "required"` is translated to exactly the shape Anthropic refuses, so every forced-tool request was a hard 400. Forced choices are now downgraded to `auto` whenever the request asks for thinking or the model always thinks, preserving `disable_parallel_tool_use` so a caller that wanted a single tool call still gets one. A forced choice survives only when thinking is genuinely off — the model can disable it *and* the request did not ask for it. The same guard previously existed only inside the GitHub Copilot executor, protecting one route while every other Claude-format provider still emitted the rejected body; it now lives in the translator and covers both the native and translated paths.
- fix(dashboard): stop the MCP Gateway grants picker treating a failed load as an empty one. Both the instance list and the key's current grants can fail to load, and each failure left an empty list that rendered as "No instances exist yet" or as a key granting nothing — with saving still enabled. Saving from either state would have written an empty grant list and revoked every instance the key could reach. Each failure now says so distinctly, an instances failure offers a retry, and saving is refused until both loads succeed.
- fix(dashboard): stop the MCP Gateway grants picker claiming no instances exist while they are still loading. Instances are fetched when the picker opens, so they race the picker's own grants request; the picker treated only its grants fetch as a load, so a fast grants response rendered "No instances exist yet" over a list that was merely in flight — telling the operator to create something that already exists. The picker now waits for both, and saving stays disabled until they settle so a save cannot commit grants chosen against a list that had not loaded.
- fix(dashboard): stop the MCP Gateway keys page reporting an instances outage it does not depend on. The page loaded instances on mount to populate the grants picker, so an instances endpoint failure raised an error toast even though the key list had loaded fine — and revoking a key is exactly when an unrelated error is most unwelcome. Instances are now fetched when the grants modal opens, which is the only moment they are needed.
- fix(website): the demo login page now shows the accepted demo password in a persistent notice above the form, with a copy button. It was previously only legible in small text inside the dismissible demo banner, so visitors could not tell how to sign in.
- fix(endpoint): show the complete API endpoint URL instead of a clipped fragment. Local, Cloudflare tunnel, Tailscale and the "All Cloudflare endpoints" rows rendered their URL inside a fixed-width readonly `<input>`, so anything past the field width scrolled out of view with no affordance: `http://localhost:11434/v1` read as `http://localhost:1143` and a tunnel hostname as `https://tim-rpg-phili`. The value was always complete and copyable, but unreadable. Every endpoint row now renders the URL as selectable wrapping text, so the whole URL stays visible down to narrow viewports.
- fix(quota): keep showing Claude quota during a rate-limit cooldown instead of blanking the card. Two gaps combined to hide the numbers. The in-process cache dropped an entry after 30 minutes while the 429 cooldown escalates to 2 hours, so the stale-fallback had nothing left to return; entries are now retained for 3 hours and every fallback path (cooldown, live 429, upstream 5xx) reads the retained entry rather than the serve-fresh one. Separately, a server restart empties that cache entirely, so a dashboard opened mid-cooldown received a message-only response even though the browser still held the last-known rows; those saved rows are now substituted for the same connection only, and only when the fresh response has none. Stale rows render with a visible reason so cached numbers are never mistaken for live ones.
- fix(quota): stop charging OAuth rotation-lane queue time against the credential-refresh budget. Providers sharing one rotation group (Codex and `openai` share an Auth0 client_id; Claude shares `anthropic-oauth`) serialize their refreshes to avoid refresh_token family revocation, but the 15s caller budget armed at call time, so it counted the wait for the lane. With three Codex accounts the third exhausted its budget while still queued and the Quota Tracker reported "Credential refresh failed: Provider credential refresh timed out" without a request ever being sent. The budget now arms when the lane is acquired; callers joining an in-flight refresh inherit that clock. A genuinely slow refresh still times out.

## Maintenance

- docs(site): rewrite every documentation page as MDX from the current code. Ten sections: getting started, providers, integrations, guides, features, deployment, operations, reference, contributing, plus FAQ and troubleshooting. The API reference lists all 39 `/v1` routes, the environment reference lists every variable the code reads, and the provider catalog is generated from the registry with `npm run gen:provider-catalog`. The management REST surface has its own reference page covering every `/api/*` route and the credentials each accepts, the MCP control server has a page listing every tool with client setup for Claude Code and Cursor, and a guide walks through automating DurinDoor with an API key. `npm run check:docs` now validates the MDX tree: every page must be listed in its folder's `meta.json`, carry `title` and `description`, avoid em dashes and emoji outside code, and use `./` or `../` for page links, since Fumadocs resolves nothing else. `scripts/docs-fact-diff.mjs` and `scripts/docs-claims-check.mjs` back the review process. CI builds the website and runs these checks on every pull request, and `cd website && npm run test:docs` crawls every docs route, exercises search after visiting the demo, and runs accessibility checks.
- chore(repo): remove files nothing referenced (`unused`, `captain-definition`, `start.sh`, `scripts/build-app.js`, `scripts/test-kimchi-ua.mjs`), the `plans/` directory, the port-campaign ledgers, the UI-migration playbooks, and the research notes under `docs/development/`. `AGENTS.md` is now a 53-line contributor contract. `CLAUDE.md` states the production port as 20128 and the data directory as `DATA_DIR` with a `~/.9router` default. The root `README.md` is a short front door that links into the site, and `DOCKER.md` moved to `docs/deployment/docker.mdx`.
- chore(deps): update runtime packages `@aws-sdk/client-bedrock-runtime` 3.1084→3.1132, `@xyflow/react` 12.11.2→12.11.6, `confbox` 0.2.4→0.3.1, `jose` 6.2.3→6.2.12, `marked` 18.0.6→18.0.13, `material-symbols` 0.45.7→0.47.3, `open` 11.0.0→11.0.4, `pxpipe-proxy` 0.9.0→0.13.2, `socks-proxy-agent` 8.0.5→10.1.0, `undici` 7.29.0→7.29.1, and `uuid` 13.0.2→14.0.2; update tooling `@oxlint/plugins`/`oxlint` 1.78.0→1.83.0, Storybook 10.5.10→10.6.0, esbuild 0.25.0→0.25.12, lint-staged 15.5.2→16.4.0, and postcss 8.5.23→8.5.28. The existing `pxpipe-proxy` `transformAnthropicMessages` API remains compatible. Defer Next.js/React updates beyond patch level and their coupled `eslint-config-next`/`react-is` versions; Monaco Editor 0.56, esbuild 0.28, ESLint 10, Vite 8, and plugin-react 6 require dedicated migrations; happy-dom 20.14 caused DOM overlay regressions in the full suite.

## Upstream ports

- port(upstream): 628ff1ea - bound the dashboard session cookie lifetime. The `auth_token` cookie carried no `Max-Age`, so browsers kept it as a session cookie for the whole browser lifetime and replayed a long-expired token on every request. Cookie `maxAge` and the JWT `exp` claim now share one `SESSION_MAX_AGE_SEC` (24h) source of truth.
- port(upstream): #3947 - keep Anthropic-only tool types for DeepSeek. DeepSeek's Anthropic-compatible endpoint accepts only the built-in `web_search_*` tools and answered HTTP 400 "unknown variant custom" for client-defined ones, while the generic filter also discarded the `web_search_*` tools it does accept. A provider can now declare `transport.quirks.claudeSupportedToolTypes` to whitelist the tool `type` values its upstream honours; whitelisted tools keep their `type`, everything else is dropped as before.
- port(upstream): f6e7cabe - stop sending ClinePass API keys as `workos:` bearer tokens, and refresh ClinePass on the proactive path. Every Cline credential was prefixed with `workos:`, which is correct only for Cline OAuth access tokens (WorkOS JWTs); a ClinePass API key (`clp_…`) is opaque and accepted verbatim, so the prefixed value came back as HTTP 401 "re-authenticate your Cline account". Only JWT-shaped tokens are prefixed now, and an existing prefix is never doubled. Separately, `cline`/`clinepass` had no entry in the proactive `REFRESH_HANDLERS` map, so scheduled refreshes fell through to the generic form-encoded OAuth grant that `api.cline.bot` rejects and expired tokens were never rotated; both providers now use the Cline JSON grant (`{ refreshToken, grantType, clientType }`) that the reactive executor path already spoke. ClinePass also lists `apikey` before `oauth`, because the OAuth extension flow does not mint tokens its consumer endpoint accepts.
- port(upstream): a7047a07 - restore the Codex `Version` header and single-source the CLI version. The identity the Codex backend sees was hardcoded in five places — the registry transport `User-Agent`, its `usage.clientVersion`, the image handler's `Version` and `User-Agent`, the usage and quota header builders, and the connection-test headers — all pinned to a CLI version (0.136.0) that OpenAI had long superseded. Every site now derives from one `cliVersion` on the codex registry transport, exported as `CODEX_CLI_VERSION` / `CODEX_CLI_USER_AGENT`, and the advertised version moves to 0.154.0.
- port(upstream): #3997 - keep refreshing connections whose `expiresAt` is a numeric epoch string. `parseTimeMs` accepted numbers and date-like strings, but `new Date("1789012345678")` is an Invalid Date, so a numeric epoch stored as text resolved to no expiry at all — `shouldRefreshCredentials` then returned false and the connection sat on an expired access token until it was re-authorized by hand. Both OAuth bulk-import routes persist the user-supplied `expires_at`/`expiresAt` verbatim, so the shape reaches the database. Numeric text is now converted numerically before the `Date` fallback, and `normalizeExpiresAt` routes through the same parser so an affected connection self-heals to ISO form on its next refresh.
- port(upstream): #4056 - stop injecting behavioral style prompts into requests that carry media. The caveman and ponytail token-saver prompts measurably degrade multimodal grounding on susceptible models — the model answers about an image it was told to be terse about — and a wrong answer is never worth the saved tokens. A new `hasMediaBlocks` scans the serialized request body for media markers in any wire format, including Kiro's `conversationState` envelope and images nested inside `tool_result` content, and both injectors now skip when it matches. Matching is anchored on `"type": "<media>"`, so a tool schema that merely names an `image` property does not disable the saver for ordinary text traffic.
- port(upstream): #3967 - add the Cline free-tier models and API-key auth. `cline` now accepts an API key as well as OAuth, matching its `clinepass` sibling, and lists the free tier (Muse Spark 1.3, DeepSeek V4 Flash, Solar Pro 4, LongCat 2.0, Laguna S 2.1) — usage-billed at $0 with a separate daily per-model allowance. Solar Pro 4 needs its own capability pattern ahead of the OpenAI o-series block: "solar-pro4" contains "o4", so the `*o4*` catch-all would otherwise advertise a text-only model as vision-capable with a 100K output ceiling. The pattern is scoped to `solar-pro4` so the existing provider-scoped `upstage.solar-pro3` override keeps carrying its own evidence.
- port(upstream): #4029 - store the Claude account email and real plan on OAuth connect. The quota card hardcoded the plan as "Claude Code" for every connection, so a Max 20x account and a Pro account were indistinguishable, and a Claude connection showed no email while Codex and Cursor ones did. The OAuth exchange now reads the account profile the existing `user:profile` scope already authorizes, and `claudePlanName` derives the display plan from `rate_limit_tier`, falling back to organization type and the account flags; a connection with no profile data still reads "Claude Code" exactly as before. Existing connections are backfilled in the background — that call is network-bound, so unlike the local codex/cursor backfills it never blocks the connection listing. The account email and display name join the fields the connection sanitizer already exposes; the org and account identifiers live under `providerSpecificData`, which the sanitizer never sends to the client.
- port(upstream): #3960 - add the Token Market provider. An OpenAI-compatible gateway with smart routing, registered as an API-key provider under the `tokenmarket` id and `tm` alias, with a five-model seed catalog and `passthroughModels` so ids added upstream stay usable without a registry change. Its thinking control is a provider-agnostic boolean rather than portable effort levels, so a new `tokenmarket` thinking format sets `extra_body.enable_thinking` and merges into any existing `extra_body` so routing controls such as provider sort preferences survive. Model discovery uses this fork's registry-level `modelsFetcher` convention rather than a hardcoded route entry.
- port(upstream): #4027 - clear credential fields when an auth modal closes. The Cursor and Kiro auth modals kept their token, API-key and CLI-proxy-JSON fields in component state with no reset, so cancelling left the secret populated and it was still rendered in the form the next time the modal was opened — visible to anyone who reopens it, and carried into an unrelated connection attempt. Both now clear on close, following the `isOpen`-transition pattern the provider Add-API-key modal already uses. That modal and the compatible-provider modal were already fixed here (#6499) and are unchanged.
- port(upstream): #4068 - correct Grok 4.5/4.6 and Claude Opus 4 token costs. Grok 4.5/4.6 fell through to the generic `grok-*` fallback ($0.50/$2.00) instead of their published $2.00/$6.00 rates, and had no long-context tier at all, so any request at or beyond xAI's 200k threshold was billed at roughly a quarter of its real cost. `claude-opus-4-20250514` carried `output: 25.00` against `reasoning: 112.50` — Anthropic lists Opus 4 at $15/$75, so output had been edited down without its reasoning rate following, leaving the row billing reasoning at 4.5x its own output. `calculateCostFromTokens` gains `longContextInclusive` because xAI applies the long-context tier to requests that *reach* the threshold, not only those exceeding it. Upstream's reasoning-token change was deliberately not taken: it removes the dedicated `reasoning` rate and bills reasoning at the plain output rate, while this fork already prices reasoning correctly as a subset of completion.
- port(upstream): #4087 - isolate video poll cooldowns and keep polls on their pinned account. Polls carry no model, and a model-less scope resolves to the account-wide lock, so one failing video poll cooled down chat and every other modality on that account. Poll health is now tracked under `videopoll:<provider>`, following the existing `webfetch:<provider>` precedent. Selection also gains `strictConnectionId`: a video job exists only on the account that created it, so when that account is missing, deactivated, or cooling down the poll now fails instead of silently retrying against a different account that cannot have the job and would be billed for it. The 404-must-not-mark-the-account half of the upstream patch was already fixed here by `shouldMarkAccountUnavailable`.
- port(upstream): #4041 - add a local AI Credits cutoff for GitHub Copilot connections. GitHub bills premium interactions as credits and does not stop at a user-defined ceiling, so a runaway client could spend real money with nothing in the router to stop it. A Copilot connection can now carry an `aiCreditLimit`; when GitHub-reported credit usage reaches it, requests on that connection are refused locally. The check runs at the top of `GithubExecutor.execute`, so the Anthropic shim, `/responses` and `/chat/completions` routes are all gated identically, and usage is cached briefly so a burst costs one upstream call. It fails closed: an unfetchable, unparseable or malformed reading blocks rather than silently behaving like no limit. The UI states plainly that cached readings, GitHub reporting lag and in-flight requests can overshoot the cutoff, so it is not a guaranteed spending ceiling. Upstream's unrelated quota-parsing rewrite was not taken; only `credits_used` is surfaced, since that is the one field the cutoff depends on.

# 4.3.0

## Features

- feat(website): public site with localized homepage and mocked dashboard demo


# Unreleased

## Features

- feat(website): public site on Vercel with an animated homepage and a mocked demo of the real dashboard. The homepage ships complete English, Portuguese, Spanish, German, Japanese and Chinese catalogs behind the shared `locale` cookie, with document language, title and social metadata resolved server-side. The demo seeds several accounts per provider, each with its own identity, state and provider-shaped quota; reset-credit redemption clears only that account's windows and survives a reload. (#859)

# 4.2.1

## Upstream ports

- port(upstream): 8a81085 - cap Claude cache markers and preserve object content
- port(upstream): 781c18d - sanitize unsupported Codex Unicode schema patterns
- port(upstream): #3847 - parse provider reported Fable weekly limits
- port(upstream): #3830 - clear stale routing locks after successful activation
- port(upstream): #3892 - free-tier and exhausted-model reconciliation for Antigravity
- port(upstream): #3905 - scope Claude tool type defaulting to gateways


# 4.2.0

## Features

- feat(ui): restructure sidebar IA and redesign login with Doors of Durin shader (#839)

## Fixes

- fix(ui): flatten remaining frames, restyle login, normalize control heights (#838)

## Upstream ports

- port(upstream): #3847 - Claude Fable quota rows now reflect provider-reported `weekly_scoped` windows from `limits[]`; accounts without that window no longer show synthetic 100% capacity, while legitimate legacy weekly windows remain visible.
- port(upstream): #3885 - drop rejected Claude diagnostics field
- port(upstream): #3862 - reject SQLite corruption before migration
- port(upstream): #3823 - preserve long CodeBuddy system prompts
- port(upstream): #3830 - successful explicit connection validation and OAuth re-login clear stale model locks, backoff, rate-limit, and failure state immediately while preserving supplied soft warnings and encrypted credentials.
- sync(upstream): fold zai-search into the glm provider for web search
- port(upstream): #3714 - close SSRF guard bypasses in ssrfGuard.js
- sync(upstream): Claude cache re-anchoring preserves system/tool precedence while enforcing Anthropic's four-marker request budget; single-object text and tool content survives passthrough and registered translation. (upstream `8a81085a7`)
- sync(upstream): Codex strips unsupported Unicode-property regex constraints from tool schemas without mutating caller schemas. (upstream `781c18d83746a9b3a9dd7d401ca0ed2c6db1ce69`)

# 4.1.0

## Features

- feat(db): opt-in PostgreSQL engine with a safe SQLite→PG cutover. The default is unchanged (SQLite). A new **Settings → Database** page flips the runtime to a remote PG cluster (PG 16-19) through a strict-order cutover (test → migrate → mirror → snapshot → flip → record) with rollback to the most recent snapshot. Operator runbook in `docs/operations/postgres.md`. (#831)
- feat(quota): Quota Tracker groups connections by provider — 3 Codex or 2 Claude accounts now render one card with a section per account, plus a per-provider "Merged" toggle (persisted) that aggregates quotas honestly: absolute sums when both sides report totals, "min across N accounts" otherwise. The nested card-in-a-card quota panel is gone. (#832)
- feat(cli-tools): Copilot setup now points at the VS Code extension guide instead of the MITM flow, and CLI tools support saving and managing custom API key presets. (#824, #827)
- feat(antigravity,gemini): Gemini 3.8 Flash support with the IDE fingerprint bumped to 2.11.0. (#818)
- feat(codex): GPT-5.6 Sol, Terra, and Luna image aliases. (#815)

## Fixes

- fix(quota): Claude quota polling slowed end to end — dashboard polls every 30 minutes (was 10), the server cache TTL matches (was 5 minutes), and 429 cooldowns escalate per consecutive strike (15m → 30m → 1h → 2h cap) with forced refreshes covered. Rate-limited Claude cards now serve the cached quota with a stale marker instead of an error. (#835)
- fix(pxpipe): stats timeline buckets by UTC day; events no longer vanish from the timeline when local and UTC dates differ. (#833)
- style(ui): nested card-in-card frames flattened across the dashboard (usage tables, request details, modals, combo reports); Durin DS documents the "no nested frames" rule. (#834)
- port(upstream): #3813 - Google anti-abuse rate limits on multi-account Antigravity refresh are prevented with spaced, jittered credential refreshes. (#814)
- port(upstream): #3797 - anthropic-compatible nodes fronting Anthropic receive the Claude beta flags so `context_management` blocks are no longer rejected with HTTP 400. (#812)
- port(upstream): #3792 - adaptive Claude requests without an explicit effort normalize to `output_config.effort: "high"` instead of forwarding the rejected literal `auto`. (#811)

## Upstream ports

- port(upstream): #3885 - Claude model requests drop rejected top-level `diagnostics` telemetry while preserving nested tool schemas and other model families.
- port(upstream): #3862 - reject SQLite corruption before migration writes.
- sync(upstream): GLM Coding Plan connections now provide web search through the bundled Z.AI MCP endpoint using the existing API key. (upstream `5a86f6a8d` + `9dbdca0e5`)
- port(upstream): #3820 + #3800 + #3791 - OpenCode Go: muse-spark-1.2 with Responses tool-call fixes, a stable opaque `x-opencode-session` header (caller-supplied headers are never honored), and quota tracking. (#819, #825, #828)
- port(upstream): #3823 - CodeBuddy preserves legitimate long system prompts; `CODEBUDDY_SYSTEM_PROMPT_MAX_LEN` is retired, while identity-matching replacement remains.
- sync(upstream): persist and replay Gemini `thoughtSignature` scoped by session namespace, preventing multi-turn tool-call INVALID_ARGUMENT errors. (#821)
- sync(upstream): Quota Tracker additions — Claude Fable weekly window normalization and Antigravity Gemini/Claude quota family grouping (also covering `agy` CLI connections). (#826, #829)
- sync(upstream): qoder catalog refresh with capability mapping and image pass-through; codebuddy-cn catalog aligned with the server config; tokenrouter seed streamlined to flagship models with missing provider icons added. (#817, #820, #816)
- port(upstream): #3801 - dashboard footer mode label detects local vs remote by hostname (including bracketed IPv6 loopback). (#823)
- sync(upstream): gemini schema sanitizer converts `prefixItems` and ensures array `items`; kiro payloads drop the redundant top-level `systemPrompt`; connection lists scroll with a 500px max height and keyboard-focusable regions; background token-refresh logs are quieter. (#810, #809, #822, #813)

## Maintenance

- ci: automated release pipeline — a "Release Prepare" dispatch derives the next version from Conventional Commits, cuts a release branch with the changelog draft and opens the bump PR; merging it triggers the tag + GitHub Release, which publishes the CLI to npm. Process documented in `docs/development/release-process.md`. (#830)


# 4.0.0

- feat(db): opt-in PostgreSQL engine with a safe SQLite→PG cutover. The default is unchanged (SQLite). New `Settings > Database` page (URL: `/dashboard/settings/database`) with an engine toggle, a per-feature capability matrix, a "Test connection" button, a "Cut over to Postgres" action behind a confirmation dialog, and a "Switch back to SQLite" rollback action. Five new management API routes under `/api/settings/database/{engine,test,cutover,rollback,log}`, all behind the existing `requireDatabaseDualAuth` (JWT/CLI + dashboard password). The PG adapter (`src/lib/db/adapters/pgAdapter.js`) implements the same `run/get/all/exec/transaction/close/flush` interface as the four SQLite adapters, with `?` → `$N` placeholder rewriting, `INSERT ... RETURNING id` for `BIGSERIAL` tables, and savepoint-nested transactions. The parallel PG migration set (`src/lib/db/migrations/postgres/00N-*.js`) is generated from the existing 17 SQLite migrations by `scripts/migrate-sqlite-ddl-to-pg.mjs` and gated by `npm run check:postgres-migrations`. The cutover pipeline (`src/lib/db/cutover.js`) runs the strict-order `test → migrate → mirror → snapshot → flip → record` with an in-process `CutoverLock` and per-table row-count verification. The PG secret is held inside the canonical `settings` row at `settings.postgresUrl` (encrypted blob) so a fresh install never needs an env var; the dashboard "Test connection" button with `persist: true` writes the URL there. The env var `DURINDOOR_PG_URL` is honoured as an override when set. The legacy `DATA_DIR/durindoor-secrets.json` file is a read-only fallback for pre-v2 installs. The boot-time wrapper (`src/lib/db/postgresFallback.js`) falls back to SQLite on any PG failure and records the error in the `databaseEngineError` setting. The capability gate (`src/lib/db/postgresCapabilityGate.js`) reads the cluster's `server_version_num` and the per-feature GUCs at boot and computes the effective enabled-state of every entry in `databasePgFeatures`. The `databasePgVersion` setting (one of `16`, `17`, `18`) is a cap on which features the runtime exercises; the per-feature map lets the operator opt out of any individual feature independently of the cap. PG 19-only features are wired up as toggles that default to off. The `requestDetails` table is skipped by default from the mirror (opt in via `includeRequestDetails: true` on the cutover request). See `docs/operations/postgres.md` for the operator runbook and `docs/development/postgres.md` for the developer guide.
- feat(ui): the Durin DS dashboard is now the only dashboard. The pre-rewrite copy under `src/legacy/`, its `/legacy-ui` route wrappers, the `durindoor-ui-version` cookie and the **Dashboard version** switch are removed; `/dashboard/*` is served directly after the auth checks in `src/dashboardGuard.js`.
- feat(settings): automatic cleanup of old local data. **Settings -> Observability -> Auto-clean old data** enables an hourly sweep that deletes usage history and daily rollups, token-saver events, request details, proxy-timeline traces and provider quota snapshots older than a chosen window (7, 15, 30, 60, 90 days or a custom 1-3650). **Clean now** runs the same sweep on demand; the last run is shown in place. New settings `dataRetentionEnabled` / `dataRetentionDays`, endpoint `GET/POST /api/data-retention` (POST requires a dashboard session or CLI token).
- fix(dashboard): dev mode no longer loops with `ERR_TOO_MANY_REDIRECTS` after login (the removed legacy rewrite re-triggered the proxy on the rewritten path).
- fix(ui): every dashboard page now carries a title and description in the top bar (Provider Health, Playground, MCP Gateway, Auto-configure, MCP Help, API Docs, Headroom, PXPIPE were rendering an empty bar).
- fix(ui): Quota Tracker toolbar aligns with the page content instead of being pushed to the right, the loading card spans the full grid width, and the custom page-size input only appears when "Custom" is selected instead of duplicating the page-size select.

# 3.20.1

- fix(headroom): dev mode no longer 500s on every page. `src/proxy.js` (the Next 16 middleware convention) keeps an edge-server entry alive, so Next bundles `src/instrumentation.js` for the edge runtime too, and webpack follows every `await import(...)` it can parse regardless of runtime `if` guards. The Headroom autostart from d9c5594e therefore pulled `settingsRepo → db/driver → provider registry → os/fs/child_process/node:*/bun:sqlite` into the edge bundle, failing every compile with `Module not found` / `UnhandledSchemeError`. All Node-only boot work (process-title rename + Headroom proxy autostart) now lives in `src/instrumentation.node.js`, reached through a dynamic import inside `if (process.env.NEXT_RUNTIME === "nodejs")`; `NEXT_RUNTIME` is a compile-time literal per bundle, so the edge compiler constant-folds the branch away. Runtime behavior in the nodejs runtime is unchanged (autostart stays fail-open and non-blocking); regression tests pin the edge no-op and keep `instrumentation.js` free of unguarded imports.

# 3.20.0

- feat(ui): the dashboard is rebuilt on the Durin DS design system, behind a switchable preview. The previous dashboard remains the default; **Profile -> Local Mode -> Dashboard version** switches between `Old UI` and `New UI`, and both interfaces carry the switch so either choice can be reversed. The preference is per browser, stored in a `durindoor-ui-version` cookie read after the dashboard auth checks, so it cannot reach a page a reader could not already open. See `docs/development/dashboard-version-preview.md` for how to make the redesign the default and how to retire the preview.
- test(gate): bound the Vitest worker pool to 4 in `tests/vitest.config.js`. The default of `cpus-1` (15 on a 16-core host) let `quota-reservation-concurrency`'s 100 SQLite writer threads race other suites' `better-sqlite3` adapters, producing hook timeouts and literal `database is locked` errors that named a *different* set of "regressions" on every run of a byte-identical tree. Bounding workers made three consecutive full-suite runs pass with zero failures.
- fix(playground): stop emitting browser console errors for model discovery that cannot succeed. `/api/providers` now reports `canDiscoverModels`, computed from the same credential and resolver contracts the models route enforces, and the Playground skips the request instead of provoking a 401 (connection without a credential) or 400 (provider with no listing endpoint). Error handling for genuine failures is unchanged; no console output is suppressed.
- fix(a11y): dashboard accessibility repairs across 49 files - scrollable `pre`/log/list regions are keyboard focusable with accessible names, icon-only controls (priority arrows, model test/copy/edit/delete, availability refresh, combo judge and drag handles) carry real labels, and `aria-label` on non-semantic spans is either given a valid role or removed.
- test(e2e): grant clipboard permissions to the Storybook evidence context for Chromium only, so stories exercising `navigator.clipboard.writeText` no longer fail with `NotAllowedError` from an environment gap rather than a product defect.
- test(e2e): retain axe node target selectors and persist a `failures/<story>-failure.json` diagnostic before rethrowing, so failing evidence cases are diagnosable. Passing-case artifact bytes are unchanged, preserving their verified sha256.
- port(upstream): #3765 - guard ensureToolCallIds against malformed entries; non-object messages, tool calls, and content blocks are skipped instead of throwing, numeric function names produce a name-free fallback ID, and the pending-ID lookahead (a boundary upstream patch missed) tolerates malformed intermediate entries without letting them consume a later valid tool result (open-sse/translator/concerns/toolCall.js)
- port(upstream): #3772 - replace nested Claude `tool_result` base64 media with a bounded media-type placeholder; ordinary top-level user images are unchanged. Ports the image-blob half of decolua/9router#3772 while the Responses parallel tool-call index half is tracked separately. (open-sse/translator/request/claude-to-openai.js)
- port(upstream): #3629 - avoid repeated SSE completion string copies; accumulate reasoning/content deltas in chunk arrays joined once at stream boundaries instead of string concatenation per delta (open-sse/utils/stream.js)
- add(catalog): gpt-6-astra is now a built-in default for the direct OpenAI API and the ChatGPT Codex OAuth surface. The OpenAI API entry resolves 1.05M context / 922K max input / 128K output; Codex resolves 272K context with no published output ceiling. The request sanitizer strips unsupported `temperature`, `top_p`, `top_logprobs`, and Chat `logprobs`; Responses removes only `include: ["message.output_text.logprobs"]`. Reasoning effort accepts `low/medium/high/xhigh/max` on the API and adds `ultra` on Codex; Astra cannot disable reasoning, so client `none` and the unsupported `minimal` value are rewritten to the published `low` floor on the wire. The API list price is added to `PROVIDER_PRICING.openai` with a 272K long-context tier (2x input/cache, 1.5x output); Codex has no published billing override. Existing saved `connection.defaultModel` values are preserved unchanged. Source: [OpenAI model docs](https://developers.openai.com/api/docs/models/gpt-6-astra), [pinned openai/codex `codex-rs/models-manager/models.json`](https://github.com/openai/codex/blob/3921a30d6b11218883e5bb81a48082095cf79b7c/codex-rs/models-manager/models.json).
- port(upstream): #3785 - DeepSeek Chat requests with malformed non-array `messages` now pass through the reasoning injector unchanged, allowing normal downstream validation instead of throwing a `body.messages.map is not a function` error.
- port(upstream): #3687 - avoid cache breakpoints on deferred tools; Claude cache_control markers now skip tool definitions deferred from the active turn so cache breakpoints land on stable prefix blocks only (open-sse/translator/formats/claude.js)
- port(upstream): #3665 - normalize OpenRouter tool schemas; drop invalid regex `pattern` keywords outside `properties` while preserving `default`/`const`/`examples`/`enum` data keywords (open-sse/translator/concerns/toolCall.js)
- port(upstream): #3654 - selective provider/combo transfer. `POST /api/settings/database/selective` provides dual-auth catalog, preview, export, and apply actions. Preview and default export omit credentials and credential-bearing URLs; acknowledged secret exports include only encrypted-at-rest top-level credential fields. Imports validate provider/combo shapes and invariants before one transaction, preserve omitted credentials, and retain unrelated rows.
- port(upstream): #3747 - compact token display via a shared `src/shared/utils/formatCompact.js` formatter used by OverviewCards, UsageTable, and UsageStats' rendered RequestsPanel (token totals ≥ 1,000 switch to compact notation such as 1.2M while the exact locale total stays in a title tooltip). Settings route now exposes the fork's resolved `enableObservability` (`OBSERVABILITY_ENABLED` env first, then the stored `enableObservability` setting) instead of the upstream `ENABLE_REQUEST_LOGS`, and Usage → Request Details shows a settings-linked empty-state callout when observability is off. No raw palette markup, no native dialogs, no `window.prompt`/`window.confirm`, no `<select>` introduced.
- port(upstream): #3676 - preserve Gemini thought signatures across tool-call turns; the antigravity translator now round-trips `thoughtSignature` on function-call parts via a signature transport map instead of dropping it, so multi-turn Gemini/Antigravity tool calls no longer fail with INVALID_ARGUMENT signature errors. Synthetic signatures are never invented; unsigned upstream parts stay unsigned.
- port(upstream): #3770 - requests for registered but unconfigured providers now return sanitized 404 `provider_not_configured`, directing operators to connect an account in the dashboard; unknown providers remain 404 `model_not_found`.
- port(upstream): #3745 - quiet successful proxy direct-fallback logs and suppress only undici's non-actionable SOCKS5 `ExperimentalWarning`, leaving strict proxy failures and unrelated warnings visible.
- port(upstream): #3703 - provider-limit dashboard quota polling now runs every five minutes; scheduler and displayed countdown both derive from one interval constant, while Claude keeps its deliberate ten-minute tick ratio.
- port(upstream): #3772 - fix Responses parallel function-call streaming; each `output_item.added` event now allocates a distinct, stable tool-call index keyed by its call ID (`open-sse/translator/response/openai-responses.js`), so batched parallel calls no longer collide onto shared index 0. Argument deltas resolve their index from the `fc_`/`ctc_` item ID with a same-turn fallback for variants that omit it; `output_item.done` is now index-neutral. Only the parallel-index half of decolua/9router#3772 is ported; the `tool_result` image-blob placeholder half is tracked separately (#752).
- Custom OpenAI-compatible connections configured with the exact OpenCode Zen API base URL now route Muse models through `/responses` and omit Zen-rejected token caps. Same-named models on other custom nodes stay on Chat Completions; Luna stays unchanged pending endpoint proof. Ports the narrow safe theme from decolua/9router#3694. Refs #753.
- port(upstream): #3781 - preserve literal OpenAI-shaped `max_tokens` and `tool_use` finish reasons when projecting responses to Claude stop reasons, instead of collapsing them to `end_turn`.
- port(upstream): #3751 - future `claude-fable-*` model IDs now receive Claude Fable pricing ($10 input, $50 output/reasoning, $1 cached, and $12.50 cache creation per MTok) instead of generic Claude rates.
- port(upstream): #3713 - Antigravity requests now omit blank text parts, preventing Gemini `400 INVALID_ARGUMENT` errors while preserving non-text parts and existing turn normalization.
- port(upstream): #3693 - Claude streaming responses now echo the client-requested model when state was seeded from the routed model (e.g. `claude-*` alias behind a non-Claude provider) instead of overwriting it with the upstream provider's `chunk.model`; the existing provider-model and `MODEL_FALLBACK` fallbacks remain for unseeded state (open-sse/translator/response/openai-to-claude.js)
- port(upstream): #3768 - per-member combo weights. Combos now persist `members: [{ id, weight }]` alongside existing `models` string list (`src/lib/db/repos/combosRepo.js`, migration 015, `SCHEMA_VERSION=15`). New `Weighted` strategy uses Efraimidis–Spirakis weighted random permutation through existing rotation seam. Weights require positive finite numbers; malformed members return HTTP 400. Legacy string-only combos remain weight 1.
- port(upstream): #3768 - per-member combo weights. Combos now persist `members: [{ id, weight }]` alongside existing `models` string list (`src/lib/db/repos/combosRepo.js`, migration 015, `SCHEMA_VERSION=15` at this stack boundary). New `Weighted` strategy uses Efraimidis–Spirakis weighted random permutation through existing rotation seam. Weights require positive finite numbers; malformed members return HTTP 400. Legacy string-only combos remain weight 1.
- port(upstream): #3748 - connection groups, combo connection allow-list enforcement, and future-only usage attribution/reporting (issue #747, Units 1–5). Operators can create, edit, delete, and manage membership for named connection groups in the dashboard, then use those groups when configuring a combo's explicit connection allow-list (`combos.allowedConnectionIds`). The shared credential-selection seam (`getProviderCredentials`) enforces that allow-list before locks, quota preflight, RPM, fallback, and any noauth/optional-noauth escape, across every combo-enabled modality (chat, fetch, search, image generation, TTS). An empty/unset allow-list preserves unrestricted behavior; a populated list with an empty intersection denies dispatch, and nested fusion/auto combo allow-lists intersect rather than widen. New usage records persist the outer client-selected combo id/name and selected connection; Usage reports attributed rows by combo/connection while keeping historic and direct usage explicitly unattributed instead of backfilling it. Native Ollama `prompt_eval_count`/`eval_count` values are normalized into input/output token counts on the real chat-core attribution path. Does NOT port upstream's unsafe provider-key export endpoint (deferred, separate security review required — issue #747 Unit 6).

- OpenCode Go now lists Muse Spark 1.2 and 1.3 Contributor models with their native Responses transport. Requests automatically receive an opaque `x-opencode-session` derived from the fork session resolver, so callers cannot control provider session affinity.

- port(upstream): #3733 - preserve client-supplied `prompt_cache_key` on transports advertising `transport.quirks.preservePromptCacheKey`; final DefaultExecutor and Azure wire guards strip it across Chat and Responses paths for every no-quirk transport.
## Added
- API key provider-account scoping: operators can restrict each API key to a specific subset of provider accounts via a new `apiKeyProviderConnections` join table (migration 014). Zero relation rows keeps the key unrestricted (zero-row invariant), and `apiKeys.policy.allowedModels` keeps working unchanged. Create/update routes accept `providerConnectionIds` and run the key write and join replace in one SQLite transaction; provider-connection ids are validated against the live `providerConnections` table inside that transaction. The provider connection and provider-node delete paths reject the deletion with HTTP 409 `API_KEY_SCOPE_WOULD_BROADEN` when a key would otherwise be silently widened, enforced at the repo layer so the protection covers every caller. Endpoints `GET /api/keys`, `GET /api/keys/[id]`, `POST /api/keys`, and `PUT /api/keys/[id]` are documented in `docs/security/api-key-provider-account-scoping.md`. Ports decolua/9router#3661 without its unenforced `connections` scope or its `apiKeys.scope` field.

- Explicit combo capability ceilings (closes #761). Every combo can carry an optional, operator-defined `capabilities` ceiling (booleans + `contextWindow` / `maxOutput`) that overlays the existing member-derived `aggregateComboCapabilities` via intersection (member-safe minimum). Booleans can only be disabled, numeric limits can only be lowered, and an explicit cap cannot enable a capability the derivation would not already permit. Disabling `reasoning` clears its thinking metadata. `/v1/models`, dashboard combo cards, model pickers (`useModelCaps` hook), nested combo resolution, and `POST` / `PUT /api/combos` now reflect the effective capabilities; unknown keys, non-booleans, and non-positive safe-integer limits return HTTP 400. Empty caps never disable by omission. Persistence extends the `combos` table with a new `capabilities TEXT` column (migration `014-combo-capabilities`); legacy combos without a cap keep their full member-derived capabilities. Port of decolua/9router#3754 (caps field renamed to `capabilities` to match fork convention; semantics adapted to intersection over derivation, not replace).
- Claude Code static fallback headers now match a local Claude Code 2.1.258 capture: `claude-cli/2.1.258 (external, sdk-cli)`, SDK package `0.112.1`, Node runtime `v26.3.0`, captured beta flags, and no helper-method header. Claude Fable 5.1 is selectable as `cc/claude-fable-5-1` and `anthropic/claude-fable-5-1`; `fable` selects it. Fable 5 remains available, forced Claude-native tool choices remain intact, and no Opus 5.1 row is added. Source: [Anthropic Claude Code release notes](https://docs.claude.com/en/release-notes/claude-code).
- BigModel (`bigmodel`) is now a first-class registry provider with Bearer auth, the standard `https://open.bigmodel.cn/api/paas/v4/chat/completions` endpoint, and a static `glm-5.3` (text-only) and `glm-5.3-flash` (vision) catalog. Both models use always-on `low`/`high`/`max` OpenAI reasoning, preserve BigModel's vendor-labelled 1M context, and expose the published 131072-token `max_tokens` ceiling. Validation and dashboard connection tests target the registry's standard endpoint and never the `/api/coding/` Coding Plan route; `glm-cn` and `zai` remain unchanged.
- AI Horde (`aihorde`, alias `horde`) is now a free no-auth provider through the official OpenAI-compatible facade. DurinDoor uses AI Horde's anonymous sentinel by default, lets saved API keys replace it, and discovers the current volunteer-worker model catalog live without fabricating model capabilities or token limits.

## Improvements

- **Credential-scoped live `/v1/models` catalogs** — registry `modelsFetcher` providers exposing an OpenAI-style `/v1/models` endpoint now union their live IDs with the static catalog unless `enabledModels` is an explicit allowlist. Discovery reuses the existing credential-aware, proxy-routed, SSRF-guarded resolver; failures retain the static catalog.

## Fixed

- Kiro streaming responses no longer duplicate tool-call or stop events when upstream sends repeated finish signals; cumulative tool-argument snapshots now remain single JSON payloads.

- External HTTP 499 responses no longer trigger account fallback or a cooldown; `checkFallbackError` returns a terminal `{ shouldFallback: false, cooldownMs: 0, scope: null }` immediately, so `markAccountUnavailable` never rotates or persists state. The combo layer's own 499 timeout-signal branch, which advances to the next model when its per-attempt deadline aborts a slow model, is unaffected.
- Wrong-model errors are now terminal before 401/404 cooldown handling, so a provider-reported `ModelError` no longer cools healthy accounts. Client responses preserve stored 400/422/401/403/503 classes through chatCore and exhausted fallback paths; only a 401 `ModelError` that explicitly says its model is missing is normalized to 404.
- Combo fallback now recognizes normalized web-fetch responses with non-empty `content.text` as successful while continuing to retry and fall back for empty text or arbitrary content objects.
- Sticky round-robin combo fallback now counts the successful fallback winner as its first sticky use, so a configured limit applies exactly across the fallback request and later requests before rotating to the next model.
- Grok CLI now renders a zero-used `Credits` quota for successful sparse credits billing responses with an object-valued `config` and omitted or `null` aggregate percentage. Missing or malformed config continues to use the existing gRPC/no-allotment path; explicit aggregate, product, on-demand, and prepaid quota rows remain authoritative.
- SQLite initializers now apply the shared five-second busy timeout before enabling WAL mode, so file-backed startup waits out a concurrent writer instead of failing immediately with `database is locked`.
- Quota auto-ping now starts only when a Claude or Codex OAuth connection explicitly opts in, reconciles immediately after durable setting updates and successful database imports, aborts active pings and removes its interval when the final opt-in is disabled, reuses initialization's loaded settings instead of issuing its own second read, and cancels queued follow-up ticks when the scheduler stops or restarts before they flush so a stopped scheduler never spends upstream quota refresh work.
- `fetchWithTimeout`, the manual `mergeAbortSignals` fallback, and Kiro's `fetchKiroCatalogRaw` now remove their `addEventListener` registrations on every settlement path (success, rejection, streamed-body EOF/cancel/error, timeout, caller abort, fallback merge) instead of leaking listeners on a long-lived signal. `fetchWithTimeout` keeps its caller-abort forwarding listener alive through the returned response's streamed body and removes it exactly once when the body closes, errors, is cancelled, or the caller aborts mid-stream; the fallback registers one named handler per input and removes them all when the merged controller aborts; Kiro removes its outer-signal forwarding listener in the request `finally` and forwards an already-aborted caller's reason directly without registering one. Native `AbortSignal.any` is still preferred, and `signal.reason`/the timeout `DOMException` are preserved.
- Combo cache-affinity keys now include a bounded, deterministic fingerprint of declared tools when no explicit conversation, thread, or session ID is present. Equivalent declarations remain stable; cycles are safe; explicit IDs remain authoritative.
- OpenAI `response_format: { type: "json_schema", json_schema: { schema } }` requests now map the supplied JSON Schema into Gemini `generationConfig.responseSchema` and set `generationConfig.responseMimeType` to `application/json`. Nullable unions (`type: ["T", "null"]`, `anyOf`, `oneOf`) become Gemini's `nullable: true` form while keeping the non-null winner and nested `properties`/`items`; caller bodies remain unchanged and existing tool-parameter cleaning remains unchanged. Gemini 3 models support this together with emitted function declarations; Gemini 2.5 and unknown tool-bearing requests preserve tool mapping but omit both structured-output fields to avoid the documented 400. Tool-free requests retain structured output for every model. Antigravity does not support structured output, so its route strips both fields regardless of model/tools while retaining other generation config and tools.
- Codex reset-credit failures now surface nested upstream error messages and serialize other structured errors instead of reporting `[object Object]`. Ports decolua/9router#3778.
- Saved combo resolution now excludes disabled members before dispatch. Each saved member is matched by its own provider form (registry id or registry alias, whichever it was saved under) plus that same provider's other static alias, a resolved model alias's target provider, and — for openai/anthropic-compatible connections — both the connection's storage id and its configured output prefix; a disabled row keyed by a different provider's id never reaches an unrelated saved member. Non-string legacy entries (`null`, numbers, `{kind:'combo-ref'}`, `{providerId,model}`) are preserved unchanged. A combo whose members are all disabled resolves to `[]` (existing terminal 503), not `null`; a genuine DB miss remains `null`. Disabled state is read from the existing disabled-models repository and never conflated with connection `isActive`. Fail-open behavior is per read: a `getDisabledModels` rejection returns the original member array unfiltered; a `getModelAliases` rejection leaves bare model-alias members unresolvable and therefore kept; a `getProviderNodes` rejection still matches members on their literal prefix but loses the storage-id↔output-prefix cross-reference.

# 3.19.0

## Added
- Kiro's static model catalog now advertises `simple-task` and `minimax-m2.1`, and its MITM picker labels `simple-task` correctly. Ports decolua/9router#3610 while retaining the fork-evidenced case-sensitive `MiniMax-M2.5` wire ID.
- Cline OAuth connections keep `z-ai/glm-5.3-flash` as a static fallback and gain a proxy-aware, deterministic live model resolver that excludes ClinePass IDs. Ports open decolua/9router#3626 into the fork's extracted model-list builder; live discovery stays behind `CLINE_LIVE_CATALOG=false` until a disposable OAuth connection can re-probe the upstream contract.
- Ollama Cloud connections now support `ollama/fetch` through the documented web-fetch API with guarded requests, normalized/truncated content and links, and fetch-only account cooldowns. Ports decolua/9router#3624 while retaining DurinDoor's callback-free success flow and `webfetch:ollama` lock scope.

## Fixed

- Responses clients now receive ordered text and function-call items in terminal `response.completed.response.output`; Gemini/Antigravity non-stream and forced-SSE responses are projected to Responses shape instead of leaking Chat Completions JSON. Ports decolua/9router#3589 while retaining DurinDoor's bounded body reads, terminal validation, and robust SSE framing with single-newline compatibility and multi-line `data:` joining instead of upstream's lossy line parser. Closes #662.
- Gemini, Vertex, and Antigravity now preserve distinct long tool names across declarations, forced choices, history, and response restoration instead of collapsing common 64-character prefixes. Ports open decolua/9router#3637 with DurinDoor's response-aware SHA-256 aliases rather than upstream's mismatched 32-bit MD5 map. Closes #675.
- GLM/Z.AI 429 prose matching `reset at YYYY-MM-DD HH:mm:ss` now supplies bounded rate-limit evidence when executor, `Retry-After`, reset-header, and structured-body evidence are absent. DurinDoor adopts the UTC reading asserted by open, unmerged decolua/9router#3612 for its observed sample (`Your limit will reset at 2026-08-17 02:56:15`) without provider-scoped proof; a wrong offset can shift the deadline by hours but remains bounded by the seven-day cooldown cap.
- Codex seven-day primary quota windows now appear as Weekly in both legacy dashboard usage and canonical preflight rows, preserving supplied duration metadata while retaining positional fallback when duration is absent. Ports decolua/9router#3633 and extends it across DurinDoor's fork-only canonical quota path. Closes #672.
- Hosted Codex dashboards now skip the server-side port-1455 proxy, open authorization separately, and immediately show manual callback entry while preserving exact OAuth state validation; loopback dashboards retain automatic proxy, popup, polling, and teardown behavior. Ports decolua/9router#3639 without its JWT-shaped-code state bypass. Closes #679.
- The Indonesian dashboard catalog now has exact key parity with DurinDoor's canonical English catalog, adapts product-facing branding and keys for the fork, and corrects deployment, proxy, public-exposure, fragment, and routing terminology defects. Ports decolua/9router#3666.
- Claude Code model discovery now exposes reversible Claude-shaped IDs for every routable DurinDoor model, decodes recognized `[1m]` requests before routing, and echoes the exact client-selected alias in Anthropic streaming metadata. Ports the compatibility boundary from open decolua/9router#3595, #3691, and #3693 while reusing DurinDoor's existing model-limit, alias/combo, and response-finalization seams instead of upstream's second context store, per-request DB index, dashboard/statistics rewrite, and deploy bundle. Closes #669.

- Diagnostic request logs, Request Details, and MITM dumps now persist bounded metadata instead of request, response, tool, stream, stack, URL query/fragment, or raw provider-error content. Usage → Details explicitly shows the redaction state, and translator failures cancel raw provider-error bodies before returning status-only diagnostics. Ports the payload-at-rest half (`#3689a`) of decolua/9router#3689 while leaving its correlation behavior to separate issue #689. Closes #686.
- Public inference, media, batch, file, and catch-all responses now carry a trusted server-owned `x-request-id`; JSON errors repeat it as `request_id`, validated provider IDs remain separate as `upstream_request_id`, and relay traffic no longer trusts client-supplied correlation. Ports the correlation half (`#3689b`) of open decolua/9router#3689 across DurinDoor's full handler inventory while preserving conversation-stable provider affinity, Codex session identity, and prompt-cache keys. Closes #689.
- OpenAI-compatible streams now preserve non-empty `delta.reasoning` frames and include them in completion thinking/accounting when canonical `reasoning_content` is absent, preferring the canonical field when both appear. Ports open decolua/9router#3601 while extending its gate-only coverage through DurinDoor's full passthrough and translation stream paths. Closes #668.
- OpenAI passthrough streams now emit one correctly framed `[DONE]`, suppress repeated terminal chunks per choice, and mirror `delta.reasoning` into missing `reasoning_content` while preserving both fields and existing canonical values; non-streaming and forced-SSE-to-JSON paths now reject HTTP-200 native gateway errors while preserving valid tool calls. Ports open, unmerged decolua/9router#3611 while retaining DurinDoor's existing explicit stream-mode resolution, provider normalizers, and per-choice terminal tracking. Closes #667.
- Mixed-provider Claude sessions now recover instead of repeatedly failing with Anthropic 400 responses when history contains foreign `server_tool_use` IDs. Ports open decolua/9router#3686 while diverging non-lossily: paired foreign `tool_result` and `web_search_tool_result` content is demoted to ordinary text rather than deleted. Closes #687.
- Repeated reset-free Antigravity 429s now open a bounded 15-minute persisted model lock after three strikes in one original 60-second window, reducing stale-quota retry storms across logical requests. Ports the intent of open decolua/9router#3684 while adding DurinDoor-specific persisted locking, success and authoritative-evidence resets, fixed-window counting, and 409 exclusion.
- RTK system-prompt injection now treats Responses `input[]` items with omitted `type` as messages, extending existing system/developer content without adding duplicate instructions while still excluding explicit non-message items. Ports open decolua/9router#3652 through DurinDoor's unified injector rather than upstream's split helpers. Closes #674.
- Custom OpenAI-compatible and Anthropic-compatible nodes now expose only persisted **Available Models** rows and compatible aliases through `/v1/models`; stale `enabledModels`, static fallback rows, live discovery, disabled provider-id rows, and duplicate raw provider-id entries cannot advertise unapproved IDs. Ports open decolua/9router#3623 into DurinDoor's extracted model-list builder while preserving dashboard import discovery, registry-backed fetchers, Kimi live catalogs, and local passthrough discovery. Closes #670.
- Exact provider-prefixed `GET /v1/models/{provider}/{model}` lookups now return the configured OpenAI model object or `model_not_found`, while capability and `rerank` lists, local-first provider validation, response projections, cheap `HEAD`, CORS methods, and legacy unknown one-segment errors remain intact. Ports open decolua/9router#3649 with DurinDoor-specific compatibility and safety behavior. Closes #677.
- Codex Spark requests now omit unsupported `reasoning.summary`, recovering HTTP 400 `unsupported_parameter` failures, and regular Responses requests carry one compaction policy capped at 100K tokens. Ports open decolua/9router#3664 while using DurinDoor's immutable `requestContext.compact` to keep `context_management` out of standalone compact calls.
- Reloads now apply valid persisted light, dark, and system themes before first paint, preventing a light flash without changing DurinDoor's Zustand theme state or CSP policy. Adapts open decolua/9router#3660 to the fork's persisted envelope and same-origin script authorization.

# 3.18.1

## Fixed

- Clean standalone builds and Docker images now ship the ESM `src/shared/utils/typeChecks.js` helper imported by `open-sse/config/runtimeConfig.js`, preventing fresh deployments from failing with `ERR_MODULE_NOT_FOUND`.
- Tray mode now enables OS autostart only before the first recorded decision, preserving explicit disable, manual startup-entry removal, and later explicit re-enable choices across Windows, macOS, and Linux. Ports decolua/9router#3651 while reusing DurinDoor's `DATA_DIR`-aware app-data resolver.


# 3.18.0

## Added

- Proxy Timeline page (`/dashboard/timeline`) with live tail, hop/SSE history, and provider/connection View all.
- Settings: `enableProxyTimeline` (default off) and `proxyTimelineRetentionDays` (1/3/7). Sidecar `proxy-timeline.sqlite` is not in backups; secrets stay `[redacted]`.
- Usage provider graph tooltips show which named API keys are using each active model without exposing key secrets.
- Model discovery exposes additive human-readable model/provider metadata while preserving every existing callable model ID and harness configuration.
- OpenCode Go and CommandCode now expose DeepSeek V4 Flash Vision Exp with vision/reasoning capabilities; OpenCode Go enables all three declared request formats, and CommandCode preserves OpenAI image URLs and data URIs. Ports decolua/9router#3482. Closes #585.
- Grok CLI **Bulk Add** imports single, array, or `accounts` JSON with snake/camel token keys, derived identity/expiry, serial priority assignment, and token-safe partial results. Ports decolua/9router#3443. Closes #600.
- Headroom compression request timeout is now configurable (`headroomTimeoutMs`, default 15000 ms, validated 1–120 s) from the Token Saver dashboard and settings API; invalid values fail safe to the default. Ports decolua/9router#3417. Refs #602.
- Profile can restrict `/v1/models` discovery to deduplicated configured combo names while preserving web combo kinds. The authenticated setting defaults off. Ports decolua/9router#3429. Closes #598.

## Fixed
- Headroom now records a diagnostic when an OpenAI Responses request cannot translate to compression `messages[]`, while preserving fail-open behavior (ports decolua/9router#3535). Refs #602.
- Headroom dashboard proxy now rewrites allow-listed asset, form, fetch, and redirect URLs, preserves external URLs, recalculates rewritten HTML lengths, forwards the original public host/protocol, and aborts stalled upstream requests through its bounded 502 response. Ports decolua/9router#3494. Refs #602.
- Headroom compression now uses one fail-open proxy call and rejects CCR markers, explicit error-tool results, unsafe message identity changes, no-gain or conflicting metrics, and candidates without meaningful byte shrink. Managed proxy shutdown now awaits TERM→KILL completion and preserves newer PID ownership. Ports decolua/9router#3493. Closes #602.
- Browser OAuth attempts now clear callback poll timers and release local listeners on timeout, callback validation, token exchange, and credential-save failures. Fixed-port Codex and xAI logins can retry immediately instead of failing with `EADDRINUSE`. Ports decolua/9router#3543 and extends it to the fork-only xAI flow. Closes #588.
- Provider connection fallback state now persists bounded, secret-safe failure diagnostics such as `fetch failed (ECONNREFUSED)` instead of the generic “Provider unavailable”, including the fork’s atomic DB and compatibility paths. Ports decolua/9router#3518. Closes #587.


- Codex GPT-5.3-Spark quota now reaches both dashboard usage and request preflight from top-level, indexed, and additional `wham/usage` response shapes, normalized to the existing `model:codex-spark` quota family. Ports decolua/9router#3458. Closes #593.
- Model-pinned request formats now select the matching multi-endpoint transport, so translated Claude bodies use the Claude URL and `x-api-key` authentication instead of an OpenAI chat endpoint and bearer header. Unpinned models retain source-format routing. Ports decolua/9router#3538. Closes #604.
- Exact-model and account-wide model-lock timestamps are now validated independently, so an expired exact lock cannot mask an active account-wide lock. Ports decolua/9router#3516. Closes #578.
- The pt-BR dashboard catalog now translates retained usage, media-provider, proxy-pool, quota, and navigation labels instead of falling back to English. Ports decolua/9router#3473.
- The sql.js fallback now stages, fsyncs, and atomically renames full database images, preserving the prior valid database and removing temporary files when persistence fails (ports decolua/9router#3523). Closes #589.
- Active generated and assistant-anchored sessions now refresh their in-memory recency, so capacity eviction removes the least-recently-used session instead of the first-created one. Ports decolua/9router#3550. Closes #590.
- Antigravity and `agy` now refresh shared provider-quota snapshots after upstream `409` or reset-free `429` responses before creating a legacy lock. Fresh exact quota blockers reselect another account or return the repository's earliest reset; executor-provided resets and fail-open fallback behavior remain unchanged. Ports decolua/9router#3563. Closes #595.
- OpenAI-compatible streams retain standalone generated-image deltas; empty deltas and empty image arrays remain filtered. Ports decolua/9router#3521. Closes #597.
- Qwen3.8 exact rates and ordered Qwen3.8/Muse capability and pricing patterns now prevent generic fallbacks from misbilling or misadvertising manually configured models, while CommandCode Muse keeps its exact thinking-format override. Ports decolua/9router#3423. Closes #599.
- Responses SSE-to-JSON and usage translation preserve normalized cache, reasoning, and other token detail objects; OpenAI reasoning tokens are billed once as part of output, and official OpenAI/O-series list prices now include exact `gpt-5-pro`, `gpt-5.2-pro`, and `o1-pro` rows without changing fork GPT-5.6 tier prices or Kiro suffix resolution. Ports decolua/9router#3481. Closes #592.
- Corrected decolua/9router#3454 so case-matched `OpenCode` branding is rewritten only in Antigravity system instructions after provider-envelope translation. Plain Gemini, Gemini CLI, Vertex, and conversation content remain unchanged. Closes #608.
- Thinking effort now reaches Ollama as `think`, Z.AI as both scalar and `reasoning.effort`, OpenCode free models as its gateway enum, and Grok CLI 4.6 virtual models through `xhigh`.
- Claude-format requests now normalize trailing assistant prefills into a continuation user turn (or matching error `tool_result`), unless `X-9Router-Assistant-Prefill: preserve` is set; falsy Claude `tools[].type` values now default to `custom`. Ports decolua/9router#3506 and #3484. Closes #580.
- Google Cloud Code project discovery now treats completed empty onboarding as terminal and preserves stored project IDs across OAuth token rotation, avoiding redundant onboarding and project lookup requests while retaining connection proxy routing. Ports decolua/9router#3452. Closes #594.
- RTK Caveman/Ponytail prompt injection now deduplicates complete prompt blocks, follows translated wire shape before format labels, preserves non-message Responses items, and injects Kiro instructions into `conversationState.currentMessage.userInputMessage.content` without adding an unsupported `systemPrompt`. Ports decolua/9router#3491. Closes #601.

- Qoder refreshes its fallback catalog with `lite`, Qwen3.8-Max, and GLM-5.3; opaque Qoder model IDs now expose correct reasoning, vision, context, and output capabilities, and vision models retain OpenAI URL/data-URI and Claude base64 image blocks in outgoing chat payloads. Ports decolua/9router#3555. Closes #583.
- OpenCode Free Muse models use the Responses endpoint without unsupported token caps; Ox Alpha Free is available as `oc/x-preview-f-free` and `ocg/ox-alpha-free` with image input and low/high/max reasoning effort. Ports decolua/9router#3509, #3483, #3447, and #3451. Closes #584.
- Groq replaces decommissioned seed model IDs with its current production catalog, discovers live models through the authenticated OpenAI-compatible `/models` endpoint, and accepts future model IDs via passthrough. Closes #582.
- Responses API stream translation now preserves UTF-8 characters split across transport chunks, drains a final unterminated SSE event, carries reasoning-token details into `response.completed`, and omits `usage` when upstream sent none (ports decolua/9router#3547 and #3433). Closes #576.
- port(upstream): #3549 - CommandCode error chunk opens with the assistant role.
- Claude→OpenAI stream translation emits a single whitespace `delta.content` before the terminal `finish_reason` chunk when the upstream stream produced no text or tool-call content (e.g. thinking-only responses, which map to `reasoning_content`). OpenAI-compat clients (AI SDK / Kilo) no longer throw `APIEmptyResponseError` on otherwise-successful streams; streams that already emitted content or tool calls are unchanged (independent re-implementation of VansRouter `5cc11b8` intent, not a cherry-pick). Closes #572.
- Claude `/v1/messages` streams now emit Anthropic ping events during slow handler setup and post-translation upstream silence, stopping at the first real client byte. Set `SSE_KEEPALIVE_MS=0` to disable them. Ports decolua/9router#3457.
- Streaming requests now abort at the configurable `STREAM_FIRST_CHUNK_TIMEOUT_MS` deadline when an upstream returns headers but never yields response bytes; the fork keeps its 200-second default, then uses the existing raw-byte stall watchdog after first-byte arrival. Ports decolua/9router#3556.
- Provider validation and proxy-aware connection tests now abort hung upstream probes at bounded deadlines, preserve caller cancellation and SSRF guarding, route Ollama tests through the configured proxy, and tolerate unnamed providers in dashboard search (ports decolua/9router#3552 and #3553). Closes #586.
- Cancelled and interrupted chat streams now persist partial content, thinking, TTFT, and provider-reported or estimated token usage exactly once, including a usage event when transform flush cannot run (ports decolua/9router#3542 and #3513).
- `/v1/models/info` keeps registry `name` values additive (e.g. `cx/gpt-5.6-sol` stays `GPT 5.6 Sol`); presentation only adds provider display fields. Agent plan/spec trees under `docs/superpowers/` stay deleted. Closes #566.
- Combo and account fallback now reject HTTP 200 chat responses with no usable output. SSE combos inspect a bounded first meaningful frame and replay consumed bytes, while null non-stream content and completed empty streams bench failing accounts. Ports upstream 9router #3560 and #3465. Closes #577.
- Observability settings now use the canonical `enableObservability` key. Stored `enableObservability2` migrates once and is dropped.
- `OBSERVABILITY_ENABLED` now explicitly enables or vetoes Usage → Details request-detail persistence before the canonical dashboard setting. `ENABLE_REQUEST_LOGS` remains limited to diagnostic files under `logs/`. Ports the enable-check intent of decolua/9router#3515. Closes #591.
- Proxy Timeline now closes traces on early streaming errors, avoids event-payload reads while filtering live writes, coalesces live dashboard reloads, and leaves the sidecar unopened while capture is disabled.
- Standalone builds and the Docker image ship `src/shared/utils/typeChecks.cjs` beside `custom-server.js`. The entry requires it at import time (#551) but it sat outside Next's file trace, so fresh deploys crash-looped at boot with MODULE_NOT_FOUND.
- Model display metadata prefers the friendly registry name when a live provider catalog echoes the model id as `name` (e.g. Codex `gpt-5.6-sol` now displays as `GPT 5.6 Sol`). Supplied names that differ from the id still win.
- `provider(kimi)!`: align Kimi Code with the documented [`k3`, `k3-256k`, and K2.7 Code model IDs](https://www.kimi.com/code/docs/en/kimi-code/models.html), [protocol endpoints](https://www.kimi.com/code/docs/en/third-party-tools/claude-code.html), and [quota/error semantics](https://www.kimi.com/code/docs/en/kimi-code/membership.html). This is a clean cutover for first-party `kimi`/`kimi-coding` provider catalogs: their legacy `kimi-k*`/`moonshotai/*` IDs, the `.cn` fallback, and `?beta=true` are removed; generic Kimi metadata for third-party registries remains, and the documented inbound `k3[1m]` spelling remains.
- Default/LLM combos in `/v1/models` now advertise member-safe `context_length` and `max_completion_tokens` limits while preserving nested capabilities; web-search and web-fetch combos remain field-free. Ports decolua/9router#3529. Closes #596.

## Security

- `POST /api/cli-tools/cowork-mcp-tools` now SSRF-guards the `url` body field via the existing `assertPublicUrl` and `isLocalRequest` primitives: non-local callers submitting a private, loopback, or `localhost` target receive HTTP 400 with no outbound fetch, while the deliberate local-peer exemption for self-hosted MCP servers is preserved. Ports open decolua/9router#3783.
- Remote requests to the root `/responses` rewrite now require DurinDoor's existing API-key authorization path before Next.js rewrites the route. Ports open decolua/9router#3679 while retaining wrapper-trusted peer, proxy-hop, CLI-token, and multi-key classification.

- Public tunnel subdomains now use unbiased OS CSPRNG sampling instead of predictable `Math.random()` state, and Cloudflare tunnel startup accepts either the preferred relay URL or direct URL as health proof while still failing when both are unavailable. Ports decolua/9router#3522 and #3519. Closes #605.
- Login rate limiting no longer trusts `X-Forwarded-For` from unproved peers when `TRUST_PROXY=true`; spoofed values stay in one limiter bucket, while wrapper-proved proxy and loopback identities retain their existing precedence. Ports decolua/9router#3496. Refs #607.
- Web fetch now rejects private, loopback, link-local, cloud-metadata, malformed, and credential-bearing request targets before contacting a fetch provider, while provider traffic uses the existing DNS-pinned outbound guard with manual redirects. Kiro API-key, token, cache auto-import, and dashboard connection-test paths validate AWS regions before network use, URL construction, or persistence; tampered stored regions fail without outbound traffic. Ports the residual decolua/9router#3497 intent; existing OIDC and outbound URL protections remain unchanged. Refs #607.

- Headroom status and statistics reads now use the management API guard: remote callers need a dashboard JWT or machine-bound CLI token even when `requireLogin=false`, while trusted loopback open-dashboard reads remain available. API keys grant no management access; existing CSRF, Origin, and dashboard protections remain unchanged. Ports the residual read-only intent of decolua/9router#3503. Closes #607.
- OIDC discovery (`fetchOidcDiscovery`) rejects link-local, private, and metadata issuer URLs via `assertPublicUrl` before any network fetch. Login start, callback, and settings discovery test share the same guard; public issuers still work. Independent of 9router #3497 (OIDC SSRF intent only; DNS pin already in `outboundUrlGuard`). Closes #570.
- `requireApiKey` now shares the JWT/CLI proof gate used by other auth-critical settings, so loopback, remote, and open-dashboard callers cannot disable LLM API-key enforcement through settings mass assignment. Ports the residual protected-key intent of decolua/9router#3499. Refs #607.
- MCP plugin bridges (`GET` `/api/mcp/[plugin]/sse`, `POST` `/api/mcp/[plugin]/message`) re-check the LOCAL_ONLY gate in-handler (machine-bound CLI token, or loopback with dashboard auth) and release SSE bridge sessions on `request.signal` abort as well as `ReadableStream.cancel()`, so disconnects cannot leave unreaped stdio children (intent of 9router #3498 / #3527; not a cherry-pick). Closes #564.
- Database export/import (`GET`/`POST` `/api/settings/database`) now requires dual auth: a valid machine-bound CLI token **or** dashboard JWT session, **plus** the dashboard password. A stolen CLI token alone can no longer dump or replace credentials (GHSA-qvfm intent; independent of 9router #3500). Profile Export/Import (logged-in user confirms password) is unchanged. Loopback emergency recovery remains `POST /api/auth/reset-password`. Closes #561.
- Local OAuth callback servers (`startCodexProxy`, `startXaiProxy`, and `startLocalServer`) reject requests whose `Origin` header is present and not loopback. Legitimate OAuth redirects (no `Origin`) continue to work. Closes #557.
- Management dashboard APIs (`/api/providers`, `/api/usage`, `/api/keys`, `/api/settings`, and related prefixes) no longer accept the global `requireLogin=false` guard bypass for remote callers. Unauthenticated remote clients receive `401`; loopback open-dashboard usage, dashboard JWT sessions, and machine-bound CLI tokens continue to work. Closes #555.
- Require an explicit `JWT_SECRET` for dashboard sessions (independent of 9router #3501 / GHSA-jphh). DurinDoor no longer auto-writes `DATA_DIR/jwt-secret`. Existing installs that already have that file keep working with a warning; set `JWT_SECRET` to the file contents (or a new secret, accepting session invalidation) to silence the warning. Fresh installs without env or file fail closed. Closes #550.
- PATCH `/api/settings` no longer accepts mass assignment of auth-critical keys (`requireLogin`, `authMode`, OIDC fields, outbound proxy, observability toggle, and related secrets) unless the caller presents a valid dashboard session JWT or machine-bound CLI token. The `requireLogin=false` dashboard guard bypass can still reach the route but cannot persist those settings. Resolves GHSA-vmjq / CWE-915 (adapted from upstream 9router PR decolua/9router#3499). Closes #553.

# 3.17.7

33 upstream 9router GAP/PARTIAL ports from the 2026-08-21 #508 shortlist, plus the campaign closeout ledger.

## What's included
- Tool-call, translator, and stream fixes: Kiro nested tool_call validation and one-shot repair, Gemini turn/key sanitization, missing tool-result IDs, DeepSeek tool-name dedupe, Responses custom tools, Codex 413 overflow, CommandCode in-stream errors, and Kimi Code force-stream.
- Quota, retry, and catalog: per-provider retry delay, per-account RPM cap (NVIDIA default 40), Qoder 112 auto-disable, DNS-pinned provider probes, NVIDIA EOL remaps, OpenCode Go usage, and usage SSE period refresh.
- CLI and dashboard: IPv4-first DNS, operator heap flags, CodeBuddy prompt-length filter, and single-item usage group summaries.

## Compatibility and verification
- No stored-data or API-key format changes. `~/.9router/` and `X-Msh-Platform: 9router` remain accepted.
- Each port was SHA-pinned Node-20 gated and squash-merged with required GitHub checks green. Composed `origin/main` `GATE_PASS` after the campaign.

# 3.17.6

Headroom extras now install by default, and every setup failure tells the operator exactly what is wrong and how to fix it. The compression proxy used by the Token Saver dashboard previously reported "Python >= 3.10 not found" when an interpreter was present but Headroom lived in a `uv tool` venv that has no `pip`, so the `code` and `ml` extras were never requested and the operator was given no usable next step. DurinDoor now owns a managed virtual environment at `${DATA_DIR}/headroom/venv` (resolving to `/opt/cortexos/.durindoor/headroom/venv` on the deployment host), builds it from a root-visible Python 3.10 or newer, and installs `headroom-ai[proxy,code,ml]` through that venv's own `pip`; user-scoped `uv` and `pipx` installs are detected and reported but never used, and every setup diagnostic names the observed condition and the matching repair. See [docs/features/headroom.mdx](docs/features/headroom.mdx) for the full code table and recovery commands.

# 3.17.5

The pure-JS SQLite fallback can now actually start. `src/lib/db/driver.js` tries
better-sqlite3, then `node:sqlite` (Node 22.5+), then sql.js, so sql.js is the
only driver left on a host whose native binding failed to build and whose Node
predates 22.5. sql.js loads `dist/sql-wasm.wasm` at runtime via emscripten's
default `locateFile`, and because no import statement names that file, Next's
tracer copied the JS entry into the standalone bundle and dropped the wasm — the
terminal driver could only ever fail with `[DB] sql.js unavailable`, leaving
those hosts with no database at all. Both packaging surfaces now copy the asset
explicitly: `scripts/build-app.mjs` for `npm run build` and systemd standalone
deploys, and the Dockerfile runtime stage for the container image.

Ports upstream 9router `27f3710c8`.

# 3.17.4

Headroom proxy recovery now works on a fresh install. 3.17.3 revived the proxy
through an `ExecStartPost`, which only exists on hosts whose service unit was
wired by hand — this project ships no unit file and the container image does not
copy `scripts/`, so a new deployment still lost its proxy on the first restart
and compression failed open from then on. Recovery moved into the Next
instrumentation boot hook, which runs once per server start in every deployment
shape (systemd, Docker, `npm start`), so no host-specific wiring is needed.

The hook stays narrow: it never installs Headroom and never enables it, so
opting in remains an explicit Auto-configure action. It only revives a loopback
proxy already turned on, no-ops when one is alive, leaves remote proxies alone,
and never blocks the gateway from starting.

# 3.17.3

The Headroom compression proxy now survives a gateway restart. It is spawned by
DurinDoor itself, but `KillMode=control-group` reaps the whole service cgroup —
which a detached child does not escape — so every restart killed the proxy and
nothing brought it back. The dashboard then read "Stopped" while compression
silently failed open. DurinDoor now recreates its own proxy on every start via
`scripts/start-headroom.mjs`; the script is idempotent, skips remote proxy URLs,
honours the enabled setting, and is fail-open so a proxy failure can never block
the gateway from booting.

The Headroom dashboard no longer shows the proxy URL. It is server-side config
the browser never calls, so displaying `http://localhost:8787` read as a broken
connection when viewing the dashboard remotely. It remains editable in Token
Saver settings, which the page already links to.

# 3.17.2

The xAI (Grok) usage card now shows the real SuperGrok weekly quota instead of
local-history-only rows. Previously an xAI OAuth connection rendered 30-day spend
and token totals against an infinite denominator, so every row read "100%" and
disagreed with the weekly limit shown on grok.com. The xAI OAuth token can in
fact read grok.com's `GetGrokCreditsConfig`, so the card now surfaces a
`Weekly SuperGrok` row with the true percentage used and reset date, keeping the
local 30-day totals as supplementary rows. The lookup is fail-open: any network,
auth, or parse failure leaves the previous local-history card untouched.

# 3.17.1

Security patch release. Resolves all 46 open Dependabot alerts (14 high, 28
moderate, 4 low) across 9 dependencies with no breaking major version bumps:
`next` 16.2.10 → 16.2.11, `undici` → 7.29.0, and `postcss` → 8.5.23 directly,
plus `dompurify`, `sharp`, `nanoid`, `js-yaml`, `ip-address`, and
`brace-expansion` pinned to patched versions via scoped `overrides` (bounded to
the vulnerable ranges so untouched majors are preserved). `npm audit` reports no
remaining vulnerabilities. No API, wire-format, or behavioral changes.

# 3.17.0

The Headroom dashboard now renders correctly through the gateway proxy. Static
assets, the settings request, and dashboard sub-pages such as `/dashboard/settings`
are rewritten through the proxy prefix instead of escaping it.

Search-only providers can no longer reach the chat-completions path. A request
naming one now fails with a 400 pointing at `/v1/search` instead of falling back
to the OpenAI executor, which sent the user's search API key to OpenAI.

A curated custom-provider model list no longer suppresses live catalog discovery
when the curated rows are of a different kind than the request.

Codex overload notices returned as ordinary HTTP 200 output streams are now
detected and retried instead of surfacing as a broken success, and the logged
service tier reflects the tier actually sent upstream.

Providers emitting lowercase tool call names (`read`, `bash`) are normalized to
the PascalCase names Claude Code expects, on the translated and passthrough paths
alike.

`mimocode` rotates to the next account on a network throw, not only on 429, when
the account has a dedicated proxy; 4xx request errors still do not rotate.

OpenCode Zen free-tier requests forward the real client IP, so users no longer
share one rate-limit bucket. Loopback and private addresses are never forwarded.

Added the Novita AI provider. Antigravity now reports IDE fingerprint 2.5.5.
The RTK system-prompt injector emits the content-part type the target API expects.
ollama-local gained debug diagnostics and connect-timeout tuning. The CLI no
longer triggers a native SQLite build at startup. Fresh settings default
`debugMode` to false, the provider connection route accepts PATCH so CLI
credential rotation no longer 405s, health grouping canonicalizes provider
aliases, and chutes declares its `imageToText` service kind.

# 3.16.3

Dashboard login now works over every remote path — Tailscale (Serve/HTTPS and raw
IP), a Cloudflare/other tunnel, and direct LAN IP — not just the single origin
configured in `BASE_URL`. The same-origin login guard compares the browser
`Origin` against the `Host` header by hostname and port, independent of scheme: a
TLS-terminating proxy makes the upstream socket plain HTTP while the browser
`Origin` is HTTPS, but the request is still same-origin. The `Host` header is set
by the proxy, not by an attacker's cross-site page, so host+port equality is the
CSRF-relevant invariant; cross-host Origins and port mismatches are still
rejected. `BASE_URL` / `NEXT_PUBLIC_BASE_URL` remain an accepted allowlist for
proxies that rewrite `Host` to an internal name, but are no longer required for a
Host-preserving proxy. This supersedes the 3.16.2 BASE_URL-only allowlist, which
rejected any remote host other than the one configured value.

# 3.16.2

Dashboard login behind a TLS-terminating tunnel or reverse proxy (Cloudflare
Tunnel, Tailscale) now succeeds when the deployment's public address is set via
`BASE_URL` / `NEXT_PUBLIC_BASE_URL`. The 3.16.1 attempt read `x-forwarded-proto`,
but `custom-server.js` strips client-forgeable `x-forwarded-*` headers at the
boundary, so that scheme was never visible to the guard. The same-origin login
guard now accepts a browser `Origin` that matches a configured public base URL —
the operator-set, non-forgeable source of the deployment's canonical origin — and
otherwise keeps the exact Host-derived comparison. Operators exposing the
dashboard through a tunnel must set `BASE_URL` to that public origin (e.g.
`https://llm.amoena.ai`).

# 3.16.1

Dashboard login behind a TLS-terminating proxy or tunnel (Cloudflare Tunnel,
Tailscale Serve) no longer fails with `Cross-origin login is not allowed`. The
same-origin login guard now trusts the `x-forwarded-proto` scheme when present —
matching the cookie-security convention — so an `https` browser Origin reaching a
plain-HTTP upstream on the same host is accepted. Attacker-controlled Origins are
still rejected on host mismatch, and requests without a forwarded scheme keep the
original request-URL scheme comparison.

# 3.16.0

## Responses API output_index allocation
A tool call emitted after a reasoning or message item no longer reuses that
prior item's `output_index`. The legacy Responses transformer now allocates a
monotonic `output_index` per output item and reuses it for every delta and
terminal event of that item, matching the pattern the existing OpenAI
Responses translator already followed. No wire-format, provider, or
wire-compatibility change.

Perplexity Web now extracts answer-variant text from the workflow-block SSE format, including streamed RFC-6902 chunk patches and terminal materialized blocks. Search and thinking workflow items remain excluded; legacy markdown-block responses are unchanged.

Qoder billing blocks (quota exhaustion codes `112`/`10605`, or a `pricingUrl`
field) in the first SSE frame now produce a synthetic HTTP 403 before stream
bytes commit. This supports status-driven combo/account failover; it does not
change ordinary streaming failures. Normal streams replay the bounded 64 KiB
peek byte-for-byte without buffering a full response. The peek shares Qoder's
configured request timeout, so a response that sends headers but no first frame
also fails promptly for fallback.

K2.6's 403 "billing cycle" wording covers two different conditions: a
depleted weekly subscription and a short per-model request window. A
temporary K2.6 window no longer blocks the account — chatCore probes Kimi
usage on that 403, and when the weekly quota still has capacity and the
rate-limit window carries a future reset, the account cooldown expires at
that reset instead of staying account-terminal. Other Kimi models retain
their original terminal handling without a usage probe. Usage probes against
Kimi are bounded by a single absolute deadline (10s) covering both headers
and body; a stalled body cancels the response stream and falls through to
the same fail-closed 403 path. An exhausted weekly quota, an unreadable
usage response, or a probe failure also preserve the original terminal 403
(fail closed).
Compatible-provider icons now accept bounded raster `data:image/...;base64,...`
URLs as well as bounded HTTP(S) URLs. Invalid schemes, malformed or oversized
payloads, and unsanitized SVG data are rejected before persistence; create and
edit dialogs show the server error instead of silently failing.

Compression token estimation now strips embedded base64 image data URI
payloads (`data:image/...;base64,...`) before measuring length, so
attachments with inline images report accurate token savings instead of
inflated originals. The strip scan is bounded by a 50_000-char cap
(matching upstream `MAX_EXACT_TOKEN_COUNT_CHARS`); inputs above the
cap bypass the scan and use a raw `length/4` heuristic, so hostile
multi-MB payloads cannot drive linear CPU work.

`estimateCompressionTokens` is the only token estimator in the fork; non-image data URIs (e.g. `data:audio/mpeg;base64,...`), malformed or truncated image URIs, and plain text are unaffected.

Remote dashboard login now refuses to issue a session while the built-in `123456` password is active, and dashboard request-detail responses redact captured request and response bodies. The login screen uses the DurinDoor wordmark and shows the default-password hint only when the effective password is literally that built-in value.

# 3.15.2

Authenticated dashboards reached through a reverse proxy can manage PXPIPE
again. Proxied PXPIPE requests require a dashboard session or machine-bound
CLI token even when dashboard login is disabled; API keys remain invalid for
management, while direct loopback requests retain the normal local policy.

The Token Saver settings card and PXPIPE overview now share one tested status
loader and classifier. HTTP failures, network errors, malformed responses, and
unknown state render `Unavailable` with a warning diagnostic instead of
claiming the bundled dependency is missing. Independent statistics, logs, or
health failures no longer overwrite a successful PXPIPE status.

No stored-data, dependency, API-key, or wire-format changes are included.

Native Claude passthrough now re-anchors cache breakpoints after token-saving
transforms: final system block and tool use the one-hour TTL, and final
cacheable assistant content uses the standard five-minute TTL. Mid-conversation
system reminders remain adjacent to their turn rather than invalidating the
top-level system prefix.

Combo names now resolve case-insensitively during model routing while retaining
their stored spelling for access-control, strategy, and rotation state. Exact
names win; colliding case variants use a deterministic oldest-record fallback.
Provider and model IDs remain case-sensitive.
Gemini 3.7 Flash now has direct Gemini catalog visibility plus Antigravity high, medium, and low tier routes, aliases, and quota rows, ported from upstream commit `86694ed8d048` (#3286, #3281).

# 3.15.1

DurinDoor now refuses to start on a SQLite database whose structural check
reports corruption. The guard runs after migrations and before the database
adapter is accepted, preserving the original database for operator-led
recovery instead of serving partially readable state.

The regression fixture reproduces the production failure by corrupting the
`quotaFetchStates` primary-key auto-index directly. Without the guard the
database opens; with it, startup fails with SQLite's exact diagnostic.

Recovery documentation now distinguishes the fast startup `quick_check` from
full `integrity_check` and `foreign_key_check`, and notes that lightweight
migration backups omit the auto-pruned `requestDetails` observability log.

# 3.15.0

Provider catalogs are now discovered live where the upstream supports it, 35 missing models were added, and six upstream 9Router fixes landed.

## Dynamic model discovery
Each provider is now dynamic to exactly the level its API actually permits:
- **Anthropic** — full: model IDs, `max_input_tokens`/`max_tokens`, plus vision, PDF, and thinking capabilities read straight from `/v1/models`. New Claude releases are picked up without a catalog edit.
- **Cloudflare** — context windows parsed from the model-search `properties`. Enrich-only: a short or empty catalog page can never remove a model, because Cloudflare's pagination is unreliable.
- **Codex** — account catalog IDs and context windows via the ChatGPT Codex endpoint.
- **MiniMax and GLM** — ID enumeration. Their endpoints publish no limits, so newly released models appear automatically while the static catalog supplies capabilities. An unknown ID never receives a fabricated context window.

An exhausted chat quota no longer suppresses list discovery: GLM's `/models` answers 200 even while chat returns 429.

## Catalog
- **35 models added** with vendor-sourced windows: 6 Anthropic, 4 GLM, 1 Codex, 17 Cloudflare LLMs, and 7 Cloudflare embedding models.
- **Cloudflare embeddings** work end to end through a dedicated account-scoped adapter, verified by a live vector round-trip rather than a mock.
- **Codex surface limits are provider-scoped.** The ChatGPT Codex transport serves a 272,000 window where the direct OpenAI API serves 1,050,000. Both are now represented, so a Codex user is not promised a window that transport will not honor and a direct-API user is not understated.

## Upstream ports
- **#3277** — combo routing now falls back when a provider returns HTTP 200 with an error body, and Responses `output_text.done` no longer closes text early on interleaved tool calls (fixed on both the current translator and the legacy transformer).
- **#3267** — a healthy database with zero connections no longer advertises the entire built-in catalog.
- **#3258** — MiniMax text-to-video, with polling pinned to the originating account.
- **#3273** — live Sessions in the usage dashboard and named CLI URL presets.
- **#3272** — Oh My Pi added as a CLI target, wired to the shipped `omp-extension`.
- **#3245** — already covered by the earlier #3204 port; verified rather than duplicated.

`#3255` (latency monitoring) was deliberately declined: despite its title, nothing consumes latency for provider selection, and it would add a schema migration plus a widened synchronous write on every completion for monitoring-only benefit.

## Compatibility and verification
- No stored-data, API-key, or wire-format changes. Static catalogs remain the fallback, so a provider outage cannot empty or zero the catalog.
- The capability catalog stays free of server-only imports, keeping Node networking out of the dashboard bundle.
- Full Vitest/no-regression, lint, build, and commitlint gates green on `main`.

# 3.14.0

Context windows can now come from the provider instead of a hardcoded table, and Kimi's limits were confirmed against the live API.

## Dynamic context windows
- **Live limits drive enforcement, not just display** — where an upstream publishes its real context window, that value is used for request preflight. Previously an upstream advertising a larger window than our static table still had requests rejected at the smaller number, and an upstream with a smaller window let over-budget requests through to fail upstream.
- **Precedence** is `user/custom override > live upstream > static catalog > default`. The static catalog remains the fallback, so a provider outage can never empty or zero the catalog.
- **No cost on the hot path** — preflight performs a synchronous cache read; discovery happens on the request/account-selection path or when `/v1/models` is built, never as an import side effect. Results are cached with TTL, negative caching, and in-flight coalescing.
- **Per-connection cache scoping** — the catalog cache key previously omitted the provider, so two accounts with divergent catalogs could overwrite each other's limits.

Not every upstream benefits. Kimi coding, OpenRouter, and Pollinations publish per-model limits; GLM's endpoints return bare entries with no limit fields. Where an upstream says nothing, the static value stands.

## Kimi windows confirmed
Moonshot documents labels ("256K", "1M") rather than integers, so the stored values were expansions. Live probing settled them exactly: `kimi-k3` reports `context_length: 1048576` directly, and the K2.x family returns an explicit `exceeded model token limit: 262144` — binary, not 256,000. A broad pattern that matched the genuinely distinct `k3-256k` to the wrong window was also removed.

GLM remains unverified: its catalog endpoints expose no limit fields and every overflow probe was blocked by quota before context validation. Those values are unchanged rather than guessed.

## Compatibility and verification
- No stored-data, API-key, or wire-format changes.
- The capability catalog stays free of server-only imports, so no Node networking stack is pulled into the dashboard bundle.
- Full Vitest/no-regression, lint, build, and commitlint gates green on `main`.

# 3.13.1

Completes the model-catalog audit started in 3.13.0: every served model was checked against its vendor's primary documentation.

## What's fixed
- **Cloudflare Workers AI windows** — Cloudflare serves smaller windows than the underlying models' trained maximums. Seven models were advertising the model spec rather than what Cloudflare actually serves: `deepseek-r1-distill-qwen-32b` (262,144 to 80,000), `kimi-k2.5` (262,144 to 256,000), `glm-4.7-flash` (200,000 to 131,072), `qwq-32b` (131,072 to 24,000), `llama-3.2-1b` (128,000 to 60,000), `llama-3.2-3b` (128,000 to 80,000), and `llama-3.3-70b-fp8-fast` (128,000 to 24,000).
- **Local Ollama context** — `llama3.2:1b` advertised 128,000 while the daemon serves 4,096. The catalog now reads the served `context_length` instead of the model's trained maximum, so requests are no longer silently truncated.
- **Impossible output limits removed** — several models reported `maxOutput` equal to `contextWindow`, which cannot be true since output is a subset of the window. Affected the Kimi K2.x family and two Cloudflare-hosted Moonshot models.
- **GLM-4.6V output** — corrected to the documented 32,768 maximum.
- **Router aliases** — `cu/default` and `nr/auto` resolve to varying upstream targets, so their fixed 200,000 window was a guess and is now unset.

## Unpublished limits stay unset
Where a vendor documents a *default* but no maximum, no ceiling is stored. Cloudflare publishes no max-output ceiling for any model, and Moonshot documents a 32,768 default without an upper bound. Storing a default as a ceiling would reject legitimate longer generations at our own preflight, so those fields are left unset — the same treatment xAI received in 3.13.0.

## Compatibility and verification
- No stored-data, API-key, or wire-format changes. Some models now report a smaller, correct window.
- A new regression test enforces `maxOutput < contextWindow` across the served catalog, so this class of error cannot silently return.
- Full Vitest/no-regression, lint, and commitlint gates green on `main`.

# 3.13.0

Model-catalog accuracy release: adds Grok 4.6, corrects context windows that were wrong in both directions, fixes a Responses-transport translation bug, and ships an oh-my-pi extension that syncs the catalog into omp.

## What's included
- **Grok 4.6 and a refreshed xAI lineup** — `grok-4.6` (500K context, `xhigh` reasoning) is now the xAI default, alongside `grok-4.5` (500K), `grok-4.3` (1M, the only Grok that can disable thinking), the 4.20 family (1M), and `grok-build-0.1` (262K, renamed from `grok-code-fast-1`, old id retained as an alias). Ids absent from xAI's live docs were removed.
- **Context-window corrections** — a Cloudflare-hosted 32B model no longer claims a 1M window (32,768 per Cloudflare's docs); `gpt-5.5` effort-suffix aliases report their real 1,050,000 rather than 400,000; MiniMax M2/M2.1 corrected to 204,800; an embedding model no longer advertises a chat context window.
- **Responses transport fix** — a Chat Completions body targeting a Responses-only model now has `max_tokens` translated to `max_output_tokens` on both the message and pre-formed `input` paths. Previously such requests failed upstream with a field-shape 400.
- **oh-my-pi extension** — `omp-extension/` discovers DurinDoor's `/v1/models` and registers every model in omp with its real context window, output limit, and capability flags. Fail-soft: a stopped gateway leaves omp fully usable.

## Notes on unpublished limits
`maxOutput` is deliberately left unset for first-party xAI models. xAI documents `max_completion_tokens` as a 128,000 **default**, not a maximum; storing it would impose a client-side ceiling xAI never published. A test asserts this contract with a control model that does have a real ceiling, so the exemption itself is falsifiable.

Anthropic needed no change: 1M context is already the documented default on Opus 5/4.8/4.7/4.6, Sonnet 5/4.6 and Fable 5 — no beta header, no tier gate, and no `[1m]` model-id suffix exists.

## Compatibility and verification
- No stored-data, API-key, or wire-format changes.
- Every catalog number is traceable to a vendor primary source; values that could not be confirmed were left unchanged rather than guessed.
- Full Vitest/no-regression, lint, and commitlint gates green on `main`.

# 3.12.0

Upstream sync release covering 68 non-merge commits, including the 37-PR port campaign in #434–#470, with explicit client-default changes plus security, reliability, protocol, provider, and dashboard fixes.

## Behavior changes
- **Non-streaming is now the default** — when a client omits `stream`, DurinDoor now uses `stream: false` per the OpenAI specification (upstream #1272). Clients that relied on implicit streaming must now send `stream: true`.
- **Reasoning content is preserved by default** — non-streaming replies now keep `reasoning_content`; stripping it is opt-in instead of the default (upstream #2774).

## What's included
- **Security and authentication** — search `baseUrl` values are protected by an SSRF guard (#3063); CORS `OPTIONS` preflight is exempt from auth on `/v1/*` without weakening authentication for any other method (#3025); a valid `x-api-key` is accepted alongside a stale `Authorization` header without borrowing stored credentials (#2926); API-key usage statistics use a salted, per-install HMAC identity instead of raw-key-derived grouping (#2919); and Claude session headers are emitted only for genuinely client-provided session IDs.
- **Reliability and account rotation** — `proxyFetch` uses undici connection pooling to avoid connection exhaustion (#2997); HTTP 400/422 request errors no longer rotate accounts (#3181); Envoy HTTP 507 buffer-overflow responses replay on the same account (#2946); and concurrent OAuth quota polls are coalesced (#2848).
- **Translator and protocol correctness** — empty `tool_calls` arrays no longer truncate replies (#3254); Responses targets receive nested reasoning effort (#3243); Gemini schema walkers preserve user property names and remove only stray node-level `value` markers (#3082/#3089); nested Claude server-tool models are normalized (#2649); and Kiro gains system-prompt, API-key model-discovery, and unsupported-tool-schema fixes (#2911/#3038/#3039).
- **Providers and dashboard** — Hugging Face speech-to-text presets now include dispatchable STT configuration (#2600); Qoder organization quota renders even when its total is zero (#2909); quota rows stay scoped to their connection (#3122); providers return to active status after cooldown expiry (#3182); and Amp is marked unsupported (#2921).
- **Additional gateway fixes** — streaming lifecycle, executor state, credential metadata, MiMo affinity, Responses tool namespacing and cache keys, Claude thinking limits and accounting, Antigravity schemas, Vertex credentials, Codex OAuth profiles, and binary-transport response formatting were corrected across the earlier and campaign work.

## Compatibility and verification
- No stored-data or API-key format changes. The `stream` default and `reasoning_content` preservation described above are the only client-visible defaults that shift.
- Every ported change shipped with a unit test verified load-bearing by targeted revert. Full suite, lint, and commitlint are green on `main`.

# 3.11.1

Patch release preventing OpenAI-only streaming options from reaching Anthropic Messages.

## What's fixed
- **Claude streaming requests** — `DefaultExecutor` now keys `stream_options.include_usage` injection to the resolved runtime transport instead of any streaming body with `messages`. Direct and runtime-selected Claude transports no longer receive the unsupported `stream_options` field that Anthropic rejected with HTTP 400; OpenAI and `openai-apikey` transports keep usage reporting.

## Compatibility and verification
- No stored-data, API-key, or accepted wire-format changes.
- The regression suite covers direct Claude, runtime-selected Claude, OpenAI, and normalized `openai-apikey` transports. Full Vitest/no-regression, lint, build, docs, generated-index, and commitlint gates passed in PR #401.

# 3.11.0

Model catalog corrections, real context-limit enforcement, and the 2026-08-09 upstream/OmniRoute port window.

## What's included
- **Context limits are enforced, not guessed** — `resolveModelLimits(provider, model)` reports whether a limit is actually known and where it came from. A registry row counts as evidence only when it declares a positive context window, so capability-only rows no longer republish the generic 200k floor as a provider guarantee. Over-budget requests are rejected at ingress with exact token accounting instead of failing upstream, and `/v1/models` publishes limits only for models that genuinely have them.
- **Model catalog fixes** — Kiro agentic Claude variants gained their missing capability rows, and verified 1M-context corrections landed for the models that actually support it.
- **Upstream and OmniRoute ports** — the 2026-08-09 window, including a loopback-only fix for `/api/pxpipe/*`, Ollama Cloud usage reporting with a background OAuth refresh scheduler, Gemini 3.6 Flash registry entries plus quota bars, and translator/executor corrections.
- **Codex fixes** — the CAVEMAN system-prompt injector no longer sends a Responses-only content part to chat providers; auto-ping picks its model from the account's live catalog rather than a hardcoded `gpt-5.5`; and the plan badge prefers the live plan with stored OAuth metadata as fallback.

## Compatibility and verification
- Existing API-key formats and accepted 9router wire forms remain compatible; no destructive migration is included.
- Full Vitest/no-regression, lint, production build, generated-index, documentation-integrity, and commitlint gates passed. Per-workstream verdicts live under `docs/campaigns/`.

# 3.10.0

Upstream and OmniRoute sync release adding provider, authentication, quota, and translation capabilities verified against the 2026-07-25 through 2026-08-04 source window.

## What's included
- **New and refreshed providers** — added Poolside and Morph, Kiro Claude Opus 5 variants, refreshed Qoder models, and Qoder Personal Access Token authentication with guarded job-token exchange caching.
- **Quota and usage coverage** — added Kimi Coding and DeepSeek usage handlers plus SuperGrok's gRPC-web weekly pool while preserving existing REST quota rows.
- **Claude Code configuration** — added persisted `CLAUDE_CODE_MAX_CONTEXT_TOKENS` presets, manual configuration output, and reset support.
- **Translator and executor fixes** — repaired empty Gemini tool schemas, stripped invalid non-stream Antigravity options, normalized terminal Responses usage, forwarded Claude `output_config.effort` and Ollama thinking, and hardened Claude format detection.
- **Reliability fixes** — transient token-refresh failures retry immediately without consuming the normal retry budget, and provider dashboard counts now include both API-key and OAuth modes consistently.

## Compatibility and verification
- Existing API-key formats and accepted 9router wire forms remain compatible; no destructive migration is included.
- Full Vitest/no-regression, lint, production build, generated-index, documentation-integrity, commitlint, and isolated standalone smoke gates passed. Detailed verdicts live in `docs/campaigns/upstream-omniroute-2026-08-04-ledger.md`.

# 3.9.1

Patch release with the README handbook revamp, current 1M model catalog corrections, and targeted upstream gateway fixes.

## What's included
- **README handbook revamp** — journey-first project README with quick navigation, quick start, tool integrations, capabilities, API surface, architecture, security guidance, and documentation links.
- **1M model catalog corrections** — Claude Opus 5 added to Claude Code and Anthropic catalogs; Claude Code Opus defaults to `cc/claude-opus-5`; `opus[1m]` and `sonnet[1m]` aliases recognized; Anthropic/OpenAI/Codex/Kiro big-context capability metadata corrected.
- **Ollama terminal stream fix** — terminal Ollama chunks now preserve content, reasoning, and non-empty tool calls in the final SSE delta and request details.
- **Compatible-node model whitelist fix** — custom models configured on OpenAI/Anthropic-compatible nodes now act as an explicit whitelist instead of also exposing the full upstream model catalog.

# 3.9.0

Release consolidating the work merged since 2.3.0. The intermediate 2.3.1 /
2.3.2 `package.json` bumps collided with pre-existing tags from divergent
history (the tag namespace runs to v3.8.x), so this release is numbered
**3.9.0** — above the entire tag namespace — to stay monotonic and
collision-free. No behavior change from 2.3.2; the sections below are the
per-PR detail that shipped under those interim labels.

## What's included
- **Copy an API key after creation** (2.3.1) — re-copy API keys and MCP gateway keys from list rows via guarded reveal routes.
- **API keys list redesign** — status badges, metadata chips, grouped row actions, key-count header.
- **Privacy: Google Analytics fully removed** — beacon, `@next/third-parties` import, and dependency deleted (stronger than upstream #2775's opt-in).
- **Verified upstream ports** — 9router #2800 (openai-compatible thinking format), #2748 (CLI clean build), #2798 (proxy-pool relay); OmniRoute #8238 (drop Gemini civic-integrity safety).
- **Combo provider / model-family invariants** (2.3.2, OmniRoute #8304) — declarative `allowedProviders` / `allowedModelFamilies` with atomic validation; `combos.invariant` column (migration 013).

# 2.3.2

## Improvements
- **Combo provider / model-family invariants** (port of OmniRoute #8304) — a combo may now declare `allowedProviders` and/or `allowedModelFamilies` (top-level or under `invariant`). On create/update every non-combo-ref target is validated; a violating target aborts the write atomically. Persisted in a new nullable `combos.invariant` column (migration 013, idempotent).

## Tests / tooling
- Added `tests/unit/combo-invariants.test.js` covering the validator: no-op without constraints, family/provider rejection, slash-qualified provider derivation, nested `invariant` + combo-ref skipping, and unknown-family rejection.

# 2.3.1

## Improvements
- **Copy an API key after creation** — API keys and MCP gateway keys can now be re-copied from their list rows via a "Copy key" action, not only at creation time. The raw secret is fetched on demand from a dedicated, guarded reveal route (`GET /api/keys/[id]/reveal` and `GET /api/mcp-gateway/keys/[id]/reveal`) so it is never dumped into the list response; the gateway reveal route keeps the same local-request restriction as gateway key creation.
- **"All combos" select in create-key** — the endpoint create-key modal now exposes an explicit "All combos" option (checked = unrestricted access), making the previously implicit "empty means all combos" behavior a visible, selectable control.

## Tests / tooling
- Added `tests/unit/api-keys-reveal-route.test.js` covering both reveal routes: raw-secret return, 404 on missing key, and the gateway route's local-only 403.

# 2.3.0

## Improvements
- **MCP Help page** — documents both MCP surfaces end to end: the gateway (aggregating registered upstream MCP servers) and the control server (DurinDoor's own management tools). It covers the three transports (streamable HTTP, SSE, and the stdio bridge), the `<instanceSlug>__<toolName>` namespacing convention, the seven control tools at `POST /api/mcp/control`, the upstream-server OAuth flow, and troubleshooting.

## Tests / tooling
- Added `tests/unit/mcp-help-content.test.js` asserting the MCP Help page documents every surface (both servers, all transports, namespacing, the seven control tools, the OAuth flow, and troubleshooting).

# 2.2.9

## Ports
- **`service_tier` passthrough** (upstream `c97963c`) — the OpenAI→Responses request conversion now forwards `service_tier`, so Responses API callers keep their requested provisioning tier instead of falling back to the default (`translator/request/openai-responses.js`).
- **opencode-go boolean `reasoning` strip** (OmniRoute #7891) — providers backed by the opencode-go backend (opencode-go, opencode, opencode-zen) 400 on a boolean `reasoning: true/false` because their Go request struct types `reasoning` as a structured object. DurinDoor now strips the boolean before forwarding so the upstream applies its own default; object/string forms are left untouched (`services/opencodeReasoningSanitizer.js`, hooked in `chatCore`).

## Notes
- Scanned decolua/9router and OmniRoute for further portable fixes; the remaining candidates were already present (drop-temperature-for-all-Claude, Gemini 429 `RetryInfo.retryDelay` parsing), not applicable (Codex Responses Lite `parallel_tool_calls`), or too large/risky for a clean port (TitleCase tool-name normalization). Recorded in the port PR for the campaign ledger.

# 2.2.8

## Fixes
- **Tailscale funnel URL** — the endpoint page showed `null/v1` for Tailscale even when the funnel was live. `getActualFunnelUrl` queried only the app's own tailscaled socket (a system-managed daemon doesn't answer it) and never included the funnel port. It now tries the app → system → default socket, reads `Self.DNSName`, and appends the funnel port that fronts the local server (matched from `funnel status --json`'s `Web → Proxy` mapping), producing e.g. `https://<host>.ts.net:11434`. The status manager prefers this live CLI value over any stale persisted URL. Pure derivation is unit-tested (`tunnel/tailscale/tailscale.js`, `tunnel/tailscale/manager.js`).

# 2.2.7

## Fixes
- **Themed Select** — the shared `Select` component was a native `<select>` whose OS-rendered popup ignored the dashboard theme. Rewritten as a fully-themed, keyboard-accessible custom dropdown with the same prop API, so every callsite (playground, usage, media providers, MCP gateway, …) now looks consistent (`Select.js`).
- **Endpoint Tailscale `null/v1`** — the External row rendered `null/v1` when the Tailscale funnel URL was unavailable; it is now guarded so a null URL no longer shows (`endpoint/EndpointPageClient.jsx`).
- **Endpoint Cloudflare URLs** — the page now lists ALL configured Cloudflare tunnel URLs (stable worker shortlink + quick/custom) via a new `allUrls` status field, instead of guessing a single URL and hiding the user's custom tunnel (`tunnel/cloudflare/manager.js`, `endpoint/EndpointPageClient.jsx`).
- **Local Ollama embedding card missing** — `dashboardGuard` now accepts the dashboard session JWT for safe GET reads of `/api/models` and `/api/v1/models/*`. The embedding page's model-list fetch carries the session cookie (not an API key) and a remote/Tailscale dashboard is not loopback, so it was getting 401 and the local-Ollama embedding card never rendered. The API-key gate is unchanged for chat/completions and other LLM traffic; POST still requires a key (`dashboardGuard.js`).
- **Provider health false "down"** — `no probe for provider` (cursor's protobuf transport, OAuth-only backends) now maps to `unknown` instead of `down`, so an unprobeable provider that is actively serving traffic is not painted red (`healthMonitor.js`).
- **Provider-icon fallback** — providers without an icon file now show a readable lettered badge instead of a blank square (`ProviderIcon.js`).

## Improvements
- **Playground labels** — added "Model" and "Effort" labels above the toolbar controls (`PlaygroundPageClient.js`).
- **API key edit button** — moved the edit (pencil) into the top-right action cluster beside the delete button (`endpoint/EndpointPageClient.jsx`).
- **Headroom reliability** — the compression-proxy circuit breaker was a latching breaker that stayed degraded until process restart (the only reset path could never run once open). It now self-heals via a 60s cooldown + half-open probe (`rtk/headroomCircuit.js`).

## Tests / tooling
- Added dashboard-guard JWT-for-models cases, a headroom half-open recovery test, and a health `no-probe → unknown` test.

# 2.2.6

## Fixes
- **Provider health false "down"** — the health page overlays recent successful requests onto probe state, so an account actively serving traffic is reported healthy even when its independent probe disagrees (probe-host 5xx, or an OAuth token the probe can't replay). `blocked` (SSRF) and `unconfigured` states are never overridden (`healthMonitor.js`, `usageRepo.getRecentlyActiveConnectionIds`).
- **Quota tracker phantom card** — a disabled (`isActive:false`) non-OAuth connection no longer renders a quota card (e.g. a stale cloud "ollama" row kept only for history). OAuth rows stay visible so they can be reconnected (`api/providers/client/route.js`).
- **Usage "by Account" columns** — the Account/Model/Provider columns were misaligned by one, so the Provider column showed the model and the Account column showed the provider. The account table now leads with the group key like the other breakdowns (`UsageStats.js`).
- **Oversized provider icons** — `ProviderIcon` now caps the rendered image at its `size` prop, so PNGs with a larger natural size stop overflowing their box across the providers, quota, and usage surfaces (`ProviderIcon.js`).

## Improvements
- **Model context windows** — the provider detail page shows each model's context window next to the capability badges (`contextWindow` is now threaded through `/api/models` and `useModelCaps` into `ModelRow`).
- **Playground reasoning effort** — the effort control is now a themed Select (options already dynamic per model) aligned with the model selector, replacing the misaligned segmented control (`PlaygroundPageClient.js`).
- **Usage by Provider** — a new breakdown table backed by the existing `byProvider` aggregate (`UsageStats.js`).
- **Unified chart tooltips** — the token-saver, pxpipe, and headroom charts now use the same themed tooltip as the Usage page via a shared `chartTooltip.js` (`UsageChart.js`, `TokenSaverOverview.js`, `PxpipeClient.js`, `HeadroomClient.js`).
- **Usage date range** — the period pill bar is now a Select of presets plus a calendar `DateRangePicker`. Selecting a preset syncs the calendar; a custom range filters the stats cards + table end-to-end (`/api/usage/stats` and `getUsageStats` accept optional `startDate`/`endDate`). The chart, whose endpoint is preset-only, shows an honest note while a custom range is active.

## Tests / tooling
- Added `health-monitor-recent-activity.test.js`, custom-range cases in `usage-period-aggregation.test.js`, and disabled-connection cases in `provider-client-isUsageEligible.test.js`. Updated the usage route/handler source-assertion tests for the new call signature and props.

# 2.2.5

## Fixes
- **Endpoint page crash** — the authenticated `/dashboard/endpoint` page failed to load because `tunnel/tailscale/manager.js` called `isSystemDaemonRunning()` and `getActualFunnelUrl()` without importing them (and `getActualFunnelUrl` was unexported), so `/api/tunnel/status` 500'd and flooded the console with a `ReferenceError`. Both symbols are now exported and imported (`tunnel/tailscale/tailscale.js`, `tunnel/tailscale/manager.js`). The page client also had a lost `editKeyPolicy` state binding and two `updateReachable` calls wired to the wrong Tailscale setter — restored and corrected (`endpoint/EndpointPageClient.jsx`).
- **Provider health false "down"** — the health probe read `connection.apiKey`, but OAuth accounts (claude/codex) store their token in `accessToken`, so actively-serving accounts probed as down with a false 401. The probe now falls back to the OAuth token, and `ollama-local` was added to the local-probe set so a local Ollama server is probed at `localhost:11434` instead of the cloud catalog (`providerHealthProbe.js`).
- **Local Ollama embedding models missing** — added the `gte` family to `OLLAMA_EMBEDDING_FAMILIES` so GTE-family local embed models are tagged as embeddings (`api/v1/models/buildModelsList.js`).
- **Console log level colors** — a global-flag regex made the level lookup always `undefined`, so every line rendered green. Level detection now reads the capture group correctly (`console-log/ConsoleLogClient.js`).
- **Profile data-directory label** — removed a duplicated `(DurinDoor data directory)` parenthetical (`profile/page.js`).

## Improvements
- **Dashboard UI revamp** — redesigned the Playground, MCP Help, API Docs, and Console Log pages for usability: sectioned cards, proper toolbars, responsive layout, and accessibility (labels, roles, focus rings). The usage chart tooltip now uses a themed text color so hovered values are legible in both themes (`playground/PlaygroundPageClient.js`, `mcp-help/page.js`, `api-docs/page.js`, `console-log/ConsoleLogClient.js`, `usage/components/UsageChart.js`).
- **OAuth session durability** — Claude/Codex refresh is serialized through one coordinator and quota reads skip proactive refresh for rotation-group providers, so quota sweeps no longer rotate multiple account families. Expired sessions persist a durable `reauth_required` state with an in-place account reconnect instead of losing credentials (OAuth credential manager, quota tracker, connections repo, providers dashboard).
- **Context-window capabilities** — corrected under-reported context windows for Claude Opus 4.6/4.7/4.8, GPT-5.5/5.6 family, Kimi K2.x, MiniMax M2.x/M3, and Z.ai GLM-5.x/4.x so the operator-visible window matches the published one (`providers/capabilities.js`, `services/model.js`).

## Ports
- **OmniRoute** — Responses API custom-tool schema + non-stream input (#7905), `reasoning_text` acceptance + internal-reasoning replay-sentinel suppression (#7919/#7912), Anthropic thinking-signature recovery + client-abort resilience (#7906/#7908).
- **decolua/9router upstream** — proxy timeouts, log permissions, MiniMax signature, Claude usage/reconcile, combos, K3 (batch 1); Codex encrypted-content recovery (#2667) + combo empty-body retry (#2689) (batch 2); Codex id_token account binding (#1819), Kiro credit-exhaustion vs daily-probe cooldown (#2664), headroom compression before translation (#2698), loopback dashboard bind by default (#2725).

## Tests / tooling
- **Endpoint regression test** — `tests/unit/endpoint-page-client-regression.test.js` renders `EndpointPageClient.jsx` via `react-dom/server` and guards the restored `editKeyPolicy` state and the corrected Tailscale reachability wiring.

# 2.2.4

## Fixes
- **MCP instance enable/disable row toggle** — toggling an instance's enabled flag previously required opening the Edit modal. The instance row now exposes a `<Toggle>` that calls the existing `PUT /api/mcp-gateway/instances/[id]` directly, and the new helper `toggleInstanceEnabled` keeps the list in sync (`mcp-gateway/page.js`).

## Improvements
- **z.ai MCP auto-provision** — adding a z.ai API key in Providers can now create a z.ai MCP server in one click. The "New instance" modal exposes a "Z.AI MCP" preset that pre-fills the slug, title, kind, transport, and `https://api.z.ai/api/mcp/web_search_prime/mcp` URL; entering the `providerConnectionId` of a stored z.ai connection persists the reference. The API route validates that the connection exists, is active, and resolves to the `zai` canonical provider (`mcp-gateway/page.js`, `api/mcp-gateway/instances/route.js`).

## Tests / tooling
- **MCP providerConnectionId field** — added migration 012 (`mcp-provider-connection`) and the `providerConnectionId` column on `mcpInstances`. Fresh DBs pick the column up via the canonical `TABLES.mcpInstances`; v11 DBs catch up via the new migration, which tolerates the duplicate-column / missing-table errors so the chain stays idempotent (`db/migrations/012-mcp-provider-connection.js`, `db/schema.js`).
- **z.ai server-side Authorization** — `httpClient.buildHeaders` now resolves `providerConnectionId` server-side, decrypts the stored `apiKey`, and injects `Authorization: Bearer …` only for the pinned `https://api.z.ai/api/mcp/…` URL. The key never appears in the instance row, the API response, or any client-supplied payload (`mcp/gateway/httpClient.js`).
- **Test isolation** — `mcp-zai-provider-connection.test.js` covers the new column round-trip, the `updateInstance` preservation contract, and `getEnabledInstancesByIds` filtering.

# 2.2.3

## Fixes
- **Auto-configure Headroom badge** — a reachable external headroom proxy (CLI not installed locally, port reachable) was reported as Unavailable. The status classifier now considers the `running` signal in addition to `installed/detected` (`auto-configure/AutoConfigureClient.js`, `autoConfigure/headroom.js`).
- **Endpoint Local URL** — the displayed URL was hard-coded to port 20128 even when the service was running on a different port (e.g. 11434). It now reads the live `PORT` from the server (`endpoint/page.js`, `endpoint/endpointConstants.js`).
- **Firecrawl auto-configure false Unavailable** — the probe was hitting `GET /test`, which is 404 on the running Firecrawl build. It now falls back to a single `GET /` on the same candidate when `/test` returns 4xx (`firecrawl/firecrawlConfig.js`).
- **Endpoint Tunnel / Tailscale ready-but-Enable** — the rows showed "Enable" even when a Cloudflare named tunnel or a Tailscale system-daemon funnel was already serving the endpoint. The status APIs now surface `externalTunnel` / `systemTailscale`; the UI renders them as "External" with a copyable URL instead of a misleading Enable CTA (`tunnel/cloudflare/manager.js`, `tunnel/tailscale/manager.js`, `endpoint/EndpointPageClient.js`).
- **API-key daily limit broken layout** — the inline `<Input>` on the API-key card broke the row when `Unlimited` was rendered. The limit is now edited inside the existing API-key edit modal; the row shows a read-only "Daily limit: …" line (`endpoint/EndpointPageClient.js`).
- **PXPIPE / Headroom chart tooltips** — Recharts' default white tooltip was unreadable in dark mode and the timeline padded every day with `tokensSaved: 0`, hiding whether a day was a real measurement or just empty. The bucketing initializes `tokensSaved: null` and the tooltip uses theme colors plus a "No PXPIPE activity" label for null days.

## Tests / tooling
- **vitest worktree isolation** — exclude `**/.omc/**` from test collection.
- **noauth-models test isolation** — `build-models-list-noauth.test.js` now mocks `getSettings` so it no longer leaks to the operator's real `~/.9router` settings DB.

# 2.2.2

## Fixes
- **Providers config: unconnected local providers hidden** — under the default "Active only" filter, local no-auth infrastructure providers in the API-Key category (LM Studio, llama.cpp, llamafile, docker-model-runner, 9router, …) were shown as "active" without any connection, cluttering the grid. They now require a connection to appear under "Active only" and remain available under "Not configured" for setup. Genuine free no-auth cloud providers (free/freeTier categories) are unaffected (`providers/page.js`).

## Improvements
- **Headroom "Recent events" table is paginated** — the events table now uses the shared client-side pagination (20/page, adjustable) instead of rendering every row (`headroom/HeadroomClient.js`).
- **PXPIPE allowlist is easier to manage** — the Token Saver → PXPIPE "Allowed models" field now: explains *why* a model shows "Model not in allowlist" in History (PXPIPE only shrinks image payloads for allowlisted models); renders the current allowlist as removable chips; and offers one-click **quick-add buttons for models recently blocked** as `unsupported_model`, so operators no longer hand-copy model ids out of the History table (`token-saver/TokenSaverClient.js`).

# 2.2.1

## Fixes
- **Sidebar duplicates** — removed the duplicate top-level "Quota Tracker" and "Provider Health" nav entries; they now live only under the collapsible Providers menu (`SidebarNavIcons.js`).
- **MCP Gateway OAuth connect** — `window.open(url, "_blank", "noopener,noreferrer")` returns `null` (the `noopener`/`noreferrer` tokens suppress the window handle), so the OAuth "Connect" flow always reported "popup blocked" and never started status polling. Dropped the features string so the popup handle and polling work (`mcp-gateway/page.js`).
- **Dead/duplicate dashboard routes removed** — deleted the orphaned `mcp-gateway/keys` and `mcp-gateway/servers` sub-routes (unreachable clones; the hub page already renders both) and the unreachable `providers/new` page (legacy form with a dead "Connect with OAuth2" button; the real OAuth flow lives under `providers/[id]`).
- **Usage overview** — removed a stale commented-out duplicate "Cached Tokens" card in `OverviewCards.js`.

## Changes
- **Ollama Cloud hidden from the UI** — set `hidden: true` on the `ollama` cloud registry entry so it no longer appears in the provider grid / media-provider lists. The provider stays fully functional for existing connections (registry, usage, executor, translation untouched); Ollama Local is unaffected.

## Tests / tooling
- **vitest worktree isolation** — exclude `**/.omc/**` (the current worktree convention) from test collection, matching the existing `**/.claude/**` exclude, so nested in-flight worktrees no longer break collection.
- **`build-models-list-noauth` isolation** — the suite now mocks `getSettings` so it no longer leaks to the operator's real `~/.9router` settings DB (where keyless providers like Pollinations / The Old LLM may be opted out), which had been hiding the keyless catalog under test.

# 2.2.0

## Features
- **AgentRouter runtime transports** — add per-format `transports[]` (claude + openai) and per-model `targetFormat` so AgentRouter Claude models stay on the source Claude wire while `deepseek-v3.2` routes to the OpenAI transport (PR #126 regression fix).
- **AliCode Intl endpoint** — switch `open-sse/providers/registry/alicode-intl.js` baseUrl from `coding-intl.dashscope.aliyuncs.com/v1/...` to `dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions` so standard DashScope keys work.
- **xAI Grok CLI proactive refresh** — `grok-cli` OAuth `mapTokens` now stores absolute `expiresAt` in addition to `expiresIn`, enabling proactive token refresh instead of waiting for the 40-45 minute silent-expiry window.
- **Model capability overrides** — new migration `011-model-capability-overrides` adds per-key model capability overrides; `SCHEMA_VERSION=11`. Headroom circuit breaker already on dev via #356; bulk-add API-key overwrite already on dev via `apiKeyConnectionName.js`; Grok Build protocol fingerprint already on dev inline in `grok-cli.js` executor; Thai i18n and featherless registry already on dev.
- **Auto-combo engine + resolver + preview** — combo engine backend analysis, resolver wiring, and compression preview route/dashboard page merged.
- **Catalog allowlist tooling** — reviewed orphan allowlist to diff tool.
- **Codex review followups** — persistence, usage, stream, and translator Codex review findings closed.

## Fixes
- **MCP transport race hardening** — stdio/HTTP/SSE transport races in MCP gateway hardened.
- **Migrations** — consolidated migration registry (now 004-010 + 011).
- **AliCode Intl** — `alicode-intl` compatible-mode endpoint fixes the fork-original URL.

# 2.0.0

## Features
- **xAI**: route the Responses-tagged model grok-4.20-multi-agent-0309 to Grok's native `/v1/responses` endpoint; plain chat models keep `/v1/chat/completions` (OmniRoute #6709, upstream 9router #2439).
- **CLI tools**: Grok Build (xAI CLI) tool card + settings — apply/reset a routed `[model.9router]` slot in `~/.grok/config.toml` with previous-default restore and TOML-injection hardening (9router #2571).
- **GitHub Copilot**: route Claude models through Copilot's native `/v1/messages` endpoint so prompt-cache token counts (`cached_tokens`) surface; non-Claude models keep `/chat/completions` (upstream 9router #2608).
- **Token Saver**: aggregate token-saver telemetry with per-request persistence and period aggregation, dashboard overview, stats API + live stream, and fail-open recording on chat and /v1/responses (#2562).
- **Updater**: one-click Update in the dashboard sidebar (auto install + restart via the detached updater status endpoint, bounded poll with manual fallback; decolua/9router #2575).
- **Auto-configure**: add idempotent Headroom, PxPipe, Firecrawl, and RTK/Caveman/Ponytail setup scripts, plus CLI, API route, and dashboard System menu.

## Fixes
- **MiniMax-M3**: attach the OpenAI transport in the dashboard translator step 3 so the executor uses the `/v1/text/chatcompletion_v2` endpoint and matching headers; clamp unsupported `tool_choice` values (`"required"` and function objects) to `"auto"` on the OpenAI transport (upstream decolua/9router#2533).
- **Claude**: map `claude-fable-5` and `claude-mythos-5` to `claude-adaptive` thinking format; sanitize unsigned, invalid, or default-signature historical thinking blocks and never synthesize placeholder thinking for those models. Preserve Opus/Sonnet signed-thinking history and placeholder behavior.
- **Anthropic**: do not trigger account fallback for `invalid_request_error` 400 responses; `providerFieldStrips` no longer strips top-level `thinking` when a 400 error points to a nested `messages.*.content.*.thinking` path.
- **Models**: discover OpenAI/Anthropic-compatible provider models in `/v1/models` — the old UUID suffix guard skipped UUID-v4 compatible node IDs and prevented `fetchCompatibleModelIds` from running (upstream #2645).
- **Claude Code**: strip the `cc/` provider prefix from `ANTHROPIC_DEFAULT_*_MODEL` when writing Claude Code settings so bare model ids (e.g. `claude-opus-4-8`) reach Anthropic instead of 400 (upstream #2645).
- **Bootstrap**: strip empty-string `process.env` values before app modules load so Docker `-e KEY=` no longer overrides real values and crash-loops the container (OmniRoute #6828).
- **Routing**: the `auto` combo's no-auth candidate pool now honors a disabled provider connection's own `isActive=false` (the main Providers grid toggle), seeding chat-eligible no-auth providers by default and gating them out when their connection row is disabled (OmniRoute #6889, fixes #6557).
- **Codex**: rewrite replayed assistant history `input_text`/`text` parts to `output_text` (dropping `annotations`/`logprobs`/`obfuscation`) so the Codex/OpenAI backend accepts codex-cli conversation replays; user and function items unchanged (OmniRoute #6932).
- **Codex**: echo the client-requested effort-suffixed model id (e.g. `gpt-5.5-xhigh`) in Responses `response.created`/`response.in_progress`/`response.completed` payloads so the Codex CLI status line shows the active effort, without changing the routed upstream model id (OmniRoute #6820).
- **Models**: route `/v1/models` live model-list discovery through the local-first provider-validation SSRF guard (`getProviderValidationGuard`) so LAN-local OpenAI-compatible providers (e.g. LM Studio on 192.168.x.x) appear under default settings while cloud-metadata endpoints stay blocked before any fetch; discovery fetches force `redirect: "manual"` (OmniRoute #6966).
- **Providers**: adding a second API-key connection for the same provider no longer silently overwrites the first — POST /api/providers now runs create-only and returns 409 `PROVIDER_CONNECTION_ALREADY_EXISTS` on a duplicate (provider, apikey, name), the Add-API-key modal pre-fills a unique provider-scoped default name (`main`, `main-2`, …), and PUT /api/providers/[id] remains the explicit update path (OmniRoute #6499).
- **CLI**: `waitServerReady()` no longer reports ready from a raw TCP accept alone — it classifies each health probe as ready / fast-reject / hanging / not-listening, so the "server is running" banner no longer fires while the backend still cannot answer a request (OmniRoute #6892).
- **GitHub Copilot**: harden the native `/v1/messages` Claude route — strip params upstream rejects (`temperature`, non-4.6 `thinking`/`reasoning_effort`), map `max_completion_tokens`/`stop`/`tool_choice:"none"` to Anthropic shapes, bound the fetch with the provider connect timeout, retry transient 502/503/504 and network failures, drop the Claude Code persona for non-Claude-Code Copilot clients, and strip unsigned `thinking` history (upstream 9router #2608, Codex #291).
- **Resilience**: honor explicit daily/weekly/monthly quota-exhausted text on apikey-category 429s — bench the connection for the parsed reset window (or preserve `exhausted` state when resetless) instead of retrying on the generic transient backoff; ordinary transient 429s keep exponential backoff (OmniRoute #6731 / #6638).
- **Gemini**: omit unsupported thinking config for Gemma 4 on OpenAI-to-Gemini requests (OmniRoute #6708).
- **Routing**: clamp reasoning-token headroom to explicit model output caps and isolate fallback attempts (#6714).
- **OAuth**: regression-test Codex OAuth connection dedup — Codex same-email logins remain isolated by account and provider, preventing silent token overwrite (OmniRoute #6706; behavior already enforced by account-id-scoped dedup).
- **Claude streaming**: defer `content_block_start` until a streamed tool name arrives so GLM-style split id/name chunks no longer emit an empty tool name (OmniRoute #6730).

## Providers
- **Kiro**: add the GPT-5.6 family (Sol/Terra/Luna) as synthetic `-thinking`/`-agentic` variants with a 272k context window and per-tier rate multipliers, expose MITM picker slots for the new base ids, preserve static alias-to-provider mapping for combo capability aggregation, and normalize dash-form ids before pricing lookup (upstream decolua/9router#2596).

- **Ollama**: accept native `application/x-ndjson` streams from ollama-local backends instead of blocking them as error pages, and pass raw NDJSON through the Ollama-compat `/api/chat` transform (upstream #2541).
- **Gemini**: omit unsupported thinking config for Gemma 4 on OpenAI-to-Gemini requests (OmniRoute #6708).
- **Routing**: clamp reasoning-token headroom to explicit model output caps and isolate fallback attempts (#6714).
- **OAuth**: regression-test Codex OAuth connection dedup — Codex same-email logins remain isolated by account and provider, preventing silent token overwrite (OmniRoute #6706; behavior already enforced by account-id-scoped dedup).
# v1.1.0 (2026-07-14)

First published DurinDoor release since v1.0.1. Includes the previously
unreleased v1.0.2 changelog and version changes (brand + build), which ship
here for the first time.

## Features
- **Compression**: token-compression engine catalog wired into chatCore, with a compression-studio preview (#203, #223).
- **Quota**: atomic quota-aware routing with preflight + fallback and per-provider quota trackers/persistence (#211, #212, #213).
- **Auto-combo**: combo engine with patches and resolver for multi-provider routing (#205).
- **Health**: provider health monitoring and free-provider rankings (#198).
- **Playground**: full chat playground replacing basic-chat (#199).
- **Realtime**: OpenAI realtime WebSocket bridge (#192).
- **Catalog**: refreshed model catalog and paid-model filtering across catalog and pickers (#193, #200).
- **UI**: show Codex plan labels in provider and quota views (#241).

## Providers
- **Kimi Web**: add the www.kimi.com consumer-chat provider with web-cookie auth (#140).
- **SenseNova**: Token Plan support with OpenAI-style reasoning and a max-tokens clamp (#138).
- **OpenRouter**: register the rerank provider and `/v1/rerank` routing (#139).
- **grok-cli**: cap tools at 200 for the cli-chat-proxy and add usage/quota parsing (#237, #246, #248).
- **OpenAI**: route GPT-5.6 Sol tools through the Responses API; honor GPT-5.6 effort semantics on the Codex wire (#233, #240).
- **Ollama**: add a native Claude transport (upstream #2475).
- **MiniMax**: OpenAI transport passthrough (#234).
- **Codex**: fast tier, long contexts, capacity SSE, reset-credit expiry, and refresh-token family-revocation cascade (#217, #235, #236).
- Providers batch (ClinePass, NVIDIA, and more) (#195).

## Security
- Require `API_KEY_SECRET`; refuse the hardcoded HMAC fallback (SEC-B-01) (#231).
- Encrypt OAuth tokens and API keys at rest in provider connections (SEC-B-02) (#232).
- Close SSRF holes in provider-node validation, proxy-test, and the MCP gateway; fail-closed CORS and sanitized errors (SEC-A-01/02/03) (#228, #229, #230, #191).

## Localization
- Complete Simplified Chinese UI translations and guard English/zh-CN key parity (#2436).
- Indonesian caveman language pack (#222).

## Fixes
- **Thinking/Kiro**: keep request-only thinking controls out of provider model IDs, validate native Kiro envelopes, preserve direct-route sessions, and reconcile Claude passthrough thinking budgets.
- **Anthropic**: lowercase the `anthropic-version` header to prevent duplication on `/v1/messages` (#238).
- **Headroom**: allow larger prompt compression to finish (#239).
- **Dashboard**: support buffered tunnels and stable quota refresh via a single auto-refresh scheduler (#243).
- **Gemini**: preserve chat `file_data` PDFs through openai-to-gemini translation (#147).
- **Translator**: preserve reasoning/thinking history across the OpenAI request bridge; prevent doubled tool args OpenAI↔Claude; per-toolUseEvent Kiro tool-call indices (#214, #215, #224).
- **MCP gateway**: harden stdio/HTTP/SSE transport races and error shapes (#218, #219, #220).
- **Usage**: validate page bounds and refetch tabs on reset without clobbering the period (#226).
- **Executors**: source `DEFAULT_MODEL` from the provider registry; dedupe mimocode keys; use `ANTHROPIC_API_VERSION` in zenmux-free (#225, #227).

## Brand
- Rebrand all user-facing documentation, GitBook, Docker docs, CLI README, and assets to the DurinDoor identity.
- Remove non-English documentation; keep English-only docs for now.
- Rename skill modules to the `durindoor-*` namespace and update URLs to `bloodf/durindoor`.
- Update favicon and app icons to the new DurinDoor mark.
- Fix release workflow to publish the `cli` package rather than the private root package.

## Build
- Bump root and CLI package versions to 1.1.0.

# v0.5.18 (2026-07-03)

## Features
- **Usage**: track cached tokens + correct input/output/cache cost (#2209) — hodtien
- **Codex**: show reset credit expiry details (#2290) — Rafli Ahmad Zulfikar
- **NVIDIA**: add new models and capabilities — decolua
- **ClinePass**: add provider support — sternelee

## Fixes
- **Usage**: dedupe streaming request-details log entries — Qin Li
- **Claude**: drop foreign thinking signatures in passthrough — decolua
- Prevent non-SSE stream pipe crash and cross-IdP account overwrites (#2244) — KunN-21
- **Kiro**: route IdC auth to regional CodeWhisperer surface (#2297) — Volodymyr Saakian
- **Kiro**: add Claude Sonnet 5 model support (#2264) — Edison42
- **Xiaomi-tokenplan**: region selector, key validation, multi-connection (#2251) — MiQieR
- **Translator**: strict Anthropic content block compliance (#2225) — Sahrul Ramadhan Hardiansyah
- **Kimchi**: strip reasoning_content echo to bound multi-turn input tokens — KunN-21
- **Kimchi**: bump User-Agent to kimchi/0.1.40 (#2256) — Ansh7473
- **Codebuddy-cn**: strip empty tool_calls arrays to preserve reasoning — zmf
- **Antigravity**: preserve Claude tool delta index (#2223) — Sutarto Jordan Chrisfivo
- **MITM**: generate root CA on server startup (#2228) — Sutarto Jordan Chrisfivo

# v0.5.15 (2026-06-29)

## Features
- Add Kimchi OAuth provider — Nant361
- Refine Qwen vision/video + thinking model patterns — decolua
- Opt-in Codex auto-ping quota keep-alive — Emirhan

## Fixes
- **Responses**: handle response.done terminal events (#2142) — rifuki
- **Headroom**: skip unsafe responses tool history (#2132) — Sutarto Jordan Chrisfivo
- **Translator**: map mid-conversation system message to user (claude→openai) — decolua
- **Gemini**: normalize contents to prevent 400 invalid_argument (#2192) — warelik
- **Gemini**: backfill thoughtSignature + suppress stream done sentinel — WARELIK
- **Alicode**: preserve cache_control for DashScope providers (#2069) — Rex
- **Antigravity**: strip deprecated/readOnly/writeOnly from tool schemas — iletai, Yudhistira-Official
- **CodeBuddy CN**: show bonus packs as one-time, not monthly-replenishing — whale9820
- **Kiro**: strip leaked <thinking> tags from content stream (#2158) — hamsa0x7
- **Tray**: make Windows context menu DPI-aware — Emirhan
- **Kilocode**: expose full gateway catalog in combo model picker — jellylarper
- **OpenCode**: fix Go GLM — decolua

# v0.5.12 (2026-06-26)

## Features
- Add token-saver dashboard page — decolua
- Add bulk delete for provider connections — teddytkz
- Resolve GitHub Copilot model catalog from upstream — caiqinzhou
- Add Venice AI provider — Brokenc0de
- Add Kiro external_idp import for Microsoft SSO (CLIProxyAPI) — Stevanus Pangau
- Overhaul Blackbox provider catalog + WebUI test support — suryacagur

## Fixes
- Provider thinking compatibility (DeepSeek/Gemini) — Mink Nguyen
- Stop double-counting streaming usage at source — decolua
- Usage logging dedupe to reduce stats churn — Mink Nguyen
- Prevent non-JSON SSE lines / duplicate [DONE] from breaking clients (PR #2046) — qianze
- Resolve Gemini TTS models from catalog — nguyenha935
- Support Kiro IDC (organization) token import — quanturbo
- Preserve forced streaming for JSON clients (#2031) — Joseph Yaksich
- Preserve Responses text format (Codex) — tenglong
- Support Gemini native TTS generateContent endpoint — nguyenha935
- Add missing zh-CN endpoint key label (i18n) — weimaozhen
- CodeBuddy: only send reasoning params when client requests reasoning (#2071) — Rex
- CodeBuddy CN: show one-shot bonus packs as expiring, not monthly-replenishing
- Show custom provider models in combo picker — Sapto
- Docker: add docker-compose.yml with headroom enabled by default — nitsuahlabs
- Clarify token diagnostics vs provider billing (headroom, #1998) — Sutarto Jordan Chrisfivo
- Translate openai-responses input through OpenAI for compression (#1998) — Ankit
- Kiro: report 1M context window for claude-opus-4.8 — EdisonPVE
- Avoid stale redirects after auth changes (#2100) — Emirhan
- Mark Claude Opus 4.7 (dashed id) as 1M context — Brokenc0de
- Preserve reasoning effort through Codex translations — ntdung6868
- Token-saver: full width card layout — decolua
- Antigravity: retry transient upstream failures — Sutarto Jordan Chrisfivo
- Param-support: handle strip rules without match/drop (#1960) — Joseph Yaksich
- Translator: resolve custom provider prefix in debug endpoint (#1083) — hamsa0x7

# v0.5.8 (2026-06-21)

## Features
- **Antigravity**: native image generation support (image models tagged kind:image, hiển thị trong media-providers UI)
- **CodeBuddy CN**: API key auth + credit quota tracker
- **CodeBuddy CN**: short model prefix alias "cbcn"

## Fixes
- **MiniMax-M3**: enable vision capability
- **Headroom**: support Docker sidecar proxy
- **Antigravity**: image executor fixes
- **mimo-free**: Chrome User-Agent rotation to bypass anti-abuse gate
- **cloudflare-ai**: flatten content-part arrays to string to avoid oneOf 400 (#1926)
- **Translator**: normalize tools to Anthropic-native shape for non-Anthropic providers
- **CLI**: handle Next.js 16 nested standalone output path (#1940)
- **Codex**: preserve custom tools during request normalization
- **next.config**: add new route for responses endpoint to API

# v0.5.6 (2026-06-20)

## Features
- **Ponytail**: minimalist code generation feature
- **Headroom**: proxy lifecycle management + dashboard UI (one-click start/stop, install detection, status probing, token saver, claude↔openai shape conversion)
- **CodeBuddy CN**: new OAuth provider (copilot.tencent.com) — 15-model catalog, /v2 inference, forced streaming, OpenAI-style reasoning
- **OpenCode-Go**: align models with official endpoints; route Qwen 3.7 MiniMax via /v1/messages, GLM/Kimi/DeepSeek/MiMo via /chat/completions

## Fixes
- **Anthropic-compatible validation**: use POST /v1/messages (GET /models not spec, false "invalid" for valid keys)
- **CLI tools**: tolerate JSONC configs in all 8 settings routes (opencode, openclaw, kilo, droid, cowork, copilot, claude, cline)
- **Gemini/Antigravity**: preserve 'pattern' in tool schema translation (glob/grep)
- **Combo/Fusion**: flatten Anthropic-style tool messages in panel calls (prevent 503)
- **Models**: store provider custom models by provider scope
- **Perplexity**: use /v1/models endpoint for key validation

# v0.5.4 (2026-06-18)

## Fixes
- **Kiro**: honor thinking effort budgets
- **AG/Kiro/Xiaomi**: provider fixes
- **Combo/Fusion**: flatten tool history in panel calls to prevent 503
- **LLM selector**: show custom vision models in selector and model list
- **Image**: prevent compatible nodes from shadowing provider aliases

# v0.5.2 (2026-06-17)

## Features
- **Combo Fusion strategy** — fans the prompt out to all member models in parallel, then a configurable judge model synthesizes one final answer (quorum-grace, anonymized sources, graceful degradation)
- **Per-combo strategy selector** — pick `fallback` / `round-robin` / `fusion` / `capacity` per combo (replaces the old round-robin toggle), with a judge picker for fusion
- **Capacity auto-switch** — reorders models per request so images/PDFs route to capable models first
- **Kiro headless API-key auth** (`ksk_`) + direct `claude↔kiro` route that avoids the lossy OpenAI two-hop pivot
- **Claude auto-ping** — warms the 5h quota window right after reset so a fresh window starts immediately (per-connection toggle)

## Fixes
- **Claude 429**: stop hammering the OAuth usage endpoint — cache resetAt, throttle quota refresh to 3 min, cool down after a 429 (chat unaffected)
- **Usage logs always empty**: missing `await` on `getAdapter()` in `getRecentLogs` made `/api/usage/logs` & `/api/usage/request-logs` return nothing
- **Executors**: strip params unsupported by the provider/model (drops deprecated `temperature` for claude-opus-4 → Anthropic 400)
- **Translator**: derive deterministic tool_call ids for gemini/antigravity → OpenAI so function call/response pair correctly (fixes tool-pairing 400s)
- **Antigravity**: strip `optional` from tool schemas before sending to Gemini
- **Claude-to-OpenAI**: handle OpenAI-format responses in the non-streaming path (e.g. xiaomi-tokenplan)
- **Usage views**: show edited connection names consistently across Providers & Quota Tracker
- **Security**: hardened reverse-proxy local-access trust
- **Security**: SSRF hardening on web fetch

## Internal
- Large **open-sse / translator refactor** (~40 commits): unified provider/model registry (LiteLLM-style `models[]` + `kind` field, 100 co-located registry files), single-sourced media/OAuth/refresh/token URLs, registry-based dispatch for usage & token-refresh, DRY translator concerns (buildUsage, encodeDataUri, finishReasonMap, chunkBuilder, reasoningDelta…), ESM-safe registry init, large-file splits, dead-code removal, and golden/no-regression test gates

# v0.4.80 (2026-06-13)

## Features
- Vercel AI Gateway: support embeddings, images and credit usage (#1183)
- Add MiMo Free no-auth provider (#1789)
- Vertex: support ADC `authorized_user` credential
- Cowork: re-enable Claude Cowork with preset-only stdio MCP
- Codex: bulk add accounts via JSON (#1719)
- Kiro: enable multi-endpoint failover for GenerateAssistantResponse (#1722)

## Fixes
- Security: re-auth on DB export/import + SSRF guard on web fetch
- Auth: real client IP rate-limiting + remote default-password guard
- Cerebras/Mistral: strip unsupported `client_metadata` from downstream requests (#1742)
- SiliconFlow: update baseUrl `.cn` -> `.com` + curate verified model list (#1760)
- Gemini-to-OpenAI: route unsigned thought parts to `reasoning_content` (#1752)
- Claude-to-OpenAI: strip Anthropic billing header from system prompt (#1765)
- Anthropic-compatible: send Bearer auth for third-party gateways (#1795)
- Usage-stats: avoid partial stats on initial SSE race (#1767)
- Proxy: use `export default` in proxy.js for Next.js 16 middleware detection
- Claude passthrough: add body normalization
- GitHub Copilot: refresh missing/expired token on models discovery (#1727) + add mappable gpt-5-mini/gpt-5.4-nano slots for Copilot MITM (#1653)
- Kiro: auto-resolve profileArn to prevent 403 on IDC login, enhance profile ARN resolution, update endpoint to `runtime.us-east-1.kiro.dev` (#1713)
- Tunnel: detect system-installed Tailscale via dual-socket probe (#1723) + non-blocking probes to prevent UI freeze
- CommandCode: force `stream=true` in transformRequest (#1706)
- Qoder: increase timeouts for reasoning models and improve stream handling
- Dashboard: show provider node name instead of connection name in topology (#1770) + show explicit `kind="llm"` combos on combos page (#1684)

## Docs
- README: add Indonesian DurinDoor tutorial video (#1709)

# v0.4.71 (2026-06-06)

## Features
- Caveman: add wenyan classical Chinese levels and sync upstream prompts; locale-based visibility on endpoint page
- i18n: endpoint exposure notice across multiple languages + Russian README
- Antigravity: add gemini-3.5-flash-extra-low (Low) model
- xiaomi-tokenplan: add Claude-native MiMo V2.5 Pro alias via dedicated executor
- Qoder: fetch latest model + dashboard import-model button (#1642)
- MiniMax: add MiniMax-M3 + update Quota Tracker coding/CN (#1631)

## Fixes
- Codex: harden streaming timeouts (stall/connect raised to 60s, configurable per-provider), accept `response.done` event, and always emit a terminal `response.failed` + `[DONE]` for Responses passthrough when a stream closes, stalls, or aborts before a terminal event — prevents codex clients from hanging (#1648, #1680, #1688, #1618)
- Codex: durable OAuth refresh lifecycle (#1664)
- Tunnel: skip virtual interfaces to prevent false netchange watchdog
- Claude: fix forced tool_choice 400 on cc/ OAuth route (#1592)
- Proxy: raise Next client body limit to 128MB via `NINEROUTER_PROXY_CLIENT_MAX_BODY_SIZE` (#1529, #1572)
- MiniMax: echo `reasoning_content` on follow-up turns to avoid 400 (#1543)
- Kiro: handle 400 on tool-bearing history without client tools; add mappable "auto" model slot; fix binary EventStream crash + add models & TTS tool filtering
- Antigravity: passthrough tab-autocomplete + mark default agent slot mandatory
- Qoder: allow `qmodel_latest` model key (#1638)
- Providers: restore one-connection guard for compatible/embedding nodes
- Model-test: route image/STT probes to their real endpoints, harden STT ping; add opencode-go + xiaomi-tokenplan to connection test (#1576, #1628)

## Improvements
- Dashboard: reorganize menu actions across sidebar/header/profile
- Translator: add data-driven coverage, bug-exposing cases, and real provider smoke tests

# v0.4.66 (2026-05-29)

## Features
- Add Qoder provider: device-flow OAuth, COSY signing, WAF-bypass body encoding, live model catalog, dashboard quota tracker, 11 models (#1372)
- Add new models: Claude Opus 4.8 (Claude Code), GPT 5.4 Mini (Codex)

## Fixes
- DeepSeek thinking mode: echo `reasoning_content` back on follow-up/tool-call turns so OpenCode-free and custom providers no longer 400 with "reasoning_content must be passed back" (#1543)
- Reasoning injector: match deepseek/kimi model ids case-insensitively (covers custom providers using capitalized model names)
- OpenCode suggested-models: include free models without the `-free` suffix, e.g. `big-pickle` (#1535)

## Improvements
- Codex: trim sunset models, keep gpt-5.5 / gpt-5.4 / gpt-5.3-codex family, add gpt-5.4-mini
- volcengine-ark: refresh model list (add DeepSeek-V4-Flash/Pro, drop EOL entries)
- Lower stream stall timeout 35s → 30s for faster hang detection

# v0.4.63 (2026-05-26)

## Fixes
- GitHub Copilot: never route Gemini/Claude models to the `/responses` endpoint; prevents misleading "does not support Responses API" 400s (#1062)
- proxyFetch: restore missing `Readable` import causing runtime `ReferenceError` in DNS-bypass fetch path

## Improvements
- Lower stream stall timeout from 60s → 35s for faster hang detection

# v0.4.62 (2026-05-26)

## Fixes
- Codex: auto-retry when upstream drops mid-stream (no more hangs)
- Codex: fix random 400/404 errors, tool-calling failures, and unstable prompt cache
- MITM: support Antigravity 2.x 
- Sanitize Read tool args to prevent retry loops from non-Anthropic models (#1144)
- Implement json_schema fallback for OpenAI-compatible providers without native Structured Output (#1343)
- Strip empty Read pages argument in OpenAI-to-Claude translator (#1354)
- Forward Gemini output dimensions for embeddings (#1366)
- Resolve setState-in-effect errors in dashboard components (#1362)
- Gemini CLI: reuse stored OAuth project IDs for quota checks and show clearer setup guidance when the project is missing (#1271, #1428)

## Features
- Add Cloudflare Workers proxy deployer and pool integration (#1360)
- Add Deno Deploy relays support and improved proxy pools dashboard layout (#1437)

## Improvements
- Refactor Tunnel into dedicated Cloudflare and Tailscale manager modules
- Refactor tokenRefresh service with in-flight dedup to prevent refresh_token_reused errors

# v0.4.59 (2026-05-21)

## Fixes
- OAuth: fix login flow on Windows

# v0.4.58 (2026-05-21)

## Features
- xAI Grok provider (OAuth, API key, image)
- Provider limits: paginated accounts with page size controls

## Fixes
- Tailscale: fix connection status on Windows (#1300)
- Tunnel: fix false "checking" when tunnel URL is reachable
- Stream: fix pipe errors on client disconnect/abort

# v0.4.55 (2026-05-18)

## Features
- Xiaomi MiMo Token Plan: region selector (Singapore / China / Europe) — keys are cluster-specific
- Antigravity: risk confirmation dialog before first connection
- Gemini CLI: surface upstream retry delay on 429 errors

## Fixes
- MITM: cannot kill process on macOS under sudo (lsof not found in PATH)
- Stream: false-positive stall timeout on Claude reasoning / Kiro responses
- Tunnel: cannot re-enable after disable (stuck state)
- Tunnel: cloudflared error messages now include log tail for easier debugging
- Language switcher: applies selected locale immediately on close (#1234)
- Antigravity OAuth: metadata now matches the official client

## Improvements
- Gemini CLI: bump engine to 0.34.0
- Re-hide `qwen` (OAuth EOL) and `iflow` (not ready) providers

# v0.4.52 (2026-05-17)

## Features
- Add Vercel AI Gateway provider support (#1183)
- rtk: Kiro format tool result compression — handle conversationState.history & currentMessage, preserve error results, ~13.6% savings (#1194)

## Fixes
- openclaw: normalize agent.model object form `{primary, fallbacks}` before .startsWith → fix TypeError & 'not configured' status (#1216)
- Usage Details pagination: stay inside mobile viewport <640px (#1218)
- Fix test model error
- Fix MIMO provider in Codex
- Disable log file creation when using MITM AG

# v0.4.50 (2026-05-16)

## Fixes
- Fix duplicate tray icon on macOS when hiding to tray
- Fix tray not showing in background mode on macOS
- Fix hide to tray broken on Windows/Linux
- Fix Shutdown button in web UI not working

# v0.4.49 (2026-05-16)

## Features
- Add Kiro provider support: full request/response translation, live model listing, reasoning content support
- Add `buildOutput` RTK filter with autodetect for npm/yarn/cargo build logs
- Add MITM warning notification in tray and dashboard

## Improvements
- Add modalities (input/output) to model configuration for OpenCode
- Fix tray hide-to-tray: keep current process alive instead of spawning detached child (fixes macOS NSStatusItem ghost icon)
- Fix tray kill: graceful shutdown with SIGTERM/SIGKILL escalation
- Fix SIGHUP handling so macOS terminal close doesn't kill tray process
- Hide deprecated providers (qwen, iflow, antigravity)
- Update i18n across 32 languages

## Fixes
- Fix model check (test-models) blocked by dashboardGuard: pass machineId-based CLI token in internal self-calls

# v0.4.46 (2026-05-15)

## Breaking Changes
- Tunnel public URL changed — old tunnel links no longer work, please reconnect to get the new URL
