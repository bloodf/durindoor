# #2689 Mixedbread embedding recovery preparation

Status: **prepared, incomplete closure; not READY, registered, merged, or qualified for parity.** No provider activation was made.

## Base, source, and candidate

- Frozen source base: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`.
- Frozen source head: `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`; no newer upstream was used.
- Recorded/current `origin/main` base: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`.
- Candidate branch: `auth/recovery-2689-mixedbread-embedding-nov28`.
- Candidate commit: `5e977e3d495a37724134fc9f5e5fd9ea5ee9ec49`.
- Candidate tree: `a36e3618eac117c6bd25e6eeb90f0e5b7c0cee8a`.
- Full binary diff SHA-256 (`origin/main..candidate`): `20e395aca7e1cdf085c6ffbb4e5b4d518ca398fa5f0a0b904b947ba412116d18`.
- Frozen source commit for all eight slice paths: `d172a844eed590c72a92818ccf3af84f6b4b536e`.
- Source attribution preserved byte-for-byte in headers/report: OmniRoute, upstream commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT). Candidate commit body records the project/commit attribution and refs `#2689`, `#2034`.

The inventory and frozen recovery plan assign these eight paths to `slice-MIXEDBREAD_EMBEDDING` and record each as absent on the recorded main snapshot. The plan's open-claim section names #2722 and #2727 path sets; neither set contains these exact paths. No duplicate claim for these eight paths is recorded there. This is a path-map result, not an external claim or PR-state check.

## Exact frozen-path restoration

The candidate restores only the assigned frozen blobs, with no edits to source logic, models, guards, assertions, registration inventory, or integration files. The source report and all source/test files are byte-identical to the frozen tree. Source and candidate Git blob IDs:

| Path | Frozen blob | Candidate blob |
|---|---|---|
| `internal/docs/port-reports/native-mixedbread-embedding.md` | `fff20a24868a0f66d5c04210d47d57f1bec0a1c0` | `fff20a24868a0f66d5c04210d47d57f1bec0a1c0` |
| `open-sse/services/providerParity/native-mixedbread-embedding/adapter.js` | `2ab2192f1f15954b82437f2f2467e9338f653ad0` | `2ab2192f1f15954b82437f2f2467e9338f653ad0` |
| `open-sse/services/providerParity/native-mixedbread-embedding/config.js` | `90b1953a04d9cc93cc650aaf870b3b9a9c937174` | `90b1953a04d9cc93cc650aaf870b3b9a9c937174` |
| `open-sse/services/providerParity/native-mixedbread-embedding/http.js` | `0b55ea2212afb86f3f3eb1976896de2420ac190e` | `0b55ea2212afb86f3f3eb1976896de2420ac190e` |
| `open-sse/services/providerParity/native-mixedbread-embedding/index.js` | `0475318e08b171577a998c263a0b8fb9b1793fdc` | `0475318e08b171577a998c263a0b8fb9b1793fdc` |
| `open-sse/services/providerParity/native-mixedbread-embedding/registration.json` | `df7902e35556183561c2a3d0182898862dfbea50` | `df7902e35556183561c2a3d0182898862dfbea50` |
| `open-sse/services/providerParity/native-mixedbread-embedding/request.js` | `6bf6b9759d4866586cb9aca5b66f201e210db9fd` | `6bf6b9759d4866586cb9aca5b66f201e210db9fd` |
| `tests/unit/native-mixedbread-embedding.test.js` | `ff23551775612fec2eaa9a1bbcdf9d41a7a3b4a6` | `ff23551775612fec2eaa9a1bbcdf9d41a7a3b4a6` |

Exact changed-path union versus base is those eight paths only. There is no source/test loss in the prepared patch. The focused test's integration assertions remain intact and are not claimed to pass.

## Static closure and remaining dependencies

Frozen relative-import audit found these shared imports changed on the recorded main snapshot; they were deliberately not copied into this independent slice:

- `open-sse/utils/error.js`: frozen `2d93579193e4246d7a0291adcd9ff4a8a203e2d3`, main `649b93280735bcbb12160571f6450594c49cec48`.
- `open-sse/handlers/embeddingProviders/index.js`: frozen `f0422163f8e14e2f0ed7986e601e50e08b03873a`, main `3de5ca3e02cf15d424ef9b8b64324e459265bb49`.
- `open-sse/providers/registry/index.js`: frozen `49de8328e2a144d5b2b1c6df196b36862a72ea44`, main `43c83fccb9a80ea5c50a30a47bbaaf8f8d570358`.

Other directly imported shared files checked by the static audit matched frozen/main: `open-sse/config/runtimeConfig.js`, `open-sse/handlers/mediaAccounting.js`, `open-sse/utils/proxyFetch.js`, `open-sse/services/oauthCredentialManager.js`, `src/shared/utils/typeChecks.js`, and `open-sse/providers/index.js`. The module's own relative imports are contained in this slice. `registration.json` remains staged-unregistered. No registry/handler imports or staged inventory were changed.

Minimum next work is to reconcile those three shared dependencies against current main and review the preserved assertions against the reconciled integration. Do not infer that restoring the adapter alone activates Mixedbread.

## Focused test and provenance

Focused test: `tests/unit/native-mixedbread-embedding.test.js`. **Not executed.** At preparation time the candidate test Vitest executable was absent (`tests/node_modules/vitest/vitest.mjs`); the shared dependency graph was not installed or repaired. Static closure also has the unresolved shared dependencies above. There are no test counts and no passing-test claim.

Author-family provenance: `authorSet=unresolved`. No native-launch `usedFamily` and source-patch identity mapping was found in the known private `~/checkpoint-evidence/ownrun` material. Git identity was not used as family evidence. Actual execution names are intentionally omitted here.

## Review state

No independent outside-family review was performed. This is a source-preserving preparation artifact only. It makes no READY, live-parity, registration, merge, push, or PR claim.
