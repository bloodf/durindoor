# #5393 atomic credential enrollment

Base: `2386e377da5e9e737590146bad8b4ed3056ec5e3`.

The register-verify action in `src/app/api/auth/passkey/service.js` now passes
its challenge-bound canonical session epoch to `createPasskey`. The existing
final canonical session validation remains in place. The repository compares
the stored epoch inside the same synchronous write transaction that performs
capacity checking and inserts the verified credential. A mismatch returns
401 with `Session changed`, without inserting a credential.

SQLite retains `BEGIN IMMEDIATE`, which excludes another writer until commit.
PostgreSQL retains the exclusive passkeys fence and then locks settings in
`SHARE ROW EXCLUSIVE` mode before reading the epoch. This conflicts with
settings INSERT/UPDATE/DELETE writers and covers an absent settings row.
The locks remain held through credential insertion and transaction completion.
The missing settings epoch retains the established `initial` interpretation.
An insertion that commits before a later epoch rotation remains a valid earlier
enrollment; this change does not delete credentials when sessions are revoked.

Capacity, credential uniqueness, challenge consumption, origin and session
binding, verification, and the public seven-field success response retain their
existing paths. Repository callers that omit `expectedSessionEpoch` retain their
existing behavior. The dashboard enrollment caller always supplies it.

## Verification

A stripped child environment contained PATH, disposable HOME, DATA_DIR, TMPDIR,
CI and NODE_ENV, plus only the disposable PostgreSQL fixture URL and required
coverage flag. No publisher or provider credentials were inherited. A private
PostgreSQL 18 cluster used trust authentication over a private Unix socket with
TCP listening disabled. Each PostgreSQL test used a database created by the
suite; the database was dropped and the private cluster stopped afterward.
SQLite databases used temporary directories removed by their tests.

Run from `tests/`, with a 300-second process ceiling:

```sh
node node_modules/vitest/vitest.mjs run \
  unit/passkey-enrollment-epoch-5393.test.js \
  unit/passkey-persistence-5393.test.js \
  unit/passkey-auth-api-5393.test.js \
  --maxWorkers=2 --reporter=default --reporter=json --outputFile=<private-run>/vitest.json
```

Result: 3 files and 39 tests passed, zero failed or skipped. The existing
API suite (17 tests) and persistence suite (5 tests) were unchanged.
The new suite contributed 17 tests:

- On better-sqlite3, node:sqlite, sql.js and the production synchronous PostgreSQL
  adapter, rotate the stored epoch after the final mocked session check observes
  its epoch but before entering the real repository. Assert HTTP 401,
  `Session changed`, zero persisted credentials, and a consumed challenge.
- On each adapter, successfully enroll through the real route and repository,
  check the seven-field public response and no-store header, and reject duplicate
  enrollment. Check capacity at 20 under epoch-bound insertion, and the initial
  epoch with an absent settings row.
- On PostgreSQL, a separate worker connection holds an uncommitted epoch update.
  It waits until `pg_locks` reports enrollment waiting on the settings relation
  before committing. Enrollment must then observe the new epoch, return 401 and
  leave zero credentials. A deadline fails the test if no lock wait is observed.

`pnpm run lint` passed under the same private environment with a 295-second
ceiling: ESLint reported zero errors and 370 warnings; the anti-slop gate
reported zero diagnostics across 3,538 files. Scoped ESLint on both changed
source files also passed. `git diff --check` passed.

The retained private run contains `tests.log`, `vitest.json`, `setup.log`,
`pg.log`, `lint.log` and `scoped-lint.log`. Its location is recorded in `/tmp/dd-enrollment-current`
on the execution machine. These artifacts are local and are not published.

## Limits

The new route tests synthesize the external WebAuthn verifier result and the
canonical session lookup to place the race deterministically. They prove route
wiring, storage outcomes and adapter synchronization, not browser authenticator
or JWT cryptography. The unchanged API suite separately exercises signed
synthetic enrollment and authentication through the maintained verifier.
SQLite boundary tests do not orchestrate a second SQLite writer; the unchanged
persistence suite retains its real multi-worker capacity/counter checks.
Sql.js has process-local transactions and no shared-file multi-process guarantee.
Bun's adapter and PostgreSQL's asynchronous clientFactory test seam were not
executed; production repositories use the synchronous adapter contract.

No migration, dependency, settings-route, MFA, UI, failure-baseline or credential
secret changes were made. No live provider requests or public push occurred.
This is focused verification, not an independently reviewed exact-head PR gate,
full build, browser test or complete inventory run.
