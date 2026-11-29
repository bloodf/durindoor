# #2689 Soniox TTS/STT source-preserving preparation

Status: local preparation only. This report does not mark the slice READY, qualified, registered, merged, or in live parity.

## Scope and disposition

Frozen source range: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` to `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`. The current-main snapshot used was `origin/main` at `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`.

The inventory assigns the following eight paths to `slice-SONIOX_TTS_STT`; all eight are absent on that current-main snapshot. The frozen recovery plan's verified open-claim list has no Soniox path overlap. The inventory reports no duplicate open-candidate ownership. Thus this is an unshipped slice, with no observed claim elsewhere in the reviewed inventory/claim map.

Exact path union (8):

- `internal/docs/port-reports/native-soniox-tts-stt.md`
- `open-sse/services/providerParity/native-soniox-tts-stt/config.js`
- `open-sse/services/providerParity/native-soniox-tts-stt/http.js`
- `open-sse/services/providerParity/native-soniox-tts-stt/index.js`
- `open-sse/services/providerParity/native-soniox-tts-stt/registration.json`
- `open-sse/services/providerParity/native-soniox-tts-stt/stt.js`
- `open-sse/services/providerParity/native-soniox-tts-stt/tts.js`
- `tests/unit/native-soniox-tts-stt.test.js`

The candidate restores only those frozen blobs. There are no source, test, or assertion edits, and no files from other groups or newer refs. The staged module remains unregistered; no product integration was made.

## Source and candidate evidence

Source commits listed by the frozen inventory: `94f2cbc6387b96eb6d1bd60d1603d77107a7085e`, `41a43cd8965e2bf3a5ac6f83529b551f2f390537`.

Source attribution from their commit bodies and file headers: OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT); source files `open-sse/config/audioRegistry.ts`, `open-sse/handlers/audioSpeech.ts`, `open-sse/handlers/audioTranscription.ts`, `open-sse/utils/audioMultipart.ts`, `src/shared/constants/providers/audio.ts`, and `src/lib/providers/validation/audioMiscProviders.ts`. This identifies upstream project/files only; no new authorship is asserted.

Candidate branch: `auth/recovery-2689-soniox-tts-stt-20261128`

- Base: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`
- Head: `7af8734e52eb462f8042dd3df4e46053337190f9`
- Tree: `d1f11ce09ea52ba29f6a01b4747f901c6f6a1e5f`
- Whole binary diff: `~/checkpoint-evidence/ownrun/recovery-2689-soniox-tts-stt/candidate.patch`
- Binary diff SHA-256: `b352a9fd404dc467cbe8c9fb23328dcd59275cbc57c98078aa2c7b334b0c9705`
- Candidate commit: `port(omniroute): stage native Soniox TTS and async STT`; body retains the OmniRoute MIT attribution and `Refs #2034`.

Every candidate file blob equals its frozen source blob:

| Path | Frozen source blob | Candidate blob |
|---|---|---|
| `internal/docs/port-reports/native-soniox-tts-stt.md` | `929f4bfdbc408887d44a648d9ad5d9c590bb7e2f` | `929f4bfdbc408887d44a648d9ad5d9c590bb7e2f` |
| `open-sse/services/providerParity/native-soniox-tts-stt/config.js` | `03618ba8f715ee2766b157489f22fc484092641e` | `03618ba8f715ee2766b157489f22fc484092641e` |
| `open-sse/services/providerParity/native-soniox-tts-stt/http.js` | `22a72ed3394c9fdc9d70d09da59c8848c3b56d49` | `22a72ed3394c9fdc9d70d09da59c8848c3b56d49` |
| `open-sse/services/providerParity/native-soniox-tts-stt/index.js` | `1a7b16b7eb1f905262256f05ac5d3fa6310b4629` | `1a7b16b7eb1f905262256f05ac5d3fa6310b4629` |
| `open-sse/services/providerParity/native-soniox-tts-stt/registration.json` | `72d21ba9d23fec26c56efa9a68cbee59ef263b1c` | `72d21ba9d23fec26c56efa9a68cbee59ef263b1c` |
| `open-sse/services/providerParity/native-soniox-tts-stt/stt.js` | `08f99942ef193534406519169d5610dc5b9c55d0` | `08f99942ef193534406519169d5610dc5b9c55d0` |
| `open-sse/services/providerParity/native-soniox-tts-stt/tts.js` | `f1a3a4d80d8db0d3351e15a9b6b5916bd754135e` | `f1a3a4d80d8db0d3351e15a9b6b5916bd754135e` |
| `tests/unit/native-soniox-tts-stt.test.js` | `ab9707d2d677e50e1134f3af108ad3c1f49c6470` | `ab9707d2d677e50e1134f3af108ad3c1f49c6470` |

The private provenance lookup found no native launch `usedFamily` joined to source-patch identity for this slice. `authorSet: unresolved`; Git identity/blame was not used as family evidence. No execution names are recorded here.

## Frozen static import closure

The adapter's internal imports resolve within its six-file module. Shared imports absent from or changed against the frozen source on current main create this exact minimum foundation set:

- `open-sse/utils/error.js` — changed blob (`2d93579193e4246d7a0291adcd9ff4a8a203e2d3` frozen; `649b93280735bcbb12160571f6450594c49cec48` current).
- `open-sse/providers/registry/index.js` — changed blob (`49de8328e2a144d5b2b1c6df196b36862a72ea44` frozen; `43c83fccb9a80ea5c50a30a47bbaaf8f8d570358` current), imported directly by the assigned test.
- `open-sse/handlers/ttsProviders/index.js` — changed blob (`923d4225075e265072f5b2d2857bdf0b654679a0` frozen; `39df54ea5d128189f29b71371d915cfb495aa52f` current), imported directly by the assigned test.
- `open-sse/handlers/sttCore.js` — changed blob (`28400eefb7522b16e5b05b4a2d4a366bbeaee0f6` frozen; `a33135cd963a5ec8e5efbf6ee3064b8dd8614495` current), imported directly by the assigned test.

These are named dependencies only, not copied into this slice. Other shared static imports checked (`runtimeConfig.js`, `mediaAccounting.js`, `proxyFetch.js`, `oauthCredentialManager.js`, `src/shared/utils/typeChecks.js`, `codexSttAudio.js`, and `imageProviders/_base.js`) have matching frozen/current blobs. Qualification remains blocked on resolving/reviewing the four named foundations and the resulting test closure. No stubs or duplicate shared branches were added.

## Focused test status

The assigned test file has 32 literal `it(...)` call sites across 6 `describe(...)` blocks by static source inspection. No assertions were executed in this preparation. The focused Vitest command was not run because the current checkout has no intact test dependency graph; no install or dependency repair was performed. Therefore there are no executed test counts, no pass claim, and no empty-collection result to report. Historical results mentioned in the frozen source report are not evidence for this current-main candidate.

No lint, build, browser, full-inventory, or live-provider checks were run.

## Required next work

Resolve the four named changed shared dependencies through their own ownership/scope; then rerun the explicit focused test with the prescribed isolated environment and worker settings, and obtain the required independent review. This preparation does not activate registration, catalog entries, routes, models, dashboard display, or public advertisement.
