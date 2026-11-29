# Verify #20796 SOCKS5 credential handoff contract, November 27, 2026

Status: DONE for source-only contract comparison. Scope is security and behavior boundaries for a future owner claim. No listener was opened, no browser was launched, no live proxy or provider was contacted, no test, product, CI, registry, or dependency change was made, and no install was run. This report does not claim Chromium supports or rejects any proxy form, and it makes no parity or completed-port claim.

## Pins and tree identity

| Item | Value | Evidence |
| --- | --- | --- |
| Pinned upstream head (requested) | `6236a42a58ea86847e4152ee6e18fc81bee5b72e` | `git cat-file`/`git show 6236a42a58` resolves; it is a merge commit on this repo |
| Local worktree HEAD | `e6935647696` on `orq/tp5znk/verify-20796-socks-auth-contract-a1` | `git rev-parse HEAD` |
| Ancestry | `6236a42a58` is not an ancestor of HEAD. Commits only in the pin: 16510; only in HEAD: 1569 | `git rev-list --left-right --count 6236a42a58...HEAD` |
| Browser bridge files | Present at `6236a42a58` (`open-sse/utils/socksBridge.ts`, 353 lines; `executorProxy.ts`, 186; `playwrightProxy.ts`, 76; `gemini-web/proxyContext.ts`, 85). Absent at `6236a42a58`: `open-sse/services/browserPool.js`, `open-sse/utils/socksCredential.js`, `open-sse/executors/gemini-web.js` (these exist only at local HEAD) | `git show 6236a42a58:<path>`, `git ls-tree` |
| Local routing | `open-sse/services/browserPool.js` `resolvePlaywrightProxy` at line 169; scheme map at 156; `open-sse/executors/gemini-web.js` `resolvePlaywrightProxy` call at line 52 and `browser.newContext` at line 678 | `git grep -n` at HEAD |
| Working tree | `?? .omc/` only (pre-existing, not touched) | `git status --short` |

The pin and the local tree are not the same code base. The pin is TypeScript with the PR's bridge; local HEAD is JavaScript with the older browser-pool scheme mapping. Every comparison below names which side it came from. Local behavior is not inferred from the pin, and pin behavior is not inferred from local lines.

## Prior dispositions read first

Read before this work; nothing below re-decides them.

- [omni-20796-proxy-overlap-scope.md](omni-20796-proxy-overlap-scope.md): the read-only overlap scope. It already records the verified gap "browser-context authenticated SOCKS5" by code reading and lists the two future fixture names. This report extends it with the bridge's internal contract, which that scope only summarized.
- [open-prs-nov25-20-port-1.md](open-prs-nov25-20-port-1.md) row 799: scheme hardening ported locally. Not repeated here.
- [1073-nov22-verify-ob01.md](1073-nov22-verify-ob01.md) and [1073-nov25-pm.md](1073-nov25-pm.md): loopback bridge marked "not applicable" at the earlier head `b3982c341839` and "pending, not evaluated" at `ca9b63f8`. Superseded by the pin `6236a42a`, which contains the bridge.
- [1073-nov21-open-ledger-b.md](1073-nov21-open-ledger-b.md): ledger row only.

Unchanged completed work (not repeated): scheme hardening, the fetch-side Node SOCKS5 dispatcher (`socksDispatcher.js`, `socksCredential.js`), and the overlap ownership table.

## Source-backed contract at the pin (`6236a42a58`)

Line numbers refer to the pinned files.

### 1. Credential intake and lifecycle

Source: `open-sse/utils/socksBridge.ts` lines 53-61, 113-127, 132-140, 147-198, 200-263, 318-336; `open-sse/utils/executorProxy.ts` lines 92-95, 133-149, 165-185.

Required behavior:

- Only `socks5`/`socks5h` records with a non-empty username are bridged (`hasSocksAuth`). Password-only SOCKS5 is refused (`assertCredentialComplete`, line 100-109). Other records pass through `toPlaywrightProxy` unchanged.
- Username and password are each limited to 255 UTF-8 bytes (RFC 1929 length prefix). Refusal happens before any listen (lines 116-123). Port must be an integer 1-65535.
- Credentials are normalized to strings before keying; the registry key is the JSON tuple of host, port, username, password, and family (lines 53-61). Two callers with the same tuple share one listener and one per-bridge secret. Different passwords get different bridges (test `shares one bridge per credential and separates different passwords`).
- Concurrent acquires share one in-flight listen through `opening`. A failed listen is cleared before the awaiting caller resumes, so a failure is never cached (lines 157-171).
- Each caller gets its own handle. A handle's `close` is idempotent through its own `released` flag and decrements the shared `refs` once. The bridge shuts down only when `refs` reaches 0 (lines 184-198).
- `shutdown` marks the record closed, removes the registry entry only if it still points at this record (so a stale handle cannot evict a successor), destroys tracked sockets, calls `closeAllConnections`, and waits for `server.close` with a 1000 ms unref'd grace timer (lines 318-336).
- During an in-flight SOCKS handshake, `dial` re-checks `record.closed` and `client.destroyed` after `SocksClient.createConnection` returns and destroys the upstream socket if teardown happened first (lines 290-296).

Local binding to context lifetime (pinned `proxyContext.ts` lines 63-84 and `gemini-web.ts` lines 598-622, 923-934):

- `openGeminiContext` releases the bridge if `browser.newContext` throws (lines 72-77).
- Once a context exists, a `context.on("close")` listener calls `bridge.close()` (lines 78-83).
- `gemini-web.ts` `finally` closes the context and then calls `bridge?.close()` again. The handle's flag makes the second call a no-op (lines 927-934). This covers the case where the context's close event never fires.

Required owner behavior for any future port: keep the three release points (newContext failure, context close event, executor `finally`), and keep the handle idempotence. Removing any one of them leaves the listener open until process exit or teardown.

Gap noted from source (not a runtime result): `dial` takes no `AbortSignal`. An abort received during a SOCKS handshake is not propagated into `SocksClient.createConnection`; the handshake ends only by its own timeout (`resolveSocksHandshakeTimeoutMs`, defined in `socksConnectorWithFamily.ts`, which was not read in full here) or by teardown in `finally`. The bridge's `socket` count and listener are released at `finally` either way. The duration of an orphaned handshake is not measured.

### 2. Loopback binding

Source: `socksBridge.ts` lines 200-263, 95-108, 216-239.

- The listener is bound with `server.listen(0, "127.0.0.1")`. IPv4 loopback only; the port is OS-assigned. The bridge does not bind `::1` or `0.0.0.0`.
- Any process on the host can reach the port. The only gate is `Proxy-Authorization: Basic base64("forge:" + secret)`, where `secret` is `randomBytes(18)` base64url, unique per bridge record (line 204). The comparison uses a length check and `timingSafeEqual` (lines 95-102).
- Unauthenticated CONNECT gets `407 Proxy Authentication Required` (line 226). This check runs before the authority is parsed.
- An authenticated CONNECT with a malformed target gets `405` without dialing (lines 229-232). Malformed means: empty, no port, port not digits or out of range, unbracketed IPv6 or multi-colon, bracketed non-IPv6, whitespace, `@`, quotes, brackets, `/`, or `%` (lines 66-86).
- Any non-CONNECT request (`server.on("request")`, lines 236-239) gets `405` and does not check the secret. It never dials, so it does not reach the upstream. It does reveal that the port is a live HTTP listener to any local process.
- The `server` value handed to Chromium is `http://forge:<secret>@127.0.0.1:<port>` (line 189). The secret is in the proxy URL and in every Chromium proxy request. Anyone who can read that URL can use the upstream. The secret is shared by all callers that acquired the same credential key.
- Closing the last handle destroys every upgraded tunnel socket. The test `severs an established tunnel when the bridge closes` asserts this.

Owner boundary: the security property is "a local process without the secret gets 407 and never reaches the SOCKS upstream." That property is source-backed. Whether Chromium stores or logs the proxy URL (for example in Chromium net logs, crash dumps, or Playwright traces) is not established by this source.

### 3. Credential redaction

Source: `socksBridge.ts` lines 18-25, 66-86, 120-125, 132-140, 277-289, 311-314; `executorProxy.ts` lines 44-51, 64-80, 97-109, 133-149; `browserPool.ts` lines 259-264 (pinned).

- The upstream SOCKS username and password reach `SocksClient.createConnection` only as `proxy.userId` and `proxy.password` (lines 282-288). The bridge does not log them.
- Every error path in `dial` is swallowed. The `catch` writes `502 Bad Gateway` with no body and no message (lines 311-315). This means no upstream message, and no credential text, reaches a log. It also means an operator gets no diagnostic for a wrong password beyond the 502 status. The test `rejects a wrong password with 502 and opens nothing onward` pins this status.
- Bridge validation errors (`[SocksBridge] ...`, lines 120-125) name the limit but not the value.
- `executorProxy` errors do not echo the raw value. The legacy-string parser refuses an unparseable string without naming it (lines 62, 66-68); the test `does not echo userinfo when a legacy string carries no scheme` pins that.
- The bridge `server` URL with the secret is not redacted by anything in the pinned tree that was read. `open-sse/utils/error.ts` at the pin contains no userinfo-redaction pattern (its only `@` matches are imports and JSDoc). The redaction regex `(https?|socks5h?)://[^@\s/]+@` that exists at local HEAD (`open-sse/utils/error.js` line 1053 in the local tree) would match `http://forge:<secret>@` if it were applied, but it is not in the pinned file. Owner boundary: the bridge URL must never be passed to a logger, a thrown error message, or an HTTP response body. The pinned `browserPool.ts` path that wraps errors (lines 259-264) passes `err.message` through; that is safe only while Playwright's own errors do not contain proxy URLs. Whether Playwright's `newContext` error text can contain the proxy server string was not established.

Redaction risk, not proved either way: a Playwright error raised after `newContext` receives the bridge URL could carry the secret into `log.warn` or the 500 body (`gemini-web.ts` `sanitizeErrorMessage(rawMessage)`, pinned lines 884-922). The sanitizer's pattern set was not read in full at the pin, so the reach of `sanitizeErrorMessage` over the secret is unknown.

### 4. Cancellation

Source: `gemini-web.ts` pinned lines 598-622, 679-681, 768-770, 923-934; `socksBridge.ts` lines 291-296, 323-336.

- The executor registers an abort listener (`abortBrowser`) after `acquireGeminiBrowser` and before `openGeminiContext`. That listener calls `context?.close()` (lines 608-611). While `openGeminiContext` runs, `context` is still `null`, so an abort in that window does not close a context; it is observed at the next `signal.aborted` checkpoint or in `finally`.
- Abort is observed as an error and mapped to HTTP status by `abortStatus(signal)` (pinned lines 887-898).
- Tunnel teardown is driven by context close or by the executor `finally`, not by the abort signal directly. A live tunnel is severed by `shutdown` destroying tracked sockets (lines 325-326).
- A client that connects and never sends CONNECT is tracked through the `connection` handler and destroyed on shutdown (test `resolves close when a client connects but never sends CONNECT`).

Owner boundary: cancellation has two paths with different latency: context close (immediate tunnel destroy) and handshake in flight (bounded by timeout; no signal). A future port should either thread the abort signal into the handshake or document the timeout as the ceiling.

### 5. Redirect and destination boundaries

Source: `socksBridge.ts` lines 236-239, 66-86; `socksBridge.ts` test expectations (`tests/unit/socks-bridge.test.ts` lines 285-293).

- The bridge handles only HTTP CONNECT. Any absolute-form request (`GET http://host/ HTTP/1.1`), including a plain `http://` navigation, returns `405` without dialing. The test `refuses GET, absolute-form CONNECT and userinfo without dialing` asserts that for all three forms.
- Consequence for redirects: a navigation or redirect that moves from `https://` (CONNECT) to `http://` (absolute-form GET) through this proxy is refused by design. The bridge does not rewrite or follow redirects; Chromium performs the redirect and each new HTTPS origin is a new CONNECT with the same credential. Chromium's behavior on the 405 is unproved.
- The bridge has no destination allowlist. Any host:port accepted by `parseAuthority` is dialed through the authenticated upstream. Destination control stays with the browser's own navigation policy, not with the bridge.
- IPv6 destinations are accepted only bracketed; the bracket is stripped before the SOCKS request (lines 75-78).
- Family pinning is per credential key. `buildSocksFamilySocketOptions` applies it to the hop to the proxy, not to the destination (line 281). Family behavior was not tested here.

### 6. Other browser callers still hand SOCKS5 credentials to Chromium

Source: pinned `open-sse/services/browserPool.ts` line 32 (imports only `toPlaywrightProxy` and `isRelayProxyRecord` from `playwrightProxy.ts`), lines 236-273 (`resolvePlaywrightProxy` returns `toPlaywrightProxy` output, which carries `username`/`password` for any socks scheme), lines 526-535 (`acquireBrowserContext` applies it).

Callers of `acquireBrowserContext` at the pin: `open-sse/executors/claude-web/browserTransport.ts`, `open-sse/executors/muse-spark-web/fresh-access-token.ts`, `open-sse/services/browserBackedChat.ts`, `open-sse/services/grokClearance.ts`, `open-sse/utils/chatgptWebExecutorAdapter.ts`. None of these call `resolveExecutorProxy`. The PR's changed files (from the overlap scope and the pinned changelog) route only gemini-web through the bridge. Unless those callers are proven to use no SOCKS5 credentials, the same handoff premise applies to them. This is a source-backed boundary, not a runtime finding.

## Test evidence at the pin (existing mocked or loopback tests)

Read, not run.

| Test | What it exercises | What it does not prove |
| --- | --- | --- |
| `tests/unit/gemini-web-socks-bridge-wiring.test.ts` | Stubs `chromium.launch` and `newContext`. Records the `proxy.server` string. Checks bridge count returns to 0. | Chromium. The stub's `on` is a no-op, so the context-close release path is not exercised (the test header says so). |
| `tests/unit/gemini-web-proxy-context.test.ts` | Injected resolver deps; fake browser for `openGeminiContext`; release on newContext failure; release on close event (fake context). | Real Playwright contexts or real close events. |
| `tests/unit/socks-bridge.test.ts` | Real loopback `net` server as a fake SOCKS5 upstream, real HTTP CONNECT client. Covers 407, 405, 502, tunnel severing, shared-per-credential, stale handle, bracketed IPv6, pipelined bytes, family pin, stalled handshake. | Chromium's CONNECT headers, its handling of 407/405/502, or any Basic-auth behavior from a browser. It proves only the bridge's own HTTP responses to a Node client. |
| `tests/unit/executor-proxy.test.ts` | Resolver scheme, port, legacy-string, relay refusal, family-contradiction, and bridge-count assertions. | Browser behavior. |
| `tests/unit/browserPool-proxy.test.ts` (pinned) | Socks5 without credentials passes through as `socks5://host:port`. | Any credentialed socks5 case for the browser pool. No test there asserts that credentials are not forwarded to Chromium. |

No test at the pin runs Chromium against the bridge. Mock and loopback tests here are behavior evidence for the bridge's own code only. They do not prove Chromium support in either direction.

## Unproved premises (exact)

These are the claims the design depends on. Each is stated in source comments or the PR changelog, and none is verified by any source read in this scope.

- **P1.** "Chromium implements no SOCKS5 authentication method, so a proxy that asks for a username and password cannot be handed to Playwright directly." Source: `socksBridge.ts` lines 2-4; changelog `changelog.d/fixes/20796-gemini-web-socks-bridge.md`; the test header in `gemini-web-socks-bridge-wiring.test.ts`. Not verified here. This report did not read Chromium or Playwright documentation, and no browser was run. The overlap scope's "verified gap" is a code-shape reading that depends on P1.
- **P2.** Chromium sends `Proxy-Authorization: Basic` on CONNECT when the proxy URL is `http://user:pass@127.0.0.1:<port>` and Playwright passes `username`/`password`. The bridge's 407 flow depends on this. Not verified.
- **P3.** Chromium's reaction to 407 (retry, prompt, or fail), 405 (for absolute-form and malformed CONNECT), and 502 (for upstream failure) is unknown. The bridge's status choices assume a fail-closed client.
- **P4.** Chromium sends absolute-form `GET http://...` through an HTTP proxy for `http://` targets. The bridge's 405 for those depends on this. Not verified.
- **P5.** Playwright emits `close` on a `BrowserContext` when the context is closed, so the bridge releases on that event. The executor `finally` is the fallback; its coverage of that case is by design, not measured.
- **P6.** The bridge URL with its secret is not written to Chromium logs, Playwright traces, or error text that reaches the executor response. Not checked.
- **P7.** `socks` (`package.json` pinned at `^2.8.7`) and `SocksClient` behave as the bridge assumes for the hop, including timeout and family pinning. The library source was not read.
- **P8.** Other callers of `acquireBrowserContext` do not carry authenticated SOCKS5 proxies in practice. Not established; they are not routed through the bridge at the pin.

## Classification for the future owner

| Area | Status | Basis |
| --- | --- | --- |
| Bridge listener contract (407/405/502, secret, 127.0.0.1) | Source-backed; covered by loopback tests at the pin | Sections 1-2; `socks-bridge.test.ts` |
| Lifecycle release points (newContext failure, close event, finally) | Source-backed; wiring tested with stubs only | Section 1; `gemini-web-proxy-context.test.ts` |
| Credential redaction of bridge URL | Not established; pinned error sanitizer does not cover `forge:<secret>@` | Section 3 |
| Abort during handshake | Gap by source: no signal plumbed | Section 4 |
| Plain-HTTP and redirect-to-HTTP through bridge | Refused by design (405); Chromium's handling unproved | Section 5 |
| Browser-pool callers still forwarding SOCKS5 credentials | Source-backed gap for non-gemini callers at the pin | Section 6 |
| Chromium SOCKS5 auth premise (P1) | Unproved; cited only | Unproved premises |
| Scheme hardening, fetch-side SOCKS5 dispatcher | Already present locally; not re-scoped | Prior dispositions |

## Required boundaries for any future port (summary)

1. Keep the bridge bound to `127.0.0.1` with an OS-assigned port and a per-bridge secret compared in constant time.
2. Keep 407 before authority parsing, and keep 405 for non-CONNECT and malformed CONNECT without dialing.
3. Keep the three release points and the idempotent handle; add a test that proves release when `close` never fires.
4. Never log, throw, or return the `server` URL; add a redaction test for the bridge userinfo in the executor error path.
5. Thread the abort signal into the SOCKS handshake, or record the handshake timeout as the cancellation ceiling.
6. Route every browser caller that can carry a SOCKS5 username through the same resolver, or prove none can.
7. Treat plain-HTTP and redirect-to-HTTP through the bridge as refused; do not add absolute-form forwarding without a separate security review.
8. Verify P1-P4 with a real Chromium run only under an owner claim that allows a browser launch. Mock and loopback tests cannot prove them.

## Evidence commands

Source reads were `git show <pin>:<path>`, `git grep`, `git ls-tree`, `git rev-list --left-right --count`, `grep`, and `awk` for line numbers. No install, listener, browser, live provider call, or product test was run. Credentials and secret values were not read or written.
