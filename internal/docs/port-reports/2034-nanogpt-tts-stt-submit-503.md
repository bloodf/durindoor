# #2034 NanoGPT TTS/STT submit 503 is uncertain accepted work

Refs #2034, #2689. Scope: the staged, unregistered `native-nanogpt-tts-stt` module only. Nothing is registered or activated.

**Status: blocked.** The source change is complete, but three older assertions still require the old behavior and fail with it. See [Open conflict](#open-conflict).

## Defect

Base: `ac2ff4f4e1efec0fd208caa816f110066e4b6b1f`. `refusal` (`open-sse/services/providerParity/native-nanogpt-tts-stt/http.js`) left 503 out of the "5xx means unknown outcome" rule, so a speech or transcription 503 carried no `acceptedJob`. In `runMediaAccounts`, such a result is eligible for account fallback, so the same billable POST would be sent again with the next account's key. A temporary probe on base showed exactly that for both modalities: one send on account A, a second on account B, and no receipt.

This is a defect in staged code. No production route reaches the module, so it is not evidence of any real charge or loss. Nothing here shows whether NanoGPT does work or bills before it answers 503; the change is made because nothing shows that it does not.

## Behavior

The module makes two requests, the speech POST and the transcription POST. Both can bill. It has no upload, status, result or discovery request, and its model lists are static.

| Answer to a submit | Status returned | `acceptedJob` |
| - | - | - |
| 503 | 503, with a bounded `Retry-After` | yes: `submit-unknown`, `cost: null`, `costStatus: "unknown"`, `costSource: "accepted-job"` |
| Other 5xx | 502 | yes (unchanged) |
| 429 | 429, with a bounded `Retry-After` | no (unchanged) |
| 400, 401, 402, 403, 404 | unchanged | no (unchanged) |
| Nothing sent (local refusal, no key, caller already gone) | unchanged | no (unchanged) |

- `Retry-After` is read as before: seconds or an HTTP date. A value that is missing, malformed, past or more than seven days ahead sets no reset. It is dropped, not clamped.
- NanoGPT's body is never quoted. It is drained up to 16 KiB under the existing 2 s bound. A caller abort during the drain cancels the body, and the result is still the 503 accepted job.
- Account health is still updated with status 503. The accepted job ends the account loop, so the receipt belongs to the account that sent the request.
- Redirects, timeouts, aborts, lost 2xx results, error envelopes and the no-replay default transport are unchanged.

The change is in `refusal`: the 503 result is wrapped in `withAcceptedJob(..., "submit-unknown")`. JSDoc on `refusal` and `sendOnce` states that both serve billable submits only. A future request that cannot bill needs its own classification. One line of [native-nanogpt-tts-stt.md](native-nanogpt-tts-stt.md) is updated to match.

## Open conflict

These assertions require `acceptedJob` to be `undefined` on a submit 503. Both files are left byte identical.

| File | Line | Case | Failures |
| - | - | - | - |
| `tests/unit/native-nanogpt-tts-stt.test.js` | 261 | "keeps a bounded Retry-After on 429 and 503" | 1 (TTS) |
| `tests/unit/nanogpt-tts-stt-default-transport-replay-2034.test.js` | 304 | "keeps the 503 refusal free of accepted work and the 500 refusal unknown, each sent once" | 2 (TTS and STT) |

No change can both attach the marker on these calls and keep these assertions true. Both files call the original-subset factories. Marking only the documented-format adapters was not done: it would leave the same replay in the exported original adapters.

To resolve it, whoever owns those suites needs to allow the two assertions to expect the unknown-cost `submit-unknown` job, and the replay case title to say so. As a check, a throwaway copy of the export replaced only line 261 and line 304 with that expectation: all 229 tests in the four suites passed, so no other assertion is hidden behind the failing ones. That edit was not made in this branch. Until the conflict is resolved this branch must not be treated as passing.

## Tests

`tests/unit/nanogpt-tts-stt-submit-503-2034.test.js` (new, 62 cases, both modalities). It runs the adapters on their default transport, the real `proxyAwareFetch`, with a mocked physical fetch and fixture proxy dispatchers. It covers:

- original and documented default adapters: one send through a legacy non-strict proxy with a second answer queued, so no proxy-to-direct replay; and one direct send without a proxy;
- absent, empty, JSON, malformed, HTML and oversized 503 bodies, with no key or body text in the result;
- `Retry-After` in seconds, as a date, at the seven-day bound, and eight unusable values;
- a caller abort during a stalled 503 body, and a stalled body ended by the drain bound: one send, body cancelled;
- the real `runMediaAccounts`: one receipt on the first account with no second selection, and, after a 429 on the first account, one receipt on the second;
- plain 429 account fallback, definite 4xx refusals, and cases where nothing is sent.

## Results

Run on a private export of the base commit with its own frozen-lockfile installs (`--ignore-scripts`), a private pnpm store, an emptied environment with private `HOME`, `DATA_DIR`, `TMPDIR` and caches, Node 24.22.3, and 2 workers.

| Run | Result |
| - | - |
| Three older suites on base | 167/167 pass |
| New suite on base `http.js` | 48 fail, 14 pass (the 14 cover behavior that must not change) |
| New suite with the change | 62/62 pass |
| All four suites with the change | 226 pass, 3 fail: only the assertions in [Open conflict](#open-conflict) |
| `eslint` on `http.js` and the new test | clean |

Older suite SHA-256, unchanged:

- `native-nanogpt-tts-stt.test.js`: `12aa3dbca36723c111af6492b4ed99278e32abc49c16aa524ae06938c42174cc`
- `nanogpt-native-audio-formats.test.js`: `dd7798758c8f73d71f776853d367b6c032b512bd98cd57aa842f7d8d855a5651`
- `nanogpt-tts-stt-default-transport-replay-2034.test.js`: `cf36ed7cc289e7b4293ea7ed63da17e18ab0b4966098c83c58fa209e92d31300`

## Limits

- Staged code and mocks only. No socket, live provider, account or paid call was used.
- The account-loop cases run the real `runMediaAccounts`. Account selection, account health and the receipt writer are stubs; the receipt rule copies the one in `src/sse/handlers/tts.js` and `stt.js`. The routes themselves, the usage database and combo routing were not run, because the module is not registered.
- No full suite, build, typecheck, oxlint, browser or end-to-end run. Review and the gate are separate.
