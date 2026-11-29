# 9router provider dispositions #4000–4499, November 27, 2026

Observed: 2026-11-27 16:56 UTC. Source: `decolua/9router`; local branch `orq/tp5znk/9router-disposition-4000-4499-a1`, starting head `ab387ffba56d618071a6a3c50384b554a1706571`. This is a bounded provider/connection review only; it makes no global parity claim.

## Inventory method and coverage

Read the contributor contract and `internal/docs/ai-tooling.md`. Reused only bounded 9router entries from `internal/docs/port-reports/1072-close-ledger-e.md`, `1072-nov22-verify-9e00.md`, `1072-nov22-verify-9e01.md`, `1072-nov22-verify-9e02.md`, `open-prs-nov25-09.md`, `open-prs-nov25-08-port-1.md`, `1072-1073-nov27-post-2686-provider-refresh.md`, `1072-1073-post-2690-dispositions.md`, and the relevant rows of `2026-11-24-upstream-census.md`. Census extraction was limited to this repository and PR range.

Read-only GitHub REST enumerated all 132 currently open 9router PRs in range and fetched their changed-file lists. Current source heads below are from that snapshot. The newest 9router global head cited by the Nov 27 provider refresh is `5ae63d22847e07042e235b40e1d926b65e509013`, equal to its census pin; the bounded snapshot therefore found no newer global source commits. PR-head differences from the November 24 census were treated as changed sources and checked against the actual file lists. PRs outside provider/connection behavior were excluded after file-scope review; this report does not claim dispositions for every non-provider row in the range.

Recorded final rows reused at unchanged heads (including ports already landed): #4499, #4491, #4484, #4469, #4460, #4415, #4408, #4406, #4404, #4400, #4388, #4378, #4371, #4367, #4336, #4330, #4305, #4292, #4151, #4133, #4073, #4055, and #4051. Details remain in the cited prior reports; unchanged final claims were not reimplemented. Local PR claims #2672–2680, #2633, #2670, #2688, #2689, and #2696 remain reserved; this batch did not supersede or duplicate them.

## Reviewed provider dispositions

The current open heads were checked against local implementations and tests, rather than only their titles. Five new-provider rows are already represented in this checkout:

| PR and current head | Disposition and concrete local evidence |
| --- | --- |
| [#4468](https://github.com/decolua/9router/pull/4468) `6a0b979d4142cdc70c22a2da627d353a94e05182` — Devin Cloud native tool calling | **Partially present; exact native API remainder unresolved.** Local Devin cloud-agent work exists in `open-sse/providers/registry/devin.js`, `src/lib/oauth/services/devin-desktop.js`, and `tests/unit/devin-cloud-agent-validation.test.js`, but that source tests the `/v1/sessions` cloud-agent API and deliberately fail-closes chat dispatch. Upstream #4468 adds a different native `server.codeium.com` GetChatMessage protobuf executor with tool calling and per-connection `GetCliModelConfigs` discovery. The verified gap is limited to that native transport/model-discovery behavior. Work order: port framing/auth/request/response handling and live model discovery from the cited upstream head, preserving the existing Devin agent validation behavior. Acceptance tests: `node node_modules/vitest/vitest.mjs run tests/unit/devin-executor.test.js tests/unit/devin-oauth.test.js --maxWorkers=2` plus a contract test for compressed and uncompressed frames, tool-call decoding, and model discovery. Credentials unavailable: use mocked fetch and protobuf fixtures; no simulator. |
| [#4467](https://github.com/decolua/9router/pull/4467) `1349afe20ea3ef467592d8b3154c3d25172537a4` — Cheaper Inference | **Already present.** `open-sse/providers/registry/cheaperinference.js`, its import in `open-sse/providers/registry/index.js`, and `tests/unit/cheaperinference-provider.test.js` cover registry/model endpoint wiring. |
| [#4429](https://github.com/decolua/9router/pull/4429) `825aad427a62e2b3e623c483307032f1117811e2` — NaN.Builders | **Already present.** `open-sse/providers/registry/nan.js`, registry import, and `tests/unit/nan-provider.test.js` cover chat, model discovery, quota, and service endpoints. |
| [#4089](https://github.com/decolua/9router/pull/4089) `1fd8db8573e1cee146df22b2497915393c9cdae5` — Ainetcafe (Kimi K3) | **Verified gap.** Current upstream diff adds `open-sse/providers/registry/ainetcafe.js` and registry wiring. No corresponding registry module or test exists locally. Work order: compare full provider definition and port registry/model/auth routing. Acceptance: provider registry test verifies ID, URL, headers and Kimi K3 model; mocked executor request asserts final URL and authorization header. Literal target: `node node_modules/vitest/vitest.mjs run tests/unit/ainetcafe-provider.test.js --maxWorkers=2`. Credentials unavailable: mocked provider responses; no simulator. |
| [#4227](https://github.com/decolua/9router/pull/4227) `55445006f9c3c7c79eeb4826a574932d6ea743e0` — OrcaRouter API key and OAuth PKCE | **Already present.** `open-sse/providers/orcarouterCatalog.js`, `open-sse/providers/registry/orcarouter.js`, `src/lib/oauth/orcarouterProvider.js`, `src/lib/oauth/providers.js`, `src/lib/db/repos/connectionsRepo.js`, and tests `tests/unit/orcarouter-catalog.test.js`, `orcarouter-pkce.test.js`, `orcarouter-lifecycle.test.js`, and `orcarouter-selector.test.js` cover catalog, OAuth, persistence and selector paths. No live credential test was run. |

## Final dispositions reused for candidate-looking rows

- #4492 (`91ec1fb444a089012d463b69fa36acce29523c9b`): **already present** per `open-prs-nov25-08-port-1.md`; selected-connection model test pinning is covered by local model-test routing behavior. The present report does not repeat that earlier behavior review.
- #4469 (`e64937885bffdef6ca0a4fbed3876de0d9aea2cb`): **ported** per `1072-nov22-verify-9e01.md`.
- #4460 (`50a13c468d53c78593d8665e0a0d58ca11099a4a`): **superseded** per `1072-nov22-verify-9e01.md`.
- #4491: **not applicable**, headless agent subsystem, per `1072-nov22-verify-9e01.md`.
- #4415 and #4408: **not applicable**, test data-directory isolation only, per `1072-nov21-open-ledger-e.md`.
- #4406: **ported**; #4404: **already present**; #4400: **not applicable**, per `1072-nov22-verify-9e01.md`.
- #4378 and #4336: **ported** with intentionally bounded behavior as recorded in `1072-nov22-verify-9e00.md`.
- #4371: **already present**; #4367: **not applicable**; #4388: **already present**, per `1072-nov22-verify-9e00.md`.
- #4499: **ported** per `1072-nov22-verify-9e02.md`.
- #4073: provider/catalog subparts have a deferred mixed-scope disposition in `1072-nov22-verify-9s00.md`; not counted as final provider parity here.

## Unresolved source rows left

The following provider/connection changed-file candidates were not source-behavior reviewed to a final disposition in this bounded pass. Their current heads and paths were confirmed from the open-PR snapshot; no port claim is made: #4475 `46ebf215fc1ec0098925a5cfd90794cc19c3f952` (Azure per-connection Responses opt-in); #4348 `7aafe589958f1618bc30b74abdb0bcefdbb40bec` (Gemini 429 key parking); #4341 `100abc111ae5736346b6568f05963d8c162b2866` (custom model capabilities); #4373 `e511d6d3569c8984ce9589f0a1ec897723130382` (Codex model rejection fallback); #4372 `efd8cba593429a8e1f8faa5f58dc16a3670aa359` (unavailable combo member filtering); #4147 `f5582414f810906b33f46bc2d151d9628c77a205` (Retry-After and terminal billing errors); #4159 `336e32737863fa9187f9afba2b0fb911ca63cc79` (registry validateUrl for connection tests); #4185 `cc184a037467e7bba4653023e3a466da198df383` (strict proxy enforcement); #4067 `68d713028729ff1574eaeac16a2253a85a41a65d` (GitHub Copilot auto model selection); #4066 `708536e18a3bd621f2a9e98ddf74d7f36257f53e` (Codex per-account fast mode); #4064 `abe1c1d1f0df9bc7192fc9387b31a6022f598b2b` (provider capability match); #4060 `a5f07e1fa1f801cb775c80c9065c61443c8fb431` (Antigravity native provider); #4055 `ea37f47e045aca1242855f106a18c4800d47c06b` (requires separate 9router review; existing not-applicable record applies to an OmniRoute PR only); #4047 `81ee745c1ae0edd4f45dbaa9b71a097422869a19` (Google PSE provider connection configuration); #4030 `8f9ba10883b12759125797894e26ddf07da4eeed` (provider test connection errors); #4029 `bc321928f92fbab20f0ee4f1cb96d90be6f0522a` (Claude OAuth profile); #4027 `bea426e85c231b43080d4cc496940092f6fcf8df` (provider connection controls); #4025 `ec37080a5cee388056cb79f66de3dd6aafb3ffd2` (CommandCode quota/usage); #4010 `8b3d5915a574c026716e849ba91ab9c7e90b6889` (web search routing).

Local PR claim overlap was not resolved by guessing from titles. Any listed path intersection with the reserved PRs requires comparing their actual current diffs before implementation.

## Validation

All local paths cited above were checked to exist. This is a documentation-only change; no product or test files changed. Exact test commands are recorded beside each verified gap as acceptance criteria; no product tests were run for this report. `git diff --check` passed.
