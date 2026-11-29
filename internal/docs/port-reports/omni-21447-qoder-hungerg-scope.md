# OmniRoute #21447 Qoder HungerG scope

Status: DONE for the read-only scope comparison. Documentation only. This is not a port, not global parity, and not a completed catalog change. No product, test, registry, generated-index, or model catalog file was edited. No GitHub write, provider call, credential, install, or full suite was used.

## Pins

| Item | Value |
| --- | --- |
| Source repository | `cheaper-inference/OmniRoute` |
| Source PR | [#21447](https://github.com/cheaper-inference/OmniRoute/pull/21447), `feat(qoder): register HungerG model` |
| Source state at check | open, not draft, not merged |
| Source head (verified exact) | `5a4d2c88cfa1ecade24aac73ee3385db3857ae86` |
| Source base | `release/v3.8.55`, `d7c69c39b9aa3fec92291fc82f6ae446ceb1d635` |
| Source updated | `2026-11-27T19:47:11Z` |
| Source commits | `87292e4a71ec` `feat(qoder): register HungerG model`; `5a4d2c88cfa1` `docs(qoder): add HungerG changelog fragment` |
| Local checkout | `2d2e6cb0b9ffa72884ccb971ca1d1500f3957225` on `orq/tp5znk/omni-21447-qoder-hungerg-scope-a1` |

Drift: the head matches the census row 13 in [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) (`5a4d2c88cfa1`, 7 files, +107/-18). The per-file sums from the API agree: additions 1+4+35+23+11+25+8 = 107, deletions 0+0+5+5+2+0+6 = 18. No head drift since the census. The prior record is `new, unrecorded`; this report is its first disposition.

## Source change, from the verified diff

Files (`gh api repos/cheaper-inference/OmniRoute/pulls/21447/files`):

- `changelog.d/features/21447-qoder-hungerg.md` (added)
- `open-sse/config/providers/registry/qoder/index.ts` (+4): adds `{ id: "hungerg", name: "HungerG" }` as the first static model.
- `open-sse/services/qoderCli.ts` (+35/-5): `hungerg: "hmodel"` in `QODER_MODEL_LEVELS`; new `usesQoderDesktopIdentity(model)` that is true for `hungerg` or `hmodel`; threads a `useDesktopIdentity` flag through the CLI run, model-list, cache-key (`:app` / `:cli` suffix), and PAT validation (`validateQoderCliPat` now always passes `useDesktopIdentity: true`); `mapQoderModelToLevel` maps `hungerg`, `hmodel`, and `*/hmodel` to `hmodel`.
- `open-sse/services/qoderCliAcp.ts` (+23/-5): passes the flag into the ACP process env and into the process key hash.
- `open-sse/services/qoderCliSpawn.ts` (+11/-2): `buildQoderCliEnv(token, useDesktopIdentity)` sets `QODER_CLIENT_TYPE=10`, `QODER_BUSINESS_PRODUCT=app`, `QODER_SESSION_TYPE=app` only when the flag is set.
- `tests/unit/qoder-cli.test.ts` (+25): desktop identity opt-in, ID mapping, static-model snapshot order.
- `tests/unit/qoder-executor.test.ts` (+8/-6): catalog count 11 to 12 and a free-catalog exclusion list for `hungerg`.

The source change is therefore two separate things:

1. A static catalog row for `hungerg` (display `HungerG`, qodercli level `hmodel`).
2. A desktop-identity environment for the qodercli subprocess and ACP paths, selected by model.

## Exact identifiers

- Model ID: `hungerg`. Display name: `HungerG`.
- qodercli level: `hmodel`. Accepted aliases in source: `hmodel`, `qoder/hmodel`, `hungerg`.
- Identity values when selected: `QODER_CLIENT_TYPE=10`, `QODER_BUSINESS_PRODUCT=app`, `QODER_SESSION_TYPE=app`.
- Source removes `hungerg` from `FREE_MODEL_BUDGETS` (no audited free budget). Local free catalog has no `hungerg` row either; see below.

## Local state, per topic

### 1. HungerG ID and catalog row: verified gap

- Repository search for `hungerg` and `hmodel` (case-insensitive, excluding `node_modules`) returns only the census line. No local source, test, or docs file has either token.
- The local static Qoder registry is `open-sse/providers/registry/qoder.js:31-50`. It has 17 models in a different ID scheme from the source (`qmodel_38max`, `qmodel_latest`, `kmodel_latest`, `dmodel`, `smodel`, `cmodel`, and so on). The source ID `qwen3.8-max-preview` does not exist locally, so the source list and local list are not comparable row for row.
- Local catalog ownership is `open-sse/providers/registry/qoder.js` (static) and `open-sse/services/qoderModels.js:186` `resolveQoderModels` (live). The live path keeps whatever keys the upstream chat list returns. `tests/unit/qoder-model-catalog.test.js` asserts that disabled and upstream-named models are kept.
- Classification: **verified gap** for the static row. Whether a live upstream list exposes `hmodel` at all is **unresolved**. It needs a live catalog read or upstream evidence, which this task did not do.

Do not treat a new source row as a missing local provider. The provider `qoder` already exists locally (`open-sse/providers/registry/qoder.js:1-9`, alias `qd`). Only the model row is missing.

### 2. Request capabilities: partly not applicable, partly unresolved

- Source desktop identity lives only in the qodercli subprocess environment (`qoderCliSpawn.ts` `buildQoderCliEnv`) and the ACP process. The qodercli spawn path does not exist locally. A search of `open-sse/` and `src/` for qoder-related spawn or qodercli subprocess code returns no runtime match. The local executor is HTTP-only: `open-sse/executors/qoder.js` builds Cosy-signed requests.
- Local identity values: `open-sse/shared/qoder/constants.js:91` `QODER_CLIENT_TYPE = "5"`, sent as the `Cosy-ClientType` header (`open-sse/shared/qoder/cosy.js:176`). The request body sets `session_type: "qodercli"` at `open-sse/executors/qoder.js:260`. The User-Agent is `qodercli/1.0.0` (`open-sse/executors/qoder.js:683`, `:717`).
- This matches the earlier decision in [qoder-signin-2034.md](../qoder-signin-2034.md): OmniRoute's CLI-routed PAT path was compared and **not ported**. The subprocess environment part of #21447 therefore has **no local counterpart by architecture**.
- Whether the HTTP Cosy path needs `Cosy-ClientType` `10` or `session_type` `app` for `hmodel` is **unresolved**. The source evidence is only the CLI environment; no live request or wire capture was used. Do not copy the values into the HTTP executor without that evidence.

### 3. Provider registration and shared index: auth-owned

- The source adds the row to `open-sse/config/providers/registry/qoder/index.ts`. The local equivalent is `open-sse/providers/registry/qoder.js`, not a file with the same path.
- `AGENTS.md` forbids hand-editing `open-sse/providers/registry/index.js` and `open-sse/AGENT-INDEX.md`. Those are generated by `pnpm run gen:registry-index` and `pnpm run gen:agent-index`. Shared index and registration changes remain **auth-owned** per the lane assignment, and this report makes no registry or model change.

### 4. Source tests: not portable as written

- `tests/unit/qoder-cli.test.ts` and the qodercli helpers it imports (`qoderCli.ts`, `qoderCliSpawn.ts`) have no local files. Local Qoder tests cover the HTTP path: `tests/unit/qoder.test.js`, `qoder-model-catalog.test.js`, `qoder-cmodel-3231.test.js`, `qoder-cn-2328.test.js`, `qoder-cn-region-4176.test.js`, and the queue and quota suites.
- `tests/unit/qoder-executor.test.ts` asserts an exact 12-model source count. The local count is different and is not a comparable invariant.

## Prior Qoder and enterprise dispositions

- [1073-qoder-model-queue-scope.md](1073-qoder-model-queue-scope.md) covers OmniRoute #18572, a queue-throttle scope change. It is already recorded as not needing a code port. #21447 does not touch that code path. **Not redone.**
- [qoder-signin-2034.md](../qoder-signin-2034.md) records the CLI/PAT comparison. It says no OmniRoute flow was ported and that the PAT and CLI paths are separate. The #21447 CLI identity change sits on that same already-decided path. **Extended by reference, not re-decided.**
- `qoder-cn` (`open-sse/providers/registry/qoder-cn.js`) is untouched by #21447, which edits only the international `qoder/index.ts` file.
- Enterprise dispositions: none recorded for this PR in `internal/docs/port-reports/`.

## Staged auth work

- #21447 touches no OAuth, login, token-refresh, or credential-storage file.
- One auth-adjacent behavior change: source `validateQoderCliPat` now always sends the desktop identity (`useDesktopIdentity: true`). The local PAT validation is HTTP and does not use that path. Whether any local validation should match is **unresolved** and is an **auth-owner** question. This report does not change it.

## Classification

| Area | Source | Local | Class |
| --- | --- | --- | --- |
| `hungerg` ID and `HungerG` name | `registry/qoder/index.ts` | absent | **Verified gap** (static row) |
| `hmodel` live exposure | not in the static list, returned by upstream at runtime | not known | **Unresolved**: needs a live catalog read or upstream evidence |
| `hmodel` alias mapping | `qoderCli.ts` `mapQoderModelToLevel` | no mapping; HTTP path uses Cosy keys | **Not applicable** on the CLI path; alias needs owner decision on HTTP path |
| Desktop identity env (CLI/ACP) | `qoderCliSpawn.ts`, `qoderCliAcp.ts` | no CLI path | **Already decided** as not ported ([qoder-signin-2034.md](../qoder-signin-2034.md)) |
| Desktop identity on HTTP Cosy requests | none in source HTTP path (none exists) | `Cosy-ClientType` `5`, `session_type` `qodercli` | **Unresolved** (no live evidence) |
| Free-catalog exclusion | `FREE_MODEL_BUDGETS` excludes `hungerg` | no `hungerg` row | **Verified** absent; no action needed unless a row is added |
| PAT validation identity | `validateQoderCliPat` desktop identity | HTTP validation | **Unresolved**, auth owner |
| Registry and generated index | row in `qoder/index.ts` | not present | **Auth-owned** shared index; no edit here |

## Ownership

- Catalog row and live-catalog expectations: registry/catalog owner (`open-sse/providers/registry/qoder.js`, `open-sse/services/qoderModels.js`).
- HTTP request identity for `hmodel`: executor owner (`open-sse/executors/qoder.js`, `open-sse/shared/qoder/cosy.js`, `open-sse/shared/qoder/constants.js`).
- Shared index and registration, and PAT validation identity: auth owner.
- Active claims: none found in this checkout for `hungerg` or `hmodel`. Other workers' unreviewed patches were not read, and this report does not establish any other claim.

## Proposed future mock regressions

Proposals only. Nothing here is implemented.

1. **Live catalog keeps an upstream `hmodel` entry** (catalog owner): extend the `tests/unit/qoder-model-catalog.test.js` pattern. Mock `proxyAwareFetch` to return a chat list containing `{ key: "hmodel", display_name: "HungerG", enable: true }`. Assert that `resolveQoderModels` keeps `hmodel` with its name. Offline only.
2. **Static row present** (catalog owner): only if the owner decides to add a static `hungerg` row locally. Then assert its ID and display name, and that it is absent from the free-budget catalog. Blocked on the ID decision in item 1 above.
3. **HTTP identity for `hmodel`** (executor owner): mock the Cosy request builder and assert the exact headers and `session_type` for `hmodel` requests. Do not write it until the required values are confirmed with live or upstream evidence. Blocked.

Do not port the source qodercli environment tests (`qoder-cli.test.ts`) as they stand: their subject does not exist locally.

## Verification limits

- Offline reads only: GitHub REST reads for the PR metadata, files, commits, and unified diff, plus local `rg` searches. No live provider or Cosy call, no credential, no installed CLI, no browser, no full suite.
- Source head verified as `5a4d2c88cfa1ecade24aac73ee3385db3857ae86`, open at the time of the read. Later pushes would change it.
- Upstream runtime exposure of `hmodel` and the HTTP identity values are unverified and remain unresolved.
