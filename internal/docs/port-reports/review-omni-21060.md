# Review: OmniRoute PR 21060 (MiniMax China ASR)

Status: complete for every commit the upstream PR lists. The ledger row is not reconciled here; the parity refresh file is unchanged.

- Upstream PR: [cheaper-inference/OmniRoute#21060](https://github.com/cheaper-inference/OmniRoute/pull/21060), "feat(stt): support MiniMax China ASR on /v1/audio/transcriptions"
- Ledger row: H0549 (table `parity-scope-069`), reading "No row-level implementation verdict located; review required"
- Prior note cited by the row: [1073-nov25-port-amprs-d.md:12](1073-nov25-port-amprs-d.md) (row 36), which pins head `5136ee2996cd0d2265b7a80eb9369351dd19a39d` and records "Already present" for the registry and adapter parts only. It also marks WebM conversion as outside scope. This review does not accept that scope limit; see the verdict below.

## Upstream state at the freeze

Read with `gh api` (read-only) on 2026-12-06.

- State: closed and merged on 2026-11-25T17:04:18Z. Last update 2026-11-25T17:04:28Z, before the 2026-11-27 intake freeze, so the PR did not change after the freeze and the frozen state is its head.
- Base: `e6476f01a9fd0a76df12326cc742aeef00ffa63a`
- Head (branch `feat/minimax-cn-asr`): `26b01b661b0e035ea74570532ecd54b6db87822a`
- Merge commit on upstream main: `f4ac0a538509ad37ef368e3433640cc87d9bed70` (parents `c162a0cf6f5aea29847c74331653c20700795e6a`, `26b01b661b0e035ea74570532ecd54b6db87822a`)
- The prior note's pin `5136ee2996cd0d2265b7a80eb9369351dd19a39d` is the fourth of the eight PR commits (a merge), not the head.

Each commit was read at its exact SHA from `repos/cheaper-inference/OmniRoute/commits/<sha>` (diff media type). Line counts of the diffs read: 212, 7, 173, 58, 13, 279 lines, plus the two large merge diffs (213,589 and 7,195 lines), which were searched for STT paths rather than read line by line.

## Per-commit dispositions

| # | Commit | Subject | Disposition |
|---|---|---|---|
| 1 | `a22519dded0b76dd216dcd0e06e283e46201904f` | feat(stt): route MiniMax China ASR through audio transcriptions | needs implementation |
| 2 | `8bff71977d48161568293ad2fb222ae79a2fad11` | docs(changelog): record mainland MiniMax transcription support | missing |
| 3 | `30cfc17c0bf830286a446f79990702677184db1e` | fix(stt): preserve bridge priority and report WebM conversion failures accurately | needs implementation |
| 4 | `5136ee2996cd0d2265b7a80eb9369351dd19a39d` | Merge remote-tracking branch 'origin/release/v3.8.55' into HEAD | already present (nothing of this row to port) |
| 5 | `5af0932c27da78ff04c8f573574ea44a6c93b6bd` | refactor(audio): split the MiniMax transcription handler under the complexity cap | needs implementation |
| 6 | `122681473819ea6f68596819c58ceddb3b2bdf42` | Merge remote-tracking branch 'origin/release/v3.8.55' into HEAD | already present (nothing of this row to port) |
| 7 | `40ab1917c308779f9d10e47fcc14de8240593161` | build(docker): install the optional ffmpeg with apk on the Wolfi runner base | deliberate divergence |
| 8 | `26b01b661b0e035ea74570532ecd54b6db87822a` | Merge remote-tracking branch 'origin/release/v3.8.55' into HEAD | already present (nothing of this row to port) |
| - | `f4ac0a538509ad37ef368e3433640cc87d9bed70` | upstream merge commit of the PR (second parent is commit 8) | unreviewed: only its metadata was read, not its diff. Its PR content is commit 8's head, covered above |

Dispositions 4, 6 and 8 are merges of the upstream release branch. The four labels do not include "not applicable", so these use "already present (nothing of this row to port)". Those merges contain no hunk that touches MiniMax, STT or ffmpeg. Their audio-related hunks (for example `tests/unit/guardrails/audioBridge.test.ts` and `renderhourSpeech.ts` in commit 4) belong to other rows.

### Commit 1: `a22519dd` (needs implementation)

Present locally:
- MiniMax China ASR registry entry with `asr-1.0` as kind `stt` at [minimax-cn.js:101](../../../open-sse/providers/registry/minimax-cn.js), `serviceKinds` including `stt` at [minimax-cn.js:106](../../../open-sse/providers/registry/minimax-cn.js), and `sttConfig` at `https://api.minimax.cn/v1/speech_to_text` with bearer auth at [minimax-cn.js:108](../../../open-sse/providers/registry/minimax-cn.js).
- Dispatch by format `minimax-stt` at [sttCore.js:600-601](../../../open-sse/handlers/sttCore.js). The STT route parses `minimax-cn/asr-1.0` through `getModelInfo` at [stt.js:124-126](../../../src/sse/handlers/stt.js).
- Language moved from multipart to header at [sttCore.js:398-401](../../../open-sse/handlers/sttCore.js). Existing test: [native-speech-adapters.test.js:76-95](../../../tests/unit/native-speech-adapters.test.js), which covers the `minimax` (international) host only.
- Upstream's `minimax-media-servicekinds` expectation (China STT derived from the registry) matches [minimax-cn.js:106](../../../open-sse/providers/registry/minimax-cn.js).

Missing locally:
- No WebM-to-WAV conversion. `transcribeNativeSpeech` forwards the upload unchanged at [sttCore.js:390-411](../../../open-sse/handlers/sttCore.js). The `.webm` MIME mapping at [sttCore.js:55](../../../open-sse/handlers/sttCore.js) does not convert anything.
- No 50 MB handler cap. The route caps every STT upload at 25 MiB at [stt.js:62-72](../../../src/sse/handlers/stt.js).
- No language validation before upload. Upstream rejects a malformed language with 400 before any upload. Locally the value is trimmed and set as a header at [sttCore.js:399-401](../../../open-sse/handlers/sttCore.js) with no check. The test at [native-speech-adapters.test.js:76-95](../../../tests/unit/native-speech-adapters.test.js) only sends `en`.
- No separate handler module. `open-sse/handlers/minimaxTranscription.*` does not exist (`ls` of `open-sse/handlers` shows no `minimax` file).

What the implementation unit must build: a MiniMax-only pre-upload step that converts WebM to 16 kHz mono WAV, capped at 500 seconds and 50 MB, and validates `language` before any upload. The conversion can reuse the Gemini Live converter at [convert.js:238](../../../open-sse/services/providerParity/native-google-stt/convert.js) through the `convertAudio` hook at [request.js:132-136](../../../open-sse/services/providerParity/native-google-stt/request.js). It must not reuse the Gemini-specific ffmpeg message at [convert.js:50-52](../../../open-sse/services/providerParity/native-google-stt/convert.js).

### Commit 2: `8bff7197` (missing)

The upstream change adds a changelog fragment under `changelog.d/features/`. Locally there is no `changelog.d/` directory, and [CHANGELOG.md](../../../CHANGELOG.md) has no MiniMax ASR entry (`grep` for `21060`, `minimax` ASR and `speech_to_text` found nothing). The implementation unit must add the user-facing entry in `CHANGELOG.md`, not a fragment file.

### Commit 3: `30cfc17c` (needs implementation)

Two parts:

- WebM error reporting (needs implementation). Upstream maps conversion errors to status-specific messages without leaking decoder output and distinguishes a missing ffmpeg (`FfmpegNotFoundError`). Locally there is no MiniMax path to map errors on, and the Gemini converter's ffmpeg message at [convert.js:50-52](../../../open-sse/services/providerParity/native-google-stt/convert.js) names Gemini.
- Bridge priority (deliberate divergence, to be confirmed). Upstream reorders `AUDIO_TRANSCRIPTION_PROVIDERS` so the audio bridge auto-picks existing providers first. Locally neither `AUDIO_TRANSCRIPTION_PROVIDERS` nor `selectAudioBridgeModel` exists under `src/` or `open-sse/`, so there is no ordering to port. The bridge exists in upstream only through the release-branch merges (commit 4). No local record of this choice was found, so the divergence is inferred, not documented.

### Commit 5: `5af0932c` (needs implementation)

Splits the new MiniMax handler into helpers (`buildMiniMaxTranscriptionBody`, `buildMiniMaxTranscriptionHeaders`). Locally there is no handler to split. The implementation unit should build the handler in this shape if it creates one, to keep it under the complexity cap.

### Commit 7: `40ab1917` (deliberate divergence)

Upstream gates the ffmpeg install behind the build argument `OMNIROUTE_INSTALL_FFMPEG=0` and switches to `apk`. Locally the runtime stage installs ffmpeg unconditionally at [Dockerfile:86-89](../../../Dockerfile). The comment at [Dockerfile:86-87](../../../Dockerfile) records that ffmpeg is always present for Codex speech-to-text, which is a reason independent of MiniMax. The opt-in argument does not exist anywhere in the local tree (`grep` found no `OMNIROUTE_INSTALL_FFMPEG`). The `apk` package manager matches the local Alpine base. The divergence is the always-on install, not the mechanism.

## Verdict for the ledger row

Partly present, partly missing. The registry entry, the `asr-1.0` model, the `/v1/audio/transcriptions` route, the language header and the Dockerfile ffmpeg install are present. These are missing or unverified: WebM-to-WAV conversion, the WebM error mapping, the 500-second WebM limit, language validation before upload, and the 50 MB MiniMax cap (the local cap is 25 MiB for all STT). The prior note's "not applicable" for WebM conversion is not supported by the upstream PR's own content, which the ledger row covers. Reconciling the row (changing its verdict) is a separate decision and is not done here.

## Concerns

- The four-label disposition set has no "not applicable" for release-branch merges. Commits 4, 6 and 8 are labelled "already present (nothing of this row to port)" to fit the set.
- The bridge-priority reorder is treated as a divergence without a recorded local decision.
- Commit f4ac0a53 was not diffed.
