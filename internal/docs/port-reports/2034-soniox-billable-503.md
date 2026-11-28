# #2034 Soniox billable 503 is uncertain accepted work

Scope: the staged, unregistered `native-soniox-tts-stt` module only. Base: integration commit
`ac2ff4f4e1efec0fd208caa816f110066e4b6b1f`. Refs #2034 and #2689. This defect is in staged code that
production does not import, so no production loss is shown or claimed.

## Finding

`refusal` in `open-sse/services/providerParity/native-soniox-tts-stt/http.js` gave every 5xx except 503 an
`acceptedJob` on a billable step. A 503 to the speech POST or the transcription job create returned a plain
refusal. In the shared account loop (`runMediaAccounts`), a plain 503 is an account failure, so the same text
or audio was sent again on the next account, and nothing was recorded for the first send.

Nothing in the module's attributed sources says a Soniox 503 means the request was not processed or is not
billed. No vendor billing page was consulted for this change, so the classification is the conservative one,
not a statement about how Soniox bills. The earlier
[native audio 503 report](native-audio-503-contract.md) uses the same rule where no such guarantee exists.

## Behavior

| Request | 503 result | `acceptedJob` | Account loop |
|---|---|---|---|
| Speech POST | status 503 | `submit-unknown`, cost unknown | one receipt on the sending account, no next account |
| Transcription job create | status 503 | `submit-unknown`, cost unknown, no job id | the same |
| File upload (bills nothing) | status 503 | none | unchanged: may move to the next account |
| Status read | transient | none | unchanged: the same job is read again inside the deadline |
| Transcript read | status 503 | `accepted` with the job id (existing job tracking) | unchanged |

- A 429 stays a plain refusal on every step.
- Other statuses, redirects, aborts, timeouts and transport errors keep their classification.
- Retry metadata is unchanged. A `Retry-After` is kept (`resetsAtMs`, `rateLimitEvidence`, response header)
  only when it parses to a future reset no further away than `MAX_RATE_LIMIT_COOLDOWN_MS`. Anything else is
  dropped.
- The refusal body is still drained to at most 16 KiB under a 2 s bound and is never quoted. A caller abort
  or a stall during the drain releases the body and still returns the 503 with `acceptedJob`.
- The module has no discovery or other free GET besides the status and transcript reads. The staged
  `validateUrl` is metadata; the module never requests it.

The code change is in `refusal` only. `stt.js` and `tts.js` are unchanged. In
[the module report](native-soniox-tts-stt.md), two statements that excluded 503 are corrected.

## Tests

`tests/unit/soniox-billable-503-uncertain-2034.test.js` (40 tests) uses the adapters' default transport, the
real `proxyAwareFetch`, with the physical send mocked through `__setOriginalFetchForTesting`.

- Adapter level, speech and job create: one send through the proxy or directly, kept and dropped
  `Retry-After` values, a caller cancel and a stall while the 503 body is open, redaction, and the 429 control.
- The upload, status read and transcript read behavior in the table.
- Route level: the real `handleTts` and `handleStt`, account loop, account selection, account health and
  SQLite usage ledger with two accounts. A billable 503 sends once with the first account's key, returns the
  accepted-job header and `Retry-After`, writes exactly one unknown-cost receipt on that account, and locks
  only that account. A cancelled or stalled 503 body gives the same single send and receipt. A 429 and an
  upload 503 still move to the second account, which shows the fixture can fail over.

The original suite `tests/unit/native-soniox-tts-stt.test.js` and the replay suite
`tests/unit/soniox-tts-stt-default-transport-replay-2034.test.js` are unchanged. Neither expected a billable
503 to lack `acceptedJob`; the only 503 in them is a status read.

| Run | New suite | Original suite | Replay suite |
|---|---|---|---|
| Base source | 30 failed, 10 passed | 67 passed | 31 passed |
| With fix | 40 passed | 67 passed | 31 passed |

The 30 base failures are the billable 503 cases: 24 at adapter level and 6 through the routes. On base, the
route cases either sent the request again on the second account or, after a caller cancel, answered 499. The
10 base passes are behavior that must not change, plus the `Retry-After` ceiling case.

Runs used Node 24.22.3 and pnpm 12.18.0, `--maxWorkers=2`, `env -i`, private `/var/tmp` HOME, DATA_DIR,
TMPDIR, caches and pnpm store, and a frozen-lockfile install. No full suite, build, browser or e2e run was
made.

## Limits

- All sends are mocks: no live Soniox call, real proxy or socket. This does not show how Soniox answers or
  bills a 503. It prevents a second dispatch; it does not show that duplicate billing happened.
- The route tests add the unregistered wiring inside the test file only: a `TTS_ADAPTERS` entry, a
  `handleSttCore` branch, a provider entry and model parsing. They show how the real account loop treats these
  results, not that Soniox is registered. The real registration step needs its own checks.
- Combo fallback was not run. The test asserts only the accepted-job response header that stops it.
- The shared account loop does not pass `resetsAtMs` from these results to account health, so the lock on the
  sending account follows the shared cooldown policy. That is shared code and is unchanged here.
- Because a billable 503 is no longer retried on another account, a request that Soniox did in fact reject
  now returns 503 to the client, which can decide whether to retry.
