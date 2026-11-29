# Management-policy checks exit diagnosis

The saved checks exit 1 does not reproduce in clean isolated runners at the exact candidate and base. No actual failing lint or selection command was found. This result does not qualify the candidate or establish why the historical gate failed. The three-line removal flag is not evidence of the shell failure's cause.

## Revisions and saved evidence

- Candidate: `5cbc17a66fee87075ae854e173167bee8d93b5be`.
- Gate base: `d7674709e54b137006fe6cd38c34ff0bc4ddd605`.
- The launch entry in the coordinator's `.orq/ledger.jsonl` records that base. The continuation order and previous behavior report agree with it.
- `.orq/units/resume-fix-provider-models-exact-management-policy/gate-2.json` records the exact candidate, setup 0, evidence 0, checks 1 and retry 1. Its checks tails show 29 passing tests. The accompanying log contains a verdict summary, not full command output.

The original and continuation orders authorize only the exact management classification and literal decoded-path assertions. The previous report's attribution of rejection to the structural flag does not establish the cause of `checks.sh` returning 1. Neither the stopped root dependency setup nor the missing-local-ESLint probe is a validation result.

## Command selection and execution

`scripts/checks.sh unit` obtains added/modified/renamed paths and deleted paths against `ORQ_BASE_SHA`, unless explicit file lists are supplied. It calls `scripts/checks-select.mjs`, then runs selected ESLint files, conditionally runs `lint:anti-slop`, and finally runs selected tests. Its `run()` function records a failed command in `failed` and continues. Therefore passing test output at the end cannot prove that an earlier command passed.

The exact base-to-head changed-file list is:

```text
internal/docs/port-reports/provider-models-management-policy.md
src/lib/auth/routePolicy.js
tests/unit/provider-models-management-policy.test.js
tests/unit/review-x-route-policy.test.js
```

There are no deleted files. Candidate selection exits 0 and emits:

```json
{"eslint":["src/lib/auth/routePolicy.js"],"tests":["unit/provider-models-management-policy.test.js","unit/review-x-route-policy.test.js"],"related":["unit/provider-models-management-policy.test.js","unit/review-x-route-policy.test.js"]}
```

The base selector also exits 0 with the same ESLint selection. Its test and related lists contain only `unit/review-x-route-policy.test.js`, because the new regression suite does not exist at the base. Neither selector requests full lint. The source-file predicate independently selects the repository-wide anti-slop check.

All commands below had an outer `timeout 295`. Both revisions used the same candidate-delta file lists for comparison.

| Command | Candidate exit | Base exit |
| --- | --- | --- |
| `node scripts/checks-select.mjs "$run/files" "$run/deleted"` | 0 | 0 |
| `node node_modules/eslint/bin/eslint.js src/lib/auth/routePolicy.js` | 0 | 0 |
| `sh -c 'node scripts/build-anti-slop-plugin.mjs && node scripts/check-anti-slop.mjs'` | 0 | 0 |
| `pnpm exec eslint src/lib/auth/routePolicy.js` | 0 | 0 |
| `pnpm run lint:anti-slop` | 0 | 0 |

The last two rows execute the actual package-manager commands selected by `checks.sh`. The direct rows distinguish the tool results from package-manager setup. Each anti-slop run reported:

```text
anti-slop gate OK (0 diagnostics across 3418 files).
```

ESLint produced no lint diagnostics. The package-manager wrapper performed dependency setup and exited 0. Its output records pnpm 12.18.0, the candidate's pinned version. Node was 24.22.2. ESLint was 9.39.5, eslint-config-next 16.4.3, eslint-plugin-react-hooks 7.1.1, esbuild 0.28.2 and oxlint 1.83.0.

No product suites were rerun. A full scoped run was unnecessary after both selected non-test commands passed; the saved passing test tails remain historical evidence only.

## Isolation and output retention

The private run directory is `/var/tmp/management-checks-27avvs_8`, mode 0700. Separate shared-object Git clones were checked out detached at the exact revisions. This shares immutable Git objects, not checkout state or host dependencies. Essential dependencies were installed in a private dependency tree, used sequentially by these runners. No shared repository dependency tree was repaired or modified.

Every tool child received `env` equivalent to `env -i` through an explicit Python subprocess environment containing only PATH, LANG, LC_ALL, TZ, CI, HOME, DATA_DIR, TMPDIR and XDG_CACHE_HOME. Package-manager wrapper runs additionally set `npm_config_store_dir` to a private store. Homes, data, caches, temporary directories and stores were outside the final checkouts. No publisher or provider credentials were passed. Installs and checks had a 295-second ceiling.

An initial minimal dependency-install invocation rejected an unsupported package-manager flag with exit 2; removing that invocation-only flag allowed installation. An early probe placed private cache directories inside its disposable checkout. ESLint passed, but the anti-slop process was stopped because those directories could affect scanning. That probe is excluded from the table. Both final runners were fresh clones with private data outside their roots. Generated anti-slop bundles changed only in disposable runners as the required build command ran.

Full combined stdout/stderr was captured without tail truncation in the private run directory:

```text
head-clean-selection.log
head-clean-eslint.log
head-clean-anti-slop.log
head-clean-pnpm-eslint.log
head-clean-pnpm-anti-slop.log
base-clean-selection.log
base-clean-eslint.log
base-clean-anti-slop.log
base-clean-pnpm-eslint.log
base-clean-pnpm-anti-slop.log
clean-results.json
wrapper-results.json
```

These are local diagnostic artifacts, not a published gate receipt. The report is the only repository file added by this unit.

## Attribution and required correction

There is no first actual lint or selection failure in the final reproducer. Both exact revisions pass those checks, so this experiment establishes neither a candidate regression nor an inherited failure. The saved gate tails are insufficient to identify the historical first failing command. A runner-state difference remains possible but is unproven.

The manifests, lockfile, ESLint config, anti-slop config, selector, checks shell and anti-slop scripts are byte-identical between base and candidate. The production delta is one exact `/api/provider-models` entry in the existing decoded management list. The frozen oracle block, measured from its opening comment through its closing marker, has the same SHA256 on both revisions:

```text
f1657ed1a32b3b74988dc614a96d5219e9795f4d5e1a36f50be9ec9c91ffb3c7
```

`tests/unit/review-r-origin-helpers.test.js` is also byte-identical. This unit changed no assertions, authorized literal expectations, product code, gate scripts, manifests or baseline entries.

No product or test correction is supported by the available evidence. The smallest concrete next correction belongs to the coordinator/gate owner: retain the complete stdout/stderr and exit status of the checks invocation on the next authorized exact-head gate, including any injected changed/deleted-file lists. Identify its first `FAILED:` line or earlier selector/setup error before assigning implementation ownership. Reconcile the separate test-removal flag with the explicit management-delta authorization without removing security assertions or exempting checks. The historical checks failure remains unresolved; no qualification, push, PR or merge is claimed.

## Report validation

`timeout 295 node scripts/check-docs.mjs` passed with `Documentation integrity checks passed.` in the private stripped environment. `git diff --cached --check` also passed. These checks validate this report, not the historical candidate gate.
