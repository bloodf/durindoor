# #2689 native HuggingFace TTS recovery preparation

Status: local source-preserving preparation only. This report does not claim READY, merge readiness, registration, qualification, or live parity. No product activation was performed.

## Frozen scope and disposition

Historical source-preparation report, retained on the native branch; it is not part of frozen #2733 (`375c54797482bb8a6544adb8b048f803b4787a48`). Its test and gate statements describe the recorded preparation snapshot, not execution performed for #2733.

- Frozen source range: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` to `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`.
- Current main checked before preparation: `origin/main` at `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`.
- The recovery inventory and plan assign this slice as `slice-HUGGINGFACE_TTS` (seven paths). Each path is absent on current main; there is no inventory claim for these paths. The local staged-source branch `orq/tp47m5/native-huggingface-tts-a1` exists at source commit `8b687a04208c864b640e72fff002a6611d03e05a`; it is not a current-main claim and was not used as the candidate base.
- The candidate was based directly on current main and restores only the seven assigned frozen paths. No other frozen integration ancestry, shared files, registry edits, or source changes were included.

Exact path union:

1. `internal/docs/port-reports/native-huggingface-tts.md`
2. `open-sse/services/providerParity/native-huggingface-tts/config.js`
3. `open-sse/services/providerParity/native-huggingface-tts/http.js`
4. `open-sse/services/providerParity/native-huggingface-tts/index.js`
5. `open-sse/services/providerParity/native-huggingface-tts/registration.json`
6. `open-sse/services/providerParity/native-huggingface-tts/tts.js`
7. `tests/unit/native-huggingface-tts.test.js`

All seven candidate blobs equal their frozen blobs byte-for-byte. There is no source or test loss. Frozen blob → candidate blob:

| Path | Frozen blob | Candidate blob |
| --- | --- | --- |
| `internal/docs/port-reports/native-huggingface-tts.md` | `ff219454f58866b26bbc747b57b89d01a583e039` | `ff219454f58866b26bbc747b57b89d01a583e039` |
| `open-sse/services/providerParity/native-huggingface-tts/config.js` | `4ef62f6b5607e73ff5e14abe4bd02d9bab18a67f` | `4ef62f6b5607e73ff5e14abe4bd02d9bab18a67f` |
| `open-sse/services/providerParity/native-huggingface-tts/http.js` | `12f304d86873ac26c98e932766758ea3566f4ac3` | `12f304d86873ac26c98e932766758ea3566f4ac3` |
| `open-sse/services/providerParity/native-huggingface-tts/index.js` | `70d65eeae45ee7b182b5cf99b87326d0d51a8424` | `70d65eeae45ee7b182b5cf99b87326d0d51a8424` |
| `open-sse/services/providerParity/native-huggingface-tts/registration.json` | `ac1b0d44054152ff6190477e7da3d8e93e4cd11a` | `ac1b0d44054152ff6190477e7da3d8e93e4cd11a` |
| `open-sse/services/providerParity/native-huggingface-tts/tts.js` | `276a6665161d62f4e618f46b8d418ad9264f4241` | `276a6665161d62f4e618f46b8d418ad9264f4241` |
| `tests/unit/native-huggingface-tts.test.js` | `1fff8caac20775b2129343a73e90999990d4aa8c` | `1fff8caac20775b2129343a73e90999990d4aa8c` |

## Candidate and provenance

- Candidate branch: `auth/recovery-2689-huggingface-tts-20261128`.
- Base: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`.
- Candidate commit/head: `d423ab84f73604d9ed13bbe2a67ff8d3bb377dce`.
- Candidate tree: `c5fbfad48dc2993451da86809122ec3934374858`.
- Whole binary diff: seven added paths, 1,229 lines; no other paths. SHA-256 of both the base-to-head binary patch and staged candidate patch: `00ac63c59f05754571e2bd56b24a3d64991f6f7dd4bf556a1399e7dd0b8f1dc2`.
- Frozen source commits touching the slice: `84b4a16baf8a61e975da3c46b8b7879734122c9e` and `8b687a04208c864b640e72fff002a6611d03e05a`.
- Source attribution retained in the unchanged file headers: OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad`, MIT; source files `open-sse/config/audioRegistry.ts` and `open-sse/handlers/audioSpeech.ts`. The product commit body also records both source commits and `Refs #2689` / `Refs #2034`.
- Author family: unresolved. The inspected private checkpoint evidence did not surface a matching native launch `usedFamily` or source-patch mapping. Git identity was not used as family evidence; no person, model, robot, or co-author attribution is inferred.

## Frozen static import closure and minimum dependencies

The adapter's internal imports resolve within the restored module. Other frozen imports resolve on current main except for these changed shared files:

- `open-sse/utils/error.js`: frozen blob `2d93579193e4246d7a0291adcd9ff4a8a203e2d3`; current-main blob `649b93280735bcbb12160571f6450594c49cec48`.
- `open-sse/handlers/ttsProviders/index.js`: frozen blob `923d4225075e265072f5b2d2857bdf0b654679a0`; current-main blob `39df54ea5d128189f29b71371d915cfb495aa52f`.

The focused test also imports shared `open-sse/handlers/ttsProviders/genericFormats.js`, `open-sse/handlers/ttsCore.js`, `open-sse/providers/registry/huggingface.js`, and `src/shared/utils/typeChecks.js`. Those blobs match the frozen tree on current main. These imports and the two changed files are explicit shared foundation dependencies; no shared branch or duplicate was copied. The frozen static closure is therefore incomplete against current main, and the candidate is not qualified until those exact dependency differences and the focused test are independently resolved.

## Focused test status

- Static scan of the frozen test source: 33 test/it call sites and 120 `expect` call sites. Parameterized/runtime cases are not counted as executed tests by this source scan.
- Execution: **not executed**. The frozen test imports the shared TTS provider index whose current-main blob differs from frozen, and the adapter imports the changed shared error module. Running it against this mixed foundation would not qualify the frozen slice. No assertion, pass, fail, or empty-collection result is claimed.
- The frozen source report records a prior run of 67 tests; that is source-side historical evidence, not a run performed for this candidate.

## Remaining gaps

1. Resolve the two changed shared foundation imports and review the other named shared wiring dependencies without broadening this slice or copying duplicate branches.
2. Re-run the explicit focused test with the repository's specified Vitest config, two workers, and test-f guard only after the exact closure is available and the dependency graph is intact.
3. Resolve author family from private native-launch and source-patch evidence if available; otherwise retain unresolved provenance.
4. Obtain the required independent review and scoped checks before any qualification decision.

No registry/catalog/model/dashboard/storybook advertisement, registration, live-provider check, push, PR, or merge was performed.
