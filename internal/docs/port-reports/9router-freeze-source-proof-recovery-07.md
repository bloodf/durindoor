# Frozen source proof recovery 07

Freeze: `2026-11-27T23:49:25.752045+00:00`, upstream master `5ae63d22847e07042e235b40e1d926b65e509013`. Downstream examined at `1106e52b962913b4b44ba76bc56d03288c721eb3`. The primary rows and referenced earlier reports below remain historical records; this report narrows their unresolved questions. It does not establish complete parity across the census.

The GitHub compare API returned `HTTP Error 403: rate limit exceeded` for all five exact base/head pairs. Fixed SHA-to-SHA GitHub `.diff` comparisons succeeded, with no current PR or upstream-head lookup. The links below identify those immutable comparisons. Findings are source comparisons; existing tests are cited as test evidence, not as fresh execution or live-provider proof.

## Row 590, #4089

Primary: [batch row](9router-freeze-pr-dispositions-0576-0600.md), line 23. Earlier [already-present claim](open-prs-nov25-10.md), line 16, and [absence claim](9router-provider-dispositions-4000-4499-nov27.md), line 22, conflict. Base `17c4cc76877bd1755030a8414f8d0083f48dcccf`, head `1fd8db8573e1cee146df22b2497915393c9cdae5`; [pinned comparison](https://github.com/decolua/9router/compare/17c4cc76877bd1755030a8414f8d0083f48dcccf...1fd8db8573e1cee146df22b2497915393c9cdae5.diff).

The complete diff adds the registry definition and generated index wiring. The [local definition](../../../open-sse/providers/registry/ainetcafe.js), lines 1–32, matches its ID, display, API-key auth, endpoints, four model IDs, fetcher and passthrough. The [index](../../../open-sse/providers/registry/index.js) imports it. The [provider test](../../../tests/unit/ainetcafe-provider.test.js), lines 7–46, checks the derived transport and catalog, but does not exercise outbound authorization. The upstream diff itself adds no auth-header test or custom headers.

**Disposition: already present.** The older absence claim is stale for this checkout. Outbound authorization is not newly verified here; no live provider was contacted.

## Row 624, #3995

Primary: [batch row](9router-freeze-pr-dispositions-0601-0625.md), line 32. Earlier [alias-only claim](1073-nov26-midday.md), line 121, and [pool caveat](9router-provider-dispositions-3500-3999-nov27.md), line 112. Base `17c4cc76877bd1755030a8414f8d0083f48dcccf`, head `06efc0606ea4039260847d946388b8747270e19c`; [pinned comparison](https://github.com/decolua/9router/compare/17c4cc76877bd1755030a8414f8d0083f48dcccf...06efc0606ea4039260847d946388b8747270e19c.diff).

The four-file diff changes DeepSeek registry aliases, capabilities, capability-scoped adapter pool selection and tests. It scopes pools by requested **capability**, not provider: a vision request must not draw from an audio pool. [Local registry](../../../open-sse/providers/registry/deepseek.js), lines 58–60, maps the legacy IDs to the canonical ID. [Local capabilities](../../../open-sse/providers/capabilities.js), lines 137–148, instead give canonical `deepseek-flash` 128000/64000 rather than the pinned 1000000/384000; registry metadata carries the latter values. This conflicting metadata needs resolution through the actual capability lookup, not an assumption that either entry wins. The upstream `capacityAdapter.js` has no same-named local counterpart; that absence alone does not prove the capability-pool behavior is inapplicable. [Alias test](../../../tests/unit/deepseek-v41-flash-upstream-id.test.js) is existing evidence only.

**Disposition: unresolved behavior gap.** Trace effective DeepSeek capabilities and any equivalent fallback pool selection, including vision versus audio isolation, before deciding whether to port. Preserve existing alias work.

## Row 655, #3896

Primary: [batch row](9router-freeze-pr-dispositions-0651-0675.md), line 13; earlier [listing claim](1073-nov26-midday.md), line 144. Base `eb712ca821f0ba6bc41043fbd14494c5af5daba5`, head `9c1fa0d2ce1cb4ae343da9b6c473cf48574003ee`; [pinned comparison](https://github.com/decolua/9router/compare/eb712ca821f0ba6bc41043fbd14494c5af5daba5...9c1fa0d2ce1cb4ae343da9b6c473cf48574003ee.diff).

Both changed files are accounted for. The models route suppresses discovery for curated compatible models; [local model listing](../../../src/shared/models/modelListCore.js), lines 759–764, does so, with [curated-listing tests](../../../tests/unit/port9r-curated-compatible-models-3880.test.js). The UI diff auto-fetches suggestions and adds individual selected suggestions without importing the entire catalog. <a href="../../../src/app/(dashboard)/dashboard/providers/[id]/CompatibleModelsSection.js">Local UI</a>, lines 342–375, instead filters and imports the returned batch. Manual model addition exists, but that does not establish equivalent suggestion selection or persistence.

**Disposition: unresolved behavior gap.** Reconcile per-suggestion discovery and selection persistence with the existing import flow; retain the already-ported curated listing.

## Row 657, #3887

Primary: [batch row](9router-freeze-pr-dispositions-0651-0675.md), line 15; earlier [not-applicable claim](1073-nov26-midday.md), line 146, explicitly omitted streaming. Base `17c4cc76877bd1755030a8414f8d0083f48dcccf`, head `341948e2b506de31e145d735d8eedd41d34ff552`; [pinned comparison](https://github.com/decolua/9router/compare/17c4cc76877bd1755030a8414f8d0083f48dcccf...341948e2b506de31e145d735d8eedd41d34ff552.diff).

The five-file diff adds a Claude-format alias classifier, an Anthropic SDK OpenCode provider in the card preview and settings POST/DELETE, and same-format stream decloaking with a routing test. [Local streaming handler](../../../open-sse/handlers/chatCore/streamingHandler.js), lines 100–125, passes cloak state into passthrough; [stream implementation](../../../open-sse/utils/stream.js), line 1098, decloaks there, and [passthrough tests](../../../tests/unit/claude-passthrough-decloak.test.js), line 56, cover that behavior. This is an alternative to upstream's transform routing. The local <a href="../../../src/app/(dashboard)/dashboard/cli-tools/components/OpenCodeToolCard.js">OpenCode card</a> and [settings route](../../../src/app/api/cli-tools/opencode-settings/route.js) do not contain the pinned Anthropic SDK mirror or its model cleanup; [provider constants](../../../src/shared/constants/providers.js) do not contain the pinned format classifier. Source inspection does not prove prompt-cache hits.

**Disposition: unresolved behavior gap.** Preserve existing decloaking and reconcile the OpenCode Anthropic provider generation, settings update and removal with current ownership. Do not duplicate the stream fix.

## Row 662, #3880

Primary: [batch row](9router-freeze-pr-dispositions-0651-0675.md), line 20; [prior port report](1072-nov22-verify-9d05.md), line 11. Base `39e36d3d0c849e0e01dfeacddf111edf892448fc`, head `ed8069b622c734fbfffae0ba3accd3898bc45a72`; [pinned comparison](https://github.com/decolua/9router/compare/39e36d3d0c849e0e01dfeacddf111edf892448fc...ed8069b622c734fbfffae0ba3accd3898bc45a72.diff).

All twelve changed paths group into four registry host fields, modal/constants/provider-specific-data wiring, combo limit aggregation, curated compatible listings, and three corresponding test files. <a href="../../../src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js">Local modal</a>, lines 70 and 150–152, supports an Ollama connection host. [Local model listing](../../../src/shared/models/modelListCore.js), lines 494–496 and 759–764, aggregates combo capabilities and suppresses live discovery for curated compatible models; [curated tests](../../../tests/unit/port9r-curated-compatible-models-3880.test.js) document the existing port. [No-auth identity](../../../src/sse/services/auth.js), line 106, supports the earlier claim, although it is not a changed file in this comparison. The upstream self-hosted TTS, STT and embedding entries add connection-specific endpoints and a generic metadata-driven host field. [Local registry index](../../../open-sse/providers/registry/index.js) has different local audio providers, and [Ollama](../../../open-sse/providers/registry/ollama-local.js), line 59, includes embeddings. Absence of the three upstream IDs alone does not establish that corresponding endpoint configuration needs are inapplicable.

**Disposition: unresolved bounded host-field follow-up.** Preserve the earlier curated-listing port and existing combo, no-auth and Ollama work. Compare actual local self-hosted audio and embedding connection paths and their tests against the endpoint-saving contract before excluding or proposing any work.

No product code, tests, live providers, registration, branch switching or public actions were changed or exercised in this recovery.
