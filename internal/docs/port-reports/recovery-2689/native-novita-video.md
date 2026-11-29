# #2689 native Novita video recovery preparation

Status: prepared patch only. This report does not claim READY, registration, merge, or live parity.

## Source and disposition

- Frozen source range: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` to `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`.
- Current main checked: `863ef3f83953f89a958ef5f83fe882a84b5b3a81` (local `main`, read at preparation time).
- Frozen inventory disposition: `slice-022`; its test row says the frozen and inventory-main blobs differ. Rechecking current main confirms the entire assigned nine-path source slice is absent. No #2689 claim-map file was present in the permitted `~/checkpoint-evidence` scratch locations, so live claim ownership remains unresolved; this preparation does not infer a claim from Git authorship or branch names.
- Candidate branch: `auth/recovery-2689-novita-video-a1`, based directly on current main, candidate commit `c1002c774beb76373e0b50ed6820e21196d64971`, tree `a3e7620dad8e04b398d351ed2a9fcd9e08529d69`.
- Candidate base: `863ef3f83953f89a958ef5f83fe882a84b5b3a81`.

## Exact source-preserving slice

All nine restored files have candidate blob IDs identical to the frozen source blob IDs. They are the only paths in the candidate commit:

- `internal/docs/port-reports/native-novita-video.md`
- `open-sse/services/providerParity/native-novita-video/adapter.js`
- `open-sse/services/providerParity/native-novita-video/config.js`
- `open-sse/services/providerParity/native-novita-video/http.js`
- `open-sse/services/providerParity/native-novita-video/index.js`
- `open-sse/services/providerParity/native-novita-video/job.js`
- `open-sse/services/providerParity/native-novita-video/registration.json`
- `open-sse/services/providerParity/native-novita-video/request.js`
- `tests/unit/native-novita-video.test.js`

The full per-path frozen/main/candidate blob table is retained privately at `~/checkpoint-evidence/ownrun/2689-novita-video/blob-manifest.tsv`. Every current-main blob is absent. The candidate patch is retained at `~/checkpoint-evidence/ownrun/2689-novita-video/candidate.patch`; its SHA-256 is `c89a2d16b80daf95acf11773200b65d705cb7a0f802ee684001d79bbd3369924`. Candidate tree and whole-commit file union were recorded above; no product edits outside this slice were made.

## Provenance and attribution

Frozen source commits for this slice are `2a665d7161b317d5958dcdd985b122228654887d` (`feat(providers): register native deAPI media and Novita video`) and `3a850e97702b926c4d8db4f25d0657024db27b75` (`feat(novita): stage native async video adapter with source task contracts`). The source headers attribute the Novita implementation to OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad`, under MIT; file-level source references are retained in `config.js` and the frozen port report. Per instructions, the candidate commit message retains short project/file attribution and references #2689 and #2034.

Author provenance: `authorSet=unresolved`. The private native-launch `usedFamily` and source-patch identity mapping were not found in available evidence. Git author identity was not used as a substitute. The mechanical restoration adds no product logic and asserts no new authorship.

## Static closure and qualification gaps

The frozen module's relative imports resolve within the candidate or to files present on current main, except the frozen focused test import `../../open-sse/handlers/videoProviders/index.js`. That shared dispatcher is absent from current main. It is the exact minimum identified shared foundation dependency; it was not copied, stubbed, or otherwise added. `registration.json` describes integration points and is intentionally not activated.

The candidate is therefore not closure-complete or qualified. No dependencies were installed or repaired. The root and test `node_modules`/Vitest runner are unavailable in the candidate worktree, so `tests/unit/native-novita-video.test.js` was not executed. The frozen source report records 62 tests and earlier local lint/evidence, but these are source-history claims, not candidate results. No test collection count or passing result is claimed here. No outside-family review or live claim-map resolution is recorded.

## Checks and artifacts

- `git diff --cached --check`: clean before candidate commit.
- Candidate commit contains exactly the nine listed paths; frozen blobs match candidate blobs for each.
- Focused test: not executed (missing intact dependency graph and one missing static import).
- Candidate patch and per-file blob manifest are retained privately under `~/checkpoint-evidence/ownrun/2689-novita-video/`.
