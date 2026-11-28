# 9router #1636: Kiro contention verification

## Disposition

**Unverified.** No runtime gap is established. The requested executor and account-fallback probes did not run because this checkout has no installed dependency trees and the available borrowed root tree has a broken `playwright` link. In particular, transient 429 versus exhausted credits, Retry-After variants, cancellation, a request-wide attempt budget and account cooldown remain unverified at this target. No live requests or credentials were used.

Target HEAD: `de463e2da47b46311f5a4ad439ba3cf09e025bfc`. Source: [decolua/9router #1636](https://github.com/decolua/9router/pull/1636), head `af030cc1ed496376406ac7bab3c5e076fe0e9998`, base `0b3c794075dd2f4148f01fbc9cd561c8d6bbdb4c`. The pinned base-to-head diff evidence is reused from [section 4.4 of the corrected report](9router-provider-dispositions-1-1999-nov27.md): Kiro-specific 429 retries, Retry-After hints and eight-attempt exponential jitter defaults. It is not evidence that this fork must adopt that policy. The prior [#1072 disposition](1072-nov22-port-1636.md) records the source PR as superseded, and [the split assessment](1072-nov22-deferred-20.md) reserves an integration design. The earlier tool-schema exclusion and other intentional non-ports are unchanged.

## Local boundaries and protected controls

Source inspection, not a runtime receipt, shows [Kiro's registry](../../../open-sse/providers/registry/kiro.js) explicitly sets `429: 0`. [The base executor](../../../open-sse/executors/base.js) has per-URL transport accounting and endpoint fallback; [Kiro's executor](../../../open-sse/executors/kiro.js) also contains a conditional CreateResponse path. Neither inspection establishes a request-wide budget across endpoint and account transitions. Its comment describing two 429 retries does not override the registry policy. The [account post-processing path](../../../src/sse/handlers/chat/singleModel/postProcess.js) calls `markAccountUnavailable` after failure classification and stops on local cancellation or partial output. Actual transitions were not exercised here.

Preserve [kiro-credit-cooldown-2664.test.js](../../../tests/unit/kiro-credit-cooldown-2664.test.js): it protects the daily Kiro credit-exhaustion probe cap and the separate non-Kiro generic cap. [provider-retry-delay-settings-2895.test.js](../../../tests/unit/provider-retry-delay-settings-2895.test.js) protects shared retry settings, not Kiro contention. The corrected report records a prior successful run of both, but that receipt was on its own target and does not substitute for a run at this HEAD. Confirmed monthly credit exhaustion and an ambiguous 402 must retain their separate handling; no change to credit-account safety is proposed.

## Probe receipts

Commands used the private credential-stripped wrapper, a 295-second ceiling and at most two workers. First attempt, from this checkout:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'node /home/cortexos/Developer/github.com/bloodf/durindoor-sync/tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js tests/unit/kiro-credit-cooldown-2664.test.js tests/unit/provider-retry-delay-settings-2895.test.js --maxWorkers=2'
```

Exit 1 before collection: `Cannot find package 'vitest' imported from .../vitest.config.js...`. The checkout has no `node_modules` or `tests/node_modules`.

A second attempt archived the exact tracked HEAD into the wrapper's private temporary directory and linked the existing dependency trees there, without modifying either shared tree:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'git archive HEAD | tar -x -C "$TMPDIR" && ln -s /home/cortexos/Developer/github.com/bloodf/durindoor-sync/node_modules "$TMPDIR/node_modules" && ln -s /home/cortexos/Developer/github.com/bloodf/durindoor-sync/tests/node_modules "$TMPDIR/tests/node_modules" && cd "$TMPDIR" && node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js tests/unit/kiro-credit-cooldown-2664.test.js tests/unit/provider-retry-delay-settings-2895.test.js --maxWorkers=2'
```

Exit 1 before collection: `Cannot find module 'playwright/package.json'` from the private archive's `package.json`. The borrowed root `playwright` link points to a missing dependency. No shared or symlinked directory was repaired or replaced. No executor or handler probe ran, so there is no expected/actual runtime comparison and no confirmed candidate gap to reproduce.

## Ownership and next verification

This remains a bounded verification candidate, not an implementation order. With intact read-only dependencies, run mocked actual `KiroExecutor.execute` and account handler/fallback paths for transient 429 and confirmed and ambiguous credit exhaustion, including seconds, HTTP-date, malformed and absent Retry-After; cancellation before and during waits; endpoint and account transitions under a request-wide budget; and account cooldown and sibling selection. Record literal expected and actual results and rerun the protected credit and retry controls before claiming a gap. Resolve any desired contention retry budget as product policy, while preserving exhausted-credit safety.

Provider sign-in and authentication remain with #2034. The existing #2633 cancellation review claim and the separately owned abort-refresh scope remain as recorded in [the scope report](provider-next-gap-scope-nov27.md) and [the post-#2690 ledger](1072-1073-post-2690-dispositions.md). This report does not reopen those claims or assert global parity.
