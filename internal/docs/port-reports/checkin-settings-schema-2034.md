# Dedicated check-in settings registration (#2034)

Scope: register `autoCheckin` in the settings schema so the dedicated check-in
endpoint is the only writer, without a generic settings write bypass. This is a
schema prerequisite for the pending check-in API candidate; the API route,
service, controller wiring, UI, startup, and navigation stay untouched.

## Sources and frozen attribution

- Canonical validator: API candidate `10554b02c28d6e6aca67974b87c1f247004ce0c4`
  (`feat(auth): integrate check-in API with canonical autoCheckin opt-in`),
  file `src/lib/providerCheckin/config.js` (31 lines).
- Frozen upstream: decolua/9router #4937, frozen head
  `15033ed69e2ad74de82e7b5e033de10dbd3f790c`, files
  `src/shared/services/checkinProviders.js`, `checkinScheduler.js`,
  `docs/checkin-feature.md`; the staged adapters are
  `open-sse/services/providerCheckin/adapters.js`.
- This schema prerequisite is the only new writer of the config file. The API
  worker is gating, not authoring it: the resulting bytes are
  `src/lib/providerCheckin/config.js` blob `cf595e416ed2b43a91de9000cf67e476242c6a5d`,
  and they must be preserved when the API unit retries.

## Owned paths and resulting blobs

| Path | Blob | Change |
| --- | --- | --- |
| `src/lib/providerCheckin/config.js` | `cf595e416ed2b43a91de9000cf67e476242c6a5d` | new, pure validator |
| `src/lib/settings/settingsSchema.js` | `5361ff821324567e02ffebb93a189e4fd10afd19` | additive registration |
| `src/app/api/settings/route.js` | `d66c0def169224159c84f80bc5c8c535b9b781e8` | released refusal-message hunk |
| `tests/unit/checkin-settings-schema-2034.test.js` | `c69265ff150c3e5bd4b5ec728e475694ae22ac34` | new suite |
| `tests/unit/review-r-settings-schema.test.js` | `ead7186029952f857ceeff31199495bf8a0ea965` | existing generic PATCH fixture extended |

No other file is touched. `src/lib/db/**`, `src/lib/auth/**`,
`src/lib/settings/settingsPatchAuth.js`, `src/shared/**`, `open-sse/**`,
`src/app/api/checkin/**`, `src/app/api/auth/**`, `src/app/(dashboard)/**`,
`tests/__baseline__/**`, `tests/unit/review-r-settings-complete.test.js`, and
`tests/unit/provider-checkin-frozen-4937.test.js` are unchanged.

## Composed shared repairs

The native gate on the pre-composition head `ad5a7168006` failed on the stale
shared NoTrack unknown-cost expectation, not on this candidate's code; the
same shared expectation failed the API and CodeBuddy units. The parent
inspected and accepted the scoped-list addition and the old-schema test
extension in `tests/unit/review-r-settings-schema.test.js`.

The composed head merges the integration head `f3a10f2b4b0c`, which already
carries both shared repairs:

- NoTrack `5096119b4e8e4ad48147e32b972d6f5592e67770`
  (`tests/unit/cookie-flow-notrack-web-2034.test.js`), native 71 PASS.
- Blackbox `18476cf1b83348b1636726555b1b8ff703fc176b`
  (`tests/unit/blackbox-safe-prework-fallback-2034.test.js`), native 24 PASS.

Neither shared test is authored here; they arrive only through the merge. The
merge changes no file of this candidate: the strict validator, the scoped
schema registration, the scoped refusal message, and the two test files keep
their exact bytes (blobs `cf595e416ed2b43a91de9000cf67e476242c6a5d`,
`5361ff821324567e22ffebb93a189e4fd10afd19`,
`d66c0def169224159c84f80bc5c8c535b9b781e8`,
`c69265ff150c3e5bd4b5ec728e475694ae22ac34`,
`ead7186029952f857ceeff31199495bf8a0ea965`).

## The pure validator

`src/lib/providerCheckin/config.js` keeps every outcome of the candidate
validator (shape, selection, timezone, normalization) but no longer imports
`open-sse/services/providerCheckin/adapters.js`, which carries a network
transport. The account-provider set is spelled out as
`CHECKIN_ACCOUNT_PROVIDERS = ["codebuddy-cn", "codebuddy-intl", "qoder",
"qoder-cn", "minimax-code"]`: the adapter's `supportedProviders` with the
MiniMax API-key id replaced by the CN account-only id.
`tests/unit/checkin-settings-schema-2034.test.js` proves the pure set equals
`supportedProviders.filter(p => p !== "minimax").concat("minimax-code")` read
from the adapter module, and that the API-key id stays invalid.

The settings schema imports only this pure module; no provider transport is
reachable from the schema.

## Schema registration

`src/lib/settings/settingsSchema.js` (additive only):

- `DEFAULT_SETTINGS.autoCheckin = { enabled: false, selections: [] }` — the
  default is disabled with no selections, so a missing row stays disabled.
- `scopedKeys` now contains `autoCheckin`, so `SCOPED_SETTING_KEYS` makes the
  existing generic `PATCH /api/settings` refusal run **before** any write, for a
  valid and a malformed body alike.
- `validateSettingsPatch` validates `autoCheckin` with the one shared
  `validateCheckinConfig`; no second copy of the rules and no new
  authentication or audit allowlist. The key is deliberately not in
  `routeValidatedKeys`, and the schema coverage test is untouched.

Every other schema entry, default, type, secret, auth-critical, scoped,
redact-on-GET, and merge flag is byte-identical to the previous file.

## Released route hunk (only one)

`src/app/api/settings/route.js`, the existing `SCOPED_SETTING_KEYS` refusal:

```js
    if (SCOPED_SETTING_KEYS.some((key) => Object.prototype.hasOwnProperty.call(body, key))) {
      // #2034: the check-in config is scoped to its own endpoint. The guard,
      // status, and refusal behavior are unchanged; only the message differs.
      return NextResponse.json({
        error: Object.prototype.hasOwnProperty.call(body, "autoCheckin")
          ? "Check-in settings must be updated through the check-in endpoint"
          : "Auto-ping must be updated through the connection-scoped endpoint"
      }, { status: 400, headers: SETTINGS_RESPONSE_HEADERS });
    }
```

The guard, the status, and the authentication and security behavior are
unchanged; only the message is conditional. No other route hunk is touched.

## Known limitation (follow-up, not owned here)

`src/lib/mcp/control/tools.js` keeps its own hardcoded list
`const SCOPED_SETTING_KEYS = ["claudeAutoPing", "codexAutoPing"];` (line 65),
and the MCP `update_settings` tool does not run `validateSettingsPatch`. An MCP
caller holding an application API key can therefore still write `autoCheckin`
through that surface. This path is not in the owned path list of this order, so
it was left untouched; the one-line fix is to add `autoCheckin` to that list so
the dedicated endpoint stays the only writer. The API worker owns that surface
when it integrates the check-in endpoint.

Two smaller follow-ups for root: `docs/reference/management-api.mdx` and
`internal/docs/product/reference/management-api.mdx` still describe the
auto-ping refusal only, and now `autoCheckin` returns its own message.

## Verification

Evidence (private `HOME`, `DATA_DIR`, `TMPDIR`, `XDG_CACHE_HOME`, no publisher
or provider credentials in the child environment, `--maxWorkers=2`, 295 s
ceiling):

```
cd tests && node node_modules/vitest/vitest.mjs run \
  unit/checkin-settings-schema-2034.test.js \
  unit/review-r-settings-complete.test.js \
  unit/provider-checkin-frozen-4937.test.js --maxWorkers=2
```

Result on the composed head `36e47c68dbd`: 3 files, 48 tests passed.

Root lint on the candidate: `pnpm run lint` passed with 0 errors (365
pre-existing warnings in unrelated files) and the anti-slop gate reported 0
diagnostics across 3761 files.

`npx commitlint --from=11aec893e74 --to=HEAD` exits 0.

A wider local related run over the settings, check-in, MCP and review test
files (311 files, `--maxWorkers=2`) completed on the pre-composition head:
2622 passed, 2 skipped, and one failure in
`tests/unit/review-a-contrib-docs.test.js`, which asks for five top-level
`internal/docs/*.md` files to be indexed in the internal README
(`argon-frozen-contract-2034.md`, `argon-medium-default-2034.md`,
`provider-checkin-backend-2034.md`, `provider-parity-refresh-2026-11-28.md`,
`veo-optional-quota-preflight-2034.md`). All five exist at the base commit
and are unindexed there, so the failure predates this candidate; this change
adds no top-level internal document. The test was not weakened.

Not run to completion locally: the full native gate (full lint, the complete
related selection in 50-file batches at `--maxWorkers=2`, the root and CLI
builds, the docs/registry/agent/catalog checks, and the private commitlint
pass). A local reproduction was started and canceled once it was clear that
the mandatory native gate runs on the committed head as the parent's job; no
duplicate full run is claimed here.

Account-only acceptance was not tested live (waived by Heitor, 2026-11-28): no
real credential, live account, provider call, Docker, deploy, or remote write
was used. The dedicated check-in route controls remain in the pending API
candidate; this change does not claim a public handler pass.
