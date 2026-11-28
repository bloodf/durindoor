# 5203 API-key saver editor

The current Keys page reuses the endpoint policy fields and draft helpers for create and edit. Token saver controls use the existing Checkbox component and dashboard tokens. Leave custom savers off to inherit global settings; enable custom savers to choose the master switch and RTK, Headroom, Caveman and Ponytail independently. Turning the master switch off keeps module choices for later. Returning to inheritance explicitly clears the saved saver.

Create sends the canonical nested policy. Edit sends the top-level adapter only after saver controls change. Other policy edits omit the saver. The API patches the existing policy, preserving unknown outer fields, limits and access rules. No store or column was added. Malformed saved savers block policy editing instead of becoming inherited settings.

Focused interaction evidence and remaining acceptance are recorded below after execution. Runtime dispatch wiring remains a separate queued unit. Final actual browser and Storybook verification remains required; neither was run in this unit under the interim owner restriction. Stories and inventory are intentionally unchanged.

## Verification

Base `1420a2234f74519a8a88ddb48cf57761619357b7`. No full suite, build, browser, server, preview or Docker was run.

- `cd tests && timeout 295 node node_modules/vitest/vitest.mjs run unit/key-saver-editor-ui-5203.test.js unit/dashboard-api-key-policy.test.js unit/key-token-saver-policy-5203.test.js --maxWorkers=2`: exit 0, 3 files, 24 tests. Evidence `/var/tmp/dd-orq.7vLKWJ/result.log`. The 10 new interaction cases mount the real Keys page and access editor with ReactDOM/act and Testing Library, call real POST/PUT adapters over mocked HTTP and a private in-memory DB boundary, and exercise the real resolver. Existing storage tests use disposable DATA_DIR. No real client or provider is called.
- Scoped `timeout 295 node node_modules/eslint/bin/eslint.js --max-warnings=0` on the four changed source files: exit 0. Evidence `/var/tmp/dd-orq.9A8VJN/lint.log`.
- `git diff --check`: exit 0.

First command failure on the base SHA: the prescribed single-file Vitest command exited 1 before collection, `MODULE_NOT_FOUND` for `tests/node_modules/vitest/vitest.mjs`. This worktree had no dependency links. Local ignored links to the existing parent root/tests installs corrected resolution without changing dependencies. The next run collected six cases and failed four accessible-name assertions because the switch hint was included in its name. The control now has an explicit accessible name; the narrow legacy cases passed before the expanded run. The expanded run then passed 9/10; its pending assertion found that the fieldset disabled native interaction but did not pass disabled styling to Checkbox. Passing the pending state explicitly fixed the narrow pending case, followed by the passing 24-test scoped run. No selector or gate was weakened.

The first scoped ESLint attempt exited 2 before linting because the parent's pnpm-linked eslint-config-next could not resolve `next/dist/compiled/babel/eslint-parser`. Supplying the existing root node_modules through NODE_PATH resolved the parser; no dependency files were changed.

## Remaining acceptance

The current Keys page's create/edit buttons have no pending-submit lock. That existing handler belongs to `src/app/(dashboard)/dashboard/keys/KeysPageClient.jsx`, outside this unit's owned files. Its pending protection and malformed-success response handling need the Keys-page owner. The owned model-access editor now guards duplicate submission, disables saver controls while saving, retains choices on errors, exposes a retryable alert, and rejects malformed success responses.

Runtime propagation through direct, nested, fusion and retry dispatch remains the separately queued runtime unit. Header-off precedence and Cursor's single pretranslation pass still need runtime acceptance. This UI change does not establish whole-5203 completion.

Final actual browser and Storybook batch acceptance is outstanding, including keyboard/focus, phone-width layout and unhappy paths. The static `timeout 295 node scripts/check-storybook-coverage.mjs` gate exited 1 with stale source hashes for `src/app/(dashboard)/dashboard/endpoint/ApiKeyModelAccessModal.js#ApiKeyModelAccessModal` and `src/app/(dashboard)/dashboard/endpoint/components/ApiKeyPolicyFields.js#ApiKeyPolicyFields`, plus stale component dependency hashes in their scenarios. Stories/inventory were not edited and the gate was not bypassed. Exact additional failures: `src/app/(dashboard)/dashboard/endpoint/ApiKeyModelAccessModal.js#RuleListRegion: stale source hash` and `src/shared/components/TokenSaverPolicyFields.js#TokenSaverPolicyFields: missing manifest row`. Inventory evidence is `/var/tmp/dd-orq.d9jKDQ/storybook-inventory.log`. The final authorized inventory batch must classify the new shared component and refresh the affected scenarios.

## Gate correction

At `67cdca0c80da2eff67abf9db5aa323e02a3f5dfe`, `pnpm run lint:anti-slop` reproduced exit 1 with two `no-conditional-empty-object-spread` errors, in the draft serializer and access-editor request body. First reproduction evidence: `/var/tmp/dd-orq-fix.8UvBa2/anti-slop.log`. Both now build a payload and conditionally assign `tokenSaver`; omission and explicit-null behavior are unchanged. The existing rule already enforces this pattern, so no rule, selector, baseline or gate was changed.

Narrow two-file oxlint check: exit 0, `/var/tmp/dd-orq-fix.Flr2kq/narrow.log`. Exact rejected command `timeout 295 pnpm run lint:anti-slop`: exit 0, zero diagnostics across 3507 files, `/var/tmp/dd-orq-fix.rgoc6G/anti-slop.log`. The generated plugin bundle was restored after the check; it is not part of this correction. All commands used a private credential-stripped environment. Browser/Storybook and runtime acceptance remain outstanding as recorded above.

Focused behavior regression command: `cd tests && timeout 295 node node_modules/vitest/vitest.mjs run unit/key-saver-editor-ui-5203.test.js unit/dashboard-api-key-policy.test.js --maxWorkers=2`, exit 0, 2 files and 17 tests passed. Evidence: `/var/tmp/dd-orq-fix.zdn2N5/tests.log`. `git diff --check` also passed.

## Runner-only checks failure

Qualified product head `95993daa594f4f59af7ab3f2bad457daf6b91c9a` kept the same editor, serializer and assertions. Its native gate evidence passed: `unit/key-saver-editor-ui-5203.test.js`, 10 tests, exit 0. The following `checks` step exited 2 in 7ms with `/bin/sh: 1: Syntax error: "(" unexpected`. The retry did the same in 8ms. `scripts/checks.sh` did not start, so this was not a product, lint, selector or assertion failure.

Root identified that failure as the parent project log-retention wrapper quoting `(` in changed paths. The wrapper is corrected through supported project config. `sh -n` and smoke executions now return success 0 and failure 7 with the exact exit and retained logs. The `scripts/checks.sh unit` command and its coverage are unchanged. This unit does not edit that wrapper, `scripts/checks.sh`, selectors or tests to compensate. No broad checks retry was run from this author session. Native checks on this replay should qualify the same product diff. Browser, Storybook and runtime acceptance remain outstanding.
