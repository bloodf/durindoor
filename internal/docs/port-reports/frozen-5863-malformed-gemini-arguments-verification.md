# Frozen #5863 malformed Gemini arguments verification

Local head inspected: `4f4e867f8d2c7b77fa789a0367bc9e8154ff8053`. Requested frozen source: `5c01cd6167bcd122a3977655dca10242341ede5b`; comparison base: `5ae63d22847e07042e235b40e1d926b65e509013`. The frozen source object was unavailable: `git cat-file -t 5c01cd6167bcd122a3977655dca10242341ede5b` exited 128 after reporting `fatal: remote error: upload-pack: not our ref 5c01cd6167bcd122a3977655dca10242341ede5b`. That lookup attempted a lazy fetch; no further network retrieval was attempted. The exact pinned source was not inspected here. The earlier [unresolved evidence](9router-freeze-unresolved-evidence-03.md) and [action inventory](9router-frozen-action-inventory-01.md) report an `_raw` fallback, but do not establish its exact input conditions or expected semantics for these fixtures. Those semantics remain unknown in this verification.

At the local head, `translateRequest` calls `ensureToolCallIds` before dispatch. For Gemini, that function applies `coerceResponsesArguments`: malformed ordinary function arguments become `"{}"`, absent or empty arguments become `"{}"`, and valid JSON strings remain unchanged. The OpenAI-to-Gemini translator calls `tryParseJSON`, which returns `null` on a parse error, rather than calling `JSON.parse` directly. These are static observations, not a reproduced runtime result. In particular, neither a `SyntaxError` nor the behavior of the new fixtures was established by execution.

The new diagnostic suite calls the registered OpenAI-to-Gemini route with synthetic fixtures. It records the locally inferred output for valid object JSON, malformed and truncated text, empty and absent arguments, and valid JSON primitive, array and null values. Its assertions are not a production fix or a statement that those results are the desired contract. They remain unverified until the suite runs.

Static scope only: the local translator decodes transport IDs, looks up a session/model-scoped signature, and chooses decoded, cached or synthetic signatures; the translator index also captures and reattaches custom tool-name metadata around translation. No signature, trust, account, handler projection or other route behavior was tested or changed. Without the pinned source, no direct source comparison of those mechanisms is claimed. Full PR #5863 remains unresolved until all source hunks are dispositioned.

## Evidence command

Both selected files existed when this exact command ran:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/frozen-5863-malformed-gemini-arguments-verification.test.js && test -f unit/port-upstream-5863-gemini-tool-output.test.js && timeout 280 node node_modules/vitest/vitest.mjs run unit/frozen-5863-malformed-gemini-arguments-verification.test.js unit/port-upstream-5863-gemini-tool-output.test.js --maxWorkers=2'
```

Exit 1. Node v24.22.2 reported `Error: Cannot find module '<checkout>/tests/node_modules/vitest/vitest.mjs'` and `code: 'MODULE_NOT_FOUND'`. Neither suite ran. No dependencies were installed. The existing output suite's Git blob before this work was `52c1fe4580e5d4a259e7d8d97426912f00c6e997`; it was not edited.
