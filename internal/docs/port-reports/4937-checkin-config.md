# Frozen #4937 pure check-in configuration

The pure check-in configuration boundary is staged as a standalone module. It owns
one thing: whether a stored check-in configuration is well formed, and it is the
only place that decides that. It has no settings schema, no route, no startup
hook, no scheduler writer and no transport import. The engine that will consume
it (`open-sse/services/providerCheckin/adapters.js` and `controller.js`, already
integrated) is untouched, so this port adds the configuration half without
touching any lifecycle.

## Exact source

One file, taken from the qualified Auth commit
`d2f5152e4a73f2f4aa0acc325779021185cc7734` ("feat(settings): compose scoped
check-in schema on the exact root handoff", parent
`d2119a4601291bbffbd343b20c775a472a184fbb`, author "DurinDoor Mechanical
Assembly", 2026-11-28), carried by
`remotes/origin/auth/checkin-schema-qualified-d2f5152`. That commit records
`Refs #2034` and decolua/9router#4937 frozen head
`15033ed69e2ad74de82e7b5e033de10dbd3f790c`, whose sources are
`src/shared/services/checkinProviders.js`, `checkinScheduler.js` and
`docs/checkin-feature.md`.

| Path | Blob | SHA-256 |
| --- | --- | --- |
| `src/lib/providerCheckin/config.js` (source) | `cf595e416ed2b43a91de9000cf67e476242c6a5d` | `228dad3fd7414ec7f1ca9538a065ffb18ddcd3f4f897a598692b90babfd0e961` |
| `src/lib/providerCheckin/config.js` (landed) | `29c8b2d0abbaebcbb4010a9102c04bfb74e79994` | `a474fb6d21f9676f13334a702b3fd8e777671f22044460f7142793f2d7941037` |
| `tests/unit/provider-checkin-config-4937.test.js` (landed) | `7748f7cb404ed03ccf7514498ccf3f345e2c0a55` | `8008ecff7b76813c81bca6d479e2038a5fd81a72eecff1fc19d2b1c26aa6f332` |

The source commit's own report,
`internal/docs/port-reports/checkin-settings-schema-2034.md`, records the same
blob `cf595e416ed2b43a91de9000cf67e476242c6a5d` and calls it "the pure
validator": no network-bearing adapter import, exact account-provider mapping,
CN-only MiniMax, strict shape/selection/timezone checks and unchanged
outcomes. The two blob identities agree.

### The one deliberate delta

The module is byte-identical to the source except for a single doc-comment line,
which named the file that proved the provider-list invariant. In the source that
file is `tests/unit/checkin-settings-schema-2034.test.js`, and that file belongs
to the settings-schema unit, which this order excludes. The comment now names
the regression this port adds.

```
-  * `tests/unit/checkin-settings-schema-2034.test.js` proves this list equals
+  * `tests/unit/provider-checkin-config-4937.test.js` proves this list equals
```

No executable byte changed. Comparing the source and the landed file with all
comment lines removed yields identical output, and the behavioral section below
is covered by the new regression.

The regression lives at `tests/unit/provider-checkin-config-4937.test.js`. That
path is fixed by the work order, which allows exactly three files — this
module, this regression and this report — and the acceptance evidence filters
on the same path. An earlier attempt named the file
`tests/unit/provider-checkin-config-2034.test.js`; the gate rejected it as an
outside path and the evidence step found no test file. The regression content
was not rewritten for that rename: the landed blob
`7748f7cb404ed03ccf7514498ccf3f345e2c0a55` is the same blob before and after
the rename.

Other files present in the source commit (`src/lib/settings/settingsSchema.js`,
`src/app/api/settings/route.js`, `tests/unit/checkin-settings-schema-2034.test.js`,
`tests/unit/review-r-settings-schema.test.js` and that commit's port report) were
deliberately not brought over. This port is scoped to the pure module named by
the work order.

## Contract and behavior

`CHECKIN_ACCOUNT_PROVIDERS`, `DISABLED`, `validateCheckinConfig(value)` and
`currentCheckinConfig(settings)` are the only exports. The module imports
`isRecord` and `isString` from `src/shared/utils/typeChecks.js` and nothing
else.

- **Provider eligibility.** The eligible set is spelled out, not derived: it is
  `codebuddy-cn`, `codebuddy-intl`, `qoder`, `qoder-cn` and `minimax-code`. The
  list is literal on purpose, because deriving it from the adapter module would
  pull a network-bearing transport into a module that must stay free of
  provider transports. `minimax` is the API-key provider and is not eligible;
  the staged MiniMax wire adapter is a CN account transport, so the account id
  `minimax-code` replaces it.
- **Normalization.** `validateCheckinConfig` returns only
  `{ enabled, selections }` plus `timezoneId` when a timezone was given, with
  each selection rebuilt as exactly `{ provider, accountId }`. Unknown keys on
  the config object and on a selection are rejected rather than dropped. The
  selection order is preserved. `DISABLED` is the frozen
  `{ enabled: false, selections: [] }`.
- **Default off.** `enabled` must be a real boolean, and an enabled
  configuration must carry at least one selection. `currentCheckinConfig`
  returns `DISABLED` for a missing or malformed stored value, so an imported or
  partially written row can never authorize a dispatch.
- **Input limits.** At most 100 selections; an `accountId` of 1 to 256
  characters; no control character in an `accountId`; no duplicate
  `(provider, accountId)` pair; a `timezoneId` of at most 100 characters that
  `Intl.DateTimeFormat` accepts. A `minimax-code` selection requires a
  timezone, and any explicit `timezoneId` must itself be valid.

## Isolation

A repository-wide search for `providerCheckin/config`, `validateCheckinConfig`,
`currentCheckinConfig` and `CHECKIN_ACCOUNT_PROVIDERS` matches only the module
itself and its new test. No production file imports it, so this port adds no
settings surface, no API route, no startup registration, no scheduler writer and
no runtime activation. `git status` for the branch lists exactly the module, the
regression and this report.

The regression imports `supportedProviders` from the already-integrated
`open-sse/services/providerCheckin/adapters.js` to prove the eligibility
invariant. That import defines functions and performs no request; the test never
calls `providerCheckin`, so no transport is ever reached and no outbound request
is issued.

## Verification and limits

Recorded checks, all run from `tests/` with a disposable directory created by
`mktemp -d /var/tmp/dd-orq.XXXXXX` holding separate `home`, `data`, `tmp` and
`cache` paths, `env -i` plus an explicit allowlist of `PATH`, `LANG=C.UTF-8`,
`LC_ALL=C.UTF-8`, `TZ=UTC`, `CI=1`, `HOME`, `DATA_DIR`, `TMPDIR` and
`XDG_CACHE_HOME`, so no provider credential, token or publisher secret entered
the child environment. This is the acceptance evidence environment. The real
`~/.9router` data directory was not read or written and kept its prior
`2026-11-23 16:10` modification time.

- `node node_modules/vitest/vitest.mjs run unit/provider-checkin-config-4937.test.js --maxWorkers=2` — 8 passed, 1 file, exit 0. This is the acceptance evidence command, unchanged.
- `node node_modules/vitest/vitest.mjs run unit/provider-checkin-config-4937.test.js unit/provider-checkin-frozen-4937.test.js unit/provider-checkin-reservations-2034.test.js unit/checkin-dashboard-4937.test.js --maxWorkers=2` — 87 passed across 4 files, exit 0. The pre-existing frozen backend, reservation store and dashboard regressions still pass.
- `pnpm run lint:anti-slop` — `anti-slop gate OK (0 diagnostics across 3530 files)`, exit 0.
- `npx oxlint --config .oxlintrc.json src/lib/providerCheckin/config.js tests/unit/provider-checkin-config-4937.test.js` — exit 0, no diagnostics.
- `pnpm run check:docs` and `pnpm run check:agent-index` — both exit 0.
- Root and `tests/` dependencies were restored offline from the unchanged frozen
  lockfiles with `--frozen-lockfile --offline --ignore-scripts`; no registry or
  network fetch, and no package script ran.

ESLint could not run in this checkout. `npx eslint src` fails while loading
`eslint-config-next` with `Cannot find module
'next/dist/compiled/babel/eslint-parser'`. The cause is the pnpm store layout,
not a removed file: `next@16.4.5` still ships
`dist/compiled/babel/eslint-parser.js`, but the store link directory for
`eslint-config-next@16.4.3` contains no `next` peer link, so its
`dist/parser.js` cannot resolve the parser. The identical failure reproduces on
untouched pre-existing files such as `src/lib/apiKeyTokenReservations.js` and
happens at config load, before any file is read, so it is a dependency
mismatch in this tree and not a property of the ported files. Anti-slop is the
lint gate that did run and it is clean.

This is a bounded local claim. The configuration boundary is exercised against
synthetic inputs; it is not wired into any request path, settings schema,
scheduler, startup sequence or production data directory, and no browser, full
inventory suite, build, provider network request, live account, service restart
or production change was performed. Account-only acceptance was not tested
live, waived by Heitor on 2026-11-28. No baseline file was changed.
