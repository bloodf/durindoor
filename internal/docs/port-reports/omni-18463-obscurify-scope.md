# OmniRoute #18463 Obscurify.ai source parity scope, 2026-11-27

Status: read-only source parity comparison. Documentation-only. No product, test, catalog, or public-doc edit was made. No GitHub write, provider call, credential use, install, or full suite was run. This is not a global parity pass and not a completed port. The Obscurify provider is not implemented locally.

## Scope and inputs

- Unit: OmniRoute PR #18463, "feat(providers): add Obscurify.ai as an OpenAI-compatible API-key provider".
- Governing contract: [AGENTS.md](../../../AGENTS.md), [ai-tooling.md](../ai-tooling.md), [agent-workflow.md](../agent-workflow.md).
- Prior dispositions read first: [open-prs-nov25-27.md](open-prs-nov25-27.md) row 1054, [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md) row O0599, [2026-11-25-pending-open-prs.md](2026-11-25-pending-open-prs.md) row 1054, [1073-nov25-pm.md](1073-nov25-pm.md) row for #18463, [2026-11-25-afternoon-upstream-delta.md](2026-11-25-afternoon-upstream-delta.md) row for #18463, and [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) rows 2 and 93.
- Local pin: branch `orq/tp5znk/omni-18463-obscurify-scope-a1`, HEAD `2d2e6cb0b9ffa72884ccb971ca1d1500f3957225`, worktree `orq-tp5znk-omni-18463-o-72ba0c42b97497ff`.

## Source pins

| Item | Value | Evidence |
| --- | --- | --- |
| Upstream repo | `cheaper-inference/OmniRoute` | `gh api repos/cheaper-inference/OmniRoute/pulls/18463` |
| PR state | open, not draft, not merged | same, observed 2026-11-27 20:53 UTC |
| Head (verified now) | `48df79b1eea0efb95d83dacee4b64124cb6db776` | same `head.sha` |
| Head repository | `tonydavis629/OmniRoute` (fork) | same `head.repo.full_name` |
| Base | `release/v3.8.55` | same `base.ref` |
| Size | 10 files, +173/-4 | same `changed_files`, `additions`, `deletions` |
| Last PR update | 2026-11-27T15:55:35Z | same `updated_at` |
| Earlier recorded head | `9214eff8b51079ea28d14f087290b376c7ed15f1` | [open-prs-nov25-27.md](open-prs-nov25-27.md) row 1054 |

Head drift: `9214eff8` is an ancestor of `48df79b1` (compare: `behind_by` 0, `ahead_by` 3047). The new head is merge commit `48df79b1`, "Merge release/v3.8.55 into feat/obscurify-provider", committed 2026-11-27T15:52:33Z, with parents `9214eff8` and `44812b66`. The feature commit is `3ca33a9b1664` (2026-10-29, "feat(providers): add Obscurify.ai ..."). The recorded head `9214eff8` is the "drop the zero-data-retention claim from the catalog comment" commit (2026-11-15).

## Actual delta versus merge-only drift

Method: `gh api .../contents/<path>?ref=<sha>` for each Obscurify-owned file at both heads, then `diff`. The full PR diff was fetched once to the scratchpad as `pr18463.diff` (286 lines).

| Source path | Old head `9214eff8` | New head `48df79b1` | Classification |
| --- | --- | --- | --- |
| `open-sse/config/providers/registry/obscurify/index.ts` (11 lines) | 398 bytes | 398 bytes, identical | no delta |
| `src/shared/constants/providers/apikey/obscurify.ts` (21 lines) | 908 bytes | 908 bytes, identical | no delta |
| `src/shared/constants/providers/apikey/gateways.ts` | 61804 bytes | 62242 bytes | import and spread line for Obscurify identical; other hunks are other providers from the release merge (for example UncloseAI, AgentRouter, Naga, LLM7, BluesMinds, NavyAI, AINative, Aion, NaraRouter). Not this unit. |
| `open-sse/config/providers/index.ts` (+1 import, +1 REGISTRY line in the PR) | 30172 bytes | 30172 bytes | no delta at head level |
| `src/shared/constants/config.ts` (+1 endpoint line in the PR) | 5133 bytes | 5133 bytes | no delta at head level |

Conclusion: the head moved by a `release/v3.8.55` merge only. The Obscurify provider code is unchanged between the recorded head and the verified head. The earlier census's "changed head, pending" status is therefore drift, not a new code change. The census also records that the 10-file, +173/-4 scope was not line-reviewed; this report reviewed the Obscurify-owned files line-for-line.

Not compared old-to-new (unchanged scope, not needed for this unit): the changelog, the snapshot file, and the three test files. Their current contents were read from the PR diff.

## Prior dispositions

The recorded disposition is "not applicable" with the reason "New Obscurify provider; `open-sse/providers/registry/obscurify.js` is absent" ([open-prs-nov25-27.md](open-prs-nov25-27.md) row 1054, [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md) row O0599). That path is the DurinDoor local path, not the upstream path. Upstream carries the provider at `open-sse/config/providers/registry/obscurify/index.ts` at both heads. The local absence is still true, but the rationale cited the wrong upstream path. The 2026-11-25 entries are "inventory-only" and "pending, not evaluated" ([2026-11-25-pending-open-prs.md](2026-11-25-pending-open-prs.md), [1073-nov25-pm.md](1073-nov25-pm.md)).

Reclassification proposed by this report: from "not applicable" to "verified gap, owner unclaimed". No other report is edited here.

## Source content (verified head)

- Registry entry (`open-sse/config/providers/registry/obscurify/index.ts`): `id` and `alias` `obscurify`; `baseUrl` `https://obscurify.ai/v1/chat/completions`; `modelsUrl` `https://obscurify.ai/v1/models`; `models: []`; `passthroughModels: true`; built with `buildOpenAiCompatibleRegistryEntry`.
- Catalog entry (`src/shared/constants/providers/apikey/obscurify.ts`): `name` "Obscurify.ai"; `icon` `visibility_off`; `color` `#7C3AED`; `textIcon` `OBS`; `website` `https://obscurify.ai`; `serviceKinds` `["llm"]`; `passthroughModels: true`; `apiHint` text (no-email account, "Show API Key", base URL `https://obscurify.ai/v1`, "works on any plan with a positive balance", model ids like `deepseek/deepseek-v4-flash`).
- Endpoint table: `src/shared/constants/config.ts` adds `obscurify: "https://obscurify.ai/v1/chat/completions"`.
- Changelog: `changelog.d/features/18463-obscurify-provider.md`, one line claiming "Privacy-focused" and a base URL.
- Tests (new, `tests/unit/obscurify-provider.test.ts`): import OmniRoute-only modules (`open-sse/config/providerRegistry.ts`, `open-sse/executors/index.ts`, `src/lib/db/core.ts`, `src/lib/db/providers.ts`). They assert the Bearer header goes to the fixed `MODELS_URL` only. They are not portable as written.
- Count bumps: `tests/snapshots/provider/translate-path.json` (+23 lines, obscurify URL and headers), `tests/unit/provider-node-reserved-prefix.test.ts` (450 to 451), `tests/unit/providers-constants-split.test.ts` (263 to 264). These counts are OmniRoute-specific and must not be copied.

## Local canonical comparison

| Dimension | Local DurinDoor state | Source head | Result |
| --- | --- | --- | --- |
| Identity `obscurify` (id/alias) | No occurrence in tracked files outside `internal/docs` (`git grep -i obscurify -- . ':!internal/docs'` empty) | id and alias `obscurify` | verified gap, no collision |
| Registry layout | flat `open-sse/providers/registry/<id>.js`, aggregated by generated `open-sse/providers/registry/index.js` (generated by `scripts/gen-registry-index.mjs`) | `open-sse/config/providers/registry/<id>/index.ts` | path mismatch; port must use local layout |
| Closest local pattern | `open-sse/providers/registry/onomeo.js`, `ainetcafe.js`: `category: "apikey"`, `authType: "apikey"`, `transport.baseUrl`, `transport.validateUrl`, `modelsFetcher`, `passthroughModels: true`, `serviceKinds: ["llm"]` | same shape via builder | equivalent shape |
| Endpoint | in registry `transport.baseUrl` and `modelsFetcher.url`; no `PROVIDER_ENDPOINTS` table locally (`git grep PROVIDER_ENDPOINTS -- src open-sse` empty) | duplicate endpoint in `config.ts` | no local equivalent needed |
| Catalog | `APIKEY_PROVIDERS = byCategory("apikey")` in `src/shared/constants/providers.js:80` | separate `obscurify.ts` catalog file | registry category drives the catalog; no separate file needed |
| Capabilities | none declared on onomeo/ainetcafe | none (test asserts `supportsTools`/`supportsVision`/`capabilities` absent) | aligned |
| Auth scheme | default Bearer `BEARER` in `open-sse/executors/default.js:236` | `authHeader: "bearer"` | aligned |
| Public docs row | `docs/providers/catalog.mdx:290` (onomeo) | none in PR | generated by `scripts/gen-provider-catalog.mjs`, not hand-edited |
| Agent index row | `open-sse/AGENT-INDEX.md:379` (onomeo) | none in PR | generated by `gen:agent-index`, not hand-edited |
| Alias baseline | `tests/__baseline__/alias-baseline.json:166`, `:279` (onomeo) | none in PR | no consumer found by name under `tests/` or `scripts/`; treated as unverified |
| Changelog | no `changelog.d/` tree tracked locally | `changelog.d/features/18463-*.md` | not applicable locally; use the local changelog convention if it exists, not checked here |
| Snapshot | no `tests/snapshots/provider` tracked locally | adds an Obscurify entry | not applicable locally |

## Host and key isolation (read-only, no live requests)

Verified by reading the local code only.

- Chat and models hosts are fixed in the registry. The source's `https://obscurify.ai/v1/chat/completions` and `https://obscurify.ai/v1/models` are the only endpoints it names.
- Executor URL (`open-sse/executors/default.js:783`): `const url = this.config.baseUrl;`. This generic path does not read `providerSpecificData.baseUrl`. That override is applied only for `openai-compatible-*`, `anthropic-compatible-*`, and `LOCAL_PROVIDER_DEFAULT_BASE_URLS` providers (`default.js:754-770`). Obscurify falls outside those branches, so a user-entered base URL cannot redirect its key. This matches the onomeo/ainetcafe pattern.
- Models discovery (`src/app/api/providers/[id]/models/fetchConnectionModels.js:89-111`): `fetchRegistryFetcherModels` sends the key only to `fetcher.url`, using `buildProviderProbeHeaders(PROVIDERS[provider], apiKey)`. The fetcher URL is static, so the key goes only to the registry-declared host.
- Not traced: the connection-test and validation path (`validateUrl`), and any proxy-aware fetch behavior beyond `proxyAwareFetch`. Treat as unverified until traced.
- The source `apiHint` and the `obscurify.ts` comment tie the key to a no-email account. Privacy and zero-data-retention framing appears in the source only as a conditional comment ("Models tagged Zero retention in /v1/models are zero-data-retention; other models may not be"). That is not verified and must not become product copy.

## Classification

- Already present locally (mechanism, verified): generic OpenAI-compatible API-key provider path, registry `passthroughModels`, default Bearer executor, registry-driven apikey catalog, and models discovery through `modelsFetcher`.
- Verified gap: the Obscurify provider entry itself. No identity, registry entry, docs row, agent-index row, or test exists locally.
- Unresolved, with reasons:
  - Whether to port at all. Census row 2 lists it as a candidate for one provider-registration unit, with "no active claim found" ([2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) row 2, line 93). Owner decision needed.
  - Live upstream behavior: `/v1/models` shape, model ids, and the balance/plan rule in `apiHint` were not verified. Live calls are out of scope.
  - Privacy and zero-data-retention claims: unverified and not to be advertised.
  - Brand asset: upstream uses an icon and color with no local asset. Local provider asset policy applies, not checked here.
  - The connection-test and validation path was not traced end-to-end.

## Active ownership

- No active claim on #18463 was found in the census ([2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) row 2). No owner is assigned by this report.
- Per the scope instructions, the auth owner holds shared registration (`gen:registry-index` output and the alias/endpoint identity set) and safe validation (key-isolation checks). This report does not claim either.

## Proposed split (not started)

1. Data-only staging export: one file, `open-sse/providers/registry/obscurify.js`, in the same shape as `onomeo.js` (id, alias, display name/icon/color/textIcon/website, category `apikey`, authType `apikey`, `transport.baseUrl`, `transport.validateUrl`, `modelsFetcher`, `passthroughModels: true`, `serviceKinds: ["llm"]`). No privacy or zero-data-retention copy. Owner: provider lane, after claim.
2. Service and manifest: regenerate the barrel with `pnpm run gen:registry-index`, regenerate the docs row with `scripts/gen-provider-catalog.mjs`, and regenerate `open-sse/AGENT-INDEX.md` with `pnpm run gen:agent-index`. Do not hand-edit generated files. Owner: auth, as the shared-registration owner.
3. Narrow mock regressions (proposed only, not written). Run with stubbed `fetch`; no network:
   - Registry shape: `obscurify` id and alias; `baseUrl` and `modelsFetcher.url` equal the fixed source hosts; `passthroughModels` true; no capability flags declared.
   - Key isolation: a connection key appears only as `Authorization: Bearer <key>` on the fixed models URL; a `providerSpecificData.baseUrl` value does not change the chat URL.
   - Passthrough: an unlisted id such as `deepseek/deepseek-v4-flash` is accepted with `passthroughModels`.
   - Identity uniqueness: `obscurify` is not claimed by any other registry entry after regeneration.
   - Docs and index: the public catalog row and agent-index row exist and match generated output.

## Limits

- Source only, read at two heads, with the local tree at `2d2e6cb0b9f`. The repo default branch and PR head can move.
- No live provider request, no credential, and no install was used. Nothing was tested against Obscurify.
- Only the Obscurify-owned files were compared line-for-line. The rest of the 10-file PR and the release-merge churn in `gateways.ts` are not classified here.
- This report does not prove global parity, and it does not claim the provider is safe, private, or production-ready.
