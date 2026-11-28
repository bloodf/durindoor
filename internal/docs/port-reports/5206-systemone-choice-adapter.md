# Frozen 5206 candidate-choice runtime adapter

Backend adapter only. Whole 5206 remains incomplete. No live, parity, main shipment or release claim.

Exported caller signature:

```js
routeSystemOneCandidates({
  body, models, canonicalComboName, settings, context,
  enabled = false, model = "oc/jev-1.13-free", timeoutMs = 8000,
}) // Promise<string[]>; caller cancellation rejects with AbortError
```

`context` is mandatory trusted server state containing `request` with its original abort signal, admitted `apiKey`, admitted `apiKeyId`, and the selected classifier `connectionId`. The caller must supply the admitted candidate pool and canonical stored combo name. It must pass configured `enabled`, classifier `model`, and `timeoutMs`, never values extracted from the untrusted body. A missing selected connection skips classification. The request body supplies only bounded prompt text.

Instructions come exclusively from `settings.comboStrategies[canonicalComboName].smartInstructions`. No settings are written. The adapter resolves the default or configured classifier through `getModelInfo`, enforces the admitted API key's resolved classifier model policy, and uses canonical quota-preflight credentials with strict and preferred connection identity plus tenant scope. Canonical auth owns refresh. Only that selected connection can dispatch. Effective proxy options come from those credentials through `resolveCredentialProxyOptions`; the adapter has no retry or direct-egress fallback. Transport uses `handleSystemoneCore` without public HTTP or a new admission handler. Credential and routing policy copies protect caller-owned state against downstream mutation.

One deadline covers model resolution, policy, credential acquisition, transport and answer decoding. The canonical connection timeout resolver validates configured milliseconds; the adapter caps them at 8000. It links original cancellation, clears its timer and listener, and aborts unfinished transport on exit. Auth's shared quota refresh retains its canonical lifecycle. Failure messages are discarded, never logged or surfaced. Invalid or outside choices preserve original order. Valid choices promote only original candidates, preserving duplicate membership.

The next unit must hand off at the existing top-level combo routing point after admission, canonical-name resolution and candidate model-policy filtering, before ordered fallback dispatch. Pass the current immutable body, filtered candidate array, settings snapshot and selected classifier connection identity with the admitted API-key scope and request signal. Consume only the returned ordering; rethrow AbortError instead of dispatching a fallback. Nested combo routing needs the same trusted context and settings snapshot threaded into its existing recursive call, its own canonical combo name and admitted candidate pool. Do not reconstruct context from nested body fields or rerun admission. The caller must preserve its existing task classifier and native usage/billing controls; classifier usage accounting remains caller integration work.

Caller wiring, settings configuration and UI remain required and are outside this unit. Candidate admission remains the caller's responsibility; classifier admission is checked here.

Focused verification uses actual adapter calls with mocked credential, model-policy and native transport boundaries. No provider network or credentials are needed. Run anti-slop before the two focused Vitest files with at most two workers and a private environment. Exact results are recorded by the worker handoff.

Verification commands, all run with `env -i`, private HOME/DATA_DIR/TMPDIR/cache, no provider or publisher credentials:

```sh
timeout 295 pnpm -C tests install --frozen-lockfile
timeout 295 pnpm run lint:anti-slop
cd tests
timeout 295 node node_modules/vitest/vitest.mjs run unit/systemone-choice-adapter-5206.test.js unit/smart-router-instructions-5206.test.js --maxWorkers=2
```

The initial focused run could not load Vitest because test dependencies were absent. The frozen install passed. Subsequent anti-slop passed with zero diagnostics; the focused gate passed both files, 41 tests total, including 18 actual adapter tests and 23 existing foundation tests. Existing assertions were unchanged. The generated anti-slop bundle path-only change was restored and is excluded from the commit. No full suite, build, browser, service, live provider request or deployment was run.
