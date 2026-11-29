# Cookie replacement CAS and proof verification

Launch HEAD: `00c26f3f966225ea3b9a3cd84616c74d30bdd2ba`. The adjudication at `internal/docs/port-reports/2689-hunk-adjudication.md` describes unresolved assertion mapping, not a proven defect. Compared immutable candidate `22e408d7d63ce171613cd259da79aff7e6bd741c` to launch HEAD: the following relevant blobs are identical, so there is no source difference in these files. This is a source comparison, not an execution of the candidate.

| Path | Blob at both revisions |
| --- | --- |
| `src/lib/providers/cookieImport/handlers.js` | `122e9fa6cc43b655fa9e3ab85ce8f35f3225f723` |
| `src/lib/providers/browserStateInvalidation.js` | `cafa397ea814c3a0f18766fa364f571f18bd5f73` |
| `src/lib/providers/zaiWebCredential.js` | `58747a4cf40645ad0a7cf4096abb33947cfd63c6` |
| `src/app/api/providers/[id]/route.js` | `b079cab8ddc1734efdee7954fee2fbd68d6bdd1a` |
| `tests/unit/provider-cookie-import-contracts.test.js` | `976e1f9f7d5c2fe7e0257a4960fa7ec12e97ba02` |

The import handler lines 217–229 builds the Z.ai proof patch and ChatGPT invalidation, passes the guard to storage, and returns 409 for a non-applied write. `tests/unit/cookie-replacement-cas-2034.test.js`, describe `cookie replacement import CAS and proof invalidation`, exercises this path with real pairing, validation, handler and helpers. Its `refuses a stale %s import after a concurrent replacement` cases assert the successful newer import, 409, entire newer row, unchanged sibling and selected-only writes at lines 46–53. They fail if the stale write wins, reports success, or touches the sibling. The two `updates only the selected Z.ai row for token %s` cases assert all three proof aliases become null for a changed token and survive an equivalent whitespace-normalized token, plus unchanged sibling and selected-only write at lines 61–64.

Existing `tests/unit/register-cookie-repairs-2034.test.js`, describe `ChatGPT Web: a replaced cookie drops the row's saved browser state`, `clears storageState on an authenticated %s import of a new cookie, on that row only`, lines 443–453, covers successful replacement and same-cookie preservation. Its `refuses the write when the row's cookie changed after the decision, and a stale rotation cannot resurrect anything`, lines 543–558, checks the real SQLite guard and rejected write directly, but not the import handler's response during a race. These existing tests were inspected, not executed in this evidence run. The protected import profile selector checks contracts rather than the race or proof invalidation.

Focused evidence, from `tests/` (private empty environment and 300-second ceiling):

```sh
env -i PATH="$PATH" HOME=/tmp/cookie-2034-private/home DATA_DIR=/tmp/cookie-2034-private/data TMPDIR=/tmp/cookie-2034-private/tmp XDG_CACHE_HOME=/tmp/cookie-2034-private/cache XDG_CONFIG_HOME=/tmp/cookie-2034-private/config CI=1 timeout 300s node node_modules/vitest/vitest.mjs run unit/provider-cookie-import-contracts.test.js unit/cookie-replacement-cas-2034.test.js --maxWorkers=2
```

Result: two files, 40 tests passed (36 protected, four new). An initial run failed to start before dependencies were installed; a subsequent run had two test-fixture failures from an incomplete web-login mock, which was removed. No product defect was reproduced. No translator bug selector was created or run.

The storage mock uses private in-memory snapshots and evaluates the real guard immediately before applying a patch; it does not establish real database transaction behavior. Browser state is represented by synthetic row data, with no browser or provider transport exercised. The existing SQLite and transport witnesses above were not rerun here. The Edit route, actual browser consumption, other concurrency schedules, and live provider behavior remain outside this focused evidence. No source, baseline, or protected test was changed. Refs #2034. Refs #2689.
