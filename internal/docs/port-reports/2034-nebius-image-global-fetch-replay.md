# #2034 Nebius image global-fetch transport replay

Scope: `open-sse/services/providerParity/native-nebius-image` (staged, unregistered) and the new suite
`tests/unit/nebius-image-global-fetch-replay-2034.test.js`. No shared proxy code, registry, catalog,
activation or baseline changed. `tests/unit/native-nebius-image.test.js` is byte-identical.

## Correction to the earlier source-only audit

`internal/docs/port-reports/recovery-2689/default-transport-replay.md` (Nebius image row) called this
adapter safe because no module-level `proxyAwareFetch` call appears. That reasoning is wrong for a
module whose default transport is `globalThis.fetch`. The frozen `8f4fc37` source lines were used as a
reference only; the line numbers below are for the integrated tree at `ff7058340a8`:

- `open-sse/utils/proxyFetch.js:1220` `patchedFetch(url, options)` removes `options.proxyOptions` and
  calls `proxyAwareFetch(url, rest, proxyOptions)` (frozen `:1193`).
- `:1233-1235` installs `globalThis.fetch = patchedFetch` at module load (frozen `:1206-1207`).
- `:1053` `proxyAwareFetch` reads `noTransportReplay` from the top level of the init it receives
  (frozen `:1026`), so a flag in the adapter's init reaches it through `patchedFetch`.
- `:1196-1208` legacy proxy `catch`: an abort or deadline is rethrown (`:1200`), and strict mode fails
  closed (`:1204`). Otherwise, unless `noTransportReplay` is set or the body cannot be replayed (`:1206`),
  the request is sent again through `sendDirect()` (`:1208`).

Runtime binding, checked by running it rather than assumed: with plain Node and no test runner,
importing only `native-nebius-image/index.js` replaces `globalThis.fetch` with the marked
`patchedFetch` (`Symbol.for("durindoor.proxyFetch.patched") === true`). The patch arrives through the
module's own import graph: `image.js` → `oauthCredentialManager.js` → `providers/index.js` → the
token-refresh and auth modules (for example `services/tokenRefresh.js`) → `utils/proxyFetch.js`. The
app entry `open-sse/index.js:2` also imports it. The adapter looks up `globalThis.fetch` when each call
runs, not when the module loads, so every production call goes through the patched fetch.

## Finding

The default billable submit (`image.js` `generate`) is one JSON `POST` to
`https://api.tokenfactory.nebius.com/v1/images/generations`. A second `POST` goes to the source fallback
host only after a primary 404 or 410. The init carries `proxyOptions` from
`resolveCredentialProxyOptions(credentials)` (`image.js:229`, `:236`). The body is a string, so
`hasNonReplayableBody` does not block a replay. `boundedFetch` (`http.js:29-58`) wraps one `fetchImpl`
call, and the replay happens inside that call, so `boundedFetch` cannot prevent it.

On base `ff7058340a8` with a legacy non-strict connection proxy, each of the following sent the request
twice, first through the proxy (`[proxy, "direct"]`) and then directly. The second send was a direct
resend of the billable submit, and it was answered as a success.

- `ECONNRESET`, `UND_ERR_SOCKET`, `EPIPE` and `UND_ERR_HEADERS_TIMEOUT` on the proxy leg.
- The same failure on connection B's proxy: B's key went out on the direct leg.
- `ECONNREFUSED` on the proxy leg. This error is proven unsent, but it still produced a direct send.

The following were already safe on base, through `rethrowTransportAbort`, strict mode or a response
that reached the adapter:

- caller abort and the submit deadline
- strict proxy
- a 2xx body that fails mid-read
- a 2xx with no usable image
- a 503
- the 404 fallback

## Change

`image.js:196-199`: the default `fetchImpl` is now
`(url, init) => globalThis.fetch(url, { ...init, noTransportReplay: true })`. The following stay
unchanged:

- host, fallback rule, headers and body
- the selected credential and its `proxyOptions`
- `redirect: "manual"`
- deadlines and abort handling
- `acceptedJob` mapping and accounting
- an injected `fetchImpl`, which still receives the same six init keys and no flag

The global fetch, the proxy policy and the import order are not changed. Discovery (`http.js`
`discoverNebiusModels`) is a free `GET`, and its default is unchanged.

## Free reads

Nebius image generation is synchronous: it has no job, status, cancel or poll route. Result URLs are
returned to the caller and never fetched (the success test checks that only one send happens). The
only read is model discovery, which sends `GET /v1/models` on the selected proxy with the selected key.
If a legacy proxy reset happens during discovery, the shared policy can still retry that free `GET`
directly. The suite checks that this never reaches the image endpoint or sends a `POST`.

## Evidence

The new suite has 23 tests. It drives the real `patchedFetch` → `proxyAwareFetch` path with
`__setOriginalFetchForTesting` and fixture dispatchers from `__setProxyDispatcherForTesting`. Each
physical send is counted as a proxy leg or the direct leg. There is no live proxy, network or vendor, and
all keys are synthetic. The suite covers:

- `globalThis.fetch === patchedFetch`, and normal proxied and direct success with the wire shape
- A/B key and proxy isolation
- one send for each post-send failure code, with `acceptedJob` `submit-unknown`, `cost: null` and no
  success accounting
- strict fail-closed
- deadline and in-flight abort (one send, unknown cost), and pre-send abort (no send)
- mid-read 2xx failure and a 2xx with no usable image (`accepted`)
- a 503 (one send, no fallback) and a 404 fallback (one send per host, same proxy and key)
- proven-unsent proxy and direct failures, with no `acceptedJob`
- a refused body (no send)
- discovery `GET` isolation
- the injected-fetch contract

| Tree | Files | Result |
|------|-------|--------|
| Base `ff7058340a8` + new suite | new + protected | 6 failed, 79 passed (85) |
| Current (fix) | new + protected | 85 passed |
| Current (fix) | new + protected + `omni-proxy-nonreplayable-request` + `deapi-embedding-default-transport-replay-2034` | 114 passed |
| Current (fix) | new suite, three repeated runs | 23 passed each |

`eslint` on both changed files exits 0. `tests/unit/native-nebius-image.test.js` sha256 is
`2012bad93b15a0d6bff3b515457f4602b947054c775e1ffc47f4595bcb2eb8b4`, identical to `HEAD`.

The runs used a private copy of the tree in `/var/tmp`. It borrowed the integration gate's
`node_modules` read-only through symlinks, used a private Vite `cacheDir`, used
`--configLoader runner`, and ran with `env -i`, two workers and a 300-second limit.

## Limits

- All sends are mocked, so these tests say nothing about the live Nebius service.
- The relay (`vercelRelayUrl`), MITM DNS-bypass and `directFetch.withProxy` paths are not used by this
  adapter's configuration and were not exercised.
- The legacy proxy can still retry the discovery `GET` directly. It is a free read and was left as is.
- No typecheck script exists for this JS module. Lint and the related suites ran. The full suite,
  browser, e2e, Docker and live vendors did not run. Registration, gate and review are separate steps.
