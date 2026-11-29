# Request-local logger redaction staging for #5731

Private additive staging only. This does not complete #5731 or authorize activation. Independent security review remains required before integration promotion. The frozen design at `a220ae1e7e72642860f5e8f223ef25fcbbf629ad` was read before editing.

`createRequestLogger(sourceFormat, targetFormat, model, options = {})` accepts null-safe `options.redactValues` containing known raw template and expanded string values. Its returned logger adds `addRedactionValues(values)`. The disabled logger exposes the same no-op method. Existing three-argument callers and stage methods remain supported.

Each enabled logger copies nonempty strings into a private deduplicated Set. Additions retain earlier values. Caller array mutation cannot change that Set. Empty strings add no matcher; single-character strings and `42` still match. Callers register raw and expanded values before logging the corresponding stage or retry. Registration does not rewrite earlier files. No matcher set or registration input is serialized, stored globally, attached to credentials, or used to construct paths.

A known substring masks the entire diagnostic header value or endpoint/URL string as `[redacted]` before truncation, sanitation, JSON serialization, or writing. Matching runs on the original string, including quotes and backslashes before JSON escaping. Header keys, session identifiers, filenames, timestamps, error class names, status numbers, and byte/chunk counters retain their existing meaning. Existing fixed sensitive-header masking and URL sanitation remain in place. Bodies, error messages, and streamed content already produce content-free metadata; this change retains their original byte accounting and does not recover their content. No dispatch, translator, CRUD, credentials, storage, or activation wiring changed.

The new focused test file uses synthetic values and actual private logger files, parses their JSON, and checks whole-value masks, escaped content, metadata, permissions, stream flushing through error and completion, retry additions, short/overlapping/empty values, caller-array mutation, concurrent instance isolation, three-argument behavior, and disabled API parity. Existing tests are unchanged.

## Validation

The required command was attempted three times and exited 1 before test collection each time:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/request-logger-known-values-5731.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/request-logger-known-values-5731.test.js --maxWorkers=2'
```

Exact failure output:

```text
node:internal/modules/cjs/loader:1568
  throw err;
  ^

Error: Cannot find module '/home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-stage-5731-r-1535103a17261d8e/tests/node_modules/vitest/vitest.mjs'
    at Module._resolveFilename (node:internal/modules/cjs/loader:1564:15)
    at wrapResolveFilename (node:internal/modules/cjs/loader:1118:27)
    at defaultResolveImplForCJSLoading (node:internal/modules/cjs/loader:1142:10)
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

Remaining output was the standard Node loader stack, `code: 'MODULE_NOT_FOUND'`, `requireStack: []`, and `Node.js v24.22.2`. No assertions ran. No install, dependency repair, relink, filename shim, live call, browser, e2e, or full-suite run was performed. The wrapper supplies a credential-stripped environment and unique private `/var/tmp` HOME, DATA_DIR, TMPDIR, caches, and store. The focused test remains pending until dependencies are supplied through the authorized setup process.

Private isolated `node --check` passed for the logger and new test file. `git diff --check` passed. These syntax and whitespace checks do not establish runtime acceptance.

## Review correction
Each logger now allocates an atomic unique private session directory, including identical requests created in the same millisecond. Known-value matching runs after userinfo, query and fragment removal, preserving safe retained URL details while masking retained secret-bearing URLs. Null options and non-array registration inputs are ignored consistently; bare strings are not registered character by character. Matching remains exact and case-sensitive: callers must register any transformed forms before logging. Status and error-class metadata remain structural fields, not a supported arbitrary-string secret channel.

Parent correction evidence at `a18472a`: identical source/target/model instances under a fixed millisecond clock, query-only secret/userinfo, and malformed optional-input regressions failed before correction (three failures). After correction, the changed suite plus request-logger-redaction, arch-a2302 and review-v-reqlog-counters passed: four files, 19 tests, exit 0. The isolated run used synthetic values, private directories, existing dependencies read-only and no installs or live calls. Historical dependency failures above remain recorded. This is focused correction evidence, not a reduced-gate or activation receipt.

Transformed-host review correction: known values are also checked in retained raw and percent-decoded URLs before host lowercasing or IDNA serialization. Userinfo, query and fragment stay discarded. This covers the three demonstrated raw/escaped-host cases, not arbitrary already-transformed provider echoes; callers must still register transformed values. Session folder names now have an atomic random suffix for every enabled logger, including legacy callers.

Final host-correction evidence at `f59ccfbd28119907dd2a24ca25333605fa99c747`: the independent reviewer reproduced all three host cases failing against the parent logger, then ran four focused files with 22 passing tests and exit 0 at this head. The legacy three-argument logger produced identical retained URL results for 16 differential fixtures. Approval is private staging only. Malformed URLs with mixed invalid escapes and encoded known values, and malformed fallback userinfo handling, remain limitations to resolve before activation. No dispatch, CRUD or credential activation is included.
