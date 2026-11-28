# Provider-models demo contract

Integration base: `3218f3bdca64b26cc37441c4092ccfb593fe0e3f`.
Implementation and test head: `281dffb51fc49ccc122a543ba63d6c088fa2b3e5`.
This report is a subsequent documentation commit.

The demo router now implements GET and PATCH `/api/provider-models` using its in-memory store. GET returns explicit records, visibility buckets and the provider default. Defaults inherited from settings do not create model rows. PATCH supports global and scoped visibility, legacy `isHidden`, canonical provider aliases and node identities. Scoped writes retain other scopes, rows and providers. Model IDs are trimmed and deduplicated; unrelated disabled, custom and enabled model data is retained. Invalid bodies, providers, model IDs, modes and modalities return 400 without a write. Nonblank arbitrary provider, model and modality strings remain accepted, as in production.

The production route uses its database and management authorization; the demo uses neither. The demo transport passes malformed JSON as a string, yielding `Invalid body`, while production reports `Invalid JSON`. No live provider or browser behavior was exercised.

## Evidence

A private snapshot of the integration base used frozen root, CLI and test dependencies installed into an explicit private pnpm store. Each command ran with a private credential-stripped environment, a 295-second outer ceiling and at most two Vitest workers.

Before the handler change, the new test and unchanged route census ran with:

```sh
cd /var/tmp/demo-continuation-3218/tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/website-provider-models-demo.test.js unit/website-demo-contract.test.js --maxWorkers=2
```

The run failed: 31 tests failed and 2 passed. The new test reported `GET /api/provider-models must be registered: expected null not to be null`; the census reported the missing route. After the handler change the same command passed all 33 tests. The census file's Git blob remained `b38c407889b4a28816c8960545eb7e4d2ae1736c`, identical to the base.

The earlier scoped gate reported a 30-second failure at `provider-readiness-switch.test.js:262`. On the current integration snapshot, the following isolated reproduction passed all 16 tests without a timeout change:

```sh
cd /var/tmp/demo-continuation-3218/tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/provider-readiness-switch.test.js --maxWorkers=2
```

The source checkout's first focused invocation failed before collection because `tests/node_modules/vitest/vitest.mjs` was absent. The isolated run above supplied the evidence instead. `git diff --check` passed. The full scoped gate and independent review are not claimed here. Browser and visual acceptance are deferred to the owner.

The subsequent unit gate rejected head `af1016090988911baff9a8ea0659736c21a7c4a1` in its checks step, although the displayed selected-test batch passed. An isolated `pnpm run lint:anti-slop` reproduced two `no-conditional-empty-object-spread` errors in the demo handler's record and row copies. The copies now use conditional object literals with the same own-property behavior. The isolated anti-slop check then passed with zero diagnostics, and the focused contract command again passed all 33 tests. The full gate has not been rerun here.
