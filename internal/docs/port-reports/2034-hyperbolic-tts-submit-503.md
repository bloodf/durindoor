# #2034 Hyperbolic TTS: a submit 503 is uncertain accepted work

Refs #2034 and #2689. Scope: the staged, unregistered `native-hyperbolic-tts` module only. No shared code, registry or registration change. The module is not registered, so this is a defect in staged code, not an observed production loss.

## Finding

`refusal()` in `http.js` marked every 5xx as uncertain except 503. A 503 on the billable speech `POST` had no `acceptedJob`. The `/v1/audio/speech` account loop uses `acceptedJob` to decide whether to stop. Without it, the loop moved on and sent the same text on the next account, although Hyperbolic may have processed, and may bill, the first request. Nothing in the pinned source says that a 503 proves the work was not done.

## Behavior

The speech submit is the only request this module sends. It has no upload, status, result or discovery request, so there is no free path to treat differently.

| Answer to the submit | Result status | `Retry-After` | `acceptedJob` |
| --- | --- | --- | --- |
| 503 | 503 | kept when bounded | `submit-unknown`, unknown cost |
| other 5xx | 502 | not kept | `submit-unknown`, unknown cost (unchanged) |
| 429 | 429 | kept when bounded | none (unchanged) |
| 400, 401, 402, 403 and other 4xx | unchanged | not kept | none (unchanged) |

- A bounded `Retry-After` is delta seconds or a future date at most seven days ahead. A missing, negative, unreadable, past or longer value is dropped; the job is still recorded.
- The error body is drained to at most 16 KiB for 2 s and never quoted. A stalled body, a failing body or a caller abort during the drain does not change the classification and does not send again.
- At the account loop, the 503 is recorded once on the selected connection, the response carries `x-durindoor-accepted-job`, and no other account is tried.
- The selected account is still marked unavailable by the existing account-health step, which runs before the receipt. This change does not touch it.
- The transport replay guard (`noTransportReplay`) is unchanged.

## Evidence

Suite: `tests/unit/hyperbolic-tts-submit-503-accepted-job-2034.test.js` (20 tests). It runs the real adapter, default transport and `proxyAwareFetch` with the physical fetch replaced. Its account-loop block also runs the real speech handler, account selection, account-health marking and usage ledger on a private temporary data directory. A second answer is queued behind each first one, so a resend is visible.

| Tree | New suite |
| --- | --- |
| Base (`ac2ff4f4e1e`, suite added, product untouched) | 7 passed, **13 failed**. Eleven adapter cases found no `acceptedJob`. In the account loop, the 503 submit was sent again on the second account, and a cancel during the 503 body ended as 499 instead of the recorded 503. |
| Fixed | 20 passed |

The seven cases that pass on both trees are the 429 and 4xx refusals and the control that shows the same loop does fail over after a 429.

## Approved assertion migration

The parent approved replacing the two older 503 absence assertions with positive `submit-unknown`, `cost: null`, and `costStatus: "unknown"` checks, and updating the default-transport case title. The 429 expectation and all other assertions and cases remain unchanged. The original source fix remains the first commit; this migration is separate.

With that exception applied, the affected suites pass together: `native-hyperbolic-tts.test.js` 52 tests, `hyperbolic-tts-default-transport-replay-2034.test.js` 16 tests, and `hyperbolic-tts-submit-503-accepted-job-2034.test.js` 20 tests, for 88 passed. The new regression suite was also rerun with the pre-fix `http.js`: 13 failed and 7 passed; restoring the fix produced 20 passed. Both runs used private temporary HOME, DATA_DIR, TMPDIR and cache directories, no credentials, and at most two workers.

## Limits

- All transports are mocked. Nothing here says how the live Hyperbolic service or a real proxy behaves, or whether Hyperbolic bills a 503.
- The account-loop block wires the unregistered provider in for that file only: it adds the adapter to `TTS_ADAPTERS`, adds the `tts` service kind to the in-memory provider entry and stubs the model-kind check. It is not evidence about registration.
- Combo fallback is not run here. The suite checks only that the response carries the header that stops it.
- The full suite, browser, e2e, Docker and live runs were not executed.
