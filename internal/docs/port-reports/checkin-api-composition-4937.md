# Frozen Check-in API composition

Base: `01c66f89a8425b6d020c292ca5b6eb0328d1d821`.

## Sources and ownership

The requested API hash `2838f8c735bf22457f5eaa4dd875beaa1b9281e` is missing
one character. The matching released local commit is
`2838f8c7353bf22457f5eaa4dd875beaa1b9281e`. Its API route, service, deadline
helper, API fixture, public guide and original internal handoff are imported
byte for byte. The original internal handoff describes its own historical run;
this document records the current composition evidence.

Scoped settings fixture source: `d2f5152e4a73f2f4aa0acc325779021185cc7734`,
imported byte for byte. Only its additive Check-in refusal message is applied to
the existing settings route. The existing passkey mode dispatch stays intact.
No unrelated schema hunks, config rewrite or reservation rewrite are imported.

The base already contains the accepted passkey schema
`ed198c88188000b456b2655d13196812c47b16df` and its verification correction
`556422405e6efe9b3ec587d1298ee0e0a424035f`. It retains `passkeyMode`,
`claudeAutoPing`, `codexAutoPing` and `autoCheckin` as scoped settings.
The integrated config differs from the schema handoff only in its fixture-name
comment. The reservation implementation is byte-identical to the API source.
The existing frozen engine is reused without edits.

## Separate MCP boundary verification

The base includes `70979ccd49147807359db6c55674c8eaff7ba9c6`.
`src/lib/mcp/control/tools.js` imports canonical `SCOPED_SETTING_KEYS` from
`settingsSchema.js` and passes it to `stripSettingKeys` before persistence.
The old literal-list boundary is gone. Its 45-test fixture passes with mixed
and scoped-only patches. No defensive correction is pending in this scope;
this verification is separate from the passkey schema handoff.

## Behavior and evidence

GET reads configuration and reports stopped lifecycle. PATCH validates selections
and persists only `autoCheckin`. POST accepts only explicit probe/claim mode and
uses saved selections. Existing operator auth, same-origin, CLI exception,
body limits, deadlines, cancellation and reservation fences are preserved.
No scheduler/startup wiring, provider calls, credentials, activation or push.

Private evidence: `/srv/work/tmp/checkin-api-evidence-pr765bma`.
`command.json` records the exact focused command, run from `tests/` with
`timeout 300`, `--maxWorkers=2`, an empty inherited environment except PATH/LANG,
private HOME/DATA_DIR/TMPDIR/cache, and umask 077.

`focused.log`: 7 files and 146 tests passed. Selectors:

- `unit/provider-checkin-api-2034.test.js` (46)
- `unit/provider-checkin-reservations-2034.test.js` (12)
- `unit/checkin-settings-schema-2034.test.js` (12)
- `unit/review-r-settings-schema.test.js` (6)
- `unit/provider-checkin-config-4937.test.js` (8)
- `unit/mcp-control-tools.test.js` (45)
- `unit/passkey-auth-api-5393.test.js` (17)

Root, CLI and test dependencies installed with frozen lockfiles, offline and
scripts disabled. Direct source-byte equality checks passed for all imports
and the unchanged reservation store. `git diff --check` passed.
Documentation integrity (`pnpm run check:docs`) passed.
Initial lint attempts failed on missing package files and shared-store Next.js
parser resolution. An offline frozen force reinstall repaired package files.
The final retry uses checkout-local `NODE_PATH`; its commands, exit codes and
output are in private `lint-final.log`. Root ESLint passed with zero errors
and 370 warnings; anti-slop passed with zero diagnostics across 3547 files.
Commitlint could not run because `@commitlint/cli` is not installed in this
checkout (`lint-final.log`, `commitlint.log`). No dependency files changed.
These focused checks are composition evidence, not an independent PR merge gate.
