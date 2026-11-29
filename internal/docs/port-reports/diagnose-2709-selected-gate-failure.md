# Selected gate failure for model-resolution review 2709

The first actual failing assertion is in `tests/unit/chat-policy-sequence.test.js:168`, in `chat policy enforcement sequence > does not decode Claude-compatible spellings on OpenAI endpoints`. It expects `getModelInfo(model)` with one argument. The corrected inference resolver calls it with the same model string and `{ rejectUnknownBare: true }`. The unchanged file passes all nine tests on the pre-change source and fails exactly three on the requested head.

## Source and original receipt

- Base: `de463e2da47b46311f5a4ad439ba3cf09e025bfc`.
- Head: `b32559eab3a2feb7942c9186fffdc677c0c1c6ee`.
- Receipt read: `/home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/units/fix-2709-model-resolution-review/gate-2.json` and its adjacent log. It records focused evidence exit 0, broader checks exit 1, and retry exit 1. Its retained passing final batch does not explain either failure. The adjacent log only says the gate failed.

The original worktree still exists and was clean, but has no dependency links. Diagnosis used a private `git archive` of the exact head. Selection needs Git metadata, so `GIT_DIR` points at the original worktree metadata, `GIT_WORK_TREE` points at the archive, and `GIT_OPTIONAL_LOCKS=0`. No tracked candidate files or Git index were changed. Root, tests and CLI dependency directories were borrowed through links in the private archive; no shared links were repaired or replaced.

## Selection and command

Changed paths were computed with:

```sh
git diff --name-only --diff-filter=AMR de463e2da47b46311f5a4ad439ba3cf09e025bfc b32559eab3a2feb7942c9186fffdc677c0c1c6ee
```

The nonempty nine-line `ORQ_CHANGED_FILES=/var/tmp/diagnose2709-8bl4m64h/changed` contains:

```text
internal/docs/port-reports/model-resolution-review-2709.md
internal/docs/port-reports/parity-unknown-model-404.md
internal/docs/port-reports/review4-bare-model-correction.md
internal/docs/port-reports/review4-unknown-model-policy.md
src/sse/handlers/chat/singleModel/resolveModel.js
src/sse/services/model.js
tests/unit/model-resolution-review-2709.test.js
tests/unit/review-r-admit-migrate.test.js
tests/unit/review4-model-policy-precedence.test.js
```

`ORQ_BASE_SHA` was set to the full base above. `ORQ_DELETED_FILES` points at the separately computed empty deletion list. `node scripts/checks-select.mjs <changed> <deleted>` exited 0 and selected two ESLint files, three explicit test files and 241 related files, totaling 243 distinct test paths. The script batches these into 150 and 93 paths. Admission and `security-authorization-matrix.test.js` remain included. This exact pinned `checks.sh unit` has no standalone docs-check stage; the required docs checker was run separately for this report.

The selected gate command was `sh -x scripts/checks.sh unit`, wrapped in `timeout --kill-after=5 295 env -i ... taskset -c 2,3,4,5,6,7,8,9`, from the private archive root. Its exact argument vector is retained in `/var/tmp/diagnose2709-8bl4m64h/command.json`. The affinity makes the script's unchanged `--maxWorkers=50%` select four workers. All environment values are recorded in that directory's `env.json`; only an explicit allowlist was passed. HOME, DATA_DIR, TMPDIR, XDG cache/config/state and package caches are private under that unique directory. No provider or publisher credentials were forwarded. Node was v24.22.2; borrowed Vitest was v4.1.12.

## First failure

Scoped ESLint and `pnpm run lint:anti-slop` completed without failure before the first test batch. The first failed test row is at raw log line 15396, and its assertion details start at line 19915:

```text
FAIL unit/chat-policy-sequence.test.js > chat policy enforcement sequence > does not decode Claude-compatible spellings on OpenAI endpoints
AssertionError: expected "vi.fn()" to be called with arguments: [ 'claude-openai/gpt-5.5[1m]' ]

Received:
[
  "claude-openai/gpt-5.5[1m]",
  { "rejectUnknownBare": true },
]
Number of calls: 1
at unit/chat-policy-sequence.test.js:168:32
expect(mocks.getModelInfo).toHaveBeenCalledWith(model);
```

The same argument-count mismatch also fails the GLM bracket spelling assertion at line 222 and unknown official Claude spelling assertion at line 234. All three received strings match their expected strings. The extra options argument causes these failures. The first batch reports 1 failed and 148 passed files, with 3 failed and 2140 passed assertions, and emits `FAILED: selected tests batch`. The second batch passed all 93 files and 1,771 assertions. The overall gate exited 1, retaining the first batch failure. Thus the passing final tail reproduces the misleading receipt tail without implying gate success.

Explicit results were scoped ESLint exit 0, anti-slop exit 0, first test batch exit 1, second test batch exit 0, and selected gate exit 1. Total collected results were 242 files, 3 failed and 3,911 passed assertions. The selection requested 243 paths; the configured test inventory collected 242, including the protected admission and authorization matrix files.

The responsible changed call is `src/sse/handlers/chat/singleModel/resolveModel.js:64`:

```js
const modelInfo = await resolveInfo(modelStr, { rejectUnknownBare: true });
```

The base calls `resolveInfo(modelStr)`. The test file has no diff between the pinned base and head. This evidence identifies an assertion contract mismatch introduced by the new argument. It does not establish a spelling, authentication, policy or dispatch regression, and this diagnosis makes no product or test fix.

## Focused pre-change control

Both focused commands used separate private archived source trees and credential-stripped environments, with their own HOME, DATA_DIR, TMPDIR and caches. Each command had a 295-second timeout and used at most two workers:

```sh
cd tests
node node_modules/vitest/vitest.mjs run unit/chat-policy-sequence.test.js --maxWorkers=2 --reporter=verbose
```

- Exact head: exit 1, three failures and six passes. Artifacts: `/var/tmp/diagnose2709-head-b92i4vxd/focused.log`, `focused.exit`, `command.json`.
- Exact base: exit 0, nine passes. Artifacts: `/var/tmp/diagnose2709-base-92c8qdwx/focused.log`, `focused.exit`, `command.json`.

## Reproduction limitations and retained evidence

Raw gate output is retained at `/var/tmp/diagnose2709-8bl4m64h/selected.log`, with its explicit process result in `selected.exit` and selection in `selection.json`. These are local artifacts, not permanent repository attachments.

Initial archive-only selection exited 1 because `git grep` requires repository metadata. Supplying the original read-only index resolved that setup failure. An initial pnpm bootstrap was interrupted when automatic dependency installation appeared; its runner exited 1. A subsequent two-worker run was explicitly stopped to correct the overly restrictive broader-gate affinity; its recorded exit is 137. Neither interrupted run is presented as a gate verdict. Their logs remain in `bootstrap-interrupted.log` and `two-worker-incomplete.log`.

Despite attempted disabling environment flags, pnpm performed automatic dependency verification/install before execution, reported `Already up to date`, and used v12.23.0 rather than the receipt's v12.18.0. This is a reproduction limitation and did not comply with the requested no-install execution boundary. No manual installation, dependency repair or shared relinking was performed. The direct Node focused controls avoid pnpm entirely and independently reproduce the exact assertion difference.

After the first completed lint stages, all 9,029 archived tracked blobs were compared with the pinned Git tree. The only difference was `tools/oxlint/anti-slop/index.bundle.js`, regenerated by the selected anti-slop command. The checked product and test sources matched the pin. No baseline was changed. The only repository artifact delivered by this diagnosis is this report.

## Report verification

The prescribed isolated evidence command ran with its own private credential-stripped environment and exited 1:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'test -s internal/docs/port-reports/diagnose-2709-selected-gate-failure.md && node scripts/check-docs.mjs && git diff --check'
```

The nonempty-file condition passed. The docs checker failed on an existing, unchanged tracked report. Its first diagnostic is:

```text
internal/docs/port-reports/omni-nov27-160-commits-batch-2.md: missing target internal/docs/port-reports/internal/docs/port-reports/1073-nov21-open-ledger-a.md
```

The checker also reports other missing targets in that same existing file. It reports no diagnostic for this new report. Output and exit code are retained in `/var/tmp/diagnose2709-8bl4m64h/report-check.log` and `report-check.exit`. Because the chained docs failure skips the final command, `git diff --check` was also run independently in the isolated environment and exited 0. The unrelated links were initially left unchanged.

After the gate rejected that evidence, the follow-up instruction authorized fixing the reported links. All 67 affected Markdown destinations in `omni-nov27-160-commits-batch-2.md` now use sibling-relative paths. All eight distinct target files exist. The prescribed isolated evidence command then exited 0 with `Documentation integrity checks passed.`, and the whitespace check passed. This follow-up changes only documentation and leaves the selected-test diagnosis above unchanged.
