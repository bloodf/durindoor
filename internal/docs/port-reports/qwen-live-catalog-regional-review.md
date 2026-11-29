# Qwen regional gateway catalog review

Refs #2034. Source: OmniRoute #21443 at `1ef0cc746eb9933c255d9efc53de4dfb124457a0` (MIT), regional roots and DashScope chat classification already ported in `open-sse/config/qwenCloud.js`.

The gateway now registers `qwen-cloud` in the existing live resolver map. The selected connection supplies its API key, region and proxy. Qwen joins the existing caller-scope selection condition so an out-of-scope first account cannot supply another account's catalog. Only the two fixed DashScope origins are reachable. Requests refuse redirects and accept only the existing validated catalog schema. Known non-chat rows are filtered; vision, omni and uncertain audio chat rows remain. Reported metadata is preserved without adding prices or guessed capabilities. The OAuth `qwen`/`qw` identity is unchanged; the API-key provider remains `qwen-cloud`/`qwc`.

The root `/v1/models` route carries its caller signal through the existing options object. Only Qwen receives the optional resolver context. Every other live resolver still receives exactly `(connection, guard)` and retains its existing catalog helper, identity, cache and proxy handling. Authentication and genericBearer cookie exclusion are untouched.

Two shared layers were inspected: `modelsInFlight` in `modelListCore.js` and `flights`/`lastGood` in `catalogDeadline.js`. Attaching a caller signal to either shared promise would let caller A cancel caller B. Signal-bearing list builds therefore run separately. Their Qwen lookup is caller-owned, bounded by the existing three-second list wait plus its own eight-second resolver ceiling, and never enters shared pending or last-good storage. Signal-free Qwen callers retain the existing catalog helper. Other providers continue using that helper even in signal-bearing builds. No shared deadline helper or cache implementation was changed.

Verification uses synthetic accounts and mocked network responses through the real gateway route and live-list implementation. It covers Global and Beijing key/origin/proxy selection, metadata, non-chat filtering, malformed/error bodies, redirects, a stalled body, independent concurrent caller cancellation, and an unrelated resolver's argument contract. Existing provider-live-discovery and OpenRouter catalog tests are regression controls. No live account or current provider availability has been verified. No public activation, OAuth change, push or merge is part of this unit.

Commands run in a unique private credential-stripped `/var/tmp` environment through `run-isolated-evidence.py`, with borrowed dependencies used read-only, no installation, a 295-second outer ceiling, and two Vitest workers. Initial test failures came from the new mock intercepting unrelated keyless calls and its one-second startup wait; the mock and wait were corrected. The two-account control then exposed missing Qwen caller-scope selection; the existing selection condition was extended for Qwen only. Final results are recorded below after completion.

Final scoped result: 3 files passed, 46 tests passed (11 Qwen gateway controls, 10 unchanged provider-live-discovery controls, 25 unchanged OpenRouter catalog controls). Scoped ESLint over all four JavaScript files and `git diff --check` exited 0. No full-unit, browser or e2e suite was run.

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/qwen-cloud-live-catalog-region.test.js && test -f unit/provider-live-discovery.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/qwen-cloud-live-catalog-region.test.js unit/provider-live-discovery.test.js unit/openrouter-free-catalog.test.js --maxWorkers=2'
```

## Bounded continuation

The continuation gate found a conditional empty-object spread in Qwen capability enrichment. Capability fields now merge through an explicit assignment, retaining provider-reported fields after derived metadata. The real gateway regression also checks a provider-reported output-token limit. No lint rule, baseline or unrelated provider behavior changed.

Recovered only the five Qwen-owned paths from source commit `6ec093095686738e0ffac1a7976283ede20cf4bc`, which is the parent of preserved candidate `134504d41006519b4a18f0ffd6044a5c66def997`, onto integration base `e5a800b9e7381836e69179df53c335fbaa95edbf`. The preserved candidate's later demo changes belong to the demo dependency and were not recovered here. The integration base already includes that dependency. The prior gate rejected outside-path demo changes and timed out in broader checks; its focused evidence pass does not establish PR readiness. The protected provider-readiness and provider-live-discovery tests remain unchanged. No sibling-key, demo, auth or shared deadline-helper edits are included. Fresh scoped evidence is reported against the resulting commit in the continuation handoff.
