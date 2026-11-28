# November 28 exact upstream evidence reconciliation E11

Compared from private worker base `4a3f36a2be99098893f71072309f3dea358600f4` against observed `origin/main` `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`. Census authority is commit `5c099feccd275f45ffc95de63527f5d239049efc`, JSON `proposed_units.E11`, its exact 25 rows and `evidence_catalog`. All assigned heads equal their recorded frozen heads. These pins are the scope; this report does not claim that mutable upstream PR heads were revalidated after the census.

## Method and evidence limits

Read the contributor contract, internal documentation index and tooling guide. Applied the unslop writing skill. CodeGraph query for chatCore failed because this worktree is not initialized; no index, daemon or workstation change was made. Bounded source searches and responsible-file reads were used instead. A git object lookup for #5655 attempted lazy retrieval and reported "not our ref"; no conclusion rests on that failure. Immutable GitHub three-dot raw comparisons subsequently retrieved the exact-base/head patch bodies without the API file-list cap. Per-object byte counts, SHA256 fingerprints and complete path inventories below identify the retrieved responses. Binary bodies are not decoded or visually reviewed.

Complete retrieval is distinct from complete semantic proof. Prior exact-head assessments are reused, current responsible behavior and available offline fixtures are compared, and selected source hunks are inspected. Larger mixed patches still require the listed bounded reviews; no exhaustive line-by-line or behavioral-equivalence claim is made for residual objects. In particular, filenames and titles are not acceptance evidence. Historical test results remain historical. No product test, browser, full suite, live provider or credential operation ran in this task.

## Ownership and state boundaries

Read census tracker evidence for Sign-in #2034, UI #1300 and Full Review #2331, including their claim/correction comments. #2034 distinguishes mock-covered from real-account-verified and keeps staged work distinct. #1300 records bloodf as UI owner and the source-delivered/integrated UI evidence, with remaining acceptance work; this is not authority to redesign these surfaces. #2331 preserves review ownership and exact-head correction history. Some census comments are excerpts, so they cannot prove unstated private behavior.

A fresh read-only open-PR list returned 20 PRs without truncation: #2741, #2689, #2739, #2627, #2738, #2633, #2716, #2705, #2724, #2695, #2737, #2708, #2683, #2680, #2635, #2727, #2725, #2719, #2692 and #2632. Read their census bodies where present. Preserve #2689 provider/native-media staging, #2627 review corrections, #2633 media cancellation, #2727 signatures, #2719/#2725 Bedrock staging, #2705 provider-page/catalog extraction, #2738 dashboard extraction and the web-session refactors. A list entry is not an implementation receipt. No new ownership, PR or issue is created here.

Worker HEAD contains committed private product changes beyond origin/main. Git staging and worktree were clean at entry. It is not a clean main checkout or a released candidate. Responsible-file comparisons show requestDetailsRepo, RequestDetailsTab, fetch/index, buildModelsList, qoder executor, Kiro executor, media pipeline, searchRouting, Dockerfile and the batch route/tests unchanged between observed main and worker HEAD; proxyFetch and imageEdit differ. All current-source statements below refer to worker HEAD unless explicitly marked main. Private image-edit ingress improvements must not be promoted to main evidence. No staged or private branch was activated or merged.

## Counts

25 objects: 1 already present on observed main (#5492), 1 not applicable to the current supported capability contract (#5560), and 23 residual objects. No new ports. Existing partial ports remain credited under their original PRs and heads. Residual does not mean absent or approved for implementation.

## #5655: feat: add opt-in Antigravity desktop BYOK routing and Windows controls

- Source: [5655](https://github.com/decolua/9router/pull/5655), exact head `fa407b2f9e6d807409cbeaffe31e460714ee11bc`, source base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: unresolved.
- Domain owner: Sign-in #2034, MITM/security owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0101-0125.md:29](9router-freeze-pr-dispositions-0101-0125.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:712](1073-nov25-pm.md).

The recovered 36-path patch includes Windows bootstrap/restore, management/profile validation, MITM routing/audit/buffering, translator thinking and Antigravity tool roundtrip changes. This corrects the earlier HTTP-403 evidence limit, but does not approve the new desktop bridge. The installed provider OAuth route and MITM manager are different contracts.

Remaining gap / bounded next target: Separate translator/tool preservation from opt-in desktop policy. Compare thinkingUnified and both Antigravity translators with roundtrip fixtures first; then qualify disabled-by-default host mapping, profile validation and reversible Windows lifecycle in a separate owner-approved slice. Never run setup or change hosts/services in reconciliation.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...fa407b2f9e6d807409cbeaffe31e460714ee11bc). Retrieved 164998 bytes across 36 paths; raw SHA256 `6c8538836a8fe867b780a89064ffb541968bace2f5af09f52d34b74b85f20f93`.

Retrieved path inventory:

- `.gitignore`
- `README.md`
- `cli/scripts/buildMitm.js`
- `docs/ANTIGRAVITY-BYOK.md`
- `examples/antigravity-byok.example.json`
- `examples/antigravity-byok.four-models.example.json`
- `open-sse/translator/concerns/thinkingUnified.js`
- `open-sse/translator/request/antigravity-to-openai.js`
- `open-sse/translator/response/openai-to-antigravity.js`
- `package.json`
- `scripts/antigravity-byok/AntigravityByok.Common.psm1`
- `scripts/antigravity-byok/Bootstrap.ps1`
- `scripts/antigravity-byok/Enable.cmd`
- `scripts/antigravity-byok/Enable.ps1`
- `scripts/antigravity-byok/Manage-Byok.cjs`
- `scripts/antigravity-byok/README.md`
- `scripts/antigravity-byok/Restore.cmd`
- `scripts/antigravity-byok/Restore.ps1`
- `scripts/antigravity-byok/Validate-Profile.cjs`
- `scripts/antigravity-byok/tests/Windows.Helpers.Tests.ps1`
- `scripts/antigravity-byok/tests/management.test.cjs`
- `src/mitm/antigravityAudit.js`
- `src/mitm/antigravityByok.js`
- `src/mitm/bufferedResponse.js`
- `src/mitm/config.js`
- `src/mitm/handlers/antigravity.js`
- `src/mitm/server.js`
- `tests/mitm/antigravityAudit.test.cjs`
- `tests/mitm/antigravityByok.test.cjs`
- `tests/mitm/antigravityHandler.test.cjs`
- `tests/mitm/bufferedResponse.test.cjs`
- `tests/mitm/byokHost.test.cjs`
- `tests/mitm/byokRouting.test.cjs`
- `tests/mitm/upstreamTls.test.cjs`
- `tests/translator/antigravity-tool-roundtrip.test.js`
- `tests/unit/deepseek-thinking-budget.test.js`

## #5626: feat(usage): add MiniMax OAuth reset cards

- Source: [5626](https://github.com/decolua/9router/pull/5626), exact head `b0c0f64c346ed9057d33b19dfe164e6c1e41880f`, source base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Sign-in #2034 usage/reset owner, UI owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0126-0150.md:12](9router-freeze-pr-dispositions-0126-0150.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:718](1073-nov25-pm.md).

The 19-path patch journals international OAuth reset-card inventory/redemption and changes SQL.js flushing, response redaction, shared reset controls and confirmation. Existing MiniMax usage is not proof of redemption recovery or durable account-bound mutation state.

Remaining gap / bounded next target: Qualify account-bound reset state and uncertain/no-retry redemption before UI. Targets are upstream minimax-reset-cards-route, transport, persistence, state and sqljs fixtures, plus shared reset-control rendering. Preserve secrets and other providers reset controls.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...b0c0f64c346ed9057d33b19dfe164e6c1e41880f). Retrieved 158649 bytes across 19 paths; raw SHA256 `4ae1caa03c222f9a39de639f2c769791aa60bc3079fd578d5d56f07e37cd290c`.

Retrieved path inventory:

- `CHANGELOG.md`
- `open-sse/services/minimaxCodeUsage.js`
- `open-sse/services/usage.js`
- `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCredits.js`
- `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js`
- `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/resetProviders/minimax-code-global.js`
- `src/app/api/usage/[connectionId]/minimax-reset-cards/route.js`
- `src/lib/db/adapters/sqljsAdapter.js`
- `src/lib/miniMaxResetState.js`
- `src/lib/providerConnectionResponse.js`
- `src/shared/components/Modal.js`
- `tests/ui/minimax-reset-cards.config.js`
- `tests/ui/minimax-reset-cards.smoke.jsx`
- `tests/unit/minimax-reset-cards-route.test.js`
- `tests/unit/minimax-reset-cards-transport.test.js`
- `tests/unit/minimax-reset-cards.test.js`
- `tests/unit/minimax-reset-persistence.test.js`
- `tests/unit/minimax-reset-sqljs.test.js`
- `tests/unit/minimax-reset-state.test.js`

## #5621: feat(usage): account filter and a filtered totals footer on the Details tab

- Source: [5621](https://github.com/decolua/9router/pull/5621), exact head `caeb89380f49ff54cb23a0d523fe75105b354821`, source base `54a88d0498ffea4e52576950235562ea420dc761`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Usage/storage owner, UI #1300.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0126-0150.md:15](9router-freeze-pr-dispositions-0126-0150.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:721](1073-nov25-pm.md).

Local requestDetailsRepo stores connectionId and can filter it. RequestDetailsTab does not use connectionId or totals; a stored column is not an account-filter/footer implementation. Both files are identical to origin/main. Source adds a redacted connections route and all-filtered-page aggregation through three DB exports.

Remaining gap / bounded next target: Implement only after owner reconciliation: shared WHERE clause, redacted account labels, totals independent of pagination, cache precedence and null aggregate failures. Targets request-details-totals, usage-connections-route and filter-change rendering. Existing metadata display must remain.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/54a88d0498ffea4e52576950235562ea420dc761...caeb89380f49ff54cb23a0d523fe75105b354821). Retrieved 35110 bytes across 9 paths; raw SHA256 `3ba81ce5dbc688be4da0a61ef8cfe1cfb3c6bcc986038489c2e955955b84aeb7`.

Retrieved path inventory:

- `src/app/(dashboard)/dashboard/usage/components/RequestDetailsTab.js`
- `src/app/api/usage/connections/route.js`
- `src/app/api/usage/request-details/route.js`
- `src/lib/db/index.js`
- `src/lib/db/repos/requestDetailsRepo.js`
- `src/lib/requestDetailsDb.js`
- `src/lib/usageDb.js`
- `tests/unit/request-details-totals.test.js`
- `tests/unit/usage-connections-route.test.js`

## #5620: feat(usage): in-dashboard button to obtain an OpenDesign Go Control Key

- Source: [5620](https://github.com/decolua/9router/pull/5620), exact head `57ca33aeccd7595dba81b6dfc61af7d55bb7f199`, source base `54a88d0498ffea4e52576950235562ea420dc761`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: unresolved.
- Domain owner: Sign-in #2034 provider/usage owner, UI owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0126-0150.md:16](9router-freeze-pr-dispositions-0126-0150.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:722](1073-nov25-pm.md).

Source has 19 paths including DeepRelay/OpenDesign identities, device flow, Synthetic registry/quota changes, shared dispatch, icon aliases and binaries. Provider absence cannot exclude the Synthetic and shared behavior. No device enrollment or key issuance was attempted.

Remaining gap / bounded next target: Compare Synthetic quota/registry first using gateway-quota-usage fixtures; separately resolve device poll/cancel/account binding and DeepRelay chat-only admission with opendesign-device-auth, opendesign-usage and deeprelay-provider fixtures. Assets and UI require existing UI owner review.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/54a88d0498ffea4e52576950235562ea420dc761...57ca33aeccd7595dba81b6dfc61af7d55bb7f199). Retrieved 125878 bytes across 19 paths; raw SHA256 `f48f7bf5bebf3814cdb8935d702fb61040613899f78334cc918c25cbf917855f`.

Retrieved path inventory:

- `open-sse/providers/registry/deeprelay.js`
- `open-sse/providers/registry/index.js`
- `open-sse/providers/registry/opendesign-go.js`
- `open-sse/providers/registry/synthetic.js`
- `open-sse/services/usage.js`
- `open-sse/services/usage/deeprelay.js`
- `open-sse/services/usage/opendesign.js`
- `open-sse/services/usage/synthetic.js`
- `public/providers/deeprelay.png`
- `public/providers/synthetic.png`
- `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/OpenDesignKeyButton.js`
- `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js`
- `src/app/api/opendesign/device/route.js`
- `src/lib/opendesignDeviceAuth.js`
- `src/shared/utils/providerIcon.js`
- `tests/unit/deeprelay-provider.test.js`
- `tests/unit/gateway-quota-usage.test.js`
- `tests/unit/opendesign-device-auth.test.js`
- `tests/unit/opendesign-usage.test.js`

## #5619: fix(transport): pin HTTP/1.1 for edge hosts that reset multiplexed h2 streams

- Source: [5619](https://github.com/decolua/9router/pull/5619), exact head `852d81e8319e7bc396a8c179ce9631eafba9db93`, source base `54a88d0498ffea4e52576950235562ea420dc761`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Transport/security owner, Full Review #2331.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0126-0150.md:17](9router-freeze-pr-dispositions-0126-0150.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:723](1073-nov25-pm.md).

Local proxyFetch has DURINDOOR_HAPPY_EYEBALLS_TIMEOUT_MS but no allowH2 host policy; runtimeConfig and proxyFetch differ from this private candidate base in other work. Source adds h2 failure classes, host wildcard/opt-out policy, dispatcher partitioning and h1 retry. Its assertion that a reset proves non-delivery is insufficient for mutation replay.

Remaining gap / bounded next target: Bound slice to explicit direct-host HTTP-version policy and cache keys. Test direct/proxy TLS, wildcard/opt-out and no mutation replay in http2-edge-reset equivalents. Keep existing strict certificate checks, retry boundaries and Happy Eyeballs configuration; no performance claim.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/54a88d0498ffea4e52576950235562ea420dc761...852d81e8319e7bc396a8c179ce9631eafba9db93). Retrieved 11109 bytes across 3 paths; raw SHA256 `9c5e3391a9a9003b019187fb07aba4d5dd21166225ae594f64fa132d7294a91d`.

Retrieved path inventory:

- `open-sse/config/runtimeConfig.js`
- `open-sse/utils/proxyFetch.js`
- `tests/unit/http2-edge-reset.test.js`

## #5615: fix(kiro): update client identity and TLS negotiation

- Source: [5615](https://github.com/decolua/9router/pull/5615), exact head `3885e4ff8c56bbb2cb89474b28c61e4dbf01ebb9`, source base `54a88d0498ffea4e52576950235562ea420dc761`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Sign-in #2034 Kiro owner, transport owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0126-0150.md:20](9router-freeze-pr-dispositions-0126-0150.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:726](1073-nov25-pm.md).

The exact-head #5622 assessment already establishes shared Kiro IDE 1.4.154 identity and default TLS negotiation. Local kiroClient imports the shared identity; proxyFetch has no ecdhCurve override. The ten-path source includes the generic optional override, so identity-only closure is insufficient.

Remaining gap / bounded next target: Preserve the recorded identity port. Decide the optional curve override at the generic dispatcher boundary; test secure/insecure direct/proxy agents and certificate rejection. Do not cite nonexistent proxy-tls-curve-port.test.js or repeat the identity port.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/54a88d0498ffea4e52576950235562ea420dc761...3885e4ff8c56bbb2cb89474b28c61e4dbf01ebb9). Retrieved 19418 bytes across 10 paths; raw SHA256 `36ba7aef2de7de3eea06706838a7b4fc5bc79004122d7b3bdd36f0006301a934`.

Retrieved path inventory:

- `CHANGELOG.md`
- `open-sse/config/kiroClient.js`
- `open-sse/executors/kiro.js`
- `open-sse/providers/registry/kiro.js`
- `open-sse/services/kiroModels.js`
- `open-sse/shared/kiroHeaders.js`
- `open-sse/utils/proxyFetch.js`
- `src/lib/oauth/services/kiro.js`
- `tests/unit/kiro-client-headers.test.js`
- `tests/unit/proxy-keepalive-dead-socket.test.js`

## #5614: docs(skills): add 9router-usage skill for token/cost and per-connection quota

- Source: [5614](https://github.com/decolua/9router/pull/5614), exact head `c054417edade1d14bf5ffcd11bd0298c8de49f28`, source base `54a88d0498ffea4e52576950235562ea420dc761`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Documentation/tooling owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0126-0150.md:21](9router-freeze-pr-dispositions-0126-0150.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:727](1073-nov25-pm.md).

All four paths are usage skill, parent skill, README and root-anchored gitignore. The skill distinguishes dashboard session authentication from /v1 keys and warns against shared cookie jars. Branding alone does not exclude its usage/quota recipe or ignore semantics.

Remaining gap / bounded next target: Adapt a fork-named recipe against existing dashboard APIs without installing a skill or creating credentials. Separately test root-only ignore semantics using offline git check-ignore --no-index cases. Verify commands and auth boundaries with documentation fixtures.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/54a88d0498ffea4e52576950235562ea420dc761...c054417edade1d14bf5ffcd11bd0298c8de49f28). Retrieved 10051 bytes across 4 paths; raw SHA256 `de72227f423c529894066fdbf07923ddfb677f75fe341e2da02e9f3d9ee87108`.

Retrieved path inventory:

- `.gitignore`
- `skills/9router-usage/SKILL.md`
- `skills/9router/SKILL.md`
- `skills/README.md`

## #5607: feat: MITM cache, Responses fix, model fetch, disconnect safety, family UI (v0.5.119)

- Source: [5607](https://github.com/decolua/9router/pull/5607), exact head `ce68ddd452b2ec09f851f458db5d12ff822d13d1`, source base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: unresolved.
- Domain owner: Gateway/stream owner, UI owner, Sign-in discovery owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0126-0150.md:24](9router-freeze-pr-dispositions-0126-0150.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:730](1073-nov25-pm.md).

Reuse historical Responses data-only SSE and Windows Python PATH adaptations, Grok effort, terminal/incomplete assembly and abort evidence. Source also changes family UI/CapacityBadges, Go discovery URL, translations/screenshot, release metadata, MITM key cache and a fixed stream cap. Fixed total cap differs from local activity watchdogs; local manager lacks the source key-derivation cache contract.

Remaining gap / bounded next target: Do not redo recorded ports. Qualify Go account-scoped models URL and family rendering separately. Record explicit decisions for release/i18n/assets; preserve activity budgets and existing MITM secret handling. Targets existing Responses/Windows fixtures plus proposed family-model rendering and Go discovery mocks.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...ce68ddd452b2ec09f851f458db5d12ff822d13d1). Retrieved 42076 bytes across 17 paths; raw SHA256 `a63bb7cd1ce631a7e18f1cf857d09cf36da3af468fcc14da38c4f9c52f31258c`.

Retrieved path inventory:

- `docs/screenshots/family-models.png`
- `open-sse/config/grokCli.js`
- `open-sse/handlers/chatCore.js`
- `open-sse/handlers/chatCore/nonStreamingHandler.js`
- `open-sse/handlers/chatCore/sseToJsonHandler.js`
- `open-sse/providers/registry/grok-cli.js`
- `open-sse/transformer/streamToJsonConverter.js`
- `open-sse/utils/streamHandler.js`
- `package.json`
- `public/i18n/literals/tr.json`
- `src/app/(dashboard)/dashboard/providers/[id]/ModelRow.js`
- `src/app/(dashboard)/dashboard/providers/[id]/page.js`
- `src/app/api/providers/[id]/models/route.js`
- `src/lib/headroom/detect.js`
- `src/mitm/manager.js`
- `src/shared/components/CapacityBadges.js`
- `src/sse/handlers/chat.js`

## #5604: feat(web): add Keenable keyless search and fetch provider

- Source: [5604](https://github.com/decolua/9router/pull/5604), exact head `bf4032749b97459180bc409d853c30c531de4295`, source base `5ae63d22847e07042e235b40e1d926b65e509013`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Search/fetch provider owner, security owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0126-0150.md:25](9router-freeze-pr-dispositions-0126-0150.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:731](1073-nov25-pm.md).

Local fetch/index.js lines 616 onward explicitly implements GET /v1/fetch/public with query max_chars and flat JSON. Source frozen head requires POST with urls/content.max_chars and results[0]. Local file is identical to main. Earlier port head 9e9a189f150970d2a37a419af79708f055a44716 does not close this newer contract.

Remaining gap / bounded next target: Bound correction to POST/results fetch fixtures; assess code-point truncation and no-auth web discovery separately using v1-models-noauth-web. Keep fixed endpoint/SSRF safeguards, generated registry workflow and empty failure baseline. No live endpoint claim.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...bf4032749b97459180bc409d853c30c531de4295). Retrieved 24226 bytes across 11 paths; raw SHA256 `232580465ca62683dc0de9fc60e51da3bf95aa256d03d49694f382c92707b76f`.

Retrieved path inventory:

- `open-sse/handlers/fetch/index.js`
- `open-sse/handlers/search/callers.js`
- `open-sse/handlers/search/normalizers.js`
- `open-sse/providers/registry/index.js`
- `open-sse/providers/registry/keenable.js`
- `skills/9router-web-fetch/SKILL.md`
- `skills/9router-web-search/SKILL.md`
- `src/app/api/v1/models/route.js`
- `tests/__baseline__/alias-baseline.json`
- `tests/unit/keenable-web-provider.test.js`
- `tests/unit/v1-models-noauth-web.test.js`

## #5587: chore(docker): shrink build context and avoid recursive chown layer

- Source: [5587](https://github.com/decolua/9router/pull/5587), exact head `3debae36da2e4686912ebb4b76f9c1db79a7e54b`, source base `1339107e624d1ab150c6a0c2c2ee22caa7e9db2f`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Packaging/container owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0126-0150.md:29](9router-freeze-pr-dispositions-0126-0150.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:735](1073-nov25-pm.md).

Both-path source concerns build-context exclusions and ownership/copy behavior. Local Dockerfile still copies standalone root-owned and recursively chowns /app at line 60, then handles mounted directories in its entrypoint. It is identical to main.

Remaining gap / bounded next target: Qualify COPY ownership and narrow directory ownership using a disposable builder under packaging ownership. Check standalone dependency closure, website branding input, symlink failure semantics and mounted data before removing copies/chown. Do not infer size or speed gains and do not give candidate code Docker control.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1339107e624d1ab150c6a0c2c2ee22caa7e9db2f...3debae36da2e4686912ebb4b76f9c1db79a7e54b). Retrieved 4260 bytes across 2 paths; raw SHA256 `9018ccee36526889a3e5ff2cb50a45b62dba77033d6956f8074912917a11d32a`.

Retrieved path inventory:

- `.dockerignore`
- `Dockerfile`

## #5566: fix(catalog): alias models.dev ollama-cloud to local ollama id; refresh stale Ollama Cloud model list

- Source: [5566](https://github.com/decolua/9router/pull/5566), exact head `e2740cb98f51616f0b0fda84d668ec1e84f7cbca`, source base `1339107e624d1ab150c6a0c2c2ee22caa7e9db2f`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: unresolved.
- Domain owner: Catalog/provider owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0126-0150.md:33](9router-freeze-pr-dispositions-0126-0150.md).
Prior exact evidence: [internal/docs/port-reports/1072-model-catalog-residuals.md:5](1072-model-catalog-residuals.md).

Reuse #2069 / b7a8367c2c metadata alias adaptation from the exact-head report. shared-model-metadata fixtures protect metadata without granting availability. Source has three paths, including static Ollama model replacement and scope tests; local fork sync is not source modelCatalog/sync.js.

Remaining gap / bounded next target: Compare every removed/new static Ollama ID and seed against registry/ollama.js. Offline catalog fixtures must distinguish hosted metadata, local Ollama service kind, discoverability and routability. Do not port a dated static list as entitlement evidence.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1339107e624d1ab150c6a0c2c2ee22caa7e9db2f...e2740cb98f51616f0b0fda84d668ec1e84f7cbca). Retrieved 6111 bytes across 3 paths; raw SHA256 `2f5486ad06fe03ba5398ff3b5bcc0e71e3b0c333e2bd63b773539123cfafafb9`.

Retrieved path inventory:

- `open-sse/providers/registry/ollama.js`
- `src/lib/modelCatalog/sync.js`
- `tests/unit/model-catalog-scope.test.js`

## #5562: feat(stream): resolve reasoning-model stream stall and phase watchdog…

- Source: [5562](https://github.com/decolua/9router/pull/5562), exact head `ac7ceffcfd038a56a5447286556cd8d4e3d4b82b`, source base `1339107e624d1ab150c6a0c2c2ee22caa7e9db2f`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: unresolved.
- Domain owner: Streaming/combo owner, Full Review #2331.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0126-0150.md:35](9router-freeze-pr-dispositions-0126-0150.md).
Prior exact evidence: [internal/docs/port-reports/1072-provider-transport-residuals.md:8](1072-provider-transport-residuals.md).

Reuse reasoning-progress/replay-boundary and first-chunk timeout evidence. Source eight-path patch adds single-budget phase semantics, an Antigravity 600s override, combo trigger/log propagation, empty-failover reasoning detection and zero-byte timeout classification. Local phase budgets deliberately separate TTFT and stall.

Remaining gap / bounded next target: Make the timeout-policy decision before implementation. Compare trigger/end/error behavior with combo-empty-failover and stream-watchdog-phases equivalents, preserving stream-first-chunk-timeout coverage. No live prefill or latency claim and no silent 600s override.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1339107e624d1ab150c6a0c2c2ee22caa7e9db2f...ac7ceffcfd038a56a5447286556cd8d4e3d4b82b). Retrieved 29034 bytes across 8 paths; raw SHA256 `ac0eb05c691a5cc65c60ac3e60c29ebe2a5c764bc25a6d3492053e4d161181c1`.

Retrieved path inventory:

- `open-sse/config/runtimeConfig.js`
- `open-sse/providers/registry/antigravity.js`
- `open-sse/services/combo.js`
- `open-sse/services/emptyFailover.js`
- `open-sse/translator/schema/streamEvents.js`
- `open-sse/utils/streamHandler.js`
- `tests/unit/combo-empty-failover.test.js`
- `tests/unit/stream-watchdog-phases.test.js`

## #5560: feat(codex): add GPT-6.1 [1m] variants and route extended-context requests

- Source: [5560](https://github.com/decolua/9router/pull/5560), exact head `4ff46a80543252fff232e8c857567f29f1162064`, source base `1339107e624d1ab150c6a0c2c2ee22caa7e9db2f`.
- Disposition: **not applicable**. Prior recorded disposition: unresolved.
- Domain owner: Sign-in #2034 Codex catalog owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0151-0175.md:7](9router-freeze-pr-dispositions-0151-0175.md).
Prior exact evidence: [internal/docs/port-reports/1072-codex-catalog-after-account-isolation.md:9](1072-codex-catalog-after-account-isolation.md).

Exact-head prior assessment documents existing routable marker decoding, upstreamModelId resolution and evidence-bound Claude marker projection. Source 872000 extended window is unverified even in its own account notes; local capability sourcing differs. Do not advertise new [1m] rows without provider/window evidence.

Remaining gap / bounded next target: No current port: retain local marker decoding and sourced catalog limits. A future capability claim requires account-specific wire/window evidence and offline marker/base-model tests. This exclusion is about unsupported advertisement, not global Codex parity.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1339107e624d1ab150c6a0c2c2ee22caa7e9db2f...4ff46a80543252fff232e8c857567f29f1162064). Retrieved 6398 bytes across 4 paths; raw SHA256 `dc518b2b642dd0d1a15060a07c6bbdbf92251d886526bdd36fdf5715a923f78e`.

Retrieved path inventory:

- `open-sse/providers/capabilities.js`
- `open-sse/providers/registry/codex.js`
- `src/sse/handlers/chat.js`
- `tests/unit/codex-extended-context.mjs`

## #5548: feat(images): add OpenAI-compatible /v1/images/edits endpoint

- Source: [5548](https://github.com/decolua/9router/pull/5548), exact head `03753fde62338efacf83deb9c8ecd18f651a110a`, source base `1339107e624d1ab150c6a0c2c2ee22caa7e9db2f`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Sign-in #2034 media owner; draft #2689.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0151-0175.md:8](9router-freeze-pr-dispositions-0151-0175.md).
Prior exact evidence: [internal/docs/port-reports/1072-current-media-route-residuals.md:7](1072-current-media-route-residuals.md).

The existing /v1/images/edits handler is real and uses provider-native imageEditCore, media admission/accounting and FormData. Main already has the route; private HEAD additionally bounds raw uploads and validates JSON sources. Core reads image and images, whereas source accepts image[] and normalizes to generation JSON, rejects masks and sniffs bytes. Existing image-generation/media-route fixtures do not prove every source ingress case.

Remaining gap / bounded next target: Do not add another endpoint or overwrite draft #2689. Media owner should compare image[], masks/file IDs, sniffing and pre-buffer admission in a bounded ingress matrix against image-edits-endpoint fixtures. Preserve native edit adapters and account/key/uncertain-work policy; keep private improvements separate from main evidence.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1339107e624d1ab150c6a0c2c2ee22caa7e9db2f...03753fde62338efacf83deb9c8ecd18f651a110a). Retrieved 12799 bytes across 3 paths; raw SHA256 `af43e33fc389602d3a24e07da48eab40777f53e39c46427b5d2ff3cceed4a1a3`.

Retrieved path inventory:

- `src/app/api/v1/images/edits/route.js`
- `src/sse/handlers/imageEdits.js`
- `tests/unit/image-edits-endpoint.test.js`

## #5547: feat(connections): separate media pools from the LLM pool per connection

- Source: [5547](https://github.com/decolua/9router/pull/5547), exact head `540ba56b6f3b9ab88b04b70424859ed1a0ca3ec7`, source base `1339107e624d1ab150c6a0c2c2ee22caa7e9db2f`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Sign-in #2034 media owner, UI #1300.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0151-0175.md:9](9router-freeze-pr-dispositions-0151-0175.md).
Prior exact evidence: [internal/docs/port-reports/1072-media-and-detail-residuals.md:6](1072-media-and-detail-residuals.md).

Source persists disabledKinds and adds per-kind card/API selection across media and chat. Local imageEdit uses the shared media pipeline, which is identical to main, while auth retains key-scoped provider selection. Neither shared component reuse nor global isActive establishes per-kind pool equivalence.

Remaining gap / bounded next target: Qualify save-to-dispatch disabledKinds filtering for every media kind including imageEdit, quota preflight and API-key allow-lists. Use offline pool-selection/API/UI fixtures and unchanged chat routing. Reconcile private media staging before planning UI changes.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1339107e624d1ab150c6a0c2c2ee22caa7e9db2f...540ba56b6f3b9ab88b04b70424859ed1a0ca3ec7). Retrieved 18463 bytes across 13 paths; raw SHA256 `c55c670952280e252b0cffe7e0556444ae6a54ba73f5dc4257773ab54427afaf`.

Retrieved path inventory:

- `src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/page.js`
- `src/app/(dashboard)/dashboard/providers/components/ConnectionsCard.js`
- `src/shared/constants/providers.js`
- `src/sse/handlers/embeddings.js`
- `src/sse/handlers/fetch.js`
- `src/sse/handlers/imageGeneration.js`
- `src/sse/handlers/search.js`
- `src/sse/handlers/stt.js`
- `src/sse/handlers/tts.js`
- `src/sse/handlers/videoGeneration.js`
- `src/sse/services/auth.js`
- `tests/unit/connection-service-kind-pools.test.js`
- `tests/unit/fetch-success-clears-account.test.js`

## #5515: feat(providers): add JembatanAI provider

- Source: [5515](https://github.com/decolua/9router/pull/5515), exact head `0e452030a934914397959c180b3d212a0496dd75`, source base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: unresolved.
- Domain owner: Sign-in #2034 provider admission owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0151-0175.md:15](9router-freeze-pr-dispositions-0151-0175.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:750](1073-nov25-pm.md).

Nine-path source adds jembatanai at freeai.jembatanai.com/v1/chat/completions with an explicit model roster, discovery/test changes, icon and generated/baseline/snapshot changes. A new model list is not evidence of current availability or safe alias admission.

Remaining gap / bounded next target: Decide identity/service contract first, then mock discovery, chat URL/headers and alias collision behavior with jembatanai-provider fixtures. Generate registry index if later admitted. Never copy upstream failure-baseline additions or describe provider absence alone as not applicable.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...0e452030a934914397959c180b3d212a0496dd75). Retrieved 11302 bytes across 9 paths; raw SHA256 `8d6c7dbbdce6f42f7c54206ffc27f5e5eb992392c5d8625dad187a4b31923884`.

Retrieved path inventory:

- `open-sse/providers/registry/index.js`
- `open-sse/providers/registry/jembatanai.js`
- `public/providers/jembatanai.png`
- `src/app/api/providers/[id]/models/route.js`
- `src/app/api/providers/[id]/test/testUtils.js`
- `tests/__baseline__/alias-baseline.json`
- `tests/__baseline__/providers-baseline.json`
- `tests/translator/__snapshots__/golden-url-header.test.js.snap`
- `tests/unit/jembatanai-provider.test.js`

## #5511: feat(codex): serve the live model catalog with a persisted snapshot

- Source: [5511](https://github.com/decolua/9router/pull/5511), exact head `035e75c56c7990cf55bf9822f9b86ca59450e26a`, source base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Sign-in #2034 Codex catalog owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0151-0175.md:16](9router-freeze-pr-dispositions-0151-0175.md).
Prior exact evidence: [internal/docs/port-reports/1072-codex-catalog-after-account-isolation.md:8](1072-codex-catalog-after-account-isolation.md).

Local buildModelsList is identical to main; exact-head catalog report records existing Codex envelope/identity and account-scoped saved discovery, but first-active live resolution and provider-wide snapshot still need qualification. Source global snapshot plus /v1/codex/models is not account-safe equivalent behavior.

Remaining gap / bounded next target: Bound slice to caller-eligible Codex model resolution and optional client metadata pass-through. Test two accounts, key restrictions, stale/replaced credentials, snapshot isolation and missing client fields. Reuse #2133 account work, never transplant global merge or expose another plan catalog.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...035e75c56c7990cf55bf9822f9b86ca59450e26a). Retrieved 34938 bytes across 4 paths; raw SHA256 `2e5fe9fe680616a09260ae5514fa8786102f9a6e18a18982d6336fad9c5f9952`.

Retrieved path inventory:

- `open-sse/services/codexCatalog.js`
- `src/app/api/v1/codex/models/route.js`
- `src/app/api/v1/models/route.js`
- `tests/unit/codex-catalog.test.js`

## #5496: fix(translator): support claude code web search through codex

- Source: [5496](https://github.com/decolua/9router/pull/5496), exact head `f5b26e176836a8b000e0279833fdb171524ac1cb`, source base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: unresolved.
- Domain owner: Codex/translator owner, Full Review #2331.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0151-0175.md:21](9router-freeze-pr-dispositions-0151-0175.md).
Prior exact evidence: [internal/docs/port-reports/1072-9r-codex-claude-search-5496.md:6](1072-9r-codex-claude-search-5496.md).

Native Claude search, Responses terminal output and Anthropic tool preservation have separate recorded ports. Current searchRouting explicitly allows supported native Claude routes and the supported Codex Responses search type, rejects unenforceable controls and other routes. It is identical to main; it does not establish general forced-function validation.

Remaining gap / bounded next target: Keep the recorded ports. Compare generic forced tool-choice name/schema validation against exact source hunks with invalid forced-choice tests, apart from native search. Preserve tool IDs, thinking/error blocks and imported translator registration. No new search implementation implied.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...f5b26e176836a8b000e0279833fdb171524ac1cb). Retrieved 40452 bytes across 15 paths; raw SHA256 `a269e96f4cfbfb52bd457ecfe91221a604c29ffba40081715af122f49cd46e2c`.

Retrieved path inventory:

- `gitbook/content/en/integration/claude-code.md`
- `open-sse/executors/codex.js`
- `open-sse/handlers/chatCore.js`
- `open-sse/handlers/chatCore/sseToJsonHandler.js`
- `open-sse/transformer/streamToJsonConverter.js`
- `open-sse/translator/concerns/search.js`
- `open-sse/translator/concerns/searchRouting.js`
- `open-sse/translator/formats/claude.js`
- `open-sse/translator/index.js`
- `open-sse/translator/request/claude-to-openai.js`
- `open-sse/translator/request/openai-responses.js`
- `open-sse/translator/response/responses-to-claude.js`
- `open-sse/translator/schema/blocks.js`
- `open-sse/utils/stream.js`
- `open-sse/utils/usageTracking.js`

## #5492: fix(providers): align batch tests with dashboard provider groups

- Source: [5492](https://github.com/decolua/9router/pull/5492), exact head `b241d41652a806b7cbd16f1c96110fafedb4022a`, source base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`.
- Disposition: **already present**. Prior recorded disposition: unresolved.
- Domain owner: Provider dashboard testing owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0151-0175.md:22](9router-freeze-pr-dispositions-0151-0175.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:757](1073-nov25-pm.md).

Complete two-path diff changes runtime grouping and its tests, correcting the old test-only/endpoint-absent description. Local getAuthGroup prioritizes FREE_PROVIDERS/FREE_TIER_PROVIDERS, then OAUTH_PROVIDERS, then credential type, with provider/all/compatible selection retained. Both route and provider-batch-test-groups.test.js are identical to main. Six existing tests assert literal selected account IDs, inactive exclusion and summaries.

Remaining gap / bounded next target: Already present by source and test inspection. No implementation or test rerun required here. Existing test references upstream #2680; that older source attribution does not prevent comparing the exact #5492 behavior. No fresh passing receipt is claimed.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...b241d41652a806b7cbd16f1c96110fafedb4022a). Retrieved 5633 bytes across 2 paths; raw SHA256 `e758905f302639d2fa453b98d6e4ba0c16fd0bd59d612f65d81bfa208ec93f1f`.

Retrieved path inventory:

- `src/app/api/providers/test-batch/route.js`
- `tests/unit/provider-batch-test-groups.test.js`

## #5476: feat(qoder): long context over gRPC, token recovery, billing UX, and working image input

- Source: [5476](https://github.com/decolua/9router/pull/5476), exact head `19a7d87d12dc46e9cf506a56d6c04a0902c0a020`, source base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: unresolved.
- Domain owner: Sign-in #2034 Qoder owner, transport/packaging owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0151-0175.md:27](9router-freeze-pr-dispositions-0151-0175.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:762](1073-nov25-pm.md).

Complete retrieval shows 34 paths covering optional gRPC, proto/context tiers, images, token lifecycle, billing cooldowns, catalog, Docker/dependencies and many fixtures. Existing qoder.js is identical to main and local qoder billing, queue replay, catalog-image and sign-in suites protect distinct behavior. Earlier transport-absence exclusion cannot close the mixed patch.

Remaining gap / bounded next target: Split optional gRPC/context/protobuf closure from token recovery/billing and image upload shape. Targets qoder-grpc-transport/proto/context-tier, job-token-lifecycle/login-expired-retry/proxy-replay and image-upload-shape/vision-source-gate equivalents. Preserve single-account replay constraints, proxy routing and free-tier policy; no upstream timing results adopted.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...19a7d87d12dc46e9cf506a56d6c04a0902c0a020). Retrieved 191584 bytes across 34 paths; raw SHA256 `d729472b53f7e293ad838ca17ec437914b939cafc2bdeb32566af476e16c2711`.

Retrieved path inventory:

- `CHANGELOG.md`
- `Dockerfile`
- `open-sse/config/errorConfig.js`
- `open-sse/executors/qoder-grpc.js`
- `open-sse/executors/qoder.js`
- `open-sse/providers/capabilities.js`
- `open-sse/providers/registry/qoder-cn.js`
- `open-sse/providers/registry/qoder.js`
- `open-sse/services/qoderModels.js`
- `open-sse/shared/qoder/attachments.js`
- `open-sse/shared/qoder/chat-proto.js`
- `open-sse/shared/qoder/constants.js`
- `open-sse/shared/qoder/contextTier.js`
- `open-sse/shared/qoder/proto/chat.proto`
- `package.json`
- `src/app/api/models/route.js`
- `tests/unit/helpers/mockUndiciFetch.js`
- `tests/unit/qoder-billing-body-preserved.test.js`
- `tests/unit/qoder-billing-quota-message.test.js`
- `tests/unit/qoder-context-tier.test.js`
- `tests/unit/qoder-context-window.test.js`
- `tests/unit/qoder-grpc-proto.test.js`
- `tests/unit/qoder-grpc-transport.test.js`
- `tests/unit/qoder-image-upload-shape.test.js`
- `tests/unit/qoder-job-token-lifecycle.test.js`
- `tests/unit/qoder-login-expired-retry.test.js`
- `tests/unit/qoder-model-config-source.test.js`
- `tests/unit/qoder-model-name-resolution.test.js`
- `tests/unit/qoder-proxy-replay.test.js`
- `tests/unit/qoder-registry-labels.test.js`
- `tests/unit/qoder-slow-first-frame.test.js`
- `tests/unit/qoder-static-models.test.js`
- `tests/unit/qoder-stream-first-headers.test.js`
- `tests/unit/qoder-vision-source-gate.test.js`

## #5467: feat(providers): bulk model sync with leaderboard filter + library cleanup

- Source: [5467](https://github.com/decolua/9router/pull/5467), exact head `5de5a078515950e7fcab656fafcb30c454eff362`, source base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Catalog/sync and ranking owner, UI owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0151-0175.md:28](9router-freeze-pr-dispositions-0151-0175.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:763](1073-nov25-pm.md).

Complete retrieval shows 51 paths, including rankings/bindings/decision repositories, provider sync, destructive cleanup, parsers, outbound proxy and UI. Existing registry discovery is not proof of ranking-filtered sync or deletion authorization. Source shares 38-path ranking scope with #5466.

Remaining gap / bounded next target: One shared ranking evidence slice with #5466, then a separate dry-run cleanup/sync decision slice. Require approved snapshot, exact model bindings, freshness/failure policy and deletion preview/confirmation. Targets sync-models-filter, models-cleanup, sync-filter-decisions-repo, ranking-bindings and parser fixtures. Do not duplicate ranking infrastructure.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...5de5a078515950e7fcab656fafcb30c454eff362). Retrieved 332171 bytes across 51 paths; raw SHA256 `867de618ec151b6a37ea5240f5337ae38f4bbd673821399e431d91bdc4544dd9`.

Retrieved path inventory:

- `src/app/(dashboard)/dashboard/combos/page.js`
- `src/app/(dashboard)/dashboard/providers/components/CleanModelsModal.js`
- `src/app/(dashboard)/dashboard/providers/components/SyncModelsModal.js`
- `src/app/(dashboard)/dashboard/providers/page.js`
- `src/app/api/aa/rank/route.js`
- `src/app/api/aa/rankings/route.js`
- `src/app/api/aihot/leaderboard-models/route.js`
- `src/app/api/models/cleanup-non-leaderboard/route.js`
- `src/app/api/providers/[id]/models/route.js`
- `src/app/api/providers/sync-models/decisions/route.js`
- `src/app/api/providers/sync-models/route.js`
- `src/lib/aa/match.js`
- `src/lib/aa/parse.js`
- `src/lib/aa/presets.js`
- `src/lib/aa/store.js`
- `src/lib/aihot/leaderboardScraper.js`
- `src/lib/aihot/modelMatcher.js`
- `src/lib/db/index.js`
- `src/lib/db/repos/aliasRepo.js`
- `src/lib/db/repos/rankingBindingsRepo.js`
- `src/lib/db/repos/syncFilterDecisionsRepo.js`
- `src/lib/localDb.js`
- `src/lib/network/initOutboundProxy.js`
- `src/lib/providerModels/classify.js`
- `src/lib/providerModels/fetchModels.js`
- `src/lib/rankings/bradleyTerry.js`
- `src/lib/rankings/budget.js`
- `src/lib/rankings/composite.js`
- `src/lib/rankings/eqbench.js`
- `src/lib/rankings/identity.js`
- `src/lib/rankings/livebench.js`
- `src/lib/rankings/lmarena.js`
- `src/lib/rankings/store.js`
- `src/models/index.js`
- `src/shared/components/ComboRankingBar.js`
- `src/shared/components/RankingBindRow.js`
- `tests/unit/aa-autobind.test.js`
- `tests/unit/aa-rankings.test.js`
- `tests/unit/aihot-leaderboard-scraper.test.js`
- `tests/unit/aihot-model-matcher.test.js`
- `tests/unit/livebench-parse.test.js`
- `tests/unit/lmarena-parse.test.js`
- `tests/unit/models-cleanup.test.js`
- `tests/unit/provider-model-classify.test.js`
- `tests/unit/provider-model-listing.test.js`
- `tests/unit/ranking-bindings.test.js`
- `tests/unit/rankings-bradley-terry.test.js`
- `tests/unit/rankings-composite.test.js`
- `tests/unit/rankings-identity.test.js`
- `tests/unit/sync-filter-decisions-repo.test.js`
- `tests/unit/sync-models-filter.test.js`

## #5466: feat(combos): order combo models by aihot.news leaderboard presets

- Source: [5466](https://github.com/decolua/9router/pull/5466), exact head `93239483eaf3e42fd36cf8f80d875826f949b7a0`, source base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Combo/ranking owner, UI owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0151-0175.md:29](9router-freeze-pr-dispositions-0151-0175.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:764](1073-nov25-pm.md).

Source has 38 paths, not just combo reorder: multiple ranking sources, parsers, stores, bindings, provider fetching and shared components. Upstream insertion of ComboRankingBar does not establish compatible Jev semantics or model identity.

Remaining gap / bounded next target: Share ranking snapshot/binding qualification with #5467. Then test stable ties, stale/missing rankings, exact ID mapping, member/weight preservation and no unintended dispatch change in combo-management equivalents. Keep local Jev routing and avoid opportunistic scraping or automatic member deletion.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...93239483eaf3e42fd36cf8f80d875826f949b7a0). Retrieved 255872 bytes across 38 paths; raw SHA256 `302bb42cb39c4cad2fcaa007deb6fcc37aa739488575f2b31f0d4012e88a4500`.

Retrieved path inventory:

- `src/app/(dashboard)/dashboard/combos/page.js`
- `src/app/api/aa/rank/route.js`
- `src/app/api/aa/rankings/route.js`
- `src/app/api/aihot/leaderboard-models/route.js`
- `src/app/api/providers/[id]/models/route.js`
- `src/lib/aa/match.js`
- `src/lib/aa/parse.js`
- `src/lib/aa/presets.js`
- `src/lib/aa/store.js`
- `src/lib/aihot/leaderboardScraper.js`
- `src/lib/aihot/modelMatcher.js`
- `src/lib/db/index.js`
- `src/lib/db/repos/rankingBindingsRepo.js`
- `src/lib/localDb.js`
- `src/lib/network/initOutboundProxy.js`
- `src/lib/providerModels/fetchModels.js`
- `src/lib/rankings/bradleyTerry.js`
- `src/lib/rankings/budget.js`
- `src/lib/rankings/composite.js`
- `src/lib/rankings/eqbench.js`
- `src/lib/rankings/identity.js`
- `src/lib/rankings/livebench.js`
- `src/lib/rankings/lmarena.js`
- `src/lib/rankings/store.js`
- `src/models/index.js`
- `src/shared/components/ComboRankingBar.js`
- `src/shared/components/RankingBindRow.js`
- `tests/unit/aa-autobind.test.js`
- `tests/unit/aa-rankings.test.js`
- `tests/unit/aihot-leaderboard-scraper.test.js`
- `tests/unit/aihot-model-matcher.test.js`
- `tests/unit/livebench-parse.test.js`
- `tests/unit/lmarena-parse.test.js`
- `tests/unit/provider-model-listing.test.js`
- `tests/unit/ranking-bindings.test.js`
- `tests/unit/rankings-bradley-terry.test.js`
- `tests/unit/rankings-composite.test.js`
- `tests/unit/rankings-identity.test.js`

## #5465: feat(models): measure real model capability with probe requests

- Source: [5465](https://github.com/decolua/9router/pull/5465), exact head `5bc8e08ad0b329cde7520f9fc08f2641f1639f9a`, source base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: port candidate.
- Domain owner: Model-test/account policy owner, Full Review #2331.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0151-0175.md:30](9router-freeze-pr-dispositions-0151-0175.md).
Prior exact evidence: [internal/docs/port-reports/1072-on-demand-model-capability-probe.md:7](1072-on-demand-model-capability-probe.md).

Exact-head probe report explicitly withdrew a partial tools-only adaptation. Current /api/models/test restricts explicit connection pins to operator sessions and calls pingModelByKind; one local fetch can still cause internal refresh/retry/fallback. Source adds probe route, persistent results, scheduling/filtering and badges, not merely that existing test action.

Remaining gap / bounded next target: Define authorized account selection and end-to-end single-attempt dispatch before capability results. Offline tests must reach executor boundary, distinguish inconclusive errors, and avoid capability filters stripping the probe input. Scheduling/retries/picker persistence require separate decisions; no live sweep or capability admission in this unit.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...5bc8e08ad0b329cde7520f9fc08f2641f1639f9a). Retrieved 70465 bytes across 11 paths; raw SHA256 `211249a56ec0ee3cb50d3104beec6843c3f930943f871446e8f523bddd6d188f`.

Retrieved path inventory:

- `src/app/api/models/probe/capabilityProbe.js`
- `src/app/api/models/probe/route.js`
- `src/lib/probe/filters.js`
- `src/lib/probe/store.js`
- `src/shared/components/ModelSelectModal.js`
- `src/shared/components/ProbeBadge.js`
- `src/shared/components/index.js`
- `src/shared/hooks/useModelProbes.js`
- `tests/unit/probe-filters.test.js`
- `tests/unit/probe-scheduler.test.js`
- `tests/unit/probe-store.test.js`

## #5452: feat(providers): batch active, disable all models and free only button in provider models management

- Source: [5452](https://github.com/decolua/9router/pull/5452), exact head `f3cb0632a6fa27bf5849b0c8b4a59460a93a1e0c`, source base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: Port candidate.
- Domain owner: Provider model management owner, UI owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0176-0200.md:11](9router-freeze-pr-dispositions-0176-0200.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:769](1073-nov25-pm.md).

Fresh complete diff has nine paths. This corrects the older report inventory count of ten without changing its gap. Changes cover bulk actions, disabled/custom delete/restore semantics, both catalogs, free classifier/export and vi/zh-CN strings. Existing disabled-model controls alone do not prove alias-aware bulk semantics.

Remaining gap / bounded next target: Bound slice to selected provider/model IDs, alias merging, restore versus deletion and persistence with unrelated rows unchanged. Offline tests should cover free-word boundaries and disabled custom visibility in both catalogs before UI integration. Coordinate provider page extraction #2705 and #2738.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...f3cb0632a6fa27bf5849b0c8b4a59460a93a1e0c). Retrieved 20733 bytes across 9 paths; raw SHA256 `da44ccb34223d0eae8d17ffa3b6e4b7f673d8cbeb23650b5679d7c3aea5920f6`.

Retrieved path inventory:

- `public/i18n/literals/vi.json`
- `public/i18n/literals/zh-CN.json`
- `src/app/(dashboard)/dashboard/providers/[id]/ModelRow.js`
- `src/app/(dashboard)/dashboard/providers/[id]/page.js`
- `src/app/api/models/disabled/route.js`
- `src/app/api/models/route.js`
- `src/app/api/v1/models/route.js`
- `src/shared/utils/index.js`
- `src/shared/utils/isFreeModel.js`

## #5437: feat: add Kiro executor for handling SSE streams and tool calls in open-sse

- Source: [5437](https://github.com/decolua/9router/pull/5437), exact head `37de46a1b866338f39ef98ca61e80e6f7b387b52`, source base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`.
- Disposition: **residual, retain prior partial evidence**. Prior recorded disposition: Unresolved.
- Domain owner: Sign-in #2034 Kiro/translator owner.

Prior exact evidence: [internal/docs/port-reports/9router-freeze-pr-dispositions-0176-0200.md:15](9router-freeze-pr-dispositions-0176-0200.md).
Prior exact evidence: [internal/docs/port-reports/1073-nov25-pm.md:773](1073-nov25-pm.md).

Complete one-file diff parses tool input as object JSON then unwraps only input.calls[0]. Local completeKiroToolCallWrapper validates complete fragmented input and preserves pending.inputText; executor separately processes batched toolUseEvent entries. Local wrapper fixture imports registerAll. Source first-call truncation must not replace this behavior.

Remaining gap / bounded next target: Retain complete-wrapper validation and establish explicit nested multi-call ID/order/argument fixtures before any normalization change. Existing wrapper evidence does not itself prove full nested-list semantic projection. Invalid/mixed/duplicate/truncated wrapper behavior must remain bounded; no claim of whole Kiro parity.

Exact comparison: [base...head](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...37de46a1b866338f39ef98ca61e80e6f7b387b52). Retrieved 1643 bytes across 1 paths; raw SHA256 `3d0ccd50708b31cc68baecce6a8d114d715795ce1d5c25cf5db2689ee75868ee`.

Retrieved path inventory:

- `open-sse/executors/kiro.js`

## Grouped bounded next slices

These are proposed evidence/correction slices for existing owners, not new assignments or permission to implement. Stop each slice after its stated behavior and offline proof are resolved.

1. **Transport and streaming**: #5619 host HTTP-version/cache policy and mutation replay; #5615 optional TLS override while retaining identity work; #5562 phase-budget decision. Keep these distinct from #2727 signatures and #2716 SSE decode refactoring. Require direct/proxy TLS and phase/replay fixtures before accepting code.
2. **Usage and account-bound mutations**: #5626 reset journal/no-retry recovery; #5621 redacted connection filters and all-page totals; #5620 Synthetic quota first, then separate device/provider admission. Shared UI controls stay under the UI owner.
3. **Provider contracts and catalog isolation**: #5604 POST/results fetch and separate discovery/truncation; #5566 hosted metadata versus static Ollama roster; #5511 scoped Codex catalog/client metadata; #5515 identity/model admission. #5560 has no authorized capability addition. Preserve recorded #2069/#2133 adaptations.
4. **Media and selection**: #5548 ingress compatibility matrix, then #5547 per-kind save-to-dispatch pools. Coordinate #2689 and #2633 first. Preserve native adapters, selected credentials, quota/key restrictions, accounting and uncertain-work semantics. Do not duplicate the edits endpoint.
5. **Translator and desktop boundaries**: #5496 forced-function validation alone; #5437 complete nested multi-call projection; #5655 translator/tool behavior separately from desktop Windows bridge. Preserve existing native-search, terminal-output and wrapper ports. Windows setup needs lifecycle qualification, not execution by this worker.
6. **Qoder**: #5476 split into optional gRPC/context/dependency closure, recovery/billing and image upload. Compare each with existing Qoder account/proxy/replay fixtures. Existing sign-in coverage does not prove the new transport.
7. **Ranking and model management**: #5466/#5467 share one snapshot/binding review; separate sync decisions and destructive cleanup; #5452 bulk model state; #5465 authorized single-attempt probing before persistence/scheduling. No live rankings fetch, sweeps or destructive catalog cleanup. Coordinate provider-page refactors and preserve Jev strategy semantics.
8. **Packaging and operator documentation**: #5587 container context/ownership/runtime closure belongs to packaging and disposable-builder verification; #5614 recipe and ignore behavior belong to documentation/tooling. #5607 family rendering/Go discovery remains separate from its already-recorded protocol/Windows ports and architecture-specific cache/cap differences.

## Validation

The requested `timeout 295 node scripts/check-docs.mjs` passed with exit 0 and "Documentation integrity checks passed." It ran with an allow-listed environment containing PATH, LANG and CI plus private HOME, DATA_DIR, TMPDIR, XDG_CACHE_HOME and npm cache directories. Provider/publisher credentials were absent from the child environment; temporary directories were removed after the check. No baseline additions, installs, product edits, runtime/service changes, issue writes, push, PR or merge occurred. No global parity conclusion follows from this reconciliation.
