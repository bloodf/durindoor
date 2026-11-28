# #2689 Fish Audio TTS recovery preparation

**Disposition: existing candidate/claim found; no duplicate recovery branch created.** This is local preparation only. It is not READY, merged, registered, or a live parity claim.

## Frozen source and current main

Historical source-preparation report, retained on the native branch; it is not part of frozen #2733 (`375c54797482bb8a6544adb8b048f803b4787a48`). The old `62d08b` source-base conflict was resolved in the exact frozen `8f4fc37` test row: blob `d17fe63d8c99a79634b3d01078f80245f5b7774b` expects `acceptedJob` for billable unknown 503 work. This is immutable source evidence, not a claim that a test was executed here.

- Frozen base: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`.
- Frozen head: `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`.
- Frozen base tree: `b72c25f3ab7cc7eba224e398fe039d8680061326`; frozen head tree: `f09e17b017ec0b43475e201f8f921341d0fa140d6`.
- Inventory-pinned current main: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8` (tree `72e2dc165fd81c4f1f2adf8e7f10022de21140d6`).
- Frozen tree: `f09e17b017ec0b43475e201f8f921341d0fa140d`.
- The checked-in [recovery plan](../2689-frozen-recovery-plan.md) assigns the eight paths below to `slice-FISHAUDIO_TTS`; the [inventory](../2689-frozen-recovery-inventory.json) records each as frozen/main-different and unclaimed there. Each is absent from the pinned main tree.
- The supplied recovery-specific `recovery779pathinventory/currentmain` and claim-map artifacts were not found at the expected `internal/docs/port-reports/recovery-2689/` location or under the named `~/checkpoint-evidence` scratch. The general 779-path plan/inventory above is the available local disposition evidence.

## Exact assigned path union and blobs

`candidate blob` is intentionally `not created`: an existing Fish Audio candidate branch was found, so this preparation creates no duplicate product candidate.

| Path | Frozen blob | Pinned-main blob | Candidate blob |
| --- | --- | --- | --- |
| `internal/docs/port-reports/native-fishaudio-tts.md` | `5eeb8119fdf2aece1b003657fc3c4a196f5d4716` | absent | not created |
| `open-sse/services/providerParity/native-fishaudio-tts/config.js` | `8330fdd491d963d8c71afc5cd01bdd3351988260` | absent | not created |
| `open-sse/services/providerParity/native-fishaudio-tts/http.js` | `c9f2d11deb18f5c2b2dd4e89f8c10d9b062a7ac7` | absent | not created |
| `open-sse/services/providerParity/native-fishaudio-tts/index.js` | `77511634263ae3601631617a971b71c86551d02d` | absent | not created |
| `open-sse/services/providerParity/native-fishaudio-tts/registration.json` | `fbab30d683d0ea364dc6816836bb71ff031442dc` | absent | not created |
| `open-sse/services/providerParity/native-fishaudio-tts/tts.js` | `6c20cf7e4b2c7afb29b2cf1866edb8605f23c2c4` | absent | not created |
| `open-sse/services/providerParity/native-fishaudio-tts/voices.js` | `8bd42e4d2b508285e96ef1f80036f5562253527d` | absent | not created |
| `tests/unit/native-fishaudio-tts.test.js` | `d17fe63d8c99a79634b3d01078f80245f5b7774b` | absent | not created |

Exact assigned path union: 8 paths. The frozen patch adds 1,610 lines across these paths (147 report, 89 config, 181 HTTP, 19 index, 130 registration, 301 TTS, 174 voices, 569 test); no deletion is present. Frozen-slice `git diff --binary` SHA-256: `f42e0fa3ff297dec388612ae331b57a646f283ca129afd70be4f691709998476`. There is no product-candidate head or tree for this recovery preparation. The report-only commit head and tree are recorded in the local Git history, not embedded here.

## Existing candidate evidence and ownership limit

Local branch `orq/tp47m5/native-fishaudio-tts-a1` points to `1892820b69ddaa29b55502aa81e26f5ecf094d2b`, subject `fix(providerParity): build Fish Audio prosody without conditional empty spreads`. Its history includes the staged Fish Audio files, test, and original report. Comparing that branch with the frozen head shows its recovery-relevant delta touches the report, `tts.js`, and the test; the `tts.js` delta is a later fix. This is sufficient evidence of an existing local candidate lane, not evidence of an open PR, merge, current-main landing, or exclusive ownership. No Git author or committer identity is used as author-family evidence.

The candidate does not qualify as a source-preserving recovery patch: its `tts.js` and test differ from the frozen blobs. Do not overwrite those with frozen content without resolving the existing lane/claim and reconciling the newer fix. No exact recovery-branch name or head is claimed.

## Static import closure and minimum integration dependencies

The frozen adapter's internal closure is its six-file directory: `index.js` imports `tts.js`, `voices.js`, and `config.js`; `tts.js` and `voices.js` import `http.js`. The frozen test also imports current shared integration surfaces outside the assignment:

- `open-sse/handlers/ttsProviders/index.js`
- `open-sse/handlers/ttsProviders/genericFormats.js`
- `open-sse/handlers/ttsCore.js`
- `open-sse/providers/registry/fish-audio.js`
- `src/shared/utils/typeChecks.js`

These are named dependencies only; they are not copied or changed. The test statically references registration state and the existing Fish Audio handler/provider identity, so qualification requires these dependencies to exist and be reviewed against current main. No import stubs, registry edits, staged-inventory edits, or shared-scope expansion were made.

## Verification, provenance, and gaps

Focused test: **not executed**. No intact disposable dependency graph was established for this recovery preparation; no test counts or pass claim are made. Static closure was inspected only. Product candidate review, source-preserving blob comparison against a new candidate, and focused test qualification remain unresolved.

Source commit list recorded by the frozen inventory:

- `5ff1ff9ba4dcd6bc7f360757395fd057a8915477` — shared Fish/Deepgram 503 accounting and report context.
- `77b386d9d7f43166fc67e78c13d052f8b9cc0bc3` — staged native Fish Audio TTS adapter and voice discovery.
- `b19d3328cf450d5e6e465280781ae1ba1631b159` — test source history.

The source attribution in the frozen adapter headers identifies OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad` under MIT. Preserve the original short project/file attribution and MIT header if a later authorized recovery is assembled. The inventory's author set is `unresolved`; no native launch `usedFamily` evidence or source-patch author-family mapping was available. Do not infer author identity from Git metadata.

No product files were changed by this recovery preparation. This report is the only allowed native-worktree change; it records the exact gap: no source-preserving candidate was produced because an existing local candidate lane requires claim resolution and hunk reconciliation first.

Refs #2689 and #2034.
