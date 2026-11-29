# Frozen #5805 existing-contract verification

Frozen source head: `521c56875de66cd7e50bae8f4bf79c38c78728bf`. Local head examined: `8a5acfe7457d924272e2e4420bfb3108f0b2f963`. The [recorded comparison](9router-freeze-unresolved-evidence-09.md) identifies the same sentence-anchored identity rule and its executor call; it records 11 source identity variants, five prose guards, and a final-period case without listing their literal inputs. That comparison is source evidence, not an execution receipt for this checkout. No current upstream source was consulted.

## Local fixtures inspected

[The #5805 suite](../../../tests/unit/port9r-hermes-identity-5805.test.js) applies the real exported rule with `String.replace` and asserts these exact results:

- `You are Hermes Agent.` becomes `You are an AI assistant.`
- `Hermes Agent — a helpful AI assistant made by Nous Research.` becomes `You are an AI assistant.`
- `Project Hermes Agent migration is scheduled.` remains unchanged.

[The executor suite](../../../tests/unit/antigravity-billing-header-rewrite.test.js) passes system messages through the local OpenAI-to-Antigravity translator and `AntigravityExecutor.transformRequest`. It asserts that the default system identity leads the output. It also asserts these client system texts:

- `You are Hermes Agent, an intelligent AI assistant created by Nous Research. Be concise.` becomes `You are an AI assistant. Be concise.`
- Each of `You are Hermes Agent, an AI agent built by Nous Research.`, `You are Hermes, an AI assistant created by Nous Research.`, `You are Hermes Agent.`, and `You are Hermes created by Nous Research.`, followed by ` Use tools.`, becomes `You are an AI assistant. Use tools.`
- `You are Claude, made by Anthropic. Be concise.`, `You are a coding assistant. Hermes is the name of a file.`, `You are Hermione, an AI assistant.`, `We use Hermes Agent tooling created by Nous Research in this repo.`, and `You are a helpful assistant named Hermes.` remain unchanged.

The executor applies the named rule to each string-valued system instruction part before the general rewrite loop in [antigravity.js](../../../open-sse/executors/antigravity.js). The recorded comparison does not identify every literal source fixture, so these local assertions cannot establish complete fixture-by-fixture coverage. No new test was added on an inferred source fixture.

## Execution

Both commands used the specified isolated evidence runner with a 295-second outer ceiling and a 300-second inner ceiling. The runner supplies private, credential-stripped process boundaries. No dependencies were installed or relinked.

1. **Not run.** The prescribed command selected `unit/port9r-hermes-identity-5805.test.js` and would also select `unit/frozen-existing-contract-5805.test.js` if present:

   ```sh
   timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests || exit 1; test -f unit/port9r-hermes-identity-5805.test.js || exit 1; set -- unit/port9r-hermes-identity-5805.test.js; if test -f unit/frozen-existing-contract-5805.test.js; then set -- "$@" unit/frozen-existing-contract-5805.test.js; fi; timeout 300 node node_modules/vitest/vitest.mjs run "$@" --maxWorkers=2'
   ```

2. **Not run.** The existing executor suite was also attempted:

   ```sh
   timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests || exit 1; timeout 300 node node_modules/vitest/vitest.mjs run unit/antigravity-billing-header-rewrite.test.js --maxWorkers=2'
   ```

Both commands exited 1 before test collection. Node v24.22.2 reported `MODULE_NOT_FOUND` for `tests/node_modules/vitest/vitest.mjs`. There are no passed or failed assertions in this run. The gate must supply its private dependency setup before these commands can produce test evidence.

The executor fixture is offline and does not call a live provider. No live provider, full suite, end-to-end run, authentication, or signature behavior was tested. No product gap was demonstrated, and this partial verification does not close the whole PR.
