# #5731 private encrypted node-header storage

This private unit implements atomic node storage, masked CRUD and portable
export/import together. It does not publish or activate generic outbound
headers. Root must assemble dispatch, probes and diagnostic redaction and obtain
independent security review before shipping the complete feature. No full #5731
parity, live-provider, redirect or diagnostic protection is claimed here.

The ordered header contract and reused config/utils derive from MIT-licensed
[9router #5731 at 96ad0cad403aabcf79e23e3721265f04ea36cb56](https://github.com/decolua/9router/commit/96ad0cad403aabcf79e23e3721265f04ea36cb56).
Implementation follows the [gated design](5731-generic-compatible-header-design.md)
at `a220ae1e7e`, the [source/scope/ownership report](9router-5731-custom-headers-scope.md),
and the [storage trace](verify-5731-header-storage-boundary.md).
The [#5865 design](5865-compatible-client-identity-design.md) was compared only
for future coexistence. No identity-profile or UI contract was implemented.
Auth/review clearance of these generic paths is not security approval.
Implementation base: `1efa11958979fb49510b9a821353b02b459e4743`.

## Storage and administration

`providerNodeHeaderSecrets.js` exports `encryptNodeHeaderValues(list, nodeId)`,
`decryptNodeHeaderValues(list, nodeId)` and `scrubNodeHeaderValues(node)`.
It uses existing columnCrypto, explicit version 2 and
`node:${id}:customHeaders:${lowercaseName}` AAD. Every value is encrypted,
including empty deletion values, neutral-name values and unexpanded templates.
Plaintext, malformed/noncanonical envelopes, other versions, tampering and
wrong-node/name reads fail closed with a constant error. Existing crypto
formats, master keys, connection secrets, PSD and API-key secrets are unchanged.

The repository encrypts at serialization and decrypts on internal reads. Create
inserts and update merges use the existing synchronous transaction API. Update
resolves same-name masks against its current decrypted row inside that
transaction. Omitted/undefined lists preserve, `[]` clears, and create/new-name,
renamed-name or blank-name masks fail before mutation. The existing validator
checks headers and portable node identities; there is no parallel validator.
PUT performs structural validation without resolving masks from its stale read.

POST, GET and PUT project nonempty values as exactly eight U+2022 bullets and
retain empty deletion values. DELETE still returns only `{success:true}` and
cannot echo a deleted node. Existing suffix handling, insert-only IDs, node URL
normalization, operator guards and connection cleanup remain in place. Internal
reads remain decrypted for future selected dispatch. Bounded consumer inspection
found other node readers selecting identity, names, URLs or model metadata,
rather than returning complete node objects. This is source inspection, not a
diagnostic security review.

## Portable data

Default exports omit the entire `customHeaders` field, including ciphertext and
masks. Explicit secret exports decrypt original templates without expansion.
Import validates every node identity, URL and header list before destructive
writes, rejecting encrypted portable values and masks. Accepted lists are
encrypted for their destination node ID and installation key.

Within the existing import writer fence, omitted lists preserve only exact-ID,
same-type, normalized same-origin stored values. Changed identity/origin requires
an explicit list or clear. A new node with an omitted list gets no other node's
values. Preserved ciphertext is authenticated before reuse. The existing import
transaction rolls back later failures, including node rows and existing
connection/API-key rows. No shared transaction API was changed.

The registry generator reads registry modules; the agent-index generator reads
executor and registry maps. This node-only helper changes neither input, so no
generator output is required. No outside-owned file or generated index changed.

## Isolated evidence

All runtime checks use the work-order wrapper, private `/var/tmp` HOME, DATA_DIR,
TMPDIR, caches and store, and a credential-stripped environment. Tests use real
temporary better-sqlite3 databases. The two new suites allocate separate data
directories. Workers are capped at two. No agents, browser, e2e, full inventory,
live probe, host service, push, PR or merge was used. The baseline is unchanged.

Root and test dependencies were installed only for these essential checks with
explicit private stores, using this payload through the same 295-second wrapper:

```sh
pnpm install --frozen-lockfile --store-dir "$npm_config_store_dir" && pnpm -C tests install --frozen-lockfile --store-dir "$npm_config_store_dir"
```

The required evidence command is:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/compatible-custom-headers-routes.test.js && test -f unit/compatible-custom-headers-storage.test.js && test -f unit/compatible-header-crud-5731.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/compatible-custom-headers-routes.test.js unit/compatible-custom-headers-storage.test.js unit/compatible-header-crud-5731.test.js --maxWorkers=2'
```

Result: three files, 16 passing tests, no skipped or expected-failure rows.
Storage assertions inspect raw encrypted rows and reopened reads, all-value
plaintext absence, AAD/version/tamper refusals, transaction-local sentinel edits,
default/explicit exports, separate-installation portable import, origin refusal,
node-ID isolation and late rollback with unchanged existing credentials. Route
assertions cover masking, auth refusal, insert-only IDs, omission/clear, stale
route reads and no secret echo. The repro retention row is now ordinary `it`.
Its selected-account mocked send and other-account/node isolation controls
remain; retained custom headers are still absent from dispatched headers.

Selected compatibility command:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/compatible-custom-headers.test.js unit/review-l-provider-nodes.test.js unit/provider-node-identity-15987.test.js unit/provider-node-delete-custom-models.test.js unit/port9r-provider-node-icon-1829.test.js unit/review-w-export-scrub.test.js unit/review-m-db-export.test.js unit/database-import-route.test.js --maxWorkers=2 --silent=passed-only'
```

Result: eight files, 53 passing tests. That existing identity suite emitted
`MaxListenersExceededWarning: Possible EventEmitter memory leak detected. 11 beforeExit listeners added to [process]. MaxListeners is 10.`
It exited zero. Scoped ESLint, documentation integrity and whitespace checks
also exited zero with this command:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'pnpm exec eslint src/lib/db/helpers/providerNodeHeaderSecrets.js src/lib/db/repos/nodesRepo.js src/lib/db/index.js src/lib/providerNodes/validateNode.js src/app/api/provider-nodes/route.js "src/app/api/provider-nodes/[id]/route.js" && node scripts/check-docs.mjs && git diff --check'
```

Before dependency installation the exact failed preflight command was:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'ls -ld node_modules tests/node_modules; test -e tests/node_modules/vitest/vitest.mjs'
```

Exit 1, output:

```text
ls: cannot access 'node_modules': No such file or directory
ls: cannot access 'tests/node_modules': No such file or directory
```

The preceding preflight with payload
`git diff --check && test -e tests/node_modules/vitest/vitest.mjs` also exited 1,
with no output. A redundant tool poll after the install process had completed
returned `write_stdin failed: Unknown process id 44481`; no test command failed.

Pending for root: selected dispatch and probe integration, complete diagnostic
redaction, independent security review and final activation proof. This private
storage slice is not a public feature release.

Refs #1072.

## Gate rejection follow-up

The gate reported a missing demo `/api/provider-models` mock and flagged nine
removed lines in the repro. The failing demo check was reproduced with:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/website-demo-contract.test.js --maxWorkers=2'
```

Exit 1, one failed and two passed tests. Exact assertion output:

```text
FAIL  unit/website-demo-contract.test.js > website demo contract > covers API route literals used by dashboard UI
AssertionError: expected [ '/api/provider-models' ] to deeply equal []

- Expected
+ Received

- []
+ [
+   "/api/provider-models",
+ ]

❯ unit/website-demo-contract.test.js:58:28
```

The dashboard call and production route predate this unit; the original storage
commit changes neither those paths nor the demo mock. The latest request to fix
the rejected gate requires a narrow exception to the original website exclusion:
the existing `website/src/mock/handlers/providers/models.js` and
`tests/unit/website-demo-contract.test.js`. This scope was reported before the
edits. Neither registry nor executor input changes, so no generator or index
change is required. No header storage or header activation was added to the demo.

The mock now supports GET/PATCH visibility records using the existing pure
visibility and identity helpers and demo-local store. Tests preserve the route
coverage assertion and exercise all three modes, modality precedence, invalid
write refusal, node aliases, provider inheritance, other-provider isolation and
unchanged disabled-model data. No unsupported-route exemption was added.

The nine removed repro lines consist of six obsolete dropped-field assertions,
two test titles and the explicitly requested `it.fails` to `it` conversion.
All six assertions were replaced with retention/masking assertions. No case was
removed, skipped or weakened into an absence check. This follow-up adds literal
list-mask assertions and raw persisted-row encryption assertions after update.
The repro now contains 28 `expect` calls versus 20 at the implementation base.
A script compared the selected-account send test body, starting at
`const node = await create("send");`, against `1efa11958979fb49510b9a821353b02b459e4743`.
It is byte-for-byte unchanged, including account and other-node isolation.
The removed-line heuristic requires this semantic disposition; its presence
alone does not show a weakened assertion or authorize restoring obsolete
dropped-header behavior.

Final targeted command:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/website-demo-contract.test.js unit/compatible-custom-headers-routes.test.js unit/compatible-custom-headers-storage.test.js unit/compatible-header-crud-5731.test.js --maxWorkers=2 --silent=passed-only'
```

Exit 0: four files and 21 passing tests. Nearest mock compatibility command:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/review-x-website-mock.test.js unit/website-mock-contract.test.js unit/website-account-mocks.test.js --maxWorkers=2 --silent=passed-only'
```

Exit 0: three files and 19 passing tests. Scoped follow-up lint command:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'pnpm exec eslint website/src/mock/handlers/providers/models.js tests/unit/website-demo-contract.test.js tests/unit/compatible-header-crud-5731.test.js && git diff --check'
```

Exit 0. No full-inventory, browser or e2e run was performed. Browser verification
remains excluded by the work order; this follow-up changes mock handlers, not
rendered components. Documentation integrity was checked again before commit.

Exploratory reads initially used two nonexistent paths, then located the actual
modules with bounded searches. Their exact failing fragments and output were:

```text
cat website/src/mock/handlers/models.js
cat: website/src/mock/handlers/models.js: No such file or directory
git show HEAD^:website/src/mock/handlers/models.js
fatal: path 'website/src/mock/handlers/models.js' does not exist in 'HEAD^'
cat website/src/mock/reply.js
cat: website/src/mock/reply.js: No such file or directory
```

Dispatch, probe integration, diagnostic redaction, independent security review
and activation remain pending. This gate correction does not ship partial #5731.

## Bounded recovery

Recovered only the ten owned paths from `4efbb8dd1f` and `d2d822a9af` onto
`d7674709e54b137006fe6cd38c34ff0bc4ddd605`. The supplied preserved head
`0a32b3c792ba1d6b7e13c1ed0c3d1e8595905a14` is an integration snapshot
without the encrypted-header patch. No website or demo-test changes were recovered.

The recovered reproduction initially replaced nine lines, not nine assertions:
six assertions that headers were undefined now assert literal masked responses or
retained decrypted lists. The three remaining changed lines are test titles,
including promotion of the expected failure to a passing retention test. All
selected-account, other-account, proxy and node-isolation assertions remain.
Raw persisted-row assertions additionally reject plaintext and require version 2
envelopes. Dispatch remains private and unwired; this is not full PR readiness.

## Gate rejection follow-up

Added an omitted-header CRUD case preserving all six original literal
`toBeUndefined()` assertions. The supplied-header case still requires literal
masked responses, retained decrypted lists and encrypted raw rows. No account,
proxy, dispatch or node-isolation checks were removed. The retention test remains
an ordinary passing test, as required by the original order.

The selected gate reported two failing files but retained only a truncated tail
identifying the website contract assertion. An isolated rerun of
`unit/website-demo-contract.test.js --maxWorkers=2` fails because
`/api/provider-models` has no demo mock route (one failure, two passes).
Both `website/` and that contract test are byte-identical to recovery base
`d7674709e54b137006fe6cd38c34ff0bc4ddd605`; neither was recovered or edited.
The original order explicitly excludes this repair. Raw failure evidence is
`/var/tmp/durindoor-5731-inherited-demo.log`. The second failed file is
unidentified in the retained gate tail and remains unresolved.

The original isolated three-suite evidence passes with 17 tests after this
correction. Parent selected checks remain failed; this is not PR readiness.

## Qualification on current integration

Preserved candidate: `bb5d319553812aad805ded9f4ed11f9659d648ec`.
Integration base: `e5a800b9e7381836e69179df53c335fbaa95edbf`.
Recovered the exact diff from `d7674709e54b137006fe6cd38c34ff0bc4ddd605`
to the candidate for the ten owned paths only. Those paths had no intervening
diff on the integration base. The demo correction and generated-source lint fix
are already ancestors of that base. The earlier demo section describes historical
work; this recovery did not change website files or the demo contract test.
The selected-connection test body is unchanged. All six original omission
assertions remain in the separate omitted-header case. Supplied-header masking,
encryption, update, isolation and non-disclosure assertions remain intact.

Commands ran with `timeout --kill-after=5 295 env -i`, a private
`/var/tmp/dd-orq.xYHJC2` HOME, DATA_DIR, TMPDIR, XDG directories, npm cache and
pnpm store, and no provider or publisher credentials. Root and test dependencies
were installed in this checkout with frozen lockfiles and the private store.
The required payload (inside `tests/`) was:

```sh
test -f unit/compatible-custom-headers-routes.test.js && test -f unit/compatible-custom-headers-storage.test.js && test -f unit/compatible-header-crud-5731.test.js && timeout 290 node node_modules/vitest/vitest.mjs run unit/compatible-custom-headers-routes.test.js unit/compatible-custom-headers-storage.test.js unit/compatible-header-crud-5731.test.js --maxWorkers=2
```

Exit 0: three files, 17 tests passed. Related payload (inside `tests/`):

```sh
timeout 290 node node_modules/vitest/vitest.mjs run unit/compatible-custom-headers.test.js unit/review-l-provider-nodes.test.js unit/provider-node-identity-15987.test.js unit/provider-node-delete-custom-models.test.js unit/port9r-provider-node-icon-1829.test.js unit/review-w-export-scrub.test.js unit/review-m-db-export.test.js unit/database-import-route.test.js unit/website-demo-contract.test.js --maxWorkers=2 --silent=passed-only
```

Exit 0: nine files, 56 tests passed, including the previously failing demo
contract. The identity suite emitted the previously observed MaxListeners warning.
Scoped ESLint, `node scripts/check-docs.mjs`, and `git diff --check` exited 0.
The prior broad gate's second failed suite was not identified in retained output
and remains unresolved. No broad gate was rerun. Independent gate and cross-family
review remain required; focused results do not establish readiness or activate
public headers. No baseline entries were added.

Post-commit check `pnpm exec commitlint --from e5a800b9e7381836e69179df53c335fbaa95edbf --to HEAD` exited 1:

```text
Error: ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL
  × Command "commitlint" not found
```

The frozen root install does not provide that executable in this checkout. The
candidate author's earlier commitlint result does not verify this new commit.

## Subsequent gate rejection

The gate on `7ddcc8b13ec98336def26a6870ece5d82a4213c3` passed setup and
required evidence, but reported `checks failed (exit 1)` twice, after 290427 ms
and 289482 ms. Both retained tails end with 123 passing test files and 1300
passing tests, three expected failures and one skipped test. The stored gate log
contains only the verdict; it does not identify the failing command or output.
The elapsed times alone do not establish a timeout. The failing check remains
unidentified and no source fix is claimed.

The separate `test-weakened` flag counts six removed diff lines. Inspection of the
integration-base diff shows three test titles, the original create call and ID
assertion, and the original update call. The ID assertion is retained in the
supplied-header case; all six original omitted-header assertions remain in the
omitted-header case. The expected-failure row is now a passing test as ordered.
No assertion or selected-connection check was removed to address the flag.

## typeof gate on current integration

The later checks failure is two `no-runtime-typeof` diagnostics. That diagnosis
replaces the unidentified-suite note above. The two sites are the object-shape
branch in `src/lib/providerNodes/validateNode.js` and the stored `entry.name`
string check in `src/lib/db/helpers/providerNodeHeaderSecrets.js`.

`validateNode.js` already imported `isString` from `src/shared/utils/typeChecks.js`
and now also imports `isRecord`. An array still stays an array. `isRecord`
accepts the same non-null object shape the old `typeof` operator accepted on
that branch, then `Object.entries` still builds the name/value list. Null,
functions and primitives still produce no entries. Mask deferral and
`resolveCustomHeadersForSave` are unchanged.

`decryptNodeHeaderValues` now uses `isString(entry.name)`. The encrypted-blob
check, version 2 requirement, canonical base64 checks, AAD and the fail-closed
throw stay in place. No validation, omission assertion or security rejection was
removed. No suppression or lint-config edit was added.

Preserved candidate: `bb5d319553812aad805ded9f4ed11f9659d648ec`.
Integration head before this recovery: `e796ece20c39fb95827bcdd37b7322e3ccd7bd2d`.
Byte-identical test commit: `746705f770ab6b5e992ff1b20a960e33005cdc69`.

The demo visibility correction and the qwen generated-source lint fix are
ancestors of that integration head. Recovery copied only the ten owned paths
from `746705f`. Their source blobs match the candidate, and the CRUD test blob
matches both `bb5d319` and `746705f`. Those paths had no intervening content
change between the candidate base and this integration. The only further source
edit is the two helper substitutions. `tests/unit/compatible-header-crud-5731.test.js`,
`tests/unit/compatible-header-observer-5731.test.js` and
`tests/unit/compatible-custom-headers.test.js` stay byte-identical to `746705f`.
The omitted-header case still has all six `toBeUndefined()` assertions. The
supplied-header case still checks masking, decrypted retention, version 2
ciphertext and plaintext absence. The selected-connection case still isolates
the other account and node. Dispatch stays unwired.

Versus `e796ece`, the owned diff is 10 files, 834 insertions and 24 deletions,
before this section. No website, crypto-format, baseline, script or config path
is included. Building anti-slop rewrote the store comment in
`tools/oxlint/anti-slop/index.bundle.js`; that file was restored and is not
part of the commit.

Check commands used `env -i`, `timeout --kill-after=5 290`, and a fresh
`/var/tmp/dd-orq.XXXXXX` HOME, DATA_DIR, TMPDIR and XDG directories. Root and
test installs used `--frozen-lockfile` and private store
`/var/tmp/dd-orq.ZJJDrV/pnpm-store`. No provider or publisher credentials were
passed into the check commands.

Anti-slop log `/var/tmp/dd-orq.fyWgrX/anti-slop.log`:

```sh
pnpm run lint:anti-slop
```

Exit 0. The log ends with `anti-slop gate OK (0 diagnostics across 3419 files).`

Required log `/var/tmp/dd-orq.JLjAeH/required-tests.log`:

```sh
cd tests && test -f unit/compatible-custom-headers-routes.test.js && test -f unit/compatible-custom-headers-storage.test.js && test -f unit/compatible-header-crud-5731.test.js && timeout 290 node node_modules/vitest/vitest.mjs run unit/compatible-custom-headers-routes.test.js unit/compatible-custom-headers-storage.test.js unit/compatible-header-crud-5731.test.js --maxWorkers=2
```

Exit 0: 3 files, 17 tests passed.

Related log `/var/tmp/dd-orq.lSMMXn/related-tests.log`:

```sh
cd tests && timeout 290 node node_modules/vitest/vitest.mjs run unit/compatible-custom-headers.test.js unit/review-l-provider-nodes.test.js unit/provider-node-identity-15987.test.js unit/provider-node-delete-custom-models.test.js unit/port9r-provider-node-icon-1829.test.js unit/review-w-export-scrub.test.js unit/review-m-db-export.test.js unit/database-import-route.test.js unit/website-demo-contract.test.js --maxWorkers=2 --silent=passed-only
```

Exit 0: 9 files, 56 tests passed. `unit/website-demo-contract.test.js` passed
its 3 tests. `unit/provider-node-identity-15987.test.js` printed
`MaxListenersExceededWarning: Possible EventEmitter memory leak detected. 11 beforeExit listeners added to [process]. MaxListeners is 10.`
No focused suite failed. Scoped ESLint on the six owned source files,
`node scripts/check-docs.mjs` and `git diff --check` exited 0
(`/var/tmp/dd-orq.fK6NxU/scoped-checks.log`). The same docs and whitespace
commands exited 0 after this section was added
(`/var/tmp/dd-orq.M3y9ba/post-report.log`).

The broad gate was not rerun. This focused set has no remaining red command.
Independent gate and cross-family review remain required. These results do not
establish readiness and do not activate public headers.
