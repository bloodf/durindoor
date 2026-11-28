# 9router provider dispositions 5000–5906 — November 27

Observed at **2026-11-27 16:56 UTC**.

## Snapshot

- Source: decolua/9router master, head `5ae63d22847e07042e235b40e1d926b65e509013`, unchanged since the November 27 census.
- Local worktree: `orq/tp5znk/9router-disposition-5000-5906-a1`, pre-report HEAD `ab387ffba56d618071a6a3c50384b554a1706571`.
- Read-only gh API enumeration found **297** open PRs in range. All 297 current full head SHAs match the November 27 census pins; none missing or changed. No GitHub writes.
- Final unchanged-head dispositions reused from the census and linked reports. Historical provider-feature exclusions were reopened: a new feature was not automatically classified not applicable.
- Scope: provider catalogs/auth, connection and transport behavior, and per-connection routing. This bounded report does not claim global parity.

## Verified gaps requiring ports

### #5731 — Compatible-node custom outbound headers

Source SHA: `96ad0cad403aabcf79e23e3721265f04ea36cb56`. [PR](https://github.com/decolua/9router/pull/5731)

The source adds node-scoped headers across compatible chat, embeddings, and validation. Local [DefaultExecutor](../../../open-sse/executors/default.js), [compatible embedding adapter](../../../open-sse/handlers/embeddingProviders/openaiCompatNode.js), [node routes](../../../src/app/api/provider-nodes/route.js), and [credential selection](../../../src/sse/services/auth.js) have no custom-header read/apply path. Firecrawl's headers are unrelated.

**Workorder:** Persist and validate custom headers per compatible node; apply them only to compatible chat, embeddings, and probes. Resolve the supported API-key placeholder request-locally. Preserve built-in provider behavior.

**Acceptance tests:** configured API key and user-agent are sent; custom Authorization replaces the generated value without duplicate case variants; Host and CR/LF values are rejected; embeddings receive the same safe headers; built-in providers and custom-embedding nodes ignore them; refresh retains settings without copying them into credentials. Source test references: `compatible-custom-headers.test.js` and `compatible-custom-headers-routes.test.js`.

### #5865 — Client identity profiles for compatible nodes

Source SHA: `5a4103c928bf2694ae08a56a37538f038cd0bf17`. [PR](https://github.com/decolua/9router/pull/5865)

The earlier “already present” row covers only the Anthropic-compatible /v1 validation fix; its report explicitly says the identity-profile feature is absent. Local [Codex identity](../../../open-sse/config/codexIdentity.js) and [Muse identity](../../../open-sse/config/museCode.js) are provider-specific, not compatible-node profiles. The <a href="../../../src/app/(dashboard)/dashboard/providers/[id]/EditCompatibleNodeModal.js">compatible-node editor</a>, [validation route](../../../src/app/api/provider-nodes/validate/route.js), and [DefaultExecutor](../../../open-sse/executors/default.js) are the integration points.

**Workorder:** Add bounded selectable identity profiles to compatible-node settings and resolve them into request-local chat, embedding, and validation headers. Keep identity node-scoped and leave built-in provider identities unchanged.

**Acceptance tests:** each profile emits its documented headers; explicit custom values follow documented precedence; invalid profile IDs fail/fallback deterministically; identity does not cross nodes; built-in OAuth/API-key providers retain current identity. Source test references: `client-identity-headers.test.js` and `compatible-client-identity-routes.test.js`.

### #5866 — Configurable provider skip rules and transport retry policy

Source SHA: `0f78c6ff29445e71f2ed6d5b30b25e39e1bd1f69`. [PR](https://github.com/decolua/9router/pull/5866)

Local [runtimeConfig.js](../../../open-sse/config/runtimeConfig.js) and [BaseExecutor](../../../open-sse/executors/base.js) already evaluate a request-local retry policy. The remaining source behavior is settings persistence, operator controls, and dispatch wiring. Local [settings API](../../../src/app/api/settings/route.js), [settings repo](../../../src/lib/db/repos/settingsRepo.js), and <a href="../../../src/app/(dashboard)/dashboard/profile/page.js">profile page</a> do not expose or supply the rules.

**Workorder:** Persist and validate provider retry settings, add profile controls, and pass resolved settings into the existing chat/combo retry engine; no-policy behavior stays unchanged.

**Acceptance tests:** no policy retains current retries; a matching skip rule stops same-account retries and permits account fallback; retry rules obey transport-attempt ceilings; provider settings override global settings; malformed settings fail safely and do not mutate shared executor configuration. Source test references: `account-retry-semantics.test.js`, `settings-retry-attempts-validation.test.js`, and `routing-meta.test.js`.

### #5161 — Per-account quota reserve

Source SHA: `884f5be9bf2d71f19d1d19a44833ecc99947172a`. [PR](https://github.com/decolua/9router/pull/5161)

Local [quota selection](../../../src/shared/services/quotaSelection.js) ranks quota pressure and competitor reservations, but does not persist a per-connection reserve percentage. The source stores `providerSpecificData.quotaReserve`; local [EditConnectionModal](../../../src/shared/components/EditConnectionModal.js), [auth selection](../../../src/sse/services/auth.js), and [quota dispatch](../../../open-sse/services/quota/dispatch.js) do not consume it.

**Workorder:** Add per-connection reserve settings for supported account-wide windows and use them in eligibility/ranking before dispatch. Keep no-reserve defaults and allow routing when every account is at reserve.

**Acceptance tests:** above-reserve account remains eligible; at/below-reserve account yields to an eligible alternative; all-at-reserve still routes; unknown/per-model windows are ignored; empty reserve clears. Source tests: `quota-reserve-routing.test.js` and `quota-windows.test.js`.

### #5852 — QwenWork and QwenWork Enterprise OAuth

Source SHA: `b2d6ef6d1684a1c4fd1e38b964e4f8b1fcaefcfc`. [PR](https://github.com/decolua/9router/pull/5852)

Source adds Qoder-family public and enterprise OAuth sites, domain-bound enterprise credentials, device-flow parameters, account-context parsing, and model/usage routing. Local [Qoder executor](../../../open-sse/executors/qoder.js), [model service](../../../open-sse/services/catalogs/qoderModels.js), <a href="../../../src/lib/oauth/providers.js">OAuth registry</a>, and [OAuth service](../../../src/lib/oauth/services/qoder.js) have no QwenWork site variants.

**Workorder:** Extend the Qoder adapter with public and enterprise sites. Validate and persist enterprise host at sign-in; route catalog, refresh, inference, usage, and attachment calls only to that host.

**Acceptance tests:** public flow sends required client ID/redirect URI and parses account-context user; enterprise flow rejects invalid/missing domains before token exchange; valid host persists through refresh and is used for every endpoint; public accounts never inherit enterprise host; model and attachment requests use correct site. Mock OAuth/API responses; no credentials required.

### #5882 — AI/ML API live catalog and Toolbox web search/fetch

Source SHA: `dd67a0af2d579f9ed860eecba007c2598ae8fedb`. [PR](https://github.com/decolua/9router/pull/5882)

Provider entry and key validation are present in [aimlapi.js](../../../open-sse/providers/registry/aimlapi.js), covered by [key validation test](../../../tests/unit/port9r-5882-aimlapi-key-validation.test.js). The live chat-model list and Toolbox search/fetch are missing from local [search builders](../../../open-sse/handlers/search/callers.js), [normalizers](../../../open-sse/handlers/search/normalizers.js), [fetch handler](../../../open-sse/handlers/fetch/index.js), and provider model route. Source direct transport binds the key to tools.aimlapi.com and rejects redirects.

**Workorder:** Add chat-only live model discovery and search/fetch config and handlers. Add host-locked transport to `https://tools.aimlapi.com/v1/tools/run`; reject redirects before Authorization can leave the host. Keep existing key validation. Optional Cowork MCP catalog entry is outside provider/connection runtime.

**Acceptance tests:** discovery filters to chat-completions models; search maps country/time/domain filters and normalizes output; fetch accepts Markdown and enforces max characters; timeout/error/incomplete run fail; redirect sends no credential to a second host; cost/accounting metadata is preserved. Source test references: `aimlapi-provider.test.js` and `aimlapi-transport.test.js`.

### #5869 — TTOken API-key gateway

Source SHA: `eb845fe97908471be49cf5df4f8072575f3b86ac`. [PR](https://github.com/decolua/9router/pull/5869)

The local [provider registry](../../../open-sse/providers/registry/index.js) has no TTOken entry. Source adds a bearer API-key chat gateway, protected key validation, vendor-prefixed model IDs, and an auto model.

**Workorder:** Add/register its provider entry, aliases, validation endpoint, and model seed.

**Acceptance tests:** fixed chat endpoint and bearer auth; /v1/models validation; split model IDs at provider prefix only; retain ttoken/auto and passthrough unknown vendor models; omit duplicate and approval-gated models. Source test: `ttoken-provider.test.js`.

### #5571 — MartLLM chat and image generation

Source SHA: `9e0fcc37f0117cc9d17b52de2519a06ab9d90291`. [PR](https://github.com/decolua/9router/pull/5571)

The source adds a MartLLM API-key provider and image dispatch. Local [registry](../../../open-sse/providers/registry/index.js), [image-provider dispatcher](../../../open-sse/handlers/imageProviders/index.js), and provider validation have no MartLLM entry.

**Workorder:** Add/register its chat configuration and image adapter; wire model discovery and key validation.

**Acceptance tests:** chat uses documented endpoint and bearer key; supported image models preserve prompt/options; unsupported models and malformed responses use the normal error envelope; invalid keys are not persisted. Compare source registry and `tests/unit/martllm-provider.test.js`.

### #5293 — CloudGPU API-key gateway

Source SHA: `d43d1384fd3ba8d3b61e02ae66de222a0cb46e72`. [PR](https://github.com/decolua/9router/pull/5293)

The local [provider registry](../../../open-sse/providers/registry/index.js) has no CloudGPU entry. Source adds an API-key gateway with protected account validation and seeded models.

**Workorder:** Add/register CloudGPU’s provider entry, aliases, validation URL, and model seed; probe its protected account endpoint.

**Acceptance tests:** valid keys use /v1/gpu/account rather than public models; invalid keys fail; aliases/models resolve; redirects do not receive credentials. No live key required.

### #5838 — TLS ECDH curve list for direct/proxy transport

Source SHA: `3a69db97c8e9ce33da1e53ec9b1579f2e6dd4378`. [PR](https://github.com/decolua/9router/pull/5838)

Local [proxyFetch.js](../../../open-sse/utils/proxyFetch.js) configures direct and proxied Undici dispatchers without a curve list. Source sets `X25519:prime256v1:secp384r1` by default and an environment override. This is a concrete connection/transport behavior; Node-default negotiation does not establish the reported network compatibility.

**Workorder:** Add a DurinDoor-named curve setting to both direct and proxied dispatcher TLS options, with an override.

**Acceptance tests:** default list reaches direct Agent and ProxyAgent; explicit override reaches both; proxy configuration leaves direct options intact; dispatcher recreation applies configuration. Source test: `proxy-tls-ecdh-curve.test.js`.

### #5547 — Per-connection media pools

Source SHA: `540ba56b6f3b9ab88b04b70424859ed1a0ca3ec7`. [PR](https://github.com/decolua/9router/pull/5547)

The prior residual report marks this applicable but deferred. Local media uses <a href="../../../src/app/(dashboard)/dashboard/providers/components/ConnectionsCard.js">ConnectionsCard</a> and [auth selection](../../../src/sse/services/auth.js); there is no per-kind connection pool selection. The existing [image edit route](../../../src/sse/handlers/imageEdit.js) has key-scoped selection and quota preflight that a port must preserve.

**Workorder:** Add per-connection service-kind pool selection across media preflight, auth, retry, and fallback; preserve key restrictions and the shared-pool default.

**Acceptance tests:** media connection selected for media and excluded from chat; chat connection excluded from separated media pool; key-scoped keys only select related connections; preflight/fallback stay inside selected pool; unset configuration preserves shared routing. Evidence: [media and connection residuals](1072-media-and-detail-residuals.md).

## Reused dispositions and scope decisions

Reused the exact-head rows from [November 27 census](2026-11-27-full-parity-refresh.md), [Nov. 27 A](1072-nov27-am.md), [B](1072-nov27-b.md), [C](1072-nov27-c.md), [D](1072-nov27-d.md), [E](1072-nov27-e.md), [Nov. 26 intake](1072-nov26-eve.md), and [Nov. 26 final dispositions](1072-nov26-eve-port.md). The census pins match current API heads.

- #5604 Keenable's keyless public search/fetch, #5515 JembatanAI, #5343 HCNSec, #5673 AvalAI, #5458 LLMTR, and #5039 DotHoosh are present/ported at unchanged heads. Current tests include [Keenable](../../../tests/unit/port9r-keenable-web-provider-5604.test.js), [JembatanAI](../../../tests/unit/jembatanai-provider.test.js), and [HCNSec](../../../tests/unit/hcnsec-provider.test.js).
- #5864 HTTP 200 upstream failures is ported with per-surface evidence in [the Nov. 26 port report](1073-nov26-night-ports.md). #5859 soonest reset is present as earliest-reset selection in [auth.js](../../../src/sse/services/auth.js) and [its regression test](../../../tests/unit/port9r-earliest-reset-4709.test.js). #5490 keyless compatible endpoints are ported in [the Nov. 25 follow-up](open-prs-nov25-02-port-2.md).
- #5865’s earlier “already present” result covered only the validation URL fix, not client identity profiles. #5866’s earlier “not applicable” result excluded operator retry configuration; this report reopens the provider retry surface.
- #5882 key validation is ported. Its live model discovery and Toolbox endpoints remain gaps. The AI/ML-specific curve executor is unnecessary because local proxyFetch has no restricted curve list. Cowork MCP catalog is outside runtime provider/connection scope.
- #5604’s historical exclusion is superseded: current local registry and behavior test demonstrate the keyless public tier.

No credentials or live services were used. Acceptance plans use mocked HTTP/OAuth responses; no browser/device simulator is needed. Focused evidence tests passed: 6 files, 52 tests; see the exact command below.

## Covered current open PRs

All 297 current PR heads were enumerated and matched to census pins. Final unchanged-head dispositions are reused; gap rows above split their PRs by behavior reviewed.

#5906, #5904, #5903, #5902, #5901, #5900, #5899, #5898, #5897, #5896, #5895, #5894, #5891, #5890, #5889, #5888, #5887, #5885, #5884, #5882, #5881, #5880, #5879, #5878, #5877, #5876, #5874, #5870, #5869, #5868, #5867, #5866, #5865, #5864, #5863, #5862, #5861, #5860, #5859, #5856, #5853, #5852, #5851, #5850, #5847, #5846, #5844, #5840, #5839, #5838, #5837, #5836, #5834, #5832, #5831, #5829, #5825, #5820, #5819, #5818, #5816, #5811, #5809, #5808, #5807, #5806, #5805, #5804, #5802, #5799, #5798, #5796, #5793, #5792, #5786, #5784, #5782, #5781, #5780, #5776, #5775, #5771, #5767, #5758, #5757, #5755, #5754, #5751, #5744, #5743, #5742, #5740, #5737, #5733, #5731, #5730, #5729, #5728, #5727, #5725, #5724, #5719, #5712, #5711, #5708, #5707, #5706, #5702, #5691, #5688, #5685, #5684, #5678, #5675, #5673, #5669, #5665, #5660, #5658, #5656, #5655, #5653, #5651, #5647, #5646, #5642, #5626, #5623, #5622, #5621, #5620, #5619, #5617, #5616, #5615, #5614, #5611, #5609, #5607, #5604, #5603, #5599, #5589, #5587, #5575, #5574, #5571, #5566, #5563, #5562, #5560, #5548, #5547, #5545, #5529, #5528, #5518, #5517, #5515, #5511, #5510, #5502, #5501, #5499, #5496, #5492, #5491, #5490, #5488, #5487, #5476, #5467, #5466, #5465, #5464, #5462, #5458, #5452, #5447, #5444, #5441, #5437, #5436, #5433, #5432, #5431, #5425, #5424, #5423, #5420, #5415, #5393, #5386, #5384, #5381, #5380, #5378, #5374, #5373, #5372, #5370, #5361, #5356, #5355, #5354, #5350, #5349, #5347, #5344, #5343, #5342, #5338, #5336, #5335, #5331, #5330, #5327, #5326, #5324, #5323, #5322, #5321, #5320, #5316, #5314, #5313, #5312, #5311, #5310, #5308, #5298, #5297, #5293, #5292, #5290, #5286, #5280, #5279, #5277, #5276, #5269, #5266, #5264, #5251, #5250, #5246, #5241, #5240, #5239, #5238, #5237, #5222, #5219, #5217, #5212, #5206, #5203, #5200, #5199, #5191, #5166, #5163, #5161, #5148, #5141, #5140, #5135, #5134, #5133, #5132, #5131, #5130, #5129, #5127, #5124, #5100, #5096, #5095, #5094, #5093, #5092, #5091, #5082, #5070, #5064, #5060, #5058, #5054, #5053, #5050, #5039, #5037, #5032, #5019, #5010, #5009, #5006


## Unresolved sources left

No provider/connection source is left unstated in this batch: verified gaps are listed above, unchanged final dispositions are reused, and remaining census rows are outside this bounded scope. This is not a global parity completion claim.


## Verification

- From `tests/`: `node node_modules/vitest/vitest.mjs run unit/port9r-5882-aimlapi-key-validation.test.js unit/port9r-keenable-web-provider-5604.test.js unit/jembatanai-provider.test.js unit/hcnsec-provider.test.js unit/port9r-earliest-reset-4709.test.js unit/keyless-compatible-connection-test-port.test.js --maxWorkers=2` — 6 files, 52 tests passed.
- `git diff --cached --check` passed.
