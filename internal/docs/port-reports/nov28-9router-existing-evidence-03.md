# November 28 9router evidence reconciliation E12

Read this as an evidence ledger, not a global parity claim. Of 25 assigned objects, one bounded catalog addition is already present on observed main and 24 retain whole-head residuals. Several residual objects contain completed ports or explicit local deviations; those are credited below and must not be reimplemented. No new port or implementation assignment is made.

## Pins and method

- Assignment authority: census commit `5c099feccd275f45ffc95de63527f5d239049efc`, JSON `proposed_units.E12`, its 25 exact rows and their `evidence_catalog` entries. Read the referenced disposition rows before source review.
- Fresh remote main observation, 2026-11-28 UTC: `git ls-remote origin refs/heads/main` returned `8cc1101db890fd129f7d078e10a7c139766d359d`. Fetched that immutable object and used `git show <pin>:<path>` for current-main evidence. This supersedes the census main pin for this report only; main can advance again.
- Worker starting head: `7f80e11679ee2428cc8fcf314d5349f107769d0a`. It is a separate integration candidate; observed main is not its ancestor. Worker source is not silently credited to main. Blob comparisons confirmed the shared combo, auth selection, combo repository, Headroom process, OpenCode TLS, stream helper, Gemini registry/catalog, Codex history and Copilot overflow files. Main ChatGPT helpers have further splits and were read at main directly.
- Fresh public `refs/pull/N/head` observation matched all 25 census heads. Fetching exact heads and bases from decolua/9router enabled complete `git diff --no-ext-diff <assigned-base> <head> --` retrieval. No API file cap was accepted as complete evidence. File counts below come from `git diff --name-only`, not counting strings inside added test fixtures. Immutable compare links are navigation aids; GitHub uses a merge base, which can omit assigned-base changes. #5276 and #5266 demonstrate this distinction.
- Complete retrieval does not mean complete behavioral review. Large heads and unverified contracts remain residual explicitly. No fresh product test result is claimed. Prior reports' passing tests remain historical; tests named below were inspected or are bounded follow-up targets as stated.
- Read AGENTS.md, internal documentation index and tooling guide. CodeGraph status was uninitialized and the bounded oauth query failed for that reason. No index/install/service was created; bounded path/symbol searches and exact git reads supplied the fallback. Applied unslop to this report. No agents were started.

## Existing ownership and candidate coverage

Read census tracker snapshots for Sign-in #2034, accepted UI #1300 and Full Review #2331, including their later captured corrections. #2034 keeps provider activation, capture and private recovery. #1300's acceptance names bloodf, is bounded to its recorded integrated main and carries Firefox/WebKit, legacy inventory and S21 to #1067. Full Review's captured checkpoint is bounded at `fe4b550e2`; it does not certify this main pin.

A fresh local open-PR listing returned 20 open PRs. Read current metadata for #2689, #2627, #2708 and #2705 and their captured bodies. #2689 remains draft recovery/staging at `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`, not activation proof. #2627 now has head `c12aab52a2c90b6fc27c254901abc2b13c8b6209`; the census body described older `b86d30e7acf53e1866486fc0d88ebfd705717c5e` checks, which are historical. Its adaptive-budget, stream termination, quota, account health, discovery and CLI work retains review ownership. #2708 refresh persistence is `523c39d69992c051e5bd0105b3e4881ecd25052e`; #2705 provider-page/catalog restructuring is `db8b178eb584de74bc7fe7a0f23dadffca1185ab`. Those claims constrain quarantine/catalog follow-ups but are not evidence of complete E12 coverage.

Preserve open #2719/#2725 Bedrock, #2727 signatures, #2633 cancellation, #2635/#2680 reasoning, #2738 combo/playground and web-session refactors #2739/#2741/#2742/#2743. Read candidate descriptions as claims at their heads, not merged-main proof. This pass did not inspect every candidate diff or private branch; missing candidate equivalence stays a reconciliation task for its existing owner. No secrets, credential stores, machine services, runtime settings, issues or PRs were changed.

## Per-object findings

Every source below is decolua/9router. Main evidence refers to the immutable main pin above. Prior report links retain their original head and test limits.

### #5436: fix: add deepmerge override for GHSA-gcqx-w48m-w2h4

Head `f475fe71babbbf10eccc1278b34e927c390ebb12`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 2 changed paths. [Source PR](https://github.com/decolua/9router/pull/5436) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...f475fe71babbbf10eccc1278b34e927c390ebb12).

Disposition: Residual; deepmerge subclaim already present.

[Prior dependency assessment](open-prs-nov25-02-port-2.md#5436-deepmerge-override) is retained. Exact patch changes only root and gitbook manifests, including Next, minimatch, eslint and overrides. Main pins Next 16.4.5, retains eslint ^9 and uses a targeted minimatch override in pnpm-workspace.yaml. Prior lock inspection recorded deepmerge 4.3.1 and a withdrawn advisory with no patched version; that advisory observation is historical, not a fresh security assertion.

Remaining gap and owner: Dependency owner: reconcile the full minimatch resolution graph and eslint 10 compatibility against root/CLI locks. Decide whether each additional manifest edit is required. No gitbook package exists here; that package-specific edit has no direct target. Do not reinstall dependencies or repeat the completed deepmerge assessment.

### #5433: feat(combo): support custom system prompt per combo with default fallback

Head `4ee6fdc64eda9dd7e78d62324b49c52bfab7a1d7`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 7 changed paths. [Source PR](https://github.com/decolua/9router/pull/5433) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...4ee6fdc64eda9dd7e78d62324b49c52bfab7a1d7).

Disposition: Residual; candidate, no completed port.

[Exact-head preliminary comparison](1072-combo-history-residuals.md) and the census catalog identify per-combo prompt storage, export/import, UI and dispatch. Read the seven-file patch including trimming to null, update preservation and nested override precedence. Main combosRepo.js has no customPrompt field; chat.js delegates request preparation, so an empty search in that entry is not dispatch proof.

Remaining gap and owner: Combo storage/routing owner, with UI owner consultation: trace request preparation to global prompt injection, then prove override/unset/empty/nested semantics and storage reload/export/import in combo-custom-prompt fixtures. Complete that trace before proposing implementation.

### #5425: feat(token-saver): add raw filesystem block compression and full response caches

Head `b00efd95562dd38fb74f8c108e80b60ea9b568e8`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 14 changed paths. [Source PR](https://github.com/decolua/9router/pull/5425) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...b00efd95562dd38fb74f8c108e80b60ea9b568e8).

Disposition: Residual; deferred, no port.

[Qualified core assessment](1072-qualify-large-core-residuals.md) already records raw filesystem blocks and full JSON/SSE response caching. Exact patch includes fsCache.js, token-cache GET/POST/DELETE, settings, dashboard guard and chat completion paths. Main RTK compressMessages returns null when disabled and preserves error results; chatCore owns source-format Cursor compression. Those contracts do not establish cache isolation.

Remaining gap and owner: Compression/security owner, coordinated with #2627: decide opt-in, raw-secret retention, key/account namespace, TTL, capacity and purge first. Target fs-token-cache fixtures for fail-open unchanged bodies, JSON/SSE replay, accounting and Cursor single compression. Detailed whole-head equivalence remains unproved.

### #5423: fix(headroom): resolve symlinked venv, handle restart port collisions, and fix dashboard proxy

Head `f101d10fedd7ea7224a8fe3698cced9a3c9a89ce`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 11 changed paths. [Source PR](https://github.com/decolua/9router/pull/5423) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...f101d10fedd7ea7224a8fe3698cced9a3c9a89ce).

Disposition: Residual; partial local behavior.

[Frozen assessment](9router-freeze-pr-dispositions-0176-0200.md) is retained. Read patch hunks for symlink resolution, Python 3.14 candidates, URL ports, all lifecycle routes and HTML/dashboard rewriting. Main detect.js delegates managed Python discovery; process.js start accepts a port, but stopHeadroomProxy takes none and preserves a managed child handle. Proxy rewriteHeadroomHtml/rewriteLocation exist; generic failure returns sanitized JSON 502 rather than upstream HTML 503.

Remaining gap and owner: Headroom lifecycle owner: reconcile pythonEnv symlink handling and requested-port start/restart/status/stop with exclusive managed-worker ownership. Never adopt or kill an unrelated listener. Offline headroom-detect, headroom-process, headroom-proxy-rewrite and stop-route cases must cover foreign listener, custom ports, symlinks, nested assets/settings and error formats.

### #5420: fix(cli): support foreground process supervision

Head `13bdcdf2bd54353da68d35393f041279198fea6e`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 3 changed paths. [Source PR](https://github.com/decolua/9router/pull/5420) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...13bdcdf2bd54353da68d35393f041279198fea6e).

Disposition: Residual; explicitly blocked design.

[Foreground supervision report](1072-cli-foreground-supervision-5420.md) is authoritative at this exact head. Three-file patch adds attached --foreground, inherited output, tray conflict and no restart. Local ownership-confirmed MITM cleanup and recovery intentionally retain a worker when cleanup fails. Its recorded 43 offline tests protect that contract, not foreground support.

Remaining gap and owner: CLI/MITM owner: specify cross-platform process-group signal handling, normal/signal exit status, rejected handoff and cleanup-failure recovery without silent relaunch. Test cli-headless-tray and foreground/handoff cases with mocked workers. Do not duplicate or weaken the recorded ownership safeguard.

### #5393: feat(auth): passkey (WebAuthn) dashboard sign-in with toggleable passkey-only mode

Head `ad2f7f1313346ebf6d7e101f878c55e879fc1273`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 36 changed paths. [Source PR](https://github.com/decolua/9router/pull/5393) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...ad2f7f1313346ebf6d7e101f878c55e879fc1273).

Disposition: Residual; auth/UI design needed.

[Qualified core assessment](1072-qualify-large-core-residuals.md) identifies the full 36-file WebAuthn patch. Retrieved credential registration/authentication, challenge/session/revocation, DB migration, SimpleWebAuthn dependencies and passkey-only UI hunks. Main login route uses dashboardSession, MFA pending cookies, password-change proof and OIDC password policy. Existing login is not WebAuthn equivalence; no completed passkey port was established.

Remaining gap and owner: Dashboard auth owner with #2034 and UI owner: define RP/origin/challenge binding, enrollment, credential removal, revocation and lockout recovery. Compare passkey-auth/routes/session/repository tests against password/OIDC/MFA transitions. Detailed security review and whole-head proof remain residual; no provider-sign-in ownership is reassigned.

### #5381: fix(opencode): clean in-process TLS session lifecycle and v2 wire fingerprint

Head `ae46e3c2712bdf52efeef7cadc53fe388c487dd9`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 8 changed paths. [Source PR](https://github.com/decolua/9router/pull/5381) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...ae46e3c2712bdf52efeef7cadc53fe388c487dd9).

Disposition: Residual; lifecycle present, fingerprint excluded.

[Exact prior assessment](open-prs-nov25-02-port-2.md#5381-opencode-tls-lifecycle-and-wire-fingerprint) credits bounded shared TLS transports, ephemeral cookies, abort/reset cleanup and cancellation of discarded retry responses, covered by opencode-tls-client/executor fixtures. Exact patch also changes client identity, request/project/session IDs, per-request connections and lazy-runtime pins. Main opencodeTlsClient remains the separate bounded design.

Remaining gap and owner: OpenCode/#2034 owner: retain lifecycle work. The prior report deliberately excludes official-client impersonation and free-tier-control avoidance; do not port those. Resolve supported session-key semantics offline and document lazyRuntime absence separately. Whole-head equivalence is not inferred from the lifecycle tests.

### #5354: fix: tunnel dev port, SSE keepalive/thinking deltas, qwen3.8-flash-next 262K window, model-catalog sync, Codex lane

Head `638d6fb4e014319723798524115867456ddb5b62`; assigned base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`; 30 changed paths. [Source PR](https://github.com/decolua/9router/pull/5354) and [immutable comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...638d6fb4e014319723798524115867456ddb5b62).

Disposition: Residual; several completed subports.

[Capability port](1072-model-capability-residuals.md) credits Qwen flash-next 262144/131072 metadata and provider-scoped tiered Gemini floors. [Tunnel port](1072-tunnel-default-target-port.md) credits getAppPort defaults and explicit-port preservation. SSE field-only handling is recorded as shipped. Exact 30-file patch additionally includes Codex/base executors, CLI selection, catalog sync and Responses reasoning-summary parts.

Remaining gap and owner: Routing/catalog owner with #2034 Codex owner: retain model-capability-5354 and tunnel-local-port-5354 tests and prior ports. Compare remaining Codex headers, retry routing, summary parts and all catalog-limit rows. Local modelAutoSync replaces upstream modelCatalog, but absence alone does not prove metadata equivalence. Coordinate overlap with #5279.

### #5349: fix(stream): drop empty tool-call deltas before assigning ids

Head `b106700c2ee78c18c0eeac09072a7ef10f9f2e07`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 2 changed paths. [Source PR](https://github.com/decolua/9router/pull/5349) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...b106700c2ee78c18c0eeac09072a7ef10f9f2e07).

Disposition: Residual; filtering already present, broader proof missing.

Read both source files. Main streamHelpers.js:127 filters known empty function placeholders before allocating IDs and preserves extension/custom payloads. Main port-95c9d03e-stream-tool-call-id.test.js directly asserts dropping all-null placeholders and tests actual passthrough ID creation. Local continuation IDs intentionally remain absent; upstream uses a Map to repeat IDs. The title behavior is present, but source tests include additional transport/translation cases.

Remaining gap and owner: Streaming owner: keep the current Set/choice-scoped ID design. Add or locate proof for placeholders followed by a real call through same-format translation and fragmented passthrough, preserving reasoning/usage/finish markers and extension payloads. Do not copy upstream Map semantics without a client-contract reason. No test was run in this task.

### #5343: feat(providers): add HCNSec (hc) OpenAI-compatible gateway

Head `4a7ff093b791e7e3a00bb3edfaac87bb14a9a6eb`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 17 changed paths. [Source PR](https://github.com/decolua/9router/pull/5343) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...4a7ff093b791e7e3a00bb3edfaac87bb14a9a6eb).

Disposition: Residual; provider exclusion cannot close shared changes.

[Frozen row](9router-freeze-pr-dispositions-0201-0225.md) correctly reopens the earlier provider-absence exclusion. Exact 17-file patch adds HCNSec registration, discovery, embeddings/Anthropic routing and generic TTS defaults. Main synthesizeViaConfig uses config/default model and defaultVoice selection; genericFormats.openaiCompat uses explicit voice/voiceId/alloy. These are responsible shared behaviors even if provider admission is deferred.

Remaining gap and owner: Provider/#2034 owner: reconcile existing HCNSec staging before any registration. Speech/discovery owners separately compare default model/voice precedence, explicit voice, embeddings listing and transport routing using hcnsec-provider/routes fixtures. No activation or credential change is authorized here.

### #5342: fix(codebuddy): support WorkBuddy ck_ API keys across headers, test, validate, usage, and plan-restriction fallback

Head `5676ba81b46d6ec2d481b56e36396316ea280314`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 10 changed paths. [Source PR](https://github.com/decolua/9router/pull/5342) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...5676ba81b46d6ec2d481b56e36396316ea280314).

Disposition: Residual; completed fallback port preserved.

[Prior exact-head port](open-prs-nov25-02-port-2.md#5342-codebuddy) and commit f2cf8ff368 credit account fallback for 11158/MODEL_NOT_IN_PLAN, 14018 and 11140. It landed through local PR #2560. Main accountFallback reads msg/displayMsg and keeps provider-scoped rules and unknown-model refusal protection. Recorded executor probes preserve developer/system and max-token translation.

Remaining gap and owner: CodeBuddy/#2034 owner: keep codebuddy-plan-restriction-fallback-port coverage and existing system instructions. WorkBuddy ck_ dual auth, /v3/config validation/usage, reasoning rename and identity-dependent probes were deliberately not ported. Offline supported credential routing must be established independently; no client-impersonation expansion or fallback reimplementation.

### #5336: feat(auth): quarantine invalidated credentials for re-authentication

Head `8fb491fd3bfa022af6c419f394697028977f5087`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 14 changed paths. [Source PR](https://github.com/decolua/9router/pull/5336) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...8fb491fd3bfa022af6c419f394697028977f5087).

Disposition: Residual; partial quarantine and repair.

[Prior exact-head comparison](1072-combo-history-residuals.md) distinguishes provider-specific permanent-error guards from generic invalid-key quarantine. Exact patch also changes connection identity matching, safe reactivation, credential editing, reconnect UI and Claude account UUID handling. Main connectionsRepo.js has durable reauth pinning and credential-health reset logic; local accountFallback distinguishes permission errors from credential rejection. Neither proves every upstream marker or repair path.

Remaining gap and owner: Auth/#2034 owner, consult #2708 and #2705: compare explicit invalid keys versus permission/model errors, stale refresh writes, replacement validation, email/Claude UUID matching and repair visibility. Target reauth-required, codex-reauth-required, connections repository and row reconnect fixtures. Preserve stored secrets and existing durable markers.

### #5335: fix(quota): stack quota rows on mobile

Head `6d04174b0e26de70f7e60a4fb0ea6b6e4f211eed`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 1 changed paths. [Source PR](https://github.com/decolua/9router/pull/5335) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...6d04174b0e26de70f7e60a4fb0ea6b6e4f211eed).

Disposition: Residual; superseded UI implementation needs scoped comparison.

Exact one-file patch stacks quota rows on mobile with mobile percentage/hide controls and a separate progress/reset row. Main QuotaTable uses Durin DS DataTable, Pagination, normalized quota records and shared quotaStatusLevel tokens. This differs structurally from upstream flex rows. #1300 accepted the owner interface at its recorded main pin; that is not exact evidence for every upstream narrow-layout behavior.

Remaining gap and owner: Existing UI owner bloodf/#1067: compare hide action, unlimited/credit rows, long labels, reset visibility and desktop/narrow layout against v5-int-11-usage-layout and the accepted Storybook inventory. No redesign or browser run here. Do not reopen the completed #1300 integration or copy legacy upstream markup.

### #5324: fix(chatgpt-web): forward auth headers for estuary image download and ignore upload placeholder

Head `318edf79ada0bc4b687a17a7b049a746980aca2d`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 3 changed paths. [Source PR](https://github.com/decolua/9router/pull/5324) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...318edf79ada0bc4b687a17a7b049a746980aca2d).

Disposition: Residual; completed placeholder port preserved.

[Prior exact-head port](open-prs-nov25-03-port-1.md) and commit 95f2cf222f credit placeholder filtering, shipped through #2568. Main ChatGPT HTTP entry reexports helpers; image-pointers.js rejects file_upload prefixes, and image-download.js attaches bearer/cookie only for chatgpt.com hosts. Exact source patch touches two upstream image-generation implementations plus tests; raw-text/download_url scans were intentionally not copied.

Remaining gap and owner: ChatGPT Web/#2034 owner: retain port-5324-chatgpt-upload-placeholder fixture and host-scoped auth. Bound remaining comparison to raw-text IDs, metadata pointers and download_url representations through the split local parser/resolver. Prove accepted forms or document unsupported inputs; never forward credentials to arbitrary signed-URL hosts.

### #5323: feat(tts): add custom TTS models from the dashboard

Head `6e91003d68b9f6cfbb314f66c1d6a65fd51a4d64`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 5 changed paths. [Source PR](https://github.com/decolua/9router/pull/5323) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...6e91003d68b9f6cfbb314f66c1d6a65fd51a4d64).

Disposition: Residual; existing custom TTS port, intentional routing difference.

Main tts-custom-models.test.js names #5323 and exercises custom Gemini model/voice parsing, OpenRouter custom model and speech fallback, ping success/error and TTS ModelsCard availability. Main Gemini recognizes unknown *-tts IDs, and pingModelByKind uses the speech route. Upstream tries /audio/speech first and only falls back on 404/405; local OpenRouter tries chat first and uses dedicated speech when the provider reports a pure-TTS refusal.

Remaining gap and owner: Speech owner with UI owner: credit the existing port, do not rebuild custom-model support. Establish supported routing policy and test speech-only, chat-audio, 404/405, pure-TTS refusal and routing-policy restrictions. Verify persistence/reload at the ModelsCard/backing API boundary. Route ordering differs, so whole-head equivalence remains residual.

### #5322: feat(output-rate): add output rate calculation and display in request details

Head `4017124784c0693cbbd7fc59c8a24cd401645472`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 10 changed paths. [Source PR](https://github.com/decolua/9router/pull/5322) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...4017124784c0693cbbd7fc59c8a24cd401645472).

Disposition: Residual; timing/reporting semantics unproved.

Read outputRate.js and stream timing hunks: upstream computes round((outputTokens-1)*1000/generationMs), records first/last output and maximum gap, and persists latency for request details/logs. Main usageRepo.js derives aggregate latency through usageFormat and stores latencyMs/ttftMs. Existing aggregate reporting does not establish the source per-stream generation window, max gap or old-ring reload semantics.

Remaining gap and owner: Usage/streaming owner with Full Review: trace actual local stream completion timing and request-detail persistence. Target output-rate, stream-output-timing and recent-requests-output-rate fixtures, including reasoning/tool output, single chunks, nonstreaming and historical rows. No measured rate, speedup or parity claim is made.

### #5321: feat(tts): add Gemini 3.8 Flash and 3.8 Flash Lite TTS models

Head `4b166f0e8c235606f6d16285b89f3bc5bf7faa44`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 3 changed paths. [Source PR](https://github.com/decolua/9router/pull/5321) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...4b166f0e8c235606f6d16285b89f3bc5bf7faa44).

Disposition: Already present on observed main.

Exact patch has three files and adds two Gemini TTS model entries, both GEMINI_VOICES mappings, registry kinds and catalog expectation. Main ttsModels.js:101-109 contains both IDs and voice maps; registry/gemini.js:64-65 contains both TTS kinds. Main gemini-tts.test.js asserts the full model list, Zephyr voice availability, explicit model/voice behavior and mocked 3.8 Interactions synthesis. These contents were read, not inferred from filenames.

Remaining gap and owner: No implementation slice. Preserve the current provider-specific Interactions adaptation. This closes this bounded catalog addition only; the tests were inspected, not freshly executed, and no live Gemini acceptance is asserted.

### #5316: feat(combos): session stickiness for fallback/round-robin and account affinity

Head `c0cd9e8e5b68b7629f5151e484f9d6b50fe19678`; assigned base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`; 64 changed paths. [Source PR](https://github.com/decolua/9router/pull/5316) and [immutable comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...c0cd9e8e5b68b7629f5151e484f9d6b50fe19678).

Disposition: Residual; success-committed combo affinity absent from proof.

[Dedicated exact-head assessment](1072-combo-session-affinity-5316.md) remains authoritative. Current git name inventory is 64 paths including screenshot assets; the older report counted 55, so its count is historical. Main combo.js still gates conversation round-robin affinity on stickyLimit > 1 and maintains request-count rotation. Provider-session-sticky and combo-rr-fallback-advance fixtures cover account affinity/rotation, not successful fallback-member commitment.

Remaining gap and owner: Combo routing owner with auth admission owner: use the report fixture with two isolated synthetic client keys, a failed first account, usable fallback, repeated session and eligibility removal. Bound retention, success-only commit, expiry/capacity and policy invalidation. Keep broad media/account constraints and unrelated System One/router work separate.

### #5298: feat(opencode): native client-mcp service bridge with PATH-aware UI toggle

Head `7db4acfebf6723e0c8debceac39c7bb29792e6fc`; assigned base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`; 12 changed paths. [Source PR](https://github.com/decolua/9router/pull/5298) and [immutable comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...7db4acfebf6723e0c8debceac39c7bb29792e6fc).

Disposition: Residual; integration decision outstanding.

[Composite assessment](1072-composite-open-residuals.md) already records this exact head. Twelve-file patch adds opencodeServiceBridge subprocess/relay/state, PATH-aware NoAuthProxyCard toggle, executor/auth changes and lifecycle/config/tool-resolution tests. Main opencode.execute delegates a request-local prepared request to the base executor; no whole bridge contract was established by that behavior. A previous track exclusion is not a product-level rejection.

Remaining gap and owner: OpenCode client-integration owner with #2034/UI: decide whether native client-MCP service integration belongs in the product. If retained, compare subprocess ownership, cancellation/restart, relay authorization, workspace/PATH resolution and state/config redaction against bridge lifecycle/relay/state tests. No subprocess, service, PATH or machine setting was changed.

### #5280: fix(responses): preserve Copilot context overflow errors

Head `5c5bf68846f4c8d47aeb63da8f58e7f323ba64df`; assigned base `3a978a631ad65529c06e48ce495092d5bba29f46`; 9 changed paths. [Source PR](https://github.com/decolua/9router/pull/5280) and [immutable comparison](https://github.com/decolua/9router/compare/3a978a631ad65529c06e48ce495092d5bba29f46...5c5bf68846f4c8d47aeb63da8f58e7f323ba64df).

Disposition: Residual; completed overflow port preserved.

[Prior exact-head port](open-prs-nov25-03-port-1.md) and commit 8ab759481c credit Copilot context_length_exceeded normalization and final streaming Responses response.failed, shipped through #2568. Main github.parseError and chat/contextOverflow.js implement that scoped behavior. Source diff also copies arbitrary upstream code/type via shared error mapping; that was deliberately excluded because it changes unrelated public error contracts.

Remaining gap and owner: Error/Responses owner: retain port-5280-copilot-context-overflow tests. Reconcile generic error passthrough against public-error sanitization with copilot-context-routing and upstream-error-semantics cases; preserve final-after-selection conversion and nonstreaming status. No repeat overflow port is needed, and raw provider messages must not bypass sanitization.

### #5279: fix(codex): harden Responses routing and request handling

Head `29c4faf46850fd0d5b0ca58595396710d75fb8b1`; assigned base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`; 15 changed paths. [Source PR](https://github.com/decolua/9router/pull/5279) and [immutable comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...29c4faf46850fd0d5b0ca58595396710d75fb8b1).

Disposition: Residual; image/history subports preserved.

[Prior breakdown](open-prs-nov25-03-port-1.md#5279-breakdown) and commits 0cfee78bf4, ad1d0e24ab and 3f937b844c credit native input_image prefetch, normalized tool IDs, interrupted/orphan tool and computer history. They shipped through #2568. Main codexToolHistory exists with those behaviors; source-preserving tests cover image prefetch and tool history. Source also changes base retries, CLI model defaults, capability/catalog sync and identity headers.

Remaining gap and owner: Codex/routing/catalog owners: keep the completed repairs, including local orphan-output dropping and unanswered-computer assistant notes. Compare compact retry freezing, structured SSE failure cutoff, include preservation, CLI default and model limits against all 15 paths. Resolve OpenAI-Beta/x-codex-routing-hint separately with #2034; upstream modelCatalog absence and prior scope exclusions do not close whole-head metadata behavior.

### #5277: feat(combos): add Tokenmaxxing quota-aware strategy

Head `ca882a2cd6f41d5bd46f1997b587f98c405e769b`; assigned base `3a978a631ad65529c06e48ce495092d5bba29f46`; 8 changed paths. [Source PR](https://github.com/decolua/9router/pull/5277) and [immutable comparison](https://github.com/decolua/9router/compare/3a978a631ad65529c06e48ce495092d5bba29f46...ca882a2cd6f41d5bd46f1997b587f98c405e769b).

Disposition: Residual; quota strategy decision outstanding.

Exact eight-file patch scores finite quotas by remaining allowance per reset day, ranks unknown/exhausted models, caches account usage and adds a soft best-account preference plus UI option. Main combo.js contains no tokenmaxxing/resolveQuotaOrder branch; existing weighted/smart routing and round-robin affinity are different contracts. The source resolver reads all active provider connections, so admission filtering requires particular scrutiny.

Remaining gap and owner: Combo/quota owner with auth/UI owners: decide strategy scope before porting. Target combo-tokenmaxxing and auth-prefer-best fixtures for exhausted/unknown quotas, expiry ordering, unavailable or key-excluded accounts, stale credentials/cache, sticky switching and UI selection. Never let quota preference bypass key/account authorization.

### #5276: fix(executors): end stalled upstream SSE streams instead of hanging

Head `5a2e73edfe9a5f5625309cb2569c87389c3deb94`; assigned base `3a978a631ad65529c06e48ce495092d5bba29f46`; 300 changed paths. [Source PR](https://github.com/decolua/9router/pull/5276) and [immutable comparison](https://github.com/decolua/9router/compare/3a978a631ad65529c06e48ce495092d5bba29f46...5a2e73edfe9a5f5625309cb2569c87389c3deb94).

Disposition: Residual; complete diff retrieved, broad review incomplete.

Assigned-base git diff contains 300 paths and about 1.37 MB; GitHub merge-base .diff contains only five paths and about 8.5 KB. Read the narrow stream guard hunks: first-byte/idle deadlines, cancellation, Claude default nonstream mode, nonstream Gemini-to-Claude translation and retryable overloaded_error. Main streamHelpers already emits Claude overloaded_error; local executor/chat stack has separate watchdog/retry controls. No whole-head equivalence follows.

Remaining gap and owner: Executor/streaming owner with #2627 terminal-behavior owner: first compare first-byte/idle timeout and cancellation via stream-stall-guard fixtures, ensuring no retry after delivered output. Then inventory remaining assigned-base paths by translator, auth, catalog and UI owners. The other 295 paths were not behaviorally reconciled here; preserve this evidence-review residual rather than suggesting 300-file implementation.

### #5269: feat(usage): add GLM reset cards

Head `ee22ebbc44eec4221e5fdcf3117fff9a5bcdf89c`; assigned base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`; 16 changed paths. [Source PR](https://github.com/decolua/9router/pull/5269) and [immutable comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...ee22ebbc44eec4221e5fdcf3117fff9a5bcdf89c).

Disposition: Residual; redemption remains separately owned.

[Admission/usage assessment](1072-admission-and-usage-residuals.md) distinguishes GLM inventory from token-limit usage and preserves the redemption boundary. Sixteen-file patch adds GLM reset-card GET/POST, credential refresh/proxy handling, uncertain/idempotent redemption state, shared reset UI and tests. Main misc.getGlmUsage reads token-limit usage, which is not reset-card inventory. Existing Claude/Codex redemption is precedent, not GLM parity.

Remaining gap and owner: Reset/redemption owner with #2034 GLM and UI owners: review read-only inventory, provider/auth/card identity guards, same-origin mutation, single-flight/uncertain outcomes and explicit confirmation separately. Target glm-reset-cards, transport, route and UI-logic fixtures. Do not redeem credits or split credential-dependent GET into an unowned feature.

### #5266: Sync decolua v0.5.111

Head `21e36858cb6f165f64e2888a475cc1b05cdcfb3f`; assigned base `3a978a631ad65529c06e48ce495092d5bba29f46`; 1208 changed paths. [Source PR](https://github.com/decolua/9router/pull/5266) and [immutable comparison](https://github.com/decolua/9router/compare/3a978a631ad65529c06e48ce495092d5bba29f46...21e36858cb6f165f64e2888a475cc1b05cdcfb3f).

Disposition: Residual; broad sync remains unreviewed.

Complete assigned-base git diff retrieved: 1,208 changed paths and about 7.10 MB. GitHub merge-base output instead has 1,188 paths. Counts include overlapping runtime, translators, providers, auth, UI, CLI, dependencies, CI and assets; the release-sync title is not a disposition. This pass inspected the inventory and overlapping source areas above, not every hunk or test in this head.

Remaining gap and owner: Sync coordinator with existing domain owners: partition exact git diff by directory and map commits to recorded ports before proposing any code. Start with config/executor/stream overlap against #5276/#5279/#5354, then provider/auth against #2034 private candidates, UI against #1300/#1067, and CLI/build against Full Review. Each partition needs exact hunks, behavior and tests; unexamined paths remain explicit residuals.

## Grouped bounded next slices

These are proposed evidence corrections for existing owners, not newly assigned implementation work. Stop each slice when it has an exact disposition or a precise remaining test; do not combine them into another broad port.

1. Dependency owner: #5436 manifest/lock compatibility only. Credit deepmerge/Next first; resolve minimatch/eslint separately.
2. Combo/storage owner: #5433 prompt persistence/precedence; #5316 successful-member commitment; #5277 quota preference. Keep three separate offline contracts, preserve API-key/account isolation and consult the UI/auth owners.
3. Compression/Headroom and CLI owners: #5425 retention/isolation decision with #2627; #5423 managed-process/port safety; #5420 explicit supervision contract. No services or foreground worker changes during evidence review.
4. Sign-in/provider owners: #5393 dashboard WebAuthn security design; #5336 quarantine/repair with #2708; #5381/#5342 supported identity/session boundaries; #5343 generic behavior versus admission; #5298 client integration decision; #5269 redemption. Preserve private staging and recorded identity/control-avoidance exclusions.
5. Stream/Codex/error owners: #5349 fragmented/translated placeholder proof; #5324 representation coverage; #5280 generic-error policy; #5279/#5354 remaining Codex/catalog hunks; #5276 first-byte/idle and post-output behavior with #2627. Reuse the completed subports and regression fixtures.
6. Speech/usage and UI owners: #5323 OpenRouter ordering and custom-model persistence; #5322 per-stream timing/persistence; #5335 accepted V5 quota layout comparison. #5321 needs no new catalog implementation.
7. Sync coordinator: partition the remaining 300-path #5276 and 1,208-path #5266 diffs, recording exact overlaps before domain review. These are evidence backlogs, not missing-feature counts. Do not port the sync wholesale or reopen accepted UI delivery.

## Validation

Only the requested documentation check is run for this change. No install, full inventory, browser/e2e, live-provider, supervisor, reset/redemption or service run is authorized by this report. The stripped-environment `timeout 295 node scripts/check-docs.mjs` exited 0 with `Documentation integrity checks passed.` A private per-run HOME, DATA_DIR, TMPDIR and cache were used; publisher/provider credentials were omitted by constructing a fresh environment. `git diff --cached --check` also passed. Historical product-test results above were not rerun.
