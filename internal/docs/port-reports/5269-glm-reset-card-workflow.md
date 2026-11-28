# Frozen #5269 GLM reset-card workflow (#2034, #1072)

## Exact composition and implementation plan

Local extension base: `11aec893e741a8e1724ec4402aa7b7d238f3a90e`.
Readonly transfer: bloodf/durindoor `sync/glm-reset-inventory-5269-a93a6385`, base
`564ce417816ce3422531864924672591c2f48630`, head `a93a63855decb2f96bf893a347030ef92164e0fc`.
Only the following five files were copied, after verifying their Git blob hashes
against the supplied transfer manifest; no parent integration history was merged.
All five remain byte-identical, including the inventory helper and old report.

| Actual transferred path | Immutable blob |
| --- | --- |
| `internal/docs/port-reports/5269-glm-readonly-reset-inventory.md` | `49cf0c20df46dceb2bcb391d8c39dcf611b1c940` |
| `open-sse/services/usage/glmResetCards.js` | `fdc548b02ae69fbe7523044e5d06e4a2dba7feec` |
| `src/app/api/usage/[connectionId]/glm-reset-cards/route.js` | `bed15a5d858dbc473b0814e31046214a33e381b1` |
| `tests/unit/glm-reset-card-inventory-5269.test.js` | `eb723cdeb9dda173f4673e176e1a48072d444652` |
| `tests/unit/glm-reset-cards-route-5269.test.js` | `36d411a16da0e9be12c66a4186ece17ef38e211d` |

The new redemption suite has exists guards for these five actual paths and
asserts their full Git blob hashes. The old native receipt of 70 tests / 3 suites
belongs to [a93a6385](https://github.com/bloodf/durindoor/blob/a93a63855decb2f96bf893a347030ef92164e0fc/internal/docs/port-reports/5269-glm-readonly-reset-inventory.md);
it is not a current extension pass.

Plan: (1) compose and verify the five blobs; (2) read frozen action/UI source;
(3) add a companion consuming helper and operator-only scoped POST;
(4) connect the released ProviderLimits row/actions/modal to card selection and
confirmation using existing components; (5) run mocked helper/route and actual DOM
interactions, root lint, typecheck and related checks; (6) commit for independent review.
The companion helper preserves the immutable inventory module's export contract.

## Frozen source facets and local behavior

Comparison is decolua/9router #5269 exact base
`1855aa44473e88feac9d3f131b9c0c5fc9706b68` to head
`ee22ebbc44eec4221e5fdcf3117fff9a5bcdf89c`. Complete action/UI hunks were read.
The source [usage helper](https://github.com/decolua/9router/blob/ee22ebbc44eec4221e5fdcf3117fff9a5bcdf89c/open-sse/services/usage/glm.js)
and [registry](https://github.com/decolua/9router/blob/ee22ebbc44eec4221e5fdcf3117fff9a5bcdf89c/open-sse/providers/registry/glm.js)
define POST `https://api.z.ai/api/biz/customer-package-reset/use` with
`{targetType:"PERSONAL", resetType:card.type, recordId:card.recordId, requestId:crypto.randomUUID()}`.
Only HTTP success plus `success === true` and numeric code 0 or 200 confirms use.
No upstream error text or extra fields are exposed.

The source [GLM controls](https://github.com/decolua/9router/blob/ee22ebbc44eec4221e5fdcf3117fff9a5bcdf89c/src/app/(dashboard)/dashboard/usage/components/ProviderLimits/resetProviders/glm.js),
[common controls](https://github.com/decolua/9router/blob/ee22ebbc44eec4221e5fdcf3117fff9a5bcdf89c/src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCredits.js),
[recovery logic](https://github.com/decolua/9router/blob/ee22ebbc44eec4221e5fdcf3117fff9a5bcdf89c/src/app/(dashboard)/dashboard/usage/components/ProviderLimits/glmResetCardsLogic.js),
and [route](https://github.com/decolua/9router/blob/ee22ebbc44eec4221e5fdcf3117fff9a5bcdf89c/src/app/api/usage/[connectionId]/glm-reset-cards/route.js)
provide selection, confirmation, unknown-outcome recovery and concurrency facets.
Local code adapts them to released Modal, ConfirmDialog, DataTable, Button,
EmptyState, account labels, date helpers and `dd-*` tokens. No layout redesign.

`POST /api/usage/[connectionId]/glm-reset-cards/redeem` checks canonical
`isOperatorRequest`, `canAccessManagementApi`, shared same-origin policy and
cross-site metadata before lookup. An inference/admin API key alone is not an
operator. JSON accepts only recordId and type. Saved provider/auth/credential and
fresh eligible, unexpired inventory must agree with the exact typed selection.
The existing GET remains read-only. The selected connection's credential and
resolved proxy are used unchanged; no refresh, credential writes, URL override,
automatic retry or direct fallback. The consuming fetch uses `noTransportReplay`,
redirect refusal, strict TLS, a fresh socket and a 15-second headers/body deadline.
Concurrent consumption for one connection is refused. All public errors are fixed.

No inventory consumption occurs on startup/load. Users explicitly open, select,
review account/card/expiry, then confirm. Pending controls and a synchronous latch
prevent double submit. Loading, empty, expired, retryable inventory failure,
confirmed success and unknown outcome have distinct UI states. Success attempts
quota and inventory refresh; failed/unknown POST refreshes inventory without replay.
A local pending marker is saved before POST. Unknown results remain blocked across
modal close/reopen until inventory is readable and the user acknowledges checking
the provider dashboard. Storage failure fails closed. Components are keyed by
connection and ignore stale reads/POST completions after unmount. Existing Codex
and Claude controls/payloads remain in their original paths.

## Verification and acceptance boundaries

All provider/account calls are synthetic mocks; no real credit was consumed.
Supplied Senior Frontend v2.0.0 and UI checklist were read in full. Owner phase
overrides build/browser instructions: DOM fixtures now, real browser/Storybook,
keyboard/mobile/screenshots/unhappy paths pending the final project checkpoint.
Account access remains **not tested live / waived**, not whole-#5269 acceptance.
Independent cross-family review is still required and no agent was launched.

Commands use `env -i`, a private `/var/tmp/dd-glm5269-gate` HOME/DATA_DIR/TMPDIR,
cache/store, no provider/publisher credentials, timeout 295 and maxWorkers=2.
All checks below ran on base HEAD `11aec893e741a8e1724ec4402aa7b7d238f3a90e`
with the uncommitted extension. Raw first failures were retained before changes:

- `first-focused.log`: config startup could not resolve `playwright/package.json`.
  The initial log-print wrapper returned 0; it did not retain the failing Vitest exit.
  Existing dependencies were exposed with ignored worktree-local links; no package/lock edits.
- `focused-2.log`: 28 helper/route tests passed; DOM collection could not resolve React (exit 1).
  Worktree links repaired; one missing await in the new assertion was corrected.
- `focused-3.log`: 37 passed / 1 failed, missing `setErrors` callback in the new harness (exit 1).
- `five-file-evidence.log`: 107 passed / 1 failed, immutable inventory export assertion (exit 1).
  Redemption moved to a companion file; immutable tests were not altered.
- `five-file-evidence-2.log`: 112 passed / 1 failed, account identity absent from subtitle (exit 1).
  Reused the existing secondary account-label helper in the new modal and confirmation.
- Root `pnpm run lint`: exit 0, 366 warnings, anti-slop 0 diagnostics at that revision.
  pnpm automatically populated existing locked root dependencies in this checkout.
- Whole-project TypeScript command with `--project jsconfig.json --noEmit --allowJs
  --jsx react-jsx --skipLibCheck --ignoreDeprecations 6.0`: exit 2. First error:
  `omp-extension/index.test.ts(1,38) TS2307 Cannot find module 'bun:test'`;
  further existing extension errors are in `typecheck.log`. No changed TypeScript files.

Final scoped results are recorded below after verification. No baseline, config,
stories, generated manifests or prohibited source paths were changed. No build,
full inventory, server, preview, browser, Docker, production or release commands ran.

### Current extension receipts

- Final five-file command: exists guards for
  `tests/unit/glm-reset-card-inventory-5269.test.js`,
  `tests/unit/glm-reset-cards-route-5269.test.js`,
  `tests/unit/glm-reset-redeem-5269.test.js`,
  `tests/unit/glm-reset-ui-5269.test.js`, and
  `tests/unit/provider-usage-route.test.js`, followed by explicit Vitest `run`
  with `--config tests/vitest.config.js --maxWorkers=2`.
  `final-five-guards.log`: 5 suites / 115 tests passed, exit 0. The redemption suite also
  asserts the five immutable source blobs listed above. The UI suite contains
  17 actual ReactDOM/act/testing-library DOM interactions, including the released
  ProviderGroupCard GLM/Codex/Claude controls, storage refusal, expiry during
  confirmation, unknown recovery, stale GET/POST completion and stale Codex load.
- Current root lint (`root-lint-current.log`) passed, exit 0; anti-slop 0 diagnostics
  across 3765 files. One new effect-fetch warning is retained, not suppressed.
- `scripts/checks-select.mjs` selected 557 unique related/scoped test files.
  Executing that exact union with two isolated workers reached its 295-second
  ceiling, exit 124 (`native-related.log`); incomplete, **not a gate pass**.
  No failed tests were skipped or selectors reduced. Passing partial results
  include the security authorization matrix/routes and dashboard guard suites.
- Vitest's own `related --run --maxWorkers=2` over every changed JavaScript source
  exhausted the default approximately 4 GB Node heap during graph collection:
  `FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory`.
  Child return -6 / wrapper exit 250 (`vitest-related.log`), no test collection pass.
  No unchanged retry or resource override was attempted.
- `node scripts/check-docs.mjs` and `node scripts/check-agent-index.mjs` passed.
- `node scripts/gen-provider-catalog.mjs --check` exited 1:
  `docs/providers/catalog.mdx drift detected`. That file and its catalog inputs
  are unchanged from local base; no generated catalog was edited for this task.
- Commitlint CLI is absent from the existing installation. This is not a
  commitlint pass. The conventional subject and required references are supplied.
- `git diff --check`, staged whitespace checks, and the empty failure-baseline guard
  passed. Final SHA and clean status are supplied in the handoff after commit.

Implementation is ready for independent review, **not qualified for merge**.
Remaining: independent cross-family review; exact-head orchestrator scoped gate
with typecheck/catalog/related-run blockers resolved by their owners; commitlint;
final project browser/Storybook acceptance. No live credit/account acceptance claim.

## Native evidence filename correction

The native gate rejected head `c14d609cccb661dacd6d458754c7b5b37ba760e0`
at its `evidence` step, exit 1 with no output, before Vitest started. Replaying
its stored command unchanged reproduced that exact result. The immutable HEAD
blob assertions succeeded; the next guard required this report's exact filename,
`internal/docs/port-reports/5269-glm-reset-card-workflow.md`, which was absent.
The stored command additionally requires these five actual test files:

1. `tests/unit/glm-reset-card-redemption-5269.test.js`
2. `tests/unit/glm-reset-card-redemption-route-5269.test.js`
3. `tests/unit/glm-reset-card-workflow-ui-5269.test.js`
4. `tests/unit/glm-reset-card-inventory-5269.test.js`
5. `tests/unit/glm-reset-cards-route-5269.test.js`

The report and UI suite now use those exact names. The combined redemption suite
was split into real-helper and real-route suites. Every prior assertion remains;
the helper suite adds direct fixed-proxy, success-code, missing-credential and
unknown-outcome checks. The source-blob exists/hash assertions remain intact.
No production code, immutable source file, gate command or test selector changed.
Earlier receipts above refer to the pre-correction filenames at their stated heads.
The companion redemption helper and GLM modal remain scoped implementation files;
the native gate's outside-paths metadata flagged them but did not list them as a
failure. They preserve the immutable inventory export contract and isolate the
existing Codex/Claude modal behavior respectively.

Correction receipt: the native plan's `evidence` shell command was extracted
without edits and executed with its original three immutable HEAD SHA assertions,
report guard, five exists guards, private `env -i` environment, 295-second ceiling
and two-worker Vitest command. Result: **5 suites / 116 tests passed, exit 0**
(`evidence-correction.log`). No runtime code changed during this correction.
This fixes the native evidence failure; it does not change the earlier recorded
broader-gate blockers or pending independent/browser acceptance.


## Current continuation: reproduced review finding before runtime correction

Assembly base is `d2119a46012` (full SHA recorded in final receipt). The prior
owned implementation was composed file-by-file from
`fd30df2e5ddd4350314420e9a41449a8ee1ecf5c`, without its parent history. Existing
released UI files at this base matched the prior extension base exactly.
All five frozen transfer blobs were verified before that composition.
The qualified NoTrack/Blackbox/controller integration files are untouched.

Before any runtime correction, command
`node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js tests/unit/glm-reset-card-workflow-ui-5269.test.js --maxWorkers=2`
ran under private credential-stripped HOME/DATA_DIR/TMP/cache/store, timeout 295.
First attempt exited 1 before collection: root dependency link could not resolve
`playwright/package.json`. Only this checkout's ignored node_modules link was
changed to the prior worktree's existing installation; no dependencies installed.
Then `denial-red-config-fixed.log` exited 1: 26 DOM tests, 4 failed, 22 passed.
The four new 400/403/404/409 cases expected the server's fixed
`Selected card is unavailable or expired. Refresh inventory.` but received
`Reset outcome is unknown. Refresh inventory and check the Z.ai dashboard before using another card.`
All original 17 DOM cases remained present and passed. Five new ambiguous-body
cases passed, confirming the existing fence must be retained for those cases.
Evidence directory: `/var/tmp/dd-glm5269-finish-phbe6fu6` (private local receipt).

The additional stale-success DOM regression also reproduced before runtime edits:
`stale-and-denial-red.log`, same command, exit 1; 27 tests, 5 failed / 22 passed.
At UI test line 179, the original account refresh was expected once with
`["a", "glm", {force:true}]` but received zero calls after opening/selecting B.
This confirms a separate narrow callback-order defect. The original stale-post
case remains, with its obsolete zero-refresh assertion corrected to require A's
refresh; all replacement-modal state/marker assertions are retained.


## Current correction and scoped receipt

Exact current assembly base: `d2119a4601291bbffbd343b20c775a472a184fbb`.
The correction changes only the owned GLM modal and its DOM suite beyond the
previously authored fd30 implementation, plus this report. Backend/readonly
files retain their prior bytes. The current diff includes that implementation
because this fresh integration base did not yet contain the GLM workflow.

Known pre-send refusals require a parsed `reset:false`, boolean `uncertain:false`,
a recognized local status/code, and its matching fixed public message. They clear
the consumption marker, display that fixed error and refresh inventory. Unknown
codes, invalid/missing/mismatched bodies, nonboolean uncertainty, transport failure
and `uncertain:true` retain the marker. Nothing triggers a second POST. Selecting
again still requires an explicit new confirmation. On known success, quota refresh
uses the captured original connection even after modal replacement; old completions
do not change the replacement account's notices, inventory or selected radio.

After correction, `five-final.log`: **5 suites / 128 tests passed**, exit 0,
including 29 real DOM interactions and all original 17 cases. All provider/account
calls are mocked. Same five explicit test files and command as the native evidence
inventory, timeout 295, maxWorkers=2, private credential-stripped environment.
The three immutable GET/test guards and all five transfer blob hashes remain
unchanged. Common fixtures remain exactly
`0f0043cbc06a698872bc01b71b7b687cef25b21d` (NoTrack) and
`d3431b198ebce43b37d8764bc14b75c160b43b5c` (Blackbox); no duplicate fix applied.
Root `node node_modules/eslint/bin/eslint.js src` passed, exit 0 (366 warnings).
`node scripts/check-anti-slop.mjs` passed, exit 0, zero diagnostics / 3766 files.
Documentation integrity passed. Whitespace and empty-baseline guards passed.
Commitlint CLI remains absent; no installation or claimed commitlint pass.

The earlier fd30 116/5 native focused receipt and its broader NoTrack failure
remain historical evidence. This correction does not claim an overall review
PASS. Native orchestrator lint/typecheck/related checks remain mandatory; no
redundant broad local related run was started, as directed by the handoff.
Independent review of this correction and final real-browser/Storybook keyboard,
phone, screenshot and unhappy-path acceptance remain pending. No real credits,
live provider calls, build, browser, server, full inventory or deployment ran.

Current typecheck command:
`node node_modules/.pnpm/typescript@6.0.3/node_modules/typescript/bin/tsc --project jsconfig.json --noEmit --allowJs --jsx react-jsx --skipLibCheck --ignoreDeprecations 6.0`.
It aborted after approximately 96 seconds at the default approximately 4 GB heap:
`FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory`.
Child exit -6, wrapper exit 250, preserved in `typecheck.log`. No unchanged retry,
resource override or typecheck pass is claimed. This remains a gate blocker.

## Fresh qualified-base demo continuation (2026-11-28)

Current assembly base: `d453f8a7dbadbca3ad570b3d3e498c45b8c8d1ca`.
First composed the five manifest files and verified every blob above, then
composed the sixteen owned paths from `bba9daf566200496b7b80c3a8528b92b9d0c690f`
without importing its parent history. All fifteen runtime/test/readonly files
remain exact bba bytes; only this report is extended. Qualified NoTrack,
Blackbox and other common fixtures are unchanged from the fresh base.

Applied the full supplied senior-frontend guidance and UI checklist under the
owner's DOM-only phase override. Existing UI components, labels and tokens are
preserved. Real-browser/Storybook keyboard, phone, screenshot and unhappy-path
acceptance remains pending the final checkpoint; DOM evidence is not browser
acceptance.

Before demo runtime edits, reproduced the existing website contract failure:
`website-demo-contract.test.js:58` expected `[]`, received
`['/api/usage/:param/glm-reset-cards']`; exit 1, 1 failed / 2 passed.
Also temporarily used the fd30 modal with the unchanged bba DOM suite to prove
the review findings before restoring the bba correction. Exit 1, 6 failed / 23
passed: four definite 400/403/404/409 denials received the unknown-outcome warning
instead of their fixed server errors (line 95); both stale-success tests expected
one original-account refresh and received zero (lines 178 and 189). Restored
bba's narrow refusal classification and captured-account refresh after proof;
no additional API/helper/UI edits were necessary. Unknown fences and all prior
29 DOM cases remain intact.

First attempts failed before collection with `Cannot find module
'playwright/package.json'`, exit 1. Preserved those logs before changing only this
checkout's ignored dependency link to the prior GLM checkout's existing package
tree. No package installation, lockfile/config edits or fixture fixes occurred.
Private logs: `/tmp/glm5269-private/{refusal-stale-red,demo-contract-red,
refusal-stale-red-resolved,demo-contract-red-resolved,focused-seven,
focused-seven-final}.log`. Each log records command, base HEAD, exit and elapsed
time. Commands run with a fresh allowlisted environment (no inherited credentials),
private HOME/DATA_DIR/TMP/cache/store, a 295-second deadline, no cache and at most
two workers. Initial failures remain historical; none are relabeled PASS.

The only new demo runtime paths are `website/src/mock/handlers/usage.js` and
`website/src/mock/handlers/usage/glmResetCards.js`. They register literal GET
inventory and POST `/redeem` handlers through the existing usage domain. These
are browser-local synthetic cards, never live credits or provider calls. GET
returns the real `{availableCount,cards:[{recordId,type,expiresAt}]}` DTO, filtering
expired/ineligible cards. POST validates the exact typed card and selected account,
returns the real `{reset,uncertain}` success or fixed error envelope, and consumes
only that synthetic card. Repeated selection returns a definite 409. The per-account
`usage.glmResetCards.controls` store supports `inventoryError` and `outcome` values
`denied` / `unknown` for mocked unhappy paths. Unknown simulates one possible lost
response after synthetic consumption; it never claims that a live operation ran.
No default POST/retry occurs. The released modal still requires selection and
explicit confirmation; pending/double-submit and unknown recovery remain owned
by the existing consumer. Other accounts' cards and modal state remain isolated.

Exact focused evidence inventory (all seven actual files guarded by the new demo
suite; the original helper suite retains all five exists/blob assertions):

1. `tests/unit/glm-reset-card-inventory-5269.test.js`
2. `tests/unit/glm-reset-cards-route-5269.test.js`
3. `tests/unit/glm-reset-card-redemption-5269.test.js`
4. `tests/unit/glm-reset-card-redemption-route-5269.test.js`
5. `tests/unit/glm-reset-card-workflow-ui-5269.test.js`
6. `tests/unit/glm-reset-card-demo-5269.test.js`
7. `tests/unit/website-demo-contract.test.js`

Command: `node tests/node_modules/vitest/vitest.mjs run --config
tests/vitest.config.js <the seven explicit paths above> --maxWorkers=2 --no-cache`.
The first guard-extended run (`focused-seven-final.log`) failed with 141 passed /
1 failed: happy-dom’s global URL object was unsuitable for Node fs existsSync.
Changed only the new guard to use node:url’s URL class; all paths and immutable
SHA expectations remain exact. The corrected run (`focused-seven-guard-fixed.log`)
passes **7 suites / 142 tests**, exit 0, including 11 new demo cases.
They exercise real router responses and released ReactDOM/act interactions:
read-only inventory, selection/confirm/pending/doubleclick, success refresh,
definite/unknown outcomes without replay, expiry/missing/foreign cards, empty/error
inventory and account isolation. Existing 128 GLM cases and three website cases
remain unchanged. The website contract blob is guarded as
`b38c407889b4a28816c8960545eb7e4d2ae1736c`; no unsupported allowlist was added.
All five transfer blobs, including the three immutable GET/test blobs, match.
Whitespace and empty-baseline guards pass. No unrelated files were changed.

Root lint/typecheck/related checks remain mandatory in the independent native gate
on the committed head. Per this continuation's focused-only instruction, no
redundant broad local gate was run and no native current-head PASS is claimed.
The earlier full-JS typecheck OOM receipt remains historical. Independent review
of the new demo extension is still required. No push, PR, merge, real account,
live credit, build, browser, server, full inventory, Docker or deployment ran.

## Native anti-slop correction

The native checks step rejected `fa07ad0847b47180bf1a93a558f8cd3698a1f731`
with exit 1: `no-runtime-typeof` at demo helper lines 11 and 38. Replaced only
those two string predicates with the existing shared `isString` helper. The
trim/length, identity, expiry and no-replay contracts remain unchanged; no test
or fixture edits were needed. `node scripts/check-anti-slop.mjs` now exits 0,
zero diagnostics across 3777 files (`anti-slop-correction.log`). The same seven
explicit focused suites exit 0, **142 tests passed**
(`focused-type-predicate-correction.log`). Both used the existing private,
credential-stripped runner with 295-second deadlines and at most two workers.
Native gate and independent review still own overall acceptance.
