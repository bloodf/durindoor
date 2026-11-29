# Published Bedrock embedding stage vs OmniRoute #20103, November 27, 2026

Status: read-only source comparison. No product, test, CI, registry, or script changes. No installs, no provider or AWS calls, no credentials. The staged code was read from git objects only; no checkout was changed. Stage status: **NOT READY**. The published stage is not ready for integration until a full clean `main` CI run and review pass. This report makes no parity, completed-port, or activation claim.

## Pins

| Item | Pin | Evidence |
| --- | --- | --- |
| Upstream PR | cheaper-inference/OmniRoute [#20103](https://github.com/cheaper-inference/OmniRoute/pull/20103), head compared | `3a17f7e908308a217887a7617c2c793b95ea83c0`, object present locally |
| Auth published snapshot | `8f4fc37ee778aeb99f59e450de5ff932e95dae1b` on `origin/orq/tp47m5/ship-7` | `git ls-remote --heads origin orq/tp47m5/ship-7` returned this head |
| Snapshot fetch | `git fetch --no-tags origin orq/tp47m5/ship-7` into FETCH_HEAD only; no local ref update, no checkout | Earlier direct object reads failed with `upload-pack: not our ref`. That failure is superseded: the object is now present locally. Older "unavailable" notes about these objects are not evidence. |
| Snapshot vs this worktree | Merge base `dc624113dc57`; `HEAD..snapshot` = 576 commits; `snapshot..HEAD` = 230 commits. Worktree HEAD (`e6935647696`) is not an ancestor of the snapshot. | `git merge-base`, `git rev-list --count` |
| Private staged embedding commits | `4faff019889` "feat(bedrock): stage native embedding contracts" (added the `native-bedrock-embedding/` directory, 670 insertions, 9 files); `c1b8ba77aa8` "fix(bedrock): satisfy anti-slop lint in staged embedding adapter" (lint-only edits in four source files) | Both are ancestors of `8f4fc37ee778aeb99f59e450de5ff932e95dae1b` (`git merge-base --is-ancestor`). Only these two commits touch `open-sse/services/providerParity/native-bedrock-embedding/`. |
| Merge `34171a4e779` | Named in the brief as an embedding ancestor. Its diff touches only `tests/helpers/*` and `tests/unit/upscale-staging-runtime-strings.test.js`. | `git show --stat`. It carries no Bedrock content and is not embedding evidence. |
| Embedding source pin | OmniRoute `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (named in `registration.json`) | Not present in the local object database, so not re-verified here. Upstream comparison below uses `3a17f7e908308a217887a7617c2c793b95ea83c0`. |

## Prior dispositions read first

Read before work; nothing below is repeated as new work.

- [omni-20103-bedrock-iam-scope.md](omni-20103-bedrock-iam-scope.md) (worktree base): runtime static keys "already present" for the local `accessKeyId` shape; logged header label `Bearer ***` for static mode is a verified diagnostic gap; SigV4 discovery is "absent surface"; auth-lane staging recorded as unresolved. This report keeps those conclusions and adds the embedding-stage view.
- [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) row 3 and work order 3: split #20103 into per-provider slices before any claim.
- [omniroute-open-prs-1073.md](../omniroute-open-prs-1073.md): #20103 marked "maybe"; Bedrock IAM "may duplicate the existing AWS SSO/static-key port".
- [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md) row O0482: "recorded evidence; verdict may be in report body", pinned to the older head `f86e7cab9978aacc4f33005534a43b5509798c8f`.
- `native-bedrock-embedding.md` (`internal/docs/port-reports/native-bedrock-embedding.md` at `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`; absent from this worktree base): states the staged port is "reachable, not a disabled placeholder", bearer-only, and "staged-unregistered". Reachability there means reachable inside the staged dispatch. See the production-import finding below.

## What the staged stage contains

Files under `open-sse/services/providerParity/native-bedrock-embedding/` at `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`: `config.js`, `request.js`, `adapter.js`, `http.js`, `discovery.js`, `index.js`, `registration.json`, plus `tests/unit/native-bedrock-embedding.test.js` and `internal/docs/port-reports/native-bedrock-embedding.md`.

- `registration.json` `status`: `staged-unregistered`. `index.js` header: "production must not import until serial registration".
- Production importers: `git grep` over the snapshot for `native-bedrock-embedding`, `bedrockEmbeddingAdapter`, and `discoverBedrockEmbeddingModels` finds no importer outside the directory, its test, and its report. The embedding adapter is not wired into `embeddingProviders/index.js`, `embeddingsCore.js`, or any route.
- Snapshot `open-sse/providers/registry/bedrock.js` and `open-sse/config/bedrock.js` have no embedding serviceKind. `registration.json` lists both as integration points that still need serial registration.

## Classification, one axis at a time

### 1. Bearer-only embedding (runtime invoke path)

| Item | Staged (`8f4fc37ee778aeb99f59e450de5ff932e95dae1b`) | Upstream `3a17f7e908308a217887a7617c2c793b95ea83c0` | Verdict |
| --- | --- | --- | --- |
| Auth header | `http.js` `bedrockHeaders(token)` sends `Authorization: Bearer <apiKey or accessToken>`. Token from `bedrockToken`, which checks `apiKey` then `accessToken`. | `open-sse/handlers/embeddings.ts` lines 447–448: generic header path sets `Authorization: Bearer ${token}` from `apiKey`/`accessToken` for any `authHeader: "bearer"` provider. The `bedrock-invoke` branch then calls `prepareBedrockTransport`, which sets body and URL only, no SigV4. | **Same shape.** Both bearer-only. Upstream embedding path has no SigV4 signing for IAM connections (read, not executed). |
| Rejected credential shapes | `adapter.js` `embed()` returns 400 when `providerSpecificData.profile`, `providerSpecificData.accessKeyId`, top-level `credentials.sessionToken`, or `providerSpecificData.sessionToken` is set. | Upstream has no equivalent guard in `embeddings.ts`; the generic path sends `apiKey` as Bearer whatever the connection shape. | Staged is **stricter** than upstream, but only for the local key names. See gap A. |
| Endpoint | `bedrock-runtime.{region}.amazonaws.com/model/{model}/invoke`, fixed origin, manual redirect refusal (`redirectState`). | `embeddingRegistry.ts` `bedrock.baseUrl` is the same template. | Match. |

### 2. Static IAM, session, and profile (credential shapes)

| Shape | Staged embedding guard | Upstream 20103 runtime and discovery | Verdict |
| --- | --- | --- | --- |
| Local static: `providerSpecificData.accessKeyId`, secret in `apiKey` | Rejected (400 before network). | Upstream does not read this name. Local `open-sse/shared/awsCredentials.js` reads it (`STATIC` mode at line 50). | Rejected in embedding; handled as SigV4 in local runtime. Not an embedding gap. |
| Upstream static: `providerSpecificData.awsAccessKeyId`, secret in `apiKey`, optional `awsSessionToken` (plaintext) | **Not rejected.** The guard reads only `accessKeyId`, so an upstream-shaped connection passes it. `bedrockToken` then returns the AWS secret from `apiKey`, and `bedrockHeaders` sends it as `Authorization: Bearer`. | `open-sse/config/bedrock.ts` lines 38–61 (`getBedrockIamKeys`) reads `awsAccessKeyId` and plaintext `awsSessionToken`. Runtime signs with SigV4 when IAM keys are present. | **Verified gap A (latent).** Staged guard does not match upstream names. Not reachable today: no production caller. Must be closed before any registration. The fix belongs to the auth-owned credential surface, not this stage. |
| Session token | Rejected at top-level `credentials.sessionToken` and `providerSpecificData.sessionToken`. Upstream `awsSessionToken` plaintext is not rejected. | Upstream reads plaintext `awsSessionToken`. | **Gap A** again. Local design reads session token only from the encrypted top-level field (existing bedrock-iam-scope report). |
| Profile / SSO | Rejected (`providerSpecificData.profile`). | No profile mode upstream at this head (existing bedrock-iam-scope report: profile mode is local-only). | Consistent with local design. Not a gap. |

### 3. Model discovery (control plane)

| Item | Staged `discovery.js` | Upstream 20103 `open-sse/services/bedrock.ts` | Verdict |
| --- | --- | --- | --- |
| Auth | Bearer only. `discoverBedrockEmbeddingModels` throws "Bedrock bearer API key required" when the connection has `profile`, `accessKeyId`, or `sessionToken`. | Line 85–90: IAM keys sign the control-plane request with `signAwsRequest`, `service: "bedrock"`. Line 152: `getBedrockIamKeys({ apiKey, providerSpecificData })`. Otherwise `buildBedrockNativeHeaders(apiKey)`. | **No SigV4 discovery in staged.** Static-IAM discovery is absent. Bearer discovery matches upstream's non-IAM branch. |
| Endpoints | `https://bedrock.{region}.amazonaws.com/foundation-models?byOutputModality=TEXT` and paged `inference-profiles?maxResults=100&typeEquals=SYSTEM_DEFINED` (max 10 pages, 30 s). | Same control-plane family (`buildBedrockNativeModelsUrl`, inference-profile pagination). | Match in shape. |
| Gap | Discovery does not accept upstream `awsAccessKeyId` shapes either, so it cannot discover with IAM keys. Discovery also would not be called by anything (no importer). | — | **Gap B.** Static-IAM discovery is not implemented here. |
| Auth-owned activation `stage-bedrock-sigv4-discovery-local/native14` | No local branch or report with this name was found. Snapshot `origin` heads are `orq/tp47m5/ship-1` to `ship-7` only, and the snapshot docs do not name it. | — | **Not verified here.** Owned by the auth lane. This report does not claim it exists, is active, or covers gap B. |

### 4. Model catalog dimensions

Dimensions are a separate axis: they are the same for both stages, but they are not auth.

| Model ID | Staged `config.js` dimensions | Upstream `embeddingRegistry.ts` (`3a17f7e908308a217887a7617c2c793b95ea83c0`, lines 135–169) | Verdict |
| --- | --- | --- | --- |
| `amazon.titan-embed-text-v2:0` | 1024 | 1024 (line 137) | Match |
| `amazon.titan-embed-text-v1` | 1536 | 1536 (line 143) | Match |
| `amazon.titan-embed-image-v1` | 1024 | 1024 (line 150) | Match |
| `cohere.embed-v4:0` | 1536 | 1536 (line 157) | Match |
| `cohere.embed-english-v3` | 1024 | 1024 (line 163) | Match |
| `cohere.embed-multilingual-v3` | 1024 | 1024 (line 169) | Match |

Differences, all deliberate or by design:

- Upstream `modalities` (text, image) are dropped in staged. Staged is text-only per `registration.json` restrictions. Image input is rejected in `request.js`, so the `titan-embed-image-v1` and Cohere image modality are not advertised.
- Staged `request.js` restricts requested dimensions: Titan v2 `[256, 512, 1024]`, multimodal `[256, 384, 1024]`, Cohere v4 `[256, 512, 1024, 1536]`, others fixed. Upstream `bedrockEmbeddings.ts` only passes `dimensions` through (line 123 maps `normalize`; no allow-list was found). This is stricter than upstream. The allow-lists are not verified against AWS documentation here.
- Staged `dimensions` is a `model.dimensions` default. Upstream `embeddingRegistry.ts` says region availability is "deliberately not encoded". Staged does not encode region availability either; unavailable models surface as Bedrock errors, which the staged adapter sanitizes.

## Lint-only commit `c1b8ba77aa8`

Changes: `typeof` checks replaced by `isString`/`isNumber`/`isRecord`/`isBoolean` helpers from `src/shared/utils/typeChecks.js`; the Titan and Cohere body builders are factored into `titanBody` and `cohereBody`. The diff reads as behavior-preserving: the Titan spread conditions and the Cohere `output_dimension` rule are the same. Not verified by execution: the helper bodies in `typeChecks.js` were not read in this pass, and the 47 focused tests recorded in the snapshot report were not re-run (no installs allowed here).

## Stage readiness

| Gate | State |
| --- | --- |
| Production registration | Not done. `registration.json` `staged-unregistered`; no importer in snapshot. |
| Credential guard matches upstream IAM names | **Open (gap A).** |
| SigV4 discovery for static IAM | **Open (gap B).** Auth-owned activation not verified. |
| Dimensions and model IDs | Match upstream for the six IDs. |
| Full clean `main` CI and review | Not run here. Required before any READY claim. |
| Focused tests | Recorded as 47 passing in the snapshot report. Not re-run in this pass. |

Stage is **NOT READY**. Reasons: gap A (latent but real, guard mismatch), gap B (no SigV4 discovery), no production wiring, and full clean `main` CI plus review still required.

## Not claimed

- No parity claim for #20103 or for Bedrock IAM.
- No claim that auth-owned `stage-bedrock-sigv4-discovery-local/native14` is active, complete, or covers gap B.
- No claim that `34171a4e779` carries embedding content (it does not; see pins).
- No claim about the embedding source commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad` beyond what `registration.json` says.
- No claim that the staged tests pass in this checkout.

## Proposed next steps (not created here)

1. Auth lane: decide whether upstream `awsAccessKeyId`/`awsSessionToken` names are accepted. If yes, extend the staged guard to reject or route them before any bearer send. If no, record the decision here.
2. Auth lane: confirm whether `stage-bedrock-sigv4-discovery-local/native14` exists and what it covers. Do not infer it from this report.
3. Before any READY claim: full clean `main` CI and review of `4faff019889` and `c1b8ba77aa8`.
