# Dedicated check-in settings prerequisite (#2034)

Base: `d2119a46012` (full base recorded below). This candidate composes the
previous schema contract onto the fresh integration base. It introduces no
check-in API handler, startup, navigation, UI, security-mode, or DB changes.

## Sources and scope

Canonical validator source: API candidate
`10554b02c28d6e6aca67974b87c1f247004ce0c4:src/lib/providerCheckin/config.js`.
Frozen attribution: decolua/9router #4937, head
`15033ed69e2ad74de82e7b5e033de10dbd3f790c`,
`src/shared/services/checkinProviders.js`, `checkinScheduler.js`, and
`docs/checkin-feature.md`.

The pure validator retains blob `cf595e416ed2b43a91de9000cf67e476242c6a5d`:
no network-bearing adapter import, exact account-provider mapping, CN-only
MiniMax, strict shape/selection/timezone checks and unchanged outcomes.
The API composition must preserve these exact config bytes.

Schema input is the exact root blob
`c1412cfd29bd5f50d8cec996c3bd02e9fbfee9a3`, with only additive autoCheckin
metadata, disabled/no-selection default, scoped key, and shared validation.
Removing those additions reproduces the root blob byte for byte. This also
preserves root passkey/HA entries. Compared with this checkout's older schema,
the handoff restores `combosOnlyProviders` and `claudeCacheTtl`; these are root
input composition, not new schema authoring.

The sole generic route hunk selects the released check-in refusal text when
the body owns autoCheckin, retaining the old auto-ping text otherwise. Guard,
status, auth, and write ordering are unchanged. Tests exercise valid and
malformed generic PATCH rejection with zero writes/outbound calls and ordinary
settings controls. Existing schema fixture changes only extend the exact
scoped-key expectation and add the authorized message fixture; no assertion,
selector, or case is dropped. Frozen provider and schema coverage tests remain
byte-identical. No audit allowlist or generic write permission is added.

## Immutable dependencies

Before evidence collection, HEAD and working bytes were checked against:

- `tests/unit/cookie-flow-notrack-web-2034.test.js`:
  `0f0043cbc06a698872bc01b71b7b687cef25b21d`.
- `tests/unit/blackbox-safe-prework-fallback-2034.test.js`:
  `d3431b198ebce43b37d8764bc14b75c160b43b5c`.

Both already exist at this base and remain untouched. The stale gate's
removed-line flags for these shared inputs do not represent authoring here.

## Evidence and limitations

Private evidence directory: `/tmp/checkin-2034-evidence`. Commands use an
allowlisted environment without provider/publisher credentials, private HOME,
DATA_DIR, TMPDIR and cache directory, and a 295-second timeout. Vitest uses
`--maxWorkers=2`, root invocation with `--config tests/vitest.config.js`.
Root, CLI, and test frozen-lockfile installs passed.

Focused command: `node tests/node_modules/vitest/vitest.mjs run --config
 tests/vitest.config.js tests/unit/checkin-settings-schema-2034.test.js
 tests/unit/review-r-settings-schema.test.js
 tests/unit/review-r-settings-complete.test.js
 tests/unit/provider-checkin-frozen-4937.test.js
 tests/unit/cookie-flow-notrack-web-2034.test.js
 tests/unit/blackbox-safe-prework-fallback-2034.test.js --maxWorkers=2`.
Result: **6 files, 149 tests passed**, 26.21 seconds; `focused.log` retains
complete output. No empty collection or baseline change.

The earlier `e28ba972591` native focused result was 48 tests/3 files PASS;
that is not a native gate PASS. Two earlier broad checks exited 1 after about
965/961 seconds; warning-heavy truncated JSON contains no actual failed
assertion and the original step log was removed by its existing trap. The
cause is unavailable; this report does not attribute it to NoTrack or any
other assertion. Parent confirmed this limitation. Fresh native gate output
will retain compact command tails and existing first-failure excerpts with
all original checks/selectors/deadlines unchanged.

A local related run was started, then terminated on the parent's instruction
before any test result (exit 143); it supplies no pass evidence. Do not rerun a
broad local gate to rediscover the lost failure. The orchestrator must run ALL
mandatory configured checks on this committed head. No full/browser/e2e run
was performed. Root lint result is recorded below when complete.

Account-only acceptance was not tested live, waived by Heitor on 2026-11-28.
No real credentials, live accounts, or provider calls were used. Dedicated
route controls remain in the pending API composition; no public handler PASS
is claimed. MCP's separate scoped list in `src/lib/mcp/control/tools.js`
remains outside this order; its API integration owner must handle that surface.

Exact base: `d2119a4601291bbffbd343b20c775a472a184fbb`.

- `src/lib/providerCheckin/config.js`: `cf595e416ed2b43a91de9000cf67e476242c6a5d`.
- `src/lib/settings/settingsSchema.js`: `3c3fe6e6589d36b28f5b375da10d46f2c16b8595`.
- `src/app/api/settings/route.js`: `d66c0def169224159c84f80bc5c8c535b9b781e8`.
- `tests/unit/checkin-settings-schema-2034.test.js`: `c69265ff150c3e5bd4b5ec728e475694ae22ac34`.
- `tests/unit/review-r-settings-schema.test.js`: `ead7186029952f857ceeff31199495bf8a0ea965`.

Root `pnpm run lint`: PASS, 0 errors/365 warnings; anti-slop 0 diagnostics
across 3762 files. Full output: `/tmp/checkin-2034-evidence/lint.log`.
