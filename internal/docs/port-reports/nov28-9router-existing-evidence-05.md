# Nov 28 9router existing evidence reconciliation 05

## Boundary and receipts

This is proposed unit E14 from census `5c099feccd275f45ffc95de63527f5d239049efc`, using its exact assigned rows and evidence catalog. It covers 25 objects only. Result: **1 ported, 1 not applicable, 23 residual**. Several residuals already have the relevant source behavior and need bounded proof or a policy decision. They are not 23 new implementation requests.

Current `origin/main` was observed with `git ls-remote` and fetched on 2026-11-28 at `8cc1101db890fd129f7d078e10a7c139766d359d`. Current-main source references below mean `git show`/`git grep` at that immutable SHA, not the census main or this worker's integration checkout. The report checkout began at `e5a800b9e7381836e69179df53c335fbaa95edbf`; it is a separate evidence state. This is a point-in-time reconciliation, not a claim about subsequent main.

Live PR reads confirmed all 25 heads still match their assigned census heads. Complete immutable comparison diff bodies were also retrieved for every census base/head pair with GitHub's diff media type, without provider calls or credentials. The table records each comparison's textual scope. No API file-list cap was used as a substitute for omitted hunks. Binary markers identify changed assets but do not establish asset-content equivalence. Retrieval is complete; exhaustive current-main hunk reconciliation is explicitly incomplete for the large composite #4762 and unresolved contracts identified below.

CodeGraph was queried before source exploration. `status` reported no index; `explore` directed agents to continue with ordinary tools and leave indexing to the owner. Bounded path/text searches and responsible source/test reads were used. No index, runtime or service was created. The partial-clone lookup for an upstream SHA returned `upload-pack: not our ref`; immutable HTTP comparisons supplied the source instead.

The census's primary rows still say unresolved, but stronger exact-head follow-ups are reused below. They are historical source evidence, not fresh execution receipts. No product tests ran in E14. Existing test results remain historical, including failed or uncollected runs.

## Claims and candidate separation

Read the captured Sign-in #2034, UI #1300 and Full Review #2331 records and their latest captured comments in the census. #2034's checkpoint records Train 8/9 and private recovery limits; native promotion and credential/registry activation remain outstanding. The UI acceptance carries Firefox/WebKit, legacy Storybook and S21 work to #1067. Full Review's checkpoint is bounded at `fe4b550e2`; it does not review newer main by implication.

The live open-PR list contained 20 PRs. Provider recovery [#2689](https://github.com/bloodf/durindoor/pull/2689) remains draft/open at `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`, confirmed by a current PR read. It is a recovery source, not main coverage or whole-head qualification. Private candidate contents were not available as a complete exact-head behavior/test proof in this pass; none is credited as landed. Keep refresh #2708, provider/catalog architecture #2705, web executor refactors #2738/#2739/#2741/#2742/#2743, review fixes #2627, cancellation #2633, thinking #2635/#2680, Bedrock #2719/#2725 and Antigravity signatures #2727 with their existing owners. Test-inventory #2724, catalog #2632, Storybook #2695 and docs #2692 also remain separate candidates. No open candidate title establishes coverage of an E14 row.

Existing root sync ownership coordinates the residuals; domain labels below preserve overlap, not new assignments. No named active per-object implementer is invented. No issue, manifest, plan or .orq state was changed.

## Exact object ledger

Each source link fixes both the census comparison base and current confirmed head. File counts include documentation, tests and binary markers. Full hashes make these independent of moving branch names.

| Object | Exact head | Census base | Complete diff | Disposition |
| --- | --- | --- | --- | --- |
| [#5009](https://github.com/decolua/9router/pull/5009) | `823db1c224314ec2919689ff78252e3767f8bd70` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [1 files, 923 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...823db1c224314ec2919689ff78252e3767f8bd70.diff) | residual |
| [#4991](https://github.com/decolua/9router/pull/4991) | `cac6299406659572f65de1da6655874dfaae1aff` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [6 files, 10656 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...cac6299406659572f65de1da6655874dfaae1aff.diff) | residual |
| [#4989](https://github.com/decolua/9router/pull/4989) | `91f0e634f82187304c96a12d2c29105a520f4cda` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [14 files, 34960 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...91f0e634f82187304c96a12d2c29105a520f4cda.diff) | residual |
| [#4988](https://github.com/decolua/9router/pull/4988) | `16f776dddfa96d59eb91f85e79d59b4d1fa69dc3` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [2 files, 8664 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...16f776dddfa96d59eb91f85e79d59b4d1fa69dc3.diff) | residual |
| [#4970](https://github.com/decolua/9router/pull/4970) | `996dc1fe6acb60ffc3288b3f9f6cde082b68ce93` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [37 files, 151187 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...996dc1fe6acb60ffc3288b3f9f6cde082b68ce93.diff) | residual |
| [#4968](https://github.com/decolua/9router/pull/4968) | `b0e210825836448e77d99bb77dc950f1fb3da9c6` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [5 files, 3065 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...b0e210825836448e77d99bb77dc950f1fb3da9c6.diff) | not applicable |
| [#4967](https://github.com/decolua/9router/pull/4967) | `07478b9105557ed6012e3a9f9c691e4115190c2c` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [1 files, 104979 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...07478b9105557ed6012e3a9f9c691e4115190c2c.diff) | ported |
| [#4960](https://github.com/decolua/9router/pull/4960) | `868f9140d32d45bdb0f17ad462a0c2d93857aaa4` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [41 files, 153635 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...868f9140d32d45bdb0f17ad462a0c2d93857aaa4.diff) | residual |
| [#4959](https://github.com/decolua/9router/pull/4959) | `ddbf135f17316829e5dc9a74d10a2477311114d7` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [3 files, 4558 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...ddbf135f17316829e5dc9a74d10a2477311114d7.diff) | residual, source behavior already present |
| [#4957](https://github.com/decolua/9router/pull/4957) | `5e0bb52d7d5f95d876e7e320745c5235c72f1aaf` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [5 files, 11000 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...5e0bb52d7d5f95d876e7e320745c5235c72f1aaf.diff) | residual |
| [#4945](https://github.com/decolua/9router/pull/4945) | `923a176a0c3817caab84236bbe303d79e5f6bb34` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [30 files, 76167 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...923a176a0c3817caab84236bbe303d79e5f6bb34.diff) | residual |
| [#4943](https://github.com/decolua/9router/pull/4943) | `81beaadbb2cbbda8cea2e7a73ee6d152ed5c83af` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [4 files, 17023 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...81beaadbb2cbbda8cea2e7a73ee6d152ed5c83af.diff) | residual |
| [#4937](https://github.com/decolua/9router/pull/4937) | `15033ed69e2ad74de82e7b5e033de10dbd3f790c` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [14 files, 127201 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...15033ed69e2ad74de82e7b5e033de10dbd3f790c.diff) | residual |
| [#4934](https://github.com/decolua/9router/pull/4934) | `64492c7e21eff6a4130a30c46cfde0daf243bb20` | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` | [11 files, 19661 bytes](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...64492c7e21eff6a4130a30c46cfde0daf243bb20.diff) | residual |
| [#4929](https://github.com/decolua/9router/pull/4929) | `c263809fda1f4e5153ee5e1aee815226509f25a6` | `3a978a631ad65529c06e48ce495092d5bba29f46` | [35 files, 112413 bytes](https://github.com/decolua/9router/compare/3a978a631ad65529c06e48ce495092d5bba29f46...c263809fda1f4e5153ee5e1aee815226509f25a6.diff) | residual |
| [#4887](https://github.com/decolua/9router/pull/4887) | `4aadeea762bb709da35e605e372648f77297a89f` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | [9 files, 10473 bytes](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...4aadeea762bb709da35e605e372648f77297a89f.diff) | residual |
| [#4850](https://github.com/decolua/9router/pull/4850) | `dac5e9a38d35b5b1e569637d7e16134f5a2239c7` | `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8` | [6 files, 19280 bytes](https://github.com/decolua/9router/compare/ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8...dac5e9a38d35b5b1e569637d7e16134f5a2239c7.diff) | residual |
| [#4849](https://github.com/decolua/9router/pull/4849) | `8d5a697f2198553d13064f731dde57fe8a688eb8` | `5ae63d22847e07042e235b40e1d926b65e509013` | [2 files, 2200 bytes](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...8d5a697f2198553d13064f731dde57fe8a688eb8.diff) | residual, registration already present |
| [#4818](https://github.com/decolua/9router/pull/4818) | `bdfdb914b96c75b530eb0310c238da8f1ec0fa55` | `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8` | [3 files, 4480 bytes](https://github.com/decolua/9router/compare/ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8...bdfdb914b96c75b530eb0310c238da8f1ec0fa55.diff) | residual, deliberate local storage boundary |
| [#4800](https://github.com/decolua/9router/pull/4800) | `87372642011cc4c8aaad4e0acfae3626cfacb29c` | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` | [7 files, 6450 bytes](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...87372642011cc4c8aaad4e0acfae3626cfacb29c.diff) | residual, SubQ registration already present |
| [#4776](https://github.com/decolua/9router/pull/4776) | `bcbb24ca9d2d9e76807d3ac340509bb062dc2972` | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | [15 files, 28567 bytes](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...bcbb24ca9d2d9e76807d3ac340509bb062dc2972.diff) | residual, existing strict handling retained |
| [#4774](https://github.com/decolua/9router/pull/4774) | `a52768e910a8617e530bb27bc83281d45759bc52` | `5ae63d22847e07042e235b40e1d926b65e509013` | [3 files, 4800 bytes](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...a52768e910a8617e530bb27bc83281d45759bc52.diff) | residual, marker omission already present |
| [#4769](https://github.com/decolua/9router/pull/4769) | `030d94a1c8948c8c0f676f60e21dd2a2b015886e` | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` | [4 files, 12509 bytes](https://github.com/decolua/9router/compare/f39d8f07481ae8518e93175f0ecaaafa61573c6c...030d94a1c8948c8c0f676f60e21dd2a2b015886e.diff) | residual, account visibility already present |
| [#4764](https://github.com/decolua/9router/pull/4764) | `a759781a502ce92108351467882734aa030923e7` | `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8` | [8 files, 24231 bytes](https://github.com/decolua/9router/compare/ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8...a759781a502ce92108351467882734aa030923e7.diff) | residual, overlapping access controls |
| [#4762](https://github.com/decolua/9router/pull/4762) | `36c04cbf368cc465a4da58dd409cfaa18a12eaaf` | `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | [200 files, 815207 bytes](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...36c04cbf368cc465a4da58dd409cfaa18a12eaaf.diff) | residual, marker sub-port retained; full review incomplete |

### #5009

[Evidence 17](9router-freeze-unresolved-evidence-17.md) identified the default-sort difference. The complete one-file diff changes only URL defaults to `lastUsed`/`desc`. Current-main `src/shared/components/UsageStats.js:117` still defaults to `rawModel`/`asc`; its sort handler preserves explicit URL choices. Existing `tests/unit/usage-stats-group-summary.test.js` concerns grouping, not default navigation.

Remaining gap: Compare the initial table order and explicit column/direction overrides with a focused UsageStats assertion. This is a concrete default difference, not a request to replace the table. Domain: existing usage/UI owner under root sync; coordinate #1300/#1067.

### #4991

[Evidence 17](9router-freeze-unresolved-evidence-17.md) is retained. Six files add Gemini URL construction, `x-goog-api-key`, family fallback and four models. Current-main OpenCode Go registry declares OpenAI, Claude and Responses transports; its catalog test asserts that roster. Local endpoints have since moved to `/inference/go/openai` and `/inference/go/anthropic`; do not restore the patch's older endpoints.

Remaining gap: Bound the next comparison to Gemini transport/auth/body and `gemini-4-argon-contributor`, `longcat-2.5-preview-free`, `step-5-preview`, `beam-free`. Target `tests/unit/opencode-go-models.test.js` and executor/session tests, including stream and JSON URLs. Domain: existing OpenCode provider/sign-in owner #2034 with root sync.

### #4989

[Evidence 17](9router-freeze-unresolved-evidence-17.md) retains the CLI naming residual. Fourteen files cover CLI connect-tools, duplicated name helpers, six CLI-settings APIs, three model APIs and two tests. Current-main `src/app/api/models/route.js` uses `row.name || row.id` after materializing scoped catalog rows. That is existing naming support, not proof of every helper fallback or CLI/dashboard agreement. The old `cli/src/cli/commands/connectTools.js` path cannot be read at current main.

Remaining gap: Trace current CLI config writers and all six settings routes for custom names, unknown IDs and prefix normalization. Target literal output assertions equivalent to upstream `modelDisplayName.test.js` and parity tests. CLI relocation remains an explicit evidence gap. Domain: existing CLI/catalog owner, root sync; no duplicate helper implementation proposed.

### #4988

[Recovery 02](9router-freeze-source-proof-recovery-02.md) established the two-file response-triggered retry contract. The diff buffers proxied 403 `FreeTierError`, attempts one direct request, and retains the original rejection if replay fails. Current-main `open-sse/utils/proxyFetch.js` has transport replay controls, including `noTransportReplay`; a bounded search finds no `FreeTierError` response gate. `tests/unit/omni-proxy-replayable-blob.test.js` covers transport errors, not this response gate.

Remaining gap: Decide direct-egress policy before changing retries. Offline targets: strict proxy, locked/non-replayable bodies, unrelated 403s, failed direct retry and exactly one replay, as in upstream `opencode-freetier-direct-replay.test.js`. Domain: existing proxy/security and OpenCode owners; root coordinates.

### #4970

[Evidence 18](9router-freeze-unresolved-evidence-18.md) remains unresolved. The immutable diff has 37 files covering causal journals, credential-local bindings, permission intersection, peer transport, gateway, health, conflict UI and tests. Current-main DB driver opens/migrates a local adapter; `tests/unit/sqljs-atomic-persist.test.js` concerns local durability. Those facts cannot prove peer acknowledgment or safe replay. Full current-main HA equivalence was not established.

Remaining gap: First bound a proof slice to journal durability plus accepted-request non-replay under disconnect. Use upstream HA forward-timeout, gateway and replica contracts; later separate conflict/permission and operator UI evidence. Domain: existing root sync architecture/storage owner. Preserve credential isolation; no machine, peer or service setup is authorized.

### #4968

Reuse the terminal disposition in [Evidence 18](9router-freeze-unresolved-evidence-18.md). The five-file patch is a generic starter: asset instructions, empty placeholder, welcome/feature HTML, CTA anchor scrolling and CSS. It adds no DurinDoor-specific gateway or operator behavior. The existing `website/src/app/(home)/page.js` and homepage navigation compose the product site; the earlier report read those implementations and `tests/unit/website-marquee-accessibility.test.js`.

Remaining gap: No remaining port slice for this starter. This is a product-scope exclusion, not visual parity. Domain: existing website owner; do not reopen it because a directory is absent.

### #4967

Reuse [Turkish dictionary coverage](4967-turkish-dictionary-coverage.md). Local PR [#2734](https://github.com/bloodf/durindoor/pull/2734) landed as `6b7b42834da133ae28d01e1eb3f521cbacd42b58`, an ancestor of the observed current main. The exact source changes only `public/i18n/literals/tr.json`. The port added 1,239 eligible entries, preserved local values and omitted upstream-only/branding keys. Current main includes `tests/unit/turkish-frozen-dictionary-4967.test.js` with representative value, eligibility and placeholder assertions.

Remaining gap: No repeat port. Historical validation recorded 14 focused/runtime tests passing via a fallback dependency location; it is not a run in E14. Forty-seven English keys and Turkish linguistic review remained outside that bounded port. Domain: existing localization/UI owner; those limits do not turn excluded source keys into missing implementation.

### #4960

[Evidence 19](9router-freeze-unresolved-evidence-19.md) retains the import/persistence gap. Forty-one files add models.dev import/refresh, caps/pricing persistence, bulk custom models, model derivation, UI and locale changes. Current-main `aliasRepo.js:210` stores custom capabilities transactionally and the custom-model API tests mock persistence. Shared metadata enrichment and scoped model materialization also exist; neither proves the upstream import targets and export/import round trip.

Remaining gap: Map one models.dev import through caps/pricing storage, backup/export/import and displayed materialization. Target upstream model-caps-persistence and models-custom-bulk contracts against current repository ownership. Full UI and locale equivalence remains unproved. Domain: existing model-metadata/catalog/storage owner, coordinated with #2705 architecture work.

### #4959

Reuse [Evidence 19](9router-freeze-unresolved-evidence-19.md) and [contract verification](4959-existing-contract-verification.md), not a new port. Current-main `open-sse/services/clineModels.js:75` excludes `cline-pass/` catalog IDs; line 81 also excludes them from the additive free feed. `clinepassModels.js` keeps the subscription resolver separate. `tests/unit/cline-models-resolver.test.js:88` asserts boundaries and failed-feed retention; `buildModelsList.test.js` covers gateway catalog filtering.

Remaining gap: Qualification only: rerun the three suites named in the contract-verification report, including `frozen-existing-contract-4959`, on an exact dependency-equipped candidate. Historical 15/16 with SQLite failure remains a failure; the later missing-Vitest attempt was not a pass. Domain: existing Cline/catalog owner and gate owner. No resolver rewrite.

### #4957

[Evidence 19](9router-freeze-unresolved-evidence-19.md) traced the five-file Cloudflare change. It adds GraphQL neuron accounting, a 10,000-neuron daily free allocation, UTC reset, usage flags and dashboard normalization. Current-main `open-sse/services/usage.js` dispatches many providers but no Cloudflare handler; the Cloudflare registry configures inference/other services without this usage contract. Existing Crof quota-normalizer assertions are a different provider and unit.

Remaining gap: Bound the next slice to account-scoped Cloudflare usage through the dashboard. Target upstream `cloudflare-usage.test.js`: empty/over-allocation, UTC reset, missing account, permission error and selected proxy. Domain: existing Cloudflare quota/provider owner under #2034/root sync; provider inference presence is not quota completion.

### #4945

[Evidence 20](9router-freeze-unresolved-evidence-20.md) remains the scoped authority. Thirty files add saved thresholds, pause state, usage refresh, scheduler, auth exclusion and UI. Current-main quota preflight already models exhausted/cooldown decisions and quotaAutoPing warms windows. Those implementations are relevant overlap, but neither establishes the exact saved configurable guard and unattended recovery contract. Existing routing lockouts must be preserved.

Remaining gap: Trace one saved account threshold through selection exclusion, fresh/stale usage, scheduled recovery and concurrent manual resume. Targets are upstream quota-guard, stale-usage, scheduler and OAuth-recovery suites. Domain: existing quota/auth owner #2034 with root coordination; no parallel scheduler assignment.

### #4943

[Evidence 20](9router-freeze-unresolved-evidence-20.md) distinguishes registration from this four-file import patch. Existing `nous-research`/`nous` registration and `tests/unit/port9r-3363-nous-provider.test.js` are prior work. Current-main suggested-model fetcher caches by type and URL, while the patch selects a Nous-specific type and imports selected rows with one provider prefix. Registry presence cannot settle that UI/API path.

Remaining gap: Prove cached and forced discovery, connection-bound import and single-prefix model IDs through the current provider page, suggested-model filter and picker. Preserve `register-auth-06` and the existing Nous registration manifest/owner. Domain: existing Nous/catalog owner #2034; no new registration work.

### #4937

Reuse [Evidence 34](9router-freeze-unresolved-evidence-34.md) and [Recovery 02](9router-freeze-source-proof-recovery-02.md). Fourteen files add disabled-by-default check-in, CodeBuddy/Qoder/MiniMax protocol adapters, daily state, scheduler, API and UI. Current-main initialization manages cleanup, quota auto-ping and startup services. Credential validation and warmup requests do not establish daily free-credit claims. Historical upstream account responses are not local acceptance.

Remaining gap: Product decision and offline proof for opt-in selection, duplicate-day persistence, provider outcomes and failure handling, targeting upstream checkin-providers and checkin-scheduler tests. Keep startup/state and UI slices separate. Domain: existing workflow/provider owner retained by Recovery 02; named active claimant remains unverified, root coordinates.

### #4934

[Evidence 34](9router-freeze-unresolved-evidence-34.md) retains eleven-file Antigravity scope: bare Argon routing, quota family/display, pricing and PDF capability. Current-main Antigravity has Argon catalog entries and shared pricing/capability resolution. `tests/unit/gemini4-vertex-argon.test.js` proves Gemini/Vertex endpoints and request rules, not Antigravity quota isolation. Shared Gemini naming must not overwrite the protected local Antigravity tier/default mapping.

Remaining gap: Compare bare-ID medium mapping, Argon-only quota state/display, cache-creation pricing and PDF translation with upstream Argon-Antigravity and weekly quota tests. Domain: existing Antigravity quota/catalog owner #2034. #2727 signature writeback is separate and remains reserved.

### #4929

Reuse [Evidence 35](9router-freeze-unresolved-evidence-35.md) and [Recovery 02](9router-freeze-source-proof-recovery-02.md). Thirty-five files cover custom JSON templates/headers/auth, method and response-path mapping, probe/config APIs, executor and buffered downstream SSE, with explicit no-retry/no-fallback behavior. Current-main provider-node creation admits named protocol-compatible types and validates operator endpoints; that does not prove arbitrary business JSON mapping. Existing endpoint tests cover the compatible-node contract.

Remaining gap: First settle operator endpoint/template/secret policy and prove one buffered request/response with no transport or combo replay. Targets are upstream custom-json-provider, executor and stream-default tests. Remaining UI/config and response-path bounds need their own proof. Domain: existing review/OmniRoute owner expressly retained in Recovery 02; root coordinates without reassignment.

### #4887

[Evidence 35](9router-freeze-unresolved-evidence-35.md) and [Recovery 03](9router-freeze-source-proof-recovery-03.md) are retained. The census-base comparison retrieved here has nine files: four provider catalogs, capabilities, pricing, thinking levels/unified thinking and Argon tests. The older recovery compared a different 141-path range; that broader historical scope is not silently substituted. Current-main Gemini/Vertex registry and `gemini4-vertex-argon.test.js` prove those endpoints, not all CLI/Antigravity IDs or thinking/pricing rules.

Remaining gap: Reconcile Gemini CLI roster, low/medium/high clamp, pricing aliases/suffixes and Antigravity ID/default differences. Target the exact upstream Argon assertions and current provider-specific tests. Domain: existing root/review catalog owner with #2034 Antigravity coordination; preserve deliberate local defaults.

### #4850

[Evidence 20](9router-freeze-unresolved-evidence-20.md) retains partial coverage. Six files add direct/combo/compact attribution, requested and actual models, attempted routes and fallback counts. Current-main `open-sse/utils/routeResponseHeaders.js` emits successful `x-durindoor-*` headers, exposes them for CORS, avoids connection identity and supports operator opt-out. Combo calls it. Existing route-response-header and resolved-model tests establish local behavior, not every nested requested/attempted-route case.

Remaining gap: Bound proof to nested combo fallback and compact routes, actual served model versus requested alias, retry counts, CORS and disabled headers. Reconcile upstream-branded header names explicitly rather than renaming local ones. Domain: existing routing/usage owner, root sync.

### #4849

Reuse [Evidence 21](9router-freeze-unresolved-evidence-21.md). Both changed files are Atlas Cloud registration and generated imports. Current-main registry matches the source endpoint, validate/discovery URL, bearer-provider category, model seeds and passthrough behavior. `tests/unit/atlascloud-provider.test.js` checks those values and chat-model filtering, but never sends an Atlas request.

Remaining gap: Only the existing bounded qualification gap remains: offline request through the default executor proving Atlas URL, bearer header and preserved model/body. Domain: existing provider/catalog owner #2034/root planning. Do not register Atlas again or hand-edit the generated index.

### #4818

Reuse [Evidence 21](9router-freeze-unresolved-evidence-21.md). Three files add an `ENABLE_PROMPT_LOGGING=true` response-redaction bypass and mirrored-helper tests; they do not add a viewer or storage sanitizer. Current-main request-details GET always returns metadata, and `tests/unit/usage-request-details-redaction.test.js:41` rejects payload canaries even in stored metadata. The metadata-only repository/UI contract is existing behavior, not accidental absence.

Remaining gap: An owner decision is needed on this opt-in relative to metadata-only storage. Any accepted change needs storage/header-sanitization, real-route and display proof. Retain the current boundary pending that decision. Domain: existing observability/security owner, root planning; do not infer a blanket security exclusion or restore raw secrets.

### #4800

Reuse [Evidence 21](9router-freeze-unresolved-evidence-21.md). Seven files include SubQ registration/logo/tests, AvalAI registration/logo, generated index and alias baseline. Current-main SubQ registry and `tests/unit/subq-provider.test.js` establish the System One endpoint/kind/model. The shared System One handler constructs bearer POST JSON, but prior shared assertions exercised OpenCode, not SubQ. AvalAI service-kind differences and binary changes remain separate.

Remaining gap: Prove one SubQ-specific offline request, then disposition AvalAI moderation/embedding differences and asset/alias changes. Domain: existing System One/provider owner, root planning. Preserve prior Liquid SystemOne #2675 and OpenRouter decisions #2677 boundaries; neither closes SubQ.

### #4776

[Evidence 22](9router-freeze-unresolved-evidence-22.md) established fifteen-file scope beyond the title. It forces translated tools to strict=false, adds MITM DNS opt-out and unifies logging switches across files, console, persistence, activity and settings. Current local translator preserves explicit booleans; Codex normalization tests cover them. Existing observability tests deliberately separate `ENABLE_REQUEST_LOGS` from persistence. These are local policy differences, not a missing strict field.

Remaining gap: Disposition logging policy and `MITM_DNS_BYPASS=false` before changing either. Target explicit true/false tools, console/deep-file/details/usage/pending activity and settings override assertions together. Domain: existing translator plus observability/security owners, root planning. Do not port only the title's tool change.

### #4774

[Evidence 22](9router-freeze-unresolved-evidence-22.md) qualifies the earlier already-present claim. Three files change always-on GLM thinking. Current-main `tests/unit/glm-always-on-thinking.test.js` asserts omitted Claude enable markers and high effort for both GLM-5.3 models, including none intent. Upstream expects none-to-low, enabled-to-max, no Flash effort and removal of an explicit 8192 budget. OpenAI Z.ai markers and aggregator behavior are separate controls.

Remaining gap: Keep the omission port; explicitly justify or reconcile effort and budget differences using those exact seeds plus earlier-model and glm-cn controls. Domain: existing GLM/thinking owner, root planning. Whole-head equivalence is unproved; no repeat marker implementation.

### #4769

Reuse [Evidence 22](9router-freeze-unresolved-evidence-22.md). Four files persist per-account quota visibility. Current-main helpers use connection keys with legacy provider fallback; `tests/unit/provider-quota-visibility.test.js:77` proves account isolation, legacy inheritance and cleanup. The ProviderLimits save queue PATCHes settings and handles failure. That is stronger evidence than an absent upstream filename but does not establish reload semantics end to end.

Remaining gap: Qualification slice: hide, save, reload, restore and reload for one account while a second remains unchanged, including inherited legacy state and failed save rollback. Domain: existing quota/UI owner, root planning, coordinated with #2705 provider-page refactor.

### #4764

Reuse [Evidence 23](9router-freeze-unresolved-evidence-23.md). Eight files add typed/provider wildcard entries and restricted key creation. Current-main `src/sse/services/modelAccess.js` matches allow/deny globs over canonical and alias candidates; `tests/unit/api-key-model-access.test.js:46` checks glob semantics, aliases and separation of upstream IDs. This local policy model differs from upstream access storage; filename or shape differences alone are not a gap.

Remaining gap: Bound proof to restricted creation round-trip, provider wildcard exclusion of combos, provider-as-model discovery/enforcement and typed/provider picker behavior. Domain: existing key-policy/security and UI owners, root sync. Preserve current access checks and do not substitute the upstream schema without evidence.

### #4762

Reuse [Evidence 23](9router-freeze-unresolved-evidence-23.md) and [the marker port](open-prs-nov25-06-port-1.md). The census-base immutable diff has 200 files and 815,207 bytes, including providers/catalogs, translators, transport, CLI/build, quota and tests. Current-main `tests/unit/claude-context-markers-4762.test.js` proves trailing marker decoding, literal bracket IDs and malformed/unknown preservation. It does not close classifier projection or the other changed contracts.

Remaining gap: Full hunk-to-current-main ownership/test reconciliation remains incomplete. Start with the DeepRelay transport/catalog slice named in Evidence 23, then separately map classifier non-streaming projection, provider/catalog, CLI/build, quota and remaining translator hunks. Domain: existing root sync coordinating established domain owners and #2034. Never repeat the marker sub-port or infer parity from this title.

## Grouped bounded next slices

These are evidence/correction boundaries for the existing owners, not authorization to implement or reassign work.

1. **Prove existing contracts before edits.** Cline #4959 exact-head scoped rerun; Atlas #4849 and SubQ #4800 provider-specific request assertions; quota visibility #4769 save/reload proof. Preserve the historical SQLite failure until a new scoped receipt actually passes.
2. **Resolve explicit policy differences.** #4818 raw-payload opt-in, #4776 logging/strict/DNS behavior, #4774 GLM budgets/effort, #4764 access-policy semantics and #4988 direct-egress replay need owner-backed dispositions and literal behavioral assertions. Existing security and local policy are constraints, not reasons to silently mark source behavior inapplicable.
3. **Compare catalog and provider deltas.** #4991 Gemini transport, #4989 display naming, #4960 import persistence, #4943 Nous import, #4934/#4887 Argon and #4957 Cloudflare daily quota each have bounded paths/tests above. Reuse #2034 and architecture ownership; do not repeat registration or recover private work twice.
4. **Keep larger features separate.** #4945 configurable quota recovery, #4937 daily check-in, #4929 custom JSON business endpoints and #4970 writable HA require a product/architecture decision and one offline vertical proof before broader UI/state qualification. They cannot be excluded simply because upstream paths are absent.
5. **Close narrow UI/routing and composite evidence.** #5009 default ordering and #4850 nested route attribution have concrete tests above. For #4762, build the remaining hunk-to-owner/test ledger starting with DeepRelay and classifier projection. Its 200-file head stays residual. #4967's port and #4968's exclusion remain closed within their stated boundaries.

## Validation

The required `timeout 295 node scripts/check-docs.mjs` command exited 0 with `Documentation integrity checks passed.` It ran through `env -i` with a private mode-0700 run directory and separate HOME, DATA_DIR, TMPDIR, XDG_CACHE_HOME and npm cache. Only an explicit executable search path and CI flag were supplied; publisher and provider credentials were absent. `git diff --check` also passed. These checks validate this documentation change, not the product contracts above.

This report changes no product, tests, scripts, manifests, existing reports or failure baseline. No full suite, browser, live provider, install, push, PR or merge was performed. No global parity claim is made.
