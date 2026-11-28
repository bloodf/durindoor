# Per-combo prompt UI (#5433)

Both current ComboFormModal variants show and edit canonical `combo.customPrompt` through the shared design-system Textarea. A blank or missing value inherits the global combo prompts in their saved order, so the save payload omits `customPrompt` and existing exact create/edit bodies stay unchanged. A trimmed nonblank value is that combo's own prompt. Clearing a stored prompt sends `customPrompt: null`. The textarea keeps the typed draft, including surrounding spaces, until submit. Save does not read or write `comboStrategies.customPrompt` or `smartInstructions`, and it does not reorder `settings.comboPrompts`.

Returned `{ ok: false }` and a thrown save keep the draft, show an alert, and allow the same Save button to retry. The field and submit control stay disabled while the save is pending. The shared form continues to accept its existing callback with no result; the dashboard form retains its `{ ok }` callback contract.

## Runner failure, not a product change

Attempt 1 head `c7d79cf4566ca6780401646867e85bf5d4d0ac39`: checks exit 1. `tests/unit/v5-int-08-model-picker.test.js` assertion `preserves model ordering, capability names and save payload` expected `{ name: "pre-example", models: ["b", "a"], capabilities: {} }` and received `customPrompt: null`. This candidate omits the field on blank inherit instead of editing that assertion.

Attempt 2 head `55dce41a89dddf761f49d0838befd46feb97c743`: checks exit 2, `/bin/sh: 1: Syntax error: "(" unexpected`, about 10ms. Parent identified that as the log-retention wrapper quoting error. Parent corrected shell quoting in supported project config, validated `sh -n`, and verified success-0/failure-7 fixture exit propagation with private retained logs. The corrected configured check still invokes `sh scripts/checks.sh unit`; its coverage and exit propagation are unchanged. This commit does not change the wrapper, the selector, the gate, or the three flagged tests. Those test-weakened edits are not repeated.

Earlier c155/a525 lost-assertion failures are separate, unresolved parent-gate findings. This recovery does not claim they passed.

## Evidence

Happy-dom mounts both real forms with ReactDOM `act` and Testing Library DOM. Model selection and the UI-version flag are stubbed. Field, modal, and button primitives are real. HTTP is mocked. Reopen uses the mocked callback state, not storage or a server. This is not proof that migration 39 persists the column.

Historical candidate `5f9c4b100c4b2392ad4d46f92c4c0ae99690d189` receipts, private `env -i` HOME/DATA_DIR/TMPDIR/cache, from `tests/`:

- `timeout 295 node node_modules/vitest/vitest.mjs run unit/combo-custom-prompt-ui-5433.test.js unit/v5-int-08-model-picker.test.js unit/ui-production-shared-domain.test.js --maxWorkers=2` exit 0, 3 files, 30 tests, 9.22s.
- `timeout 295 node node_modules/vitest/vitest.mjs run unit/v5-int-09-combos.test.js unit/combos-modal-spacing.test.js --maxWorkers=2` exit 0, 2 files, 20 tests, 14.80s.

## Current gate recovery

Base `accc2571b46e64e9dc6dfcf7375eedf5790c147c`. Reused the prior candidate's five owned files and unchanged 18-case regression. The prior candidate failed `lint:anti-slop` at shared-field lines 6, 12, 14 and 19 (`no-runtime-typeof`). Each form now normalizes the API's missing nullable prompt to null at its input boundary. The shared field takes a string draft; the save helper takes that draft and a nullable stored string, without runtime type probes.

First local command: `cd tests && timeout 295 node node_modules/vitest/vitest.mjs run unit/combo-custom-prompt-ui-5433.test.js --maxWorkers=2`, exit 1 before collection, `MODULE_NOT_FOUND` for `tests/node_modules/vitest/vitest.mjs`. Narrow inspection confirmed missing test dependencies; no assertion failed. Private offline frozen installs exited 1 (`ERR_PNPM_NO_OFFLINE_META` for pnpm metadata); the frozen online test install then exited 0. No dependency manifest or lockfile changed.

Current checks used private `env -i` HOME/DATA_DIR/TMPDIR/cache and no credentials:
- The unchanged focused command above: exit 0, 1 file, 18 tests. Both actual forms cover create/edit, legacy omission, inherited null, trim, clear, unchanged, mocked reopen, pending and error/retry.
- `timeout 295 pnpm run lint:anti-slop`: exit 0, 0 diagnostics across 3514 files. Discarded the generated bundle's local path-only change.
- `timeout 295 node node_modules/eslint/bin/eslint.js src/shared/components/ComboFormModal.js src/shared/components/ComboPromptFields.js 'src/app/(dashboard)/dashboard/combos/components/ComboFormModal.jsx'`: exit 0.
- `git diff --check`: exit 0.

## Still required

Normal native parent checks on the committed head remain required. Storage 39 integration and joint server/runtime persistence remain required. Final browser and Storybook checks (keyboard, focus, 375px, error and pending) remain required and were not run. No full suite, build, server, preview, or Docker was run.
