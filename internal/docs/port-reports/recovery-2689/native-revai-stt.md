# #2689 native Rev AI STT recovery preparation

Status: **local source-preserving preparation only**. This is not READY, merge approval, registration, or a live-parity claim.

## Inventory and claim check

Read `internal/docs/port-reports/2689-frozen-recovery-inventory.json` and the `slice-REVAI_STT` assignment in `2689-frozen-recovery-plan.md`. All seven assigned paths have frozen blobs and are `ABSENT` on inventory current-main `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`; there is no fully-landed copy to duplicate and no different current-main file needing hunk reconciliation. The frozen inventory classifies each as `slice-REVAI_STT` and assigns it to slice 058.

A separate recovery-779 path inventory/current-main claim map was not present in the bounded checkout or under the matching names in known private scratch. No ownership claim beyond the checked frozen inventory is inferred. No claim of another active lane was found in these sources; external/active-claim status remains unresolved.

## Prepared candidate

A new local branch was created from the inventory current-main commit:

- Branch: `auth/recovery-2689-revai-stt-a1`
- Base: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`
- Candidate commit: `c11f9cd7157b791ca5691749b556120a50f40a56`
- Candidate tree: `dc0f94bc248eb79490f54ff0ab74dbaa0867336a`
- Whole binary diff SHA-256: `9967368c25672c7fdedba676f140c04a59816afb7b412fa2e028dcdaaa146b55`
- Diff union: exactly the seven assigned source paths below; no registry, import, model, error-policy, or other integration files were added.

| Path | Frozen source blob | Candidate blob |
| --- | --- | --- |
| `internal/docs/port-reports/native-revai-stt.md` | `83d835a5d85f8c5e7333ddb5aaa809512754bb2a` | `83d835a5d85f8c5e7333ddb5aaa809512754bb2a` |
| `open-sse/services/providerParity/native-revai-stt/config.js` | `e8c1db8da901d9626d7d161951ea7b012baddd02` | `e8c1db8da901d9626d7d161951ea7b012baddd02` |
| `open-sse/services/providerParity/native-revai-stt/http.js` | `846f4a36fa50e8d42e300575a97b2a7549482a64` | `846f4a36fa50e8d42e300575a97b2a7549482a64` |
| `open-sse/services/providerParity/native-revai-stt/index.js` | `e85281068c0ce25c5db9fcb2478b4934f25118c4` | `e85281068c0ce25c5db9fcb2478b4934f25118c4` |
| `open-sse/services/providerParity/native-revai-stt/registration.json` | `a4c2430ed877a0091b2d4348cacf00740956d26f` | `a4c2430ed877a0091b2d4348cacf00740956d26f` |
| `open-sse/services/providerParity/native-revai-stt/stt.js` | `8699996977189117672c9fe754fa9562e414fe7b` | `8699996977189117672c9fe754fa9562e414fe7b` |
| `tests/unit/native-revai-stt.test.js` | `6a8145ebe8ba2096eb58368a9c2c361ef63f4cb8` | `6a8145ebe8ba2096eb58368a9c2c361ef63f4cb8` |

All seven frozen and candidate blobs match byte-for-byte. The source inventory lists source commit `650614cfcdea9c75cdce8cd8c17d0fa83c1dab61`. Preserved source attribution is OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT), also retained in the source-file headers and source report. Author set: **unresolved**. Native launch `usedFamily` evidence and source-patch identity mapping were not available; Git identity was not used to infer authorship.

## Import closure and qualification gaps

Static import traversal from the module entry and assigned test reaches 521 files. It finds 26 frozen/current-main blob differences: five are the assigned module/test paths, and the following 21 are shared dependencies that remain outside this candidate and need exact foundation reconciliation before qualification:

- `open-sse/handlers/sttCore.js`
- `open-sse/providers/registry/codex.js`
- `open-sse/providers/registry/deapi.js` (absent on current main)
- `open-sse/providers/registry/deepinfra.js`
- `open-sse/providers/registry/fal-ai.js`
- `open-sse/providers/registry/haiper.js`
- `open-sse/providers/registry/index.js`
- `open-sse/providers/registry/kie.js`
- `open-sse/providers/registry/leonardo.js`
- `open-sse/providers/registry/novita.js`
- `open-sse/providers/registry/runwayml.js`
- `open-sse/providers/registry/segmind.js` (absent on current main)
- `open-sse/providers/registry/veoaifree-web.js`
- `open-sse/providers/registry/vertex.js`
- `open-sse/services/providerParity/native-vertex-tts-stt/config.js`
- `open-sse/services/refreshSerializer.js`
- `open-sse/services/tokenRefresh/providers.js`
- `open-sse/shared/codexQuotaWindow.js`
- `open-sse/utils/error.js`
- `src/lib/oauth/kiroExternalIdp.js`
- `src/lib/oauth/providerParity/codex/index.js` (absent on current main)

These are named dependencies, not authorization to restore or duplicate their frozen versions. The staging test imports the shared registry and STT core, so this closure is not qualified against current main yet. No stubs or dummy imports were added.

Focused test status: **not executed**. The root and `tests/` Vitest runners are absent in this checkout; dependencies were not installed or modified. Static source scan found 23 declared `it(...)` blocks and no `.only`/`.skip` guards; this is not an executed collection count and does not establish passing assertions. No test pass, lint result, or runtime parity is claimed. Exact gap: test execution and shared-closure reconciliation remain outstanding.

## Evidence and native worktree

Private evidence is retained under `~/checkpoint-evidence/ownrun/recovery-2689-native-revai-stt/`: candidate binary patch, per-file blob manifest, import-closure drift, run manifest, and checksums. The native recovery worktree change is this report only; candidate product files remain on the separate local branch.

Refs #2689 and #2034.
