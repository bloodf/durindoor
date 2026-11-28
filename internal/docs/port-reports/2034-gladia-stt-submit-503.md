# #2034 Gladia STT billable submit 503 accounting

Scope: the staged, unregistered `native-gladia-stt` module only. This change registers, activates and publishes nothing.

## Base

- Implementation base: integration commit `ac2ff4f4e1efec0fd208caa816f110066e4b6b1f`.
- The Gladia module, its two earlier suites and its two earlier reports at that base have no diff against the reviewed STT candidate `9c55eef81963b0775db5c017c2d501e07688b7b9`.

## Finding (reproduced)

An independent review of the candidate found that `refusal` in `http.js` left 503 out of accepted-job accounting. The 5xx branch skipped it (`status >= 500 && status !== 503`), and the shared 429/503 branch returned a plain error. A 503 from the billable `POST /v2/pre-recorded` therefore looked safe to retry. At the transcription route's account loop, the same audio was then uploaded and submitted again on the next account. Once the module is activated, a job that Gladia had already taken could run twice, with nothing recorded for the first account.

Nothing in the source or the module shows that a Gladia 503 means the job was refused unprocessed. The outcome is unknown.

## Behavior

| Answer | `acceptedJob` | Status and Retry-After |
| --- | --- | --- |
| Job submit 503 | `submit-unknown`, cost unknown, no job id | 503; a usable Retry-After is kept |
| Job submit other 5xx | `submit-unknown` (unchanged) | 502 (unchanged) |
| Job submit 429 | none (unchanged) | 429; a usable Retry-After is kept |
| File upload 503 | none (unchanged) | 503; a usable Retry-After is kept |
| Result poll 503 | none for the 503 itself (unchanged) | The poll repeats inside the window. If the window ends, the created job is recorded as `poll-timeout` with its id (unchanged) |

- A usable Retry-After is a number of seconds or an HTTP date that lies in the future and at most `MAX_RATE_LIMIT_COOLDOWN_MS` (seven days) ahead. Any other value is dropped, and the result is still an accepted job.
- The body of a refused answer is never quoted, parsed for a job, or polled. A job id or `result_url` inside a 503 body is ignored.
- With `acceptedJob` set, the existing STT account loop (`src/sse/handlers/stt.js`) records one unknown-cost receipt on the selected connection and returns the 503 with the accepted-job header, so a combo does not send the audio to another model. It does not try another account. As with other accepted-job failures, the selected account is still marked unavailable, except when the caller has already left.
- Gladia has no model discovery. Its models are static, so there is no discovery request to classify. `refusal` with `billable: false` adds no marker.

## Change

- `http.js` `refusal`: the 503 branch now goes through the existing `maybeAccepted` helper, which adds the marker only when `billable` is true. The JSDoc states the behavior.
- `native-gladia-stt.md`: corrected the two statements that left 503 out of accepted-job accounting.
- New suite `tests/unit/gladia-stt-submit-503-accounting-2034.test.js` (27 tests).
- No change to transport, deadlines, poll handling, registration or shared code. The protected `tests/unit/native-gladia-stt.test.js` is byte-identical (sha256 `49328ce14301cf399356ff8d5e503c5847334fe3d4a948bf5fa44c732cecf7e5`). Neither earlier suite expects a submit 503 to be unmarked, so there was no conflict.

## Evidence

Dependencies were installed with `pnpm install --frozen-lockfile` (root and `tests/`) under `env -i`, with a private HOME, DATA_DIR, TMPDIR, caches and pnpm store, and no credentials. Tests ran from `tests/` with `vitest run --maxWorkers=2` on the new suite, the protected suite and the replay suite.

- Before the new suite was added, with the product unmodified: the two earlier suites passed, 59 of 59.
- New suite against the unmodified product: 20 failed, 7 passed. The account-loop case recorded `upload:proxyA`, `create:proxyA`, then `upload:proxyB`, `create:proxyB`, `poll:proxyB`. The 7 that passed cover behavior this change leaves alone.
- With the fix: 86 of 86 passed (27 new, 40 protected, 19 replay).

The new suite sends through the adapter's default transport, the real `proxyAwareFetch`, with the physical fetch and proxy dispatchers mocked. It covers one send with and without a proxy, with no proxy-to-direct or next-account resend; several 503 body shapes; Retry-After bounds; and stalled 503 bodies that end by the drain limit, a caller abort or the submit deadline. The route cases run the real `handleStt`, the account loop and the accepted-job recorder.

## Limits

- This is mock evidence only. No socket or live provider was used. It says nothing about whether Gladia processes or bills a job it answers with 503.
- Gladia is not registered. The route cases stand in for registration with a mocked `gladia` provider entry and a mocked `handleSttCore` branch that calls the real adapter, as `registration.json` describes. They do not prove the real registration.
- Account selection, account health and ledger persistence (`saveRequestUsage`) are mocks. "One receipt" means one call to the persistence function, not a database row.
- Unchanged: the refused body is drained for up to 2 s, bounded by the caller's signal. A submit deadline that expires during the drain does not shorten it. The submit is still not resent.
- Not run: the full suite, browser, e2e or live tests. Assembly, the full reduced gate and independent review are separate steps.

Refs #2034 and #2689.
