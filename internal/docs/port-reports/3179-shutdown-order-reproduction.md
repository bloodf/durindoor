# Frozen #3179 shutdown ordering investigation

Local head: `4e157f0fe9fd0f56319cdb30bfb10155ff2a44e4`. Frozen source head: `f2a98ff150eab0c7b55e7c86db534a20542a575a`. Comparison base: `90b52e06ffd666b7929554211474d01588f6b1f8`. The supplied immutable comparison was retrieved directly; no current upstream source was consulted.

No runtime reproduction is claimed. The prescribed isolated test command could not start because `tests/node_modules/vitest/vitest.mjs` is absent. Neither the proposed test nor the existing request-detail ownership control ran. No dependencies were installed, linked, or repaired. The test file is unverified and contains no expected-failure assertion.

The frozen comparison adds a shutdown coordinator that awaits priority groups and uses `Promise.allSettled`, then calls `process.exit`. The local shutdown route awaits MITM cleanup and schedules `process.exit(0)` directly. The local request-detail repository registers an asynchronous exit listener and has an explicit disposal method that awaits buffered writes. These source observations alone do not establish the outcome of a real shutdown, adapter close ordering, or flusher failure isolation.

The proposed test invokes the real exported shutdown route and request-detail repository. It mocks authorization headers, MITM cleanup, scheduling, process exit, settings, and the database adapter. Its exit mock invokes only the repository's registered exit handler synchronously; it does not simulate all Node process listeners or an adapter close. A delayed adapter boundary makes the pending write observable. A separate case checks that a MITM cleanup failure blocks scheduling and exit. These assertions have not run. Failure isolation across real cleanup participants and safe MITM settings behavior remain untested; this path does not expose a shared flusher registry. No signal, service endpoint, live provider, or real data is involved.

The next step is to supply the isolated gate's dependencies and run the exact command below. If it passes, evaluate the observed pending-write order and add a narrowly scoped expected-failure assertion only after verifying the real behavior. A separate real cleanup path is needed to establish whether a failure prevents another cleanup operation, and adapter close ordering needs an actual adapter boundary. Preserve the existing MITM and handoff behavior and the request-detail ownership control when considering any subsequent implementation.

## Attempted validation

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/frozen-shutdown-order-3179.test.js && test -f unit/request-details-shutdown-ownership.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/frozen-shutdown-order-3179.test.js unit/request-details-shutdown-ownership.test.js --maxWorkers=2'
```

The command exited 1 before collection with `Error: Cannot find module '.../tests/node_modules/vitest/vitest.mjs'` (`MODULE_NOT_FOUND`, Node.js v24.22.2). The runner provided the private, credential-stripped environment. No full suite, browser, e2e, production data, or service was used.
