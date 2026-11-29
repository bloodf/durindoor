# Frozen #4959 existing-contract verification

Frozen source head: `ddbf135f17316829e5dc9a74d10a2477311114d7`. Local head: `8a5acfe7457d924272e2e4420bfb3108f0b2f963`. The source/local comparison is recorded in [frozen unresolved evidence 19](9router-freeze-unresolved-evidence-19.md). This unit did not inspect newer upstream source. The comparison is scoped source evidence, not a runtime parity verdict or closure of the whole PR. Existing ownership reservations and source-backed policy decisions remain unchanged.

## Fixtures and assertions

The existing `cline-models-resolver.test.js` asserts that an authenticated catalog containing `anthropic/claude-sonnet`, `z-ai/glm-5.3-flash`, invalid ID `42`, and `cline-pass/secret` returns only the two regular IDs with literal names. Its free-feed fixture adds `cline-free/solar-pro4`, repeats `anthropic/claude-sonnet` with a different name, and includes `cline-pass/leak` and a blank ID. It expects the catalog name to win, the free ID to remain, and the subscription and blank IDs to be absent. It checks the OAuth header, unauthenticated feed header and connection proxy. A non-2xx feed and a feed without `free[]` each retain the regular catalog; catalog failures return `[]`.

The existing `buildModelsList.test.js` expects `cl/openai/live-model` and static `cl/z-ai/glm-5.3-flash` and `cl/openai/gpt-5.4`, while excluding `cl/cline-pass/not-cline`. Its offline fixture checks that the static GLM fallback remains.

The new `frozen-existing-contract-4959.test.js` adds the missing failed-feed list-builder assertion: the authenticated catalog contains `regular/fixture` and `cline-pass/fixture`, the free feed returns non-2xx, and the expected visible IDs include `cl/regular/fixture` and exclude `cl/cline-pass/fixture`. Its subscription resolver fixture returns a failed feed followed by a catalog containing `regular/fixture`, `cline-free/fixture`, and `cline-pass/fixture`. It expects only the short subscription ID `fixture`, name `Subscription`, and canonical upstream ID `cline-pass/fixture`. These are assertions of existing behavior, not executed evidence until the test gate supplies dependencies. Neither fixture invents prices or capabilities.

## Execution and limits

The required command was attempted after adding the test:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests || exit 1; test -f unit/cline-models-resolver.test.js && test -f unit/buildModelsList.test.js || exit 1; set -- unit/cline-models-resolver.test.js unit/buildModelsList.test.js; if test -f unit/frozen-existing-contract-4959.test.js; then set -- "$@" unit/frozen-existing-contract-4959.test.js; fi; timeout 300 node node_modules/vitest/vitest.mjs run "$@" --maxWorkers=2'
```

It exited 1 before collecting tests: `Error: Cannot find module '.../tests/node_modules/vitest/vitest.mjs'` (`MODULE_NOT_FOUND`, Node.js v24.22.2). All three selected suites are **not run**; there is no pass or failing assertion to report. The isolated evidence runner owns the private credential-stripped environment. No dependencies were installed or repaired. `node --check tests/unit/frozen-existing-contract-4959.test.js` exited 0; syntax checking does not establish behavior.

The subsequent dependency-equipped gate reported one failed test and 15 passed across the three files, with a SQLite migration stack trace. The supplied excerpt did not identify the failed test or the underlying SQLite error. The new list-builder fixture could access the real visibility store and initialize SQLite concurrently with the existing suite. It now mocks that unrelated store as empty, while retaining the real list builder and catalog resolvers. This is a suspected isolation fix, not a proven diagnosis. The required command was retried locally after the change and again exited before collection because Vitest was missing. The gate must rerun it to establish the result.

The fixtures mock network responses and do not establish live provider behavior. No live provider, browser, e2e, full inventory, or production service was run. Missing live or full-suite evidence is not itself a product gap. No product gap was demonstrated by this unit. A gate with its own private dependency setup must run the command above before the scoped behavior can be considered verified.
