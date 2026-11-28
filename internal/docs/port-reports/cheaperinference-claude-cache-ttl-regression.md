# CheaperInference Claude cache TTL regression coverage

Follow-up to report4c606053821f, OmniRoute #21262 at `bacea4356e06f06e95f6263c79b30ba5ae63ddd0`.

The new offline test exercises `handleChatCore` with CheaperInference's registered Claude model and checks the serialized request captured at the mocked network boundary. It covers explicit 5m and 1h settings, the 1h environment default, a persisted 5m setting overriding that default, and a Claude Messages client. It checks the Messages URL, authentication and version headers, model, request fields, and literal cache markers. CheaperInference is not a native client pair; the Claude client case follows the translator path too. The fixture blocks socket connections and uses synthetic provider responses.

The test has **not been verified**. The requested isolated command could not start Vitest because the test dependency is absent; no dependencies were installed under the source-only constraint:

```text
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/cheaperinference-claude-cache-ttl.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/cheaperinference-claude-cache-ttl.test.js unit/claude-cache-ttl.test.js --maxWorkers=2'

node:internal/modules/cjs/loader:1568
  throw err;
  ^

Error: Cannot find module '/home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-test-cheaper-2f1d48cd695aeb89/tests/node_modules/vitest/vitest.mjs'
    at Module._resolveFilename (node:internal/modules/cjs/loader:1564:15)
    at wrapResolveFilename (node:internal/modules/cjs/loader:1118:27)
    at defaultResolveImplForCJSLoading (node:internal/modules/cjs/loader:1169:10)
    at resolveForCJSWithHooks (node:internal/modules/cjs/loader:1169:12)
    at Module._load (node:internal/modules/cjs/loader:1341:5)
    at wrapModuleLoad (node:internal/modules/cjs/loader:261:19)
    at Module.executeUserEntryPoint [as runMain] (node:internal/modules/run_main:154:5)
    at node:internal/main/run_main_module:33:47 {
  code: 'MODULE_NOT_FOUND',
  requireStack: []
}

Node.js v24.22.2
```

No assertion result or runtime behavior can be inferred from that failure. This mocked test cannot establish provider acceptance or actual cache lifetime, and it does not exercise a browser or a real provider environment. Run the command in an already provisioned checkout before relying on the coverage.
