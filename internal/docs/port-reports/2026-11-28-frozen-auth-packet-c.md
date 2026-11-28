# Frozen auth residual packet C — 2026-11-28

Scope: 7 frozen upstream heads from `.orq/orders/frozen-auth-packet-20261128/packet.json` (read-only).
All 7 cached diffs were re-hashed against the recorded SHA256 — every one matches byte for byte. No
network fetch, no upstream intake, no source/test/config change. Refs #2034, Refs #1072.
Compare refs: qualified main `4697907ce0b7563b720f70c60b11deecb3e4fd19`; launch HEAD
`562971726cc962f118f86d1e6fb535c4546db0bd` (worktree `orq-tp47m5-qualify-froz-00043aced27c0c37`).
`same_frozen_head` was read as retention only, not parity proof. **wholeHeadParityClaim = false** for
every head below; each entry separates its credited subset from its remaining gap.
Account-only LIVE checks were waived (Heitor, 2026-11-28). Nothing here was tested live: no provider
network, no browser, no e2e, no `test:ci`, no full inventory. The historical SQLite failure for #4959
is not a pass and was not re-run.

## 1. decolua/9router#4937 — opt-in daily check-in
- refs: base `87a74e1bda3677193c6f71a7e2100c90311f0689` → head `15033ed69e2ad74de82e7b5e033de10dbd3f790c`; diffSHA256 `b6923aa3e948d1c58a617275a8c0daecad21e4d9ef263bddb5868404c3aff373`; 14 changed files
- hunks: new `src/shared/services/checkinProviders.js` (codebuddy-cn/intl `daily-checkin`, qoder/qoder-cn campaign claim, minimax signin claim), new `src/shared/services/checkinScheduler.js` wired from `src/instrumentation.js`, new `src/app/api/checkin/route.js` (GET/POST/PATCH), dashboard `checkin/` page, `autoCheckin` opt-in setting defaulting false, 3 `tests/unit/checkin-*.test.js`
- witness (absence at launch HEAD): no `src/shared/services/checkinProviders.js`, no `checkinScheduler.js`, no `src/app/api/checkin/`, no `dashboard/checkin/`, no `autoCheckin` in [`settingsRepo.js`](../../../src/lib/db/repos/settingsRepo.js), no scheduler branch in [`instrumentation.js`](../../../src/instrumentation.js) — no durable provider code can answer "when did durindoor claim this?"
- fixture: none locally; upstream `checkin-providers` / `checkin-scheduler` / `checkin-i18n` have no local counterpart
- execution: **not-run** (no local selector exists for this contract)
- status: **unresolved** — the upstream contract is default-off opt-in that spends upstream quota on the user's behalf, and durindoor has taken no such product decision, so there is no contract to hold it to. Upstream's own live claims (7/7 codebuddy accounts, qoder `CLAIM_BENEFIT`, minimax success path) are unverified by its own admission.
- credited subset: none
- remaining gap: the entire contract — no protocol layer, scheduler, route, UI, or setting
- active claim: **none in this packet.** Cursor/GrokCLI (register-auth-03) and CodeBuddy/Nous (register-auth-06; owner recorded at [`open-sse/providers/staging/nous.json:6`](../../../open-sse/providers/staging/nous.json) and [`9router-3363-nous.md:5`](../../../internal/docs/port-reports/9router-3363-nous.md)) are consulted as claims only — no code of theirs landed, so nothing is credited to them
- smallest next evidence: a recorded durindoor opt-in decision for daily check-in, then one offline mocked protocol fixture (codebuddy-cn HTTP 400 + body `code:10001` ⇒ already-claimed, not failure) before any port

## 2. decolua/9router#4934 — Antigravity Gemini 4 Argon (quota, pdf, pricing)
- refs: base `f39d8f07481ae8518e93175f0ecaaafa61573c6c` → head `64492c7e21eff6a4130a30c46cfde0daf243bb20`; diffSHA256 `3fd943a6ba6f7ce6949d435455ed9c4174a68aee225ff306a6b22506b396dd2d`; 11 changed files
- hunks: `pdf:true` on the `*gemini-4*` cap row; four `gemini-4-argon*` pricing rows; Argon group in `open-sse/services/usage/antigravity-weekly.js`; `argon_weekly`/`argon_session` in `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js`; Argon family branch in `src/sse/services/antigravityQuota.js`; unadorned `gemini-4-argon` resolved from the client request
- witness: quota isolation **is** present under different keys — [`google.js:225`](../../../open-sse/services/usage/google.js) ("Gemini 4 Argon Weekly"/"5h" labels), `:256` (group ⇒ `gemini_argon` key), `:506-511` (Argon rows split out of the Gemini pool); `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/quotaParsers.js:71` and `:108-114` (dashboard splits Argon from Gemini). Request-driven tier selection at [`providerModels.js:301`](../../../open-sse/config/providerModels.js) via `resolveRequestedModelTier` (effort / `output_config.effort` / `budget_tokens` ⇒ tier row). `antigravityQuota.js` and `ProviderLimits/utils.js` have **no local counterpart** — durindoor uses `google.js` + `quotaParsers.js` instead
- fixture: [`tests/unit/antigravity-weekly-quota.test.js:74`](../../../tests/unit/antigravity-weekly-quota.test.js) — "normalizes the dedicated Gemini 4 Argon pool independently", using the frozen head's own bucket ids (`gemini-argon-wtu-weekly`, `gemini-argon-5h`) and group name "Gemini 4 Argon"
- execution: executed, passing (that file's 16 tests inside a 4-file/49-test batch, exit 0)
- status: **actual_gap**
- credited subset: Argon weekly/5h quota isolation (local keys `gemini_argon_weekly` / `gemini_argon_session` vs upstream `argon_weekly` / `argon_session` — naming deviation only); request-driven tier selection for unadorned `gemini-4-argon`
- remaining gap: (a) **Argon PDF input absent** — [`capabilities.js:938`](../../../open-sse/providers/capabilities.js) gives `*gemini-4*` no `pdf`, so [`modality.js:13`](../../../open-sse/translator/concerns/modality.js) drops PDF attachments as "[file omitted: model has no document support]"; (b) `cache_creation` is `0.1875` at [`pricing.js:508`](../../../open-sse/providers/pricing.js) where the frozen head specifies `2.00`; (c) unadorned `gemini-4-argon` maps to `gemini-4-argon-high(high)` at [`antigravity.js:75`](../../../open-sse/providers/registry/antigravity.js) where the frozen head specifies `gemini-4-argon-medium(medium)`
- active claim: none; #2727 is separate and untouched
- smallest next evidence: one mocked fixture asserting a PDF attachment survives a Gemini 4 Argon request (or a recorded decision that Argon PDF stays unsupported), plus an explicit `gemini-4-argon` `cache_creation` row

## 3. decolua/9router#4887 — Gemini 4 Argon across providers
- refs: base `87a74e1bda3677193c6f71a7e2100c90311f0689` → head `4aadeea762bb709da35e605e372648f77297a89f`; diffSHA256 `cfb13a566ebfe671ca531e35f99fed7f10b17b804083cd2fce2b164dcbf91ae5`; 9 changed files
- hunks: `*gemini-4-argon*` cap row; four pricing rows; Argon rows on antigravity, gemini-cli, gemini, vertex; `*gemini-4-argon*` thinking levels; gemini-level clamp to the nearest advertised level; new `tests/unit/gemini-4-argon.test.js`
- witness: cap row [`capabilities.js:938`](../../../open-sse/providers/capabilities.js) (`*gemini-4*`: reasoning, `gemini-level`, `thinkingCanDisable:false`, `thinkingEfforts:["low","medium","high"]`, 1M window, 65536 output — but no `pdf`); level clamp [`thinkingUnified.js:672`](../../../open-sse/translator/concerns/thinkingUnified.js) (gemini-level case: unsupported level ⇒ nearest allowed, `minimal`⇒`low`); registry rows [`gemini.js:40`](../../../open-sse/providers/registry/gemini.js), [`vertex.js:51`](../../../open-sse/providers/registry/vertex.js) (`defaultLocation:"global"`), [`antigravity.js:72`](../../../open-sse/providers/registry/antigravity.js); [`gemini-cli.js`](../../../open-sse/providers/registry/gemini-cli.js) lists `gemini-3.1-pro-preview` downwards and has **no Argon row**
- fixture: [`antigravity-gemini4-catalog.test.js:25`](../../../tests/unit/antigravity-gemini4-catalog.test.js) (Argon rows registered and quota-tracked) and `:49` (Argon clamps to LOW, not minimal); [`gemini4-vertex-argon.test.js:30`](../../../tests/unit/gemini4-vertex-argon.test.js) (Argon listed on gemini and vertex with a global default location) and `:40-59` (Vertex endpoint request path via a mocked `fetch`)
- execution: executed, passing (both files inside a 4-file/49-test batch, exit 0)
- status: **actual_gap**
- credited subset: gemini + vertex + antigravity registration, the cap row, thinking levels (local `caps.thinkingEfforts` yields the same `["low","medium","high"]` the frozen head's new `PATTERN_THINKING` row declares), the level clamp, and the Vertex request path
- remaining gap: (a) **gemini-cli does not register `gemini-4-argon`** although the frozen head adds it to `open-sse/providers/registry/gemini-cli.js`; (b) `pdf:true` missing on the Argon cap row (the frozen head's `*gemini-4-argon*` row has it); (c) `cache_creation` `0.1875` vs the frozen head's `2.00`; (d) unadorned Argon default tier `high` vs the frozen head's `medium`
- factual exclusion: this head is the 9-file census diff only; the older 141-path range cited by prior artifacts is not this head and was not used as evidence
- active claim: none
- smallest next evidence: a registry row plus one fixture line asserting `gemini-cli` lists `gemini-4-argon`, and a caps assertion for `pdf`

## 4. decolua/9router#4774 — GLM always-on thinking on the Anthropic wire
- refs: base `5ae63d22847e07042e235b40e1d926b65e509013` → head `a52768e910a8617e530bb27bc83281d45759bc52`; diffSHA256 `bfd0b74b5a33e3f7fe3186ff995cc4ce1fc76efd707170ba28ba694d812d7ea8`; 3 changed files
- hunks: `applyFormat` gains a `targetFormat` parameter; the `zai` branch omits `thinking: {type:"enabled"}` on the Claude wire for always-on models (an incomplete marker is rejected by Anthropic-wire upstreams); new `tests/unit/glm-always-on-thinking.test.js`
- witness: [`thinkingUnified.js:709`](../../../open-sse/translator/concerns/thinkingUnified.js) — `if (canDisable || targetFormat !== FORMATS.CLAUDE) body.thinking = { type: "enabled" };` in the `zai` case, with `targetFormat` threaded through `applyFormat` at `:574` and `:922`. The local signature differs from the frozen head's (durindoor passes `targetFormat` as the last parameter of a wider `applyFormat`); the observable behavior is the same
- fixture: [`tests/unit/glm-always-on-thinking.test.js:10`](../../../tests/unit/glm-always-on-thinking.test.js) (omits `thinking` and `enable_thinking` on the Claude wire for `glm-5.3`/`glm-5.3-flash`, keeps `reasoning_effort`), `:26` (keeps enable/disable for a model that can disable thinking), `:38` (OpenAI transport keeps the native Z.ai marker), `:47` (OpenAI aggregator keeps the reasoning format and omits `thinking`)
- execution: executed, passing (6 tests inside a 4-file/49-test batch, exit 0)
- status: **implemented** (credited subset = the whole behavioral contract of this head)
- remaining gap: upstream's fixture uses `glm-5.1` as the can-disable model and expects `glm-5.3-flash` to carry no `reasoning_effort`; durindoor uses `glm-4.6v` and expects `reasoning_effort` preserved on `glm-5.3-flash`, so the upstream fixture is **not reproduced verbatim**. The 8192-budget / none-to-low effort reconciliation the packet flags is not settled by this head alone
- active claim: none
- smallest next evidence: a decision plus a fixture for the effort→level mapping on `glm-5.3-flash` (upstream expects no effort, durindoor preserves it)

## 5. decolua/9router#4959 — Cline catalog boundary (ClinePass exclusion)
- refs: base `87a74e1bda3677193c6f71a7e2100c90311f0689` → head `ddbf135f17316829e5dc9a74d10a2477311114d7`; diffSHA256 `9447a0acdc3b0ea16e1b79c3a4fa1f4b0f3144978851c3f1794403dcdfc29fca`; 3 changed files
- hunks: `resolveClineModels` in `open-sse/services/clinepassModels.js` drops `cline-pass/*` ids while keeping free-tier ids; new `tests/unit/cline-catalog-boundary.test.js`; updated `tests/unit/cline-free-models-envelope.test.js`
- witness: [`clineModels.js:75`](../../../open-sse/services/catalogs/clineModels.js) — the regular catalog filter `!model.id.startsWith("cline-pass/")`; `:81` — the free feed is filtered by the same prefix; [`clinepassModels.js:53`](../../../open-sse/services/catalogs/clinepassModels.js) — the ClinePass catalog keeps only `cline-pass/*` rows
- fixture: [`tests/unit/cline-models-resolver.test.js:90`](../../../tests/unit/cline-models-resolver.test.js) ("normalizes array responses, rejects invalid and ClinePass IDs, and sorts by ID"), `:124` (free feed keeps `cline-free/*`, drops `cline-pass/leak`), `:147` ("keeps the catalog for %s" — a failed feed leaves the regular catalog intact); [`tests/unit/port9r-clinepass-feed-4674.test.js:32`](../../../tests/unit/port9r-clinepass-feed-4674.test.js) (ClinePass side keeps only `cline-pass/*` rows and re-prefixes short ids on the wire)
- execution: executed, passing (3 files / 46 tests, exit 0)
- status: **implemented** (credited subset = the ClinePass exclusion behavior)
- remaining gap: durindoor's `resolveClineModels` lives in `open-sse/services/catalogs/clineModels.js`, takes `(connection, options)` and returns an array, whereas the frozen head's takes `(credentials)` and returns `{models}|null` from `clinepassModels.js` — **the upstream API shape is absent**. The live catalog is gated off by default ([`clineModels.js:50`](../../../open-sse/services/catalogs/clineModels.js), `process.env.CLINE_LIVE_CATALOG !== "true"` ⇒ `[]`); the fixture enables the gate at `tests/unit/cline-models-resolver.test.js:19`, so the exclusion is proven under the gate only. Upstream's new `cline-catalog-boundary.test.js` and the modified `cline-free-models-envelope.test.js` have no local counterpart (the latter file does not exist locally at all)
- active claim: none
- smallest next evidence: a decision on whether the live Cline catalog stays default-off, plus a local fixture with upstream's `cline-catalog-boundary` shape

## 6. decolua/9router#4849 — Atlas Cloud API-key provider
- refs: base `5ae63d22847e07042e235b40e1d926b65e509013` → head `8d5a697f2198553d13064f731dde57fe8a688eb8`; diffSHA256 `e5453ee4beb47431de0a4d0c19d48954141045809fca7eea52f29e4bfc4c4afc`; 2 changed files
- hunks: new `open-sse/providers/registry/atlascloud.js` (37 lines), plus one import and one array entry in `open-sse/providers/registry/index.js`
- witness: [`open-sse/providers/registry/atlascloud.js`](../../../open-sse/providers/registry/atlascloud.js) is **byte-identical** to the frozen head's new file (diff of the head hunk against the local file reports no differences); wired at [`index.js:31`](../../../open-sse/providers/registry/index.js) (`import p29 from "./atlascloud.js"`) and present in the default export array
- fixture: [`tests/unit/atlascloud-provider.test.js:6`](../../../tests/unit/atlascloud-provider.test.js) — asserts `transport.baseUrl`, `transport.validateUrl`, `modelsFetcher`, `passthroughModels`, and that `FILTERS.openai` keeps only chat models
- execution: executed, passing (1 file / 1 test, exit 0)
- status: **unresolved** — registration and endpoint metadata are implemented and fixture-asserted, but the assigned contract also covers the Atlas request path and **no existing fixture issues an Atlas request**. Compare AvalAI, whose fixture does reach the executor (`tests/unit/avalai-provider.test.js:11`). Registry metadata is not executor evidence, so this head is not claimed implemented
- credited subset: provider registration plus endpoint/discovery metadata
- remaining gap: request-path proof — no mocked Atlas dispatch asserting the resolved URL `https://api.atlascloud.ai/v1/chat/completions` and the bearer header
- active claim: none
- smallest next evidence: one mocked Atlas chat dispatch through `DefaultExecutor` asserting the resolved URL and bearer header

## 7. decolua/9router#4800 — SubQ Decisions API + AvalAI provider
- refs: base `f39d8f07481ae8518e93175f0ecaaafa61573c6c` → head `87372642011cc4c8aaad4e0acfae3626cfacb29c`; diffSHA256 `9e64109c6c91b27e49037133df342388088998e335ef61628bfc53c6253ba6ac`; 7 changed files
- hunks: new `open-sse/providers/registry/subq.js` and `avalai.js`, two registry imports, `images/avalai-logo.png`, `public/providers/subq.png`, a `"subq"` row in `tests/__baseline__/alias-baseline.json`, new `tests/unit/subq-provider.test.js`
- witness: [`open-sse/providers/registry/subq.js`](../../../open-sse/providers/registry/subq.js) is **byte-identical** to the frozen head's new file, wired at [`index.js:336`](../../../open-sse/providers/registry/index.js). [`avalai.js`](../../../open-sse/providers/registry/avalai.js) **diverges**: local `transport.baseUrl` is `https://api.avalai.ir/v1/chat/completions` with an added `validateUrl` (the frozen head uses `https://api.avalai.ir/v1` with `format:"openai"` and no `validateUrl`); local `serviceKinds` is `["llm","imageToText"]` where the frozen head declares `["llm","imageToText","moderation","embedding"]`; the frozen head's `logo` field and both image assets have no local counterpart
- fixture: [`tests/unit/avalai-provider.test.js:11`](../../../tests/unit/avalai-provider.test.js) — `new DefaultExecutor("avalai").buildUrl("claude-sonnet-4-20250514", false)` ⇒ `https://api.avalai.ir/v1/chat/completions` (executor-level evidence for AvalAI chat); [`tests/unit/subq-provider.test.js:9`](../../../tests/unit/subq-provider.test.js) — SubQ registry/config only; [`tests/unit/systemoneCore.test.js:62`](../../../tests/unit/systemoneCore.test.js) — the generic System One dispatch (POST to the registry's `systemoneConfig.baseUrl`, bearer from `apiKey`) that SubQ's request path uses
- execution: executed, passing (4 files / 37 tests, exit 0)
- status: **actual_gap**
- credited subset: SubQ registration (byte-identical file) plus its System One config binding; AvalAI chat endpoint request path (fixture reaches the executor)
- remaining gap: (a) **AvalAI moderation and embedding service kinds are absent**, so those two AvalAI services have no durindoor route while the frozen head declares them; (b) **no SubQ-specific mocked dispatch exists** — only the generic System One path is proven, and no fixture asserts a POST to `https://api.subq.ai/v1/systemone` for SubQ; (c) upstream's logo/PNG assets absent; (d) the frozen head's `"subq"` row is missing from `tests/__baseline__/alias-baseline.json`, but that file is referenced by no local test or script, so the missing row carries no assertion here
- active claim: none
- smallest next evidence: a mocked SubQ POST through `handleSystemoneCore` asserting `https://api.subq.ai/v1/systemone` and the bearer header, plus a decision on AvalAI moderation/embedding

## Execution log
Isolated env: `HOME`/`TMPDIR`/`XDG_*`/`DATA_DIR` under `/tmp/frozen-auth-packet-c-iso`; installs used
`pnpm install --frozen-lockfile --store-dir /tmp/frozen-auth-packet-c-iso/store` (root, then `tests/`).
No borrowed graph was modified; no store was shared; no repair or relink. All runs: cwd `tests/`,
config `tests/vitest.config.js`, `--maxWorkers=2`, each under 300 s.

| # | selectors | result |
|---|---|---|
| 1 | `unit/cline-models-resolver.test.js`, `unit/port9r-clinepass-feed-4674.test.js`, `unit/provider-signin-cline-parity.test.js` | 3 files, 46 tests, exit 0 |
| 2 | `unit/atlascloud-provider.test.js`, `unit/subq-provider.test.js`, `unit/avalai-provider.test.js`, `unit/systemoneCore.test.js` | 4 files, 37 tests, exit 0 |
| 3 | `unit/glm-always-on-thinking.test.js`, `unit/gemini4-vertex-argon.test.js`, `unit/antigravity-gemini4-catalog.test.js`, `unit/antigravity-weekly-quota.test.js` | 4 files, 49 tests, exit 0 |

Total 11 files, 132 tests, 0 failures. Expected failures: none. Not run: live/e2e/browser, full
inventory, `test:ci`, and any SQLite-backed #4959 path.

## Boundaries held
`UsageStats.js`/#5009 stays with Mac. CodeBuddy ck_5342/HOME5217, GLM5269, OpenCodeGo4991 and
Cloudflare4957 are root's unassigned code and were not touched. #5298 has no service-change
authorization here. Cursor/GrokCLI register-auth-03 and CodeBuddy/Nous register-auth-06 are
consulted as claims only — no code of theirs landed, so nothing is credited to them. iFlow priority
and the review-lane merge lock are preserved. No source, test, config, registry, index or census file
was edited; this report and its `.json` are the only files written.
