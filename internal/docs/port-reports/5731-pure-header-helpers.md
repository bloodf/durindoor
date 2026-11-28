# #5731 private pure helper unit

These two unconnected modules derive from [9router #5731 at 96ad0cad403aabcf79e23e3721265f04ea36cb56](https://github.com/decolua/9router/commit/96ad0cad403aabcf79e23e3721265f04ea36cb56), MIT licensed: `open-sse/config/customHeaders.js` and `open-sse/utils/customHeaders.js`. They do not activate storage, administration, dispatch, or diagnostic integration. The complete feature requires the remaining slices and independent security review. This unit does not establish redirect, network, or end-to-end protection.

The helper signatures follow the source. `normalizeCustomHeaders` and `resolveCustomHeadersForSave` return `{headers}` or `{error}`. Validation returns an error string or null. Apply helpers return headers and throw a constant safe error when selected-key expansion is missing or invalid; unlike upstream they do not mutate the input and never fall back to access tokens. Provider gating checks the source-compatible prefixes and nonempty suffix; callers must separately verify the resolved node identity and type before using these pure helpers. `applyHeaderList` assumes that check has already happened. Invalid stored entries are skipped; unsafe expanded values refuse the operation. Masking returns copied header objects and masks matching nonempty raw values and values found at configured header names, including their occurrences under neutral names. The caller must supply the actual applied headers for expanded-value matching; this helper alone is not a diagnostic integration.

Sentinel preservation is case-insensitive by trimmed name. Omission copies stored rows; an explicit empty list clears them. Error strings do not echo names or values. The limits, denylist, placeholder and sentinel follow the pinned source. Raw values are checked before trimming so trailing CR, LF or NUL cannot be erased by normalization.

The agent index generator reads only executor and registry maps, and the registry index generator covers registry modules. These new config and utility files do not change either input, so neither generator requires an outside-scope file change. No generator output was edited.

The specified isolated evidence command initially failed with `MODULE_NOT_FOUND` for `tests/node_modules/vitest/vitest.mjs`. After a private-store test dependency install it failed loading the Vitest config with `Cannot find module 'playwright/package.json'` from the root package. A private-store root install supplied that dependency. The same command then passed: two files, six passing tests and one existing expected failure. Root installation reported `tls-client-node` postinstall skipped because GitHub returned `403 rate limit exceeded`; that optional download was not needed for these tests. Both failed invocations used the exact command below:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/compatible-custom-headers.test.js && test -f unit/compatible-header-crud-5731.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/compatible-custom-headers.test.js unit/compatible-header-crud-5731.test.js --maxWorkers=2'
```

Refs #1072.
