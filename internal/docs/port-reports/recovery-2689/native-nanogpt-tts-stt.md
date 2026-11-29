# #2689 NanoGPT TTS/STT recovery preparation

Status: prepared source candidate only. This is not READY, merge, registration, or live-parity evidence.

## Scope and disposition

Source range: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` through frozen `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`. Current main used for preparation: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`.

The frozen recovery inventory (`internal/docs/port-reports/2689-frozen-recovery-inventory.json`) marks all ten assigned files `slice-NANOGPT_TTS_STT`, with each current-main blob `ABSENT`. The exhaustive map in `2689-frozen-recovery-plan.md` lists the same ten paths under that slice; none appears in its claimed section. No duplicate implementation was found in current main. This preparation restores only those ten frozen blobs.

## Candidate

- Local branch: `auth/recovery-2689-nanogpt-tts-stt-prep1`
- Base: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`
- Candidate commit/head: `3799fa4bdb1d331253077570b1e399d6dfde1ee0`
- Candidate tree: `0b5cb624699ee983da6103d7f07dd67b9da53972`
- Whole binary diff SHA-256: `993270cbf8aa7d5839a96d3fb481acac01e04be3baa4a5c0c7b03f15e26d558e`
- Exact path union: eight module files, the assigned unit test, and the frozen source report (10 files total; 1,950 inserted lines).

| Path | Frozen blob | Candidate blob |
| --- | --- | --- |
| `internal/docs/port-reports/native-nanogpt-tts-stt.md` | `2c3468b530b394758c2cc7f89c84473688e00c2f` | `2c3468b530b394758c2cc7f89c84473688e00c2f` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/config.js` | `2a63aabb03c8c916cb18a8977d765e32792a4872` | `2a63aabb03c8c916cb18a8977d765e32792a4872` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/http.js` | `bab2dff08b4f47262f061f81dbe8210f394116b9` | `bab2dff08b4f47262f061f81dbe8210f394116b9` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/index.js` | `aa7e8299f5c893622bb7bcd61976a5f0527d8ba2` | `aa7e8299f5c893622bb7bcd61976a5f0527d8ba2` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/pcm.js` | `943418f0908b32e811f5520e5a15841f3bec2a94` | `943418f0908b32e811f5520e5a15841f3bec2a94` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/registration.json` | `ec2ae4929e930e26f128ef843e94e5519af20fd2` | `ec2ae4929e930e26f128ef843e94e5519af20fd2` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/stt.js` | `8a62b2ab6091fdcd24027adee9a7dd96a589d256` | `8a62b2ab6091fdcd24027adee9a7dd96a589d256` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/subtitles.js` | `1a60b3d5518374c26b69758defea94006f8ae05a` | `1a60b3d5518374c26b69758defea94006f8ae05a` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/tts.js` | `d0cddcfebb63c0f5053fe94b5fadd44329fe3985` | `d0cddcfebb63c0f5053fe94b5fadd44329fe3985` |
| `tests/unit/native-nanogpt-tts-stt.test.js` | `b050182a67d5a98662520c5806e09e9f308ecf84` | `b050182a67d5a98662520c5806e09e9f308ecf84` |

All candidate blobs equal their frozen source blobs. Source tests and assertions are preserved byte for byte. There are no edits to product integration, registration, catalogs, models, or shared files. The module remains unregistered as frozen.

## Source provenance

Frozen source commits for this union:

- `f7188bc8dd7d683cdacd89ef70344415c71dd1cc` — `feat(nanogpt): accept documented pcm, srt and vtt audio formats`
- `4c59a8ea8c36f3fea95643d1c467d9dbcace68de` — `port(omniroute): stage nanogpt native tts and stt adapters`

Attribution retained from the source patch: OmniRoute, native NanoGPT audio adapter files. Exact author-family mapping is unresolved (`authorSet: unresolved`): no private native-launch/usedFamily-to-source-patch mapping was available for this run. Git author identity was not used as family evidence. No human names or model identities are recorded here.

## Static import closure and dependencies

The frozen module imports shared files: `open-sse/utils/error.js`, `open-sse/config/runtimeConfig.js`, `open-sse/handlers/mediaAccounting.js`, `open-sse/handlers/codexSttAudio.js`, `open-sse/utils/proxyFetch.js`, `open-sse/services/oauthCredentialManager.js`, and `src/shared/utils/typeChecks.js`.

All imported helper names are present on current main. Six shared files match their frozen blobs. `open-sse/utils/error.js` differs: current main removed the frozen Codex billing-quota envelope retention hunk in `parseUpstreamError`. The adapter's imported exports still exist, and this hunk is outside the adapter's direct call path; nevertheless this is an exact changed shared frozen dependency requiring foundation review/reconciliation before closure can be considered resolved. No shared file was copied or modified, and no stub was introduced.

Minimum dependency to resolve: review the `open-sse/utils/error.js` delta against the frozen source and determine whether it affects these adapters' error semantics. Any repair belongs to its separately owned foundation lane, not this candidate.

## Focused test status

Not executed. The test dependency graph is absent from this worktree; no install or repair was attempted. Static inspection found 33 test declaration expressions in the assigned file; parameterized runtime case count was not computed. Executed test count: zero. No empty-collection or passing-test claim is made. Any earlier evidence text in the frozen source report describes its original run and does not verify this recovered candidate.

## Evidence and remaining work

Private artifacts are under `~/checkpoint-evidence/ownrun/recovery-2689-nanogpt-tts-stt/`: full binary diff, exact filepath union, per-file frozen/candidate blob table, base/head/tree IDs, and SHA-256 manifest. No provider credentials or execution identities are in tracked files.

Before qualification, resolve the shared `open-sse/utils/error.js` foundation dependency, provide an intact dependency graph and run the explicit focused test with the required isolated environment, then obtain the required independent review. This report records preparation only; it makes no READY or live-parity claim.
