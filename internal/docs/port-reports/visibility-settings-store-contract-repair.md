# Visibility settings store contract repair

The provider visibility default now reads and patches `combosOnlyProviders` through the existing `requestSettings` bridge in the shared settings store. Reads remain forced and uncached. Alias/node normalization still removes only the selected provider; foreign defaults retain their original entries and order. HTTP error details still reach the alert, and successful writes still reload provider-model visibility before showing success. Mounting still reads provider-models in both legacy and V5 views.

Source triage inspected at `45b1cf651e6f40b60e05af14008c891d3eccf8c3:internal/docs/port-reports/private-integration-unassigned-contract-failures.md`. That report compares candidate `c6e3270402e1011d4b303afff8ceeedfa665fc5d` with main `795f37e414a149fae28531bc486e1918eda96320`.

The provider-detail test now requires exactly one GET `/api/provider-models?provider=openrouter`, independently of its insertion among the other effects. No product contract requires its position relative to auto-sync. After excluding only that separately proven request, the original literal 15-request sequence remains exact and ordered. The literal connection PUT and strategy PATCH assertions are unchanged. Their execution has not been verified here.

The visibility component suite exercises the real settings store with mocked HTTP, spies on store reads/writes, checks readback, preserves foreign defaults and normalized aliases, and covers settings GET/PATCH failure details and retry. The empty direct-settings-call census test is unchanged.

## Evidence

No dependencies were installed, repaired, relinked, borrowed or deleted. Root and tests node_modules are absent. Both commands below exited 1 before test collection because the local Vitest entry point is missing. No assertions executed, so this report claims no passing suites or visual acceptance.

Required three-suite command:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/provider-detail-split.test.js && test -f unit/review-r-settings-callers-b.test.js && test -f unit/parity-visibility-dashboard-controls.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/provider-detail-split.test.js unit/review-r-settings-callers-b.test.js unit/parity-visibility-dashboard-controls.test.js --maxWorkers=2'
```

Existing production visibility suite, with browser test names excluded per owner instruction:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/visibility-dashboard-production-controls.test.js --maxWorkers=2 -t "^(?!chromium fixture)"'
```

Both produced:

```text
Error: Cannot find module '/home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-fix-visibili-ec65e0713c5a03e2/tests/node_modules/vitest/vitest.mjs'
```

The prescribed wrapper executes with a credential-stripped allowlist environment, private `/var/tmp/durindoor-evidence-*` HOME, DATA_DIR, TMPDIR, caches and pnpm store. No package manager ran, so no `--store-dir` installation was needed. `git diff --check` passed. Browser, e2e and full inventory checks remain owner-deferred. No live settings, service, production, GitHub, push, merge or frozen-head changes occurred. The separate visibility demo follow-up is untouched.

## Gate correction

The external gate reported 3 failing assertions in the component suite, with the provider-detail and settings-caller suites passing. The component test installed spies on a Zustand state object. A store update copies those action references to a new state object. Restoring spies on the old object does not restore the copied references in the current state, so later cases can inherit earlier spy calls. The fixture now captures the original store actions once and explicitly restores them before and after each case. No assertion was removed or relaxed in this correction.

The earlier line-removal flags correspond to replacing direct settings HTTP calls with the store bridge, extending the fake settings server to return the saved settings, extending test cleanup, and separating the one visibility GET from the exact prior 15-request sequence. Existing model-save, foreign-default and literal connection PUT/strategy PATCH assertions remain present. The direct-settings census remains unchanged.

After the fixture correction the exact required three-suite command above was attempted again and exited 1 with the same missing local Vitest module error before collection. Dependencies remain untouched. This correction still requires execution in the gate's prepared environment; no local passing-test claim is made.
