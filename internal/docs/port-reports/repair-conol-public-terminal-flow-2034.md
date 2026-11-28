# Conol public accepted-work terminal repair — #2034

Status: **mocked public-route evidence passes**. No live sign-in or provider request was made.

This unit carries the test and report patch from `08f443e2dad0744cc8677ab17b92fba2d276c242` onto the current integration base without importing its ancestry. The test file and the cookie-flow report match that commit exactly: 70 ordinary cases, the original nine included, with no skipped, expected-failure or weakened assertions. The repair changes only `open-sse/executors/conol-web.js`. The shared consumer (`claudeRequestScoped`, `upstream_outcome_unknown`), the public fixture and the handlers are used without changes.

## Gate reproduction

Gate 3 of the dropped predecessor (`finish-cookie-conol-public-flow`, head `08f443e`) failed in the native isolated run. Its retry log names the replay assertions, for example `expected "vi.fn()" to be called 6 times, but got 12 times` at the call-count check of `keeps … terminal without replay`.

The same focused file was run unchanged on this base, before the repair: **28 failed, 42 passed (70)**. Each of the seven failing kinds failed in all four endpoint and mode combinations (OpenAI chat and Anthropic messages, buffered and streamed):

| Kind | Before the repair |
| --- | --- |
| malformed, HTML, partial reset | 12 vendor requests instead of 6: the error after the accepted message was replayed on account B |
| uncertain submit | 10 requests instead of 5: a transport error on the billable submission was replayed |
| partial EOF | HTTP 200 success (`finish_reason: "stop"`, `end_turn`, `message_start`) built from one text delta with no completion marker |
| abort, body deadline | 30-second test timeout: the stream read had no signal, no body deadline and no cancellation |

Pinned quota refusal, ownership, parser persistence, unsafe import and pre-submit 401/403/429 fallback cases already passed.

## Repair

In `open-sse/executors/conol-web.js`, after the quota-bearing message submission:

- The submission can be refused explicitly by a 3xx login redirect, a 401/403/429 or another 4xx. In those cases the earlier non-scoped error stays in place, so normal fallback still works. A 5xx, or a transport error that does not prove the request was never sent, returns the request-scoped `upstream_outcome_unknown` terminal (HTTP 502). That stops account, model and combo replay and outer retries.
- Any failure on the stream read is request-scoped. The status message stays the same for a redirect (401 session error, as `web-session-redirects.test.js` requires). Every other failure returns the outcome-unknown terminal.
- The stream is read with the caller signal plus the provider body deadline (`PROVIDER_BODY_TIMEOUT_MS`, 504 on expiry) and the size bound (`MAX_PROVIDER_BODY_BYTES`). Stopping early cancels the body. A caller abort is rethrown to the base transport, which settles the quota ticket.
- A non-JSON data line, an HTML body, an error event or a truncated stream returns the outcome-unknown terminal before any success response is built. The turn counts as complete at `[DONE]`, at `{"type":"done"}`, or at a final `{"type":"assistant"}` event with text. That last case is the existing source-defined completion that `arch-c2311.test.js`, `review-w-websession-proxy.test.js` and `review-x-executor-send-3.test.js` accept without a done marker. Text deltas alone at EOF are not a success.
- Before submission, session-creation and model-configuration refusals and errors keep their earlier non-scoped results, so the safe fallback still works. Their bodies are now cancelled or bounded.

The executor's MIT attribution to the OmniRoute `conol-web` executor (staged in #2163) is now recorded in the file header.

## Final evidence

All commands ran from the repository root under `env -i` with a minimal `PATH`, `CI=1`, private `HOME`, `DATA_DIR`, `TMPDIR`, `XDG_CACHE_HOME` and npm cache under `/var/tmp/conol2034-repair-UcEBH9`, each with `timeout 300s`. Dependencies were installed with `pnpm install --frozen-lockfile --ignore-scripts --store-dir /var/tmp/conol2034-repair-UcEBH9/store` (root and `tests/`). `better-sqlite3` was then rebuilt in that private install. No shared dependency was relinked.

- `node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-conol-web-2034.test.js --config tests/vitest.config.js --maxWorkers=2`: **70 passed (70)**. These are the real stored-key, pairing, encrypted SQLite and public chat/messages gateway cases for both dialects and both modes, with the selected account's cookie and strict proxy and redaction checks.
- The same runner with `--maxWorkers=2` over the existing Conol and web-session suites passed **525 (10 files)**: `conol-web-provider`, `arch-c2311`, `web-session-redirects`, `review-w-websession-proxy`, `review-x-executor-send-3`, `web-session-executor-base`, `review-x-sse-final`, `provider-registration-web-batch-c`, `provider-registration-web-batch-c-routes` and `provider-cookie-import-contracts`.
- `node node_modules/eslint/bin/eslint.js` on the executor and test file exited 0. `node scripts/build-anti-slop-plugin.mjs` and `node scripts/check-anti-slop.mjs` exited 0 (one `no-runtime-typeof` diagnostic was fixed with `isRecord`). The generated bundle is unchanged.

Logs: `/var/tmp/conol2034-repair-UcEBH9/evidence/{before,final-focused,final-related,eslint,slop}.log`. The full inventory, browser, e2e, Docker and live-provider runs were out of scope and were not run.

## Remaining mock-only limitations

- Vendor frames are synthetic. The completion markers (`[DONE]`, `type: "done"`, the final `assistant` event) come from the existing local fixtures and the ported executor. No frozen Conol wire capture was available to confirm them, and live stream framing, keep-alive behaviour and session lifetime are not established.
- The rule that 4xx submission refusals are safe and 5xx submissions are uncertain is a local policy. It matches the sibling poe-web and notion-web repairs, not observed Conol behaviour.
- Accounting registration of the outcome-unknown terminal is owned by the shared consumer and was not changed or re-verified here beyond these suites.
