# #2689 Nebius native image recovery evidence

Status: evidence-only. No candidate branch was created. No READY, merge, registration, or live-parity claim is made.

## Main and disposition

The frozen range is `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` to `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`. The recovery inventory records its captured current main as `1f86b3852f74cf07c8e04f8c925235d4e3d684b8` (tree `72e2dc165fd81c4f1f2adf8e7f10022de21140d6`). The frozen head tree is `f09e17b017ec0b43475e201f8f921341d0fa140d`; the whole trees differ because of unrelated paths. The inventory's 779 rows cover changed paths; none names this unchanged slice. The inventory/claim map identifies open claims for other exact paths, with no overlap for this slice.

All seven assigned source paths exist on captured main and have the same blobs at captured main and frozen head. The scoped binary diff is empty (exit 0), and the exact filepath union is the seven paths below. Thus restoration would create a duplicate branch and was intentionally skipped. Frozen source commit: `fd8452dc2d53ba263d7b408d0c11557a91fb8bf4` (`feat(providers): stage native Nebius image adapter (unregistered)`), already contained in captured main.

| Path | Frozen and captured-main blob |
| --- | --- |
| `open-sse/services/providerParity/native-nebius-image/config.js` | `68b6acc399d8d9f40abf75bd3d747d5153031b75` |
| `open-sse/services/providerParity/native-nebius-image/http.js` | `dca10cb9bbf41c6acdf91822334b56223415181a` |
| `open-sse/services/providerParity/native-nebius-image/image.js` | `faa10a70d780fa05438821b54bc20aab5543fbaa` |
| `open-sse/services/providerParity/native-nebius-image/index.js` | `44aa913cf531eb8a2c138c0f356b11f81812959b` |
| `open-sse/services/providerParity/native-nebius-image/registration.json` | `7e828961f2cdc4af97e414f838b3226dc84c7364` |
| `tests/unit/native-nebius-image.test.js` | `e2be4a52a335051f2f1e325e5667fbfd17d54b2d` |
| `internal/docs/port-reports/native-nebius-image.md` | `0845e54230c20e17a79af1738768f4580dc430d1` |

The source patch maps to OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT). Existing source attribution and MIT references in the source files are byte-preserved. Source commit list: `fd8452dc2d53ba263d7b408d0c11557a91fb8bf4`. The private native-launch/usedFamily and patch-identity mapping was unavailable; `authorSet` is unresolved. Git author metadata was not used as family evidence.

## Frozen static import closure and dependencies

The adapter's direct local imports resolve in captured main. Shared runtime dependencies include `open-sse/config/runtimeConfig.js`, `open-sse/handlers/imageProviders/outputFormat.js`, `open-sse/handlers/mediaAccounting.js`, `open-sse/utils/error.js`, `open-sse/services/oauthCredentialManager.js`, `src/shared/utils/ssrfGuard.js`, and `src/shared/utils/typeChecks.js`. The test additionally imports `open-sse/handlers/imageProviders/index.js` and `open-sse/providers/registry/nebius.js`. The adapter module remains unimported by production registration on captured main.

Two imported shared files differ between the frozen tree and captured main: `open-sse/handlers/imageProviders/index.js` (frozen `0422c8f6ced349c1661552728d1bdbf0ab8957c6`; main `f25d3834150c1a81ee5f1c11fb63d1759fc1b805`) and `open-sse/utils/error.js` (frozen `2d93579193e4246d7a0291adcd9ff4a8a203e2d3`; main `649b93280735bcbb12160571f6450594c49cec48`). These are not in the assigned slice. The imported helper exports used by this adapter exist on captured main; the registry difference adds other providers but does not register Nebius. No minimum shared-file restoration is needed for byte-preserving recovery, and neither shared file is copied into a duplicate branch. Captured main is the only product baseline compared; no newer upstream was consulted.

## Tests and qualification gaps

Focused command requested: `cd tests && node node_modules/vitest/vitest.mjs run unit/native-nebius-image.test.js --maxWorkers=2`. Not executed: `tests/node_modules` and its Vitest executable are absent, and dependency installation is disallowed for this preparation. The existing provider report records a prior run of 1 file / 62 tests passed, but that is historical evidence, not a run against this audit environment. This report makes no passing-test claim. The test file remains exactly byte-identical, preserving all cases, assertions, and guards.

No candidate branch, candidate commit, candidate tree, or patch was created. Therefore candidate per-file blobs, candidate base/head, candidate whole-tree diff, and qualification review are not applicable. Exact source/current-main blobs above are the comparison evidence. No code or product files were edited.

Refs #2689
Refs #2034
