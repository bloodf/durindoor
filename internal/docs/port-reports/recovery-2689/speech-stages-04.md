# #2689 speech stages 04 assembly record

Status: mechanically assembled private candidate only. Not READY, qualified, registered, integrated, merged, pushed, or submitted for review.

## Native and prerequisite bases

- Native worktree branch: `orq/tp47m5/assemble-2689-speech-stages-04-a1`.
- Native HEAD before this report: `fa903b201a1bb21b94fc3f07a3c069e661428a43`.
- Candidate A branch: `auth/2034-media-test-data-isolation`.
- A base: captured `origin/main` `795f37e414a149fae28531bc486e1918eda96320`.
- A HEAD: `0ada8bccba30a5e0211ce7b9c08afb09863abe71`; tree `2a160f786f69cb223ee1a48bfb8cd2c08b0e0db3`.
- A binary diff SHA-256 (captured main..A): `2964aa5f120385d197d2de3dcd4860d4d52bb41b06a073118368404ed3cc2228`.
- A contains only the two setup-only test-storage hunks from source `991f14a90adbb97b16df9a965d0f89514b29b0bf`; the two paths and byte-for-byte 67-line comparison are recorded in `media-data-isolation-tts-stack.md`. A is a prerequisite artifact, not assumed qualified or merged.
- The captured main base is an ancestor of A; no fallback base was used.

## Candidate

- Private worktree: `/var/tmp/owncandidate-2689-speech-stages-04`.
- Branch: `auth/recovery-2689-speech-stages-04`, created directly from A.
- Base: `0ada8bccba30a5e0211ce7b9c08afb09863abe71`.
- HEAD: `1e2ac0bd813248a20f7c47ae5655eeea2962a9e5`.
- Tree: `934b6f3b027ae825cd32ee7340a826fcd4772214`.
- Binary diff SHA-256 (A..HEAD): `90201fcb5f66a5be7d47dd7b6b15fd8ba234af3f762b5e7b8c6c9101adfb8e35`.

## Pick mapping and source fidelity

The exact source commits were picked in the requested order. Stable patch IDs match each original commit. Each gated correction's complete binary tree patch, including every path and line, was compared with its picked commit and matched byte-for-byte.

| Order | Source commit | Candidate commit | Stable patch ID |
| --- | --- | --- | --- |
| Soniox stage | `7af8734e52eb462f8042dd3df4e46053337190f9` | `4e255578d293c3884bb145efa26b6df9c32dca5f` | `f99c86f0fcbcd5ed4850c02ca06c5cd7625b5b76` |
| NanoGPT stage | `3799fa4bdb1d331253077570b1e399d6dfde1ee0` | `d86e0b3b20edea5a093deb18a80bafa16f4e9942` | `f2441c74e9d83771b8a3df5c9118ffbe0335a8af` |
| Hyperbolic stage | `68cb5a218c15f96b7ceb842837b3a0632dc01d2a` | `9f8d1c5a3ff94599266e9380dd4c6c960c2ecbf6` | `fb8083372ebed5e36aeaeec41302f233047a6905` |
| Soniox transport fix | `b2e14f59c814acea0ed82135b325af46ec497bdc` | `993fbc41e85254a787cc4f424cdde3014e1e24a9` | `4bbd5cdd995d71d4a3a2dc4fcf68c6ed5dcb2542` |
| NanoGPT transport fix | `e65ded03c87cc2d19629d90c2a81ce9dfb8a2a2e` | `9d9f9df53c56f6b266389ffcc513cf21a3951b0d` | `696fb4f2c05ad1334c1595654150e2c9a6d6c451` |
| Hyperbolic transport fix | `9c1b4373082c50b0ce85962140a4e0be2e583d4b` | `1e2ac0bd813248a20f7c47ae5655eeea2962a9e5` | `ab224dfc747db089e27668283cfb979a7e05d430` |

All 22 non-transport-corrected provider module, original test, and source-report paths equal the frozen `8f4fc37ee778aeb99f59e450de5ff932e95dae1b` blobs. The three `http.js` files differ only by their exact assigned transport correction patches. The three original assigned test files remain byte-for-byte equal to the frozen blobs. The fixes add only their three dedicated replay tests and three associated reports; no test logic was authored or rewritten here.

The replay corrections prevent default billable sends from being replayed directly after uncertain proxy failures. Free uploads, status/result/discovery GETs, and injected transports retain their documented contracts. No additional conflict or resolution was needed.

## Final paths

```text
internal/docs/port-reports/2034-hyperbolic-tts-transport-replay.md
internal/docs/port-reports/2034-nanogpt-tts-stt-transport-replay.md
internal/docs/port-reports/2034-soniox-tts-stt-transport-replay.md
internal/docs/port-reports/native-hyperbolic-tts.md
internal/docs/port-reports/native-nanogpt-tts-stt.md
internal/docs/port-reports/native-soniox-tts-stt.md
open-sse/services/providerParity/native-hyperbolic-tts/config.js
open-sse/services/providerParity/native-hyperbolic-tts/http.js
open-sse/services/providerParity/native-hyperbolic-tts/index.js
open-sse/services/providerParity/native-hyperbolic-tts/registration.json
open-sse/services/providerParity/native-hyperbolic-tts/tts.js
open-sse/services/providerParity/native-nanogpt-tts-stt/config.js
open-sse/services/providerParity/native-nanogpt-tts-stt/http.js
open-sse/services/providerParity/native-nanogpt-tts-stt/index.js
open-sse/services/providerParity/native-nanogpt-tts-stt/pcm.js
open-sse/services/providerParity/native-nanogpt-tts-stt/registration.json
open-sse/services/providerParity/native-nanogpt-tts-stt/stt.js
open-sse/services/providerParity/native-nanogpt-tts-stt/subtitles.js
open-sse/services/providerParity/native-nanogpt-tts-stt/tts.js
open-sse/services/providerParity/native-soniox-tts-stt/config.js
open-sse/services/providerParity/native-soniox-tts-stt/http.js
open-sse/services/providerParity/native-soniox-tts-stt/index.js
open-sse/services/providerParity/native-soniox-tts-stt/registration.json
open-sse/services/providerParity/native-soniox-tts-stt/stt.js
open-sse/services/providerParity/native-soniox-tts-stt/tts.js
tests/unit/hyperbolic-tts-default-transport-replay-2034.test.js
tests/unit/nanogpt-tts-stt-default-transport-replay-2034.test.js
tests/unit/native-hyperbolic-tts.test.js
tests/unit/native-nanogpt-tts-stt.test.js
tests/unit/native-soniox-tts-stt.test.js
tests/unit/soniox-tts-stt-default-transport-replay-2034.test.js
```

## Closure and provenance

A local import-resolution pass examined 103 relative and `@/` static or literal-dynamic imports in changed JavaScript files; every target resolves in the assembled candidate tree, which combines the three restored slices with their A foundation. This is static path closure only, not a build or execution claim.

`authorSet: opaque` (derived only from the private source-provenance index; execution identity details omitted). No human-authorship claim is made. Provider/model identifiers retained in technical source remain source contract data.

## Unexecuted gates and disposition

No dependencies were installed. No tests, lint, typecheck, build, browser, e2e, Docker, or live-provider calls were run. Package gates and outside-family review remain the parent's separate work. This is not ready for PR, push, merge, or watch.
