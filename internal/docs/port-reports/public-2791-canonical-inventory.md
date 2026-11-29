# Public #2791 canonical inventory receipt

This receipt records source commit `c956002185d8ab6fc7446a2f666c3588a4800a77` and tree `27c0c5d99c1fa7dd437b4744f54ab2a40d6e3788`.
The documentation-only successor adds this receipt. It does not change source, tests, dependency manifests, or the canonical inventory.
The source checkout was clean after the checks below. Final shipment qualification remains pending.

## Fixed ancestry and reproduced conflicts

| Input | Exact object |
| --- | --- |
| Accepted private composition, first parent | `8f88f5ffa8318497568abf00fc84bdf0559db662` |
| Fixed public origin/main, second parent | `fc0d7cdcdc61ca7cb8829eeb9a16755423e1e7af` |
| Shared base | `1a790a2b16380245b33774e6c019407c1e00e252` |
| Reproduced automatic conflict tree | `89014fd759b98e97e7946268d74863b58e9674a0` |
| Committed source head | `c956002185d8ab6fc7446a2f666c3588a4800a77` |
| Committed source tree | `27c0c5d99c1fa7dd437b4744f54ab2a40d6e3788` |

The source commit has both fixed heads as direct parents. Neither input was rebased or replaced.
The 14 reproduced conflict paths and their exact parent blobs and changed ranges are recorded in
`/var/tmp/dd-compose-2791.tqAChxCB/conflict-ranges.json`.
The complete changed-path blob ledger is `/var/tmp/dd-compose-2791.tqAChxCB/final-changed-blobs.json`.
These files retain evidence for 1,863 paths against the shared base.

## Accepted source resolutions

Both additive CLI documentation sections remain present.
The public Check-in controller matches private blob `a35b060eddc6044fd1cd09ab7fdee029c06b388d`
after comment removal and local-variable normalization. Public controller and config documentation remain present.
The controller remains disabled by default, preserves validated run state and cancellation, and introduces no scheduler or lifecycle change.
The accepted Check-in API commit `572de0b123` and route-census commits `9230be58ff` and `01165e4ae7` are already ancestors.

Settings retain public compression-patch mirroring before reauthentication-key computation, the nested headroom authorization rejection,
the dedicated Check-in and auto-ping refusals, strict schema validation, `combosOnlyProviders`, and canonical scoped MCP filtering.
Auth's final disposition keeps bare generic `passkeyMode` PATCH requests at HTTP 400 before context initialization or settings access.
Only the private generic-route delegation and its unused imports are held. The guarded `changeMode` service and its API tests remain unchanged.
An explicit coordinated client operation remains a residual. No routing discriminator or replacement endpoint was invented.
The route census preserves methodless passkey and models.dev entries and public method-sensitive POST login exceptions.

The public chat and dispatch control flow retains cancellation and no partial replay.
The narrow private union retains `claudeCacheTtl`, trusted per-request token-saver and custom-prompt snapshots,
and the qualified successful-completion observation hook.
The qualified ModelsCard batch behavior and complete model IDs remain unchanged.
The reviewed Vitest config is identical in both parents and the composed source.
Both sides' check-selection and fail-fast fixture coverage remain present, including the public four-worker isolated-fork options.

Review accepted source `1e2ed9a5f70694b311b29f597d0e9545d4885dab`, with actual first parent
`ec15cc9dd26ea662355220a33594ec6f3fda2a43`.
Its patch was independently applied to a disposable index over the fixed public head.
That application reproduced combo blob `8e863da247725eab4e13464134144943ea42d34f`
and inert test blob `811c6cb13915099bd4b08e7bf9f3fe6752524840`.
The accepted Review native receipt reports no flags, 67 evidence tests, and checks exit 0.

Review then authorized the narrow qualified #5316 adaptation.
The public extracted modules and classified retry loop remain in place.
Committed-member preference applies once to already-eligible members, with explicit session identity and the original sticky-limit and weighted rules.
Only classified success commits the served member. Empty, tunneled-error, local-refusal, timeout, cancellation, and partial-output paths do not commit.
Public failed-pin release and private member-owned success-pin release both remain present.
Retry does not replan or rotate. Existing assertions remain present, and the existing #5316 suite adds one real empty-retry success-pin case.
The inert Review regression remains byte-identical to the accepted blob.

## Exact source, test, and inventory blobs

These objects belong to source commit `c956002185d8ab6fc7446a2f666c3588a4800a77`.

| Path | Git blob |
| --- | --- |
| `cli/README.md` | `48e54eef6848bf5e3a19c9af880ba9d67a939268` |
| `open-sse/handlers/chatCore.js` | `46083f5bae3f8cf05c1797ee448e9dc06cab98c3` |
| `open-sse/handlers/chatCore/sseToJsonHandler.js` | `125ed2875c5b898bafda256678eb842d5ad24e21` |
| `open-sse/services/combo.js` | `fc4881ad1968f9ed48ceafcaca113f0e1aa61765` |
| `open-sse/services/combo/affinity.js` | `01f11dc93cee10655764ce862b6a6fc064537804` |
| `open-sse/services/providerCheckin/controller.js` | `170a74cf8f2b782e6e49897585688104aad00d8e` |
| `src/app/(dashboard)/dashboard/providers/components/ModelsCard.js` | `7bd9c361d7a19ff19ce143a1229e22eddff5a9a6` |
| `src/app/api/settings/route.js` | `c9a91478ef0eaf1cae0d34be2fe8b813afacf961` |
| `src/lib/mcp/control/tools.js` | `77c08fd30f28dbb06d8e52e49f187079a4d8dec8` |
| `src/lib/providerCheckin/config.js` | `cf595e416ed2b43a91de9000cf67e476242c6a5d` |
| `src/lib/settings/settingsSchema.js` | `14a41bd0136359597719e540f79a70f1be7b03b1` |
| `src/sse/handlers/chat/singleModel/dispatch.js` | `63c667ce4fe1aa3a5fc9f9bb4bf46abe2bf599df` |
| `tests/e2e/storybook-surfaces.json` | `99b1ef8f7753cf73798d004c0b0a19ee4156ebd4` |
| `tests/unit/checks-lint-fail-fast.test.js` | `a9ed92cf55811d29422b77cd9a409fe4bd2ec572` |
| `tests/unit/checks-select.test.js` | `9534fa25acc7ba5177ed6aed3b69b7b7ae9012f4` |
| `tests/unit/combo-review-composition.test.js` | `811c6cb13915099bd4b08e7bf9f3fe6752524840` |
| `tests/unit/combo-success-affinity-5316.test.js` | `15f63635b301c0a7c71d5e87e43544eeeedaa909` |
| `tests/unit/review-r-origin-helpers.test.js` | `1a27f032bb0661d6b98f494d7fe0b0ffe990e530` |
| `tests/unit/review-r-settings-schema.test.js` | `7ea139156c7ba330a2de9b544638f32cfb74d3c7` |
| `tests/vitest.config.js` | `f473e268cf8a820d0a04e42d02138b6ba4da1503` |

## Canonical inventory reconciliation

The documented generator `node scripts/gen-v5-stories.mjs` produced 206 source-backed review surfaces and 1,219 scenarios.
It produced no additional tracked story edits on the composed UI.
`node node_modules/storybook/dist/bin/dispatcher.js build` completed successfully and produced the actual Storybook index.
Each fixed parent manifest was independently passed through `reconcileStorybookInventory` from `scripts/sync-storybook-inventory.mjs` against that index.

Both reconciled parents agree on current rows and on the 192 surviving approved rows.
Historical reference-review chains are unioned. They are not identical reference data.
The union retains both parents' retirement records and the provenance of 36 overlapping identities whose historical reference-review chains differ.
The symmetric difference of those full historical reference-review payloads is 69.
No approval identity was invented, and no pending row was promoted to approved.
Public manifest `fc0d7cdcdc61ca7cb8829eeb9a16755423e1e7af` had 194 approved rows.
Reconciliation against the resolved source retained 192.
`src/app/(dashboard)/dashboard/endpoint/apiKeyPolicy.js#[module]` and `src/shared/ui/components/SegmentedControl.jsx#SegmentedControl` were demoted because their resolved source hashes changed.
The canonical manifest was written once. Reconciliation is idempotent.
Its blob is `99b1ef8f7753cf73798d004c0b0a19ee4156ebd4`.
The result contains 670 rows, 1,512 references, 192 retained approved rows, and six historical retirement records.
Source review and runtime qualification remain pending where the reconciler records them as pending.

The exact index SHA-256 is `a12264775c779094a373f1cd99343e9601d338f52a437e9d11a97a1e2025afed`.
The local reconciliation driver is `/var/tmp/dd-compose-2791.tqAChxCB/write-canonical-inventory.mjs`.
The structured canonical summary is `/var/tmp/dd-compose-2791.tqAChxCB/canonical-reconciliation-summary.json`.
The documentation-only successor does not rerun generation or modify the manifest.

## Six preserved retirement records

The canonical reconciler retains these historical identities because their implementations were extracted from their original page modules.
Their current component identities remain in the active inventory. Retirement does not remove current component coverage or grant approval.
All six historical records are preserved unchanged from the fixed parents.

| Historical identity | Retirement reason and current identity |
| --- | --- |
| `src/app/(dashboard)/dashboard/combos/page.js#ComboFormModal` | Extracted from the page module to `src/app/(dashboard)/dashboard/combos/components/ComboFormModal.jsx#ComboFormModal`. The old page-scoped identity is historical. |
| `src/app/(dashboard)/dashboard/combos/page.js#ModelItem` | Extracted from the page module to `src/app/(dashboard)/dashboard/combos/components/ComboFormModal.jsx#ModelItem`. The old page-scoped identity is historical. |
| `src/app/(dashboard)/dashboard/providers/page.js#getStatusDisplay` | Extracted from the page module to `src/app/(dashboard)/dashboard/providers/components/getStatusDisplay.js#getStatusDisplay`. The old page-scoped identity is historical. |
| `src/app/(dashboard)/dashboard/providers/page.js#ProviderCard` | Extracted from the page module to `src/app/(dashboard)/dashboard/providers/components/ProviderCard.js#ProviderCard`. The old page-scoped identity is historical. |
| `src/app/(dashboard)/dashboard/providers/page.js#ApiKeyProviderCard` | Extracted from the page module to `src/app/(dashboard)/dashboard/providers/components/ApiKeyProviderCard.js#ApiKeyProviderCard`. The old page-scoped identity is historical. |
| `src/app/(dashboard)/dashboard/providers/page.js#ProviderTestResultsView` | Extracted from the page module to `src/app/(dashboard)/dashboard/providers/components/ProviderTestResultsView.js#ProviderTestResultsView`. The old page-scoped identity is historical. |

## Checks on the exact committed source

Every command used a disposable HOME, DATA_DIR, cache, temporary directory, and report directory.
Provider and publisher credentials were absent from the child environment.
Each command had a 295-second ceiling. Focused Vitest commands used at most two workers.

| Check | Result |
| --- | --- |
| Six existing inventory, config, and ModelsCard probe suites | 90 passed, zero failed |
| Twenty-eight focused source-contract suites | 414 passed, zero failed |
| Canonical reconciliation `--check` | Exit 0 |
| Exact Storybook coverage `--mode inventory` | Exit 0 |
| Documentation integrity | Exit 0 |
| Scoped ESLint over the resolved source paths | Exit 0 |
| Canonical story-generator `--check` | Exit 0 |
| Commitlint, fixed public head through source HEAD | Exit 0, with existing body-length warnings retained |
| Staged whitespace and source checkout cleanliness | Passed |
| Failure baseline | Empty, unchanged |

The 504 tests ran on committed head `c956002185d8ab6fc7446a2f666c3588a4800a77`, not on the earlier private HEAD.
The exact JSON test reports are `/var/tmp/dd-compose-2791.tqAChxCB/reports/exact-head-inventory-tests.json`
and `/var/tmp/dd-compose-2791.tqAChxCB/reports/exact-head-source-tests.json`.
Logs and exact key hashes are recorded in `/var/tmp/dd-compose-2791.tqAChxCB/composition-receipt.json`.
The earlier elapsed or green receipt against `8f88f5f` is diagnostic only and does not qualify this composition.
Initial failed dependency-install and fixture attempts remain recorded in the same private report directory.
The final exact-head results above supersede those diagnostic attempts.

## Automated gate rejection and manifest ancestry

The automated gate rejected dependency files outside its path allowance, `package.json` and `tests/package.json`.
It also flagged removed test lines, including the regenerated inventory and inherited translator, provider, and Vitest fixtures.
Those flags are recorded as gate rejections, not silently waived by this receipt.
This documentation-only successor does not reverse accepted parent content or alter test assertions to clear a mechanical flag.

Both package manifests at the source head exactly match the reproduced automatic merge tree.
The root package manifest blob is `f70f88f524ea658ac6171f8195750133d90e1016`.
Its automatic additive union retains public `@aws-sdk/client-bedrock` version `3.1132.0`
and private `@simplewebauthn/server` version `14.1.0`.
The tests package manifest blob is `3fa60bb26f0adf9916fafca51905fdf9e31b3d04`, identical in both fixed parents and the source head.
No dependency-manifest edit was authored after the automatic composition.
The reviewed Vitest config also remains identical in both fixed parents and the source head.
The full blob ledger and conflict-range receipt distinguish inherited changes from the bounded authored resolutions.
The flagged inherited test changes still require the independent controller's scope and review disposition.

## Remaining qualification and holds

The evidence above is author-scoped. It does not claim full native qualification or an outside-family verdict on the entire final composition.
An independent controller must run against the exact final head from a clean main checkout.
Mandatory project typecheck setup and qualification remain outside these fixed inputs.
This unit adds no compiler or dependency-manifest changes to satisfy that separate handoff.
The guarded passkey service remains qualified, while its explicit coordinated client operation remains a residual.

Review retains merge authority. No PR push, public merge, reset, revert, force-push, tag, publish, or external release action occurred.
No real provider, service, credential, or gateway action occurred.
The separate fastest dispatcher and DeepRelay remain held.
Browser, end-to-end, and full-inventory suites were not run by this author-scoped unit.
All external release holds remain pending an explicit qualified handoff.

The old exact `700332b4f80af33375e9634908d923e40298ccb2` related gate exhausted the 300-second deadline on its first 150-file leaf; the 75+75 diagnostic runs passed, with existing `it.fails` cases declared expected.
The corrected local controller retains the full selector set, and its native result remains pending.
