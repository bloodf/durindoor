# #2689 native Mistral STT source preparation

Prepared 2026-11-28 from frozen source `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`, within frozen range `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`..`8f4fc37ee778aeb99f59e450de5ff932e95dae1b`. This is local source preparation only. It makes no READY, merge, registration, activation, or live-parity claim.

## Main and claims

The frozen recovery plan records current main as `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`. The recovery inventory assigns this slice to `slice-MISTRAL_STT`; each of its seven assigned paths has `mainBlob: ABSENT` and a frozen blob. Exact tree checks against that main confirmed that all seven paths are absent. The plan's open claims are #2722 (five different paths), #2727 (26 different paths), #2719 (zero frozen-path overlap), and #2725 (zero frozen-path overlap). No duplicate ownership or already-landed copy was found for this slice.

## Candidate

Created local branch `auth/recovery-2689-mistral-stt-a1` from current `origin/main` at `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`. Candidate commit: `79031b556833730d5bcb2ae0f40a628624434aea` (`port(omniroute): stage native Mistral STT source`). Candidate tree: `70397747a1ffa368bc56f852e4ea3521d0075109`.

Only these seven assigned paths are in the candidate. Every candidate blob equals its frozen-source blob, so the module, tests, report, guards, assertions, and source attribution were restored byte-for-byte:

| Path | Frozen and candidate blob |
| --- | --- |
| `internal/docs/port-reports/native-mistral-stt.md` | `361e4aaaf14f4effecea6a38bfac7fcb6ffb3569` |
| `open-sse/services/providerParity/native-mistral-stt/config.js` | `80197b626fa1282dfad8e2010bb2eba425503567` |
| `open-sse/services/providerParity/native-mistral-stt/http.js` | `47df59132833579a683a6bd978bc239f8e03a4ad` |
| `open-sse/services/providerParity/native-mistral-stt/index.js` | `f7e472f32845093b2a5a4f18ee6cc20a0e9d0762` |
| `open-sse/services/providerParity/native-mistral-stt/registration.json` | `721ed3049679ac793ce349b9125b1ac0e5bc6382` |
| `open-sse/services/providerParity/native-mistral-stt/stt.js` | `dcf8620531c6a99d9b593680bbfd8acdc64c30e0` |
| `tests/unit/native-mistral-stt.test.js` | `b90d726b3a793f89e2f0bc8dd5e6d5e5335eb8f5` |

Exact path union: the seven paths in the table, no others. The complete binary diff from base to candidate is 70,879 bytes; SHA-256 `471508096d5775643144d5064ea9651e08970e2e04225f1387376119ad3480ff`. Private evidence (patch, patch checksum, and manifest with base/head/tree and per-file blobs) is in `~/checkpoint-evidence/ownrun/recovery-2689-native-mistral-stt/`.

Source commits: `868674fbb03b12b3b7d64e1fca9cf37ec94f0c0a` and `e18edc127ab184f872c9ee131ed370c30de39c40`. Attribution retained in the product commit body and source report: OmniRoute `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT). The frozen inventory marks the author set unresolved. No matching native launch `usedFamily` and source-patch mapping was present in the inspected private `ownrun` evidence; Git identity was not used as a substitute. `authorSet: unresolved`.

## Static import closure and qualification gap

The static relative-import closure from the adapter and focused test reaches 521 files in the frozen tree. Besides the seven candidate files, 21 paths in that closure are absent from or blob-different on current main. These shared foundations were not copied, stubbed, or edited:

- `open-sse/handlers/sttCore.js` — frozen `28400eefb7522b16e5b05b4a2d4a366bbeaee0f6`, main `a33135cd963a5ec8e5efbf6ee3064b8dd8614495`
- `open-sse/providers/registry/codex.js` — frozen `ca739932987b760ee698b367a98d230b6e06df7a`, main `878e4268f5894a15881b97f6eebe1c951c356d85`
- `open-sse/providers/registry/deapi.js` — frozen `0d064487cb4c448413bfb5039b96478db782ab5e`, absent on main
- `open-sse/providers/registry/deepinfra.js` — frozen `80105cb76412e06c91253077eb2f60f93b6413a8`, main `7eb794db346ade1aaaf3c97ff9e9e74f594146b1`
- `open-sse/providers/registry/fal-ai.js` — frozen `3bb55795741f3da29e69ef2b28523fe0dfd21b6d`, main `a18d7d05c122f12789a36f01bf2acd0b96bf7aba`
- `open-sse/providers/registry/haiper.js` — frozen `2da839fe22bec1211c1b03a9035a9de770cf00a0`, main `31482523c5d4bbc7adc1a2f2c28740f7c37eb090`
- `open-sse/providers/registry/index.js` — frozen `49de8328e2a144d5b2b1c6df196b36862a72ea44`, main `43c83fccb9a80ea5c50a30a47bbaaf8f8d570358`
- `open-sse/providers/registry/kie.js` — frozen `69f330ee7a785d99b1cd885606b5c67eab14538d`, main `5f8ff206ab2adc42bb92db68165d694bff19c9bc`
- `open-sse/providers/registry/leonardo.js` — frozen `8408015957e6ff7863739955ae48ebef81b42909`, main `84ca7783059e7d3f72cdbb376363e8e28521f3ba`
- `open-sse/providers/registry/novita.js` — frozen `7acb31a8f544a14b7b51d92cad042e7584dc15b6`, main `019b8991ab41ce58c12062609785e0eed8bc220c`
- `open-sse/providers/registry/runwayml.js` — frozen `846db007e2ef6b12e70efe29c718c91cab053fac`, main `4c86e5222ce5996c336b1d9ec8b9ad7d697c2726`
- `open-sse/providers/registry/segmind.js` — frozen `10539774094dbb6a3bdbd37e9267a202ea1c3a9a`, absent on main
- `open-sse/providers/registry/veoaifree-web.js` — frozen `36ff305774a30d5df31da7ae453faf616789c165`, main `ae7931c2ed2c32d30db0c1271b2100c29057d4c1`
- `open-sse/providers/registry/vertex.js` — frozen `9c26fa6261d2b196dd8c7e081c82a1905b852b57`, main `376ad0979707e8659b7a3200b6fad69e647693bf`
- `open-sse/services/providerParity/native-vertex-tts-stt/config.js` — frozen `c643fcc7782f0d8e086ddb7cd52cf12cea8f4b2d`, main `713944d36c4b36ef557f705a73bee0ae3a5f433b`
- `open-sse/services/refreshSerializer.js` — frozen `250e278b7a39c5253f8ffd411c22e52917517c22`, main `49652d4ee3af6d317cc46c116210be7590dbb090`
- `open-sse/services/tokenRefresh/providers.js` — frozen `1c44a560227ab504d7d744ac1dfc0d3a82042501`, main `a8a639ce4f5331b2b280ec10ac27f1591db9eda7`
- `open-sse/shared/codexQuotaWindow.js` — frozen `55e6ece84ad83b88d6453ef6f10aeab14f183456`, main `717630117ff06dffeaf3c7f3a1acda4268b3aa1f`
- `open-sse/utils/error.js` — frozen `2d93579193e4246d7a0291adcd9ff4a8a203e2d3`, main `649b93280735bcbb12160571f6450594c49cec48`
- `src/lib/oauth/kiroExternalIdp.js` — frozen `28cfff924ae34883a51ebf5e0668c99d37be315f`, main `0648f4ce02b7fc00f17d14fe8af2a70f0b462483`
- `src/lib/oauth/providerParity/codex/index.js` — frozen `7f02212bf1a7c2ce34701c7e6dcefa86b87b0fd1`, absent on main

These are named dependencies only; they are not included in the candidate. Candidate closure and focused qualification therefore remain unresolved. No registry or production imports were added; the staged module remains unregistered.

## Focused test status

`tests/unit/native-mistral-stt.test.js` was not executed: the frozen static import closure is not available unchanged on current main, so an intact borrowable graph was not established. This is **not executed**, not passed. Static source count: 23 test cases and 92 `expect(...)` call sites; executed counts: none. No installs, package-manager lint, broader suites, or live-provider checks were run.

## Native worktree report commit

This report is the only change on the native recovery worktree. Candidate source remains isolated on `auth/recovery-2689-mistral-stt-a1`. No source edits, dependency expansion, registration, product activation, or claim of readiness were made here.
