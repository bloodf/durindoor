# Frozen #5834 existing-contract verification

Source: frozen #5834 head `e546a7a1e2f95c81dba71c3316885da8ccfac35a`, compared with frozen base `5ae63d22847e07042e235b40e1d926b65e509013` in [the recorded comparison](9router-freeze-unresolved-evidence-06.md). That report records local inspection at `8255c06d1a1f80fec484156c48e0e12e72551105`. This verification's local HEAD is `8a5acfe7457d924272e2e4420bfb3108f0b2f963`. No later upstream source was consulted. The source fixture itself was not retrieved in this verification; the new fixture exercises the matrix identified in the recorded comparison, not a claimed verbatim copy.

## Evidence and status

- `tests/unit/codex-62-port.test.js` asserts removal of `uniqueItems` from an array property and a definition, preservation of a property and definition named `uniqueItems`, preservation of a literal default, and unchanged input. **Not run:** Vitest is missing.
- `tests/unit/codex-tool-normalization.test.js` asserts schema-map and opaque enum/default behavior for unsupported regex patterns, namespace subtool normalization, and one serialized normal dispatch for deferred metadata. These assertions do not establish the requested `uniqueItems` dispatch matrix. **Not run:** Vitest is missing.
- `tests/unit/frozen-existing-contract-5834.test.js` adds normal and lite executor dispatch cases. Each fixture contains a top-level function and namespace function with nested arrays, `anyOf` and `allOf`, a property and definition named `uniqueItems`, and enum/default data containing that name. The expected serialized tools remove schema constraints while retaining names and data; the test also checks the lite header and unchanged caller body. The actual Codex executor, normalizer, and sanitizer run; only `proxyAwareFetch` is mocked. **Not run:** Vitest is missing. These are proposed assertions, not observed results.

The prescribed command exited 1 before test collection:

```text
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests || exit 1; test -f unit/codex-62-port.test.js && test -f unit/codex-tool-normalization.test.js || exit 1; set -- unit/codex-62-port.test.js unit/codex-tool-normalization.test.js; if test -f unit/frozen-existing-contract-5834.test.js; then set -- "$@" unit/frozen-existing-contract-5834.test.js; fi; timeout 300 node node_modules/vitest/vitest.mjs run "$@" --maxWorkers=2'
Error: Cannot find module '.../tests/node_modules/vitest/vitest.mjs'
code: 'MODULE_NOT_FOUND'
```

The isolated runner uses a private credential-stripped environment and unique `/var/tmp` directories. No dependencies were installed or shared dependencies repaired. The frozen gate must supply its private dependency setup and rerun the command before these assertions can count as execution evidence.

No product gap is demonstrated by this failed setup. No live provider, full suite, browser, or end-to-end evidence was collected. Even a passing focused run would establish only the specified mocked-network cases, not whole-PR closure or live equivalence.
