# Provider models management policy

Base: `6b4801e012d50b7f82d82553f2a5a069accd22cd`.

Adds only `/api/provider-models` to the existing decoded exact management list.
GET reads operational visibility configuration; PATCH changes it. The existing
handler's `canAccessManagementApi` remains intact. The outer guard now selects
its existing management branch, including its Origin and admin-scope contracts.
No key grants, session checks, operator checks, prefixes or auth helpers change.

The route blob is `80caa0dad383b41c0fcd0a49d582b80fcfa5b8d8`, inherited
from visibility-catalog-api. This unit does not claim that route's authorship
or absorb accounting source. The reported identical base/head accounting
inventory failure is upstream context, not independent evidence collected here.
The default-session inventory and all existing security assertions are unchanged.

## Evidence and limits

The mandatory reproduction command failed before collection, exit 1:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/provider-models-management-policy.test.js && test -f unit/review-r-origin-helpers.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/provider-models-management-policy.test.js unit/review-r-origin-helpers.test.js --maxWorkers=2'
```

```text
Error: Cannot find module '/home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-fix-provider-f9b5444bf1b1d241/tests/node_modules/vitest/vitest.mjs'
code: 'MODULE_NOT_FOUND'
Node.js v24.22.2
```

No installs, dependency repairs or relinks were attempted. Actual guard/route
reproduction and the unchanged `review-r-origin-helpers.test.js` pass remain
unproven. Root lint, build, typecheck, docs/catalog/inventory and related-test
owner gates remain outstanding. This commit is source-only, not merge-ready.
No full inventory, browser, e2e, live account or service checks were run.

A dependency-free Node import of the actual `classifyRoute` reproduced GET and
PATCH as `session` before the edit. After the edit, assertions passed for both
methods: exact and encoded `provider%2Dmodels` / `%70rovider-models` spellings
classify as management; `/child`, trailing slash, `X` suffix and encoded child
separator retain session classification. These commands used the same private,
credential-stripped evidence wrapper and 295-second outer ceiling.

The new regression suite imports the real Next request/response, classifier,
proxy and GET/PATCH handlers. Only DB and authentication/peer fixtures are mocked.
It covers unauthenticated, foreign-Origin, same-origin session, admin and
non-admin key, query-key, CLI, trusted/untrusted loopback, requireLogin,
encoded/malformed paths and adjacent/public/protected controls. Runtime results
are pending, so these tests are not proof that an exact entry is sufficient.
If they expose a need for broader changes, report the exact failure first.

`node --check tests/unit/provider-models-management-policy.test.js` and
`git diff --check` passed after correcting an initial syntax-check failure
(`Unexpected token ')'` at line 72). The protected origin-helper suite was
never edited. Only the three authorized paths belong to this commit.

## Rejected owner gate follow-up

The owner supplied a selected-test gate failure: 11 failed assertions, 18 passed,
with 1 failed and 1 passed file. The supplied tail identifies the frozen-oracle
comparison at `tests/unit/review-x-route-policy.test.js:206`; it does not include
the exact gate command or the complete report. No claim is made about which
other suite passed.

A dependency-free isolated Node probe executed that test's existing frozen
oracle and real route corpus against the actual classifier. For each of its
ten method inputs, classification differences are exactly:

```text
/api/provider-models
/api/provider%2Dmodels
/api%2Fprovider-models
/api/provider-model%73
```

Management-membership differences are the same four paths. This accounts for
all eleven reported oracle-comparison failures. Each path decodes to the one
new exact entry. The oracle still classifies them as session/non-management.
There are no other differences in those comparisons. The probe exits 0 and
prints the differences; it is diagnosis, not a passing Vitest gate.

The frozen oracle explicitly says not to fix or regenerate it. Its test file
is outside this unit's three owned paths. Permission was requested for a bounded
assertion of the intentional differences outside the frozen oracle. Until that
scope is authorized, neither the oracle nor its assertions have been changed.
Removing the production entry would undo the authorized behavior change.

This checkout still has neither root nor test node_modules. No install or
relink was attempted. The original mandatory Vitest command remains unavailable
locally. The owner gate remains failed; this report-only follow-up does not
claim to fix it.

## Authorized frozen-oracle delta assertions

The owner authorized only `tests/unit/review-x-route-policy.test.js` in addition
to the original paths. Its frozen oracle block, from its opening marker through
its closing marker, has identical SHA256 before and after:

```text
f1657ed1a32b3b74988dc614a96d5219e9795f4d5e1a36f50be9ec9c91ffb3c7
```

The test now expects the exact four-path delta listed above in corpus order,
using a literal list independent of the route table. For every METHODS input it
also asserts literal old-session/new-management results for each path. Management
membership checks assert old false/new true. No paths are filtered out. The
frozen oracle, corpus, METHODS, unrelated assertions, default-session inventory
and protected origin-helper suite remain unchanged. Child/suffix/encoding
controls stay in the full corpus comparison.

The isolated dependency-free probe passed all ten method-input comparisons
against that literal set and all unrelated public-membership comparisons.
Syntax and diff checks passed. This is supporting evidence, not Vitest proof.

Both commands below were attempted through the same credential-stripped private
evidence wrapper, with a 295-second outer ceiling, and failed before collection
with exit 1 and `MODULE_NOT_FOUND` for `tests/node_modules/vitest/vitest.mjs`:

```sh
cd tests && test -f unit/provider-models-management-policy.test.js && test -f unit/review-r-origin-helpers.test.js && timeout 290 node node_modules/vitest/vitest.mjs run unit/provider-models-management-policy.test.js unit/review-r-origin-helpers.test.js unit/review-x-route-policy.test.js --maxWorkers=2
cd tests && timeout 290 node node_modules/vitest/vitest.mjs related ../src/lib/auth/routePolicy.js unit/provider-models-management-policy.test.js unit/review-x-route-policy.test.js --run --maxWorkers=2
```

No installs, repairs or relinks were performed. The full related gate was
attempted but has not passed. Docs integrity and registry-index checks passed.
The provider catalog check failed with exit 1:

```text
docs/providers/catalog.mdx drift detected. Run `npm run gen:provider-catalog` and commit the result.
```

That catalog is outside the authorized paths and was not regenerated.

Root lint (`timeout 290 pnpm run lint`) passed, exit 0, with 349 warnings and
zero errors; the anti-slop gate also passed. Its generated tracked bundle was
restored byte-for-byte to HEAD to retain the authorized scope. The frozen
oracle, corpus, METHODS and protected origin-helper test were independently
compared against HEAD and confirmed byte-identical. Commitlint and standalone
typecheck executables are absent; no package downloads were attempted for them.
The original exact two-suite evidence command was reattempted and again failed
before collection with the same missing-Vitest error.

Build (`timeout 290 pnpm run build`, inside the 295-second private wrapper)
exited 124 at its ceiling. It generated all 183 static pages and reached
collecting build traces, but completion and the CLI build were not proven.
The reduced owner gate is therefore incomplete and this head is not merge-ready.


## Bounded continuation recovery

The continuation started from clean `d7674709e54b137006fe6cd38c34ff0bc4ddd605`.
The named preserved branch still points to
`0a32b3c792ba1d6b7e13c1ed0c3d1e8595905a14`, which does not contain the
owned fix. The original fix was preserved in
`49d9a469877500ddba4ea8209f69b4b0119a58e3`; its authorized parity correction
and evidence are preserved in `96e08051347b24957d087cae9663bfa7b9b8d19e`.
Only the four authorized files were recovered from that latter commit onto the
continuation base. Existing dependencies and unrelated integration work remain.
Neither preserved branch was moved.

Both prior gate logs and their JSON records were read. The log files contain
only verdict summaries; the JSON records retain step results and output tails,
not complete raw test output. Both record a passing 14-test focused run and
11 failing route-policy parity assertions. These are historical results, not
proof for the recovered candidate.

The original two-suite evidence command shown above was attempted in the
credential-stripped private wrapper and exited 1 before collection because
`tests/node_modules/vitest/vitest.mjs` is absent. The following additional
selected command failed for the same reason:

```sh
cd tests && timeout 280 node node_modules/vitest/vitest.mjs run unit/provider-models-management-policy.test.js unit/review-r-origin-helpers.test.js unit/review-x-route-policy.test.js --maxWorkers=2
```

No dependencies were installed or borrowed links changed. Syntax checks for the
three JavaScript files, staged diff whitespace checks, and
`timeout 120 node scripts/check-docs.mjs` passed in the private wrapper.
A dependency-free probe using the actual frozen oracle and filesystem route
corpus passed all ten method comparisons against the literal four-path delta,
public/local-only/management membership checks, and OAuth/model-list traits.
This probe does not execute the guard or handler and does not replace Vitest.

The frozen block SHA256 remains
`f1657ed1a32b3b74988dc614a96d5219e9795f4d5e1a36f50be9ec9c91ffb3c7`
before and after recovery. The corpus construction, METHODS and protected
origin-helper test were compared with the continuation base and are byte-identical.
The exact delta remains the four paths listed above; no broad parity exception
or oracle regeneration was introduced. The focused Vitest gate remains
unresolved, and this continuation does not establish full PR readiness.


## Owner gate result on recovered head

The saved continuation gate tested exact head
`041eb380c8a60a62e767186476c1542f6fd21696`. Its focused evidence step
passed both suites, 14 tests total. Its selected checks ran the provider-models
suite and route-policy review suite: 29 tests passed, including all 19 route
policy tests. The retry also passed those 29 tests. The checks step nevertheless
exited 1 and the gate rejected the candidate with this flag:

```text
test-weakened tests/unit/review-x-route-policy.test.js — 3 lines removed
```

The three replaced lines are the classification, management-membership and
guard-export comparisons against the frozen oracle. They now assert the exact
literal four-path delta instead of an empty delta. Each comparison still scans
the complete unchanged corpus; additional assertions require literal old-session
and new-management outcomes, and false-to-true membership. This is the narrow
change explicitly authorized by the original order. Reinstating empty-delta
expectations would reinstate the eleven known failures and contradict that order.
No test code was changed in response to this structural flag. No oracle edits,
path filtering, skipped tests, gate edits or synthetic assertion lines were used
to make the flag disappear.

The frozen oracle, unrelated corpus, METHODS and protected origin-helper suite
were rechecked against continuation base `d7674709e54b137006fe6cd38c34ff0bc4ddd605`
and remain byte-identical. The frozen SHA256 remains the value recorded above.
The saved owner results resolve the earlier lack of runtime evidence for the
recovered head, but the structural rejection remains unresolved. The gate owner
must reconcile its removal flag with the explicitly authorized assertion change;
this worker cannot change gate policy or claim readiness. The evidence-only
follow-up does not alter the runtime-tested source or tests.

## Qualification after source-census correction

Recovered source and tests from candidate `5cbc17a66fee87075ae854e173167bee8d93b5be` onto integration base `3218f3bdca64b26cc37441c4092ccfb593fe0e3f`. The base includes source-census fix `2faa82ab17492c618c6843a3f5fccb6a970a2ebe`. The source and both changed test files match the candidate; the unchanged origin-helper test also matches it. The only production change is the exact decoded management entry. The four literal parity deltas remain `/api/provider-models`, `/api/provider%2Dmodels`, `/api%2Fprovider-models`, and `/api/provider-model%73`.

The prior broad lint failure came from generated pnpm source under private `.local-ci` state. The supplied diagnostic `cfc930790caebabc0d93977c89eea40991dab9b8` did not reproduce it, and the full checkpoint captured 1,179 vendor diagnostic paths. The source-census fix is present; this qualification did not establish that lint now passes.

The frozen oracle block, including both marker lines and their terminating newlines, has SHA-256 `f000c33fde18c1c99c5800708da5d3a64f3d1e1fadb984e0087c8093efa8acc8` at base, recovered worktree, and candidate. The earlier report hash used a different block boundary. `git diff --check` passed.

The requested focused command ran in a private credential-stripped environment with a 290-second ceiling:

```sh
cd tests && node node_modules/vitest/vitest.mjs run unit/provider-models-management-policy.test.js unit/review-x-route-policy.test.js unit/review-r-origin-helpers.test.js --maxWorkers=2
```

It exited 1 before collection: `MODULE_NOT_FOUND` for this checkout's `tests/node_modules/vitest/vitest.mjs`. No focused tests passed in this qualification run. The candidate's historical 29-test result remains separate evidence.

`pnpm run lint`, started with the same private environment and ceiling, unexpectedly installed root dependencies from an existing pnpm store before starting ESLint. This violated the no-install instruction. The process was stopped after discovery; lint did not finish. The generated root `node_modules` was left untouched under the no-repair/no-delete instruction. The scoped gate was not run after this unintended dependency mutation. No scoped pass is claimed. Cross-family review remains required, as do clean-environment focused and scoped checks with actual lint.
