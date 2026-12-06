# Azure deployment pool UI, #2744

Source: decolua/9router#5901, frozen commit `f4e2d490fc31739eb3c163538f78ed93b835f182`.
Immutable source inspected: https://raw.githubusercontent.com/decolua/9router/f4e2d490fc31739eb3c163538f78ed93b835f182/src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js

The existing backend is unchanged. `getAzureDeploymentPool` reads `deploymentMode: "pool"` plus `enabledModels`. `deploymentPool` is only the local text draft. Fixed saves use `deploymentMode: "fixed"`, a trimmed `deployment`, and an empty `enabledModels` array so merge-on-update cannot restore a stale pool. Pool saves use the existing parser, preserving case and order, and set `deployment` to the first pool name for the existing validation probe. Legacy rows without a mode reopen as fixed.

The shared Azure fields appear in the real add and edit modals and use existing Input, Textarea, Field and native select components and design tokens. Empty fixed/pool drafts cannot save. Fields disable during save. Failure keeps the draft and exposes retry copy. Edit preserves unrelated provider metadata and does not submit a stored API key when the replacement field is blank. Other providers do not receive Azure fields.

AddApiKeyModal was three-way reconciled against released main `83c131fabd61045b482282fdb66221d381033ef7`, retaining its shared API import, calls and error conversion. No other files from that prefix were imported.

## Scoped evidence

The happy-dom test mounts the actual ReactDOM add/edit modals with act and Testing Library DOM, captures validation/save HTTP bodies with fetch mocked, and passes saved metadata through the real normalizer, endpoint validation and deployment-pool helper before reopening. It covers fixed, pool, switching, duplicate/case handling, empty drafts, pending double-submit, failed save/retry, validation network failure/retry, other providers and unchanged stored keys. No real provider, service, settings, secret or process boundary is invoked.

First run at base `1420a2234f74519a8a88ddb48cf57761619357b7` failed before collection because worktree dependency links were absent. Existing parent dependencies were linked without dependency-file edits. First collected run had five passes and one test failure: the add button announces `Saving...` during pending, so looking up `Save` again was invalid. The test now retains the clicked element and asserts its pending text and disabled state; the Save selector and gates were not changed. Narrow empty/pending/error reproduction passed after that correction.

Focused run passed all eight tests before final null-metadata/reset coverage was added. The final focused command is `cd tests && timeout 295 node node_modules/vitest/vitest.mjs run unit/azure-deployment-pool-ui-2744.test.js --maxWorkers=2` under an empty environment with disposable HOME, DATA_DIR, TMPDIR and XDG_CACHE_HOME. Final result: exit 0, one test file and all nine tests passed in 5.61 seconds. Raw log: `/var/tmp/dd-azure-final.dgx8fV/test.log`. The final case verifies a null-metadata legacy row cannot inherit the previous pool draft.

Scoped ESLint could not initialize: `Cannot find module 'next/dist/compiled/babel/eslint-parser'` from the existing parent dependency installation. No config, dependency, selector, inventory or gate was weakened to bypass it. `git diff --check` passed.

## Remaining acceptance

Real Chromium, keyboard/focus, responsive checks and Storybook registration remain required in the project-end batch. They were not run and visual acceptance is not claimed. Full suite, build, server, browser, Docker, inventory and story edits are outside this unit.

## Storybook inventory reconciliation

Reconciled after both story source commits: `9d5347f72` (edit-modal Azure workflow) and `fa588366a` (add-key modal Azure pool plays). This is generated inventory evidence only. It is not unit, browser or runtime acceptance.

- `node scripts/gen-v5-stories.mjs` regenerated 209 source-backed review surfaces with 1242 scenarios. `--check` passed. Only the three declared generated outputs changed: `src/shared/ui/v5/review-manifest.js`, `src-app-dashboard-dashboard-providers-id-addapikeymodal.stories.jsx`, `src-shared-components-editconnectionmodal.stories.jsx`.
- `pnpm run storybook:build` exited 0.
- `scripts/sync-storybook-inventory.mjs --write` and `--check` passed: pendingRows 509, retainedApprovedRows 174, pendingReferences 1533, runtimeStatus pending. `scripts/check-storybook-coverage.mjs --mode inventory` passed; no coverage is claimed.
- Added reference story IDs (20; scenario IDs unchanged at 1047):
  - `v5-review-pages-providers-addapikeymodal--azure-fixed-to-pool-save`, `--azure-invalid-empty-pool-draft`, `--azure-pending-save-rejected-retry`
  - `v5-review-workflows-shared-config-editconnectionmodal--azure-saved-pool-reopen`, `--azure-fixed-save-clears-stale-pool`, `--azure-empty-draft-blocks-save`, `--azure-save-pending`, `--azure-save-failure-retries`, `--azure-keyboard-edit`, `--azure-fields-absent-for-other-provider`
  - the matching `production-providers-addapikeymodal--*` and `production-shared-config-editconnectionmodal--*` IDs for the same ten scenarios.
- Preservation: no prior story ID, scenario ID or required scenario ID was removed. Reference story IDs went 1525 to 1545. The brief's 33504 qualified-key figure could not be reproduced from `tests/e2e/storybook-surfaces.json`. Scenario plus axes keys and reference story IDs went 2836 to 2856 with 0 removed. The expected 12-profile case increase was not observed as such; the measured increase is the 20 story IDs above.
- Remaining owed: real Chromium phone and desktop renders, keyboard/focus traversal, and error-state browser checks for the Azure add and edit flows. None were run.

## Review41 inventory refresh

Refreshed after both native Azure fixes (`0516cda48`, `3a6c73a6b`) were integrated. The generator was re-run and reproduced the committed outputs without a diff: `gen-v5-stories.mjs --check` passed with 209 source-backed review surfaces and 1242 scenarios. `pnpm run storybook:build` passed (output stays in the ignored `storybook-static/`). `sync-storybook-inventory.mjs --write` and `--check` passed: 683 rows, pendingRows 509, retainedApprovedRows 174, pendingReferences 1533, runtimeStatus pending. `check-storybook-coverage.mjs --mode inventory` passed; no coverage is claimed.

Only `tests/e2e/storybook-surfaces.json` changed. Measured against HEAD: 0 row IDs, 0 reference story IDs and 0 scenario IDs added or removed; 0 review statuses, approvals, required or approved scenario IDs changed. The change is 31 refreshed source hashes for `src/shared/components/EditConnectionModal.stories.jsx` and `src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.stories.jsx`, plus 15 `historicalReferenceReview` records that nest the prior review under the new one, so earlier review history is retained rather than overwritten.

Counts: the twenty added story IDs recorded in the earlier pass were already present in HEAD, so this refresh adds none. The 33504 figure is the earlier isolated Playwright project-and-case key count and is not a static inventory ID; it is not reproduced here. Fresh image-list measurement of those twenty IDs is still required. No runtime PASS, approval or profile count is claimed by this refresh.

## Visibility correction, AzureFixedToPoolSave

Source commit `4fb1ff655` wraps the "Azure OpenAI Configuration" legend `toBeVisible()` assertion in `waitFor`. The check is still `toBeVisible()` and still fails if the legend never becomes visible. Story IDs, payload assertions and coverage are unchanged, and no producer code changed.

Limited causal evidence, as measured on the f9f6ffd QA run: the legend was in the document with its text, the dialog was open, and the DOM did not change across the failing evaluate. Trace and screencast frames show no modal panel near the failed assertion (7862 ms and 8023 ms) and a visible legend by 8125 ms; the failure landed at 7908-7920 ms. The source defines an opacity entry animation (`fade-in slide-in-top` in `Modal.jsx`), but no computed opacity was captured. This report therefore does not assert a measured animation state or an absolute cause. The same real visibility predicate now waits for readiness. No browserPASS is claimed.

Qualified Playwright keys recorded from the f9f6ffd image: 33744 unique keys in 445 buckets. The 33504 prior cases are retained, and 240 are added by the new source. One Azure case failed the visibility check and the rest were unexecuted. These are Playwright keys, not static inventory IDs, and this refresh did not re-measure them. The new source still needs a fresh image/list measurement and actual QA. No earlier image pass is borrowed.

At this head `gen-v5-stories.mjs` and `--check` passed (209 surfaces, 1242 scenarios), `pnpm run storybook:build` exited 0, `sync-storybook-inventory.mjs --write` and `--check` passed (pendingRows 509, retainedApprovedRows 174, pendingReferences 1533, runtimeStatus pending), and `check-storybook-coverage.mjs --mode inventory` passed with no coverage claimed. The only changed file was `tests/e2e/storybook-surfaces.json`: 0 row, reference story or scenario IDs added or removed, approvals and pending runtime unchanged, and prior source hashes kept as nested `historicalReferenceReview` records. No Vitest, browser, server, Docker or Nix check was run.

## Deployment-mode control height repair

The dark desktop sweep of `production-providers-addapikeymodal--azure-fixed-to-pool-save` measured exactly one failing control: "Deployment mode", 436x18 at (502, 456.5), `focused: true`, `hitTest: true`, `targetSize: false`. The same receipt's DOM shows that control as a native combobox with option children, while the Proxy Pool control beside it is the adapter's button; the fifteen recorded controls map one-for-one onto the dialog's collected controls in DOM order, and the field's `<label>` is not in the gate's selector list. The default shell therefore renders a bare native `<select>`: `V5NativeSelect` forwards `className` to it, the producer declared no sizing token on it, and it kept the user-agent box instead of the 44px the DS controls share. Every sibling control carrying `min-h-11` measured 44px in that same receipt.

`src/shared/components/AzureDeploymentPoolFields.js` now declares `min-h-11 w-full` on that control - the sizing tokens the DS `Input` and `Select` use, and the height `internal/docs/design-system.mdx` binds to 44px. The change is sizing only, so the V5 shell keeps its own border and background declarations. The control stays a native control with the same `onChange`, form data, disabled/pending behaviour, keyboard and focus behaviour, payload normalization and labels, and the adapter's `dataset.v5Review` activation is unchanged. No gate, threshold, auditor, inventory, generator or story was changed.

`tests/unit/azure-deployment-pool-ui-2744.test.js` gains two focused cases and keeps its nine existing ones. One reads the class list the producer puts on the real rendered native select, resolves the declared floor against the real Tailwind scale and the gate's own `TARGET_SIZE_PX`, and proves the assertion by reverting the repaired declaration. The other asserts the V5 shell still renders the adapter's own trigger, keeps its inert native select, and gained no border or background. Against the pre-repair producer both new cases fail and the nine existing ones still pass.

Tests: `tests/unit/azure-deployment-pool-ui-2744.test.js` only. `node node_modules/vitest/vitest.mjs list --filesOnly --json` exited 0 (4080 files; exactly one inventory entry for this file, project `unit`), then `node node_modules/vitest/vitest.mjs run unit/azure-deployment-pool-ui-2744.test.js --maxWorkers=2 --reporter=json --outputFile=...` exited 0 with 11 passed and 0 failed, and the JSON report's executed file set is exactly this file. Both ran under a private credential-free environment with disposable HOME, DATA_DIR, TMPDIR and XDG_CACHE_HOME.

Limitations: happy-dom has no layout engine, so the unit asserts the declared floor, not a rendered rectangle. `getBoundingClientRect` is not stubbed and no browser 44px pass is claimed. The painted height of the native select, its scrollport clip and its centre hit-test are still owed to the browser sweep, and the unchanged E2E geometry case remains the acceptance for this defect. No browser, server, Docker, build, inventory or generator run was performed here.

Base: `d537925142a0cc51049695d6acb7d20b3300a69b`. Evidence: raw failure artifact `.orq/orders/private-checkpoint-artifacts/qa-d537925-azure0000-failed.tgz`, sha256 `c4ba4760622a1ceccb783bbfbbad9b58faeaecbdd541383f851811b35fb08bdc`.

## Inventory refresh blocked at storybook:build, #2744

Attempted at HEAD `a04f8ad30`, which includes the deployment-mode height fix `4aa1f64f3`. The refresh stopped at step two. Nothing in the generated or inventory outputs changed, and no runtime, browser, unit or approval claim is made.

- `node scripts/gen-v5-stories.mjs` exited 0: 209 source-backed review surfaces, 1242 scenarios. `node scripts/gen-v5-stories.mjs --check` exited 0: "V5 stories are up to date." Git status showed no changes.
- `pnpm run storybook:build` exited 1. Vite failed with `symbol "V5NativeSelect" has already been declared` at `src/shared/components/AzureDeploymentPoolFields.js:8`.
- Root cause: the comment added in `4aa1f64f3` at line 50 contains the literal token `<select>`. The build-time transform in `.storybook/main.js` matches `/<\/?select\b/` on any source file and prepends its own `import { V5NativeSelect }`. The file already imports `V5NativeSelect`, so the build sees a duplicate declaration. The file before `4aa1f64f3` contained no such match.
- The failed build wrote `storybook-static/index.json` at 05:14:49, which is the indexer output of that failed run. It was not used to write any inventory.
- Read-only `node scripts/sync-storybook-inventory.mjs --check` against that index exited 1 ("Storybook inventory differs"). Its diagnostic values were builtIndexSha256 `529b7e91ff20b57aeff1afcc99df109049592190e911e96d3d6ca109fa993ac0`, sourceCensusSha256 `aa14e3cfd38d1ebcbf15ff0c89df11bdc1d56b48429b34d43d1368c5062b06a9`, pendingRows 509, retainedApprovedRows 174, pendingReferences 1533, runtimeStatus pending.
- Read-only `node scripts/check-storybook-coverage.mjs --mode inventory` reported `AzureDeploymentPoolFields.js#AzureDeploymentPoolFields: stale source hash`, which is the expected consequence of the producer change in `4aa1f64f3`.
- Not run, because the build gate failed: `sync-storybook-inventory.mjs --write`, the post-write `--check`, and the final coverage pass over a fresh index.

Unblock: the owner of `src/shared/components/AzureDeploymentPoolFields.js` should reword the comment so it contains no literal `<select` tag, for example "native select". Then rerun the canonical chain: generator and `--check`, `storybook:build`, sync `--write` and `--check`, and coverage `--mode inventory`. This report does not change the producer, the story harness, `.storybook/**`, or any other code.

Counts are unchanged from the last reconciled inventory: 209 surfaces, 1242 scenarios, pendingRows 509, retainedApprovedRows 174, pendingReferences 1533. The 44px deployment-mode height is still unverified in a browser; the failing-geometry record above (436x18) is the only measured evidence, and no PASS is claimed from source or happy-dom.

## Canonical chain after the comment correction, #2744

The blocker above is resolved. The only producer change is the wording of one JSX comment in `src/shared/components/AzureDeploymentPoolFields.js` line 50: "a native <select>" became "a native select element". The executable AST is unchanged from `4aa1f64f3`, and no transform, harness, markup, sizing, handler or test changed. That comment token was the trigger for the build-time duplicate `V5NativeSelect` import.

Results, run with the private credential-free env at this head:
- `node scripts/gen-v5-stories.mjs` exit 0 (209 surfaces, 1242 scenarios); `--check` exit 0. No generator output changed.
- `pnpm run storybook:build` exit 0.
- `node scripts/sync-storybook-inventory.mjs --write` exit 0; `--check` exit 0 (pendingRows 509, retainedApprovedRows 174, pendingReferences 1533, runtimeStatus pending).
- `node scripts/check-storybook-coverage.mjs --mode inventory` exit 0: "Storybook inventory valid; pending rows remain unapproved and no coverage is claimed."

Measured against `4aa1f64f3`: 683 row IDs, 1047 scenario IDs and all review statuses and approved classifications unchanged; 0 removed. The manifest diff in `tests/e2e/storybook-surfaces.json` changes exactly two values: the `sourceSha256` of the `src/shared/components/AzureDeploymentPoolFields.js#AzureDeploymentPoolFields` row, and `inventoryReconciliation.sourceCensusSha256`. No other field changed, and no story-source hash changed. Pending status and approvals are untouched. No runtime PASS, browser check, Vitest run or approval is claimed. The 44px height remains unverified in a browser.
