Verdict: CHANGES
PR: https://github.com/bloodf/durindoor/pull/2627 — "fix: resolve upstream port review findings" (draft, base main)
Head: c12aab52a2c90b6fc27c254901abc2b13c8b6209 (sweep/2627 = dac6def1d9 merge of main c0ab5d52df into b86d30e7a, plus c12aab52a2 "fix: preserve Playwright failure artifacts")
Merge-base with origin/main: c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492 (origin/main 8cc1101db8 is 2 commits ahead; merging it into the head is conflict-free)
Scope: the fix-2627 commit c12aab52a2 plus the PR delta against the merge-base.

## Commands
Detached worktree /var/tmp/dd-rereview-2627 at the head; symlinked node_modules; private HOME/DATA_DIR/TMPDIR/XDG_CACHE_HOME under /var/tmp; `env -i PATH="$PATH"`; `timeout -k 5s 295s`.

- git fetch origin; git merge-base origin/main c12aab52a2: exit 0
- gh pr view 2627 --comments: exit 1 (gh unauthenticated here); PR page and thread read read-only instead
- git show --remerge-diff dac6def1d9 -- <9 conflict files>: exit 0
- git diff --stat c0ab5d52df c12aab52a2: exit 0 (14 files, +597/-32)
- node probe importing the real website/playwright.config.mjs: exit 0 → outputDir <TMPDIR>/omc-docs/playwright-docs-results-43165, scratch /tmp/dd-pw-lYBqHt
- artifact probe (write a file into the resolved outputDir, let the process exit): exit 0 → the file survives
- grep -c '^## OpenAI batch input limits$' docs/reference/environment.mdx: exit 0 → 1 at head, 2 at dac6def1d9, 1 at main
- Storybook inventory check (node): exit 0 → 3934 source hashes, 0 mismatched, 0 missing; vs main 0 rows dropped, 0 approval fields changed, 1 new pending row (approvedClassification null)
- node scripts/check-docs.mjs: exit 0 (documentation integrity passed)
- vitest focused (9 PR/related files): exit 0 → 9 files, 71 tests passed
- vitest sweep (6 endpoint/stream files): exit 0 → 6 files, 49 tests passed
- vitest sweep (8 provider/dashboard files): exit 0 → 8 files, 62 tests passed
- vitest focused with the CI env shape (env -i PATH HOME DATA_DIR, no TMPDIR): exit 1 → 1 failed, 57 passed
- eslint on the 5 changed source/test files: exit 0 → 0 errors, 8 warnings (ModelsCard.js 6 warnings, same as main)
- git merge-tree --write-tree origin/main c12aab52a2: exit 0 (no conflict; the fix and main's newer VITEST guard both survive)
- tests/__baseline__/known-fails.txt: 0 bytes, unchanged

## Findings

### 1. Medium — the new regression test hard-fails when TMPDIR is unset, breaking the blocking CI gate
tests/unit/playwright-output-dir-2627.test.js:16 dereferences process.env.TMPDIR with no fallback (`path.join(undefined, "omc-docs")` → `TypeError: The "path" argument must be of type string. Received undefined`); line 12 also forwards the unset value into the child's env.
The three blocking gates set only HOME and DATA_DIR (.github/workflows/test.yml:71-74, nightly.yml:78-82, release-gate.yml:56-60), and tests/__baseline__/run-ci.mjs:185 passes `env = process.env` through unchanged, so TMPDIR comes from the runner. GitHub-hosted runners do not set it by default (the documented default environment-variable set has RUNNER_TEMP, not TMPDIR; actions/runner-images#3064, "TMPDIR environment variable not set on ubuntu-latest"), and TMPDIR is unset in a plain Linux shell. Every other TMPDIR read in the suite falls back (tests/unit/zai-proof-metadata-secret-boundary-2034.test.js:52, tests/unit/review-x-media-pipeline.test.js:9), and the sibling Playwright-config test injects an explicit child TMPDIR instead of inheriting the ambient one (tests/unit/website-browser-checkpoint-playwright.test.js:41).
Repro (exit 1): `cd tests && env -i PATH="$PATH" HOME=/var/tmp/h DATA_DIR=/var/tmp/d node node_modules/vitest/vitest.mjs run --config vitest.config.js unit/playwright-output-dir-2627.test.js` → 1 failed, 1 passed. The same env passes the other 6 PR-related files (57 tests), so this file is the sole new dependency on TMPDIR.
Fix: use `process.env.TMPDIR || tmpdir()` for both the expectation and the child env. Verified: with that change the file passes 2/2 both with and without TMPDIR (no assertion weakened).

## Previously reported findings — both fixed at c12aab52a2
- review-2627.md #1 (Playwright outputDir inside the deleted scratch): fixed. website/playwright.config.mjs:32 captures reportsRoot before the scratch override at :35-39, so outputDir (:70) sits outside /tmp/dd-pw-*, which :38 removes on exit. The docker capture still works: website/Dockerfile.verify sets no TMPDIR (os.tmpdir() is /tmp in-container) and website/scripts/verify-docker.sh:52 mounts /tmp/omc-docs. Playwright hands the main runner's resolved outputDir to workers (node_modules/playwright/lib/runner/index.js:5671), so a worker's re-import of the config cannot re-derive the scratch path.
- review-2627.md #2 (duplicate "## OpenAI batch input limits"): fixed. One heading at head; main's richer copy, including the NINEROUTER_PROXY_CLIENT_MAX_BODY_SIZE paragraph, is the survivor.

## Merge resolutions and PR delta (against merge-base c0ab5d52df)
- EndpointPageClient.jsx is byte-identical to main, so main's #2620 disable reset and the PR's generation guard both survive. useProviderDetail.js and ModelsCard.js keep the PR's probe-error retirement over main's inline state; main's modelTestResults helpers and the modelsTestError/testError rendering survive.
- The bulk model id derivation moved from lastIndexOf("/") to slice(providerAlias.length + 1) (ModelsCard.js:477), which is correct for ids containing "/" and matches the single-model path; the batch route echoes the requested string (src/app/api/models/test/batch/route.js:89,93) and selected items are filtered to the card alias (ModelsCard.js:301-305), so the new startsWith guard cannot drop legitimate events.
- The three conflicted unit-test files are pure additions (+6, +28, +13; 0 deletions): no assertion dropped or weakened. known-fails.txt is unchanged and empty.
- open-sse/utils/stream.js carries 2 comment lines only, no logic change. No security hole found in the delta: no eval/innerHTML/shell spawn, and the only child_process use is spawnSync with process.execPath and no shell.

No live provider, credential, browser or e2e suite was used; ~/.9router was never read or written.
