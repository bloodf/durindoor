# Current main and provider auth reconciliation (#2034)

Local reconciliation only. The earlier failed unit and its diagnostic remain historical evidence;
this report does not mark that unit passed or claim gate qualification. No push, GitHub merge,
provider activation, browser, e2e, Docker, full inventory, test:ci or local-ci run was performed.

## Exact revisions

- Unit checkout/branch: `orq/tp47m5/reconcile-current-main-auth-2034-a1`.
- Launch and integration base: `f44f52ca6e27c9424eda349c1695c0e74fc270db`.
- Common ancestor with incoming main: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`.
- Exact incoming `origin/main`: `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`.
- Reconciled source head: `e0579552c48eb5e3e0636ad3793b2bdb42514427`.
  Its first/second parents are the launch/incoming revisions above.
- Initial reporting commit: `22e408d7d63ce171613cd259da79aff7e6bd741c`, whose parent is the
  reconciled source head above. Only this report changed in that initial reporting commit. Resolve the reporting commit with
  `git log -1 --format=%H -- internal/docs/port-reports/reconcile-current-main-auth-2034.md`.

Read the previous order, read-only, at
`/home/stormtrooper/Developer/github.com/bloodf/durindoor-auth/.orq/orders/sync-main-2711-auth.md`.
The checkout-local order path was absent. The owner confirmed that “held” was prose: the exact
retained source is `08fa1270a3d1cd903fb0ed4c252cd5693028c991`. No ancestry from that source was merged.

## Actual conflicts and resolutions

- `docs/providers/catalog.mdx` and `open-sse/providers/registry/index.js`: regenerated from the
  automatically merged authoritative modules. Also regenerated `open-sse/AGENT-INDEX.md`.
  Registry module differences from launch are only incoming Liquid and TrustedRouter changes;
  no staged/private provider was registered or activated. No barrel/index hand editing.
- `open-sse/handlers/chatCore.js`: retain the compression telemetry import alongside incoming
  changes. Early canonical `isolateZaiRequestProof` remains immediately after provider resolution,
  before provider validation/translation. Incoming cancellation, refresh, thinking and error fixes
  remain in the automatic merge; selected credential/error/accounting semantics remain intact.
- `open-sse/executors/zai-web.js`: retain the source-backed Local Storage re-import diagnostic.
  Incoming cookie wording is stale relative to the current integration capture contract.
- `tests/unit/cookie-flow-zai-web-2034.test.js`: resolve each cookie/Local Storage conflict to the
  current source-backed Local Storage cases. The resulting file is byte-identical to launch;
  no original launch cases, assertions, timeouts or skip states were removed or changed.
- `tests/unit/review-x-provider-secrets.test.js`: retain the MaxAI legacy `accessToken` credential
  inventory and comment. The resolved file is byte-identical to launch.
- `src/sse/services/auth/accountErrors.js`: both relative countdown ceilings now require incoming
  `source === "quota_text"` provenance. The fallback update also preserves integration's
  `!fallbackResult.creditsExhausted`, so a stated Anthropic credit pause beats stale short prose.
  Keep rendered-403 quota normalization, selected-account/credential isolation, scope-specific
  lockouts, cancellation, no-penalty request errors, durable reauth and no-replay/accounting guards.
  Add the retained stated-pause regression without replacing any existing cases.
- `tests/e2e/storybook-surfaces.json`: retain the automatic union; resolve only the two conflicting
  provider-detail proposal hashes and reconciliation metadata. Keep the integration's prior-build
  hashes as historical evidence, with actual merged counts (464 pending rows, 196 approved rows,
  1499 pending references). There are 660 unique row IDs and 1511 unique reference story IDs.
  Both parents' identities, approved source hashes, classifications, approved exceptions,
  scenario lists and review evidence were checked as active or historical approvals. The changed
  endpoint remains pending with its prior approval historical. No output was blessed.
- `internal/docs/port-reports/2034-zai-proof-fixture-prerequisite.md`,
  `internal/docs/port-reports/native-clova-studio-embedding.md`,
  `internal/docs/port-reports/native-nanogpt-embedding.md`: retain native preparation/bookkeeping
  and incoming source records, explicitly labelling incoming records historical where they differ.
  Neither historical candidate nor preparation prose qualifies this merged source.
- `internal/docs/zai-request-proof-provider-isolation-2034.md`: retain both incoming source-lineage
  validation disclosure and native gate follow-up. Historical results remain historical.

Two incoming report lines contained trailing whitespace, in
`review-omni-21346-request-id-deduplication.md` and `verify-omni-21399-vision-followups.md`;
trimmed only that whitespace for `git diff --check`.

## Minimal recovered and confirmed deltas

Recovered exactly the authored scanner and anchor patches from
`d8a8151b1f58f674fb76beceda5876d24202b2ff`, retained by `08fa1270a3d1cd903fb0ed4c252cd5693028c991`:

- `tests/unit/executor-staging-manifest.test.js`: binding-aware AST traversal follows real
  `node:worker_threads` Worker assets through supported literal packaged-root/sibling paths and
  their matching existsSync fallback. Positive controls exercise production DeepSeek pow source
  and both literal path forms. Negative controls reject unused strings, comments, dynamic paths,
  shadowed constructors/path/process, reassignment and missing inventory entries. Exact complete
  staging equality remains unchanged; the real worker stays isolated and runtime reachable.
  This file is byte-identical to the retained source head.
- `internal/docs/port-reports/deepseek-web-source-parity-2034.md`: meaningful
  `Integration reconciliation` heading restores both self-links while retaining the supersession
  disclosure and withdrawn opt-in proof limitations.

The owner separately confirmed applying only `auto-sync:${providerId}` and
`visible-models:${providerStorageAlias}` in `ProviderDetailSections.jsx`. Inspection found the
first on the auto-sync panel reused in the two conditional UI placements, and the second on the
visible-models modal later in the returned tree. Component props and identity suffixes are
unchanged. The historical source object `e4fb425886d3ad6e83cb423f010e32431ce920b4` is unavailable;
no exact patch identity or historical 17/17 execution is claimed. The new focused regression
reads the actual JSX expressions and exercises equal-identity sibling probes through rerenders,
independent provider/alias identity changes and unmounts, proving distinct keys and retained
remount boundaries. These are closed probes, not a browser or full dashboard run.

Existing Veo quota-preflight and accepted-job markers, PromptQL controlled-clock fixes, scoped
shared fixtures and response accounting remain. `cookiePublicFlow2034.js` is unchanged from
launch. Protected paths (`AGENTS.md`, `.github/**`, `tests/__baseline__/**`,
`tests/vitest.config.js`) have no diff from launch or incoming main. The incoming AGENTS content
is retained without hand editing. The failure baseline remains zero bytes.

## Commands and results

Post-orientation merge, generation, installation, tests and evidence commands use this private
wrapper (no provider/publisher credentials inherited):

```sh
env -i PATH="$PATH" LANG=C.UTF-8 \
  HOME=/tmp/reconcile-2034-private/home DATA_DIR=/tmp/reconcile-2034-private/data \
  TMPDIR=/tmp/reconcile-2034-private/tmp XDG_CACHE_HOME=/tmp/reconcile-2034-private/cache \
  npm_config_cache=/tmp/reconcile-2034-private/cache/npm \
  GIT_NO_LAZY_FETCH=1 GIT_OPTIONAL_LOCKS=0 timeout -k 5 295 <command>
```

Essential root and tests frozen installs passed, each with its own explicit unique store:
`pnpm install --frozen-lockfile --store-dir /tmp/reconcile-2034-private/store-root` and
`pnpm -C tests install --frozen-lockfile --store-dir /tmp/reconcile-2034-private/store-tests`.
No shared dependency relinking, CLI/website install or install for source-only checks occurred.

All generation commands passed:

```text
node scripts/gen-registry-index.mjs
node scripts/gen-agent-index.mjs
node scripts/gen-provider-catalog.mjs
node scripts/gen-registry-index.mjs --check
node scripts/check-agent-index.mjs
node scripts/gen-provider-catalog.mjs --check
```

Focused tests run from `tests/`, via
`node node_modules/vitest/vitest.mjs run <explicit-files> --maxWorkers=2 --reporter=verbose`.
Default isolation and all existing test timeouts/skip states remain unchanged.

| Final source selection | Files | Tests passed | Exit | Private evidence |
| --- | ---: | ---: | ---: | --- |
| Scanner, docs and secrets | 3 | 11 | 0 | `scanner-docs.log` |
| Z.ai, credit/quota, request errors and Veo | 9 | 192 | 0 | `auth.log` |
| Provider-detail key identities | 1 | 1 | 0 | `keys-final-2.log` |

Total: 13 distinct files, 204 passing tests, no failed or pending cases in these final selections.
The nine-file selection completed in 265.77 seconds, within its command ceiling.

Exact selectors:

```text
unit/executor-staging-manifest.test.js
unit/review-l-docs.test.js
unit/review-x-provider-secrets.test.js

unit/cookie-flow-zai-web-2034.test.js
unit/zai-request-proof-provider-isolation-2034.test.js
unit/zai-legacy-proof-envelope-isolation-2034.test.js
unit/port-omniroute-20457-quota-prose-ceiling.test.js
unit/anthropic-credit-quota-21440.test.js
unit/account-fallback-request-errors.test.js
unit/quota-preflight-route-coverage.test.js
unit/veo-optional-session-quota-preflight-2034.test.js
unit/veo-video-safe-account-fallback-2034.test.js

unit/provider-detail-sibling-keys-2034.test.js
```

Scoped ESLint passed for the manually reconciled chatCore, accountErrors and provider-detail
source, scanner/prose tests and new key test (`lint.log`). Generation and docs checks passed. After writing this report, the docs suite passed again
(3 tests, exit 0, `final-report-docs.log`); the final key-test ESLint check also passed.
The following evidence commands passed on the source head, with no unmerged paths or dirty tree:

```text
git merge-base --is-ancestor c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492 HEAD
git diff --check HEAD^ HEAD
git ls-files -u
git status --short
```

Earlier attempts remain non-passing evidence: the initial combined 12-file JSON selection
reached the 295-second ceiling (exit 124); it is superseded only for focused coverage by the
successful smaller selections. The new key test initially failed collection because Vite rewrote
its `new URL` asset lookup to a non-file scheme; changed the test lookup to a resolved filesystem
path. A root-cwd attempt without the tests config failed to locate root Vitest; a subsequent
attempt reported a worker-start timeout without collecting tests. The final configured tests-cwd
run passed. No test was skipped, weakened, given a longer timeout, or declared passed from those
failed/empty runs. Private logs are under `/tmp/reconcile-2034-private/`.

## Limits

Mocks establish local routing, credential/proof isolation and accounting contracts only. They do
not establish live provider authentication, quota accuracy or production accounting. Prior
Storybook built-index/source-census hashes are evidence from prior builds; their runtime status
remains pending. The historical failed unit is not qualified by this scoped run. Gate and
independent review remain orchestration responsibilities; no gate configuration or script changed.


## Gate feedback repair (base 22e408d7d63)

The owner rejected the initial unit. Read-only gate evidence:
`/home/stormtrooper/Developer/github.com/bloodf/durindoor-auth/.orq/units/reconcile-current-main-auth-2034/gate-1.json`.
Its `.log` is only a verdict stub; full raw stdout was not preserved. The first checks tail names
Firefly video deadline accounting (two receipts instead of one) among four failures; the other
three first-run failures cannot be reconstructed from the retained tail. The retry tail reports
one failure in Cloudflare embeddings. Neither attempt is passing qualification.

### Embeddings import regression

The automatic merge retained integration's `isFunction(adapter.embed)` branch but incoming main's
`isString`-only helper import. Exact launch `f44f52ca6e27c9424eda349c1695c0e74fc270db` imported
both `isFunction` and `isString`; restore that existing import, with no dispatch rewrite.
Incoming TrustedRouter redirect protection and abort/refresh changes remain untouched.

The unchanged `unit/cloudflare-embeddings-adapter.test.js` reproduces
`ReferenceError: isFunction is not defined` before the fix (1 failed, 2 passed, exit 1;
`cloudflare-before.log`). After the import restoration, Cloudflare plus native CLOVA Studio and
NanoGPT embedding suites pass 130/130 tests across three files (exit 0, `embedding-fix.log`).
The native/generic paths retain their exact existing assertions. No tests, timeouts or skips
were edited for this fix. Root-cwd attempts without the tests config failed to find root Vitest; only correctly
configured runs count as passing evidence. Scoped source ESLint and diff checks
also pass. All commands retain the private environment and per-command ceiling above.

### Flag dispositions

All three flagged review documents are byte-identical to exact incoming main:
`review-omni-21335-responses-receipt-totals.md`,
`review-omni-21336-claude-provisional-usage.md` and
`review-omni-21348-cors-origin-validation.md`. They contain substantive upstream reviews;
“placeholder” describes token accounting behavior, not unfinished documentation.

The following flagged unit files are also byte-identical to incoming main. Their changes are
incoming reviewed contracts, not deleted cases introduced by conflict resolution:

```text
arch-a2314c.test.js
browser-shard-cleanup-review.test.js
chat-policy-sequence.test.js
chatgpt-web-http-sha3-boringssl-5531.test.js
endpoint-page-client-regression.test.js
port-omniroute-20472-batch-item-limit.test.js
port-omniroute-21275-abort-chain.test.js
port-omniroute-free-catalog-retired.test.js
port9r-3863-cli-heap-from-system-memory.test.js
port9r-3871-bare-model-lookup.test.js
portor-stream-tail-20279.test.js
profile-expose-combo-only.test.js
profile-password-reauth.test.js
review-oidc-fixes.test.js
review-r-admit-migrate.test.js
review-x-settings-reauth-dialog.test.js
review-x-website-browser-suites.test.js
sqljs-max-flush-wait.test.js
```

The remaining flags have concrete dispositions already preserved in this tree:

- `executor-staging-manifest.test.js`: replaces the read expression with the same source binding
  plus real Worker traversal; strict inventory equality is intact and controls are additive.
- `port-omniroute-20457-quota-prose-ceiling.test.js`: expands its import for incoming header
  evidence cases and adds the credit-pause regression. All original assertions remain.
- `omniroute-simple-c-providers.test.js`: incoming Liquid endpoint/catalog contracts combine
  with integration's native Haiper/Leonardo image/video capabilities and expanded model lists.
  Cases still assert the supported and hidden capabilities; no generic assertion was dropped.
- `review-x-sse-final.test.js`: integration retains the reasoned bounded Kiro outcome-marker
  scanner inventory entry; upstream bytes are forwarded unchanged. No SSE test is skipped.
- `storybook-surfaces.json`: identities and approved fixture/scenario evidence from both parents
  remain active or historical, as checked above. Removed JSON lines alone do not show lost cases.

The broad incoming-path flag is expected for merging exact main into the launch integration;
no unrelated authored product changes or gate-script changes were added to silence flags.


### Firefly batch reconstruction and limits

The owner confirmed that no complete first-run stdout remains and authorized only the original
Firefly-containing batch. Reconstructed its selection using the exact original base/head:

```sh
git diff --no-renames --name-only --diff-filter=AMRT f44f52ca6e27c9424eda349c1695c0e74fc270db 22e408d7d63ce171613cd259da79aff7e6bd741c
git diff --no-renames --name-only --diff-filter=D f44f52ca6e27c9424eda349c1695c0e74fc270db 22e408d7d63ce171613cd259da79aff7e6bd741c
node scripts/checks-select.mjs <changed-list> <deleted-list>
```

Sorted the unique union of `.tests` and `.related`: 2044 selectors. The Firefly registration
suite falls in the second contiguous 50-file batch, offsets 50 through 99 (zero based). Ran
**only that batch, once**, from `tests/`, under the same private env-i wrapper with its 295-second
ceiling. Runner arguments:

```text
node node_modules/vitest/vitest.mjs run --isolate --silent=passed-only --reporter=dot --reporter=json --outputFile=/tmp/reconcile-2034-private/firefly-batch-results.json --maxWorkers=2 <exact-50-file-batch>
```

The run passed: 50 files, 759 tests, zero failed/pending, exit 0, 59.42 seconds. Exact selectors
are retained in `/tmp/reconcile-2034-private/firefly-batch.json`; inputs and reconstructed union
are retained as `gate-changed.txt`, `gate-deleted.txt`, `gate-selection.json`. Raw log and JSON
are `firefly-batch.log` and `firefly-batch-results.json` in that directory. The original Firefly
file and all other batch tests are unmodified. The only product change from original head
`22e408d7d63` is the helper-import repair described above; no Firefly runtime logic changed.

The Firefly suite also passed 19/19 alone (`firefly-repro.log`); its registration, flow and
isolation selection passed 70/70 across three files (`firefly-related.log`). These closed mocks
launch no real browser. The exact deadline receipt-count, account and no-replay assertions remain
unchanged. The selected batch **did not reproduce** the historical extra receipt. Consequently,
this run cannot distinguish an earlier pending fixture request from two receipts for the same
request in the lost first-run output. No event was filtered out, mock count normalized, timeout
increased, pending request hidden, or speculative Firefly fix applied. The historical Firefly
failure remains recorded and **is not claimed fixed**. This source requires a fresh owner gate;
focused/batch success does not turn the prior failed unit into passing qualification.

The repair commit is the commit introducing this follow-up section above base
`22e408d7d63ce171613cd259da79aff7e6bd741c`; resolve its exact SHA with
`git log -1 --format=%H -- open-sse/handlers/embeddingsCore.js`. No incoming source head was
rewritten. Only the helper import and this evidence report are changed in the repair.

After the follow-up report was written, `review-l-docs.test.js` passed 3/3 (exit 0,
`repair-docs.log`) using the explicit root `--config tests/vitest.config.js` invocation.
Protected paths, tests and gate scripts are unchanged from `22e408d7d63`; diff checks and exact
incoming-main ancestry pass. No push or remote mutation was performed.
