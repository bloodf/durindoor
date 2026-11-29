# Optional Veo session quota preflight (#2034)

Refs #2034. Base: `cbf29a71a74` (integration head at the time of this change).

`src/sse/handlers/video.js` selects both the initial optional saved session and
every safe pre-submit reselection through
`getProviderCredentialsWithQuotaPreflight`. Both calls pass `noAuthPath: true`,
the API key identity, any `x-connection-id` pin (`preferredConnectionId` and
`strictConnectionId`), the tried-row exclusions (`null` on the first pick) and
the caller's `Request.signal`. The plain and no-auth selector imports are gone.
Only the selector's genuine `noauth` sentinel becomes empty anonymous
credentials. A bound row that is denied, excluded or unavailable never becomes
anonymous. An `AbortError` raised during selection or its quota refresh answers
HTTP 499 before anything is dispatched, cooled or charged. The account/proxy
dispatch snapshot and the accepted/ambiguous-submit no-replay boundary are
unchanged. Auth helpers and the quota wrapper contract are unchanged.

## Recovery mapping

This change rebuilds two earlier attempts on the current base:

| Piece | Source | Treatment |
| --- | --- | --- |
| `video.js` selection and abort 499 catch | `b7885b0958d7` | applied unchanged |
| `tests/unit/veo-optional-session-quota-preflight-2034.test.js` | `b7885b0958d7:tests/unit/veo-video-quota-preflight-2034.test.js` | renamed only; blob `99dce99ad435` in both places |
| `tests/unit/register-native-03.test.js` Veo fixture migration | `a655ee9ce9ad` | applied unchanged |
| `tests/unit/media-direct-video-usage.test.js` expectation migration | `a655ee9ce9ad` | applied unchanged |
| `tests/unit/veo-optional-quota-preflight-2034.test.js` | `a655ee9ce9ad` | added as extra coverage; abort expectation changed from 500 to 499 (one line) |

`a655ee9ce9ad` dropped the six-case suite and the 499 abort guard. Both are
restored here. Its own suite is extra coverage, not a replacement.

## Tests and limits

Both route suites use the public video route, real pairing/import into SQLite,
a stored API key, two saved accounts behind strict proxies, and the real
selector and quota wrapper. The recording spies pass calls through to the real
code. What is faked: the operator check, the upstream network, a minimal quota
config for `veoaifree-web` and the refresh observation, which is persisted
through the real repository.

The six original cases cover these behaviors:

- A fresh denial on A at first selection never dispatches A, and B serves.
- A proven pre-submit refusal on A reselects B through the wrapper.
- A fresh denial on the reselected row ends the request with A's refusal, never B or anonymous.
- Pinned and key-scoped requests stay on their row.
- A caller abort during refresh gets 499 with no dispatch, cooling or receipt.
- With no saved row, the request runs anonymously with no refresh.

The extra suite asserts the same scope, signal, proxy and single-receipt
guarantees through other fixtures. It also covers the missing and inactive
bound-session boundaries.

Limits:

- The quota observations are synthetic, not a live vendor quota API.
- `veoaifree-web` ships no quota config, so in production an unsupported refresh stays fail-open and only persisted fresh blockers skip a row.
- No billable inference or network probe was added.
- No production credentials or live provider were used.

## Fixture migrations

The shared four-argument mock in `register-native-03.test.js`
(`getProviderCredentialsWithQuotaPreflight: (...args) => m.credentials(...args)`)
is untouched. Only the final Veo `describe` block (line 511 onward) changed.
It has six hunks. Its fixtures move from `m.noAuth` to `m.credentials`, and the
pin fixture reads options from the fourth argument. An `afterEach` now checks
every Veo selection tuple exactly: `null` initial exclusions, `apiKeyId`,
`noAuthPath: true`, `Request.signal` identity and both pin fields when present.
It also checks that `m.noAuth` is never called. The file still has 108 cases,
and its `it(` count is 21 in both versions. No response, isolation, usage,
receipt, cancellation, malformed-input or no-replay assertion was removed.
`media-direct-video-usage.test.js:91` adds `noAuthPath: true`,
`signal: req.signal` and a strict signal-identity check, and keeps
`apiKeyId: "caller-id"`.

## Evidence

All commands ran under `env -i` with a private HOME, DATA_DIR, TMPDIR and cache
under `/var/tmp`, a 300-second ceiling, `--pool=forks --maxWorkers=2` and
explicit existing test files (each checked with `test -f`). Dependencies were
installed with `--frozen-lockfile` into a private `--store-dir`. The selectors
were the two route suites, `quota-preflight-route-coverage`,
`veo-video-safe-account-fallback-2034`, `veo-account-bound-availability-2034`,
`cookie-flow-veoaifree-web-2034`, `register-native-03`,
`media-direct-video-usage` and `native-veoaifree-web-video`, which make 9 files
and 185 tests.

| Run | Files | Tests |
| --- | --- | --- |
| Base `video.js`, all selectors | 3 failed, 6 passed | 14 failed, 171 passed |
| Fixed `video.js`, base Veo fixtures (register-native-03 and media-direct only) | 2 failed | 7 failed, 109 passed |
| Fixed `video.js`, migrated fixtures, all selectors (first run) | 1 failed, 8 passed | 3 failed, 182 passed |
| Same, two reruns | 9 passed | 185 passed |

In the base run, the 14 failures are the protected `video.js` guard in
`quota-preflight-route-coverage`, the six original cases and the seven extra
cases. The protected guard failed with "video.js must not call the plain
getProviderCredentials".

The three failures in the first fixed run were Leonardo image-edit cases in
`register-native-03`. They timed out on a one-second `vi.waitFor` while the
host load average was 15.6. They are outside the Veo block and `video.js`, and
they passed on both reruns.

Scoped ESLint on the five changed test and source files and `git diff --check`
passed. The protected policy, fallback, availability and cookie-flow suites,
the auth/media/keyless services, configs, `.github`, `open-sse`, `extensions`,
`docs` and `tests/__baseline__` all match the base. No baseline entries were
added. Commitlint is not in the installed graph, so it was not run. No full
inventory, browser/e2e, Docker, live provider, push or merge was run.
