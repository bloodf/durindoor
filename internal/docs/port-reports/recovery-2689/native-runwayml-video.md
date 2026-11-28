# #2689 Runway native video recovery disposition

Preparation only. This report does not claim READY, merge, registration, or live parity. No duplicate candidate branch was created because the frozen implementation and source report are already present on current main, and the frozen test conflicts with a newer staging assertion there.

## Refs and inputs

- Frozen source range: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` through `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`.
- Current main inspected: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8` (`origin/main`). The checked-out local `main` is older (`863ef3f83953f89a958ef5f83fe882a84b5b3a81`); comparisons below use `origin/main`.
- Frozen recovery inventory: `internal/docs/port-reports/2689-frozen-recovery-inventory.json`; the test row assigns `slice-072`, status `M`, with frozen blob `474458222a96f1bfda203ca1637acde1637c49c7` and current-main blob `7195dde2c4c09dee589b9aacd89a5c7bbebd22fb`.
- The recovery plan identifies `slice-072` but no separate current claim map was present in the checkout or the inspected `~/checkpoint-evidence/ownrun-2689` scratch directory. No claim or ownership is inferred from Git identity.

## Per-file disposition

| Frozen path | Frozen blob | `origin/main` blob | Result |
| --- | --- | --- | --- |
| `open-sse/services/providerParity/native-runwayml-video/index.js` | `1ea9ed10305af71a3fc7c2ac97eb3835386848b6` | `1ea9ed10305af71a3fc7c2ac97eb3835386848b6` | Exact match |
| `open-sse/services/providerParity/native-runwayml-video/registration.json` | `6099f720fcee5621b385cc5cecc04d926a62c267` | `6099f720fcee5621b385cc5cecc04d926a62c267` | Exact match; remains private/unregistered |
| `internal/docs/port-reports/native-runwayml-video.md` | `3a7018618e8b631fcda14bea0a617ac5bbd151e7` | `3a7018618e8b631fcda14bea0a617ac5bbd151e7` | Exact match |
| `tests/unit/native-runwayml-video.test.js` | `474458222a96f1bfda203ca1637acde1637c49c7` | `7195dde2c4c09dee589b9aacd89a5c7bbebd22fb` | Changed on main; do not restore over it |

The exact four-path slice is the filepath union inspected. The binary diff from frozen to `origin/main` over that union contains only the test change: 12 insertions and 5 deletions, one file changed. The newer test intentionally replaces the frozen positive canonical-registration assertions with assertions that the adapter is still unregistered. This is consistent with the frozen manifest's private/unregistered state and the no-activation instruction. Reconcile those specific assertions only if a future authorized registration slice changes the integration state; do not overwrite the current test wholesale.

## Import closure and minimum shared dependencies

The adapter's six static imports resolve on current main: `open-sse/utils/error.js`, `open-sse/handlers/mediaAccounting.js`, `open-sse/handlers/imageProviders/_base.js`, `open-sse/services/oauthCredentialManager.js`, `src/shared/utils/typeChecks.js`, and `src/shared/utils/ssrfGuard.js`. The adapter itself and these imported files were not edited for this preparation.

The frozen test's positive registration block has integration dependencies outside the assigned slice: `open-sse/handlers/videoProviders/index.js` must register the adapter for `runwayml` and `runway`, and `open-sse/providers/registry/runwayml.js` must expose the video service/models. Current main has neither activation: the dispatcher returns no Runway video adapter, and the registry remains image-only. These are named dependencies for a separately owned registration change, not files to copy into this slice. Current main's staging test verifies this unregistered state.

## Provenance and verification

Frozen source commits associated with this work are `d479ebbfe02db45c094dfa6a78cc4b35f685af1f`, `4bd3c7bb7f45eb126c21edd6900d35213671cccc`, and `804f943aab4ef8ad5f14de01142a9088b4f41cbc`. Source attribution in the frozen adapter names OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad` and retains its MIT notice. Author family is unresolved (`authorSet: unresolved`): no native launch `usedFamily` joined to source-patch identity was available. Git identity was not used.

The focused test was not executed. Root and test Vitest dependency installations were not present in the inspected worktree, and no dependency installation was performed. Static inspection confirms the frozen file contains its contract and safety assertions, but no execution count is reported and no pass claim is made. No candidate branch, source patch, integration edit, or test result was produced. No registration, catalog, model advertisement, or runtime activation was performed.

This native worktree change is report-only. The separate source candidate remains unnecessary while all implementation blobs match current main; the test hunk requires reconciliation against the newer unregistered-staging behavior before any source-preserving candidate could be considered.
