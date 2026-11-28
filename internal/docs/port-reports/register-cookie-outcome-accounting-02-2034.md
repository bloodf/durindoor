# Selected cookie providers: one unknown-cost receipt (#2034)

Status: local accounting is in place for the nine selected providers. The own suite
passes. Two protected checks were left unchanged and fail where they still forbid
that receipt; the counts are in Validation. A receipt is a possible-billing
marker for transport the tests mock. It is not a measured charge, and it is not evidence
that a live vendor accepted the turn.

Account-access live acceptance is waived by Heitor on 2026-11-28. That waiver is not a
pass. No browser session, live vendor call, or real credential was used.

## Source

Frozen source cutoff: 2026-11-27T23:49:25.752045Z. Worktree base:
`562971726cc962f118f86d1e6fb535c4546db0bd`. Source git used
`GIT_NO_LAZY_FETCH=1` and `GIT_OPTIONAL_LOCKS=0`. No newer upstream source was fetched.

This reuses DurinDoor's existing MiniMax / Tencent / MaxAI `saveRequestUsage` row.
Existing DurinDoor/9router and OmniRoute provenance and MIT licensing are retained.
No new vendor implementation was copied.

## What the hook trusts

`open-sse/handlers/chatCore.js` keeps Tencent and MaxAI on their accepted-body path
(`cookieAccepted`). The nine providers sit in `COOKIE_OUTCOME_RECEIPT_PROVIDERS` and
use a separate `selectedAccepted` flag. They are not added to the accepted-body or
outcome-unknown code sets.

The only selector is executor evidence already on the result or the thrown error:
`claudeRequestScoped === true`. Client bodies, headers, and error codes do not create
a receipt. The forged-marker fallback case in the own suite still rotates to the second
account and writes no unknown row for the refusal.

`recordCookieUnknown` is request-local. One turn stores one row:

- `cost: null`
- `status: "error"`
- `costStatus`, `outcome`, and `tokenStatus`: `"unknown"`
- `costSource`: `${provider}-unknown-outcome`
- token columns `0/0`, marked unmeasured in metadata
- `apiKeyId` of the admitted key

The raw API key string is left off this receipt. `apiKeyId` still attributes the row.
Tencent, MaxAI, and MiniMax keep the previous `apiKey` argument. MiniMax still uses
`costSource: "minimax-unknown-outcome"`. A coherent finish still takes the ordinary
usage row. Streaming success sets `upstreamPartialOutput` only for the existing
Tencent/MaxAI accepted-body path.

Setup, auth, local refusal, and a proven-unsent send leave `claudeRequestScoped` false
and write no receipt. Explicit 401/403/429 stay ordinary fallback. PromptQL poll GETs
are extra HTTP on the same turn, not a second receipt.

## Providers

| Provider | Uncertain billable turn | No receipt |
| --- | --- | --- |
| blackbox-web | chat POST after session prep: 5xx, HTML, malformed, reset, stall, partial, abort after send | session probe, local prework, 401/403/429 |
| yuanbao-web | message POST after create | create, 401/403/429 |
| tinycms-web | chat POST after ipify and challenge | prep and challenge, 401/403 |
| notrack-web | `/api/dispatch` after the send | proven-unsent strict-pool miss, 401/403/429 |
| notion-web | `runInferenceTranscript` | spaces/models setup, proven-unsent connect |
| poe-web | the single GraphQL POST | 401/403/redirect session expiry, abort during send |
| promptql | `StartThreadRoomless` / `StartThreadWithModel` | token exchange, catalog, poll-only, unmarked abort |
| muse-spark-web | socket close after the prompt send, both dialects and modes | GraphQL 401 warmup, local refresh refusal, default 501 guard |
| conol-web | post-submit 5xx, poll HTML/malformed/partial/stall/reset/deadline | session and model prework, message 401/403, unmarked abort after submit |

Muse uses the executor's test socket double. That is not a browser and not a live
Meta session.

## Missing executor markers

Two aborts can leave the process after a physical send and still carry no
`claudeRequestScoped`. This batch does not edit executors, so those paths stay
unmarked and the hook writes zero unknown receipts. The own suite locks that in.

- `open-sse/executors/promptql.js` lines 214-218. After `uncertainWork` is set, an
  aborted signal rethrows `AbortError` before `error(..., uncertainWork)`. Repro in
  the own suite: abort inside `StartThreadRoomless`. One GraphQL send, zero unknown
  rows.
- `open-sse/executors/conol-web.js` line 60. After `submitted` is true, an aborted
  signal is rethrown. Repro: abort inside `POST /messages`. One message POST, zero
  unknown rows.

## Protected assertions left as written

`tests/unit/cookie-flow-notrack-web-2034.test.js` is not part of this diff. Its
"answers %s once" case still expects `saveRequestUsage` never to be called. The hook
writes one `notrack-web-unknown-outcome` row for that billable send, so those cases
fail at the original `not.toHaveBeenCalled()` check. One physical POST, the fixed
public error, and the 401/429 fallback stay as the file already asserts them.

`tests/unit/blackbox-safe-prework-fallback-2034.test.js` keeps its original post-chat
line: no usage row whose status is not `error` or whose `costStatus` is `unknown`.
A's session probe still writes nothing, and that part passes. B's chat failure writes
one unknown error row, so the five "keeps B's chat %s terminal" cases fail on that
unchanged line. Pin, key scope, abort-during-probe, and the other zero-receipt
checks stay in the file and pass.

`tests/unit/blackbox-prework-fallback-redaction-2034.test.js` is untouched. It failed
while the receipt still carried the raw API key in the `saveRequestUsage` argument.
Omitting that secret makes the same eight cases pass. Socket text stays out of the
client body, the console, and the usage argument.

`tests/unit/cookie-flow-blackbox-web-2034.test.js` (69),
`tests/unit/cookie-flow-yuanbao-web-2034.test.js` (81), and
`tests/unit/cookie-flow-tinycms-web-2034.test.js` (85) are untouched and pass.

## Own suite

`tests/unit/register-cookie-outcome-accounting-02-2034.test.js` has 92 cases. It drives
the real public OpenAI Chat Completions and Anthropic Messages routes, two imported
accounts, strict proxy dispatchers, the executors, `saveRequestUsage`, and private
SQLite. Vendor transport is synthetic. History is read from raw SQLite.

Eight HTTP providers each cover 502, reset, malformed, partial, stall, buffered and
streamed success, sibling fallback after 401, and setup/proven-unsent. PromptQL and
Conol add a poll failure that still produces one receipt. Each provider also runs two
pinned accounts at once and expects two distinct unknown rows. Muse covers socket
failure, a finished socket reply, GraphQL refusal, local refresh refusal, and the
default 501 guard. Cancellation covers the marked Blackbox abort and the two unmarked
aborts above.

## Validation

Every command used `env -i` with explicit `PATH`, `LANG=C.UTF-8`, `CI=true`, a private
`HOME` / `DATA_DIR` / `TMPDIR` / cache under `/var/tmp`, and `timeout` under 300s.
Vitest 4.1.12, `--maxWorkers=2`, from `tests/` via `node node_modules/vitest/vitest.mjs`.
No install. The borrowed `node_modules` link was not modified. The anti-slop bundle
rewrite was restored and is not part of the diff.

| Suite | Result |
| --- | --- |
| `register-cookie-outcome-accounting-02-2034.test.js` | 92 passed |
| `cookie-flow-blackbox-web-2034.test.js` | 69 passed |
| `cookie-flow-yuanbao-web-2034.test.js` | 81 passed |
| `cookie-flow-tinycms-web-2034.test.js` | 85 passed |
| `cookie-flow-notrack-web-2034.test.js` | 24 failed, 47 passed (file unchanged; unknown receipt vs `not.toHaveBeenCalled()`) |
| `blackbox-safe-prework-fallback-2034.test.js` | 5 failed, 19 passed (file unchanged; post-chat unknown row vs the original empty filter) |
| `blackbox-prework-fallback-redaction-2034.test.js` | 8 passed |
| `cookie-flow-notion-web-2034.test.js` | 34 passed |
| `cookie-flow-poe-web-2034.test.js` | 101 passed |
| `cookie-flow-promptql-2034.test.js` | 175 passed |
| `cookie-flow-muse-spark-web-2034.test.js` | 44 passed |
| `complete-muse-session-lifecycle-2034.test.js` | 26 passed |
| `cookie-flow-conol-web-2034.test.js` | 70 passed |
| `complete-cookie-unknown-cost-accounting-2034.test.js` | 74 passed |
| `cookie-flow-tencent-aistudio-web-2034.test.js` | 33 passed |
| `cookie-flow-maxai-2034.test.js` | 44 passed |
| `fix-maxai-credential-tuple-2034.test.js` | 15 passed |
| `maxai-provider.test.js` | 13 passed |
| `minimax-code-provider.test.js` | 29 passed |
| `minimax-code-budget.test.js` | 33 passed |
| `provider-signin-minimax-code-parity.test.js` | 40 passed |

`node scripts/build-anti-slop-plugin.mjs && node scripts/check-anti-slop.mjs`: exit 0,
0 diagnostics across 3757 files. `eslint` on `open-sse/handlers/chatCore.js` and
`tests/unit/register-cookie-outcome-accounting-02-2034.test.js`: exit 0.
`git diff --check` on the owned files: exit 0. The NoTrack and Blackbox safe
files match the parent and were not edited.

No full inventory, `test:ci`, local-ci, build, browser, e2e, or Docker run. No push,
merge, or live acceptance.

## Limits

- Mocked transport only. The owner waiver does not convert these results into live
  acceptance.
- PromptQL and Conol aborts after the billable send stay unmarked in the executors
  cited above, so they have no unknown receipt until those units set
  `claudeRequestScoped`.
- The Tencent/MaxAI stream settlement microtask is unchanged.
- Two protected checks still reject the receipt and were not edited.
  `cookie-flow-notrack-web-2034.test.js` forbids any `saveRequestUsage` call on an
  unusable dispatch body. `blackbox-safe-prework-fallback-2034.test.js` forbids an
  unknown-cost row after B's chat fails. The hook still writes that one row. The
  own suite is where that row is proved.
