# Frozen source-proof recovery 03

Freeze: `2026-11-27T23:49:25.752045+00:00`, 9router default head `5ae63d22847e07042e235b40e1d926b65e509013`. Downstream examined at `1106e52b962913b4b44ba76bc56d03288c721eb3`. This report does not assert overall parity. Primary reports and their earlier referenced rows were read before source recovery. Their absence-based non-applicability judgments remain superseded by unresolved primary rows unless a disposition below settles the recovered scope.

The GitHub REST compare endpoint returned HTTP 403, `API rate limit exceeded`, for each exact base/head pair. All seven fixed commit objects were subsequently fetched together into a private temporary bare Git store, without querying current upstream heads or PR revisions. Comparisons below use `git diff <base> <head>`; source links are pinned. Tests mentioned below are existing source or mock tests, not new executions or live-provider evidence.

## Row 337: #4887

Primary [row, line 18](9router-freeze-pr-dispositions-0326-0350.md#L18); prior [row 176, line 22](open-prs-nov25-05.md#L22). Base `87a74e1bda3677193c6f71a7e2100c90311f0689`, head `4aadeea762bb709da35e605e372648f77297a89f`. [Pinned compare](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...4aadeea762bb709da35e605e372648f77297a89f); [feature commit](https://github.com/decolua/9router/commit/4aadeea762bb709da35e605e372648f77297a89f).

The exact comparison spans 141 files, including catalogs, executors and routing, capabilities and pricing, translators, auth and quota, dashboard, docs and tests. Its merge base is the head's parent `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8`, so much of the comparison is branch drift. The feature commit itself changes nine files: four catalog entries, capabilities, pricing, thinking levels, thinking translation and a unit test. It adds four Argon price entries at input 2, output 10 and cached 0.10, and Antigravity tier mappings to `gemini-4-argon(high|medium|low)` with the bare alias selecting medium.

Downstream has [Gemini, line 40](../../../open-sse/providers/registry/gemini.js#L40) and [Vertex, line 51](../../../open-sse/providers/registry/vertex.js#L51) entries, and [Antigravity, lines 71-75](../../../open-sse/providers/registry/antigravity.js#L71) maps tiers to different upstream IDs and the bare alias to high. The existing [Antigravity source-parity test, line 59](../../../tests/unit/antigravity-current-source-parity.test.js#L59) records that alias distinction against a different upstream. The downstream pricing file has no Argon price entry. These observations do not resolve the feature's full contract or the larger comparison.

**Disposition: unresolved.** Review the catalog and price resolution, thinking clamp and Antigravity wire IDs against the pinned feature and existing root/review decisions; account for the remaining comparison by logical scope and prior reports before deciding whether any difference requires a port. Do not overwrite the existing alias decision based on the feature commit alone.

## Row 458: #4578

Primary [row 458, line 14](9router-freeze-pr-dispositions-0451-0475.md#L14); prior [row 268, line 34](open-prs-nov25-07.md#L34). Base `a99cf57239ff778b61e434c2786009d5ed1c412c`, head `a1250ee9eac67ada1bb8c473327e6788d5f6b91b`. [Pinned compare](https://github.com/decolua/9router/compare/a99cf57239ff778b61e434c2786009d5ed1c412c...a1250ee9eac67ada1bb8c473327e6788d5f6b91b) changes only capabilities and one unit test. It assigns exact `grok-build` vision, reasoning and search, OpenAI thinking, 500000 context and 64000 output; its test checks limits, vision and reasoning.

Downstream [capabilities, line 272](../../../open-sse/providers/capabilities.js#L272) explicitly assigns 256000 context, null output, no reasoning or search to `grok-build`. Existing [reasoning-strip tests, line 9](../../../tests/unit/grok-cli-reasoning-strip.test.js#L9) describe and test a non-reasoning Grok Build path. This is a substantive conflict with an existing downstream behavior, not a missing registry entry or proof that the upstream limits are correct.

**Disposition: unresolved behavior conflict.** Flag the existing Grok CLI contract to root/auth/review owners for an evidence-backed decision on subscription limits and capabilities before any change; retain the existing tests as mock/source evidence, not live verification.

## Row 463: #4565

Primary [row 463, line 19](9router-freeze-pr-dispositions-0451-0475.md#L19); prior [row 270, line 36](open-prs-nov25-07.md#L36). Base `87a74e1bda3677193c6f71a7e2100c90311f0689`, head `439ace559c8e6f803f01080f05abb58fdf4d3007`. [Pinned compare](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...439ace559c8e6f803f01080f05abb58fdf4d3007) has 26 files. Scope: CLI entry and dependencies; ACP agent, authentication, configuration, gateway and SSE, loop, MCP, sessions and permission-guarded tools; connect argument handling and Zed settings; model API visibility for no-auth providers; documentation and unit tests for agent, sessions, connect and models.

The downstream [launcher](../../../cli/cli.js) and [models route](../../../src/app/api/v1/models/route.js) exist, while the source ACP and connect command paths have no direct counterparts at the pinned downstream head. The existing [Zed sign-in tests, line 12](../../../tests/unit/zed-signin-parity.test.js#L12) cover provider identity and OAuth, not this editor-side ACP integration. This is not an authorization to add or activate an agent.

**Disposition: unresolved behavior gap.** Root/auth/review owners should compare ACP tool permissions and credential storage, Zed configuration, connect parsing and no-auth model visibility with existing claims and tests before selecting any implementation. Separate those decisions from Zed provider OAuth.

## Row 464: #4564

Primary [row 464, line 20](9router-freeze-pr-dispositions-0451-0475.md#L20); prior [row 271, line 37](open-prs-nov25-07.md#L37). Base `a99cf57239ff778b61e434c2786009d5ed1c412c`, head `279ad2c62f4495da6ff3307ff31b9ff844bd2ab4`. [Pinned compare](https://github.com/decolua/9router/compare/a99cf57239ff778b61e434c2786009d5ed1c412c...279ad2c62f4495da6ff3307ff31b9ff844bd2ab4) changes the TokenHarbor registry notice and fallback list plus a test: five free IDs, retained paid seeds, live discovery, capability suffix resolution and pricing assertions. The price test permits a numeric nonzero price and does not prove free billing.

Downstream [TokenHarbor registry, lines 1-27](../../../open-sse/providers/registry/tokenharbor.js#L1) intentionally uses an empty seed list and authenticated discovery. [Provider test, lines 38-48](../../../tests/unit/tokenharbor-provider.test.js#L38) asserts empty seeds and mocks the catalog; [model-list test, lines 19-30](../../../tests/unit/tokenharbor-model-list.test.js#L19) mocks discovery. Neither proves the upstream offline fallback or current live availability.

**Disposition: unresolved behavior difference.** Ask root to adjudicate the deliberate authenticated-catalog policy versus an unauthenticated offline seed list, including capability and price resolution; do not add duplicate provider registration.

## Row 469: #4546

Primary [row 469, line 25](9router-freeze-pr-dispositions-0451-0475.md#L25); prior [row 276, line 42](open-prs-nov25-07.md#L42). Base `a99cf57239ff778b61e434c2786009d5ed1c412c`, head `a5d922577dd3647a5470848848d4379b57833395`. [Pinned compare](https://github.com/decolua/9router/compare/a99cf57239ff778b61e434c2786009d5ed1c412c...a5d922577dd3647a5470848848d4379b57833395) changes two files only: adds `mimo-v2.6-pro` and `mimo-v2.6-flash` to Xiaomi TokenPlan and `minimax-m2.5` and `glm-5` to the Kiro MITM model list. It does not change a CLI executable.

Downstream [Xiaomi TokenPlan catalog, lines 54-55](../../../open-sse/providers/registry/xiaomi-tokenplan.js#L54) and [Kiro list, lines 45-53](../../../src/shared/constants/cliTools.js#L45) contain all four exact entries. Existing [Kiro model test, line 7](../../../tests/unit/port9r-kiro-models-4709.test.js#L7) asserts the Kiro entries; the separate [MiMo model test, line 24](../../../tests/unit/port-4245-mimo-v2.6.test.js#L24) covers MiMo IDs in another provider catalog, not TokenPlan routing.

**Disposition: already present.** Exact changed model entries exist in both downstream counterparts. Catalog source evidence establishes this narrow addition; it does not establish live-provider or MITM integration behavior.
