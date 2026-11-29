# Frozen sync qualification b

| Frozen head | Outcome | Remaining implementation | Missing evidence / next bounded check |
|---|---|---|---|
| #5354 | Mixed, residual | Shared Codex CLI default and SSE output-commit gaps described below | Header decision, catalog collision/declared-window equivalence; retain all credited Qwen, tunnel and SSE-field subports |
| #5279 | Mixed, residual | Same CLI and SSE gaps; count these once with #5354 | Routing-hint/beta decision and catalog contract; image/history credits retained |
| #5241 | Partial equivalent, residual | No additional implementation gap established | Existing dynamic/alias/rematerialization assertions exist; exact collision and registry-declared-window contracts remain unproved |
| #5206 | Unresolved evidence | No new gap established without its source hunk | Recover exact stored instructions/tier hunk; compare with comboPrompts propagation |
| #5124 | Unresolved evidence | Current public API has no per-limit capsSource; exact required shape unavailable | Recover exact per-limit provenance hunk and literal source assertions |
| #5096 | Unresolved evidence | No new gap established without its source hunk | Recover measured-speed store/ranking hunk and settle measurement eligibility |
| #4960 | Unresolved evidence | No new gap established without its source hunk | Recover import/API/storage/UI hunk; prove models.dev import through persistence and reload |
| #4850 | Offline proof unresolved | No implementation gap established | Recover exact attribution hunk; existing fixtures do not assert nested-combo plus compact attribution |

Seven qualification heads and one offline-proof head are accounted for once. None is closed as a whole. Implementation gaps and evidence gaps are separate below. No directory-absence exclusion is accepted.

## Immutable scope and inspected local state

Authority is `/home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/frozen-packet-sync-b.json`, inventory commit `eb7029a6ae`, cutoff `2026-11-27T23:49:25.752045Z`. The packet's qualified main is `4697907ce0b7563b720f70c60b11deecb3e4fd19`, also the observed `origin/main`. Current local `main` was `bfe8526724b0b0b7510b776691d98fc59f6053d7`. Current integration, this checkout and the staged qualification-b candidate were `a2cec14ca2d28a02ab7dde3e49bb1469f0e3faab`. These are observations, not a claim that origin/main is current upstream. No refs were refreshed.

| Source | Exact base | Exact frozen head | Stored commit check |
|---|---|---|---|
| #5354 | `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | `638d6fb4e014319723798524115867456ddb5b62` | exit 0 |
| #5279 | `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | `29c4faf46850fd0d5b0ca58595396710d75fb8b1` | exit 0 |
| #5241 | `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | `26958f5372b5a3c32eb863152d5f788d91b879ed` | exit 0 |
| #5206 | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` | `a78f3f454aab5a99eb025aa8819dc3c13284a1f5` | exit 128, not a valid object |
| #5124 | `5ae63d22847e07042e235b40e1d926b65e509013` | `b1a9ba544c3d7bbb4848b4b2d3b5724455baa046` | exit 128, not a valid object |
| #5096 | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` | `eb851bb218b25bd9d0faa18ea3d13a9528f294c4` | exit 128, not a valid object |
| #4960 | `87a74e1bda3677193c6f71a7e2100c90311f0689` | `868f9140d32d45bdb0f17ad462a0c2d93857aaa4` | exit 128, not a valid object |
| #4850 | `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8` | `dac5e9a38d35b5b1e569637d7e16134f5a2239c7` | exit 128, not a valid object |

The reproducible object check is `GIT_NO_LAZY_FETCH=1 git cat-file -e <head>^{commit}` for each exact head. An initial ordinary diff of #5206 triggered Git's lazy object lookup and returned `remote error: upload-pack: not our ref`; subsequent checks disabled lazy fetching. No replacement source head was used. The next source check for each missing object is to supply its stored exact base/head diff, not enumerate PRs or refresh heads.

Read `AGENTS.md` and `internal/docs/ai-tooling.md`. `timeout 20 sh scripts/codegraph.sh query materializeRequestModel --limit 3 --json` reported `CodeGraph not initialized`; bounded path/symbol reads supplied the call-path evidence instead. No index was generated.

## Available composite hunks and implementation gaps

#5354 contains 30 changed files; #5279 contains 15; #5241 contains four. The responsible unresolved hunks were inspected with `git diff <packet-base> <packet-head> -- <explicit paths>`, exit 0. These file counts describe the stored diffs, not new intake.

Partition before owner assignment:

| Contract partition | Frozen responsible paths | Local path / disposition | Owner and smallest remaining check |
|---|---|---|---|
| CLI default selection, shared #5354/#5279 | `cli/src/cli/menus/cliTools.js`, `cli/src/cli/utils/modelSelector.js` | Local `codexQuickSetup` at line 227 still passes `cx/claude-sonnet-4-5-20250929`; frozen source passes empty current value and `defaultModel: "cx/gpt-6.1-sol"`. Source validates membership and returns the default on empty input, while `0` cancels. Actual code gap. | #1072/#2568 CLI slice. Smallest test is source `tests/unit/codex-cli-setup.test.js` behavior: present default plus Enter selects Sol, unavailable default does not select it, `0` cancels. Depends on CLI selector, not live accounts. |
| Compact retry route | `open-sse/executors/base.js`, `open-sse/executors/codex.js` | Adapted implementation exists. Base invokes `buildUrl` with requestContext; Codex line 761 uses `requestContext.compact`. `tests/unit/codex-compact-chatcore.test.js:149` asserts the same frozen context across two executions and absence of `_compact` on both bodies. | Retain prior implemented credit from `open-prs-nov25-03-port-1.md:18`; current Codex blob drift prevents promoting an old gate to current execution proof. |
| SSE output commit, shared #5354/#5279 | `open-sse/executors/codex.js` | Actual code gap. Frozen `CODEX_SSE_USER_OUTPUT_EVENTS` includes text/function done, custom-tool delta/done, reasoning-summary delta/done and output-item done, plus tool output-item additions. Local lines 91–94 contain only text delta and function-arguments delta. `classifyCodexSseFrame` lines 284–300 uses that set. `_peekSseTransientError` lines 985–1006 processes every frame in a batch and checks classification before output, unlike source's first signal in wire order. A reasoning/tool output followed by overload can therefore be classified for replay rather than committed. | #1072/#2568 Codex executor slice. Smallest offline test adds literal reasoning/custom-tool/output-item frames before an overload in the same chunk and across chunks to `tests/unit/codex-sse-capacity.test.js`; assert no retry classification and byte-identical replay. Preserve existing context-overflow authority while resolving precedence. No live benchmark needed. |
| Native images and tool history | `open-sse/executors/codex.js`, schema blocks | Retain credited repairs in `open-prs-nov25-03-port-1.md:22–26`, `port-5279-codex-image-prefetch.test.js`, `port-5279-codex-tool-history.test.js`. Local `prefetchImages` handles native input_image; `codexToolHistory.js` repairs history. Prior accepted adaptation drops orphan results instead of converting them to assistant text. | No new rewrite or retest requested. Credits do not dispose the other partitions. |
| Caller include values | `open-sse/executors/codex.js` | Local lines 1233–1248 retain supported optional includes alongside encrypted reasoning, with compact transport removing unsupported include. Retain prior adapted credit, not blanket equivalence for arbitrary caller metadata. | #1072 Codex slice; compare only a newly required include literal if source authority names one. |
| Header negotiation and routing hint | registry Codex header and executor `buildHeaders` | Frozen source sets `OpenAI-Beta: responses=experimental` and `x-codex-routing-hint=model=<upstream model>;tier=<effective service_tier>` when applicable. Neither is emitted in the inspected local registry/buildHeaders. Prior reports explicitly deferred both. Absence is a contract decision, not an account waiver or N/A. | #2034 header slice. Decision question: must DurinDoor emit these exact headers on Codex OAuth requests, and for which transports? Then assert the selected wire headers using transformed model/tier and request-local identity. Do not infer necessity from lack of a live failure. |
| Catalog limits | capabilities getter and `src/lib/modelCatalog/sync.js` | Different local owner exists and has literal assertions; detailed equivalence boundary below. | #2705/#2627 and #2331; do not map every composite hunk to catalog ownership. |
| Qwen, Gemini, tunnel and field-only SSE | capability/thinking/stream/tunnel paths in #5354 | Reuse packet credits and `1072-model-capability-residuals.md`, `1072-tunnel-default-target-port.md`, `1072-stream-response-residuals.md`. Qwen Flash-Next is 262144 context / 131072 output; direct-Google Gemini floor remains provider-scoped. Field-only SSE credit does not cover the distinct Codex output-commit gap above. | No new work assigned for credited subports. |
| Reasoning summary paragraph boundaries in #5354 | `translator/concerns/reasoning.js`, `translator/response/openai-responses.js` | Implemented code uses `REASONING_PART_SEPARATOR = "\n\n"`, `respReasoningNeedsBreak` and summary-part events. `tests/unit/port9r-responses-reasoning-parts-4885.test.js:38` literally expects `["Checking the input.", "\n\nApplying ", "the check."]` and Claude concatenation `Checking the input.\n\nApplying the check.` | Existing assertions, no fresh pass claimed. Remains separate from SSE retry classification. |

These two demonstrated code gaps are shared by the first two table rows, not four separate tasks. Nothing here authorizes implementation or shared-file edits.

## Catalog equivalence boundary

For #5241, source `build` detaches the prior catalog during resolution and preserves limits for gateway-listed models absent from the static roster. It keeps registry-declared contextLength authoritative while allowing output corrections. Alias normalization collapses upstream records; the last limit-bearing record wins limits and the first record wins modalities. Source fixture literals include nvidia step-5-preview 1048576/1048576, registry-declared nv-embedqa output 4096, and colliding openrouter model-a 128000/8192. It also asserts an identical second build with the first catalog installed.

Current request path is `src/app/api/models/route.js:35` to `materializeRequestModel` in `src/sse/services/model.js:89`, then `materializeSyncedModel` in `src/lib/modelAutoSync/catalog.js:213`. Shared metadata flows through `normalizeSharedModelMetadata` in `src/lib/modelAutoSync/sharedMetadata.js:85`; provider/model declarations and custom overrides remain distinct. A missing upstream directory is irrelevant to this path.

Existing local assertions in `tests/unit/model-auto-sync-catalog.test.js` demonstrate bounded equivalents:

- Line 214's available provider-scoped roster receives 512000/128000, preserves explicit false vision/tools and does not grant unavailable-model access.
- Line 233's second materialization changes 512000/64000 to 1048576/1048576 while preserving the original discovered false flag. This addresses stale enrichment, not literal repeated source build identity.
- Line 271's canonical kimi-coding and alias kmc/k3[1m] receive equal capabilities with context 1048576; a separate kimi row at 96000 cannot contaminate it.

These are useful implemented contracts, but they do not assert the frozen source's collision ordering, last record without limits, or declared contextLength/output split. Next bounded check is those exact source fixture inputs against local normalization/materialization and the `/api/models` result. No broad catalog audit is needed. #5241 stays residual, and its catalog partition also keeps #5354/#5279 residual. A local design may intentionally preserve a different roster policy; no unrecorded policy guess closes equivalence.

## Missing source facts and proof

#5206 retains `9router-freeze-pr-dispositions-0251-0275.md:12`. Local top-level combo dispatch uses `appendComboPrompt([], settings.comboPrompts, comboName)` at `src/sse/handlers/chat/combo.js:263`; nested dispatch appends its own prompt at line 419; provider dispatch passes `comboPrompts` at `singleModel/providerHooks.js:195`. This establishes an actual propagation path, not equivalence to an unseen smartInstructions/tier hunk. Partition the recovered source into persistence, editor/default, prompt propagation and tier effect before assigning #2331 or UI #1300. Missing fact: exact placement/precedence and default meaning of smartInstructions and tier. Decision question if source does not settle it: does tier affect selection, prompt text, or metadata only? Smallest next check uses one configured and one default combo through existing combo dispatch fixtures after source recovery.

#5124 retains the exact-head candidate in `9router-freeze-pr-dispositions-0251-0275.md:31`, rather than the older absence-based exclusion in `1072-nov27-am.md:16`. Local `resolveModelLimits` at `open-sse/providers/capabilities.js:1541` returns one aggregate `source`; preferred custom context can coexist with output from another source. `/api/models` lines 37–48 publishes `caps`, without a per-limit capsSource field. `metadataSources` on materialized rows is not independently attributable provenance for each numeric limit. Missing fact: exact frozen public field names, enums and mixed-limit precedence. Recover that hunk and tests before mapping #2331 provenance / #1300 display work; then assert custom context plus catalog output and unknown output separately. No fabricated public shape is proposed.

#5096 retains `9router-freeze-pr-dispositions-0276-0300.md:8`. Bounded search of current combo dispatch and `open-sse/services/combo.js` found no literal fastest contract; this alone proves neither unsupported capability nor exclusion. Missing facts are the exact store, sample measurement, ranking/fallback behavior and eligibility of streamed, failed, cached and nested results. Recover and partition the frozen ranking/store hunk first. Owner is #2331 ranking, with #1300 only for any recovered display hunk. If existing authority is silent, ask which measurements qualify and what expiry/minimum-sample policy applies. Do not invent per-key, token or retention rules. No live benchmark was run or is claimed.

#4960 retains `9router-freeze-pr-dispositions-0301-0325.md:17`. Local `src/lib/db/repos/aliasRepo.js` has transactional custom-model insertion/merge. Shared models.dev metadata has a real normalization/cache/read path in `sharedMetadata.js`, and `tests/unit/shared-model-metadata.test.js:141` literally asserts both result and persisted mocked snapshot equal the old snapshot when saving a refresh fails. The fixture mocks storage; it is not proof of models.dev custom-model import through actual DB, API, reload and dashboard. Missing fact: exact frozen import selection, field precedence and post-import round-trip contract. Recover and partition import/persistence/API/UI hunks, coordinate #2705 and #5241, then use an existing explicit import fixture if it actually reaches that path. Otherwise report the missing fixture rather than repair dependencies or invent acceptance. No new implementation gap is established from absent source.

#4850 retains `9router-freeze-pr-dispositions-0351-0375.md:10`. Current `open-sse/utils/routeResponseHeaders.js:37` copies successful response headers, preserves an existing x-durindoor-model, validates printable values, and exposes added headers. `singleModel/postProcess.js:46` attaches winning provider/model/account attempts; `providerHooks.js:204` also wraps successful core responses. `open-sse/services/combo.js:1908` wraps the successful result with combo and attempt count when jevClassify is absent. Nested combo dispatch is real at `chat/combo.js:387` onward; outer wrappers can replace combo/attempt metadata while preserving model.

`tests/unit/route-response-headers-port.test.js` has three cases: streaming header/body preservation, winner after one fallback, and disabled headers/errors. Literal fallback assertions are model `gpt-6.2-sol`, attempts `2`, combo `fallback`. It does not invoke nested dispatch or compact chat. `tests/unit/codex-compact-chatcore.test.js:149` asserts frozen compact context across refresh, not served attribution. Neither proves the requested intersection. Missing fact: exact source attribution semantics for outer versus inner combo and attempts, then an existing literal fixture exercising nested fallback to compact Codex and the winning served header. Owner remains Routing/usage #1072. Recover the source hunk first; do not guess aggregate attempt semantics.

## Receipts, blobs and commands

Existing receipt `/home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/units/integration/head-cb159ab1723e.json` records exact head `cb159ab1723ef5c485ab8ffd7dd4bad81ddb87c0`, verdict pass, `sh scripts/checks.sh final`, checks exit 0. Its retained tail shows batch 12 only: 278 files and 3603 tests passed, raw failures 0, known failures 0, stale baseline entries 0. These are batch counts, not full-suite totals. Receipt `head-97c5b58b6f6f.json` records head `97c5b58b6f6f9ba5251c3bf79973b5c871c1c40e`, pass, checks exit 0, batch 12 with 278 files / 2794 tests. These are historical receipts; this worker did not run their full commands or adopt their elapsed time as permission to exceed this task's ceiling.

`git rev-parse <ref>:<path>` verified the following integration blobs match cb159ab1723e and local main unless noted:

| Path | Integration blob | Comparison |
|---|---|---|
| `tests/unit/model-auto-sync-catalog.test.js` | `144aac4fb8a469aa1e5ac814c4907e64f71981f5` | main and receipt match |
| `tests/unit/shared-model-metadata.test.js` | `ab44517492487bda41df0325ee32acfad2f7d629` | main and receipt match |
| `tests/unit/route-response-headers-port.test.js` | `ed983c1f731d1c066106a00993f2c6b605515830` | main and receipt match |
| `tests/unit/codex-compact-chatcore.test.js` | `cadc1eec4ca4135336fc2a731008cd76f00d368c` | receipt match |
| `src/lib/modelAutoSync/catalog.js` | `692dd029be70dc1c07387a41aaaae9f78c8c4ee1` | main and receipt match |
| `open-sse/utils/routeResponseHeaders.js` | `305db2bee812a801efa6fc4b12999180c6a5ea22` | main and receipt match |
| `open-sse/services/combo.js` | `d3bcd9d1997374e4c46727003ed59d7cf462b806` | main and receipt match |
| `src/lib/modelAutoSync/sharedMetadata.js` | `b9105f83e2a6d4ae162015f75e0b0e6754a0f0a5` | main match |
| `src/app/api/models/route.js` | `8e720ad8a6ba8bd11612adfec7142e2b64ccac4c` | main match |
| `cli/src/cli/menus/cliTools.js` | `b1b7277f86f6e28bdfd574f5f44af60ada18c2a1` | main match |
| `src/sse/services/model.js` | `d2f804a31a87ead218f58f47a54dc5b9bb38f333` | main differs: `00a282ef47a93f373a367cbc0a180e0f4c9631d1` |
| `open-sse/executors/codex.js` | `492c22cad4fd7b28c92929f849b8072e782de72c` | main and receipt differ: `e7309cb093bebd562713a522d17fe88dad2ffabe` |

Matching individual fixture/helper blobs supports reuse of their literal assertions, not a whole-current-head pass. In particular Codex changed, model materialization's caller changed, and no inspected receipt supplies the missing nested/compact assertion. Do not close these from a green aggregate gate.

New test execution: zero files, zero tests; no pass claimed. `test -f tests/node_modules/vitest/vitest.mjs` exited 1. The requested proof fixture intersection is also absent from the named existing files. No dependency install, shared dependency repair, private test checkout, build, full suite or browser run was attempted. A new offline run remains bounded to existing explicit fixtures in a private credential-stripped checkout, at most two workers and 295 seconds per command, once a fixture actually contains the unresolved assertion. Already credited assertions were not rerun.

Not tested live. Heitor waived account access on 2026-11-28. This closes only acceptance that depends solely on account access; it does not close code gaps, source recovery, offline assertions, provenance decisions or attribution proof. Frozen cutoff and shared-file holds remain. This report changes no product, test, dependency, configuration, production setting, secret or external record.
