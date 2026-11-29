# #5393 passkey persistence

Source comparison only: decolua/9router base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head `ad2f7f1313346ebf6d7e101f878c55e879fc1273`. Upstream persistence is the `passkeys` table plus a repository, not a numbered `040` file. This fork already has combo-column migration 39. Migration 40 is the passkey table from decision 15 item 4. Decision 18 caps enrollment at 20 and the public shape is the existing `toPublicPasskey` helper.

## Registries

Before this change, SQLite `MIGRATIONS` and PostgreSQL `PG_MIGRATIONS` both ended at version 39, name `combo-custom-prompt`. Version 40 was free. SQLite still skips version 19 (`pg-cutover-log` remains PostgreSQL-only). Version 29 stays an unused historical gap. Neither gap was filled.

`SCHEMA_VERSION`, `latestVersion()`, and `pgLatestVersion()` are 40. `scripts/migrate-sqlite-ddl-to-pg.mjs` still emits the version 39 re-export with the same comment, then a version 40 re-export of `../040-passkeys.js`. The generated `src/lib/db/migrations/postgres/040-passkeys.js` is that re-export, not a no-op. `node scripts/check-postgres-migrations.mjs` exited 0 and printed `[check-postgres-migrations] OK (41 files in sync)` and `[check-postgres-migrations] registry names match`.

## Schema and rollback

Migration 40 creates `passkeys` and `passkeySessionRevocations` with `CREATE TABLE IF NOT EXISTS` on both engines. PostgreSQL goes through `translateCreateTable`: quoted camelCase names, and `counter BIGINT NOT NULL DEFAULT 0 CHECK (counter >= 0)`. Indexes come from the table definition. There is no `DROP`. The migration does not read or rewrite `apiKeys` or provider-connection secrets.

There is no `down()`. Deleting this migration later leaves the tables. Older code does not query them, so the leftover rows are harmless. `applyVersionedMigrations` records version 40 once. A second run applies nothing. A fresh database and a stamped version 39 database both finish with the same two tables.

## Repository

`src/lib/db/repos/passkeysRepo.js` is the credential writer. SQLite takes `BEGIN IMMEDIATE`. PostgreSQL takes `LOCK TABLE passkeys IN EXCLUSIVE MODE` inside `db.transaction`. The insert is `INSERT ... SELECT ... WHERE (SELECT COUNT(*) FROM passkeys) < 20`. Zero changed rows and a new id return 409 `capacity`. A unique violation, or an id that already exists, returns 409 `PASSKEY_ALREADY_REGISTERED`.

The counter write is one `UPDATE` whose `WHERE` includes the expected counter. `credentialCounterDecision` runs first. Stored `0` to new `0` is `zero-counter` and is stored. A greater counter is `advanced`. An equal nonzero counter is `replay` and is not written. A lower counter is `rollback` and is not written. An accepted decision that changes no row while the credential still exists is 409 `conflict`. A missing id is 404.

`getPasskeys` returns only `{id, name, rpId, deviceType, backedUp, createdAt, lastUsedAt}`. `getPasskeyById` returns the server row, including `publicKey`, `counter`, and `transports`. Delete calls `lastRemoteCredentialRemoval` inside the write fence. Stored mode `only` refuses to delete the last non-localhost credential with 409 `last-remote`. A successful delete upserts `passkeySessionRevocations` with settings `passwordSessionEpoch`, or `initial` when that field is missing. It does not rotate the password epoch. `passkeySessionAllows` denies a missing credential and a same-epoch session that was not issued after revocation. The same id enrolled again is allowed only when `createdAt` and `issuedAt` are both later than `revokedAt` (`reenrolled`). `dashboardSession.js` does not call this function. No auth route is registered.

## Portable export

`exportDb` omits `passkeys` and `passkeySessionRevocations`, including when `includeSecrets` is true. `importDb` ignores `payload.passkeys` and `payload.passkeySessionRevocations` and does not delete the live rows. Settings JSON (`passkeyMode`, theme, password hash) and opaque API-key material still round-trip on the full export. Scrubbed export still removes the API key and password hash. Raw database backup code is unchanged.

## Still unwired

Not done in this unit:

- Auth routes, the login limiter, password step-up, and MFA claim retention
- `dashboardSession.js` does not load `getPasskeyById` or `passkeySessionAllows`. A later login check has to pass the token `iat` as `issuedAt`
- Passkey UI (`PasskeysCard`, login page) stays behind #2705 and #2738
- Tip pins now expect 40: `tests/unit/1131-migration-parity.test.js`, `tests/unit/1131-capture-storage.test.js`, `tests/unit/db-migration-chain.test.js` (applied list includes 40), and `tests/unit/api-key-stable-usage-accounting.test.js` (`applied: 11`, `to: 40`). `tests/unit/db-migrations-registry.test.js` compares the registered maximum, so it follows 40
- No browser WebAuthn ceremony, full suite, or live database

## Evidence

Checker, exit 0: `OK (41 files in sync)`, `registry names match`.

Order gate, `env -i`, private `HOME` / `DATA_DIR` / `TMPDIR` / `XDG_CACHE_HOME`, `timeout 295`, Vitest v4.1.12 `unit/passkey-persistence-5393.test.js --maxWorkers=2`: exit 0. Test files 1 passed. Tests 5 passed. Start 19:00:38. Duration 6.80s.
