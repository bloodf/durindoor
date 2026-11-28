# Frozen #5829 existing-contract verification

Frozen source: `fcffbb93c39f2fdf255297c288e13c67202424f3`. Local head: `8a5acfe7457d924272e2e4420bfb3108f0b2f963`. The recorded source/local comparison is in [frozen unresolved evidence 07](9router-freeze-unresolved-evidence-07.md). This is a scoped check of the existing implementation, not a new upstream comparison or a whole-PR closure.

## Fixtures and coverage

- `tests/unit/review-t-startup-tasks.test.js` calls the actual task runner with three tasks. It asserts that the first and last run despite the middle loader failing, and that the warning includes the task name and error.
- `tests/unit/port9r-runtime-startup-2764.test.js` mocks `initializeApp`, calls the actual bootstrap directly, and asserts a failed initialization can be retried, concurrent calls share initialization, and direct edge and production-build calls skip initialization. It also checks the MCP bridge export.
- `tests/unit/frozen-existing-contract-5829.test.js` calls the actual `register()`, Node startup dispatch, task runner and bootstrap without importing layout. It observes one initialization after a module reload and exercises edge, production build, export, static, DurinDoor build and npm build skip contexts through the hook. The initialization service, settings repository and other service/scheduler boundaries are mocked. The settings mock also confirms that the second Node startup task dispatch has reached its external boundary before the once assertion. No service, process, port or network is started and no settings polling or production data is used.

The hook cases fill a gap in the existing suites; they do not establish live startup, full deployment behavior or complete parity. The recorded comparison retains the existing ownership and policy decisions. No product gap is demonstrated by this unexecuted test.

## Execution

**Not run:** all three selected suites. The prescribed isolated command exited 1 before test collection because `tests/node_modules/vitest/vitest.mjs` was missing. No assertion passed or failed. No dependencies were installed or repaired.

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests || exit 1; test -f unit/review-t-startup-tasks.test.js && test -f unit/port9r-runtime-startup-2764.test.js || exit 1; set -- unit/review-t-startup-tasks.test.js unit/port9r-runtime-startup-2764.test.js; if test -f unit/frozen-existing-contract-5829.test.js; then set -- "$@" unit/frozen-existing-contract-5829.test.js; fi; timeout 300 node node_modules/vitest/vitest.mjs run "$@" --maxWorkers=2'
```

Output: `Error: Cannot find module '.../tests/node_modules/vitest/vitest.mjs'` (`MODULE_NOT_FOUND`, Node.js v24.22.2). The evidence wrapper creates a private `/var/tmp` HOME, DATA_DIR, TMPDIR, caches and store and starts the child with a credential-stripped environment. The frozen gate must supply dependency setup before the command can provide a test result. Live providers, browser, e2e, full suite, Docker and Actions were not run.
