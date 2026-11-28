# #2689 NanoGPT native embeddings preparation

Prepared 2026-11-28 from frozen source `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`, with source base `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`. Current main reread: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`. No newer upstream was used. This is local preparation only; it does not claim READY, merge, registration, qualification, or live parity.

## Main and claims check

All eight assigned frozen paths are absent from current main. Their inventory disposition is `slice-NANOGPT_EMBEDDING`; each row says the frozen/main blobs differ and carries no equivalence or ownership claim. The recovery plan lists the open #2722 and #2727 path claims; neither covers these paths. #2719 and #2725 have zero frozen-path overlap. No existing main implementation or duplicate open-path claim was found for this slice.

The prepared slice is a newly based candidate branch, `auth/recovery-2689-nanogpt-embedding-prep1`, rooted at current main. Its product commit is `f2c82e7c9a53996129b3688f5ea07928419d0672` (base `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`; base tree `72e2dc165fd81c4f1f2adf8e7f10022de21140d6`; candidate tree `3b05fe60955a0dbf922bdf86d329240cd59551b3`). The candidate restores only the eight assigned frozen blobs. Per-path candidate blobs equal source blobs exactly; no source/test assertion/guard loss was found. The complete binary diff from base to candidate is retained privately at `~/checkpoint-evidence/ownrun/recovery-2689-nanogpt-embedding/candidate.patch` (64,399 bytes, SHA-256 `b417a342f98ca28d1901668c17e0ab9e914f7297ff824c139716bf698879cb58`).

| Assigned path | Frozen source blob | Current main | Candidate blob |
| --- | --- | --- | --- |
| `internal/docs/port-reports/native-nanogpt-embedding.md` | `78de148c72cf0068b55bfd2cd0432c4b0b440897` | absent | `78de148c72cf0068b55bfd2cd0432c4b0b440897` |
| `open-sse/services/providerParity/native-nanogpt-embedding/adapter.js` | `496fffebc6203607d4f23ba859fda76f74d13c7c` | absent | `496fffebc6203607d4f23ba859fda76f74d13c7c` |
| `open-sse/services/providerParity/native-nanogpt-embedding/config.js` | `99c5366d898797596ce1427f0ac1607696ff614f` | absent | `99c5366d898797596ce1427f0ac1607696ff614f` |
| `open-sse/services/providerParity/native-nanogpt-embedding/http.js` | `ff873b352e8e98842294a2e79da324e5130f99ce` | absent | `ff873b352e8e98842294a2e79da324e5130f99ce` |
| `open-sse/services/providerParity/native-nanogpt-embedding/index.js` | `8c8710043b201225de66736886ace38d6b4928d1` | absent | `8c8710043b201225de66736886ace38d6b4928d1` |
| `open-sse/services/providerParity/native-nanogpt-embedding/registration.json` | `7ecd0c9cf3c03cb360fc1bff4a58c8a3bd4d2992` | absent | `7ecd0c9cf3c03cb360fc1bff4a58c8a3bd4d2992` |
| `open-sse/services/providerParity/native-nanogpt-embedding/request.js` | `fa1b0b125950fe43a09bb18f397c69665525eb6a` | absent | `fa1b0b125950fe43a09bb18f397c69665525eb6a` |
| `tests/unit/native-nanogpt-embedding.test.js` | `9704a24273b590252778afea47aa615d52e6f69b` | absent | `9704a24273b590252778afea47aa615d52e6f69b` |

The whole candidate path union is exactly those eight paths. The source-changing commit list for this slice is `829b099e5e6960e756fe94688ff1e2a470dfb12e`. Source attribution retained in the candidate commit body: OmniRoute `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT), `open-sse/config/embeddingRegistry.ts` and `open-sse/handlers/embeddings.ts`. The candidate commit retains the original source commit author; the author set is opaque/unresolved because no private native-launch `usedFamily` plus source-patch mapping was available. Git author identity was not used as family evidence.

## Static import closure and exact dependencies

The frozen source directly imports the following shared paths. All other resolved shared imports inspected match their frozen blobs on current main: `open-sse/config/runtimeConfig.js`, `open-sse/handlers/mediaAccounting.js`, `open-sse/utils/proxyFetch.js`, `open-sse/services/oauthCredentialManager.js`, `src/shared/utils/typeChecks.js`, and `open-sse/providers/registry/nanogpt.js`.

Two minimum foundation dependencies are present because the candidate imports shared files whose current-main blobs differ from the frozen versions:

- `open-sse/utils/error.js`: frozen `2d93579193e4246d7a0291adcd9ff4a8a203e2d3`; main `649b93280735bcbb12160571f6450594c49cec48`.
- `open-sse/handlers/embeddingProviders/index.js`: frozen `f0422163f8e14e2f0ed7986e601e50e08b03873a`; main `3de5ca3e02cf15d424ef9b8b64324e459265bb49`.

These shared paths are named dependencies only; they were not copied, edited, stubbed, or claimed. Their current API compatibility must be resolved before the candidate can be qualified. Registration/import wiring remains outside this slice.

## Focused test and limits

The candidate test graph is unavailable in this checkout: neither root nor `tests/node_modules` exists. No installation or dependency repair was performed, and `tests/unit/native-nanogpt-embedding.test.js` was not executed. Static scan found 32 `it(...)` declaration sites (including parameterized sites); executed test/assertion counts are **not run**, not zero and not passed. There is no empty-collection or passing-test claim.

The candidate remains unqualified pending resolution of the two named foundation dependencies, an intact focused-test graph and run, and independent review. No registry, catalog, model list, product logic, or shared integration file was changed.
