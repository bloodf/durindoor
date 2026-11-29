# Antigravity signature completion on current main — preparation

Status: private candidate assembled; independent final review and reduced gate are pending. This is preparation evidence, not a READY or live verification claim.

## Exact revisions and hashes

- Candidate base: `6b7b42834da133ae28d01e1eb3f521cbacd42b58` (current main at launch).
- Candidate head: `57bcbd52c9d4386a047f323cc0761e0af4432f0e`.
- Candidate tree: `2bc13eb3ad5d57e95a7aace500812a46c4b7cf7f`.
- Candidate full binary diff SHA-256 (`git diff --binary base..head`): `8d6a8c598cac6f25a48bcf1a37fc2f792903c74c67b5ea741ef57fbccbff6faf`.
- Frozen source range: `886df9aa50e47cf64e4ef7d9eacb3f049ba39326..9bd0a92ac4221e439e9e84440db58e6c35e66198`; the source head remains available at `auth/2034-antigravity-signatures-writeback-20261128-complete`.
- Independently recomputed original full binary patch SHA-256: `745cb9f81d4f6c1583fce6311c8c2a788f9dd39e0b40ea1cb8f46993a984f6fb` (matches the supplied prefix `745cb9f81d4f`).
- The native report-only delivery branch started at launch HEAD `39ecc67bec38f8df490472b812e5fa9227f64c0a`; this commit changes only this report.

## Retained authored source delta

The authored nine-commit source delta was applied in order to the exact current-main base. All nine picks applied without conflicts. The commits below were recreated with the repository's configured opaque mechanical identity and Conventional Commit subjects referencing #2034; no source-author attribution was added. Both failed-overwrite correction picks are present: `45a83a8fc9efaed18c7a97163cc98d466e0a51e2` and `9bd0a92ac4221e439e9e84440db58e6c35e66198`.

- `7ef1747d39da3d097991a4edf22faaa55a4cb478` — split function replies and Google RPC stream errors.
- `9a4bb49958acde01ba8ba14f766662f13e6f38a4` — retained replay contracts.
- `ccce6240a2ed49abb6e5e4473ceecf2af9433450` — account and model-family signature scope.
- `228498da0a822c272923ed4ff2fc1cee7e9f64be` — account-bound signatures and generated tool IDs.
- `78b41544a44ebfcea26f00742fb7d85ab0aad6d3` — completion-suite rename.
- `f0dbcd037cff5776b73a0ad6b1e796cc9bf8c03f` — scoped Claude replay and legacy-alias rejection.
- `5dc663bd0676a26f7a97cf29e3b5f460c96f7fbd` — cold writes through locked adapter open.
- `45a83a8fc9efaed18c7a97163cc98d466e0a51e2` — failed overwrite retention.
- `9bd0a92ac4221e439e9e84440db58e6c35e66198` — persisted reader abstraction.

The candidate carries 28 changed files, with 3,040 insertions and 81 deletions. Per-file added/deleted line sets from the frozen authored delta are retained as follows (added / deleted):

| Path | Added | Deleted |
|---|---:|---:|
| `internal/docs/port-reports/2034-agy-signature-isolation-completion.md` | 173 | 0 |
| `internal/docs/port-reports/2034-agy-signature-scope-21439-3366.md` | 103 | 0 |
| `internal/docs/port-reports/2034-antigravity-stale-signature-writeback.md` | 119 | 0 |
| `internal/docs/port-reports/cpa-gemini-replay-dbe641f.md` | 97 | 0 |
| `internal/docs/port-reports/cpa-gemini-replay-retained-2034.md` | 128 | 0 |
| `open-sse/executors/antigravity.js` | 50 | 8 |
| `open-sse/executors/vertex.js` | 2 | 3 |
| `open-sse/handlers/chatCore.js` | 2 | 0 |
| `open-sse/handlers/chatCore/antigravityGeminiNative.js` | 1 | 1 |
| `open-sse/handlers/chatCore/emptyStreamGuard.js` | 35 | 3 |
| `open-sse/handlers/chatCore/nonStreamingHandler.js` | 10 | 2 |
| `open-sse/handlers/chatCore/sseToJsonHandler.js` | 11 | 4 |
| `open-sse/services/thoughtSignatureStore.js` | 195 | 14 |
| `open-sse/translator/concerns/geminiTrailingModelTurn.js` | 19 | 0 |
| `open-sse/translator/formats/gemini.js` | 138 | 6 |
| `open-sse/translator/request/openai-to-gemini.js` | 11 | 7 |
| `open-sse/translator/response/gemini-to-claude.js` | 15 | 3 |
| `open-sse/translator/response/gemini-to-openai.js` | 25 | 3 |
| `open-sse/utils/antigravityGeminiNative.js` | 69 | 1 |
| `open-sse/utils/stream.js` | 9 | 4 |
| `src/app/api/v1beta/models/[...path]/geminiBridge.js` | 91 | 19 |
| `src/app/api/v1beta/models/[...path]/route.js` | 9 | 1 |
| `tests/unit/antigravity-signature-isolation-completion.test.js` | 464 | 0 |
| `tests/unit/antigravity-signature-scope-21439-3366.test.js` | 398 | 0 |
| `tests/unit/antigravity-signature-stale-writeback-2034.test.js` | 234 | 0 |
| `tests/unit/antigravity-thought-signature-family.test.js` | 21 | 2 |
| `tests/unit/cpa-gemini-replay-parity.test.js` | 359 | 0 |
| `tests/unit/cpa-gemini-replay-retained.test.js` | 252 | 0 |

Protected test files were compared byte-for-byte with the frozen source head and are identical: replay parity, retained replay, signature scope, signature isolation completion, signature family, and stale writeback. No assertions, timeouts, or skips were changed during assembly.

## Main overlap and import closure

Main's landed Zai proof isolation remains immediately after provider resolution, including proof-free clones and the original-body behavior. The candidate adds the source-authored `replayCommitted` option in `chatCore.js` and preserves all current-main imports and logic. There was no import union and no logic conflict. Static closure over changed JavaScript imports passed, including `@/` resolution to `src/`.

For provenance, `open-sse/handlers/chatCore.js` blobs are:

- current-main base: `505440f9b73b83d69a0d32fd275a1e8317de7442`
- frozen source head: `3e4a2c566e3559a2722f8f1bda0cd477b29381cd`
- assembled candidate: `dbf006e0b1a94c7bf4ba463a65e1a9c9381163f1`

No dependency installation, test run, or runtime/import execution was performed. Frozen train heads and the old #2727 reference were not modified.

## Pending gates

- Independent final review by a reviewer from a different model family.
- Reduced gate on the exact candidate head from a clean checkout of main, including root lint, typecheck, build (including CLI build), docs/catalog/inventory checks, Vitest related runs, commitlint range and PR title.

Neither gate has been run or claimed complete in this preparation.
