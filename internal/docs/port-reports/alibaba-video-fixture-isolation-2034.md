# Alibaba video registration fixture: private DATA_DIR

Refs #2034.

Test-only change to `tests/unit/alibaba-video-registration-extended.test.js`.
Measured on base `7727feb5c9c` with Node 24.22.3 and Vitest 4.1.12.

## Reported failure

A review lane reported that `ali/wan2.7-t2v-2026-06-12: one Bearer submit, task
polls and the URL, recorded once` returned 500 instead of 200, with
`RequestCorrelation ... SqliteError: database is locked`. It saw this in a
49-file, two-worker batch sharing one `DATA_DIR`, including on clean main
`795f37e414a`. The train's copy of the file passed alone. That batch was not
rerun for this change, so nothing here says which other file held the lock.

`795f37e414a` and the base have identical copies of this test, `driver.js` and
`paths.js`. The evidence points to the fixture and harness, not to train code.

## Cause

- `handleVideoGeneration` first calls `captureRequestBillingEpoch`. That reads
  the epoch through `usageRepo` and the real database driver. The file mocks
  `@/lib/localDb` and `mediaJobsRepo`, but not this path.
- `currentDataDir()` in `src/lib/db/paths.js` returns
  `process.env.DATA_DIR || DATA_DIR`. The file set neither the env value nor a
  `@/lib/dataDir.js` mock.
- With an inherited `DATA_DIR`, the file therefore opened and migrated
  `db/data.sqlite` in the runner's directory. It also tightened a 0755
  directory to 0700.
- With `DATA_DIR` unset, it created `$HOME/.9router/db/data.sqlite`. This was
  observed with a disposable `HOME`.

## Change

- A hoisted block creates a private directory and sets `DATA_DIR` before any
  application import.
- `afterAll` closes the handle with the unchanged `closeAdapterWithin`, which
  acts only when the database file is inside that directory. It then removes
  the directory. A `finally` block restores whether `DATA_DIR` existed and its
  value.
- A failed close skips the removal and fails the file.
- One new assertion, in both rows of the Bearer submit case, requires the
  driver's open file to be the private `db/data.sqlite`.

No case, model, assertion, status, count, deadline, HTTP mock, proxy stub or
credential check was removed or changed.

One directory per file is enough. After all 26 cases in the old fixture, the
only tables with rows were `_meta` and `kv` (the `billing/receiptsVersion`
row). Per-case directories would add migrations without separating any data.

## Synthetic contention

A second process opened a disposable, unmigrated `db/data.sqlite` in a stand-in
runner `DATA_DIR`, selected WAL, and held `BEGIN IMMEDIATE`. The test then ran
the public route with the real driver (better-sqlite3). This is injected
contention. It reproduces the reported error text and status, not the timing of
the original batch.

| Run | Old fixture | New fixture |
| --- | --- | --- |
| Alone, shared `DATA_DIR`, no lock | 26 passed; database created in the shared directory | 26 passed; only the sentinel file remains and the directory stays 0755 |
| Exact `ali/...` case, lock held | failed, 500 instead of 200, `SqliteError: database is locked` | passed; lock still held at the end |
| Whole file, lock held | 15 failed, 11 passed (see below) | 26 passed; lock still held at the end |
| `DATA_DIR` unset, disposable `HOME` | 26 passed; `.9router/db/data.sqlite` created | 26 passed; `HOME` left empty |

The lock holder exits by itself after 240 seconds. The old whole-file run
outlasted it, with each blocked case taking about 15 seconds. The 15 failures
are the cases that ran while the lock was held. The last four route cases ran
slowly or after the release and passed. That does not show they were
independent of the database.

In both new-fixture lock runs, the shared database still had no schema objects.

A write lock on an already migrated database did not reproduce the failure. The
exact case waited about 5.4 seconds and passed.

## Cleanup probes

These used temporary probe files, which are not committed.

- Restore: with `DATA_DIR` set and again with it unset, its presence and value
  after the file's `afterAll` matched those before import. The private
  directory was gone and the driver state had no instance, file or pending
  open.
- Failed close: the owned handle's `close` was replaced with one that throws.
  All 26 cases passed, the file failed with that error, and the private
  directory and `db/data.sqlite` remained. The probe could not inspect the
  handle after the failed hook. The six tests in
  `register-native-01-adapter-lifecycle.test.js` cover the helper keeping the
  handle when close rejects.

## Other runs

- `alibaba-video-flow`, `alibaba-video-metadata`, `alibaba-video-registration`,
  `alibaba-video-registration-extended` and
  `register-native-01-adapter-lifecycle`, two workers, one shared `DATA_DIR`:
  5 files and 125 tests passed.
- The changed file, five consecutive runs with a shared `DATA_DIR`: 26 passed
  each time, and that directory gained no files.

Commands ran from `tests/` as
`node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`, under
`env -i` with private `HOME`, `DATA_DIR`, `TMPDIR`, caches and pnpm store, and a
300-second ceiling. All keys were synthetic and no provider was contacted.

## Limits and follow-up

- `alibaba-video-registration.test.js` has the same exposure and is unchanged.
  It mocks `@/lib/dataDir.js` per case, but an inherited `DATA_DIR` takes
  precedence. Run by itself, it still created `db/data.sqlite` in the shared
  directory. The changed file's header calls it immutable, and it was outside
  this change. It can still contend with other files that share a `DATA_DIR`.
- `closeAdapterWithin.js` is on the base but not on `795f37e414a`. A candidate
  built on that main commit needs the helper too, or this file cannot import
  it.
- Only `DATA_DIR` is isolated. An inherited `DURINDOOR_PG_URL` or
  `DURINDOOR_DATABASE_ENGINE` can still select another engine. The runs above
  had neither.
- The full suite, lint, build and live-provider tests were not run.
