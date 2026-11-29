# iFlow bounded refresh transport — module only (#2034)

Stage: **module only**. The bounded transport exists and is tested, but nothing is wired: the
full gap is **not** closed and the public refresh path is unchanged.

**Files.** `open-sse/services/tokenRefresh/iflowBounded.js` —
`refreshIflowTokenBounded(refreshToken, log, proxyOptions = null)`;
`tests/unit/iflow-refresh-implementation-2034.test.js` — 16 focused rows. No existing file was
modified: `providers.js`, `dedup.js` and the producer's `bugs-iflow-refresh-body-2034.test.js`
(`it.fails` row) are untouched. The shared refresh module would cycle here, so every dependency is
imported from its owner (`dedupRefresh`, `proxyAwareFetch`, `PROVIDERS` / `OAUTH_ENDPOINTS`,
`readBoundedResponseText`); `providers.js` is never imported.

**Preserved.** Basic client authentication (`base64(clientId:clientSecret)`), the documented form
(`grant_type=refresh_token`, `refresh_token`, `client_id`, `client_secret`), the selected proxy
contract (`proxyOptions` reaches `proxyAwareFetch` unchanged, so a strict route without a usable
proxy still rejects with `Proxy required but unavailable` and makes no request), the `null` result
for a rejected upstream, the `{ accessToken, refreshToken, expiresIn }` mapping with the
rotated-refresh fallback, and the real `dedupRefresh` with the real proxy-route fingerprint (one
route shares one upstream request, two routes share no result; the label stays `iflow`).

**Added.** The successful body is read through `readBoundedResponseText` with a 1 MiB cap and a
30 s read deadline; the reader disposes the stream when the cap is exceeded, when the read
stalls and when the request is aborted. The request runs under a finite 45 s deadline that aborts
the fetch and the body read; the timer and the stream are released on every exit path. An
oversized, stalled, malformed, non-object or access-token-less body yields no credentials
(`null`). HTTP, parser and log failures are fixed strings: no upstream body text and no JSON
parser text reaches the caller or the log; a rejected body is disposed without being read. One
attempt per call: no retry loop, no change to the global dedup, no caller signal ABI change.

**Tests.** The new file drives the real helper, the real `dedupRefresh` and the real
`proxyAwareFetch` with the network seam mocked: Basic/form binding, rotation fallback, rejected
upstream, strict proxy, same-route dedup sharing, cross-route isolation, oversized body, stalled
body, request-deadline abort and cancellation, malformed body and secret prefixes, non-object
body, missing access token, null failure then a successful retry, deadline release.

**Red evidence.** With the bounded read replaced by the public path's `await response.json()`, 4 of
the 16 rows fail: the oversized body, the stalled body, the cancelled read and the malformed-body
log check. The other 12 rows pass unchanged — they cover behaviour the public path already had.

**Validation.** A private root held `HOME`, `DATA_DIR`, `TMPDIR`, `XDG_CACHE_HOME` and a pnpm store; root
and `tests/` dependencies were installed there with `pnpm install --frozen-lockfile --ignore-scripts
--store-dir <private store>`. Node 24.22.3, pnpm 12.18.0, 300-second ceiling, `maxWorkers=2`:

```sh
umask 077
orq_code_private=$(mktemp -d /var/tmp/auth-code-evidence.XXXXXXXX) || exit 1
trap 'rm -rf -- "$orq_code_private"' EXIT
mkdir -p "$orq_code_private/home" "$orq_code_private/data" "$orq_code_private/tmp" "$orq_code_private/cache" || exit 1
env -i PATH="$PATH" LANG=C.UTF-8 CI=true HOME="$orq_code_private/home" DATA_DIR="$orq_code_private/data" TMPDIR="$orq_code_private/tmp" XDG_CACHE_HOME="$orq_code_private/cache" timeout 300 sh -c 'cd tests && node node_modules/vitest/vitest.mjs run unit/iflow-refresh-implementation-2034.test.js --maxWorkers=2'
```

- The evidence command: 1 file, 16 passed, exit 0.
- The same command plus the protected iFlow suites (provider-signin-iflow-parity, iflow-signin-parity,
  iflow-parity-pass, iflow-adverse-body-2034, iflow-bounded-oauth-2034, bugs-iflow-adverse-body-2034,
  bugs-iflow-refresh-body-2034): 8 files, 68 passed, 1 expected fail — the producer's oversized-body row,
  unchanged because the public path is unchanged.
- eslint (`--max-warnings=0`) and oxlint (`.oxlintrc.json`) on both new files: 0 findings.
- `node scripts/check-agent-index.mjs`, `node scripts/check-docs.mjs`: no drift.

**Limits.** The transport seam is mocked: no request left the process — no provider, no account,
no live token, no browser. Bodies are closed `Response.json()` objects, a `ReadableStream` that never
produces a chunk, a body with a finite delayed end, or a malformed body; a real chunked upstream
body's memory profile is not modelled, only the byte count and the disposal signal. The 1 MiB /
30 s / 45 s figures are the bounds the iFlow OAuth handshake already adopted in this repository,
not independently sourced iFlow limits. The module is not wired: the public `refreshIflowToken`
still reads its successful body unbounded and the producer's expected failure still stands; wiring
and the `it.fails` → `it` switch are a separate step. No claim is made about upstream iFlow
behaviour or provider acceptance, and no full inventory, `test:ci`, browser, e2e or Docker check
was run.
