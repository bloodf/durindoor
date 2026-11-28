# Unit gate fixture selector visibility

Base: `564ce417816ce3422531864924672591c2f48630`.

Restored the literal `scripts/checks-select.mjs` fixture copy dependency. Strict
literal expectations now cover changed and deleted selector helpers. Every
previous filename and assertion remains, including `fullLint`.

## Exact selection

Paths below are relative to `tests/`. Before means the base with the split
filename; after means the restored literal dependency.

| Input | Field | Before | After |
| --- | --- | --- | --- |
| Changed `scripts/checks-select.mjs` | tests | `[]` | `[]` |
| Changed `scripts/checks-select.mjs` | related | `["unit/checks-select.test.js"]` | `["unit/checks-lint-fail-fast.test.js", "unit/checks-select.test.js"]` |
| Deleted `src/checks-select.mjs` | tests | `["unit/checks-select.test.js"]` | `["unit/checks-lint-fail-fast.test.js", "unit/checks-select.test.js"]` |
| Deleted `src/checks-select.mjs` | related | `["unit/checks-select.test.js"]` | `["unit/checks-select.test.js"]` |
| Deleted `scripts/checks-select.mjs` | tests and related, each | `["unit/checks-select.test.js"]` | `["unit/checks-lint-fail-fast.test.js", "unit/checks-select.test.js"]` |

All cases have `eslint: []`; deleted cases retain `fullLint: true`.

## Evidence

Used the supplied credential-stripped `env -i` wrapper with fresh private
HOME, DATA_DIR, TMPDIR and cache directories under `/var/tmp/dd-orq.*`.
The exact test command, from `tests/`, was:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/checks-lint-fail-fast.test.js unit/checks-select.test.js unit/run-related-tests.test.js --maxWorkers=2
```

With only the literal restored, this exited 1: three files collected, two
passed, one failed; 12 tests passed and one failed. The deleted-basename
expectation missed `unit/checks-lint-fail-fast.test.js` in `tests`, while
`related` stayed unchanged. After updating expectations and adding the deleted
helper case, the same command exited 0: three files and all 13 tests passed.
Raw logs: `/var/tmp/dd-fixture-before.log` and `/var/tmp/dd-fixture-after.log`.

Initial attempts could not collect tests because this checkout lacked test
and root dependencies. Frozen local installs supplied them, using private
stores and stripped environments; root lifecycle scripts were disabled.
No shared dependency repair was performed.

The three fail-fast tests still execute the real copied gate script. Both lint
failure cases retain diagnostics and prove discovery never starts. The success
case retains all 151 explicit files plus the related file in batches of 150
and 2. The three related-runner tests and all seven selector tests remain.
`scripts/checks.sh` is byte-for-byte unchanged, as are selectors, the related
runner, baseline and limits. No full suite, build or browser checks were run.

Scoped validation used the same private, stripped environment. Both commands
exited 0 with a 295-second ceiling:

```sh
node node_modules/eslint/bin/eslint.js tests/unit/checks-lint-fail-fast.test.js tests/unit/checks-select.test.js
node /var/tmp/dd-scoped-docs.mjs
```

The documentation driver calls `validateDocumentation` with the tracked Markdown
inventory plus this new report, and reports only issues belonging to this report.
Its first invocation exited 1 because `--input-type=module` was incorrectly used
with a file argument; removing that flag produced the passing result above.
`git diff --check` and the base-to-worktree diff of `scripts/checks.sh` both
exited 0. Only the two test files and this report changed.
