# Two-account pre-response TTFT reproduction

## Scope and pins

Offline reproduction for 9router #576, head `9a2226ed64d911a4755ae02ba3ed7ef8b7e714a4`, base `b7d85ae4636efbb33ddbb610092a789ff188050d`, against owner freeze `5ae63d22847e07042e235b40e1d926b65e509013` at 2026-11-27 23:49:25.752045. The worktree began at `b83b24e09b1ad5f66bcc7d3e4d28a79ad4a492b5`. The earlier [pipe probe](verify-9r-576-precommit-ttft.md) did not exercise the public handler or two-account selection.

## Result

The public `handleChat` path returns an HTTP 200 response for header-only account A after the 10 ms early-EOF hold, before the configured 50 ms first-byte timeout. At 50 ms its client stream emits exactly:

```text
data: {"error":{"type":"stream_error","message":"upstream_stream_incomplete","code":"stream_disconnected"}}

data: [DONE]

```

The stream then ends. Exactly one account was attempted and A's provider request was aborted; B was not tried. The desired pre-response timeout and sibling fallback is captured as `it.fails` after an actual run failed at the assertion that the response remained pending at 49 ms. This is a confirmed offline behavior gap against that stated contract, not a claim about live frequency or a product decision. The test does not establish the timeout case's cooldown state.

The control with a first content frame and subsequent silence returned 200 and did not try B through 50 ms. A zero-byte EOF inside the hold selected B and returned its content and `[DONE]`; logs showed A's model scope locked for 420 seconds after a 502 classification. Cancellation after the hold and before 50 ms aborted A, made no B request, and produced no second abort after advancing 100 ms. This checks the observable abort behavior, not a count of every internal timer.

The tests use a private SQLite DB, synthetic credentials, URL-checked synthetic transport, real routing and translation, and fake time for the 10 ms hold and 50 ms deadline. Provider bytes are synthetic. No live provider or credential was used.

## Execution

The original gate failed all four new cases because the executor used global `fetch`, which the fixture rejected before reaching the transport gate. Worker-local dependencies were then installed under this worktree using a credential-stripped environment and a unique private `/var/tmp` home, data directory, temporary directory, cache, and pnpm store. The fixture now sends both fetch entry points to the same synthetic transport, resets account state between cases, and checks translated content without assuming generated IDs.

The requested isolated evidence command completed with exit 0:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f translator/bugs-ttft-account-failover.test.js && test -f unit/stream-first-chunk-timeout.test.js && node node_modules/vitest/vitest.mjs run translator/bugs-ttft-account-failover.test.js unit/stream-first-chunk-timeout.test.js --maxWorkers=2'
```

Vitest reported two files passed, eight passing tests and one expected failure. The protected `stream-first-chunk-timeout.test.js` passed unchanged. The evidence command used `env -i` and the private directories above; no shared dependency repair was used.
