# iFlow refresh response-body contracts (#2034)

Scope: the iFlow **refresh** leg only — the real exported `refreshIflowToken`, the real `dedupRefresh` wrapper
and the real `proxyAwareFetch` transport, network seam mocked. No upstream intake, no other provider, no
source change.

## Source, hashes and caller

- Head `246e736e74961a5d9db23251cb44cd1c8e9809fe` (worktree `orq-tp47m5-verify-iflow-8e162ef9cd57d277`).
- Handshake fix under test `1d2e541c33c0be99828c035c7afc99dc64072a28` (`fix(auth): bound iFlow OAuth response bodies and honour cancellation`): it bounds both `src/lib/oauth/providers.js` reads (1 MiB cap, 30 s read deadline, disposal on limit/timeout/abort) and leaves refresh unchanged.
- Refresh path under test `open-sse/services/tokenRefresh/providers.js:696`; the successful body is read at `:725` with `await response.json()` — no byte cap, no read deadline, no disposal, no cancellation.
- Called from `src/sse/services/tokenRefresh.js:57` and, through the provider dispatch table, `open-sse/services/tokenRefresh.js:287` (`iflow: (c, log, p) => refreshIflowToken(...)`).
- Transport `open-sse/utils/proxyFetch.js` `proxyAwareFetch`: Basic client auth, `application/x-www-form-urlencoded` form, `grant_type=refresh_token`. Dedup `open-sse/services/tokenRefresh/dedup.js` `dedupRefresh`: provider + refresh token + proxy-route fingerprint.

## Test added

`tests/translator/bugs-iflow-refresh-body-2034.test.js` (new, 7 rows).

Green controls (6): Basic header `base64(clientId:clientSecret)`; the documented form (`grant_type`,
`refresh_token`, `client_id`, `client_secret`) and `Content-Type`; rotation fallback (no `refresh_token` in
the response keeps the incoming token); rejected upstream → `null`; a finite successful body consumed to its
end and closed; proxy routing — two routes for one token produce two upstream calls, and a strict route
without a usable proxy fails closed instead of falling back to direct networking.

Expected failure (1): an oversized successful refresh body must yield no usable credentials and must dispose
the stream. Marked `it.fails`, source location in the file header
(`open-sse/services/tokenRefresh/providers.js:725`). The body is an open `ReadableStream` with a finite
delayed end, so cancellation is observable instead of a pre-closed body; the assertion accepts a rejection or
a `null` result and requires `cancelled === true`.

## Result counts

```sh
cd tests && timeout 300 env -i \
  PATH=/home/stormtrooper/.local/bin:/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 LC_ALL=C.UTF-8 CI=1 \
  HOME=$PRIV/home DATA_DIR=$PRIV/data TMPDIR=$PRIV/tmp XDG_CACHE_HOME=$PRIV/cache \
  npm_config_cache=$PRIV/cache/npm npm_config_store_dir=$PRIV/store \
  node node_modules/vitest/vitest.mjs run translator/bugs-iflow-refresh-body-2034.test.js \
  unit/provider-signin-iflow-parity.test.js --maxWorkers=2
```

`PRIV=/var/tmp/iflow2034-8e162ef9cd57d277`. Root and `tests/` dependencies came from `pnpm install
--frozen-lockfile --store-dir $PRIV/store` (private store, private HOME/DATA_DIR/TMPDIR/cache). No borrowed
graph was kept: the first attempt borrowed one read-only and that graph was removed by a concurrent session
mid-run, so the installs were redone. Test files 2 passed / 2; tests 25 passed, 1 expected failure, 0
unexpected failures (26 total) — the expected failure is the oversized-body row, counted separately.

## Exact observed result (oversized body)

Instrumented run of the same fixture (temporary diagnostic, since deleted): body 2,097,254 bytes (bound
1,048,576); result `{"accessToken":"fake-access-2034","refreshToken":"fake-rotated-2034","expiresIn":3600}` —
usable credentials returned; `error` `null`; `cancelled` `false`, `ended` `true`, `bodyUsed` `true`. The body
was buffered and consumed, not disposed at a bound: the refresh leg accepts a body larger than the 1 MiB bound
this flow's handshake adopted. The gap is real, stays open, and this pass did not fix it.

## Existing coverage

- `tests/unit/provider-signin-iflow-parity.test.js` — concurrent refresh via `__setOriginalFetchForTesting`; rejected refresh → `null`.
- `tests/unit/iflow-signin-parity.test.js` — refresh keeps the API key apart; `tests/unit/iflow-parity-pass.test.js` — retained behaviour, no refresh-body row.
- `tests/unit/iflow-adverse-body-2034.test.js`, `tests/translator/bugs-iflow-adverse-body-2034.test.js` and `tests/unit/iflow-bounded-oauth-2034.test.js` — handshake (`exchangeTokens`) bodies.

No existing row covered the **refresh** body bound or its disposal.

## Mock limits and waiver

The transport seam is mocked, so no request leaves the process: no provider, no account, no live token. The
fixture enqueues the oversized payload as one chunk, so a real chunked upstream body's memory profile is not
modelled; the byte count and the disposal signal are. The 1 MiB figure is the bound the handshake adopted for
iFlow, not an independently sourced refresh limit. After a source fix the `it.fails` row becomes `it`,
assertions unchanged. Account access for live acceptance was waived by Heitor on 2026-11-28; this pass is
offline and was not tested live, so the waiver covers the live check only. Real code gaps stay open.
