# Teardown order in the `register-native-02` fixtures

Refs #2034 #2689.

This covers `tests/unit/register-native-02.test.js` and
`tests/unit/register-native-02-original-contract.test.js`. It replaces the last
limit under "Teardown order in `register-native-01`" in
[media-registration-clock-isolation.md](media-registration-clock-isolation.md),
which says these two files still delete before they close.

It is a test fixture change on the integration branch. It changes nothing under
`src/` or `open-sse/`, and it makes no claim about public registration or live
provider acceptance.

## Defect

`afterEach` deleted the case directory while the shared handle
(`globalThis._dbAdapter`) was still open in it. `afterAll` swallowed close
errors. `sqljsAdapter.close()` writes unsaved changes before it closes the
database, so with the directory gone the write fails with `ENOENT` and the
database stays open. On the next file switch, the driver swallows that error and
drops the handle.

## Change

Both files now use the same hooks as `register-native-01`, with
`tests/unit/helpers/closeAdapterWithin.js` unchanged:

- `afterEach` closes the handle, then deletes the case directory.
- `afterAll` does the same for the file's initial `DATA_DIR` and the last case
  directory.
- The helper closes and resets the handle only if its file is inside the
  directory being removed.
- No close error is caught. A failed close rejects the hook before the directory
  is deleted.
- `afterAll` restores `DATA_DIR` in a `finally` block.

The diff to the two test files is the helper import and these hooks. Cases,
assertions, provider fixtures, and deadlines are unchanged.

## Runtime evidence

Node 24.22.3 (`package.json` declares 24.22.2), pnpm 12.18.0. Dependencies came
from frozen installs into a private store. Test runs used an empty environment
with private `HOME`, `DATA_DIR`, `TMPDIR`, and caches, and two Vitest workers.

The two files and `register-native-01-adapter-lifecycle.test.js` passed 135/135
before the change (61 + 68 + 6). The passing count did not expose the defect.

To see the handles, a temporary, uncommitted copy of each file wrapped the
better-sqlite3, `node:sqlite`, and sql.js adapter factories, logged each open
and close, and checked `globalThis._dbAdapter` after the file's own `afterAll`.
For the forced runs, the better-sqlite3 and `node:sqlite` factories threw, so
the real driver fell back to the real sql.js adapter. Each file ran on its own.

| Hooks | Driver | File | Cases passed | Handles opened | Closed | Failed with `ENOENT` |
| --- | --- | --- | --- | --- | --- | --- |
| Old | better-sqlite3 (normal) | `register-native-02` | 61/61 | 44 | 44 | 0 |
| Old | better-sqlite3 (normal) | original contract | 68/68 | 42 | 42 | 0 |
| Old | sql.js (forced) | `register-native-02` | 61/61 | 44 | 3 | 41 |
| Old | sql.js (forced) | original contract | 68/68 | 42 | 0 | 42 |
| New | better-sqlite3 (normal) | `register-native-02` | 61/61 | 44 | 44 | 0 |
| New | better-sqlite3 (normal) | original contract | 68/68 | 42 | 42 | 0 |
| New | sql.js (forced) | `register-native-02` | 61/61 | 44 | 44 | 0 |
| New | sql.js (forced) | original contract | 68/68 | 42 | 42 | 0 |

- A handle in the "Failed with `ENOENT`" column never closed successfully.
- With the old hooks and forced sql.js, `register-native-02` logged one
  `save failed` line. The original contract file logged none, although none of
  its 42 handles closed. A clean log does not show that handles closed.
- No run logged `database is locked`.
- After each of the eight runs, the private `TMPDIR` was empty. In all four runs
  with the new hooks, the shared state had no instance and no file after
  `afterAll`.
- Root `pnpm run lint` exited 0, with ESLint warnings and no errors.

## Limits

- The probe and the forced sql.js mode are not committed. The committed tests
  run with whichever driver the host selects, which was better-sqlite3 here. On
  that driver the old hooks also passed with every handle closed, so these tests
  would not catch a return to the old order.
- `register-native-01-adapter-lifecycle.test.js` tests the helper and the real
  sql.js adapter with a driver-shaped state. It does not run the driver or the
  hooks in these two files.
- No failing close was injected into the new hooks, and no run reversed their
  order. The statement that a failed close fails the hook and keeps the
  directory follows from the code and the helper tests. It was not observed in
  these two files.
- "Closed" means the adapter's `close()` returned without throwing. The
  better-sqlite3 and `node:sqlite` adapters swallow errors from the underlying
  database close, so neither the helper nor the probe can see those.
  `node:sqlite` was not selected in any run. PostgreSQL was not run.
- If a close fails, the next case still switches files, and the driver in `src/`
  discards the old handle after swallowing the second error. The failed hook
  reports the first one. The kept directory stays on disk unless that handle is
  still current at `afterAll` and the retry succeeds.
- The helper covers only `globalThis._dbAdapter`. The probe saw only
  `data.sqlite` opened through the wrapped factories. Other kinds of handles
  were not tracked.
- No browser, end-to-end, full-suite, or live provider run was made.
