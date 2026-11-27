# Three-state visibility catalog and management API

## Source and scope

Source: OmniRoute #21433, pinned at `51315bea24c743dea91f604a5b74828ddedbcea1`.
Implementation base: `4224bab44f96f7d2b8e11655987a256f39857cb1`.

Read the routing-scope report, core-storage report, gateway-auto report, and the pinned upstream implementations of `src/app/api/provider-models/route.ts` and `src/app/api/v1/models/catalog.ts` from the local Git object database. The upstream management route returns explicit visibility buckets plus the provider default and accepts global or modality-specific visibility writes. The upstream catalog excludes models blocked from direct use and treats saved-combo membership separately.

This unit adds the public catalog and management API integration over DurinDoor's existing model builder and foundation store. It does not port unrelated upstream custom-model CRUD, context overrides, output overrides, or health-mark bookkeeping. The dashboard controls remain a separate required unit for complete feature parity. No UI parity is claimed here.

## Resulting behavior

`GET /api/provider-models?provider=<id>` checks the existing management guard before reading storage. It returns source-shaped explicit `records`, `hiddenModelsByProvider`, `combosOnlyModelsByProvider`, `explicitVisibleModelsByProvider`, and `providerCombosOnly`. Without a provider it returns all explicit records and buckets. The optional `modality` query selects the bucket resolution, defaulting to `chat`. Provider inheritance never creates model rows.

`PATCH /api/provider-models?provider=<id>` accepts query `modelId` or `model`, body `modelIds`, or both. It accepts `visibilityMode`, optional `modality`, and legacy boolean `isHidden`. A supplied invalid mode returns 400 even when the legacy field is valid. A valid mode wins over the legacy field. The foundation store normalizes matching recognized provider/node qualifiers while preserving vendor slashes, and atomically merges the batch. A scoped write changes only that modality; a global write preserves modality overrides. Neither operation writes settings, disabled models, provider credentials, or API keys.

The public model builder loads one visibility snapshot and reuses a lookup per modality. Direct entries remain subject to their existing catalog restrictions, then must resolve to `visible`. Thus `/v1/models` and the actual detail endpoint, `src/app/api/v1/models/[...model]/route.js`, omit `hidden` and `combos_only` direct entries. The detail route retains slash-containing upstream IDs. Its existing catalog lookup already supplies the filtering; the route change documents that boundary.

Saved-combo metadata filters concrete members after server-side alias/node resolution. `combos_only` targets still contribute capabilities and limits. Hidden targets do not contribute, including through nested combos. This applies both to normal catalogs and to the existing combo-only exposure setting. Stored combo records remain unchanged. Existing explicit combo capability overrides retain their existing semantics.

Visibility resolution remains the foundation contract: valid modality mode, valid global mode, boolean legacy modality flag, boolean legacy global flag, normalized provider default, then visible. Legacy false explicitly means visible. Existing exposure allow/deny lists remain catalog/auto restrictions. The gateway's disable/API-key 403 checks and subsequent visibility 404 checks are unchanged and covered by the related gateway tests. `/api/models/disabled` is unchanged. There is no disabled-model migration or inherited-default persistence.

## Validation and isolation

All dependency installation and runtime checks used the supplied `run-isolated-evidence.py` wrapper. Its allowlisted child environment supplies private HOME, DATA_DIR, temporary directories, and caches under `/var/tmp`, without provider or publisher credentials. Root and tests dependencies were absent and were installed with frozen lockfiles and lifecycle scripts disabled. No CLI install was needed for these focused checks.

The first wrapper invocation refused to run because it inspected older AI-attributed commits outside this unit. Subsequent invocations set `ORQ_BASE_SHA` to this unit's implementation base. No prior commits or identities were rewritten. Every command had an outer 295-second timeout with a five-second kill grace, and nested test commands had ceilings of at most 300 seconds.

The final assigned payload passed with 17 tests:

```sh
cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/parity-visibility-catalog-api.test.js --maxWorkers=2
```

Final assigned evidence: `/var/tmp/durindoor-evidence-0hq08l4k/home/test.log`.

The tests assert literal HTTP responses and real KV results for authentication denial, invalid supplied modes, valid-mode precedence, explicit buckets, provider inheritance, registered aliases, node prefixes, slash IDs, scoped batches, concurrent merges, disabled-store preservation, public listing/detail visibility, custom output prefixes, legacy false, API-key catalog policy, and nested combo metadata in both exposure modes. Catalog fetches in this new test are stubbed offline.

Seven related files passed with 234 assertions:

```text
unit/parity-visibility-core-storage.test.js
unit/parity-visibility-gateway-auto.test.js
unit/hide-paid-models-build-list.test.js
unit/build-models-list-compatible-allowlist.test.js
unit/model-exposure-list-buildModelsList.test.js
unit/dashboard-guard.test.js
unit/review-x-route-policy.test.js
```

Evidence: `/var/tmp/durindoor-evidence-fmv2ec9v/home/result.json` and `test.log`.

An initial additional command misspelled the bare-model lookup selector as `unit/port9r:3871:bare-model-lookup.test.js`. That file was not collected, so it is excluded from the seven-file count. The corrected selector is included below.

The additional four-file run initially failed two assertions: concurrent fresh-database initialization reported `database is locked`, and a legacy mock exposed a redundant fallback from the catalog settings reader to the localDb settings reader. The catalog now uses its existing settings result directly, with the foundation KV and node readers for the snapshot. The four files were rerun with separate private DATA_DIR values so their initial migrations cannot collide:

```text
unit/port9r-3871-bare-model-lookup.test.js
unit/models-route-catalog-latency-5100.test.js
unit/build-models-list-noauth.test.js
unit/v1-models-visible-allowlist.test.js
```

Additional evidence: `/var/tmp/durindoor-evidence-nbmwk2xi/home/`, with one JSON report and log per file. That run passed 27 assertions and failed the latency case with `STACK_TRACE_ERROR` after its 30-second test timeout. A fresh visibility read had delayed discovery until after the test advanced its fake clock. Visibility storage now loads lazily before metadata projection, so an empty combo roster does not delay starting live discovery. The focused latency rerun passed all six assertions, and the final assigned-plus-latency run passed 22 assertions. Evidence: `/var/tmp/durindoor-evidence-hg7lr_io/home/result.json`.

The failed additional-run payload was:

```sh
cd tests && timeout 280 node node_modules/vitest/vitest.mjs run unit/port9r-3871-bare-model-lookup.test.js unit/models-route-catalog-latency-5100.test.js unit/build-models-list-noauth.test.js unit/v1-models-visible-allowlist.test.js --maxWorkers=2 --reporter=json --outputFile="$HOME/result.json"
```

Its retained stdout/stderr and JSON report are `/var/tmp/durindoor-evidence-1l88m0jd/home/test.log` and `result.json`. The errors were `Error: database is locked` and `No "getSettings" export is defined on the "@/lib/localDb" mock`. The separate-data latency failure is retained at `/var/tmp/durindoor-evidence-nbmwk2xi/home/models-route-catalog-latency-5100.test.js.json` and its adjacent `.log` file.

A final eleven-file rerun uses separate DATA_DIR values per file and the same two-worker limit. Its evidence is `/var/tmp/durindoor-evidence-hjy6fz79/home/`. All eleven files passed with 262 assertions and zero failures on the final production code. Together with the final assigned file, the scoped checks cover 12 files and 279 passing assertions.

Full root `pnpm run lint` passed. After the final source adjustment, changed-source ESLint and `pnpm run lint:anti-slop` passed with zero diagnostics across 3413 files. Final lint evidence: `/var/tmp/durindoor-evidence-mtkzhlgg/home/lint.log`. The generated lint bundle was restored. `git diff --check` passed.

The failure baseline, generated indexes, secrets, host services, machine settings, website, and CLI sources are untouched. No agents, GitHub writes, or force pushes were used. The full local CI/build and independent review were not run in this bounded unit, so this report does not establish merge eligibility.

## Commit record

Implementation commit: `7eb9f30f1b1b4521ee49f4c55317d1b0446e6b4b`. Immediately after that commit, `git status --porcelain` produced no output. Both author and committer are Heitor Ramon Ribeiro, `1626923+bloodf@users.noreply.github.com`, set only for the isolated commit command. This report-only follow-up records the implementation SHA without a self-referential commit hash. No source or tests changed after the passing final runs. The completion message records the final report commit and its clean status.

## Gate follow-up

The rejected gate's supplied tail showed only its last passing batch. Reproducing the selected inventory from implementation base `4224bab44f96f7d2b8e11655987a256f39857cb1` selected 462 distinct files. The selection is retained at `/var/tmp/durindoor-evidence-f_baexne/home/selection.json`.

The first 150-file reproduction failed 107 assertions across ten files. The third 150-file batch failed 89 assertions across two files. Those failures came from the missing `better-sqlite3` native binding, including tests that expected that driver and a warning assertion that captured the fallback warning instead of its expected provider warning. The initial root installation used `--ignore-scripts`, which left the JavaScript dependency present without its required native artifact. The second 150-file batch passed 1463 assertions.

Failure reports and complete stdout/stderr are retained privately:

- First batch: `/var/tmp/durindoor-evidence-t7hg_21g/home/result.json` and `test.log`.
- Second batch: `/var/tmp/durindoor-evidence-w1nuugyk/home/result.json` and `test.log`.
- Third batch: `/var/tmp/durindoor-evidence-46p4iyn2/home/result.json` and `test.log`.

The bounded reproduction command was run from `tests/`, with the corresponding 150-file slice expanded as literal arguments:

```sh
python3 - <<'PYTHON'
import json, os, subprocess
with open("/var/tmp/durindoor-evidence-f_baexne/home/selection.json") as handle:
    selected = json.load(handle)
files = list(dict.fromkeys(selected["tests"] + selected["related"]))[:150]
subprocess.run([
    "timeout", "280", "node", "node_modules/vitest/vitest.mjs", "run", *files,
    "--maxWorkers=4", "--reporter=json",
    "--outputFile=" + os.environ["HOME"] + "/result.json",
], check=True)
PYTHON
```

Every invocation used the same credential-stripped wrapper and private per-run directories as the implementation checks. The actual expanded test lists are reconstructible from the retained selection: deduplicate `tests` followed by `related`, then take slices `[0:150]`, `[150:300]`, `[300:450]`, and `[450:]`. These match the gate's 150-file batch boundaries. Each outer command remained capped at 295 seconds with a five-second kill grace. Worker count was explicitly capped at four.

The native dependency was repaired without changing tracked files. Inside the isolated environment, run from `node_modules/.pnpm/better-sqlite3@12.11.1/node_modules/better-sqlite3`:

```sh
npm_config_nodedir=/opt/nodejs/node-v24.22.2-linux-x64 timeout 280 npm run install
```

An isolated runtime probe then opened an in-memory `better-sqlite3` database and verified `SELECT 1` returned 1. CLI dependencies were also installed with `pnpm -C cli install --frozen-lockfile --ignore-scripts`, as required by the repository test prerequisites. The CLI install log is `/var/tmp/durindoor-evidence-4f559ckr/home/cli-install.log`. No lockfiles or production settings changed.

A separate fixture defect was also confirmed. The earlier standalone API test run left `modelVisibility/openai` and `disabledModels/openai` rows in its runner's DATA_DIR. The test now creates its own disposable DATA_DIR before importing database consumers. Teardown flushes the request-details repository, closes its adapter, restores the previous environment value, and removes the fixture directory. The standalone rerun passed all 17 assertions and additionally verified that the runner's parent `DATA_DIR/db/data.sqlite` was absent. Evidence: `/var/tmp/durindoor-evidence-87cow0bf/home/test.log`. This follow-up changes only that test lifecycle and this report; production behavior and assertions are unchanged.

Final selected-batch evidence after the dependency repair and fixture fix:

- First batch: `/var/tmp/durindoor-evidence-51n85ljv/home/`.
- Second batch: the unchanged second-batch result above remains passing; it does not contain the modified test file.
- Third batch: `/var/tmp/durindoor-evidence-w1y0bfw1/home/`.
- Final 12-file batch: `/var/tmp/durindoor-evidence-30pqhvk5/home/`, 101 assertions passed.

Changed-source and test ESLint passed, as did the anti-slop gate with zero diagnostics across 3413 files. Evidence: `/var/tmp/durindoor-evidence-o__46gtj/home/lint.log`. The generated lint bundle was restored. The failure baseline remains untouched. The final selected inventory passed all 462 files: 8153 assertions passed, eight were skipped, and none failed. The repaired first batch passed 1906 assertions; the third passed 4683. The unchanged second batch passed 1463, and the final batch passed 101. The native driver also enabled five assertions absent from the fallback-driver collection. These are the gate-selected tests run as independently bounded batches, rather than one shell invocation exceeding the command ceiling. This is not a full CI/build result. The follow-up commit starts from `23a1fe341cce7edba4ae2ab5c0afec7cfcbc1ed6`; its full SHA and clean status are recorded in the completion message.
