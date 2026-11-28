# Two-account pre-response TTFT reproduction

## Scope and pins

This is an offline regression proposal for upstream 9router #576, head `9a2226ed64d911a4755ae02ba3ed7ef8b7e714a4`, base `b7d85ae4636efbb33ddbb610092a789ff188050d`, against the owner freeze `5ae63d22847e07042e235b40e1d926b65e509013` at 2026-11-27 23:49:25.752045. The worktree began at `b83b24e09b1ad5f66bcc7d3e4d28a79ad4a492b5`. The earlier [pipe probe](verify-9r-576-precommit-ttft.md) did not exercise the public handler or two-account selection. Its headline does not establish the outcome at this boundary.

The new test calls `handleChat` with two synthetic OpenAI connections in a private SQLite database. It keeps routing, selection, translation, readiness, and account handling real and replaces the provider transport. A fake clock sets the early-EOF hold to 10 ms and the first-byte deadline to 50 ms. The first case specifies the desired contract: no returned response by 49 ms, then a 200 response containing B's literal SSE bytes after A times out, with exactly two provider attempts and A aborted. The separate controls cover content followed by silence, zero-byte EOF, and client cancellation before the deadline. These are different stream states, not substitutes for the header-only case.

This is a normal `it`, not `it.fails`: no executed two-account reproduction has established a defect. The test specifies expected behavior and may fail in the isolated evidence run. Neither the actual client bytes and timing nor cooldown behavior is established by this work. No production fix or product disposition is asserted.

## Execution

The following requested evidence command was attempted with `env -i`, unique private HOME, DATA_DIR, TMPDIR and XDG_CACHE_HOME under `/var/tmp`, and a 295-second ceiling:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f translator/bugs-ttft-account-failover.test.js && test -f unit/stream-first-chunk-timeout.test.js && node node_modules/vitest/vitest.mjs run translator/bugs-ttft-account-failover.test.js unit/stream-first-chunk-timeout.test.js --maxWorkers=2'
```

It exited 1 before collection on Node v24.22.2 with `Error: Cannot find module '.../tests/node_modules/vitest/vitest.mjs'` and `code: 'MODULE_NOT_FOUND'`. Thus neither the new regression nor the protected existing timeout test ran. No dependencies were installed or borrowed. `node --check tests/translator/bugs-ttft-account-failover.test.js` passed, which checks syntax only.

The isolated unit gate must provision dependencies and run both files. A failing first case is reproduction evidence only after the fixture, controls, actual response, cancellation, and cooldown are inspected. No live provider or credential was used, and this offline test says nothing about live frequency.
