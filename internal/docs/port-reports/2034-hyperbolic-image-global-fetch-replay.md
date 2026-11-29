# #2034 Hyperbolic image global-fetch transport replay

Scope: the staged, unregistered `native-hyperbolic-image` module, one new test file, and this report. Shared proxy code, the registry, and registration state are unchanged. The frozen `8f4fc37` source-only audit is used for reference only. Everything below was checked against the integrated module at `ff7058340a8`.

## Correction carried from the parent

The source-only audit treated callers of the ambient `globalThis.fetch` as safe because they do not import `proxyAwareFetch`. That is wrong. In the integrated `open-sse/utils/proxyFetch.js`:

- `:1220-1222` `patchedFetch(url, options)` takes `options.proxyOptions` out and calls `proxyAwareFetch(url, restOptions, proxyOptions)`.
- `:1233-1235` installs `globalThis.fetch = patchedFetch` when the module loads. `open-sse/index.js:2` and several `src/` routes import it for this side effect.
- `:1053` `proxyAwareFetch` reads the top-level `noTransportReplay` from `options`.
- `:1199-1208` on a proxy-dispatch failure with a non-strict proxy, it calls `sendDirect()` unless `noTransportReplay` is set or the body is non-replayable. A JSON string body counts as replayable.

The frozen audit cited the same code at `:1193`, `:1206-1207` and `:1026`.

## Finding: confirmed replay

`image.js` `createHyperbolicImageAdapter` used `fetchImpl = (...args) => globalThis.fetch(...args)` by default. It passed `{ method: "POST", headers, body: JSON string, redirect: "manual", proxyOptions }` to `boundedFetch` (`http.js`). With the shim installed, that call reaches `proxyAwareFetch` without `noTransportReplay`. If the legacy proxy accepted the billable `POST /v1/image/generation` and then failed, the same body and Bearer key were sent again over the direct leg. A proxy `ECONNREFUSED` also led to a direct send.

The adapter has no free path. The model list is static, the answer carries base64 images inline, and there is no job id, poll, status, result, cancel or download request. The single POST is the only send.

## Change

`image.js`: the default transport is now `(url, init) => globalThis.fetch(url, { ...init, noTransportReplay: true })`. The ambient global fetch is still the transport, and the shared shim, import globals and runtime policy are unchanged. An injected `fetchImpl` gets the same init keys as before: `body, headers, method, proxyOptions, redirect, signal`. The host, body, key, selected proxy options, `redirect: "manual"`, deadlines, abort handling, response validation and unknown-cost accounting are also unchanged.

## Evidence

New suite: `tests/unit/hyperbolic-image-global-fetch-replay-2034.test.js` (18 tests). It imports `proxyFetch.js` through its real module path and asserts `globalThis.fetch === patchedFetch`. It then drives the module's default `hyperbolicImageAdapter` and `createHyperbolicImageAdapter()` without injecting a `fetchImpl`. Only the physical fetch under `proxyAwareFetch` is replaced, via `__setOriginalFetchForTesting`. Fixture dispatchers A and B stand in for the connection proxies, and every send is labelled as a proxy leg or the direct leg.

Run: a private wrapper (`/var/tmp/2034-hyp-image-*`) with `env -i`, `PATH`, `LANG`, `CI=1`, and private HOME, DATA_DIR, TMPDIR, XDG cache and pnpm store. It used `--maxWorkers=2` and a 300 s ceiling, and ran these two files only. Dependencies were borrowed read-only by symlink from a checkout with identical root and `tests/` lockfiles. A wrapper config sent the Vite `cacheDir` to the private directory.

| Tree | New suite | `native-hyperbolic-image.test.js` |
| --- | --- | --- |
| Base (`ff7058340a8`, test added, product untouched) | 13 passed, **5 failed**. Each failure was `['proxy-a','direct']` instead of `['proxy-a']`: ECONNRESET, UND_ERR_SOCKET, EPIPE, UND_ERR_HEADERS_TIMEOUT, and proxy ECONNREFUSED | 48 passed |
| Fixed | 18 passed | 48 passed |

On base, the submit deadline and the in-flight caller abort did not replay: `rethrowTransportAbort` throws before the fallback. Strict-proxy failure did not replay either. The fixed tree covers each of the following with one physical send:

- Uncertain failures return an unknown-cost `acceptedJob` with `cost: null`, `success: false` and no success `accounting`: reset, closed socket, EPIPE, headers timeout, strict-proxy reset, submit deadline (504), in-flight abort (499), and proxied 500 and 503. A broken 2xx body returns `jobState: "accepted"`.
- Proven-unsent failures return 502 with no `acceptedJob` and no second send: proxy ECONNREFUSED and direct ENOTFOUND.
- An abort before send makes no send and returns no `acceptedJob`.
- Keys A and B each go out through their own proxy. Success works through the proxy and directly. `proxyOptions`, `noTransportReplay` and `directFetch` never reach the wire init.
- Discovery is static. Reading the returned image makes no further send.
- The injected-fetch init is unchanged.

`tests/unit/native-hyperbolic-image.test.js` is byte-identical (sha256 `bc7894f8ccaf043fc3ce87175797917c6d921d4a5a121b4da2e853876da04f17`). ESLint passes on the changed source and the new test.

## Limits

- All transports are mocked. Nothing here describes the live Hyperbolic service, a real proxy, or real socket timing.
- The guard only takes effect when `globalThis.fetch` is the patched shim. If the adapter ran before `proxyFetch.js` loaded, native fetch would ignore `proxyOptions` and send directly without the proxy. That is an import-order risk outside this module, and it is not exercised here.
- The full suite, browser, e2e, Docker and live runs were not executed.
- The module stays unregistered. Gating, review and assembly are separate parent steps.
