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
