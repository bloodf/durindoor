# Client abort lifecycle cleanup review

## Scope and pins

- Base: `29490b783e83176d4d6a4162f76ee3dc79db66ea` (`git merge-base HEAD origin/main`).
- Reviewed head: `d30f6a27efe69cbd8d321f9880b4efdae61f8be4`.
- This is a bounded review of client abort cleanup, queue/connect/refresh/read waits, and shared refresh persistence. It makes no global parity claim.
- Prior review context: review 3 had already noted the outer 499 return and that it was not reproduced. The previously recorded refresh caller wiring and persistence evidence is in [1073-omni-21427-abort-refresh-waits.md](1073-omni-21427-abort-refresh-waits.md). This report does not count those findings as new.

## Classification

**Bounded already-cleanup evidence; no confirmed lifecycle leak in the exercised cases.** The outer `chatCore` abort returns 499 without directly calling `finishProviderRequest` or `finishActiveDashboardSession` at that return site. That fact alone does not establish a leak: `createStreamController` subscribes to the external request signal before concurrency acquisition, and its disconnect callback calls both idempotent finalizers. The finalizers remove the pending row, release whichever gate leases were acquired, and close the dashboard session as `error`. `settleQuota` is independently idempotent.

The abort while waiting in the concurrency queue is removed by `acquireSlot`'s abort listener. If an abort races a successful `acquireMany`, the post-acquisition `providerRequestFinished` check releases the just-returned lease. If abort occurs during provider execution, the composed `providerSignal` reaches the executor; the catch path returns 499, while the external disconnect callback has already finalized request accounting. Stream read cancellation routes through the disconnect-aware stream controller; its callbacks finalize accounting and clear the stream watchdog timers.

## Caller and runtime proof

- [`chatCore.js`](../../../open-sse/handlers/chatCore.js) defines idempotent `finishProviderRequest` and `finishActiveDashboardSession` (around lines 1353–1369), wires `abortSignal` to `createStreamController` and its `onDisconnect` cleanup (around lines 1378–1385), and composes `providerSignal` for downstream waits. The refresh abort return around line 1795 therefore relies on the already-installed external disconnect callback for lifecycle cleanup; it is not proof of cleanup by itself.
- [`streamHandler.js`](../../../open-sse/utils/streamHandler.js) installs the external abort listener and routes it to `handleDisconnect` (around lines 88–101). `handleDisconnect` clears that listener and invokes `onDisconnect` after aborting the internal signal (around lines 54–69).
- [`concurrencyGate.js`](../../../open-sse/services/concurrencyGate.js) removes an aborted waiter from the queue and clears its timeout/listener (around lines 80–128). Its admission handoff and release paths transfer or decrement the slot (around lines 145–174).
- [`admission-abort-race.test.js`](../../../tests/unit/admission-abort-race.test.js) drives `handleChatCore`, aborts after admission has begun, checks 499 and no executor dispatch, and proves the transient acquired/queued gate state settles after the racing lease is released.
- [`chatcore-quota-reservation.test.js`](../../../tests/unit/chatcore-quota-reservation.test.js) drives the actual handler with an abort during executor wait and checks 499 plus one quota ticket release with reason `abort`. It also cancels a real returned response body and checks quota settlement exactly once and that no dashboard session remains active.
- [`parity-refresh-abort-caller-wiring.test.js`](../../../tests/unit/parity-refresh-abort-caller-wiring.test.js) exercises real embeddings/image handler caller waits; the existing report cited above separately records refresh persistence and concurrent shared-refresh behavior. This is refresh/caller evidence, not a new chatCore refresh behavior claim.

The distinct accounting layers are not conflated: `trackPendingRequest`/gate release and `finishActiveSession` are checked via the handler lifecycle tests; quota reservation settlement is checked separately; refresh persistence is checked through the existing provider-credentials and caller-wiring evidence. Image accounting, credential fencing, edit cancellation, and the reserved #2633 files were not changed.

## Exact verification

Dependencies were linked into this worktree with private `HOME`, `DATA_DIR`, and `XDG_CACHE_HOME`; all install commands used a 300-second ceiling and `--prefer-offline`:

```sh
HOME="$PRIVATE_ROOT/home" DATA_DIR="$PRIVATE_ROOT/data" XDG_CACHE_HOME="$PRIVATE_ROOT/cache" timeout 300 pnpm install --frozen-lockfile --prefer-offline
HOME="$PRIVATE_ROOT/home" DATA_DIR="$PRIVATE_ROOT/data" XDG_CACHE_HOME="$PRIVATE_ROOT/cache" timeout 300 pnpm -C cli install --frozen-lockfile --prefer-offline
HOME="$PRIVATE_ROOT/home" DATA_DIR="$PRIVATE_ROOT/data" XDG_CACHE_HOME="$PRIVATE_ROOT/cache" timeout 300 pnpm -C tests install --frozen-lockfile --prefer-offline
```

Output: all three installs passed; root reused 689 packages (673 linked), CLI reused 42, and tests reused 74; no downloads.

```sh
HOME="$PRIVATE_ROOT/home" DATA_DIR="$PRIVATE_ROOT/data" XDG_CACHE_HOME="$PRIVATE_ROOT/cache" timeout 300 pnpm -C tests exec vitest run unit/admission-abort-race.test.js unit/chatcore-quota-reservation.test.js unit/concurrency-gate.test.js unit/parity-refresh-abort-caller-wiring.test.js unit/parity-abort-refresh-waits.test.js --config vitest.config.js --maxWorkers=2
```

Output: `Test Files 5 passed (5); Tests 66 passed (66); Duration 12.77s`.

`git diff --check` passed before editing this report. No provider, credential, service, host-setting, or GitHub access was used. Only this report is owned by this follow-up.

## Follow-up work order

No product fix or unit test is proposed from this review: the targeted caller paths already have cleanup and the existing probes passed. If a future reproduction finds a residual state, add a focused `tests/unit/` case at the real `handleChatCore` boundary that asserts the specific state layer (pending request, gate counters, dashboard session, quota reservation, stream timers, or durable shared refresh) after abort. Do not infer one layer's cleanup from another layer's finalizer, and preserve image accounting, credential fencing, edit semantics, and reserved #2633 files.
