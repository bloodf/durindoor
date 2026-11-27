# OmniRoute #21443: Qwen Token Plan discovery scope

## Scope and pins

This is a read-only scope verification. It changes no product code, tests, registry data, generated indexes, baselines, workflows or contributor instructions. It records what the upstream patch does, what the local integration already does, and which differences are still open.

| Item | Pin |
| --- | --- |
| Upstream repo | `cheaper-inference/OmniRoute` |
| Upstream PR | [#21443](https://github.com/cheaper-inference/OmniRoute/pull/21443), `fix(providers): discover qwen-cloud-token-plan models from authenticated regional /models endpoint` |
| Upstream head, exact | `1ef0cc746eb9933c255d9efc53de4dfb124457a0` (`fix/qwen-token-plan-live-models-discovery`) |
| Upstream base, observed | `490e5651c3c589b7bbf376f342f6a3e9160c173b` |
| Head check | Read from the GitHub API at drafting time. Still open, not merged, `updated_at` 2026-11-27T18:23:19Z. Head unchanged from the pin, so no changed-scope inspection was needed. |
| Local integration | `2d2e6cb0b9f` on `orq/tp5znk/omni-21443-qwen-discovery-scope-a1` |
| Upstream diff | Read from `gh pr diff 21443`, kept outside the repository. 6 files, +189/-36. |

Recorded inputs reused, not repeated:

- Census row 1 in [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) records #21443 as "new, unrecorded", with the hand-over "overlap check against catalog #21432, then one provider-model-discovery unit" (lines 52 and 92). This report is that unit's scope check.
- The #2034 rules come from [9router-provider-dispositions-3000-3499-nov27.md](9router-provider-dispositions-3000-3499-nov27.md) (line 76) and [1073-quota-share-prerequisites.md](1073-quota-share-prerequisites.md) (line 46). They are cited, not re-derived.
- The catalog #21432 records reviewed here are [parity-catalog-doubao-21432.md](parity-catalog-doubao-21432.md) and related `parity-catalog-*-21432.md` files. They cover other providers, so there is no overlap on the Qwen registry entry.
- The #21409 reference in the upstream PR has no local disposition. A grep hit in `1073-june2-row-dispositions.md` is a commit-hash false positive for #3869, not a #21409 record.

Census paths do not match this tree. The census lists `src/lib/providerModels/tokenPlanModelDiscovery.ts`, and the upstream diff uses `src/app/api/providers/[id]/models/discovery/providerModelsConfig.ts` and `route.ts`. The local tree has neither `src/lib/providerModels/` nor the `discovery/` directory. Local discovery lives in `src/app/api/providers/[id]/models/*.js`. The census file list is therefore upstream-only and was not used as local evidence.

## What the upstream patch does

The title and body make three claims. Each maps to a diff hunk:

1. **Remove the public Token Plan catalog from `qwen-cloud-token-plan`.** `tokenPlanModelDiscovery.ts` narrows `isTokenPlanCatalogProvider()` to `bailian-coding-plan` only and drops the Qwen host branches. The public pricing-page catalog (`zeldaEasy.bmp.bmpTokenPlanServcie.modelIdList`) is kept for Bailian.
2. **Authenticated discovery through DashScope text filtering.** `providerModelsConfig.ts` adds `QWEN_CLOUD_TOKEN_PLAN_MODELS_CONFIG`, based on `DASHSCOPE_TEXT_MODELS_CONFIG`, with URL `https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/models`, Bearer auth, and `parseDashscopeTextModels`. `hardcodedModelsConfigIds.ts` registers the id.
3. **Regional URL resolution.** `route.ts` routes `qwen-cloud-token-plan` through `resolveAlibabaProviderModelsUrl`, so `china-beijing` connections hit a Beijing `/models` host. The upstream test asserts `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/models`.

Tests: upstream adds `tests/unit/qwen-cloud-token-plan-live-models-21409.test.ts` (node:test, mocked `fetch`) and updates `tests/unit/token-plan-model-discovery.test.ts`.

## Local trace

The local tree has a different discovery architecture. `PROVIDER_MODELS_CONFIG` has no `qwen-cloud` or `qwen-cloud-token-plan` entry, so the upstream `PROVIDER_MODELS_CONFIG` change has no local slot. Local discovery uses the registry `modelsFetcher` fallback.

| Step | Local path and line | What it does |
| --- | --- | --- |
| Route | [`src/app/api/providers/[id]/models/route.js`](../../../src/app/api/providers/[id]/models/route.js):1-56 | Loads the connection with `getProviderConnectionById` and delegates to `fetchConnectionModels`. No provider-specific URL logic. |
| Connection lookup | [`src/lib/db/repos/connectionsRepo.js`](../../../src/lib/db/repos/connectionsRepo.js):350 | Returns the stored connection. The decryption step for `apiKey` was not traced. Unresolved, see below. |
| Dispatch | [`fetchConnectionModels.js`](../../../src/app/api/providers/[id]/models/fetchConnectionModels.js):142 | Entry point. |
| Proxy | `fetchConnectionModels.js`:236 | `resolveConnectionProxyConfig(connection.providerSpecificData)`, passed through `proxyAwareFetch`. |
| Config lookup | `fetchConnectionModels.js`:285 | `PROVIDER_MODELS_CONFIG["qwen-cloud-token-plan"]` is undefined. |
| Fallback | `fetchConnectionModels.js`:291-293 | `AI_PROVIDERS[provider].modelsFetcher` is used, then `fetchRegistryFetcherModels`. |
| Registry fetcher | [`open-sse/providers/registry/qwen-cloud-token-plan.js`](../../../open-sse/providers/registry/qwen-cloud-token-plan.js):76-79 | `modelsFetcher: { url: ".../ap-southeast-1.../compatible-mode/v1/models", type: "openai" }`. Static URL. No region, no `excludeIdPattern`. |
| Credentials | `fetchConnectionModels.js`:92 and [`src/lib/providerProbe.js`](../../../src/lib/providerProbe.js):246-262 | `buildProviderProbeHeaders(PROVIDERS[provider], connection.apiKey)`. No `auth` block in the registry entry, so the default is `Authorization: Bearer <apiKey>`. |
| Request | `fetchConnectionModels.js`:94-97 | `proxyAwareFetch(fetcher.url, …, proxyOptions)` with an 8 s timeout. |
| Filtering | `fetchConnectionModels.js`:105-107 | Applies only `fetcher.excludeIdPattern` when present. Nothing else filters ids. |
| Region UI | [`src/shared/components/EditConnectionModal.js`](../../../src/shared/components/EditConnectionModal.js):110-113 | Loads `region` only when `AI_PROVIDERS[provider].regions` exists. The registry entry has no `regions`, so no region is loaded or saved for this provider. |
| Existing test | [`tests/unit/tier-a-apikey-providers.test.js`](../../../tests/unit/tier-a-apikey-providers.test.js):78-81 | Asserts `modelsFetcher.url === transport.validateUrl` for `qwen-cloud-token-plan`. |

Other local facts checked:

- No `zeldaEasy…modelIdList`, `isTokenPlanCatalogProvider`, `buildTokenPlanCatalogRequest` or `bmpTokenPlan` code exists in `src/`, `open-sse/` or `tests/`. The public Token Plan catalog path is absent.
- No `resolveAlibabaProviderModelsUrl`, `resolveAlibabaProviderRegion`, `isDashscopeTextModelId`, `parseDashscopeTextModels` or `DASHSCOPE_TEXT_MODELS_CONFIG` exists. `open-sse/services/dashscopeTextModels*` does not exist.
- `excludeIdPattern` is used only by `open-sse/providers/registry/grokified.js` and `logfare.js`. No DashScope or Qwen registry entry uses it.
- The registry notice at `qwen-cloud-token-plan.js`:11 says "select its Singapore or Beijing region". No Beijing URL, region field or region selector exists in the registry or the edit modal.

## Dispositions

### Already present

- **P1. Public Token Plan catalog shortcut.** Absent locally. The upstream removal is not applicable. Nothing to port.
- **P2. Authenticated `/models` discovery at the Singapore host.** `qwen-cloud-token-plan` lists models from `https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/models` with Bearer auth, using `connection.apiKey` and the connection proxy options (`fetchConnectionModels.js`:92-97, 236; registry `qwen-cloud-token-plan.js`:76-79). The endpoint choice matches the upstream test host, and the validate URL matches it (`tier-a-apikey-providers.test.js`:78-81).

### Verified gap

- **G1. No DashScope text filter.** Upstream filters by a chat-model rule (`isDashscopeTextModelId`), so media, audio, video, image and `auto` ids are dropped and `qwen4-max` is not blocked by an allowlist. Locally the registry fetcher has no `excludeIdPattern` (`qwen-cloud-token-plan.js`:76-79), and `fetchRegistryFetcherModels` applies only that pattern (`fetchConnectionModels.js`:105-107). Every id the endpoint returns is imported. This follows from the source. It was not checked against a live response.
- **G2. No regional selection.** The local registry hardcodes Singapore in `transport.baseUrl`, `transport.validateUrl` and `modelsFetcher` (`qwen-cloud-token-plan.js`:18-19, 77). The Beijing choice in the notice (line 11) has no effect on discovery or validation. A Beijing key is sent to the Singapore host. Because the registry has no `regions`, the edit modal never saves a region for this provider (`EditConnectionModal.js`:110-113). Whether a Beijing account works on the Singapore host is unresolved and needs a live check, which is forbidden here.

### Unresolved

- **U1. Beijing host.** `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/models` appears only in the upstream test. Its correctness as a live endpoint was not checked, and no live call was allowed.
- **U2. Upstream filter behavior.** The upstream filter depends on `open-sse/services/dashscopeTextModels.ts`, which is not in the PR diff and is absent locally. The upstream test assertions are taken as the claimed behavior. They were not checked against the module.
- **U3. Upstream region UI.** The six upstream files do not add a region selector for this provider. Whether upstream exposes one elsewhere was not checked.
- **U4. `apiKey` decryption.** Whether `getProviderConnectionById` returns a decrypted `apiKey` was not traced past `connectionsRepo.js`:350.
- **U5. `qwen-cloud` sibling.** The plain `qwen-cloud` registry entry (`open-sse/providers/registry/qwen-cloud.js`) also has an unfiltered `modelsFetcher` on `dashscope-intl`. Out of this unit. Same G1 shape, a separate decision.

## Overlap with #2034 (provider sign-in parity)

Recorded #2034 rules (cited above):

- Web-session executors never send credentials to another origin on redirect (#2332, #2333).
- Provider surfaces are staged privately with closed mocks and admitted in a serial registration batch.
- #2034 owns how provider credentials are stored, imported and guarded.

Where this unit touches that scope:

- **G1 does not touch #2034.** It adds an `excludeIdPattern` on a static registry fetcher. No credential, cookie, redirect or new origin changes.
- **G2 does touch #2034.** A region choice changes which origin receives the stored API key. The credential-origin rule applies. Any region support must use a fixed, allowlisted set of origins chosen from the connection's `region`, never a free-form URL. It must follow #2034's staged, mocked admission pattern and must not add a second credential or sign-in mechanism. It should not ship in the same change as G1.

## Proposed bounded work, not implemented

If the owner approves G1, the minimal scope is:

- **Code:** add `excludeIdPattern` to `modelsFetcher` in [`open-sse/providers/registry/qwen-cloud-token-plan.js`](../../../open-sse/providers/registry/qwen-cloud-token-plan.js). The pattern must exclude non-chat DashScope ids (for example `^auto$`, image, video, audio, asr, tts, embedding, rerank, ocr, and `wan`). The exact pattern must be checked against the chat ids in the same file's `models` list. Do not hand-edit `open-sse/providers/registry/index.js` or `open-sse/AGENT-INDEX.md`. Run `gen:agent-index` only if its output changes.
- **Docs:** AGENTS.md requires a doc update for a behavior change. Update the `qwen-cloud-token-plan` row in [`docs/providers/catalog.mdx`](../../../docs/providers/catalog.mdx):329, or add a short note next to the change.
- **Mock regression tests** (Vitest, in `tests/unit/`, no network, no credentials):
  - `qwen-cloud-token-plan discovery imports chat ids from a mocked /compatible-mode/v1/models response`
  - `qwen-cloud-token-plan discovery excludes wan, image, audio, asr and auto ids from the mocked response`
  - `qwen-cloud-token-plan discovery sends Bearer apiKey to the Singapore /models host through proxy options`
  - Keep the existing `tier-a-apikey-providers.test.js` assertion. Do not duplicate it.
- **Not in G1:** no route change, no `PROVIDER_MODELS_CONFIG` entry, no region field, no Beijing URL, no catalog removal.

If the owner approves G2 separately, it needs its own unit. It needs a registry `regions` block with fixed origins, an edit-modal region field, and `EditConnectionModal` wiring. It also needs a #2034 overlap review before code is written, and a live-check decision for U1.

Mock tests for G2, if approved, would include `qwen-cloud-token-plan china-beijing connection uses the Beijing /models origin` and `qwen-cloud-token-plan rejects unknown region values`.

## Evidence

- Head and base were read from the GitHub API for `cheaper-inference/OmniRoute#21443`. The diff was read from `gh pr diff`. Both stayed in scratch storage outside the repository.
- No live provider calls, credentials, installs, test runs or GitHub writes were made.
- Evidence command, from the unit contract:

```sh
test -s internal/docs/port-reports/omni-21443-qwen-discovery-scope.md && timeout 300 node scripts/check-docs.mjs && git diff --check
```

Result at drafting: `test -s` passed, `check-docs.mjs` printed "Documentation integrity checks passed." (exit 0), and `git diff --check` exited 0. Run under `env -i` with a private HOME, TMPDIR and DATA_DIR under `/var/tmp/omni21443`, no credentials, 300 s ceiling.
