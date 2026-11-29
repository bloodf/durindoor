# #5731 compatible header observer runtime

Source is frozen at 9router #5731 `96ad0cad403aabcf79e23e3721265f04ea36cb56` (2026-11-27 23:49:25.752045 UTC). The source shape recorded in [the scope report](./9router-5731-custom-headers-scope.md) is an ordered `[{ name, value }]` list on compatible nodes. This run did not fetch a newer source head. The earlier [storage](./verify-5731-header-storage-boundary.md) and [logging](./verify-5731-header-log-redaction.md) reports were static traces.

The selected local identity was `openai-compatible-chat-observer`, account `account-a`, model `fixture`, with `providerSpecificData.baseUrl` set to a synthetic HTTPS origin and `apiType: "chat"`. The test calls the real chat core, executor, transport, non-streaming response handler and request logger. Only network fetch is mocked. Logging is enabled in a private temporary working directory, and the test reads the files the logger wrote. The test uses synthetic values and compares booleans so a failed assertion does not print them. The private data directory's proxy timeline settings lookup reported an error; the request nevertheless completed and the assertions below passed.

- A neutral-named client request header containing a synthetic credential-like value appeared unmasked in `1_req_client.json`. A neutral-named provider response header appeared unmasked in `5_res_provider.json`. These are supported observer inputs, not evidence that a real credential leaked.
- Client `Authorization` and `x-api-key`, target `Authorization`, and provider response `x-api-key` synthetic values were absent from their respective persisted files. The request returned HTTP 200 and the expected response content.
- A synthetic `customHeaders` list placed in connection `providerSpecificData` did not appear in the outgoing headers or target log. This is an unsupported fixture, not proof of node CRUD or a generic-header send path. It cannot demonstrate an outbound generic-header leak. No `it.fails` assertion is warranted for that unreachable path.
- The outbound request used the selected synthetic origin and passed `redirect: "error"` to fetch with its API key. The mock did not follow a redirect, so this proves the dispatch option, not actual redirect behavior or cross-origin stripping. The test does not establish proxy behavior, multiple-account isolation, streaming lifecycle, other-provider behavior, node persistence, encryption, interpolation, or Authorization override.

Generic compatible-node CRUD, sending, interpolation, and Authorization override remain unresolved. Concrete provider fixed-header mappings are outside this unit. A future supported generic-header path must be exercised through its real node and selection flow before treating target-log exposure as observed behavior.

## Evidence

The selected suite ran through the isolated evidence wrapper with a private credential-stripped environment and a 295-second ceiling. The command checks that the file exists before Vitest runs; Vitest reported one collected test and one pass, exit 0:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/compatible-header-observer-5731.test.js && node node_modules/vitest/vitest.mjs run unit/compatible-header-observer-5731.test.js --maxWorkers=2'
```

Root and test dependencies were installed with frozen lockfiles and scripts disabled for this gate. No real provider, account key, production log, browser, or full suite was used.
