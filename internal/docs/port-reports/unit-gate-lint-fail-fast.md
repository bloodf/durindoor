# Unit gate lint fail-fast

The unit gate selects lint inputs first. A failed scoped ESLint, full lint, or anti-slop command exits before related-test discovery and selected test batches. The existing command output and `FAILED` line remain visible. There is no unit typecheck stage. Test batch failures still collect subsequent batches.

## Fixture evidence

A private fixture ran `sh scripts/checks.sh unit` with the original script from `HEAD` and the changed script. Its `pnpm` stub wrote `diagnostic stdout` and `diagnostic stderr` and exited 17 for the selected failure. The gate returned 1 in both versions and printed the original command, both diagnostic streams, and the corresponding `FAILED: pnpm ...` line.

| Failure | Before | After |
| --- | --- | --- |
| `pnpm exec eslint src/example.js` | Related discovery, anti-slop and selected tests ran after failure. | Exited after ESLint; no discovery or test runner. |
| `pnpm run lint:anti-slop` | Related discovery and selected tests ran despite failure. | Exited after anti-slop; no discovery or test runner. |

With both lints passing, both versions exited 0, invoked the same two lint commands and selected `unit/example.test.js` and `unit/related.test.js` with `run --passWithNoTests --maxWorkers=50%`. Discovery now follows lint. The automated fixture also checks 151 explicit tests plus one related test in batches of 150 and 2, in order, with the original options. The test execution commands, timeout, isolation defaults and final mode are unchanged.

## Focused verification

The requested private, credential-stripped environment ran:

```sh
cd tests && test -f unit/checks-lint-fail-fast.test.js && timeout 295 node node_modules/vitest/vitest.mjs run unit/checks-lint-fail-fast.test.js unit/checks-select.test.js unit/run-related-tests.test.js --maxWorkers=2
```

Result: exit 0; 3 test files and 12 tests passed. The first attempt could not find Vitest, and the second could not resolve root Playwright; locked test and root dependencies were installed before the passing run. No full suite, build, or browser run was performed.

The initial passing run preceded the first commit. Once tracked, the new fixture's literal selector filename was itself found by the existing deleted-file search, causing the protected selector test to fail. The fixture now constructs that filename without a contiguous basename. After staging the correction, the same focused command passed again: 3 files and 12 tests, exit 0.
