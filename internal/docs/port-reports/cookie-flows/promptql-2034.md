# PromptQL cookie flow (#2034)

## Current scope and status

The three original cases and all 26 previously passing cases remain ordinary tests. The public-route block uses `tests/unit/helpers/cookiePublicFlow2034.js` unchanged: real authenticated operator pairing, import handlers, isolated SQLite, public OpenAI and Anthropic routes, registry selection, executor, stored client keys and strict proxy-pool selection. Browser capture and external vendor network are synthetic; operator permission checks are the narrow mocked boundary. No live sign-in, real cookies, vendor availability, real proxy transport or accounting completeness is claimed.

The authorized product repair touches only `open-sse/executors/promptql.js`. The initial change also touches the own suite and this report. The subsequent request to fix the rejected gate authorizes correcting the conflicting refusal fixture in `tests/unit/review-x-executor-dispatch-gaps.test.js`. No shared handler, fixture, registry, baseline, parser, HAR-expiry or chunk product code changed. Full local CI and independent review remain later qualification, outside this unit.

## Frozen source and fallback semantics

Read only the existing cache at project `.orq/orders/upstream-source-cache-2034/omni`, using `GIT_NO_LAZY_FETCH=1 GIT_OPTIONAL_LOCKS=0 git show 4265bb2ad5477450a07d3a43ea33a62c6c874878:open-sse/executors/promptql.ts`. That blob is `883a33dfe422585f4cd186a3d081a5b3395584fb`. No upstream network fetch or post-freeze source was used. Attribution remains OmniRoute, MIT, at the registry's existing pin.

The source's new-thread branch catches every `StartThreadWithModel` error and sends `StartThreadRoomless`. Its GraphQL reader throws for non-JSON bodies, HTTP failures and GraphQL errors. Thus the source proves that broad fallback exists; it does **not** prove that generic 400/5xx, parse errors or disconnects refused billable work. The local repair deliberately narrows this behavior. Catalog setup may choose the default before any message send. After a model send, only HTTP 200/400 with no data and exclusively the exact GraphQL unknown-`llmConfigId` argument validation error permits the alternative mutation. This validation frame is synthetic protocol evidence, not a claim that the live vendor currently emits it. Unrecognized refusal shapes fail closed.

The real profile requires `__Host-next-auth.csrf-token` and `next-auth.session-token` from `https://prompt.ql.app`; it declares no chunk prefixes or localStorage keys. Cookie header, cURL and HAR inputs each pass through the actual parser, selected candidate, pairing/import endpoint, SQLite persistence and public dispatch. Unsupported storage/chunk forms are refused rather than silently accepted. Those tests do not change the separate HAR-expiry/chunk work.

CodeGraph 1.6.2 was unavailable (`sh scripts/codegraph.sh query promptql --limit 3 --json`); bounded checkout searches were used.

## Historical bounded reproductions and repair

The previous public-route report reproduced three defects using the shared real-route fixture and network-only vendor frames:

1. After accepted `StartThreadWithModel`, a failed HTTP 500, malformed or GraphQL-error poll returned a retryable error. A pinned request repeated `[exchange, FetchLlmConfigs, StartThreadWithModel, QueryThreadEvents]` three times; an unpinned request also submitted on the sibling account.
2. An ambiguous model mutation sent a second billable `StartThreadRoomless` before gateway retries. Ordinary unreadable HTTP 200 JSON/HTML roomless cases from native branch `orq/tp47m5/complete-cookie-flow-promptql-a1` are restored, expanded across formats, modes and pinning, without skips, expected failures or unsafe accepted output.
3. `r.json()` could wait indefinitely on an unfinished body, exceeding the fixture's 100 ms deadline until test timeout.

The executor now records potentially billable work before dispatch. Explicit mutation auth/quota refusals clear that uncertainty; polling refusals after accepted work do not. A failure while work is uncertain returns a generic redacted 502 with `upstream_outcome_unknown` and the existing trusted `claudeRequestScoped` executor flag. `chatCore` carries that flag to the account loop and outer transient wrapper. No shared allowlist extension is needed. Correlation wrappers can remove the private property from the final public Response, so integration assertions prove the contract by exact network-call counts and public error content, not by expecting private metadata on that final object.

Session-exchange and GraphQL bodies use the existing bounded reader with `MAX_PROVIDER_BODY_BYTES`, `RESPONSE_BODY_TIMEOUT_MS` and the caller's signal. Unused refusal bodies are cancelled. Poll exhaustion requires completion instead of reporting partial progress as a successful turn.

## Runtime evidence added

The expanded suite exercises both public formats, buffered and streamed, with two stored accounts and distinct strict proxies. Accepted/ambiguous failures run pinned and unpinned with a real persisted client key scoped to both accounts. Exact cookie/bearer/proxy snapshots establish one message mutation, no same-account, sibling or outer replay, no roomless second mutation, no success terminal, and no refreshed token persisted on failures. The cases cover:

- accepted start followed by HTTP 500, malformed JSON, GraphQL errors, and mixed progress/error frames;
- actual progress text on one poll followed by a failed second poll, with neither partial content nor a success terminal published;
- ambiguous mutation HTTP 500, ordinary unreadable JSON/HTML 200, generic GraphQL error, generic HTTP 400 `bad model`, and a network disconnect after send;
- the restored unreadable roomless 200 cases;
- bounded stalled mutation/poll bodies, exactly one cancellation, and no replay;
- caller abort while reading a poll body, cancellation and no replay;
- stalled exchange bodies bounded/cancelled for each of the three safe pinned prework attempts, with no message mutation;
- a proven unsupported-argument refusal that permits exactly one alternative roomless mutation;
- safe explicit mutation 401/403/429 fallback to the other account, with exact credential and proxy separation;
- real client-key authentication and stored connection scopes: each authorized key dispatches only its own connection; missing/invalid keys and a sibling-only key cannot dispatch the pinned connection; a foreign management caller cannot obtain update pairing; denied calls leave both stored rows unchanged;
- response, listing and log redaction, including synthetic client keys.

Existing cases retain pairing/update binding, each parsed input's import before dispatch, wrong-origin/expired-metadata refusal without writes, account-local refreshed tokens, and cache invalidation after updating only the paired connection. The additive client-key helper uses the shared fixture's existing request-header hook; no extension or parallel gateway harness was necessary. The authority evidence covers API-key connection scopes and the management boundary, not a separate per-human row ownership model absent from this fixture.

## Commands and results

Run root: `/var/tmp/promptql-repair.5ig1B8y4`. Each test/install/lint command uses `env -i`, explicit `PATH=/home/stormtrooper/.local/bin:/usr/local/bin:/usr/bin:/bin`, `LANG=C.UTF-8`, `CI=1`, private HOME/DATA_DIR/TMPDIR/XDG cache/npm cache/store there, and `timeout 300s`. Tests use at most two workers. Root and test dependencies were installed in this real checkout with frozen lockfiles and the private store. No credentials were passed. An initial borrowed-graph collection failed because Playwright was absent; those links were removed without repairing their target, and private installs replaced them. No package-manager operation ran against borrowed dependencies.

Commands (each prefixed by `sh /var/tmp/promptql-repair.5ig1B8y4/run`):

```sh
pnpm install --frozen-lockfile --store-dir /var/tmp/promptql-repair.5ig1B8y4/store
pnpm -C tests install --frozen-lockfile --store-dir /var/tmp/promptql-repair.5ig1B8y4/store
node node_modules/eslint/bin/eslint.js src
node scripts/build-anti-slop-plugin.mjs
node scripts/check-anti-slop.mjs
node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-promptql-2034.test.js tests/unit/promptql-import-dispatch.test.js tests/unit/promptql-provider.test.js tests/unit/review-w-promptql.test.js tests/unit/extend-cookie-public-auth-fixture-2034.test.js --config tests/vitest.config.js --maxWorkers=2
node tests/node_modules/vitest/vitest.mjs run tests/unit/provider-registration-web-batch-c.test.js tests/unit/review-x-executor-dispatch-gaps.test.js --config tests/vitest.config.js --maxWorkers=2
node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-promptql-2034.test.js --config tests/vitest.config.js --maxWorkers=2
```

Root ESLint: exit 0, 0 errors and 348 warnings. Anti-slop bundle and gate: exit 0, 0 diagnostics; no generated tracked diff. Related run: **189 passed in five files**, including the then-current 162-case own suite. The added exchange-deadline selector separately passed four cases. The initial development run's private-property expectations failed and were corrected to public behavior as described above. Final complete own suite: **174 passed, 0 failed, 0 skipped**, exit 0, 147.97 seconds. All 26 pre-existing cases are preserved and pass. Final anti-slop recheck also exited 0 with 0 diagnostics; `git diff --check` passed.

Initial protected related run: **94 passed, 1 failed in two files**, exit 1. This was an unresolved qualification conflict at the initial handoff, not a passing gate. `tests/unit/review-x-executor-dispatch-gaps.test.js:131` expects two dispatch tickets after HTTP 400 with only `errors:[{message:"bad model"}]`. The safer behavior sends once because that generic prose proves no pre-execution refusal. At that initial handoff the protected file was unchanged. The own suite explicitly tests this same generic 400 as an ordinary no-replay case.

The gate-repair follow-up applies the minimal fixture correction: the settlement-order case now receives the explicit GraphQL unknown-`llmConfigId` validation refusal (HTTP 400, no data), as exercised by the own public-route success case. Every settlement assertion remains, with additional assertions for HTTP 200 and the exact catalog/model-refusal/default-start/poll operation sequence. Generic `bad model`, generic GraphQL errors and 5xx still cannot authorize an alternative mutation; the real public-route regressions for those cases remain unchanged. No product code was changed in this follow-up.

Remaining uncertainty: mocked vendor frames establish local runtime behavior only. No live session, vendor protocol completeness or physical proxy behavior is established. The shared receipt/accounting batch owns selected unknown-cost qualification; this unit does not claim it complete. No full inventory, build, browser, live-provider traffic, push, merge or PR watch was run.


## Rejected-gate correction

The native gate reported 289 passed and one failed across the six related files. Its deletion heuristic also flagged two removed lines in the own suite: those lines were the historical comment describing the original replay gap, not tests or assertions. Both original lines are restored byte-for-byte, followed by an additive clarification that the regressions below now prove the repair. Relative to the pre-repair base, the own suite has 205 additions and zero deletions. All original 26 cases and all new safety assertions remain intact.

Follow-up run root: `/var/tmp/promptql-gate-fix.rpwH4DOR`, with a fresh private HOME, DATA_DIR, TMPDIR, caches and store, an empty inherited environment, explicit PATH/LANG/CI, 300-second command limits and two test workers. Dependencies are the existing private installation in this checkout. Commands are prefixed by `sh /var/tmp/promptql-gate-fix.rpwH4DOR/run`:

```sh
node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-promptql-2034.test.js tests/unit/promptql-import-dispatch.test.js tests/unit/promptql-provider.test.js tests/unit/provider-registration-web-batch-c.test.js tests/unit/review-w-promptql.test.js tests/unit/review-x-executor-dispatch-gaps.test.js --config tests/vitest.config.js --maxWorkers=2
node node_modules/eslint/bin/eslint.js src
node scripts/build-anti-slop-plugin.mjs
node scripts/check-anti-slop.mjs
git diff --check
```

Follow-up results: **290 passed, 0 failed, 0 skipped across six files**, exit 0, 129.83 seconds, including all 174 own-suite cases and the corrected settlement-order case. Root ESLint exited 0 with 0 errors and 348 warnings. The anti-slop bundle and gate both exited 0; the gate reported 0 diagnostics. `git diff --check` passed, and no generated tracked file changed. The earlier mocked-only and accounting limitations still apply.

## Integration 21e7ffb65 token-exchange stream status diagnosis

Integration head `21e7ffb65000ed499fae0ed0d58b61f9c976adb4` reported `bounds token-exchange bodies before any message (anthropic=true, stream=true)`: expected 502, received 200. The PromptQL executor, this suite and the shared public-flow helper are byte-identical between that head and `a8aee429ac43`.

Focused reproduction: a private root, `/var/tmp/pql2034-diag.kQeOFF`, with `git archive` trees, private HOME, DATA_DIR, TMPDIR and caches, an empty inherited environment and two workers. The dependencies are a copy of a lockfile-identical private installation. The unmodified own suite at 21e7ffb65 passed 174 of 174 cases. The failing case took 1799 ms.

Timing marks were added in a scratch copy only. In all four modes, the three exchange reads are cancelled about 100 ms after dispatch by `RESPONSE_BODY_TIMEOUT_MS=100`. No message mutation is sent, every call stays on the pinned account, and a 502 JSON head returns after 1.1 to 1.6 s. The executor adds about 100 ms per attempt. Most of the time is the 250 to 1200 ms between attempts, which is spent in chat dispatch outside the executor.

Cause: `src/sse/handlers/chat/keepalive.js` wraps only Anthropic `/v1/messages` with `stream: true` in `withEarlyStreamKeepalive` (`open-sse/utils/earlyStreamKeepalive.js`). Its default threshold is a fixed 2000 ms and no environment variable changes it. When chat handling runs past the threshold, the wrapper commits a 200 `text/event-stream` and reports the failure in-band. The other three modes have no such 2-second wrapper.

The scratch copy also added per-exchange latency. With 250 ms per exchange, the response was still a 502 at 1835 ms. With 500 ms, the head was committed at 2001 ms as a 200. The body was a `ping` followed by `event: error` with `status_code: 502`. There were still three exchanges, three cancels and no message, and the assertion failed with `expected 200 to be 502`, the same as in integration.

Conclusion: this is a scheduling race between the batched suite's event-loop or SQLite latency and the route's keepalive threshold. It is not a PromptQL protocol or status defect, a cache state or a nondeterministic vendor fixture. No product or test code changed, and every assertion remains: status 502, three cancelled exchange reads, no submitted message, no success terminal, the pinned account and the 10-second deadline. A deterministic repair needs a configurable early-stream keepalive threshold in `open-sse/utils/earlyStreamKeepalive.js` and `src/sse/handlers/chat/keepalive.js`, which are outside this unit's ownership. The status assertion should not be relaxed to accept a committed 200.

Evidence at `a8aee429ac43` came from the same private root and two workers, running the six-file PromptQL command listed above against a `git archive` tree. **290 passed, 0 failed, 0 skipped across six files**, exit 0, 127.65 seconds. The anthropic stream token-exchange case took 1551 ms. Logs are under `/var/tmp/pql2034-diag.kQeOFF`: `failed-run1.log`, `diag1.log`, `diag-lag250.log`, `diag-lag500.log` and `head-evidence.log`.

## Deterministic keepalive clock for the token-exchange deadline cases

The integration failure is a scheduling race, not a PromptQL protocol or status defect. `src/sse/handlers/chat/keepalive.js` wraps only the Anthropic `/v1/messages` stream in `withEarlyStreamKeepalive` (`open-sse/utils/earlyStreamKeepalive.js`), whose threshold is a fixed 2000 ms with no environment override. The deadline case schedules three 100 ms provider body deadlines plus two `runWithTransientBackendRetry` waits, and that retry's decorrelated jitter draws its delay from `Math.random` (`open-sse/services/transientBackendRetry.js`, base 200 ms, cap 2000 ms): the first wait lands in [200, 600] ms and the second in [200, 1800] ms. The scheduled total therefore ranges from 700 ms to 2700 ms. Whenever the jitter sum exceeds 1700 ms the wrapper has already committed a 200 `text/event-stream`, the handler's 502 can only be reported in band, and the strict fast-path assertion fails with `expected 200 to be 502`.

Measured on the unmodified suite at this head: repeating only `bounds token-exchange bodies before any message (anthropic=true, stream=true)` fourteen times produced **2 failures, both `expected 200 to be 502`** (12 passed). The committed 200 is a legitimate transport outcome of the product's own keepalive; the case is flaky only because it let the product's stochastic retry decide a transport contract.

The repair is test-scoped and touches only `tests/unit/cookie-flow-promptql-2034.test.js`. No product file, threshold, environment default, timeout, status assertion, skip or `it.fails` changed. The keepalive wrapper and the gateway are neither bypassed nor replaced: the real handler, executor, account loop, storage and retry function all still run, and only time and the approved jitter source are controlled. The shared fixture `tests/unit/helpers/cookiePublicFlow2034.js` is unchanged.

**Controlled clock.** The deadline case now runs on a controlled clock, with real timers restored in a `finally`. The pump yields with a real macrotask until the first vendor call, because the gateway's host-bound setup (request parsing, credential, proxy and account resolution) must not be charged to the clock. Charging it is precisely what let a slow host push the request past the threshold, and a naive fixed-step pump reproduced the race exactly: at a 10 ms step the cold start consumed 2000 ms of scheduled time before the first exchange. Only after the vendor is reached does the clock advance, so the elapsed time measures the scheduled delays alone. The measured scheduled elapsed is **777 ms** (OpenAI, buffered), **771 ms** (OpenAI, streamed), **789 ms** (Messages, buffered) and **769 ms** (Messages, streamed): the three 100 ms body deadlines plus the two 200 ms retry waits, plus a few tens of milliseconds of scheduler drift.

**Controlled jitter.** `Math.random` is spied for the dispatch only, after the account and API-key setup, and restored in the same `finally`. `0` selects the real lower bound (200 ms + 200 ms) for the fast path; `0.999` selects the real upper branch (600 ms + 1799 ms) for the slow path. Both are legitimate values of the same stochastic function, so the retry function, the sleep, the attempt count and the resulting status remain the product's own.

**Fast path keeps its strict contract.** The four existing `bounds token-exchange bodies before any message` cases retain every original assertion: the expected 502, the no-success-terminal check, the exact three pinned exchange calls on `alice` with `alice`'s dispatcher, the three cancellations, and the ten-second bound. One assertion is added, pinning the scheduled elapsed below the 2000 ms threshold so the case also proves the wrapper never got the chance to commit a stream. The expected status is not weakened to accept a committed 200.

**Slow path documents the second legitimate contract.** The added case `commits the Messages keepalive and reports the same 502 in band past the keepalive threshold` schedules the same failure past the threshold and asserts that the head is already committed, so the response is a 200 `text/event-stream`; the failure arrives as exactly one Anthropic `event: error` frame with `type: api_error` and `status_code: 502` carrying the `PromptQL request failed` message, after a `ping` frame; and there is no `[DONE]`, `message_stop`, `end_turn`, `usage`, `message_start` or synthetic reply. The prework contract is identical to the fast path: exactly three bounded and cancelled exchanges on the pinned account, no billable message, no replay, no account leak (neither stored row gains a refreshed token) and no secret in the response, the provider listing or the logs. The head is committed at exactly 2000 ms of scheduled time and the in-band error arrives at 2745 ms.

### Commands and results

Run root `/var/tmp/pql2034-keepalive.841066`, private HOME, DATA_DIR, TMPDIR, XDG/npm cache and a private pnpm store, an empty inherited environment, explicit PATH/LANG/CI, two test workers and a 300-second ceiling per command. Root and test dependencies were installed in this checkout with frozen lockfiles against the private store. No credentials were passed, and no borrowed dependency tree was repaired or relinked.

```sh
pnpm install --frozen-lockfile --store-dir /var/tmp/pql2034-keepalive.841066/store
pnpm -C tests install --frozen-lockfile --store-dir /var/tmp/pql2034-keepalive.841066/store
node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-promptql-2034.test.js --config tests/vitest.config.js --maxWorkers=2
node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-promptql-2034.test.js tests/unit/promptql-import-dispatch.test.js tests/unit/promptql-provider.test.js tests/unit/provider-registration-web-batch-c.test.js tests/unit/review-w-promptql.test.js tests/unit/review-x-executor-dispatch-gaps.test.js --config tests/vitest.config.js --maxWorkers=2
node node_modules/eslint/bin/eslint.js src
node scripts/build-anti-slop-plugin.mjs
node scripts/check-anti-slop.mjs
git diff --check
```

- Own suite: **175 passed, 0 failed, 0 skipped**, exit 0, 82.69 seconds. The 174 pre-existing cases are preserved; the new slow-path case is the 175th. Baseline before the change: 174 passed, 0 failed, 82.17 seconds.
- Related six-file suite: **291 passed, 0 failed, 0 skipped**, exit 0, 76.64 seconds (290 before the added case).
- Timing independence, measured by repeating the two deadline cases fourteen times on the controlled clock: **14 passed, 0 failed**, against 12 passed and 2 failed for the same case without the controlled clock. Determinism is proven by virtual scheduling rather than host saturation; no machine settings were changed and no artificial CPU load was used for the recorded evidence.
- Root ESLint: exit 0, 0 errors and 348 warnings. Anti-slop bundle and gate: exit 0, 0 diagnostics across 3714 files. `git diff --check` clean, and no generated tracked file changed.

The remaining uncertainty from the earlier sections still applies: mocked vendor frames establish local runtime behaviour only. No live session, vendor protocol completeness, physical proxy behaviour or accounting completeness is established. The shared receipt and accounting batch still owns selected unknown-cost qualification. No full inventory, build, browser, e2e, Docker, live-provider traffic, push, merge or PR watch was run.
