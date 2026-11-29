# 9router #5731 — compatible-node custom outbound headers (read-only scope)

Observed 2026-11-27, read-only. No product, test, CI, registry, UI, or dependency change was made. No live provider or network request was sent. No GitHub write was made.

## Pins

| Side | Pin | Evidence |
| --- | --- | --- |
| Upstream PR | [decolua/9router#5731](https://github.com/decolua/9router/pull/5731), `state=open`, `merged=false`, `draft=false` | Anonymous `GET /repos/decolua/9router/pulls/5731` on 2026-11-27. |
| Upstream head | `feat/compatible-custom-headers-core` at `96ad0cad403aabcf79e23e3721265f04ea36cb56` | Same API response. Matches the census pin in [the 5000–5906 dispositions](./9router-provider-dispositions-5000-5906-nov27.md) and [the 2026-11-24 census](./2026-11-24-upstream-census.md). Head is unchanged. Last update `2026-11-17T12:08:08Z`. |
| Upstream base | `master` at `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | Same API response. Older than upstream master `5ae63d22847e07042e235b40e1d926b65e509013` recorded in the 5000–5906 report, so the diff does not apply cleanly to current upstream. |
| Upstream size | 1 commit, 19 files, +785 / −27 | `GET /pulls/5731/files` and `GET /pulls/5731` (diff media type). |
| Local tree | `orq/tp5znk/9router-5731-custom-headers-scope-a1` at `003cd48cf3e36905aa1a7f3e7d3db34e3fda2735` | `git rev-parse HEAD` in this worktree. |
| Upstream commit object | Not present in the local repository | `git cat-file -t 96ad0cad…` fails. No upstream remote is configured. The diff was read from the anonymous PR diff endpoint instead. Nothing was fetched into this repository. |

Prior recorded content was not redone. The 5000–5906 workorder for #5731 and the 4321 exclusion were reused and checked against the live head. The only new reading was the current upstream diff, which was compared with local source.

## Recorded prior dispositions

- [5000–5906 census](./9router-provider-dispositions-5000-5906-nov27.md), section `#5731`: records a verified gap, with acceptance tests for header send, Authorization replacement, Host and CR/LF rejection, embedding parity, built-in isolation, and refresh isolation.
- [#4321 exclusion](./1072-admission-and-usage-residuals.md) (lines 7 and 41): those lines describe that report's work-order scope. They are not an owner-wide ban. For this auth task, preserve the credential-placement exclusion: no `API_KEY`/`apiKey` interpolation into operator-chosen header values, and no suppression or override of `Authorization`.
- [OmniRoute #21238 / #21228 rows](./1073-nov26-night.md) (lines 154 and 160): describe the same custom-header preservation feature in a different fork. They record `src/lib/providers/compatibleNodeHeaders.js` as absent and DurinDoor nodes as storing none. Those rows are not 9router dispositions. The two reports disagree on their status (`Not applicable` in the night report, `pending` in the [night delta](./2026-11-26-night-upstream-delta.md)). That disagreement is recorded here and not resolved.

## Current local state (verified by reading)

Search for `customHeaders`, `custom_headers`, `CUSTOM_HEADER`, `{{API_KEY}}`, and `providerNodeHeaders` in source and tests finds no compatible-node header feature. The files the upstream PR adds (`open-sse/config/customHeaders.js`, `open-sse/utils/customHeaders.js`, `src/lib/providerNodeHeaders.js`, the two `compatible-custom-headers*.test.js` files) are absent.

| Local surface | Pin | What exists | Gap against #5731 |
| --- | --- | --- | --- |
| Executor headers | `open-sse/executors/default.js:302` `applyExtraHeaders` | Copies one named credential field into one registry-fixed header from a static descriptor. The only registry user is `open-sse/providers/registry/reka.js:22`. | No operator-data read or apply path. |
| Compatible embedding adapter | `open-sse/handlers/embeddingProviders/openaiCompatNode.js` (whole file) | `buildHeaders` sets `Content-Type` and `Authorization` only. | No custom-header path. |
| Embeddings context | `open-sse/handlers/embeddingsCore.js:40` `const ctx = { input };` | `provider` is not passed to adapters. | Upstream adds `provider` to ctx for the gate. |
| Chat target log | `open-sse/handlers/chatCore.js:1603` and `:1828` | `reqLogger.logTargetRequest(providerUrl, providerHeaders, finalBody)` logs the header object unmodified. | No masking for operator header values. Local headers today carry only registry auth, so no custom values are at risk yet. Whether `reqLogger` redacts elsewhere was not verified. |
| Node create | `src/app/api/provider-nodes/route.js` POST | Operator-session guard (`canManageAccessConfig`), `validateProviderNode` strict, explicit `createProviderNode({...})` object with no header field. | A `customHeaders` body field is dropped. No persistence. |
| Node read | `src/app/api/provider-nodes/route.js` GET | Returns `{ nodes }` unmasked. | Once any header field is stored, values would be returned raw. Masking is required with the feature. |
| Node update | `src/app/api/provider-nodes/[id]/route.js` PUT | Builds explicit `updates` (name, prefix, baseUrl, iconUrl, apiType). | No header field. |
| Node repo | `src/lib/db/repos/nodesRepo.js` `createProviderNode` (lines ~50–75) | Explicit field list. `rowToNode` spreads the stored JSON `data`, so any stored list would read back. | No header field is written. Stored secrets would be plaintext in the node `data` JSON. Encryption at rest is not part of this surface, and that was not verified. |
| Validate (Check) | `src/app/api/provider-nodes/validate/route.js` POST | Reads `apiKey`, `type`, `modelId`. Imports the SSRF guard `assertPublicUrl`. | No `customHeaders` or `nodeId`. |
| Credentials | `src/sse/services/auth.js` (credential builder near lines 142–158) | Spreads `connection.providerSpecificData`. | No node-level header load. |
| Model discovery | `src/app/api/providers/[id]/models/route.js` | Plain headers, no node-header load. | Upstream adds the header merge here. |
| Connection test | `src/app/api/providers/[id]/test/testUtils.js` | Plain headers, no node-header load. | Upstream adds the header merge here. |
| Translator send | `src/app/api/translator/send/route.js` | No node-header load. | Upstream adds `customHeaders` to credentials. |

## Upstream behavior (live head `96ad0cad`)

- Stores an ordered `[{name, value}]` list on compatible nodes only (`openai-compatible-*`, `anthropic-compatible-*`). Other node types ignore it.
- Save-time validation: RFC 7230 token names (length ≤ 256), value ≤ 4096, no CR/LF/NUL, Latin-1 only, no duplicates (case-insensitive), at most 20 entries. A denylist covers `host`, `content-length`, `content-type`, `transfer-encoding`, `connection`, `upgrade`, `te`, `trailer`, `keep-alive`, `proxy-authorization`, `proxy-connection`, `expect`, `http2-settings`.
- Apply-time re-validation in `applyHeaderList`. Invalid or denylisted entries are skipped. `{{API_KEY}}` is substituted request-locally. An empty value removes a header. Header replacement is case-insensitive.
- Apply point: last in `DefaultExecutor` buildHeaders, so custom values win over auth and defaults. Also applied in model discovery, the connection test, validate, translator send, and the embedding adapter (`openai-compatible` only).
- Responses return masked values (a U+2022 sentinel). Edit mode keeps the stored value for an unchanged name. A sentinel with a renamed name is rejected.
- Log masking of custom header names in `logTargetRequest`.
- The credential list is loaded from the node (`getNodeCustomHeaders`), not copied to connections. Token refresh therefore does not persist it.

## Classification

| Item | Status | Evidence |
| --- | --- | --- |
| Compatible-node header persistence, validation, masked responses | **Verified gap** (absent locally) | Pins above. |
| Apply to compatible chat, embeddings, validate, discovery, connection test | **Verified gap** | Pins above. |
| Built-in provider isolation (headers ignored for non-compatible ids) | Not applicable until the feature exists. Upstream gates on the id prefix. Local has no operator-header path to isolate. | `supportsCustomHeaders` upstream. |
| Denylist and CR/LF/NUL/non-Latin-1 rejection | **Verified gap** for operator input. Local has no operator header input, so nothing is validated today. | Absent. |
| Credential interpolation into operator-chosen header values | **Not ported in auth lane; unresolved; separately owned.** For this auth task, preserve the credential-placement exclusion: no `API_KEY`/`apiKey` interpolation. The 4321 lines cited above describe work-order scope, not an owner-wide ban. | `1072-admission-and-usage-residuals.md` lines 7 and 41; current task scope. |
| Operator suppression or override of `Authorization` | **Not ported in auth lane; unresolved; separately owned.** For this auth task, do not permit suppression or override. This is a scoped disposition, not a claim that the feature is owner-prohibited. Upstream does not add a separate redirect or destination guard. | Diff read; current task scope. |
| Redirect behavior with custom `Authorization` | **Unresolved.** The diff adds no redirect handling. Whether the runtime fetch strips `Authorization` on cross-origin redirects was not verified in this pass. | Not verified. |
| Destination boundary for node `baseUrl` | Existing: `validate` route imports `assertPublicUrl`. Other send paths were not traced for SSRF guards. **Unresolved** beyond that. | `src/app/api/provider-nodes/validate/route.js`. |
| Log masking of operator header values | **Verified gap** (absent) once values exist. Local logs the header object unmodified. | `chatCore.js:1603`, `:1828`. |
| Plaintext storage of header values | **Unresolved.** Local node `data` is stored as JSON. Whether node data is encrypted at rest was not verified. | `nodesRepo.js`. |
| Upstream hunks apply to local | **No.** Local `provider-nodes` routes diverged (operator-session guard, `validateProviderNode`, provider id suffix, System One type). A port is a new implementation, not a cherry-pick. | Route reads above. |

## Ownership and overlap

- **Auth-task scope.** This task preserves the credential-placement exclusion for #5731: no `API_KEY`/`apiKey` interpolation into operator-chosen header values and no operator suppression or override of `Authorization`. This is not an owner-wide ban. Provider-specific fixed source headers may use the existing registry-fixed credential descriptor for concrete providers, subject to existing encryption, redaction, origin, and redirect boundaries. Generic compatible-node CRUD and send-header support remain unresolved elsewhere; this report does not claim that generic headers are implemented. The local reference for the Nous work is [auth #2034](./9router-3363-nous.md), which cleared a Nous-only implementation and assigns promotion to `register-auth-06`.
- **Current worktree lanes.** `git worktree list` shows no lane named for custom headers or compatible-node headers besides this one. No branch in the list carries these paths.
- **Staged or claimed overlap.** The 5000–5906 report claims #5731 as a "verified gap requiring port". The 2026-11-24 census marks it `pending` under branch `feat/compatible-custom-headers-core`. Neither claims an implementation.
- **#5865 (client identity profiles).** The 5000–5906 report says the compatible-node editor, validate route, and `DefaultExecutor` are the integration points. Overlap with #5731 is on the same files and must be coordinated.

## Proposed future offline tests (conditional)

These are proposed names only. They are not implemented here. They remain proposed for separate work on the generic compatible-node feature, and only apply to gaps classed above as verified. This auth task does not port credential interpolation or operator control of `Authorization`. Provider-specific fixed source headers may use the existing registry-fixed credential descriptor for concrete providers, preserving encryption, redaction, origin, and redirect boundaries.

- `tests/unit/compatible-custom-headers-normalize.test.js`: name rules, value rules, denylist, duplicate and count limits, Latin-1 and CR/LF rejection.
- `tests/unit/compatible-custom-headers-apply.test.js`: last-wins replacement, case-insensitive replacement, empty-value removal, `{{API_KEY}}` substitution, built-in providers ignore headers, `custom-embedding` ignores headers.
- `tests/unit/compatible-custom-headers-routes.test.js`: masked GET and POST and PUT responses, sentinel preservation, sentinel rename rejection, validate and model-discovery header application, mask-aware logging.

Prerequisites before any of these:

1. Separate ownership and disposition for generic compatible-node CRUD and send-header support. Credential interpolation and operator suppression/override of `Authorization` remain excluded in this auth task. The 4321 report's cited lines are work-order scope, not an owner-wide ban.
2. Offline fixtures only. Each test must set a private `HOME` and `DATA_DIR`, since [vitest does not isolate DATA_DIR](../../../AGENTS.md).
3. No live provider probe. The validate and discovery tests stub `fetch`, and the stub must also cover the global fetch path, which the executor tests need.
4. Confirmation of the redirect and `Authorization` stripping behavior of the runtime fetch before any custom `Authorization` test is written.

## Verification limits

- Read-only. No test was run for this report. The check command is the one contract command below.
- The upstream diff was read from the anonymous PR diff endpoint. Diff lines 1018–1203 (the remaining test bodies) were not read; test names above come from the diff headers and the first test file's contents.
- No upstream commit was fetched. Nothing about upstream behavior beyond the PR diff is claimed.
- No global parity claim. This report covers the #5731 scope only. It does not mark any port as completed.

## References

- [AGENTS contract](../../../AGENTS.md), [AI tooling](../ai-tooling.md), [AI workflow](../agent-workflow.md).
- [5000–5906 dispositions](./9router-provider-dispositions-5000-5906-nov27.md), [2026-11-24 census](./2026-11-24-upstream-census.md).
- [Compatible-node validate route](../../../src/app/api/provider-nodes/validate/route.js), [node create route](../../../src/app/api/provider-nodes/route.js), [node repo](../../../src/lib/db/repos/nodesRepo.js), [executor](../../../open-sse/executors/default.js), [embedding adapter](../../../open-sse/handlers/embeddingProviders/openaiCompatNode.js), [chat core](../../../open-sse/handlers/chatCore.js), [credential builder](../../../src/sse/services/auth.js).
- [#4321 exclusion](./1072-admission-and-usage-residuals.md), [OmniRoute night rows](./1073-nov26-night.md).
