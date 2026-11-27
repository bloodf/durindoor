# OmniRoute #20796 proxy overlap scope, November 27, 2026

Status: DONE for read-only ownership and boundary comparison. No implementation claim. No product, test, CI, script, or provider work was performed, and no listener, live proxy, or upstream script was run. This report makes no global parity claim and no completed-port claim.

## Pins

| Item | Pin | Evidence |
| --- | --- | --- |
| Local checkout | `orq/tp5znk/omni-20796-proxy-overlap-scope-a1` at `003cd48cf3e36905aa1a7f3e7d3db34e3fda2735` (clean at start) | `git status`, `git rev-parse HEAD` |
| Upstream PR live head | `6236a42a58ea86847e4152ee6e18fc81bee5b72e` (open, base `release/v3.8.55`, updated `2026-11-27T18:46:07Z`) | `gh api repos/cheaper-inference/OmniRoute/pulls/20796` |
| Live PR size | 19 files, +2226/-53 | same API response |
| Upstream release base observed | `b15b2ee6ac0f57af254be4a3cc60ba8a6cc9a523` | [2026-11-27 census](2026-11-27-provider-incremental-census.md) |
| Earlier recorded heads | `ca9b63f8c667ed015e73958cc163731ca2688424` (2026-11-25 pending), `b3982c341839` (2026-11-21/22, not present in local objects) | [1073-nov22-verify-ob01.md](1073-nov22-verify-ob01.md), [open-prs-nov25-20.md](open-prs-nov25-20.md) |
| Local PR #2633 pin | `11de5827d1ebc79b31707da39df86e3294d86480` (open, base `f339a2575870d4ae462e36c2f5f1cda4951fb1a7`, updated `2026-11-27T12:47:29Z`) | `gh api repos/bloodf/durindoor/pulls/2633` |

Live pin verified: the PR head still equals the requested head `6236a42a58ea86847e4152ee6e18fc81bee5b72e`. Its file list, +/- totals, and head commit match the pin.

Drift from the recorded content: the recorded earlier heads said the loopback bridge was absent. At `6236a42a` it is present (`open-sse/utils/socksBridge.ts`, 353 lines). The earlier recorded scheme-hardening content at `ca9b63f8` is a subset of the current PR scope and is not re-scoped here. File-by-file comparison of `ca9b63f8` against `6236a42a` was not performed, because the release merge inflates that diff to 2499 files. The recorded dispositions are therefore kept as authoritative for the scheme-hardening row and the census title-level overlap claim, and the new bridge is evaluated against the current local code below.

## Prior dispositions read first

- [open-prs-nov25-20-port-1.md](open-prs-nov25-20-port-1.md) row 799: scheme hardening ported; loopback bridge "not ported: a new feature". This is the authoritative prior record for the scheme part.
- [1073-nov22-verify-ob01.md](1073-nov22-verify-ob01.md): bridge absent, marked not applicable at that earlier head.
- [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) row 4: "No active claim found"; overlap with #2633 stated at title level only; next step was "check overlap with #2633 first."
- [1072-1073-post-2690-dispositions.md](1072-1073-post-2690-dispositions.md): #2633 is an active local claim; #21427 abort/refresh unit is running in another lane.
- The scheme-hardening disposition named in the request is the batch 20 port report above; it is the one read first.

## Upstream PR #20796 source at the live head

Changed source paths in the PR (`gh api .../pulls/20796/files`): `open-sse/executors/gemini-web.ts` (14/8), `open-sse/executors/gemini-web/proxyContext.ts` (new), `open-sse/services/browserPool.ts` (18/15), `open-sse/utils/executorProxy.ts` (new), `open-sse/utils/playwrightProxy.ts` (new), `open-sse/utils/socksBridge.ts` (new), `src/lib/db/proxies.ts` (60/20), `src/lib/db/settings.ts` (15/2), plus a changelog and tests.

What the bridge does (read from `6236a42a`):
- `socksBridge.ts` listens on `127.0.0.1` with a random port. It requires a per-bridge `Proxy-Authorization` secret (407 otherwise), parses CONNECT authorities (405 otherwise), and performs the SOCKS5 handshake itself with the `socks` library. The browser only sees `http://forge:<secret>@127.0.0.1:<port>`.
- `executorProxy.ts` resolves a stored proxy record. An authenticated SOCKS5 record is turned into a bridge. Every other record goes through `toPlaywrightProxy`, which is the scheme-mapping conversion (SOCKS4 kept as SOCKS4, unsupported schemes throw).
- `gemini-web/proxyContext.ts` resolves the connection-scoped proxy first. If none is set, it falls back to the `gemini-web` provider-key proxy, unless the connection was explicitly disabled (`directBy`). It closes the bridge when the context closes or when context creation fails.
- `gemini-web.ts` uses `openGeminiContext` in place of the direct `resolvePlaywrightProxy("gemini-web")` call, and closes the bridge in `finally`.
- `browserPool.ts` resolves the proxy before the browser launches, and uses the shared conversion.

## Local code at `003cd48cf3e` and current routing

Paths present locally:

- [open-sse/executors/gemini-web.js](../../../open-sse/executors/gemini-web.js): `resolveGeminiWebBrowserProxy` (lines 45-54) calls `resolveConnectProxyForRequest(GEMINI_WEB_URL, proxyOptions)` and passes the resulting URL to `resolvePlaywrightProxy`. The browser context is created at about lines 672-681 with `contextOptions.proxy = proxy`. The abort listener is at lines 665-671, and the `finally` block at about lines 830-835 closes the context and releases the browser.
- [open-sse/services/browserPool.js](../../../open-sse/services/browserPool.js): `PLAYWRIGHT_PROXY_SCHEMES` (lines 155-161) maps `socks:`, `socks5:`, and `socks5h:` to `socks5`, and `socks4:`/`socks4a:` to `socks4`. `resolvePlaywrightProxy` (lines 169-186) throws on any other scheme and returns `{ server, username, password }` for credentialed URLs. `acquireBrowserContext` resolves the proxy before launch (lines 484-485).
- [open-sse/utils/proxyFetch.js](../../../open-sse/utils/proxyFetch.js): `resolveConnectProxyForRequest` (line 643) resolves the route from the request's `proxyOptions`. The fetch-side SOCKS5 path with credentials uses [open-sse/utils/socksDispatcher.js](../../../open-sse/utils/socksDispatcher.js) and [open-sse/utils/socksCredential.js](../../../open-sse/utils/socksCredential.js), which perform the SOCKS handshake inside Node. That path does not need Chromium.
- [src/lib/providerProbe.js](../../../src/lib/providerProbe.js) line 54 maps `gemini-web` to `validateGeminiWebSession` in `gemini-web.js`. That probe uses `guardedProbeFetch` with no proxy resolution. The PR does not touch this function.
- Name collision, not a match: `open-sse/handlers/chatCore/executorProxy.js` exists locally. It is unrelated to the upstream `open-sse/utils/executorProxy.ts`.

Paths absent locally (upstream-only, listed as inline code): `open-sse/utils/socksBridge.ts`, `open-sse/utils/executorProxy.ts`, `open-sse/utils/playwrightProxy.ts`, `open-sse/utils/proxyFamily.ts`, `open-sse/utils/socksConnectorWithFamily.ts`, `open-sse/executors/gemini-web/proxyContext.ts`, `src/lib/db/proxies.ts`, `src/lib/db/settings.ts`. No local `src/lib/db/` module with the `resolveProxyForConnection`/`directBy` contract was located in this scope.

## Classification

### Already present

1. **Scheme hardening (recorded row 799).** The unsupported-scheme throw, the SOCKS4 mapping, and resolve-before-launch are in [browserPool.js](../../../open-sse/services/browserPool.js) at the lines above. The recorded test `tests/unit/portor-playwright-proxy-scheme-20796.test.js` exists locally. This run did not re-execute it. Local `url.hostname` keeps IPv6 brackets, so the upstream bracket helper is not a missing behavior.
2. **Fetch-side authenticated SOCKS5.** Node-side SOCKS5 with credentials already works through `socksDispatcher.js` and `socksCredential.js` (including the RFC 1929 length check). It needs no bridge.

### Verified gap (by code reading; not reproduced at runtime)

- **Browser-context authenticated SOCKS5.** A Gemini Web account whose proxy is `socks5://user:pass@host:port` reaches `resolvePlaywrightProxy` (browserPool.js lines 181-185). It returns `username` and `password` for a `socks5` server, and `gemini-web.js` passes that object to `browser.newContext` (lines 673-675). The PR's stated premise is that Chromium implements no SOCKS5 authentication, so the browser cannot authenticate. This was not run here, because no browser launch or proxy probe is allowed in this scope. The gap rests on the code shape and the PR's stated reason, not on an observed failure.

### Unresolved

- **Scope precedence.** Upstream falls back from the connection proxy to the `gemini-web` provider-key proxy. Local `gemini-web.js` resolves only the `proxyOptions` passed into the executor. Whether `singleModel/context.js` or `chatCore.js` already folds provider and global scope into `proxyOptions` was not traced in this run. Until that is traced, the precedence difference is not a confirmed gap.
- **Bridge hop family and handshake timeout.** Upstream threads `family` and a handshake timeout (`socketOptions` helpers absent locally). Whether local SOCKS dispatch needs the same family pinning was not evaluated.

### Not a gap (already owned or unchanged)

- **#2633 overlap.** At its PR base, #2633 changes three files: `open-sse/handlers/imageEditCore.js` and two tests (`tests/unit/port-omniroute-21275-abort-chain.test.js`, `tests/unit/review-s-media-pipeline.test.js`). It does not touch `gemini-web.js`, `browserPool.js`, any proxy module, or any SOCKS path. The census phrase "overlaps on the Gemini/media abort path" is therefore not confirmed at file or behavior level for the Gemini Web executor. The only shared topic is abort handling in general, and #2633 is media-only (image edit body read). It does not overlap the bridge's close-in-`finally` or the context-close release.
- **#21427 abort/refresh unit.** The running unit (`orq/tp5znk/abort-refresh-waits-a1`) touches `tokenRefresh.js`, `tokenRefresh/cursor.js`, `mediaRefresh.js`, `chatCore.js`, and `executors/base.js`, not `gemini-web.js`. No file overlap with #20796.
- **Auth and probe flows.** `validateGeminiWebSession` and the probe registration (`providerProbe.js`) are not changed by the PR. The bridge would not change probe behavior unless someone adds proxy routing to the probe, which is not proposed here. Auth-lane claims (#21439, #21440, #21441) do not cover proxies.
- **No current lane claim** for the proxy-context or bridge work was found in the census or the post-#2690 ledger. The census row says "No active claim found".

## Ownership summary

| Area | Owner or claim | Overlap with #20796 |
| --- | --- | --- |
| Gemini Web browser proxy and context | none recorded | Target of the PR; verified gap above |
| Media image edit abort (#2633) | local PR #2633 claim | No file overlap; keep #2633 untouched |
| Token refresh abort (#21427) | running unit in another lane | No file overlap |
| Scheme hardening (row 799) | already ported | Present locally |
| Auth/probe for Gemini Web | auth lane (no proxy ownership) | No change in the PR; not claimed |

## Proposed future offline fixtures (confirmed gap only, not implementation)

Both are proposed names only. Activation needs an explicit owner claim on the browser-proxy path, a security review of the loopback listener design (per-bridge secret, CONNECT parsing, teardown), and dummy credentials only. No live proxy, provider, or Chromium launch is allowed in the fixture.

- `tests/unit/gemini-web-socks5-browser-handoff.test.js`: a fake browser records `newContext` options. Assert that an authenticated `socks5` proxy does not reach the context with `username`/`password`. This test should fail on the current code, which is the gap.
- `tests/unit/socks-bridge-loopback-auth.test.js`: a bridge built on a fake, loopback-only upstream. Assert that a CONNECT without the bridge credential gets 407, that a malformed authority gets 405, and that closing the context releases the listener. Prerequisite: the bridge module must be imported as a fixture, not added to production code in this scope.

Activation prerequisites: an owner claim for the browser-proxy path; the `socks-proxy-agent` dependency already in `package.json` covers the Node SOCKS hop, so no new package is implied; dummy credentials only; no `DATA_DIR` outside a private run directory.

## Evidence commands

Read-only reads were run with `git`, `gh api` (GET only), and `grep`/`sed`/`ls`. No upstream script was executed. The required generated contract check follows in the commit step.
