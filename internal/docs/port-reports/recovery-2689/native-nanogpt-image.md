# #2689 NanoGPT image recovery preparation

Preparation only. This report does not claim READY status, merge eligibility,
registration, qualification, or live parity.

## Source and disposition

- Frozen range: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` through
  `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`.
- Current main at inventory reread: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`.
- Source commit: `2ceabcaaae0fc529c7e66c17ec11f3a878f16e0c` (one source
  commit for all seven assigned paths).
- The recovery inventory assigns all seven paths to `slice-NANOGPT_IMAGE`
  (workorder 024); each is absent from current main. The ownership section and
  exact-path inventory show no overlapping claim. No duplicate implementation
  was found on main, and no newer upstream source was used.
- Source attribution retained from the source commit: OmniRoute commit
  `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT), covering
  `open-sse/config/imageRegistryData.ts` (`nanogpt`),
  `open-sse/handlers/imageGeneration.ts`,
  `open-sse/handlers/imageGeneration/openAiImageFetch.ts`,
  `open-sse/config/providers/registry/nanogpt/index.ts`, and provider model
  discovery helpers.
- Private launch `usedFamily` and source-patch identity mapping were not found
  in the available `~/checkpoint-evidence/ownrun` evidence. `authorSet` is
  opaque/unresolved; Git author metadata was not used as family evidence.

## Candidate patch

- Branch: `auth/recovery-2689-nanogpt-image-a1`.
- Base: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`.
- Head: `934960e21b3614c3acfa53d1eb1e06073a61b752`.
- Tree: `be8771c80e46bc766060c25fa3abb6f0be29014e`.
- Candidate commit: `feat(providers): stage native NanoGPT image adapter
  (unregistered)`, with `Refs #2689` and `Refs #2034`. Its body retains the
  OmniRoute MIT attribution and source recovery commit. The commit contains
  only the seven assigned paths. No registry, product import, or activation
  change was made.
- The complete binary base-to-head diff is retained privately at
  `~/checkpoint-evidence/ownrun/recovery-2689-nanogpt-image/base-head.patch`
  (SHA-256 `77d28409563295e717b11379b01a99f170c06e049c4ec23363f64ca93437ad2a`).
  The exact filepath union and per-file blob manifest are alongside it; their
  hashes are recorded in `SHA256SUMS` in that private evidence directory.

| Path | Frozen source blob | Candidate blob | Current-main blob |
| --- | --- | --- | --- |
| `internal/docs/port-reports/native-nanogpt-image.md` | `c4497ce73b97b6609caf288e0a56b3aa2363a108` | `c4497ce73b97b6609caf288e0a56b3aa2363a108` | absent |
| `open-sse/services/providerParity/native-nanogpt-image/config.js` | `8f2d2c4faa9d27da892000da95b0589652242c71` | `8f2d2c4faa9d27da892000da95b0589652242c71` | absent |
| `open-sse/services/providerParity/native-nanogpt-image/http.js` | `b3c972a455d845c13ecebd4e1b2f1003422fa2cb` | `b3c972a455d845c13ecebd4e1b2f1003422fa2cb` | absent |
| `open-sse/services/providerParity/native-nanogpt-image/image.js` | `557e8b9c9d6ac21e75bbc3cc49b26bf5f51e0f3e` | `557e8b9c9d6ac21e75bbc3cc49b26bf5f51e0f3e` | absent |
| `open-sse/services/providerParity/native-nanogpt-image/index.js` | `d460b46c75e4a362e69cdbfa9f8a56f6cf2858a2` | `d460b46c75e4a362e69cdbfa9f8a56f6cf2858a2` | absent |
| `open-sse/services/providerParity/native-nanogpt-image/registration.json` | `bd4f6ec430b0496217fe215f95db5fb8092e2bc0` | `bd4f6ec430b0496217fe215f95db5fb8092e2bc0` | absent |
| `tests/unit/native-nanogpt-image.test.js` | `77bfa985c5721d1f09fcfd5b3e30383ea099076e` | `77bfa985c5721d1f09fcfd5b3e30383ea099076e` | absent |

The union is exactly the seven table paths. A frozen-source-to-candidate blob
comparison passed for every path; no source or test content was lost.

## Static import closure and dependencies

The assigned JavaScript files have 13 direct local import targets. No direct
target is absent on current main. Two shared targets differ from their frozen
blobs and require hunk/API reconciliation before qualification; neither was
copied or overwritten:

| Shared dependency | Frozen blob | Current-main blob | Evidence needed |
| --- | --- | --- | --- |
| `open-sse/handlers/imageProviders/index.js` | `0422c8f6ced349c1661552728d1bdbf0ab8957c6` | `f25d3834150c1a81ee5f1c11fb63d1759fc1b805` | Reconcile the staged test's `getImageAdapter`/unregistered expectations against the current handler registry. |
| `open-sse/utils/error.js` | `2d93579193e4246d7a0291adcd9ff4a8a203e2d3` | `649b93280735bcbb12160571f6450594c49cec48` | Review changed helper behavior for `readBoundedResponseText`, `createErrorResult`, and `parseRateLimitEvidence`, which the staged adapter imports. |

The named NanoGPT provider registry import exists on main and matches the
frozen source; this slice deliberately does not add shared imports or
registration. Current-main implementations of the two changed dependencies
still expose the imported names, but semantic compatibility has not been
verified by tests. The exact minimum shared foundation to resolve is therefore
these two files; use current-main-aware reconciliation, not frozen wholesale
replacement.

## Focused test status and gaps

- Static inventory: 32 test declarations, 9 `describe` blocks, zero
  `it.fails`, and no exclusive-test markers.
- Test command was not executed: `tests/node_modules/vitest` and root
  `node_modules` are absent. No dependencies were installed. There is no
  passing test count or empty-collection result to report.
- The focused selector is `tests/unit/native-nanogpt-image.test.js`. It needs
  the intact test dependency graph, then current-main reconciliation for the
  two shared imports above and an outside-family review. No runtime or live
  provider claim is made.

The candidate is a useful exact source-preparation patch, but remains
unqualified until those dependencies are reconciled and the focused test and
review are completed.
