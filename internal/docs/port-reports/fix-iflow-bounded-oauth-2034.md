# iFlow bounded OAuth response bodies (#2034, #2689)

Base checkout: `749214a626423dc5f0813ffb2ebc6439df5d9472` on branch
`orq/tp47m5/fix-iflow-bounded-oauth-bodies-a1`. `src/lib/oauth/providers.js` blob
before this change: `39ee706bce47b0c06be254206c7303e9e61c3fcf` — the same blob the
producer recorded at its launch HEAD `00c26f3f966225ea3b9a3cd84616c74d30bdd2ba` and at
its candidate.

Source: producer commit `ed0decba0d089a765fbedec3d46b60ed0b5a94cb` ("test: verify
iFlow adverse body contracts"), merged as
`17ef18db5b4ecb4789354c3f50d1426973dd444c`; producer report
`internal/docs/port-reports/verify-iflow-adverse-body-contracts.md`.

No upstream logic was ported and no external source was introduced. The bounded-read
shape follows the OAuth convention already in this repository: `readBoundedResponseText`
from `open-sse/utils/error.js`, applied with the same values the Antigravity OAuth
reads in the same module use (`readAntigravityOAuthJson`: 1 MiB, 30 s,
`throwOnTimeout: true`). No policy was imported from another provider, and no
provider's response contract was changed.

## Root cause

`src/lib/oauth/providers.js` gave the iFlow provider two unbounded reads:

- `exchangeToken` and `postExchange` called `response.json()` on the successful
  (HTTP 2xx) token body and user-info profile body. `Response.json()` buffers the
  whole body with no byte cap and no deadline, so a 2 MiB upstream body was accepted
  and parsed, and a stalled body held the sign-in open indefinitely.
- Neither callback accepted the caller's `AbortSignal`. `exchangeTokens` passes the
  signal to `exchangeToken` only for `antigravity`, `codex` and `gemini-cli`, and to
  `postExchange` for every provider. iFlow's `exchangeToken` took seven parameters and
  its `postExchange` took two, so the signal was dropped: the `request.signal` that
  `POST /api/oauth/[provider]/[action]` passes through `completeAuthorization` →
  `exchangeAndSaveAuthorizationCode` → `exchangeTokens` never reached the iFlow
  fetches, and an abandoned sign-in could not cancel an in-flight exchange.
- The `JSON.parse` error was raised verbatim, so upstream body text could reach the
  caller through the parser's error snippet.

## Correction

1. `readIFlowOAuthJson(response, request, callerSignal, stage)` reads both successful
   bodies through `readBoundedResponseText` with `maxBytes: 1 MiB`, `timeoutMs: 30_000`
   and `throwOnTimeout: true` — the Antigravity OAuth bounds. The reader disposes the
   stream when the body exceeds the cap, when the read deadline fires, and when the
   caller aborts.
2. `iflowOAuthRequestSignal(signal)` gives each iFlow request its own 45 s deadline
   composed with the caller's signal. `dispose()` clears the timer and the abort
   listener on every exit path, so a finished exchange leaves no pending timer.
3. Fixed messages replace raw upstream and parser text. `stage` is `token exchange` or
   `user info`:

   | condition | message |
   | --- | --- |
   | rejected body (unchanged) | `iFlow token exchange failed` / `iFlow user info request failed` |
   | oversized or empty successful body | `iFlow <stage> response was empty or exceeded the size limit` |
   | stalled body | `iFlow <stage> response timed out` |
   | unreadable body | `iFlow <stage> response could not be read` |
   | request deadline | `iFlow token exchange timed out` / `iFlow user info request timed out` |
   | malformed JSON | `Invalid JSON in iFlow <stage> response` |
   | successful non-object JSON | `Invalid iFlow <stage> response` |

   The retained `Empty API key returned from iFlow` and
   `Missing account email/phone in user info` checks are unchanged.
4. Cancellation: `throwIfOAuthCancelled(signal)` runs before each request, and a caller
   abort during the fetch or the read raises `OAuthCancelledError` (`OAUTH_CANCELLED`,
   HTTP 499 at the public handler) instead of a provider failure. Nothing is saved.
5. Dispatcher: `iflow` joins `antigravity`, `codex` and `gemini-cli` in the list that
   receives the trailing `signal` argument. No other provider's callback signature
   changed, and the `postExchange` trailing-argument convention was reused as is.
6. Unchanged: the selected proxy (`proxyOptions`), the Basic client authentication, the
   `application/x-www-form-urlencoded` request form, `mapTokens`, the user-info
   validation, and iFlow's lack of PKCE parameters. No new limit, setting or UI was
   added, and no shared retry path was redesigned.

## Regression suite

`tests/translator/bugs-iflow-adverse-body-2034.test.js` — the producer's two
`it.fails.each` rows became ordinary `it.each` rows. Both case bodies and their
assertions are unchanged. 2 tests:

- `iFlow adverse successful bodies > bounds and disposes an oversized token body`
- `iFlow adverse successful bodies > bounds and disposes an oversized profile body`

`tests/unit/iflow-bounded-oauth-2034.test.js` (new) — 13 tests in two blocks. Every
assertion goes through the exported `exchangeTokens` dispatcher or the real
`POST /api/oauth/iflow/exchange` route; no test calls the new helper directly.

`iFlow bounded OAuth reads` (10):

- stops a stalled token body at the read deadline and disposes the stream
- stops a stalled profile body at the read deadline and disposes the stream
- cancels an in-flight token exchange and disposes the stream
- cancels an in-flight profile exchange and disposes the stream
- reports malformed token JSON without leaking the upstream body
- reports malformed profile JSON without leaking the upstream body
- rejects a successful body that is not a JSON object
- does not request the profile after a rejected token exchange
- releases the request deadline after a successful exchange
- releases the request deadline after a failed exchange

`iFlow bounded OAuth public handler` (3):

- stores nothing and skips the profile when the token exchange is rejected
- stores nothing when the caller aborts the exchange during the profile read
- stores nothing when the profile body is malformed

The malformed-body marker is `sk-2034`, short enough to survive V8's JSON parse error
snippet, so the assertion fails whenever raw parser text reaches the caller or the
502 body.

## Red and green evidence

- **Red, base tree.** The producer's run: 5 files, 31 passed and 2 expected failures
  (33 tests). The two expected failures were the oversized token and profile bodies:
  they resolved successfully instead of rejecting, and the disposal assertion was
  never reached.
- **Red, this fix removed.** With `src/lib/oauth/providers.js` reverted to blob
  `39ee706bce47b0c06be254206c7303e9e61c3fcf` and the new suite plus the producer rows
  run: 2 files, 11 failed and 4 passed (15 tests). The 11 failures were:

  - both producer rows, `bounds and disposes an oversized token body` and
    `... oversized profile body`;
  - `stops a stalled token body at the read deadline and disposes the stream` and its
    profile twin — no deadline existed, so both hung until the test timeout;
  - `cancels an in-flight token exchange and disposes the stream` and its profile
    twin — the caller signal was dropped, so neither cancellation was honoured;
  - `reports malformed token JSON without leaking the upstream body` and its profile
    twin — the raw parser snippet reached the caller;
  - `rejects a successful body that is not a JSON object`;
  - `stores nothing when the caller aborts the exchange during the profile read`;
  - `stores nothing when the profile body is malformed`.

  The leak is directly visible in that run: the handler's 502 body was
  `Unexpected token 's', "sk-2034 oops" is not valid JSON`.

  The 4 passes in that run were `does not request the profile after a rejected token
  exchange`, `stores nothing and skips the profile when the token exchange is
  rejected` and the two `releases the request deadline after a ... exchange` cases.
  The first two are old behaviour that the correction had to preserve. The two
  deadline cases only bind once a deadline exists: they pass on the base tree
  because it had no timer to leak, and they guard the correction from regressing.
- **Green, fix applied.** 6 files, 46 passed (46 tests): 19 in
  `unit/provider-signin-iflow-parity.test.js`, 5 in `unit/iflow-signin-parity.test.js`,
  3 in `unit/iflow-parity-pass.test.js`, 4 in `unit/iflow-adverse-body-2034.test.js`,
  13 in `unit/iflow-bounded-oauth-2034.test.js` and 2 in
  `translator/bugs-iflow-adverse-body-2034.test.js`.

The four protected suites are unchanged: blobs
`2cee69ab55888c3d2a32c0efa86adcdf2ceec9d1` (`unit/provider-signin-iflow-parity.test.js`),
`65db85117223bd837591271c93430e921b466e0d` (`unit/iflow-adverse-body-2034.test.js`),
`6d19fed2ed8a2d8f70c10db1117f8ccc25220a04` (`unit/iflow-signin-parity.test.js`) and
`88f307b7f37bd63a3d5e845b1a00804683edae72` (`unit/iflow-parity-pass.test.js`) at the
base checkout and after this change.

## Related parity registration

`src/lib/oauth/providerParity/iflow/registration.json` lists, under `productionGaps`,
that `iflow.exchangeToken` and `iflow.postExchange` embed the upstream response body in
their error messages, which `POST /api/oauth/iflow/exchange` returns as a 502 body.
This correction closes that entry: a rejected body, an oversized body, an empty body, a
stalled body, a malformed body and a successful non-object body all report fixed
messages, and neither the upstream text nor the JSON parser text reaches the 502 body.
The registration file was left unchanged here because it is a shared tracking artifact
that other work on this branch also edits; retiring the entry is the owner's call.

## Validation

Private root `/var/tmp/iflow2034fix.<random>` held `HOME`, `DATA_DIR`, `TMPDIR`,
`XDG_CACHE_HOME` and an explicit pnpm store. Root and `tests/` dependencies were
installed there with `pnpm install --frozen-lockfile --ignore-scripts --store-dir
<private store>`. Node 24.22.3, pnpm 12.18.0, 300-second ceiling per command, two test
workers, run from `tests/`:

```sh
env -i PATH="$PATH" HOME="$p/home" DATA_DIR="$p/data" TMPDIR="$p/tmp" \
  XDG_CACHE_HOME="$p/cache" CI=1 NODE_ENV=test timeout 300 \
  node node_modules/vitest/vitest.mjs run \
  unit/provider-signin-iflow-parity.test.js unit/iflow-signin-parity.test.js \
  unit/iflow-parity-pass.test.js unit/iflow-adverse-body-2034.test.js \
  unit/iflow-bounded-oauth-2034.test.js translator/bugs-iflow-adverse-body-2034.test.js \
  --maxWorkers=2
```

- `node node_modules/eslint/bin/eslint.js src/lib/oauth/providers.js --max-warnings=0`:
  0 findings.
- `node node_modules/oxlint/dist/cli.js -c .oxlintrc.json --quiet -f json
  src/lib/oauth/providers.js`: 0 diagnostics. `.oxlintrc.json` excludes `tests/**` and
  `**/*.test.js` from that gate, so the new test file is outside it.

## Mock limits

- The upstream is a synthetic `fetch` stub. Bodies are closed `Response.json()`
  objects, a `Response` carrying a `ReadableStream` that never produces a chunk, or a
  malformed body. No live iFlow endpoint, credential, token or browser is used.
- The stalled-read cases drive `vi.useFakeTimers()` and advance the clock in 1 s steps
  until the promise settles, so the 30 s read deadline is reached without real waiting.
  The abort cases use a real clock and synchronise on the bounded reader taking the
  stream, so the cancellation lands while the read is genuinely pending.
- The public-handler block runs the real route module against a temporary `DATA_DIR`
  database. The native `better-sqlite3` binding is unavailable in this private install
  (`--ignore-scripts`), so the database used the node:sqlite fallback; only rows for
  provider `iflow` are inspected.
- No claim is made about upstream iFlow behaviour or provider acceptance, about the
  OAuth refresh path (`open-sse/services/tokenRefresh/providers.js`, unchanged), or
  about the CLI sign-in service (`src/lib/oauth/services/iflow.js`, unchanged and
  still unloadable). No full inventory, `test:ci`, browser, e2e or Docker check was
  run.
