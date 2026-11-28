# Register auth batch 3 (#2034)

Prepared base: `a93e46b2135714b1030ad8f9b51b7db272452696`. No
`register-auth-03/gate-*.json` candidate existed, so this attempt starts
from that base. Profile manifests under `src/lib/oauth/providerParity/`
stay staged. Production code imports them. Registration JSON status is
unchanged.

Pinned sources: OmniRoute `b15b2ee6ac0f57af254be4a3cc60ba8a6cc9a523` (MIT),
CLIProxyAPI `dbe641f286a489ecb39e3c041c554371e6add864` (MIT). EasyCLIProxyAPI
`29567ead8164a00724dfdc2087f02a23895636ee` has no independent Kimi or xAI
wire contract.

Account-only live acceptance for MiniMax Code is an owner waiver (Heitor,
2026-11-28). It was not tested live. This batch does not claim it passed.

## What this batch wires

- **Cursor.** Access-token import still creates a row with `refreshToken: null`
  and does not replace an existing connection. An explicit refresh token may
  update the matching Cursor OAuth account and keeps that row's proxy metadata.
  The import GET response includes the refresh field and the notice that
  renewal may sign the source IDE out. The generic local reader returns
  access token, machine id and email only, so an encrypted or keychain
  fixture does not echo `cursorAuth/refreshToken`. Auto-detect reads that
  exact key with `readCursorRefreshTokenFromDb` after the generic read, and
  the sqlite3 CLI fallback still queries it. A refresh token is returned
  only when that read succeeds. The existing Deep Control login is
  unchanged.
- **Kimi Code and Kimi AI.** Device sign-in sends DurinDoor identity headers
  from the web-safe header table plus the server-side device facts. The first
  resolved device id is stored on the connection and reused after the refresh
  token rotates. `deviceId` is an allowlisted refresh metadata field in
  `src/shared/services/providerCredentials.js`. Platform key, Coding key,
  Kimi Web and Kimchi are not on this path. A posted device id must already
  be normalized. `readKimiCliDeviceId` reads only a caller-supplied directory.
- **xAI.** Dashboard discovery uses `discoverXaiWebEndpoints`. A failed
  lookup is not cached. Token exchange uses `exchangeXaiWebCode` and keeps
  the OAuth error code. The CLI exchange reason pinned by
  `oauth-callback-cleanup` is unchanged. xAI stays off the CLI device menu.
  Loopback remains port 56121.
- **Grok CLI.** Device code remains the provider flow type. Browser PKCE uses
  loopback port 56122 only when the sign-in mode is browser. `buildAuthUrl`
  stays unset. `generateAuthData` calls `discoverXaiWebEndpoints` for that
  mode and passes the authorize URL into `buildGrokBrowserAuthUrl`. A failed
  lookup is not cached and falls back to `https://auth.x.ai/oauth2/authorize`.
  Import accepts one selected `auth.json` account. Device request and poll errors do not
  return upstream bodies. The CLI poll loop is local CJS: this package is not
  `"type": "module"`, so the CLI cannot load the ESM helper. The loop uses
  the same floors (immediate poll, 5 second minimum, `slow_down` adds 5
  seconds, deadline is the earlier of expiry and 30 minutes). The server
  binder `pollGrokCliDeviceAuthorization` remains for in-process callers.
  The dashboard `/poll` route is still one request.
- **MiniMax Code.** `authorize`, `exchange` and `import-token` return 400
  `MiniMax Code supports device sign-in only.` Device code and poll stay on
  the shared flow. Dispatch stays opt-in. `~/.minimax` is not read.

iFlow bounded-body handling and the six iFlow suites were not edited.
Cookie-capture repairs were not redone. Azure deployment-pool UI was not
edited. Storybook inventory and the generated registry index were not
regenerated: no inventoried story source and no registry export list changed.

## User steps

| Provider | Steps |
| --- | --- |
| Cursor | Connect Cursor IDE. Auto-detect fills the form. Leave refresh empty to add a new access-token row. Paste `cursorAuth/refreshToken` only to renew, after reading the IDE sign-out notice. **Sign in with Cursor** is the existing Deep Control login. |
| Kimi Code (`kmc`) | The catalog hides the card. Use the CLI device menu or `/dashboard/providers/kimi-coding`. Approve the user code. Optional `deviceId` is copied from the Kimi CLI `device_id` file by the caller. |
| Kimi AI (`kimi.ai`) | Connect **Kimi Coding (International)** or the CLI device menu. Same device rules on `auth.kimi.ai`. |
| xAI | Dashboard **Connect Grok Build OAuth**. Browser callback is `127.0.0.1:56121`. An API key is a separate row. |
| Grok CLI (`grok` in the CLI, catalog alias `gb`) | One dialog: device code, browser on port 56122, or paste `auth.json`, list accounts, and import one. |
| MiniMax Code (`mmcode`) | Device code only. Pick Global or China. Then opt in to session dispatch on that connection. |

## Request gaps that stay gaps

Kimi Coding effort-suffix splitting, Responses compaction, thinking-signature
validation, scoped thinking replay, and the Kimi Web refresh contract are not
claimed as done. See `internal/docs/port-reports/provider-signin-kimi-parity.md`.

## Obsolete-contract test updates

The first gate counted removed assertion lines as weakened tests, including
lines that had been replaced. Those original lines are restored. New checks
sit beside them. The scenarios stay.

| File | Change |
| --- | --- |
| `tests/unit/register-auth-02-parity.test.js` | The exact `DEVICE_CODE_PROVIDERS` trio line is still required. A member check for `github`, `qwen` and `kiro` is added beside it. |
| `tests/unit/cursor-signin-parity.test.js` | The local-store equality is unchanged. An extra check requires `refreshToken` to be absent. |
| `tests/unit/port-5238-cursor-import-fuzzy-keys.test.js` | The two field equalities are unchanged. The exact refresh key is asserted through `readCursorRefreshTokenFromDb`. |
| `tests/unit/provider-signin-cursor-parity.test.js` | Encrypted and keychain equalities are unchanged, so the generic reader does not echo the refresh secret. The keychain fixture is also read with the dedicated refresh reader. The staged block still expects `staged-unregistered` and checks that the import route calls `cursorImportConnectionValues` and shows the sign-out notice. |
| `tests/unit/provider-signin-kimi-parity.test.js` | Staged helper cases stay. The block also requires `resolveKimiDeviceId` in refresh and `assignKimiCodingIdentity` in the default executor. |
| `tests/unit/provider-signin-xai-grok-cli-parity.test.js` | Registration status stays `staged`. `buildAuthUrl` stays unset. `supportsBrowserPkce` and `exchangeToken` are present, and `flowType` stays `device_code`. Upstream body text must be absent from exchange and poll failures. |
| `tests/unit/provider-signin-minimax-code-parity.test.js` | The staged helper still throws `device sign-in only` for authorize, exchange and import-token. The shared route returns 400 for those actions. Device actions are not rejected by the guard. The protocol suite is unchanged. |

## CLI reachability

`cli/src/cli/menus/providers.js` keeps
`DEVICE_CODE_PROVIDERS = ["github", "qwen", "kiro"]`. Batch 3 ids
`kimi-coding` (`kmc`), `kimi-ai` (`kimi.ai`), `grok-cli` (`grok`) and
`minimax-code` (`mmcode`) are on `REGISTER_AUTH_03_DEVICE_PROVIDERS`.
`handleAddConnection` dispatches with `ALL_DEVICE_CODE_PROVIDERS`. `gc`
stays Gemini CLI. `xai` and `cursor` are not on that menu. The API-key
entries `kimi` and `minimax` are unchanged.

## Gate retry

The isolated evidence run failed one test:
`generateAuthData("grok-cli", GROK_BROWSER_REDIRECT_URI, { signInMode: "browser" })`
threw `TypeError: Invalid URL` inside `buildGrokBrowserAuthUrl` because
`GROK_CLI_CONFIG` has no `authorizeUrl`. The same run passed the other 121
tests. The gate also flagged six suites for removed assertion lines.

The browser branch now supplies the authorize URL from
`discoverXaiWebEndpoints` before calling the helper. The failing stub
returns HTTP 400, so discovery uses the static xAI authorize URL and does
not cache it. Device-mode `generateAuthData` still returns `authUrl: null`
and does not discover. `grok.buildAuthUrl` stays undefined.

## Local evidence

Not re-run. This checkout has no `node_modules` and no `tests/node_modules`.
Sibling worktree installs that were present at the start of the check were
gone on the next look, and the remaining `durindoor-auth` install does not
match this lockfile. Those graphs are read-only, so they were not relinked,
repaired or used. No package install was started. The exact vitest command
failed before collecting tests because
`tests/node_modules/vitest/vitest.mjs` is absent.

`node --check` passed for the edited provider, Cursor store, auto-import
route, CLI menu and the touched unit files. `git diff --check` was clean.
The six flagged suites have no deleted lines against the prepared base.
Eslint, anti-slop and the five-file vitest command were not re-run here.
They remain for the isolated gate, which can install into its own store.

The evidence command, unchanged, is:

```sh
orq_ev_private=$(mktemp -d /var/tmp/auth-unit-evidence.XXXXXXXX) || exit 1
mkdir -p "$orq_ev_private/home" "$orq_ev_private/data" "$orq_ev_private/tmp" "$orq_ev_private/cache"
trap 'rm -rf -- "$orq_ev_private"' EXIT
env -i PATH="$PATH" LANG=C.UTF-8 CI=true HOME="$orq_ev_private/home" DATA_DIR="$orq_ev_private/data" TMPDIR="$orq_ev_private/tmp" XDG_CACHE_HOME="$orq_ev_private/cache" npm_config_cache="$orq_ev_private/cache" timeout -k 5s 295s sh -c 'cd tests && for orq_required_test in unit/register-auth-03-parity.test.js unit/provider-signin-cursor-parity.test.js unit/provider-signin-kimi-parity.test.js unit/provider-signin-xai-grok-cli-parity.test.js unit/provider-signin-minimax-code-parity.test.js; do test -f "$orq_required_test" || exit 1; done && node node_modules/vitest/vitest.mjs run unit/register-auth-03-parity.test.js unit/provider-signin-cursor-parity.test.js unit/provider-signin-kimi-parity.test.js unit/provider-signin-xai-grok-cli-parity.test.js unit/provider-signin-minimax-code-parity.test.js --maxWorkers=2'
```

## Gate-2 retry: explicit Grok browser metadata

Restored candidate `03cb0249a35c2c5452d8bb451090f3b5f9d93035` and its
parent implementation from the explicit local repository recorded in
`register-auth-03/gate-2.json`. That gate recorded five passing files and
123 passing tests, then failed the conditional empty-object spread rule.
The public OAuth route now copies object metadata in an explicit branch
and sets `signInMode` afterwards, preserving caller metadata and avoiding
mutation of the input object. No test scenarios were removed.

This retry passed route syntax and `git diff --check`. Direct ESLint,
anti-slop bundle/check, and the exact five-file Vitest command were attempted
with umask 077, private /var/tmp paths and env -i. They could not run because
this checkout lacks ESLint, esbuild, oxlint and Vitest dependencies. No
install or borrowed dependency repair was attempted. Logs are retained at
`/var/tmp/auth-unit-evidence.eWaxNsDd`. Current-head lint and focused tests
remain required in the isolated gate; the prior passing result is not a
claim that this retry passed. Live account acceptance remains owner-waived,
not tested live.

## Gate-3 targeted legacy Kimi assertion repair

Carried all three commits through exact prior candidate
`2894e450d00aa6c3120567699236b6c5d94019eb`, identified by
`register-auth-03/gate-3.json`, onto the prepared integration base. All
candidate implementation and test scenarios remain present.

The old `kimi-signin-parity.test.js` legacy refresh assertion predated
`open-sse/services/tokenRefresh/providers.js:refreshKimiToken` persisting
the first resolved device ID. That server-side implementation resolves the
ID before token rotation and returns `providerSpecificData.deviceId` only
when the credential lacks a stored ID. Updated only that legacy expected
metadata to the exact nonempty `x-msh-device-id` captured in its existing
token mock; all three token fields, configured client ID assertions and
empty-step assertion remain. The existing batch-3 first-refresh-to-stored-ID
rotation proof now also checks all first-response token fields and an
unchanged nonempty outbound client ID. No extra endpoint calls were added.
The staged provider-signin Kimi suite and protected parity modules were
not edited by this repair.

The six-file evidence command included `unit/kimi-signin-parity.test.js`
first, then all five required batch-3 files, checked each file exists and
used `--maxWorkers=2`. It failed before collection because Vitest is absent.
Direct root ESLint, anti-slop bundle generation and anti-slop checking also
failed to start because ESLint, esbuild and oxlint are absent. These are
not passing checks. Each attempt used umask 077, unique private /var/tmp
HOME/data/tmp/cache paths, env -i and a 295-second timeout. No dependencies
were installed or borrowed graphs modified. Raw logs are retained at
`/var/tmp/auth-unit-evidence.DXS2t7vL`. Isolated gate execution remains
required; broader related checks were not run after the blocked focused
attempt. Live account access remains owner-waived, not tested live.

## Qualified dependency composition retry

Restored the complete prior candidate chain through
`7d28344ea45a374109428e728cdf5557c77891cd`, carrying its implementation,
all auth scenarios, first-refresh/stored-device rotation proof, and strict
legacy Kimi token assertions. The Kimi migration retains exact accessToken,
refreshToken and expiresIn equality separately from exact persisted metadata
matching the captured outbound nonempty device header. Configured client ID
and exhausted mock-step assertions remain intact.

NoTrack's 24-case answers-once matrix already arrives from the qualified
shared dependency with exactly one selected-connection error/unknown-cost
receipt, null raw API key, and all original protocol controls. The former
zero-row expectation is obsolete under dispatched-uncertainty accounting;
no cookie runtime edits or shared-test authoring were performed here.
Before evidence, exact HEAD blob assertions passed for:

- NoTrack: `0f0043cbc06a698872bc01b71b7b687cef25b21d`
- Blackbox: `d3431b198ebce43b37d8764bc14b75c160b43b5c`

The file-existence-guarded evidence command put the actual NoTrack file
first, the legacy Kimi file second, then all five required auth suites,
with two workers. It failed before collection because Vitest is absent.
Direct root ESLint, anti-slop bundle generation and anti-slop checking also
failed to start because ESLint, esbuild and oxlint are absent. All four
commands used umask 077, private HOME/DATA_DIR/TMPDIR/cache under
`/var/tmp/auth-unit-evidence.IJfgWDsk`, env -i and 295-second ceilings;
raw logs remain there. No install, borrowed graph repair, broad suite or
live account test ran. `git diff --check` passed. Isolated gate focused and
related checks, lint and independent review remain required; no passing or
READY claim is made. Owner live-account waiver remains a waiver, not a pass.


## Current qualified integration composition (2026-11-28)

Restored the COMPLETE original candidate delta from `f3a10f2b4b0` through
`384f9723b71952ec975ce1bdd320f7bceeeb2e0a` onto integration base
`d44e0801968`. All 34 candidate files matched the prior candidate bytes
before this report addition. No auth scenarios or selectors were removed.
The qualified NoTrack and Blackbox blobs listed above remain unchanged;
`open-sse/services/providerCheckin/controller.js` also remains exactly
`170a74cf8f2b782e6e49897585688104aad00d8e`. HEAD and working-tree blob
assertions passed before any evidence attempts. Three-way composition
preserved unrelated integration changes, including OpenCode Go, Cloudflare,
Argon/PDF/model metadata and the bounded iFlow foundation.

The original gate-3 receipt records 222 passing tests in seven files on
`384f9723b71952ec975ce1bdd320f7bceeeb2e0a`. Its broader checks and retry
failed after approximately 1214 and 1188 seconds. Their warning-heavy tails
do not expose the first failure, and the original private logs were removed.
The cause remains UNKNOWN. That receipt is historical evidence, not a pass
for this repaired head. No broader local run was duplicated; the improved
native gate must expose and resolve any remaining failure.

Current local attempts used umask 077, env -i, unique private HOME, DATA_DIR,
TMPDIR and caches, 295-second timeouts and at most two test workers. All
seven test files passed existence guards, with NoTrack first and legacy
Kimi second before the five required suites. Focused execution failed before
collection because Vitest is absent. Direct root ESLint, anti-slop bundle
build and anti-slop checking also failed to start because ESLint, esbuild
and oxlint are absent. Logs remain at
`/var/tmp/auth-unit-evidence.ECDcoFZj`. No dependencies were installed or
borrowed graphs repaired; no machine settings changed. Both staged and
working-tree whitespace checks passed. Scoped gate checks and independent
review remain outstanding. Account access is owner-waived, not tested live;
no READY or live PASS claim is made.


## Gate rejection repair: Cursor demo route coverage

The subsequent gate-1 receipt for `c3a7f7362d346ef31b164c5bf259f1cccb5817a9`
records 222 passing focused tests across seven files. Its first broader
failure tail remains warning-only; its retry finally identifies
`unit/website-demo-contract.test.js:58`: missing Cursor login start/poll
mock routes. This is the demonstrated failure; the Node module-type warnings
are not evidence for changing package module type. No earlier receipt is
rewritten as passing and other unseen failures remain possible.

Added the Cursor session-shaped start/poll/cancel adapters to the website's
existing synthetic OAuth mock. Login stays on the demo origin, polling reuses
the existing device-flow completion, repeated completion reuses the same
connection, and cancel/expiry invalidate the session. Production provider
routes, cookie behavior and authentication guards are unchanged. The website
contract test keeps its original complete route-coverage assertion and adds
session tests for two accounts, once-only completion, cancellation, expiry,
unknown sessions and sanitized results; no unsupported-route exception was
added. This small demo-handler repair addresses the concrete gate failure
outside the original provider-file list rather than hiding the missing routes.

The legacy Kimi refresh case now additionally asserts exact equality for the
ENTIRE returned object, including the three original token fields and exact
persisted device metadata. Its separate exact three-token equality, captured
nonempty outbound device-id equality, configured-client assertions and empty
mock-step assertion remain intact. The removed old zero-metadata expectation
is a source-backed obsolete contract: refreshKimiToken deliberately persists
the first derived device id before token rotation. Reinstating that expectation
would reject the required identity persistence; this is not removal of a token
or protocol assertion. The existing first-refresh/rotation proof is retained.

Current-head validation attempts retained at
`/var/tmp/auth-unit-evidence.tRjlDE9V` used umask 077, env -i, private run paths,
295-second ceilings and two workers maximum. Qualified HEAD and working-tree
NoTrack/Blackbox/controller blob assertions passed first. Eight explicit test
files passed existence guards: NoTrack, legacy Kimi, the five auth suites,
and the website demo contract. Vitest failed before collection because its
module is absent. Direct root ESLint and both anti-slop commands also could
not start because their dependencies are absent. Node syntax checking of the
new demo handler passed. No installs, borrowed-graph mutations or broader
local tests ran. Isolated gate focused/related validation and independent
review remain required. Live account acceptance remains owner-waived, not
live-tested.
