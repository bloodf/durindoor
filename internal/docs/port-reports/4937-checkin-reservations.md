# Frozen #4937 check-in reservation store

The durable check-in reservation store is staged as a standalone module. It owns one
thing: whether a provider/account/day/zone attempt was already taken, and that
decision must survive a restart and be taken exactly once by two competing owners.
It has no settings, no route, no startup hook and no scheduler writer. The engine
that will consume it (`open-sse/services/providerCheckin/adapters.js` and
`controller.js`) is already integrated and injects `reserve`/`mark` as dependencies,
so this port adds the storage half without touching any lifecycle.

## Exact source

Two files, byte-exact, taken from the qualified Auth commit
`2838f8c7353bf22457f5eaa4dd875beaa1b9281e` ("feat(auth): integrate canonical
check-in API and durable reservations", parent
`f18ad7318c2d046883987508c5be35f06a9920c6`, author "DurinDoor Mechanical
Assembly", 2026-11-28). That commit records `Refs #2034`, decolua/9router#4937
frozen head `15033ed69e2ad74de82e7b5e033de10dbd3f790c`, frozen backend handoff
`769dfaadf0c5371116ee074352c021fd8273e094` and authoritative pure config
`d2f5152e4a73f2f4aa0acc325779021185cc7734`.

| Path | Blob | SHA-256 |
| --- | --- | --- |
| `src/lib/providerCheckin/reservations.js` | `c3cba098390f8aefac03c82d5ededf8b78b35f5a` | `6bd2dac30ed4a40ab909a27bf03970c6dcc02db31233c0de251d71715d4350bb` |
| `tests/unit/provider-checkin-reservations-2034.test.js` | `fe28bb21a9f7c4e0239f39d787999b37f74badae` | `6598973fa1fbc441766d6d1d030c3f91c32c30be71d2a1b99e6fbcc9c3c1f5bd` |

Both worktree blobs equal the source blobs (`git hash-object` equals
`git rev-parse <sha>:<path>`), and each SHA-256 matches the source blob stream.

The work order named the source as `2838f8c735bf22457f5eaa4dd875beaa1b9281e`,
which is 39 hex characters, one short of a SHA-1. The only 40-hex commit in
repository history with that prefix is
`2838f8c7353bf22457f5eaa4dd875beaa1b9281e`; it is the commit that carries both
named files, and its subject and body match the qualified Auth line. The dropped
character is the `3` at position 9 of the full SHA.

Other files present in that source commit (`config.js`, `deadline.js`,
`service.js`, `src/app/api/checkin/route.js`, the quota reservation repo and
migrations, the API and settings reports) were deliberately not brought over.
This store is scoped to the two files named by the work order.

## Contract and behavior

`createReservationStore(dataDir, { capacity = 10000 } = {})` is the only export.
`capacity` must be an integer between 1 and 10000, otherwise it throws
`Invalid capacity`. Storage lives at `<dataDir>/provider-checkin-reservations`,
created with mode `0o700`; a prepared root is fsynced through its parent before
any fence can dispatch, and a root that is not a directory raises
`Storage unavailable`.

- `reserve(key)` accepts only a 64-character lowercase hex string; anything else
  throws `Invalid reservation`, so traversal and malformed keys never reach the
  filesystem. Acquisition is an exclusive `mkdir` of `.lock` plus an exclusive
  create (`wx`, mode `0o600`) of the key file, then fsync of the file and of the
  directory. It returns `true` only for the first acquisition; a key that already
  exists returns `false`. A crashed `.lock` is never reaped: `mkdir` fails and
  the call rejects, which fails closed instead of fabricating a second success.
  When the store already holds `capacity` fences it throws
  `Reservation capacity reached` and creates nothing.
- `mark(key, kind)` accepts only `claimed` or `already-claimed` and writes that
  literal to the existing fence with `O_RDWR | O_NOFOLLOW`. It is diagnostic
  status only: it never removes a fence, never creates one, and never stores a
  credential, account id or upstream text. A missing fence rejects.
- `runExclusive(action)` takes the `.action` lease directory for the duration of
  the action and releases it in `finally`. The lease is a distinct name from the
  `.lock` fence, so an in-flight action and a crashed lock stay distinguishable.

Keyed by provider, account id, day and zone, the fence file name is the only
durable record, and the account id never appears in the file content. The store
imports `isString` from `src/shared/utils/typeChecks.js` and Node builtins
only. It performs no outbound request, opens no timer and writes no configuration.

## Isolation

A repository-wide search for `createReservationStore` and
`providerCheckin/reservations` matches only the module itself and its test. No
production file imports this store, so this port adds no settings surface, no
API route, no startup registration and no scheduler writer. `git status` for the
branch lists exactly the two new files and this report.

## Verification and limits

Recorded checks, all run from `tests/` with a disposable directory
`/tmp/checkin-port-4937-PZXQ14` holding separate `home`, `data`, `tmp` and
`cache` paths, `env -i` plus an explicit whitelist of `PATH`, `HOME`, `DATA_DIR`,
`TMPDIR`, `XDG_CACHE_HOME`, `LANG`, `LC_ALL` and `CI`, so no provider credential,
token or publisher secret entered the child environment. The real
`~/.9router` data directory was not read or written and kept its prior
`2026-11-23 16:10:10` modification time.

- `node node_modules/vitest/vitest.mjs run unit/provider-checkin-reservations-2034.test.js --maxWorkers=2` — 12 passed, 1 file, exit 0. The file covers two-owner contention, cross-process contention through real child processes, independent account/day/region/zone keys, capacity refusal, crashed-lock fail-closed, mark semantics, initialization failure, symlinked storage, and traversal and malformed keys.
- `node node_modules/vitest/vitest.mjs run unit/provider-checkin-reservations-2034.test.js unit/provider-checkin-frozen-4937.test.js unit/checkin-dashboard-4937.test.js --maxWorkers=2` — 79 passed across 3 files, exit 0. The pre-existing frozen backend regression and the dashboard regression both still pass.
- `pnpm run lint:anti-slop` — `anti-slop gate OK (0 diagnostics across 3529 files)`, exit 0.
- `npx oxlint --config .oxlintrc.json src/lib/providerCheckin/reservations.js tests/unit/provider-checkin-reservations-2034.test.js` — exit 0, no diagnostics.
- Root and `tests/` dependencies were restored offline from the unchanged frozen lockfiles with `--frozen-lockfile --offline --ignore-scripts`; no registry or network fetch, and no package script ran.

ESLint could not run in this checkout. `npx eslint` fails while loading
`eslint-config-next` with `Cannot find module
'next/dist/compiled/babel/eslint-parser'`: `package.json` pins `next` 16.4.5,
which no longer ships that parser, while `eslint-config-next` 16.4.3 still
requires it. The identical failure reproduces on untouched pre-existing files
such as `src/lib/apiKeyTokenReservations.js`, so it is a dependency mismatch in
this tree and not a property of the ported files. Anti-slop is the lint gate that
did run and it is clean.

This is a bounded local claim. The store is exercised against the local
filesystem with synthetic fixtures; it is not wired into any request path,
scheduler, startup sequence or production data directory, and no browser, full
inventory suite, build, provider network request, live account, service restart
or production change was performed. Cross-process exclusion is proven here only
for processes sharing one filesystem; durability across a host reboot, a
multi-host deployment or a shared network filesystem is unproven. Crash
recovery semantics are argued from the `mkdir`/`wx`/`fsync` ordering, not from
an injected power loss. No baseline file was changed.
