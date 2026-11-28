# Frozen sync qualification a

| Frozen head | Outcome | Implementation gap | Missing evidence / next bounded check |
| --- | --- | --- | --- |
| #5436 | Residual, dependency subports credited | Source ESLint 10 and blanket minimatch 11.0.4 contract not adopted | Dependency owner #2331 must decide whether the scoped compatible graph is the intended substitute; do not equate a different graph with full parity. |
| #5420 | Residual, actual foreground gap | No attached foreground/no-restart mode with safe cleanup-failure recovery | CLI/MITM owner must settle group signals, cleanup failure, handoff and supervisor exit statuses before implementation. Prior 43-test receipt is historical, not foreground acceptance. |
| #5276 | Residual composite, retryable Claude terminal subpart present | No whole-head implementation claim | Executor/streaming owner #2627: qualify the remaining assigned-base hunks after the named stream subpart; 300 paths remain accounted below. |
| #5266 | Residual composite, partitioned for follow-up | No whole-head implementation claim | Sync coordinator: start with chatCore/streaming hunks, then the separately retained groups below. Release title supplies no acceptance evidence. |
| #4989 | Residual, actual display-name writer gap | OpenClaw writes raw final ID segment instead of source human-readable name | CLI/catalog owner: assert literal emitted client config names alongside unchanged callable IDs, through the current CLI-to-API writer. Other source consumers remain unqualified. |
| #4970 | Residual, actual HA contract gap | Current local SQLite durability does not implement peer journal/forward non-replay contract | Root sync/storage owner: reproduce source ambiguous-forward 502 assertion with exactly one call in a local fixture. Peer key/token/retention decisions remain explicit questions below. |
| #4762 | Residual composite, marker credit retained; DeepRelay registry exact | No blanket gap claim for remaining providers/catalog | Sync/domain owners #2034: prove modified DeepRelay usage behavior offline, then continue the retained 200-path ledger; transport literal assertion alone does not prove balance handling. |
| #5131 | Offline proof unresolved | No demonstrated new local scanner gap | CLI process owner #2331: recover the stored exact five-entrypoint source hunk and map all five to current scanner callers, then use existing process-scan fixture if no matching current receipt exists. |

Seven qualification unknowns and one proof head are accounted once above. No whole head is promoted. Implementation gaps and evidence gaps are separate columns; the composite rows are not claims that every unreviewed hunk needs code.

## Authority and exact revisions

Packet: `/home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/frozen-packet-sync-a.json`; inventory `eb7029a6ae`; frozen cutoff `2026-11-27T23:49:25.752045Z`. Prior exact-head dispositions, not the older inventory's pending labels, remain authoritative. The packet's qualified main reference is `4697907ce0b7563b720f70c60b11deecb3e4fd19`.

- Worker/integration source: `a2cec14ca2d28a02ab7dde3e49bb1469f0e3faab`.
- Local main: `bfe8526724b0b0b7510b776691d98fc59f6053d7`.
- Remote-tracking qualified main: `4697907ce0b7563b720f70c60b11deecb3e4fd19`.

The parent integration worktree `/home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/integration` also resolved to worker HEAD when read. The two gate candidate worktrees resolved to `dea042a6ae06e503a372294c8d0633f30d8213c1` and `2096830133a0243ed63ce34896c932d08ddb66f0`; neither is an exact worker-head pass receipt. The index was empty before this report. No candidate was checked out or changed.

| Source | Immutable base | Immutable head | Reused disposition |
| --- | --- | --- | --- |
| #5436 | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | `f475fe71babbbf10eccc1278b34e927c390ebb12` | `internal/docs/port-reports/9router-freeze-pr-dispositions-0176-0200.md:16` |
| #5420 | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | `13bdcdf2bd54353da68d35393f041279198fea6e` | `internal/docs/port-reports/9router-freeze-pr-dispositions-0176-0200.md:23` |
| #5276 | `3a978a631ad65529c06e48ce495092d5bba29f46` | `5a2e73edfe9a5f5625309cb2569c87389c3deb94` | `internal/docs/port-reports/9router-freeze-pr-dispositions-0226-0250.md:21` |
| #5266 | `3a978a631ad65529c06e48ce495092d5bba29f46` | `21e36858cb6f165f64e2888a475cc1b05cdcfb3f` | `internal/docs/port-reports/9router-freeze-pr-dispositions-0226-0250.md:23` |
| #4989 | `87a74e1bda3677193c6f71a7e2100c90311f0689` | `91f0e634f82187304c96a12d2c29105a520f4cda` | `internal/docs/port-reports/9router-freeze-pr-dispositions-0276-0300.md:31` |
| #4970 | `87a74e1bda3677193c6f71a7e2100c90311f0689` | `996dc1fe6acb60ffc3288b3f9f6cde082b68ce93` | `internal/docs/port-reports/9router-freeze-pr-dispositions-0301-0325.md:11` |
| #4762 | `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | `36c04cbf368cc465a4da58dd409cfaa18a12eaaf` | `internal/docs/port-reports/9router-freeze-pr-dispositions-0376-0400.md:10` |
| #5131 | `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | `a5e28d056b875803c1867cd66f0274fbe2c0d77b` | `internal/docs/port-reports/9router-freeze-pr-dispositions-0251-0275.md:27` |

## Bounded findings

### Dependency graph

The exact #5436 root hunk changes Next `^16.4.2` to `^16.4.3`, adds direct and override minimatch `^11.0.4`, changes ESLint `^9` to `^10.14.0`, and adds deepmerge `^4.3.1`. Its other path changes gitbook Next `16.1.1` to `16.4.3`. Preserve the earlier deepmerge and Next credit from `open-prs-nov25-02-port-2.md:30`. Locally Next is `16.4.5`; the lock has deepmerge `4.3.1`. No new advisory or patched-version claim is made.

Current `pnpm-workspace.yaml:6` documents compatibility exceptions: docgen's glob is `14.0.3`; typescript-estree `8.72.1` gets minimatch `11.0.1`. The root lock contains minimatch `3.1.5`, `11.0.1`, `11.0.5`; ESLint remains `^9`. This is an intentional scoped graph, not the source blanket floor. `tests/unit/root-cli-advisories.test.js:45` expects `["Button.tsx", "nested/Label.tsx"]`; lines 66 and 68 expect `["a/b/file.tsx"]` and `["a/root.tsx"]`. Those are useful compatibility assertions, not proof that every source constraint is equivalent. Decision: retain scoped compatible versions and ESLint 9, or require the source major/floor with compatibility work? Dependency owner must answer before closing. A missing gitbook directory alone does not settle its Next consumer; website dependency/runtime mapping remains unqualified.

### Foreground supervision

Reuse `1072-cli-foreground-supervision-5420.md:3` in full. The exact three-file source scope is `cli/README.md`, `cli/cli.js`, `tests/unit/cli-foreground.test.js`. Source wants attached inherited output, no UI, rejection with tray, no restart, unexpected signal status 1 and intentional shutdown 0. Current `cli/cli.js` retains manager-first cleanup and worker recovery, including group-kill handling and startup recovery. Its import of the shared scanner does not implement foreground supervision.

Smallest next unit: settle how a group signal prevents the worker dying before authenticated redirect cleanup, what remains usable when cleanup fails, and which exit status reports retained recovery versus normal exit/handoff. Then add a focused launcher fixture for those outcomes without weakening existing ownership checks. Prior report records 4 files / 43 tests passed. These are historical mocked restart/readiness tests, not an exact-current foreground receipt; none was rerun.

### Named stream contract and retained release composite

In #5276, the responsible `open-sse/utils/streamHelpers.js` hunk maps status >=500 to Claude `overloaded_error`; source `tests/unit/stream-stall-guard.test.js` literally expects `"type":"overloaded_error"`. Current `open-sse/utils/streamHelpers.js:233` performs that mapping. Current `open-sse/utils/streamTerminal.js:481` emits `overloaded_error` for an interrupted Claude stream. `tests/unit/port-5276-claude-stalled-stream-retryable.test.js:30` asserts the earlier frame is preserved; lines 34–38 assert error type `overloaded_error` and stream completion; line 43 asserts the early-end type too. This demonstrates matching code and existing literal assertions for that narrow subpart, not a newly executed pass or a 300-path port.

#5266 shares chatCore, streamingHandler and stream helper changes but cannot inherit whole-head acceptance from that observation. First bounded follow-up: compare its `open-sse/handlers/chatCore/streamingHandler.js` hunks with the current handler and the existing stalled-stream fixture, preserving all other groups below. Do not assign 1,208 paths to one executor owner.

### Display names through the current writer

Stored #4989 diff has 14 paths. Source `cli/src/cli/commands/connectTools.js` uses `resolveModelDisplayName(model)` for OpenCode, displayName clients and model-array writers; source helper promises CLI/dashboard parity, with literal example `claude-opus-5-5` -> `Claude Opus 5.5`. The local CLI path is different: `cli/src/cli/menus/cliTools.js` selects a callable ID; `cli/src/cli/api/client.js:391` posts it to `/api/cli-tools/${tool}-settings`. Local `src/app/api/cli-tools/openclaw-settings/route.js:136` and line 207 write `name: model.split("/").pop() || model` and its `m` equivalent. For `claude-opus-5-5` that writes `claude-opus-5-5`, not `Claude Opus 5.5`. This is a concrete writer gap, not an inference from the absent upstream CLI file.

`src/app/api/models/route.js:40` retains `row.name || row.id`; v1beta lines 42 and 49 retain `model.name || model.id`. `tests/unit/model-display-metadata-routes.test.js:47` preserves `gpt-5.6-sol`; line 74 expects explicit `GPT 5.6 Sol`. Neither proves CLI config output parity. Smallest owner/test unit: CLI/catalog owner adds a current OpenClaw writer assertion for name `Claude Opus 5.5` while preserving the input ID, then covers the other source writers/API consumers. The existing metadata-route fixture does not supply that writer assertion. This task does not add a fixture or alter source.

### HA, durability and non-replay

Stored #4970 diff partitions into HA configuration/replica/store/runtime/forward/gateway, DB integration, chat/combo/key admission, API/dashboard, operator scripts/docs, and explicit HA fixtures. Source `src/lib/ha/replica.js` creates `haEvents`, `haVersions`, `haMeta` and retains a causal journal for disconnected recovery. `store.js` journals changes and projects replicas; this is more than SQLite WAL. Source `tests/unit/ha-combo-replay.test.js` returns 502 with `x-9router-no-replay: 1`, then expects status 502 and call count 1.

The actual local `src/lib/db/driver.js:22` opens an active/local SQLite adapter; `src/lib/db/schema.js:14` requests WAL. `sqljsAdapter.js:137` explains retrying persistence without replaying a committed local transaction. Current chat admission dispatches via `src/sse/handlers/chat.js` to `chat/combo.js`, then `open-sse/services/combo.js`, which performs model attempts and fallback; the inspected combo paths have no `x-9router-no-replay` handling. Local commit/persist behavior supplies no peer forwarding/journal proof. The missing peer journal integration and ambiguous-forward non-replay contract remain real residuals, with no claim of unsupported capability based on directory absence.

Smallest next test: use the source ambiguous-forward response as the literal fixture and assert one dispatch, retaining 502. Dependencies: a defined peer-forward boundary and durable replication integration. Decision questions for root sync/storage owner: which API-key policy fields replicate, which token-bearing fields are local versus replicated, and how long must disconnected-peer journal history be retained/pruned? The inspected source and supplied authority do not authorize inventing local answers.

### DeepRelay and the retained marker credit

Preserve `open-prs-nov25-06-port-1.md`'s context-marker subport; do not convert it into a 200-path disposition. Partition DeepRelay first: registry, usage handler, registry index/usage dispatcher, provider fixture, then the other provider/catalog/runtime/client hunks.

The stored source registry reconstructs byte for byte to current `open-sse/providers/registry/deeprelay.js`: SHA256 `3edcc5fe21159a9a652226f32683f6b79a271c1d61675c113f57ca50930f6271`. It declares chat `/v1/chat/completions`, Claude `/v1/messages`, Responses `/v1/responses`, and balance `/v1/billing/balance` at `api.deeprelay.ai`. Current generated registry imports it at `open-sse/providers/registry/index.js:102`; `open-sse/services/usage.js:20` imports the usage handler and line 73 dispatches DeepRelay to it. `tests/unit/port9r-gateway-quotas-db83e88.test.js:25` literally expects `https://api.deeprelay.ai/v1/messages` for native Claude transport.

Usage is not byte-identical: stored added handler SHA256 `a2f86cedbcf80edd40fed506a01e6c02192a7db9393b574545e7f1a9623f6209`, current `f90bfd174e6e9583e1df515185f67796300d66488a6537527115ea8d23ff49f9`. Observed changes include shared type checks, redirect rejection and removal of upstream error-body text. Next bounded check is existing fixture coverage for cents-to-dollar balance, optional usage failure and redirect/error redaction. The current transport assertion cannot replace those assertions; no applicable current balance fixture/pass was established. Source `tests/unit/deeprelay-provider.test.js` is not present at its original local path; that is missing proof, not N/A. Remaining providers and catalog hunks stay open below.

### Five-entrypoint process proof

Current `cli/src/lib/processScan.js:256` verifies Next ownership by app cwd on POSIX and command line on Windows. `collectAppPids` at line 383 revalidates candidates; line 399 rejects unowned Next servers. `cli/cli.js:225` calls this scanner with installation bounds. `src/lib/appUpdater.js:10` imports it, line 32 passes `appDir: process.cwd()`, and lines 85–86 collect then kill the resulting PIDs. `tests/unit/process-scan.test.js:190` expects `[]` for unowned, line 191 expects `[200]` for owned, and line 192 expects `[]` for unverifiable Next ownership.

Those are demonstrated local safeguards. They do not map all five source entrypoints. The exact #5131 source tree is unavailable to no-lazy-fetch Git reads, and no stored #5131 diff was located in the bounded evidence directories used here. The source entrypoint identities/hunks are the exact missing fact. Next check: retrieve the already-stored pinned five-entrypoint diff from its prior evidence owner, without refreshing source heads, map each kill caller and its appDir, then reuse a blob-matched receipt or run only existing `tests/unit/process-scan.test.js` in a private stripped checkout. No source proof, no promotion, and no redundant scanner run merely to claim activity.

## Composite partitions retained open

The following path partitions are inventories of retained source hunks, not acceptance by directory. Every group remains residual except the explicitly credited subparts above. Executor/streaming owns named stream behavior; sync coordinator assigns the rest to the listed domain, after hunk comparison.

| Head | Partition | Paths | Responsible follow-up |
| --- | --- | ---: | --- |
| #5276 | `root files` | 7 | Sync/dependency/tooling owner; no exclusion inferred |
| #5276 | `cli` | 1 | CLI process/config owner |
| #5276 | `docs` | 2 | Operator documentation owner |
| #5276 | `gitbook` | 1 | Sync/dependency/tooling owner; no exclusion inferred |
| #5276 | `open-sse` | 144 | Executor/translator/provider owners, by named hunk |
| #5276 | `public` | 9 | Sync/dependency/tooling owner; no exclusion inferred |
| #5276 | `src` | 38 | Gateway/API/dashboard/storage/MITM owners, by call path |
| #5276 | `tests` | 98 | Fixture owner paired with responsible implementation hunk |
| #5276 | **Total retained scope** | **300** | No unlisted paths discarded |
| #5266 | `.github` | 3 | Sync/dependency/tooling owner; no exclusion inferred |
| #5266 | `root files` | 13 | Sync/dependency/tooling owner; no exclusion inferred |
| #5266 | `cli` | 14 | CLI process/config owner |
| #5266 | `docs` | 1 | Operator documentation owner |
| #5266 | `gitbook` | 1 | Sync/dependency/tooling owner; no exclusion inferred |
| #5266 | `i18n` | 10 | Sync/dependency/tooling owner; no exclusion inferred |
| #5266 | `images` | 1 | Sync/dependency/tooling owner; no exclusion inferred |
| #5266 | `open-sse` | 319 | Executor/translator/provider owners, by named hunk |
| #5266 | `public` | 42 | Sync/dependency/tooling owner; no exclusion inferred |
| #5266 | `scripts` | 14 | Sync/dependency/tooling owner; no exclusion inferred |
| #5266 | `skills` | 10 | Sync/dependency/tooling owner; no exclusion inferred |
| #5266 | `src` | 512 | Gateway/API/dashboard/storage/MITM owners, by call path |
| #5266 | `tests` | 268 | Fixture owner paired with responsible implementation hunk |
| #5266 | **Total retained scope** | **1208** | No unlisted paths discarded |
| #4762 | `root files` | 2 | Sync/dependency/tooling owner; no exclusion inferred |
| #4762 | `cli` | 3 | CLI process/config owner |
| #4762 | `open-sse` | 78 | Executor/translator/provider owners, by named hunk |
| #4762 | `public` | 4 | Sync/dependency/tooling owner; no exclusion inferred |
| #4762 | `scripts` | 1 | Sync/dependency/tooling owner; no exclusion inferred |
| #4762 | `src` | 42 | Gateway/API/dashboard/storage/MITM owners, by call path |
| #4762 | `tests` | 70 | Fixture owner paired with responsible implementation hunk |
| #4762 | **Total retained scope** | **200** | No unlisted paths discarded |

## Stored-source integrity and local blob checks

Direct no-lazy-fetch comparisons for #5436/#5420/#5276/#5266 exited 0 with 2/3/300/1,208 paths. Equivalent commands for #4989/#4970/#4762/#5131 exited 128, `fatal: bad object <pinned head>`. Stored exact-base evidence is used for the first three failures. No live provider or mutable source-head refresh was used as acceptance evidence.

| Stored diff | SHA256 | Paths | Binding |
| --- | --- | ---: | --- |
| `/tmp/durindoor-e12-evidence/5436-exact.diff` | `9ecaeda5a63f2a6a8357d92c9e605dfbc383d5f10695d31f284b75eb6fbe0b4c` | 2 | Compared with available immutable Git base/head; byte-identical |
| `/tmp/durindoor-e12-evidence/5420-exact.diff` | `8796f08df82a9af8c1ceda5108f18cb22d404f003120f29442b9fdf9ebfdedb8` | 3 | Compared with available immutable Git base/head; byte-identical |
| `/tmp/durindoor-e12-evidence/5276-exact.diff` | `57d93a91c4cb8fb713be2755f5036a81c0f0979adfca4ee0c2d21011aaf83e7e` | 300 | Compared with available immutable Git base/head; byte-identical |
| `/tmp/durindoor-e12-evidence/5266-exact.diff` | `41c18dce4a8c9e0230aeecde8e0e84c9cc3fc34fb24b2ee23c8831eee94f9a14` | 1209 | Compared with available immutable Git base/head; byte-identical |
| `/tmp/e14-exact-diffs/4989.diff` | `618ff4700f14c7ce1d2e4a03e1166bfeb1b8221e4a1e1b39434f157f81147721` | 14 | Matched stored inventory base/head and SHA256 |
| `/tmp/e14-exact-diffs/4970.diff` | `1831cf7eeee9bb2d67575bb4dfffee940be674444e696303d7f5ba0a728ff1d2` | 37 | Matched stored inventory base/head and SHA256 |
| `/tmp/e14-exact-diffs/4762.diff` | `b2ddf43522e334b9b397467b18721d526dc47dafbd04b3f9aa55e81cbf44231a` | 200 | Matched stored inventory base/head and SHA256 |

The following Git blob matrix checks responsible current code and fixtures against the qualified reference and local main. A matching blob permits reuse only of an actual matching receipt, not inference that a test ran.

| Path | Qualified reference blob | Local main blob | Worker blob |
| --- | --- | --- | --- |
| `package.json` | `eef8dca24ccb94d4a35467e70ff47b7d3a1f990a` | `eef8dca24ccb94d4a35467e70ff47b7d3a1f990a` | `eef8dca24ccb94d4a35467e70ff47b7d3a1f990a` |
| `pnpm-workspace.yaml` | `397ee932d6ff675d63d15aebdc0ec8361e795b2f` | `397ee932d6ff675d63d15aebdc0ec8361e795b2f` | `397ee932d6ff675d63d15aebdc0ec8361e795b2f` |
| `cli/cli.js` | `ca935da6cb35cb8783709d64664ffed11fb7ba8d` | `801c2f234f48d9f4a1a3cae98f3eaeaa5689c1f3` | `801c2f234f48d9f4a1a3cae98f3eaeaa5689c1f3` |
| `cli/src/lib/processScan.js` | `e3a3798ff4767c632c7d28dda287a01817f1f72b` | `e3a3798ff4767c632c7d28dda287a01817f1f72b` | `e3a3798ff4767c632c7d28dda287a01817f1f72b` |
| `src/lib/appUpdater.js` | `60dd289728c7e9ef1d5d60349652da357d2cf903` | `60dd289728c7e9ef1d5d60349652da357d2cf903` | `a5e1d86d6999622995a4d0382cd2ea4f7e275fae` |
| `src/app/api/cli-tools/openclaw-settings/route.js` | `eb1ec1763a13bfaf3d33402e08c995551873076d` | `eb1ec1763a13bfaf3d33402e08c995551873076d` | `eb1ec1763a13bfaf3d33402e08c995551873076d` |
| `open-sse/utils/streamHelpers.js` | `c1be906c60ca0a2ce5ea5451b908dba6259ae2de` | `c1be906c60ca0a2ce5ea5451b908dba6259ae2de` | `c1be906c60ca0a2ce5ea5451b908dba6259ae2de` |
| `open-sse/utils/streamTerminal.js` | `01c61528de60e7208d5fa446d50570268344ded0` | `01c61528de60e7208d5fa446d50570268344ded0` | `01c61528de60e7208d5fa446d50570268344ded0` |
| `open-sse/services/usage/deeprelay.js` | `6856e7907edb2adc49667a4d1a210e79dce6641c` | `6856e7907edb2adc49667a4d1a210e79dce6641c` | `6856e7907edb2adc49667a4d1a210e79dce6641c` |
| `tests/unit/process-scan.test.js` | `b1082ca95f8672b308714656fffd54504177ed9f` | `b1082ca95f8672b308714656fffd54504177ed9f` | `b1082ca95f8672b308714656fffd54504177ed9f` |
| `tests/unit/port-5276-claude-stalled-stream-retryable.test.js` | `a62e4112529fd531eb7293133b6da34d3d63356d` | `a62e4112529fd531eb7293133b6da34d3d63356d` | `a62e4112529fd531eb7293133b6da34d3d63356d` |
| `tests/unit/model-display-metadata-routes.test.js` | `d8cd3bd66e4d137e759ece7b7aa31830c07237bc` | `d8cd3bd66e4d137e759ece7b7aa31830c07237bc` | `d8cd3bd66e4d137e759ece7b7aa31830c07237bc` |
| `tests/unit/root-cli-advisories.test.js` | `054a9df401d4a1268d5dc7395355bb2f36f8cf41` | `054a9df401d4a1268d5dc7395355bb2f36f8cf41` | `054a9df401d4a1268d5dc7395355bb2f36f8cf41` |
| `tests/unit/port9r-gateway-quotas-db83e88.test.js` | `ee2cea6c8692064fd5c0050b645198cb8cce1a06` | `ee2cea6c8692064fd5c0050b645198cb8cce1a06` | `ee2cea6c8692064fd5c0050b645198cb8cce1a06` |

Scoped staged/gate candidate comparison of the same 14 paths:

- `integration` at ``: 0/14 blobs match; differing or unavailable: `package.json`, `pnpm-workspace.yaml`, `cli/cli.js`, `cli/src/lib/processScan.js`, `src/lib/appUpdater.js`, `src/app/api/cli-tools/openclaw-settings/route.js`, `open-sse/utils/streamHelpers.js`, `open-sse/utils/streamTerminal.js`, `open-sse/services/usage/deeprelay.js`, `tests/unit/process-scan.test.js`, `tests/unit/port-5276-claude-stalled-stream-retryable.test.js`, `tests/unit/model-display-metadata-routes.test.js`, `tests/unit/root-cli-advisories.test.js`, `tests/unit/port9r-gateway-quotas-db83e88.test.js`. No test-pass inference.
- `qualify-current-main-reconciliation-with-dependencies` at `2096830133a0243ed63ce34896c932d08ddb66f0`: 13/14 blobs match; differing or unavailable: `cli/cli.js`. No test-pass inference.

## Commands, receipts and acceptance limits

Read-only commands were exact `git diff --name-only <packet-base> <packet-head>`, `git diff <base> <head> -- <responsible-path>`, `git rev-parse <ref>:<path>`, bounded `rg -n`/`rg --files`, and Python reconstruction/SHA256 comparisons of the named stored diffs. Final source probes used `GIT_NO_LAZY_FETCH=1` and 10–20 second subprocess timeouts. Source path counts and exit statuses appear above. One exploratory Python stream-hunk filter exited 1 on an empty diff prefix; the corrected filter exited 0. Neither was a test run.

New product test runs: **0 commands, 0 collected tests, 0 newly passed tests**. No current exact-worker receipt proving the unresolved assertions was established. Historical receipts are retained only with their original limits. No install, shared dependency repair, build, full suite, browser, service or account was used. The absent source contract for #5131 and missing writer/HA/balance assertions cannot be repaired by rerunning unrelated fixtures.

The corrected unit requires this non-empty report in the committed tree before the docs check. Validation command: private `env -i` with PATH, LANG/LC_ALL, TZ, CI, HOME, DATA_DIR, TMPDIR and XDG_CACHE_HOME only, then `test -s internal/docs/port-reports/frozen-sync-qualification-a.md && timeout 295 node scripts/check-docs.mjs`. Its result is reported with the delivered commit, not treated as product/offline acceptance.

Waiver: **not tested live; account access waived by Heitor on 2026-11-28**. This closes only acceptance blocked solely on account access. It does not close any code gap, offline assertion, journal/policy decision or missing source evidence. Frozen cutoff and shared-file holds remain. Only this report is changed; no GitHub write, push, merge, production/settings/secret mutation or source/test/dependency/config change is authorized here.
