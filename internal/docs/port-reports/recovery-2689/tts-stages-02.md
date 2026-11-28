# Recovery #2689: three native TTS stages and transport corrections

Status: **NOT READY**. This is a mechanical private assembly record. No candidate behavior was authored here. Do not open a PR, push, merge, or treat this report as runtime or gate approval.

## Frozen revisions and verification identity

Historical private assembly record, retained on the native branch; it is not part of frozen #2733 (`375c54797482bb8a6544adb8b048f803b4787a48`). The listed `2034-*-transport-replay.md` files are historical candidate-tree paths and are absent from that frozen published tree; their names here record the assembled candidate contents, not published links or current gate evidence.

- Frozen base (`origin/main` at capture): `795f37e414a149fae28531bc486e1918eda96320`.
- Private candidate branch: `auth/recovery-2689-tts-stages-02`.
- Candidate head after assembly: `228c9e2741ed7ec33161fe56cc2cb1c9b0acc376`.
- Candidate tree: `76a3102cd08366f86134309d8b8e586fb53b8d84`.
- Full binary diff SHA-256, frozen base to candidate head: `d4dd50476ffa4f0f330746053fb69568bec9bd069f7f7cc91145b056fa4afd70`.
- Exact candidate path count: 29 additions; no modifications or deletions.

The native worktree started at `f85f2eb69360b18003fe8c2710d9beb758974820` on `orq/tp47m5/assemble-2689-native-tts-stages-02-a1`. It remained untouched until this report was added. The candidate is a separate `/var/tmp` worktree based directly on the frozen `origin/main`; no ancestry was merged.

## Source mapping

| Stage | Frozen source | Candidate commit | Proof |
| --- | --- | --- | --- |
| Deepgram | `9b3d9b07375d093b960bb0510324811cb0ec59da` | `ed5538fdc5036715076b048f6d0687c357815ea3` | Exact pure cherry-pick (`-x`); 8 paths. |
| HuggingFace | `d423ab84f73604d9ed13bbe2a67ff8d3bb377dce` | `1337445d854014b6b5954dc27ebed7acc6a192d0` | Exact pure cherry-pick (`-x`); 7 paths. |
| Fish Audio | `8f4fc37ee778aeb99f59e450de5ff932e95dae1b` | `4c61be55f7e5024b7a65892da05a892881485e72` | Exact copy of the eight assigned paths from the frozen merge tree. |

Fish Audio is this plan's original source lane. The earlier recovery report's conflict discussion reflected the old `62d08b` source-base comparison, where an older producer version had a weaker 503 assertion. The exact frozen test blob `d17fe63d8c99a79634b3d01078f80245f5b7774b` at `8f4fc37ee778aeb99f59e450de5ff932e95dae1b` asserts that billable unknown 503 work retains `acceptedJob`; the older producer commit `1892820` was not copied. This reconciles historical source-base drift and describes source assertions only, not a test run.

| Transport correction | Supplied gated source commit | Candidate commit | Stable patch ID |
| --- | --- | --- | --- |
| Deepgram | `a7620118b8763016be08ef9b279bbc6885ce9a49` | `2d9d75052f39ce596479e1b5997163a5610bbbc6` | `7495bc4a9148e5ce6eacefaf06ceb0c3b89aab56` |
| Fish Audio | `4af39a40bb68732762825f3f2fc86c0614883636` | `c244afe02d2223482b77e694a42f2da2829e9060` | `d6eb0ae7ea230f7e9f6be022bab5d3028dfe961d` |
| HuggingFace | `44a8d08d506bb0e8b349c30379773dc46731cb99` | `228c9e2741ed7ec33161fe56cc2cb1c9b0acc376` | `f5e0ee7ea230b2c498f153a1e132a8163f5ae288` |

Each supplied correction commit hash matched the requested gated source head. The stable patch IDs are identical before and after applying them. The corrections preserve free GET fallback and injected-fetch contracts, and keep unknown billable 503 work accounted for.

## Path and blob evidence

The candidate path set is exactly the following 29 files:

```text
internal/docs/port-reports/2034-deepgram-tts-transport-replay.md
internal/docs/port-reports/2034-fishaudio-tts-transport-replay.md
internal/docs/port-reports/2034-huggingface-tts-transport-replay.md
internal/docs/port-reports/native-deepgram-tts.md
internal/docs/port-reports/native-fishaudio-tts.md
internal/docs/port-reports/native-huggingface-tts.md
open-sse/services/providerParity/native-deepgram-tts/config.js
open-sse/services/providerParity/native-deepgram-tts/discovery.js
open-sse/services/providerParity/native-deepgram-tts/http.js
open-sse/services/providerParity/native-deepgram-tts/index.js
open-sse/services/providerParity/native-deepgram-tts/registration.json
open-sse/services/providerParity/native-deepgram-tts/tts.js
open-sse/services/providerParity/native-fishaudio-tts/config.js
open-sse/services/providerParity/native-fishaudio-tts/http.js
open-sse/services/providerParity/native-fishaudio-tts/index.js
open-sse/services/providerParity/native-fishaudio-tts/registration.json
open-sse/services/providerParity/native-fishaudio-tts/tts.js
open-sse/services/providerParity/native-fishaudio-tts/voices.js
open-sse/services/providerParity/native-huggingface-tts/config.js
open-sse/services/providerParity/native-huggingface-tts/http.js
open-sse/services/providerParity/native-huggingface-tts/index.js
open-sse/services/providerParity/native-huggingface-tts/registration.json
open-sse/services/providerParity/native-huggingface-tts/tts.js
tests/unit/deepgram-tts-default-transport-replay-2034.test.js
tests/unit/fishaudio-tts-default-transport-replay-2034.test.js
tests/unit/huggingface-tts-default-transport-replay-2034.test.js
tests/unit/native-deepgram-tts.test.js
tests/unit/native-fishaudio-tts.test.js
tests/unit/native-huggingface-tts.test.js
```

All frozen source module, registration, report, and original test blobs match their respective stage trees, except the three `http.js` blobs changed by the exact transport correction patches above. Each frozen stage test blob matched exactly. No assigned path existed on frozen `origin/main`, so no existing main module or test was overwritten.

Static source inspection found 97 relative imports in the added JavaScript files; all resolved to a file in the candidate tree or unchanged base. No unresolved relative imports, alias imports, or literal dynamic imports were found. The diff changes no registry index, translator index, provider registry, or import/activation wiring. This is a static lexical check, not runtime closure proof.

## Evidence scope, provenance, and limits

Historical source evidence comes from the frozen stage and transport commits and their tracked reports. Actual evidence here is limited to commit/path/blob identity, matching correction patch IDs, diff checksum, and the static import scan above. No dependencies were installed, no tests or package gates were run, and no live provider call was made. The parent private provenance index (authorSet; private evidence outside Git) records the source evidence. The author set recorded in the tracked source report is opaque and is not an independent-review identity. Repository Git identity is not proof of model family or review.

The parent private four-package gate and an outside-family final review remain separate prerequisites. Their evidence is not established by this assembly. Therefore this candidate remains **NOT READY**.

## Commits

The six candidate commits above retain source authorship and `-x` mapping where applicable. The Fish source-copy commit and transport commit metadata use the existing repository Git identity. Subjects are Conventional Commit compliant; no model/AI identity, robot identity, or co-author trailer was added.
