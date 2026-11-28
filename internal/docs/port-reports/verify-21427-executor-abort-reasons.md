# #21427 executor abort reason verification

Status: test authored, runtime verification **not run**. No production change or promotion qualification. Source at this worktree's starting head `e08b599d9349ddfec960b6b0cbe847ac555768e5`; prior report `1458ad4fdbf`, upstream comparison pinned to `ac29c6493b2f2cb8c01f4a0d5cb8c27aee371aa6` after `af7b59d871fc3ac6ed2f69c410fe5db644eded0f`. The prior report's helper and transport probes are distinct from an executor execution. Its prefreeze timestamp and frozen Omni `3e23` scope are unchanged.

The new test calls the real `BaseExecutor.execute`, real `createRequestSender` and real cancellation and classification logic, with only `proxyAwareFetch` replaced at the network boundary. It specifies pre-abort, in-flight caller abort, arbitrary caller error, composed `AbortSignal.timeout`, body deadline, the executor's own connect deadline, successful header cleanup, a single dispatch and credentialed redirect protection. The selected-transport test calls the real sender separately: `BaseExecutor.execute` supplies no `transport` option, so it cannot establish an executor selected-transport result. The test uses an Error with the actual `BodyTimeoutError` name and `UND_ERR_BODY_TIMEOUT` code, not an undici instance; it does not claim a real undici body-read timeout occurred.

The `it.fails` rows state desired deadline reason identity and literal boundary fields. They are **candidate regressions pending execution**, not proof: an expected-failure test can also pass because of an unrelated failure. The remaining rows specify current behavior and also require execution. The executor returns a response on success or throws on these error paths; the test asserts an absent `status` on errors, and 200 on the successful response. No classified HTTP handler boundary, account-level retry, live provider, native fetch, real body-read deadline, or detached refresh/persistence path was exercised by this unit. The unchanged caller-wiring suite covers its own existing cases only when run. Listener cleanup is checked for the sender's selected transport after its underlying promise settles; cleanup for native fetch and other handlers remains unverified.

Source evidence only: upstream `clientAbort.ts` at `ac29` preserves Error reasons named `TimeoutError` or `BodyTimeoutError`, passes through `AbortError`, and wraps arbitrary errors with a cause. Local `requestAbortError` preserves only an Error named `AbortError`, otherwise returns a generic DOMException with no cause. Local `BaseExecutor.execute` first distinguishes its own header deadline via the sender's `timeoutReason`, and otherwise normalizes an aborted caller signal and tags the error `aborted`. This is a source comparison, not a runtime executor observation. The test's generic arbitrary-error expectation makes the local redaction behavior explicit; no real credentials are used. Private, credential-stripped execution is required for subsequent runs.

Hedge and passive-Codex gaps remain separate and unresolved. The frozen #2710 head, caller-wiring file, detached refresh and persistence, and baseline were not edited. Full local CI on the exact promotion head and independent review remain mandatory for any future code promotion.

## Verification attempted

`node --check tests/translator/bugs-executor-abort-classification.test.js` exited 0. This checks syntax only.

The requested isolated command exited 1 before collecting tests:

```text
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f translator/bugs-executor-abort-classification.test.js && test -f unit/parity-refresh-abort-caller-wiring.test.js && node node_modules/vitest/vitest.mjs run translator/bugs-executor-abort-classification.test.js unit/parity-refresh-abort-caller-wiring.test.js --maxWorkers=2'
Error: Cannot find module '.../tests/node_modules/vitest/vitest.mjs'
code: 'MODULE_NOT_FOUND'
Node.js v24.22.2
```

No dependencies were installed. Run this exact command in the isolated gate after its dependency setup; inspect individual failure output before treating either expected-failure row as evidence.
