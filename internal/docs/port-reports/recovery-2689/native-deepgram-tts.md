# #2689 native Deepgram TTS recovery preparation

Status: source-preserving local preparation only. This report does not claim READY, merge readiness, registration, or live parity.

## Frozen source and disposition

Historical source-preparation report, retained on the native branch; it is not part of frozen #2733 (`375c54797482bb8a6544adb8b048f803b4787a48`). The old `62d08b` source-base conflict was resolved in the exact frozen `8f4fc37` test row: blob `b33bedeef1a40eec36b4e24fa9a84163f5f59a56` expects `acceptedJob` for upstream 503. This is immutable source evidence, not a claim that a test was executed here.

- Frozen source base: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`
- Frozen source head: `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`
- Inventory/current-main checkpoint: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`, matched to `origin/main` during inspection.
- `internal/docs/port-reports/2689-frozen-recovery-plan.md` records 779 unique paths and lists this eight-path unit as `slice-DEEPGRAM_TTS`. Its exhaustive disposition identifies 31 paths as claimed; none of these eight is in that set. Enumerated open claims (#2722 and #2727) do not include these paths. #2719 and #2725 have zero frozen overlap. The inventory's Zai local candidate changes two other tests. No competing claim appears in the named inventory.
- All eight assigned paths are absent from current main. The current-main-to-frozen comparison records them as additions, with no newer current-main hunk to reconcile.

## Prepared candidate

A separate local worktree was based on the exact current main above. Candidate branch: `auth/recovery-2689-deepgram-tts-prep-20261128`. Source-preserving commit: `9b3d9b07375d093b960bb0510324811cb0ec59da` (tree `d98ca2f1e12849b04f38438aa072e84bd5a29cfc`). The commit contains only the six frozen provider files, their frozen unit test and frozen source report. It does not register the module or change product integration.

The complete candidate diff against base is 8 files, 1,184 insertions, 0 deletions. Binary full-index patch: `~/checkpoint-evidence/ownrun/recovery-2689-deepgram-tts.patch`, SHA-256 `7586ef11f60aee290e8d5f0a7e6cccefabe539551cfba0b2ef0dd543dd5dcb32`.

| Frozen path | Frozen blob | Candidate blob | Current-main disposition |
|---|---|---|---|
| `internal/docs/port-reports/native-deepgram-tts.md` | `abe3a01593f35d873014b4e44dc9a5c3a08f080d` | `abe3a01593f35d873014b4e44dc9a5c3a08f080d` | absent; restored exactly |
| `open-sse/services/providerParity/native-deepgram-tts/config.js` | `9623322089cb2407832f945e715ff3782490a5c3` | `9623322089cb2407832f945e715ff3782490a5c3` | absent; restored exactly |
| `open-sse/services/providerParity/native-deepgram-tts/discovery.js` | `17613a79395ae4fe839c1de436fd17f3f2c366b2` | `17613a79395ae4fe839c1de436fd17f3f2c366b2` | absent; restored exactly |
| `open-sse/services/providerParity/native-deepgram-tts/http.js` | `d8c6e57639441d22ffbf37942aebe0f60884e0d9` | `d8c6e57639441d22ffbf37942aebe0f60884e0d9` | absent; restored exactly |
| `open-sse/services/providerParity/native-deepgram-tts/index.js` | `241790838b2e3dc8c0090c0fbe875bedb1e77720` | `241790838b2e3dc8c0090c0fbe875bedb1e77720` | absent; restored exactly |
| `open-sse/services/providerParity/native-deepgram-tts/registration.json` | `187fcd7a8dbe4bd54df049ca94bc0932ee49db07` | `187fcd7a8dbe4bd54df049ca94bc0932ee49db07` | absent; retained as staged metadata, no activation |
| `open-sse/services/providerParity/native-deepgram-tts/tts.js` | `ebd1384b0caa3f45e37076380951d914a5a7e26b` | `ebd1384b0caa3f45e37076380951d914a5a7e26b` | absent; restored exactly |
| `tests/unit/native-deepgram-tts.test.js` | `b33bedeef1a40eec36b4e24fa9a84163f5f59a56` | `b33bedeef1a40eec36b4e24fa9a84163f5f59a56` | absent; restored exactly |

Exact assigned filepath union: the eight paths in this table. No assigned frozen path was omitted, modified, or replaced. Frozen source commits touching these paths: `61b2a634d6afca947948c12028d667506596484a` (`port(omniroute): stage deepgram native tts adapter`), `5ff1ff9ba4dcd6bc7f360757395fd057a8915477` (Deepgram/Fish 503 accounting), and `b19d3328cf450d5e6e465280781ae1ba1631b159` (legacy audio 503 assertions). Source attribution retained in headers: OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad`, MIT, `open-sse/config/audioRegistry.ts` and `open-sse/handlers/audioSpeech.ts`.

Private native-launch `usedFamily` evidence joined to source-patch identity was not available in inspected checkpoint records. Author set remains opaque/unresolved; Git identity was not used to infer authorship. Private execution names and join evidence are not reproduced here.

## Static import closure and gates

The provider module imports its assigned local modules and these shared current-main foundations: `src/shared/utils/typeChecks.js`, `open-sse/config/runtimeConfig.js`, `open-sse/handlers/codexSttAudio.js` (`readBounded`), `open-sse/handlers/mediaAccounting.js`, `open-sse/utils/error.js`, `open-sse/utils/proxyFetch.js`, and `open-sse/services/oauthCredentialManager.js`. The unit test additionally imports `open-sse/providers/registry/deepgram.js`, `open-sse/handlers/ttsProviders/index.js`, and Vitest (`vitest`). These are outside the assigned slice and remain named dependencies; no stubs, registry edits, imports, or duplicate shared branches were added.

The shared runtime imports are present in the candidate's current-main base. The test dependency graph is not intact for execution: neither root nor `tests/` has a Vitest executable installed. No dependency installation or repair was performed. `tests/unit/native-deepgram-tts.test.js` was not executed; passing count is not applicable and no empty-collection result is claimed. Test-`f` guard was not run. Static inspection confirms the test file is present byte-identically, including assertions and guards.

No lint, build, catalog, inventory, commitlint, or review gate was run. Candidate remains unqualified pending an intact Vitest graph, explicit focused test execution with the correct config and two workers, scoped gates, and outside-family review after provenance resolution.
