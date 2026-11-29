# #2034 Rev AI STT submit 503 is uncertain accepted work

Refs #2034 and #2689.

## Scope

The staged, unregistered `native-revai-stt` adapter only. There is no registry, catalog, map, shared handler or public change, and the adapter is still not activated.

## Defect

An independent review of recovery candidate `9c55eef81963b0775db5c017c2d501e07688b7b9` found that `refusal` in `open-sse/services/providerParity/native-revai-stt/http.js` excluded 503 from accepted work. A 503 answer to the billable job submit therefore carried no `acceptedJob`. Once the adapter was activated, the STT account loop would treat a job that Rev AI might have taken as safe to send again on the next account.

## Behavior

| Request answered with 503 or 429 | Status | `Retry-After` | `acceptedJob` |
| --- | --- | --- | --- |
| Job submit, 503 | 503 | kept when usable | `submit-unknown`, cost unknown, no job id |
| Job submit, 429 | 429 | kept when usable | none |
| Non-billable `sendOnce` or `refusal`, 503 | 503 | kept when usable | none |
| Status read, 503 | read again inside the deadline | not used | none from the 503 |
| Transcript read, 503 | 503 | kept when usable | the existing `accepted` record with the job id |

- "Usable" is unchanged: `parseRateLimitEvidence` takes delta seconds or an HTTP date, at most seven days ahead and at most 128 characters. Any other value is dropped.
- Rev AI's body is never quoted. It is drained within 16 KiB and 2 s. A cancelled, stalled or broken body still ends as the same marked 503, with no second send. A caller who cancels while the body drains gets the 503, not a 499.
- Rev AI has no separate media upload and no network model discovery.
- In the account loop, `src/sse/handlers/stt.js` already records `acceptedJob` once on the selected connection, sets the accepted-job response header and returns without trying another account. It needed no change. The account-health writer still runs for that account first.
- Trade-off: a 503 that Rev AI sent before doing any work is no longer retried on another account. It is recorded with unknown cost. Nothing here shows whether Rev AI processes or bills a submit that it answers with 503.

## Change

`refusal` now passes the 503 result through the existing `maybeAccepted` helper, so only a billable step is marked. The JSDoc on `refusal` states the rule. Two lines in `native-revai-stt.md` that described the old behavior are corrected.

## Tests

New suite: `tests/unit/revai-stt-submit-503-2034.test.js` (22 tests).

- The adapter cases run the real adapter on its default `proxyAwareFetch` transport, over a mocked physical fetch.
- The account-loop cases run the real `handleStt`, `runMediaAccounts`, account-health writer and accepted-job recorder, with two synthetic accounts and a complete success queued for any second send.
- A plain 429 control shows that the same loop does move to the second account.
- One control reads the sibling Gladia adapter, unchanged here: a 503 on its free upload carries no marker.

The existing suites are unchanged. No existing assertion expected an unmarked submit 503. The only 503 in `tests/unit/native-revai-stt.test.js` answers a status read. Its SHA-256 is still `27b93b1f602426a5125066a0e308a15dc75b8267c396c52bafd941c29bf79060`.

## Evidence

Base: `ac2ff4f4e1e`. Dependencies were installed fresh in this checkout with `--frozen-lockfile`, under `env -i`, with a private HOME, DATA_DIR, TMPDIR, caches and pnpm store under `/var/tmp`, and no credentials. Each command had a 300 s ceiling, and Vitest ran with `--maxWorkers=2` on explicitly named files.

| Run | Result |
| --- | --- |
| Original and replay suites before the change | 57 of 57 passed |
| New suite on the unfixed adapter | exit 1: 16 failed, 6 passed |
| Original, replay and new suites with the fix | exit 0: 79 of 79 passed |
| Gladia original and replay suites with the fix | exit 0: 59 of 59 passed |
| ESLint on the Rev AI module, the new suite and the original suite | exit 0 |

On the unfixed adapter, the plain-body and stalled-body account-loop cases returned 200 after the next account sent the audio again. The cancelled case selected the second account and ended as 499. The six passing tests were the controls.

The source and documentation changes to existing files also pass `git apply --cached --check` against candidate `9c55eef81963b0775db5c017c2d501e07688b7b9`, using a temporary index. No candidate ref was changed.

## Limits

- Staged code only. Production does not import the adapter.
- The account-loop cases substitute model resolution, the model-kind check, the `rev-ai` provider row and the `handleSttCore` branch described in `registration.json`. Account selection, storage and client-key resolution are synthetic. A real registration still needs its own route test.
- Mocked transport only: no socket, real proxy or live Rev AI call. The results say nothing about the live service or its billing.
- The suites were not run on the candidate tree. Dependent assembly must apply the authored patch and run its own gate.
- The root build, typecheck, full suite, browser and e2e runs were not performed.

## Outside this change

`native-gladia-stt/http.js` has the same `status !== 503` exclusion in its `refusal`, and `stt.js` uses that path for its billable job submit. This is a source reading only: it was not tested or changed here, and needs its own fix. `native-mistral-stt/http.js` already marks a submit 503.
