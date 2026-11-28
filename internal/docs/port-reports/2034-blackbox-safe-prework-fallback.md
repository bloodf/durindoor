# Blackbox safe session prework fallback (#2034)

Status: a soft `GET /api/auth/session` failure can try one eligible sibling in the same request. A pin, a key that excludes the sibling, and a caller abort stay on the first account. After `/api/chat` is sent, the outcome stays terminal. Transport in these tests is synthetic. Account-access live acceptance was waived by Heitor on 2026-11-28 and was not run. The waiver is not a pass.

Predecessor `a3686286a0d3c1b0388c7e639e3bae57a059d17a` fixed post-send redaction (8 new cases, the shared base, and the protected 69). That commit left setup fallback blocked. HTML, malformed JSON, array JSON, and other non-refusal session answers returned `claudeRequestScoped` and never tried account B. This report does not treat that redaction slice as full prework parity.

## Change

`BlackboxWebExecutor.setupFailure` leaves `claudeRequestScoped` false. It returns an executor-built 502 or 504 whose JSON error code is `blackbox_session_prework`. `parseError` copies `errorBody` only when that code is present, because `BaseExecutor.parseError` keeps the status and the message text and drops the body. A thrown session GET that is not an abort and not a quota-dispatch denial becomes the same 502, with the fixed message "Blackbox session check returned an unusable response" and no socket text. `AbortError`, an aborted input signal, and `isQuotaDispatchUnavailable` still propagate. A redirect, 401, 403, or 429 stays on the ordinary refusal path.

`processAttemptResult` accepts that envelope only for `provider === "blackbox-web"`, status 502 or 504, with `claudeRequestScoped` and `upstreamPartialOutput` both unset, and `errorBody.error.code === "blackbox_session_prework"`. A pinned connection stamps `claudeRequestScoped` on that response and returns it, so the pin does not rotate and does not fall through to anonymous. An unpinned failure excludes that connection, stashes the response, and retries the sibling. It does not call `markAccountUnavailable`, so the probe does not cool the account. The caller-abort check runs before this branch, so an abort does not start a sibling.

`credentials.js` is the extra product file. When the sibling loop ends, `unavailableOutcome` and the attempt-bound path in `selectCredentials` otherwise build a fresh `exhaustedResponse` from `lastStatus` and `lastError`. That fresh 502 has no `claudeRequestScoped` flag, and `runWithTransientBackendRetry` replays 502, 503, and 504. `finishBlackboxPrework` stamps the stashed probe response and returns it at both of those exits. Quota leases are not consumed twice. The Kiro, antigravity, early-EOF, disabled, and rate-limit branches in those functions are unchanged.

`open-sse/services/combo.js` was not edited. It already returns when `claudeRequestScoped` is true. The stamp on the response that leaves the account loop therefore also stops combo from continuing to the next member after a final soft prework failure. That consequence is accepted for this scope.

A partial body, reset, 5xx, timeout, or invalid body after any `/api/chat` still uses `upstream_outcome_unknown`, `claudeRequestScoped`, and `upstreamPartialOutput`. The client sees the fixed message "Blackbox Web chat outcome is unknown; the request was not replayed", with no cause and no raw socket text. There is one POST, and no sibling, combo continuation, outer retry, or success usage.

Client JSON and headers cannot mint the setup code. The account loop reads `errorBody` that `BlackboxWebExecutor.parseError` copied from the executor envelope. A forged body or header on a healthy turn still uses account A. The same forge after a chat 500 stays on that one POST. A real session 503 on A still reaches B when the client sends the same forge.

A non-billable session GET writes no receipt with `costStatus: "unknown"`. A successful chat charges only the chosen account B.

## Four-fixture authorization

`tests/unit/cookie-flow-blackbox-web-2034.test.js` still has 69 cases. The only edit is the `it.each` for HTML, malformed JSON, array JSON, and session 503. The name is now "probes each selected account once when a %s session answer fails before any chat". With two saved accounts and both probes failing, the URLs are `[SESSION, SESSION]`, the cookie and proxy snapshot is account A then account B, the chat URL list is empty, and the unknown-cost receipt list is empty. Status `>= 500`, `redacted()`, and `noSuccessUsage()` stay. Every other assertion in the file stays.

These files are byte-identical to `a3686286a0d3c1b0388c7e639e3bae57a059d17a`:

- `tests/unit/web-session-executor-base.test.js`
- `tests/unit/blackbox-prework-fallback-redaction-2034.test.js`
- `tests/unit/helpers/cookiePublicFlow2034.js`

`open-sse/services/combo.js`, `open-sse/providers/**`, and the other paths named as do-not-touch were not edited. No second consumer was added.

## New tests

`tests/unit/blackbox-safe-prework-fallback-2034.test.js` has 24 cases. It uses `cookiePublicFlow2034("blackbox-web")`: real SQLite, an admitted API key, account selection, and strict proxy bindings. The only external network is the fixture's mocked fetch. Import-time checks require 4 session-failure kinds, 4 dialect and stream pairs, 4 success cases, and 5 chat-failure kinds. One test asserts those lengths.

The 4 success cases cover HTML, malformed JSON, array JSON, and session 503, across OpenAI and Anthropic, buffered and streamed. Account A's session GET fails, account B's session succeeds, and only B's `/api/chat` returns 200. The non-error usage row is B's connection and the admitted key. A has no usage row, and there is no unknown-cost row.

Both accounts failing each of those four kinds makes exactly two session GETs, no chat URL, status `>= 500`, and no unknown-cost or non-error usage row. A stalled body on the only admitted account is one session GET and status 504. Both accounts stalled is two session GETs, status 504, and no chat. A key whose `providerConnectionIds` lists only A does not call a later higher-priority B. A pin on A, with a key that admits both accounts, stays on one session GET and does not return the chat answer. A caller abort during A's hanging session GET makes one session call and no chat. A's session GET throwing, then B succeeding, is two session GETs plus B's chat, status 200, with no socket text in the body. Both session GETs throwing is two session GETs, status `>= 500`, with no socket text and no `cause` in the body. Five chat failures after A's 503 and B's usable session (connection reset, HTTP 500, HTML 200, partial body then reset, stalled body deadline) are one POST on B, status `>= 500` (504 for the stall), the fixed unknown message, and no socket, partial, provider-detail, or `cause:` text. Three forge cases cover a healthy turn, a chat 500, and a real A 503 that still falls back to B.

## Base falsify

With `blackbox-web.js`, `postProcess.js`, and `credentials.js` restored to the predecessor product, the new file was 15 failed and 9 passed (24). Duration 14.39s. Start 13:27:30. The 15 failures are the new contract. The 4 success fallbacks returned 502 instead of 200. The 4 both-fail cases and the both-stalled case made one session GET. The 5 chat-after-setup cases never reached B. The stalled one expected 504 and saw 502. Client metadata could not force a fallback, because the old marker already stopped A.

The 9 that passed on that product are isolation guards: the selector length check, the one-account stall, key scope, the pin, the caller abort, a thrown session GET that already rotated to B, both thrown session GETs hiding the socket text, a healthy forge, and a forge after the chat POST. The throw-then-B and both-throws cases already made two session GETs on the predecessor, so they do not falsify it. The stash was popped and the product files restored before the passing runs below.

## Evidence

The task's exact focused command used `env -i`, private `/var/tmp` HOME, DATA_DIR, TMPDIR, and cache, `timeout -k 5s 295s`, and `--maxWorkers=2`. Exit 0. Three test files passed. 106 tests passed: 24 in `blackbox-safe-prework-fallback-2034.test.js`, 69 in `cookie-flow-blackbox-web-2034.test.js` (23054 ms), and 13 in `web-session-executor-base.test.js` (37 ms). Duration 26.74s. Start 13:29:31.

The new file alone, after the product restore, passed 24/24 in 14.91s. Start 13:29:01.

`blackbox-prework-fallback-redaction-2034.test.js` was not in that command and was not edited. It passed 8/8 in 10.98s. Start 13:29:31.

`git diff a3686286a0d3c1b0388c7e639e3bae57a059d17a` is empty for the shared base, the redaction file, and `cookiePublicFlow2034.js`. `git diff --check` was clean. ESLint on the three product files exited 0. `node scripts/build-anti-slop-plugin.mjs && node scripts/check-anti-slop.mjs` reported "anti-slop gate OK (0 diagnostics across 3757 files)." `node --check` passed on the three product files and the two owned test files.

No full inventory, browser, e2e, Docker, live provider, or real-credential run was performed. No production settings were read. The private pnpm store used for the frozen install stays on disk because this worktree's `node_modules` is hardlinked to it. `node_modules` is not part of the commit.

## Live uncertainty

Not tested live. Account access was waived by Heitor on 2026-11-28. That waiver covers the account-access-only live check. It is not a test result. These synthetic cases do not establish Blackbox provider behavior, a real charge, or a real session.

Refs #2034.
