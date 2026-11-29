# Scoped passkey mode declaration (#1072, #2034)

Base: `695dbd368e13adb04d61cb9cd7d17e6cb4f6a598` (merge-base with
`origin/main`: `4697907ce0b7563b720f70c60b11deecb3e4fd19`). This candidate adds
only the `passkeyMode` settings declaration. It introduces no passkey sign-in
route, credential store, session, UI, protocol, or DB change, and it claims no
part of the passkey feature.

## Declaration

`src/lib/settings/settingsSchema.js` gains one default, one scoped key, one
value set, and one flag:

- default `passkeyMode: "off"` -- off by default, so a row that never stored
  the key reads back as `off` (`mergeWithDefaults` in the settings repo fills
  missing keys from the schema defaults).
- `scopedKeys` gains `passkeyMode`, so the generic settings API refuses the key
  before the auth-critical mass-assignment strip, before any row read, before
  any write, and before any password-epoch change.
- `constraints` gains `passkeyMode: { enum: ["off", "on", "only"] }`, so
  `validateSettingsPatch` accepts exactly those three values and rejects
  everything else -- wrong type, unknown mode, padded mode, differently cased
  mode. Nothing is coerced into a mode and no payload grants one.
- the schema entry carries `authCritical: true`: the mode decides who may sign
  in. Accepted export ordering puts `passkeyMode` in `authCriticalKeys` before
  `AUTH_CRITICAL_SETTING_KEYS` is derived, so the schema flag and the exported
  inventory come from that one source. The export is schema key order
  (`Object.keys` filtered by the flag), and `passkeyMode` is a member of it.
  The key stays scoped. The generic settings API still refuses it before the
  auth-critical strip, before any row read, before any write, and before any
  password-epoch change, so the strip never sees it.

Mode names follow the open upstream passkey PR (decolua/9router #5393). No
upstream code is ported here.

## Write paths

`src/lib/mcp/control/tools.js` keeps its own scoped-key list for the MCP
`update_settings` tool and strips the auth-critical set. `passkeyMode` joins
that list, so the API-key caller of the MCP surface cannot persist the mode
either. This closes the one write path the scoped declaration would otherwise
leave open; it changes no tool contract, no protocol, and no error shape.

## Tests

- `tests/unit/passkey-mode-schema-registration.test.js` (new): the pure
  default, the metadata, and the strict validation, plus the real generic
  `PATCH` handler with closed auth and settings-DB mocks. Every accepted mode
  and every rejected payload -- including a payload that also carries ordinary
  settings -- is refused with zero row reads, zero writes, and zero epoch
  change.
- `tests/unit/review-r-settings-schema.test.js`: the exact auth-critical
  expected list gains `passkeyMode`. Every previous expected key stays, and the
  exact scoped list still contains `autoCheckin`, `claudeAutoPing`,
  `codexAutoPing`, and `passkeyMode`. Every other assertion and case is
  unchanged.
- `tests/unit/mcp-control-tools.test.js`: one added case proves the MCP
  surface strips the mode. Existing cases are unchanged.
- `tests/unit/review-r-settings-complete.test.js` is byte-identical to the
  root fixture blob `931b6e2bb1227317777ccd93a94801bf64cda560`.

## Evidence and limitations

Private evidence directory: `/tmp/dd-passkey-2034`. Commands use an allowlisted
environment without provider or publisher credentials, a private HOME, DATA_DIR,
TMPDIR, and cache, and a 295-second timeout. Vitest uses `--maxWorkers=2`, with
the root invocation `--config tests/vitest.config.js`.

- Red repro, before the schema change: `tests/unit/passkey-mode-schema-registration.test.js`
  -- 4 failed, 3 passed. The key was unknown, so every payload was rejected by
  the unknown-key rule and the metadata was absent.
- Green, the four guarded suites: `passkey-mode-schema-registration`,
  `review-r-settings-schema`, `review-r-settings-complete`,
  `checkin-settings-schema-2034` -- 4 files, 27 tests passed.
- Green, the same suites plus the MCP control suite -- 5 files, 72 tests
  passed.
- Related batch selected by `scripts/checks-select.mjs` for the changed files:
  13 files, 139 tests passed.
- Root `pnpm run lint`: PASS, 0 errors, 367 warnings; the anti-slop gate reports
  0 diagnostics across 3771 files, and eslint reports no problem on either
  changed source file.
- Commitlint over the range and over the PR title: exit 0 both times
  (`@commitlint/cli` 18.6.1 with `@commitlint/config-conventional` 18.6.3, the
  versions pinned in `scripts/local-ci.mjs`).

Independent review by a different model family: Grok 4.7 -- **approve**, no
finding that needs a change. It confirmed that the scoped refusal precedes the
auth-critical strip and every settings read and write, that the MCP surface
strips the mode before `updateSettings`, that the value set is enforced
without coercion, and that the protected paths and the protected fixture are
unchanged. It could not run the full suite.

One observation it raised and the root should carry forward: `importDb` copies
`payload.settings` wholesale (`src/lib/db/index.js`), so an imported backup
row can carry an arbitrary `passkeyMode` string. Nothing reads the value in
this tree, and the root's own mode helper normalizes an unknown value to
`off`, so the imported value stays inert. The guarded handler that will own
the key must keep normalizing an untrusted stored value.

No full suite, build, browser, e2e, live provider, account, DB migration,
protocol, or host intervention was performed. This repository ships no
typecheck script and no TypeScript dependency, so lint plus the anti-slop gate
are the static gates available. Account-only acceptance was not tested live and
no real credentials were used.

## Composition for the root

Accepted export: `passkeyMode` is a member of `authCriticalKeys`, the
post-derivation flag statement is gone, and the exact auth-critical expected
list gains `passkeyMode`. The default stays `"off"`, the enum stays
`["off", "on", "only"]`, and `autoCheckin` stays in the scoped list. The
generic API still rejects the key before any write. The MCP surface still
strips the mode through its own scoped list. The protected complete-settings
fixture stays `931b6e2bb1227317777ccd93a94801bf64cda560`. No passkey write
handler, route edit, or other auth behavior is added.

The receipts below record the declaration candidate and stay as they were.

Exact base: `695dbd368e13adb04d61cb9cd7d17e6cb4f6a598`.

- `src/lib/settings/settingsSchema.js`: `f45a9e3700f74cbee6d6ea42db2de804c565f2ce`.
- `src/lib/mcp/control/tools.js`: `2bbd0f57ad83c9702dae16bcdc67568b2663414f`.
- `tests/unit/passkey-mode-schema-registration.test.js`: `112ebed0fe26d1ac8bbefd98e1cbd6a5ecdc6828`.
- `tests/unit/review-r-settings-schema.test.js`: `67e2ce99e4d87daa90f6f7ce7b97cbe9a6e467da`.
- `tests/unit/mcp-control-tools.test.js`: `61962cd9a8da1b319a75d293d7251bffbe43f885`.

Accepted source `9564c976e470cd0c55f27d0972513b7bca29c7fc`, applied onto base `83b89c46d837358d4cd127d63b33cf0a592962da`. Resulting blobs:

- `src/lib/settings/settingsSchema.js`: `66ff28e62728c6e53c02130a963f637303996fe6`.
- `tests/unit/review-r-settings-schema.test.js`: `141ff821e968af65fd29b281767ef0deb94f1298`.

Qualification evidence used an allowlisted environment, a private HOME, DATA_DIR, TMPDIR, and cache, Vitest 4.1.12, `--maxWorkers=2`, and a 295-second ceiling. The five retained suites passed: 5 files, 72 tests. The same suites unioned with the `scripts/checks-select.mjs` batch for the changed schema file passed: 9 files, 93 tests. The native anti-slop gate reported 0 diagnostics across 3779 files. The protected complete-settings fixture remained `931b6e2bb1227317777ccd93a94801bf64cda560`.
