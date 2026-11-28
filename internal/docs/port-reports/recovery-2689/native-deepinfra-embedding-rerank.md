# #2689 DeepInfra embedding and rerank preparation

Status: prepared source candidate only. This is not READY, merge approval, registration, or a live parity claim. No production behavior was activated.

## Source and current-main comparison

- Frozen source: `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`; stated source base: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`.
- Current local main at preparation: `863ef3f83953f89a958ef5f83fe882a84b5b3a81` (inventory snapshot main was `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`). No newer upstream was consulted.
- All seven assigned frozen blobs were absent on current main. The existing staging narrative `internal/docs/port-reports/native-deepinfra-embedding-rerank.md` also did not exist on current main. The frozen recovery inventory contains a row only for `tests/unit/native-deepinfra-embedding-rerank.test.js` (frozen blob `e1f3484f7a43d3184eb80625cb55d1d7e3b9d886`, disposition `slice-072`); it has no rows for the six other assigned paths. The recovery plan mentions the test path. No open claim for this exact module/test slice was found in the checked recovery plan and current-main port-report references. The older #2034 narrative in the frozen source is staging context, not evidence of a current-main claim or activation.
- No exact assigned file was landed or equivalently present on current main, so no duplicate-branch skip condition applied. This preparation restores only frozen assigned blobs.

## Candidate

- Branch: `auth/recovery-2689-deepinfra-embedding-rerank-prep`
- Base: `863ef3f83953f89a958ef5f83fe882a84b5b3a81`
- Candidate commit: `c7eeb0bd094cb212fc76f2f1e3acbff9e33f9aee`
- Candidate tree: `35ae022686e6395e1fcc9b3c7a2874e8a8273831`
- Whole binary diff against base: private evidence at `~/checkpoint-evidence/ownrun-2689/candidate.patch`; SHA-256 `09012fbdee5e10181d7b052df7e7e77d710c9dc5df6fdcd852114937567dee99`.
- Diff summary: 7 files, 767 insertions, no deletions. Path union is exactly the seven files listed below. Candidate files are byte-identical to the frozen blobs; no implementation edits or source/test loss occurred.

| Path | Frozen and candidate blob | Current-main blob |
|---|---|---|
| `internal/docs/port-reports/native-deepinfra-embedding-rerank.md` | `0565781a59c44eac0e35eaf53d6ff38a4d6a0356` | absent |
| `open-sse/services/providerParity/native-deepinfra-embedding-rerank/adapter.js` | `4a9ed590d2d81f64e4561bf7a1ab142731ab9721` | absent |
| `open-sse/services/providerParity/native-deepinfra-embedding-rerank/config.js` | `2253bc53f87c61a6108e9a69fe91b08ec6f2d85a` | absent |
| `open-sse/services/providerParity/native-deepinfra-embedding-rerank/index.js` | `dbdc6a7e2dc5961f65b608d36aec2dd3f7edfcf6` | absent |
| `open-sse/services/providerParity/native-deepinfra-embedding-rerank/registration.json` | `8bd42c4a13c62b13df610348c221827d6a0cf5ba` | absent |
| `open-sse/services/providerParity/native-deepinfra-embedding-rerank/service.js` | `3b831ab26ae21eddc3b14a313cf2295046963ff9` | absent |
| `tests/unit/native-deepinfra-embedding-rerank.test.js` | `e1f3484f7a43d3184eb80625cb55d1d7e3b9d886` | absent |

The source path history between the specified base and frozen head includes `804f943aab4ef8ad5f14de01142a9088b4f41cbc`, `e3f755b513833d96705bed461c234cce5284f826`, and `5213f6ea40441560bf92e7177ba299443002bcfa`. The latter staging commit supplies the isolated test and report; `804f943...` includes shared multi-provider registration changes outside this assigned slice. Git identity is not used as model-family evidence. Author-family set remains opaque/unresolved because no native launch `usedFamily` plus source patch mapping was available in this run.

Source attribution is OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT), as retained in source headers and the source report. The source refers to `open-sse/handlers/embeddings.ts`, `open-sse/handlers/rerank.ts`, and the embedding/rerank registry entries. Candidate commit subject is Conventional Commits compliant; its body preserves this attribution and references #2689 and #2034. No AI/model identity or co-author metadata was added.

## Static import closure and minimum dependencies

The frozen module's static imports reach these shared files outside the assigned slice:

- `src/shared/utils/typeChecks.js` — same blob on current main (`f9af1f88cd124686e4e783df1bdbaf24f9b3a72f`).
- `open-sse/utils/error.js` — differs (`2d93579193e4246d7a0291adcd9ff4a8a203e2d3` frozen; `e31a53e88e614b96251d11f330541e4c1feaae5b` current main).
- `open-sse/utils/proxyFetch.js` — differs (`e4673cb47a24e67d44f4d496b909542a795ceb98` frozen; `be8b5baa5b346099a3ac3be8df33df82c742cdf7` current main).
- `open-sse/services/oauthCredentialManager.js` — same blob (`f166c9e92ee92d8f2e983ba8d96542c8bd53c309`).
- `open-sse/handlers/mediaAccounting.js` — differs (`07200ba41212297171c91aea300622f3a0cefae3` frozen; `529594a754fd7ea32d3db8df7fa6a10c6a7bd187` current main).

The test's isolated registration block dynamically imports `open-sse/handlers/embeddingProviders/index.js` and `open-sse/providers/registry/deepinfra.js`, neither part of this candidate; it also inspects the DeepInfra registry shape. These shared multi-provider registration/import changes are explicit dependencies and were not copied into duplicate branches. The minimum unresolved foundation for a qualified run is reconciliation/review of the three changed shared runtime dependencies above, plus the current-main versions of those two test-only registration imports. No stubs, registry edits, staged-inventory edits, or shared files were added. The candidate is not qualified until these closure dependencies and focused tests/review are resolved.

## Test evidence and gaps

Focused test count is not claimed. The explicit Vitest test was not executed: neither root nor test-package `node_modules/vitest/vitest.mjs` was present in the candidate worktree. No installation, repair, relink, package-manager lint, or alternate test command was attempted. Therefore there are no pass/fail or empty-collection counts. The frozen source report's prior 71-test result is historical source-context only and is not candidate evidence.

No source activation, public catalog/model advertisement, browser/e2e, Docker, full inventory, build, provider call, credentials, production setting, push, PR, merge, force update, or branch deletion was performed.
