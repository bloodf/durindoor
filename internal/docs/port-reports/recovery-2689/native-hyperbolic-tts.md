# #2689 Hyperbolic TTS recovery preparation

Preparation only. This report records an exact frozen source slice and a local candidate patch. It does not claim readiness, merge eligibility, registration, or live parity.

## Basis and disposition

- Frozen range: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` through `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`.
- Current main used for comparison and candidate base: `origin/main` at `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`.
- The frozen recovery inventory assigns all seven paths to `slice-HYPERBOLIC_TTS` and records their current-main blobs as absent. The recovery plan's open claims are #2722 and #2727; neither claims these paths. #2719 and #2725 have zero frozen-path overlap. No claim or duplicate landed implementation was found for this slice.
- Candidate branch: `auth/recovery-2689-hyperbolic-tts-20261128`, based directly on `origin/main`.
- Candidate commit: `68cb5a218c15f96b7ceb842837b3a0632dc01d2a` (`port(omniroute): stage native Hyperbolic TTS contracts`). Candidate tree: `c80bd4650e4ca933dd54bf9e4c1a39761fda1d1e`.
- Exact source commit listed in inventory: `6e00cda503a4456d509671fa3f673906653f3826`. Source attribution retained from file headers: OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad`, MIT; `audioSpeech.ts` / `handleHyperbolicSpeech` and `audioRegistry.ts` / `AUDIO_SPEECH_PROVIDERS.hyperbolic`.
- Author set: unresolved. No native-launch `usedFamily` evidence or source-patch identity mapping was available in the inspected private `ownrun` evidence. Git identity was not used as authorship evidence.

## Exact path union and blobs

All seven candidate blobs equal their frozen source blobs byte-for-byte. Current-main blobs were absent for each path.

| Path | Frozen and candidate blob |
| --- | --- |
| `internal/docs/port-reports/native-hyperbolic-tts.md` | `34a3c04aad7f69817d617b50235cf7a9b6a6eb46` |
| `open-sse/services/providerParity/native-hyperbolic-tts/config.js` | `7bff45faa372734b5759eda7c37ab2b6d20f5d79` |
| `open-sse/services/providerParity/native-hyperbolic-tts/http.js` | `113e48e2e7b27bf3c9ce7dd2b30d672053c99844` |
| `open-sse/services/providerParity/native-hyperbolic-tts/index.js` | `f92a63c8ed230be0bf0e9ad4ac464c9e1b3c632c` |
| `open-sse/services/providerParity/native-hyperbolic-tts/registration.json` | `87f53bea2a95557e233c801f7fb849acd15bd066` |
| `open-sse/services/providerParity/native-hyperbolic-tts/tts.js` | `f68e2dfcb793ba65093a8868f9316fda01ca0073` |
| `tests/unit/native-hyperbolic-tts.test.js` | `50bc66cfc92ec5d44f66c368ddd8614142c25edd` |

Whole binary diff: base `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`, head `68cb5a218c15f96b7ceb842837b3a0632dc01d2a`, tree `c80bd4650e4ca933dd54bf9e4c1a39761fda1d1e`; seven additions, 1,000 lines. The private evidence artifact is `~/checkpoint-evidence/ownrun/hyperbolic-tts.patch`, SHA-256 `66cdf4058a8fce3d07876423c897164c623ac640ca5f54f324fbf76c6b377210`. No source or test lines were removed or rewritten.

## Frozen static import closure and minimum foundations

The slice imports these shared paths outside its seven-file boundary. Four adapter dependencies differ from the frozen blobs on current main, and the test's provider index also differs. They are not copied into this candidate:

| Shared path | Frozen blob | Current-main blob | Why it is a dependency |
| --- | --- | --- | --- |
| `open-sse/utils/error.js` | `2d93579193e4246d7a0291adcd9ff4a8a203e2d3` | `e31a53e88e614b96251d11f330541e4c1feaae5b` | Error results, bounded response reads, rate-limit evidence |
| `open-sse/config/runtimeConfig.js` | `de1aece8a7cad6fe9df626edae67fcd49e1379f0` | `12992441a6959727775883154706c2436d49a378` | HTTP status constants |
| `open-sse/handlers/mediaAccounting.js` | `07200ba41212297171c91aea300622f3a0cefae3` | `529594a754fd7ea32d3db8df7fa6a10c6a7bd187` | Media accounting contract |
| `open-sse/utils/proxyFetch.js` | `e4673cb47a24e67d44f4d496b909542a795ceb98` | `be8b5baa5b346099a3ac3be8df33df82c742cdf7` | Egress-aware fetch |
| `open-sse/handlers/ttsProviders/index.js` | `923d4225075e265072f5b2d2857bdf0b654679a0` | `9854494d6a01a83f6d8330ed130330c5e13493b7` | Statically imported by the test for adapter registration-state assertions |

Other direct imports inspected and blob-identical between frozen source and current main: `open-sse/services/oauthCredentialManager.js`, `src/shared/utils/typeChecks.js`, `open-sse/handlers/codexSttAudio.js`, `open-sse/handlers/ttsProviders/genericFormats.js`, `open-sse/handlers/ttsCore.js`, and `open-sse/providers/registry/hyperbolic.js`. Required minimum foundation is resolution and compatibility review of the five differing shared paths above; no stubs or dummy imports were added.

## Focused test status

Not executed. No intact, compatible dependency graph was established, and no install or repair was performed. Executed focused tests: 0; there is no passing or failing collection count. Static scan finds 25 syntactic `it(...)` call sites in the frozen test file; parameterized expansion is not counted here. The frozen staging note reports 52 tests from its earlier environment, which is historical context and not verification of this candidate.

The candidate remains unqualified until the shared foundation is resolved, the focused test is run on that intact graph, and the required independent review is recorded.
