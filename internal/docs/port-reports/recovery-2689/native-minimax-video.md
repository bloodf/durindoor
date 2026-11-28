# #2689 native MiniMax video recovery check

Status: preparation report only. This check makes no READY, merge, registration, or live-parity claim.

## Disposition

The assigned nine-path slice is already fully present on the inventory's current main, `1f86b3852f74cf07c8e04f8c925235d4e3d684b8` (`origin/main`). Every path's blob is byte-identical to frozen snapshot `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`. The slice was included in current-main commit `a6cb6dea80a4a769dea77208975d24b0d6e40412` (`feat(providers): enable Agnes and Vertex media, fix Firefly cleanup (#2687)`), which is an ancestor of current main. No source candidate patch or source commit was created because this would duplicate landed files.

The frozen recovery inventory describes 779 paths but has no row for these nine paths; its workorder/disposition map therefore does not claim this slice. The current-main blob comparison and the landing commit provide exact evidence that no new recovery candidate is needed. The original staging report remains at `internal/docs/port-reports/native-minimax-video.md`.

## Exact path union and blobs

The union is nine paths. `currentMainBlob` equals `frozenBlob` for every row; no source, test, or attribution content was lost.

| Path | Frozen blob | Current-main blob |
| --- | --- | --- |
| `open-sse/services/providerParity/native-minimax-video/adapter.js` | `7bb8154b46648360d7b136111a023b7cff369f59` | `7bb8154b46648360d7b136111a023b7cff369f59` |
| `open-sse/services/providerParity/native-minimax-video/config.js` | `85ef503654f77a481fa0fda5d1a419c9787a995f` | `85ef503654f77a481fa0fda5d1a419c9787a995f` |
| `open-sse/services/providerParity/native-minimax-video/http.js` | `cb367b31b7e841f42b28c7dba6326dbdc125ba75` | `cb367b31b7e841f42b28c7dba6326dbdc125ba75` |
| `open-sse/services/providerParity/native-minimax-video/index.js` | `6a1e91d7de1a8d560abc49310fe1375e8031ed1d` | `6a1e91d7de1a8d560abc49310fe1375e8031ed1d` |
| `open-sse/services/providerParity/native-minimax-video/job.js` | `ba32b357633753bdc911567dc170390ddada171a` | `ba32b357633753bdc911567dc170390ddada171a` |
| `open-sse/services/providerParity/native-minimax-video/registration.json` | `bb072c804ca06417d1d0644866c90d1fb02869c2` | `bb072c804ca06417d1d0644866c90d1fb02869c2` |
| `open-sse/services/providerParity/native-minimax-video/request.js` | `648ee6536e99fc18c89a716de16b1da894fd8c62` | `648ee6536e99fc18c89a716de16b1da894fd8c62` |
| `tests/unit/native-minimax-video.test.js` | `d4c6701a381194732707dab07fe168370e7850c2` | `d4c6701a381194732707dab07fe168370e7850c2` |
| `internal/docs/port-reports/native-minimax-video.md` | `34041f42ac8b38d007c54336eeab50d43e09795d` | `34041f42ac8b38d007c54336eeab50d43e09795d` |

## Source and attribution

Frozen source commit list for the slice: `e7858c1c87a4801f8c3248f6ada11369b1bd5c24`. The original commit body and source headers attribute this staged port to OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT), with source files `open-sse/config/videoRegistry.ts`, `open-sse/handlers/videoGeneration.ts`, `open-sse/handlers/videoGeneration/minimaxHandler.ts`, `open-sse/handlers/videoGeneration/pollRetry.ts`, and `open-sse/utils/pollBounds.ts`.

Author family cannot be resolved from native launch `usedFamily` or source-patch mapping in the available private evidence. `authorSet: opaque-2689-minimax-video`; provenance remains unresolved. Git identity is not used as family evidence, and execution names are omitted.

## Import closure and tests

The frozen static-import audit found two shared files whose frozen blobs differ from current main: `open-sse/utils/error.js` and `open-sse/handlers/videoProviders/index.js`. They are outside the assigned slice and were not copied or modified. The other directly imported shared paths checked matched. This is a dependency note for any future source reconstruction; it does not change the landed-slice disposition.

Focused test selector: `tests/unit/native-minimax-video.test.js` (one file). Test execution in this preparation: **not executed**; the intact root/test dependency graph was not available, and no install or repair was attempted. The existing staging report records a prior run of 83 tests, but that is not a result of this preparation. No empty collection or new pass count is claimed.

## Candidate diff bookkeeping

No source candidate commit exists. A base-only local ref named `auth/recovery-2689-minimax-video-a1` was inadvertently created while I compared against a stale local `main`; it points at current main, contains no patch, and its worktree was removed. The ref is retained because branch deletion was prohibited. Base and head for the no-op comparison are both `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`; its tree is `72e2dc165fd81c4f1f2adf8e7f10022de21140d6`. Frozen tree: `f09e17b017ec0b43475e201f8f921341d0fa140d`. The binary diff over the exact nine-path union is empty (0 bytes); its SHA-256 is recorded with the private evidence.
