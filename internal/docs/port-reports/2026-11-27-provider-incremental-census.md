# Provider incremental census, 2026-11-27

Status: DONE for the read-only incremental census. Documentation-only. No product, test, catalog, or GitHub write was made. No provider was contacted, no install or service was touched. Candidates below are proposals for owners to claim, not started work.

## Snapshot and method

- Checked at 2026-11-27T20:27:30Z (`date -u`). GitHub REST reads only, via `gh api`, sequential, not atomic.
- Baseline: the full parity refresh [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md) recorded 9router `master` `5ae63d22847e07042e235b40e1d926b65e509013` and OmniRoute `release/v3.8.55` `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (observed 11:14 UTC).
- Issue dispositions: the latest comments on [#1072](https://github.com/bloodf/durindoor/issues/1072) (2026-11-27T16:41:45Z) and [#1073](https://github.com/bloodf/durindoor/issues/1073) (2026-11-27T16:35:31Z) were read. Their pins and their references to local PR #2696 and the 21435 delta scope were not re-verified line by line here.
- Default branches observed now: `decolua/9router` default `master`; `cheaper-inference/OmniRoute` default `release/v3.8.55` (its `main` is stale at `332e93b95be914b8258ff96f3514ee60b7788c4e`, 2026-11-21, and is not the default). The requested `diegosouzapw/OmniRoute` path redirects to `cheaper-inference/OmniRoute`.
- Open PR inventories: `gh api --paginate` with `per_page=100`, no pagination errors.
- Head comparison: each open PR head was compared with every recorded `(repository, PR, head)` triple found in `internal/docs/port-reports/*.md`, matched on PR number plus full 40-hex SHA.

## Default branches

| Upstream | Default branch | Recorded baseline | Observed head now | Change |
| --- | --- | --- | --- | --- |
| decolua/9router | master | `5ae63d22847e07042e235b40e1d926b65e509013` | `5ae63d22847e07042e235b40e1d926b65e509013` | none (compare status `identical`, 0 commits) |
| cheaper-inference/OmniRoute | release/v3.8.55 | `c71f0065a7efe9230ec23b96a12253b050c4d7ad` | `5f8bc1e794e0b6cfc84445be1ffa77dcd943d345` (2026-11-27T18:54:48Z) | 160 commits ahead of baseline |

### OmniRoute commits since the recorded head

All 160 commits are on the default branch after `c71f0065`. Classification:

- 33 are merge commits of PRs that already have a PR-level record in at least one report. All 33 PR numbers were resolved with `gh api repos/cheaper-inference/OmniRoute/pulls/N`; all are closed. The ones with provider or connection meaning are #20794 ParalonCloud (recorded as `ported` at head `804b085d363d`, [1073-nov25-pm.md](1073-nov25-pm.md) and the parity refresh) and #20634 Keenable domain filters (recorded in [1073-nov25-pm.md](1073-nov25-pm.md)). The rest are CI, release, dashboard, catalog-quality, Radar, cache, API-key policy, and translator-list work already recorded in the parity refresh.
- About 120 commits are branch-sync merges (`Merge branch 'release/v3.8.55' into ...`) or non-merge commits that belong to those same PR branches. Their behavior is covered by the PR-level records above. Their SHAs are not individually recorded; this is not treated as a gap.
- No commit in this range adds a new provider or connection identity that lacks a PR-level record. Commit-level SHA absence alone is not a finding.

### 9router commits

None. `master` has not moved since `5ae63d2`.

## Open PR heads

| Upstream | Open PRs now | Same recorded head | Head changed since a recorded head | Not recorded (new) | Other |
| --- | ---: | ---: | ---: | ---: | ---: |
| decolua/9router | 1375 | 1375 | 0 | 0 | 0 |
| cheaper-inference/OmniRoute | 609 | 556 | 41 | 11 | 1 (#21439, head recorded only in its scope report) |

The parity refresh listed 626 OmniRoute open PRs at 11:15 UTC; 17 fewer are open now.

Recorded heads that moved after the refresh, as shown by `gh api` at 20:2x UTC, include #21026 (`294d3f3b3fd1` now, `c0cd7439…` in the refresh), #19756 (`17ff78e641ca`, refresh `8f9aef7bfa0c`), #20403 (`cb67bb652198`, refresh `56db790bda86`), #18463 (`48df79b1eea0`, refresh `9214eff8b510`), and #21262 (`bacea4356e06`, refresh `339a65dc2bd6`). These are changed heads and are pending.

Head-change deltas were not scoped by old-head to new-head compare. The `gh api compare` between each recorded head and the new head returns hundreds of files, because the PR branches merged `release/v3.8.55` in between. Scope below uses each PR's own file list (`pulls/N/files`) and title. Diffs were not reviewed line by line.

## Provider and connection candidates

Only PRs whose changes touch provider identity, provider models, executors, connection behavior, or provider quota are listed. Owner lanes come from the hand-over: Auth owns #21439, #21440, #21441 and 9router #3366; the Nous #3363 item is with the review lane; GapGPT #3350 is split auth/sync; BytePlus, Nara, xKiro, OpenRouter-free, catalog #21432, refresh #21427, unknown #40421349, TTL, visibility #21433 and usage follow-ups are ours; the review lane owns TrustedRouter, Cursor, Liquid, OpenRouter discovery, Devin and reasoning.

| Rank | PR | Head | State | Files, +/- | Scope and evidence | Claim or overlap | Next action |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | [#21443](https://github.com/cheaper-inference/OmniRoute/pull/21443) | `1ef0cc746eb9` | new, unrecorded | 6, +189/-36 | Discovers `qwen-cloud-token-plan` models from authenticated regional `/models`. Files: `src/lib/providerModels/tokenPlanModelDiscovery.ts`, `src/lib/providerModels/hardcodedModelsConfigIds.ts`, `src/app/api/providers/[id]/models/route.ts`, `…/discovery/providerModelsConfig.ts`. | No active claim found. Model discovery sits next to catalog ownership. | Claim as a bounded provider-model-discovery unit after an overlap check with catalog #21432. Do not start from this census. |
| 2 | [#18463](https://github.com/cheaper-inference/OmniRoute/pull/18463) | `48df79b1eea0` | changed head | 10, +173/-4 | Adds Obscurify.ai as an OpenAI-compatible API-key provider: `open-sse/config/providers/registry/obscurify/index.ts`, `src/shared/constants/providers/apikey/obscurify.ts`, `gateways.ts`, plus a constants-split test. | No active claim found. Earlier recorded as pending in [2026-11-25-pending-open-prs.md](2026-11-25-pending-open-prs.md). | Small new API-key identity. Candidate for one provider-registration unit. |
| 3 | [#20103](https://github.com/cheaper-inference/OmniRoute/pull/20103) | `3a17f7e90830` | changed head | 46, +1918/-164 | Bundle of provider work: Bedrock IAM keys, Vertex embeddings, ElevenLabs Scribe, and a Moonshot region probe. Touches `open-sse/executors/bedrock.ts`, `vertex.ts`, `vertexAuth.ts`, `ollama-fetch.ts`, `src/lib/providers/validation.ts`. | Overlaps Vertex/Bedrock executor work and the validation path. Not one lane's claim. | Split into per-provider slices before any work. Too large for one unit. |
| 4 | [#20796](https://github.com/cheaper-inference/OmniRoute/pull/20796) | `6236a42a58ea` | changed head | 19, +2226/-53 | Bridges authenticated SOCKS5 proxies for Gemini Web through a loopback listener: `open-sse/executors/gemini-web.ts`, `gemini-web/proxyContext.ts`, `open-sse/utils/executorProxy.ts`. | No active claim found. Connection-level proxy behavior. Overlaps local open PR [#2633](https://github.com/bloodf/durindoor/pull/2633) on the Gemini/media abort path. | Check overlap with #2633 first. Then a proxy-context unit. |
| 5 | [#21262](https://github.com/cheaper-inference/OmniRoute/pull/21262) | `bacea4356e06` | changed head | 10, +623/-71 | Routes Cheaper Inference Claude models to native `/v1/messages` for prompt cache. Touches `executors/cheaperinference.ts`, `registry/cheaperinference/index.ts`, `handlers/chatCore.ts`, `chatCore/upstreamBody.ts`. | Overlaps ours: the TTL and Claude prompt-cache lane. Also appears in 2026-11-26 deltas. | Route to the TTL owner. Do not start a parallel unit. |
| 6 | [#20403](https://github.com/cheaper-inference/OmniRoute/pull/20403) | `cb67bb652198` | changed head | 18, +2432/-41 | Reads the SenseNova Token Plan balance through a refreshed console session: `open-sse/services/quotaMonitor.ts`, `quotaPreflight.ts`, `src/lib/db/providers.ts`, `providerSpecificDataSecrets.ts`. | Overlaps usage follow-ups (ours) and quota preflight. | Route to the usage follow-up owner. Verify the secret-storage path first. |
| 7 | [#21026](https://github.com/cheaper-inference/OmniRoute/pull/21026) | `294d3f3b3fd1` | changed head | 10, +72/-38 | Drops retired Groq and Cloudflare Workers AI models: `open-sse/config/providers/registry/groq/index.ts`, `cloudflare-ai/index.ts`, plus catalog tests. | Hand-over: the catalog21026 gap needs its own claimed unit after an overlap check. Overlaps `freeModelCatalog` and catalog21432. | Do not implement in this census. Claim as a separate catalog unit. |
| 8 | [#19682](https://github.com/cheaper-inference/OmniRoute/pull/19682) | `650d22b2a6d7` | changed head | 20, +874/-19 | Adds DeepSeek web search and fetch: `open-sse/executors/deepseek-fetch.ts`, `handlers/search/deepseekSearch.ts`, `config/searchRegistry.ts`, `shared/constants/providers/search.ts`. | No active claim found. Search provider, not a chat provider. 9router search-provider PRs such as #5604/#5887 are recorded as not applicable. | Review as a search-provider unit. The decision on whether search providers are in scope is open. |
| 9 | [#19723](https://github.com/cheaper-inference/OmniRoute/pull/19723) | `df8c91dd298e` | changed head | 17, +856/-4 | Executor retry and abort handling: `executors/base.ts`, `base/fieldDowngradeRecovery.ts`, `executors/bedrock.ts`, `executors/kiro.ts`. | Overlaps xKiro and refresh #21427, both ours. | Route to the xKiro/refresh owner. |
| 10 | [#19629](https://github.com/cheaper-inference/OmniRoute/pull/19629) | `c6f15df50025` | changed head | 12, +490/-15 | Copilot rejection version cache, and an unmatched 4xx cooldown in the same branch. | Cooldown semantics overlap the auth lane (#21440). | Confirm the cooldown part with the auth owner before any unit. |
| 11 | [#20146](https://github.com/cheaper-inference/OmniRoute/pull/20146) | `558919c3acb2` | changed head | 3, +7/-1 | Ignores nonpositive numeric `Retry-After` values. Very small. | Overlaps the cooldown owner (auth). | Fold into the auth cooldown unit if it is claimed. |
| 12 | [#21407](https://github.com/cheaper-inference/OmniRoute/pull/21407) | `28a91279bddc` | changed head | 8, +537/-30 | Adds source, row-sum and routability fields to the free-tier summary contract. | Overlaps OpenRouter-free and catalog (ours). | Route to the OpenRouter-free owner. |
| 13 | [#21447](https://github.com/cheaper-inference/OmniRoute/pull/21447) | `5a4d2c88cfa1` | new, unrecorded | 7, +107/-18 | Registers the HungerG model on `open-sse/config/providers/registry/qoder/index.ts` with a test. | Catalog ownership (ours). | Small catalog entry. Route to the catalog owner. |
| 14 | [#20673](https://github.com/cheaper-inference/OmniRoute/pull/20673) | `f066bb7f63aa` | changed head | — | Opt-in Claude refusal explanation as assistant text. Response-behavior change, not identity. | Reasoning/behavior area with the review lane. | Out of provider lane unless the review lane passes it over. |

Auth-owned, recorded only as claims and not re-scoped here:

- [#21439](https://github.com/cheaper-inference/OmniRoute/pull/21439), head `35e01594ad13`, 8 files, +753/-81. Antigravity thought signature and Gemini-4 tool translation. Scope report: [1072-1073-nov27-omni-21439-antigravity-signature-scope.md](1072-1073-nov27-omni-21439-antigravity-signature-scope.md).
- [#21440](https://github.com/cheaper-inference/OmniRoute/pull/21440), head `115338ff9f3f`, new. Pauses connections on Anthropic 400 usage-limit/credit and free-quota 403. Auth-owned.
- [#21441](https://github.com/cheaper-inference/OmniRoute/pull/21441), head `7ec5270551bd`, new. TTOken API-key provider. Auth-owned.

## Non-provider changed or new heads (recorded only)

These are outside the provider and connection boundary and are not scoped for implementation here. They are listed so the open-PR inventory is complete.

- Catalog and quality: #21445 (models.dev diff sync), #21159 (exclusive SQLite lock; recorded out of lane).
- Dashboard and API policy: #21382 (required-key native transport), #21442 (API key name validation), #21448 (with-env test note), #21437 (webhook audit), #21438 (Auto combo ordering), #21444 (data-URL parse), #19756 (per-key RPM slot), #18591 (Grok Bot console), #20874 (env-only flags panel), #21215 (radar promotion form).
- CI, release, deps, and docs: #20391 (release draft), #20678, #20804, #20806, #20868, #21072, #21446, #21413 (wiki links), #20519 (Claude onboarding snippet), #20237 and #20235 (guardrails and request guards), #20228, #20203, #20337, #20333, #20105 (Codex CLI backup), #20104 (request shaping), #20099 and #20100 (combo and account controls), #19725, #19721, #19714, #19703, #19688 (service and utils bundles; their provider-touching parts overlap the candidates above).

These rows were not reviewed for provider impact beyond their titles and file lists, except where noted above.

## Active claims and do-not-duplicate notes

- Owned by auth: #21439, #21440, #21441 and 9router #3366.
- Owned by the review lane: TrustedRouter, Cursor, Liquid, OpenRouter discovery, Devin and reasoning. Local PRs #2672–#2678, #2668, #2635, #2680 cover these. None of the candidates above overlaps them, apart from the reasoning parts of #20673.
- Owned by us: BytePlus, Nara, xKiro, OpenRouter-free, catalog #21432, refresh #21427, unknown #40421349, TTL, visibility #21433 and usage follow-ups. Candidates #21262, #19723, #20403, #21407 and #21026 route to these owners rather than starting new units.
- Local open PR #2633 overlaps #20796 on the Gemini/media abort path. Check before any unit.

## Recommended bounded work orders (not started)

1. Overlap check of #21443 against catalog #21432, then one provider-model-discovery unit.
2. Single-provider registration unit for #18463 (Obscurify.ai), claimed separately.
3. Split #20103 into per-provider slices (Bedrock IAM keys; Vertex embeddings; ElevenLabs Scribe; Moonshot region probe) before any claim.
4. Overlap check of #20796 against #2633, then a Gemini Web proxy-context unit.
5. Claim the #21026 catalog retirement as its own unit, after an overlap check against the catalog owner.

## Dispositions preserved

No existing disposition was changed. Heads moved after their recorded dispositions are marked changed and pending. The 9router open PR inventory is unchanged from the refresh, so no 9router disposition is reopened.

## Limits

- The census is head-and-title level. Diffs of the 41 changed heads and the 11 new heads were not reviewed line by line.
- Live provider behavior was not tested.
- The OmniRoute default branch can move while this report is read. The observed heads and times are the evidence.
