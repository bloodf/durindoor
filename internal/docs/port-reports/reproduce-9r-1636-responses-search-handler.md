# Responses dated search through the full handler

## Evidence and scope

The prior report at `f8305e20516` ran a composite validator, translator and executor transformation probe, not `handleChatCore`. It observed Responses-source `web_search_20260209` becoming `tools: []` without an error. It observed explicit 400 rejection for Claude's newer dated type and restricted controls. This does not establish the public handler result. The earlier `not our ref` came from the fork origin and does not disprove the upstream object. Root verified pinned upstream head `af030cc1ed496376406ac7bab3c5e076fe0e9998` and base `0b3c794075dd2f4148f01fbc9cd561c8d6bbdb4c` in the frozen snapshot; no new source query was made.

The test calls the real `handleChatCore`, with only provider network I/O mocked. It captures the dispatched request and supplies synthetic SSE. It checks Claude's supported and rejected cases, the Responses dated tool, and hosted filters. The status is read from `result.response.status`: successful buffered handler results can contain `success` and a `Response` without a top-level `status`. The outbound validation and translation remain production code. Positive-control status failures include the synthetic response body, with the synthetic token redacted.

The dated-tool row currently expresses the composite probe's predicted outcome. It is not evidence of a full-handler result. The expected-failure row was removed pending an actual full-handler observation: a broken positive control must not turn into an expected failure. After the positive controls pass, a confirmed silent loss needs an `it.fails` row asserting literal no-silent-loss behavior. No mapping or rejection policy is chosen here, and the intentional Claude `allowed_domains` to `filters` non-port remains unchanged.

## Gate failure and execution

The root-provided isolated gate after `330e22dfc373` reported the supported Responses hosted-filter control failing at its status assertion, expected 200, actual 400. Its tail did not include the response body. The first failure's body is therefore **unavailable**, not reconstructed. The updated assertion will print it on the next execution; the actual cause remains unverified. A 400 is not treated as proof of a valid rejection.

The following requested command was run on this checkout after restoring the two owned files. It exited 1 before collection because Vitest is absent. No dependencies were installed or borrowed.

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f translator/bugs-codex-responses-search-fidelity.test.js && test -f translator/claude-codex-native-search.test.js && test -f unit/port9r-codex-search-4702.test.js && test -f unit/port9r-anthropic-native-search-tool-5496.test.js && node node_modules/vitest/vitest.mjs run translator/bugs-codex-responses-search-fidelity.test.js translator/claude-codex-native-search.test.js unit/port9r-codex-search-4702.test.js unit/port9r-anthropic-native-search-tool-5496.test.js --maxWorkers=2'
```

```text
Error: Cannot find module '/home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-reproduce-9r-d82476c4e5922c93/tests/node_modules/vitest/vitest.mjs'
code: 'MODULE_NOT_FOUND'
Node.js v24.22.2
```

All four suites are **not run** on this worker. The three protected suites are unchanged. The wrapper supplies a private credential-stripped environment and the command has a 295-second ceiling and two workers. An isolated gate with dependencies must run the positive controls and capture the first failure body before interpreting the dated-tool row. No live provider or credentials were used. Whether the Codex backend honors forwarded filters remains unverified.
