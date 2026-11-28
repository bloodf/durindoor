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

## Open conflict with two older assertions

Two older cases require the previous behavior. Both files are left byte-identical, so both cases **fail** on the fixed tree:

| File and line | Case | Assertion |
| --- | --- | --- |
| `tests/unit/native-hyperbolic-tts.test.js:242` | `keeps a bounded Retry-After on 429 and 503` | `expect(unavailable.acceptedJob).toBeUndefined()` |
| `tests/unit/hyperbolic-tts-default-transport-replay-2034.test.js:217` | `sends once on a proxied 500 (unknown outcome) and a proxied 503 (refused, no accepted work)` | `expect(busy.acceptedJob).toBeUndefined()` |

The assertions that precede each of these in the same case pass. The 429 assertion at line 241 of the first file passes. In the first file, the leak check on the 429 result comes after the failing line, so it no longer runs there. The new suite runs a leak check on both a 429 and a 503 result.

`tests/__baseline__/known-fails.txt` is empty, so these two failures block the test gate until the two expectations are changed to require the `submit-unknown` job. That change needs the owner of those files to allow it. It is not part of this patch.

## Limits

- All transports are mocked. Nothing here says how the live Hyperbolic service or a real proxy behaves, or whether Hyperbolic bills a 503.
- The account-loop block wires the unregistered provider in for that file only: it adds the adapter to `TTS_ADAPTERS`, adds the `tts` service kind to the in-memory provider entry and stubs the model-kind check. It is not evidence about registration.
- Combo fallback is not run here. The suite checks only that the response carries the header that stops it.
- The full suite, browser, e2e, Docker and live runs were not executed.
