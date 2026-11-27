# OmniRoute #20103 — ElevenLabs Scribe STT scope (read-only)

Unit: `omni-20103-elevenlabs-scribe-scope`. Read-only source comparison. No product, test, CI, package or lockfile edits. No audio upload, key test, provider call or media source edit. Only this report changed.

This is not the private ElevenLabs MUSIC staging unit `unit2227b3d3b928ff64bc849235e0bea7ae8c246c1e`, which is a different capability and was not compared here. The auth integration `34171a4e7791a17fa442d0867aac4fe0e66adbf2` is not present in this clone (`upload-pack: not our ref`), so it was not inspected and remains unpublished and unqualified.

## Pins

| Side | Pin | Evidence |
|---|---|---|
| Upstream, live | cheaper-inference/OmniRoute #20103, open, head `3a17f7e908308a217887a7617c2c793b95ea83c0`, head ref `pr/feat/or9r-bundle-providers`, base `c71f0065a7efe9230ec23b96a12253b050c4d7ad`, updated 2026-11-27T17:08:15Z, 46 files, +1918/-164 | Public REST PR object and public `.diff`, fetched without a token into a private `/var/tmp` scratch directory. Not committed. |
| Upstream, recorded | head `f86e7cab9978aacc4f33005534a43b5509798c8f` | [open-prs-nov25-24.md](open-prs-nov25-24.md) row 955; [open-prs-nov25-24-port-3.md](open-prs-nov25-24-port-3.md) member table. |
| Upstream, census | head `3a17f7e90830`, "changed head", split into per-provider slices | [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) rank 3 and work order 3. |
| Local | `003cd48cf3e36905aa1a7f3e7d3db34e3fda2735`, branch `orq/tp5znk/omni-20103-elevenlabs-scribe-scope-a1`, clean tracked tree | `git status`. Untracked `.omc/` is not part of this unit. |

The live head matches the census head, so the census is current for this pin. The pin is not a merge or ready state.

## Prior recorded disposition, and what changed

- At the recorded head, the Scribe member was **not applicable**: "new upstream feature", with the ElevenLabs registry serving TTS only and `open-sse/config/audioRegistry.ts` absent. That record is still true for this local tree.
- At head `3a17f7e`, upstream does add the feature. Changed source, all upstream-only paths:
  - `open-sse/config/audioRegistry.ts`: new `elevenlabs` entry. `baseUrl` `https://api.elevenlabs.io/v1/speech-to-text`, `authHeader` `xi-api-key`, `format` `elevenlabs-stt`, models `scribe_v1` and `scribe_v2`, and `yieldToBareIds: true`. `parseAudioModel` now checks `yieldToBareIds` in its prefix phases, so kie keeps its bare id `elevenlabs/speech-to-text`.
  - `open-sse/handlers/audioTranscription.ts`: `handleElevenLabsTranscription` posts multipart with `model_id`, optional `language_code` from `language`, and `xi-api-key`. It returns `{ text }` or relays the upstream error.
  - `tests/unit/elevenlabs-scribe-transcription.test.ts` (mocked `fetch`), `changelog.d/features/20103-elevenlabs-scribe-stt.md`, and docs edits in `docs/openapi.yaml`, `docs/reference/API_REFERENCE.md`, `docs/reference/ENVIRONMENT.md`.
- Delta: the recorded "not applicable" is superseded for upstream by a demonstrated head delta. Local status is below.

Upstream file list (46 entries) was checked for ElevenLabs, Scribe, `xi-api-key`, `model_id` and `yieldToBareIds` by line search. Hits are only in the registry, audio handler, the `parseAudioModel` change, the test, the changelog, and the docs. No ElevenLabs entry is in `src/lib/providers/validation.ts` or any other key-validation path.

## Local STT pipeline, traced

- Provider registry: [elevenlabs.js](../../../open-sse/providers/registry/elevenlabs.js) declares `serviceKinds: ["tts"]` and `ttsConfig` only. There is no `sttConfig`.
- Route: [stt.js](../../../src/sse/handlers/stt.js). `CREDENTIALED_PROVIDERS` (about L49–54) is built from providers with `serviceKinds` containing `stt`, so `elevenlabs` is not in it. `handleSingleModelStt` (about L101–103) resolves `getModelInfo(modelStr)` and returns 400 if no provider. For `elevenlabs`, `handleSttCore` gets `sttConfig: undefined` and returns 400 "does not support STT" ([sttCore.js](../../../open-sse/handlers/sttCore.js), `handleSttCore` at L462). The no-auth branch in `stt.js` is also reachable. Which of these answers first was not run, so the exact 400 text is traced, not observed.
- Multipart shape, if an `sttConfig` were added: `transcribeOpenAICompatible` (about L354) sends `model`, not `model_id`. It forwards other fields as-is, so `language` would not be mapped to `language_code`. `transcribeNativeSpeech` also sends `model`. Neither matches Scribe's `model_id` field. Upstream's `elevenlabs-stt` branch is a new format branch in `handleSttCore`, not an existing one.
- Response: `transcriptionResponse` normalizes `text`. Scribe returns `text` at top level, so `{ text }` mapping would be compatible. Not verified against live output, and no probe was made.
- Auth: `buildAuthHeaders(cfg, token)` reads `authHeader`. The TTS entry already uses `xi-api-key`, so the header name is already present in the local registry for TTS.
- Kie staged module: [native-kie-tts-stt/config.js](../../../open-sse/services/providerParity/native-kie-tts-stt/config.js) L42 lists `elevenlabs/speech-to-text` as a kie STT model, and [registration.json](../../../open-sse/services/providerParity/native-kie-tts-stt/registration.json) has `status: staged-unregistered`. Kie STT is not registered, so there is no live collision today. If native ElevenLabs STT is registered, the bare-id yield in upstream's `yieldToBareIds` would have to be reproduced or the kie id must stay unregistered. Tests: [native-kie-tts-stt.test.js](../../../tests/unit/native-kie-tts-stt.test.js) L33 names the same id.

## Status table

| Item | Status | Evidence |
|---|---|---|
| ElevenLabs TTS auth header `xi-api-key` and base URL | **already present** | [elevenlabs.js](../../../open-sse/providers/registry/elevenlabs.js) `ttsConfig`. |
| Generic multipart forward and upstream error relay for OpenAI-shaped STT | **already present** | [sttCore.js](../../../open-sse/handlers/sttCore.js) `transcribeOpenAICompatible`, `transcriptionResponse`. |
| Native ElevenLabs Scribe STT (`scribe_v1`, `scribe_v2`) | **verified gap** | No `sttConfig` in the registry, no `elevenlabs-stt` branch in `handleSttCore`, and the upstream head adds it. |
| `model_id` and `language_code` wire fields | **verified gap** | Local multipart uses `model`. Upstream sends `model_id` and maps `language` to `language_code`. |
| Upstream `parseAudioModel` `yieldToBareIds` rule | **unresolved** | Upstream's parse lives in `open-sse/config/audioRegistry.ts`, which is absent locally. Local model parse is `getModelInfo`, not traced to its end. |
| Kie `elevenlabs/speech-to-text` collision | **unresolved** (no live collision) | Kie STT is staged and unregistered. A registration decision must handle the bare id. |
| Overlap with local open PR #2633 (media/Gemini abort path) | **partially verified** | The 135-file list from commit `11de5827d1ebc79b31707da39df86e3294d86480` is a merge diff against its first parent, not the PR head. Its intersection with the 46 upstream paths is empty. Full PR-head overlap was not fetched. |
| Overlap with auth2034 key or probe | **already present / no overlap for this member** | Upstream adds no ElevenLabs key validation or probe. The only probe in #20103 is Moonshot's region probe, owned by the sibling lane below. No ElevenLabs validation exists in `src/lib/providers` locally. |
| Auth integration `34171a4e7791a17fa442d0867aac4fe0e66adbf2` | **unresolved** | Not present in this clone. Not inspected. |
| Sibling #20103 slices | **claimed by other lanes** | Local worktrees exist for `orq/tp5znk/omni-20103-bedrock-iam-scope-a1`, `…-moonshot-probe-scope-a1` and `…-vertex-embeddings-scope-a1` (`git worktree list`). None is this lane. Their ownership was not checked beyond the branch names. |
| Azure member (#20103 earlier "ported in this change") | **not re-verified here** | Recorded in [open-prs-nov25-24-port-3.md](open-prs-nov25-24-port-3.md). Its test file [azure-endpoint-required-omni-20103.test.js](../../../tests/unit/azure-endpoint-required-omni-20103.test.js) exists locally. The head moved, so this report does not re-prove that member. |

Claimed and staged overlap, recorded instead of implemented: none of the four #20103 slices is claimed for ElevenLabs STT. The kie STT staged module (`native-kie-tts-stt`) claims the bare `elevenlabs/speech-to-text` id and must be reconciled before any native registration.

## Proposed future offline fixtures (not created)

Only for the verified gap. Activation requires an explicit maintainer claim, a decision on whether `elevenlabs` gets `sttConfig` (and `serviceKinds` `stt`), and a decision on the bare-id rule against kie. Security and credential prerequisites: tests use mocked `fetch` only, a fake key, and a loopback-only network preload. No real key or provider call.

- `tests/unit/elevenlabs-scribe-stt-registry.test.js`: `elevenlabs` exposes `sttConfig` with `scribe_v1` and `scribe_v2`, and the kie bare id still resolves to kie.
- `tests/unit/elevenlabs-scribe-stt-multipart.test.js`: captured multipart has `model_id`, `language_code` only when `language` is given, and `xi-api-key`.
- `tests/unit/elevenlabs-scribe-stt-errors.test.js`: upstream 422 is relayed with its status, and a missing key returns 401 before any fetch.

## Limits

- No product, test or CI run was made for this unit. The traces above are from reading source, not execution.
- The pinned upstream diff was read as text. No upstream script was executed and no upstream code was run.
- Scribe's live response and error shapes were not probed.
- No global parity claim and no completed-port claim.
