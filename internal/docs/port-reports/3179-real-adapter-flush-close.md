# 3179 real adapter flush and close control

Status: **not run**. The requested frozen source head is `f2a98ff150eab0c7b55e7c86db534a20542a575a`, with comparison base `90b52e06ffd666b7929554211474d01588f6b1f8`. This checkout started at `1b203c27f414125e39b665cfc858d846576166cd`. Git could not retrieve the frozen head: `upload-pack: not our ref f2a98ff150eab0c7b55e7c86db534a20542a575a`. Therefore this is not verified frozen-head evidence.

The proposed control uses the real request-detail repository, driver, migrations and SQLite adapter. It creates a unique directory below the isolated runner's `DATA_DIR`, saves one literal detail below the batch threshold, checks that it is still pending, awaits repository disposal and adapter flush, closes the handle, and reopens the database to read the literal values through the repository. It checks the real handle's closed state for `node:sqlite` or `better-sqlite3`. The actual adapter and Node version would be printed on a successful run. No adapter or runtime has passed this control yet. Other adapters are outside the control's scope.

The recorded sequence would show the order imposed by this test's explicit awaits. It would not prove that production shutdown awaits those operations, that process exit waits for asynchronous listeners, or that production loses data. No signals or process exit are used. The nine existing ownership controls are unchanged and also did not run. The private runner sets HOME, DATA_DIR, temporary directories and caches under a unique `/var/tmp` directory and strips credentials. The test checks its database path, but without a completed run or filesystem tracing it cannot establish that no writes occurred outside private directories.

## Attempted evidence

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/shutdown-real-adapter-flush-3179.test.js && test -f unit/request-details-shutdown-ownership.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/shutdown-real-adapter-flush-3179.test.js unit/request-details-shutdown-ownership.test.js --maxWorkers=2'
```

The command exited 1 before collection on Node.js v24.22.2: `Cannot find module '.../tests/node_modules/vitest/vitest.mjs'` (`MODULE_NOT_FOUND`). No dependencies were installed, repaired or linked. Supply the frozen source and declared dependencies through the isolated gate and rerun the exact command before treating the control as evidence.
