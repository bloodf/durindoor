# #2034 Soniox transcription polling window

Scope: the staged, unregistered `native-soniox-tts-stt` module only. Refs #2034 and #2689. Base: integration
commit `7727feb5c9c8eebb41c96d1965938ec1d8970a6e`.

This report supersedes two lines in [native-soniox-tts-stt.md](native-soniox-tts-stt.md), which this change
leaves as it was: under **Deadlines**, polling now has its own earlier end as well as the 240 s total; and
`poll-timeout` now means the poll window, the total deadline or the pass cap was reached while the job ran.

## Finding

`config.js` declares the source ceiling `SONIOX_POLL_WINDOW_MS = 120_000`, but nothing read it.
`awaitJob` in `stt.js` was bounded only by the 240 s total deadline, so a pending job was polled until then.
Its loop also had no bound of its own: with a `now` that never advanced and a `wait` that returned at once, it
did not end while the job stayed pending.

OmniRoute `c71f0065a7efe9230ec23b96a12253b050c4d7ad`, `open-sse/handlers/audioTranscription.ts`
`handleSonioxTranscription`, polls with `while (Date.now() - start < 120_000)`, waits 2 s before each status
check, and takes `start` after the create answer. It reads the transcript after the loop.

## Change

Only `stt.js` changed. `config.js`, `http.js` and the constants are unchanged.

- `awaitJob` sets `pollDeadline = min(total deadline, now() + SONIOX_POLL_WINDOW_MS)` when polling starts.
  The poll wait, each status call and each status body read end there.
- A pass is one wait and at most one status check. Passes are capped at
  `max(1, ceil(SONIOX_POLL_WINDOW_MS / pollIntervalMs))`: 60 at the source interval, which is the most checks
  the source loop can make. An interval below 1 ms, or not a number, counts as 1 ms. The cap uses the source
  window, not the total deadline, and adds no new constant. The cap ends the loop with the same
  `poll-timeout` result.
- The upload, create and transcript read use the total deadline as before.

Request shapes, result statuses and messages, accounting, and the `now`, `wait` and `pollIntervalMs` options
are unchanged.

## Effective bounds with default options

| Step | Ends at the earliest of |
|---|---|
| Upload, create | 60 s per call; 240 s total |
| Polling (all waits and status checks) | 120 s after it starts; 240 s total |
| One status check | 60 s per call; end of the poll window |
| Transcript read | 60 s per call; 240 s total |

The 240 s total starts before the upload. It does not include local request checks, which run first.

- With instant answers, status checks go out at 2 s to 118 s (59 checks). The wait that reaches 120 s sends
  nothing. The source would send one more check at that point.
- A job reported `completed` inside the window gets its transcript read even when that read ends after the
  window.
- A pending job at the end of the window returns 504 `poll-timeout`. A status check aborted by the window
  does the same.
- A status body still unread at the end of the window returns 502 `poll-failed`. That is the result the total
  deadline already gave for this case.
- Both keep the job id with unknown cost in `acceptedJob`. The job is never created again.
- Unchanged: when Soniox reports `status: "error"`, the 502 carries no `acceptedJob`. The original suite pins
  this.
- With an injected `wait` that returns early, or a `now` that stands still, the pass cap can end polling before
  120 s of clock time. A real timer that fires slightly early could also let it do so by a few milliseconds.
- The pass cap does not bound an injected `wait` that never settles. The default `wait` settles on its timer or
  on abort.
- The body of a refused status answer is drained under its own 2 s timer. The call's abort signal still fires
  at the end of the window. Whether that ends the drain depends on the transport, and no test covers it.

## Evidence

Test file: `tests/unit/soniox-stt-poll-window-2034.test.js` (26 tests). It uses an injected transport
with either an injected clock and `wait`, or Vitest fake timers with the default `wait` and `now`. After 500
status checks the transport answers with an unknown state, so an unbounded loop fails a test instead of
hanging the run.

| Source | New suite | Original suite | Transport replay suite |
|---|---|---|---|
| Base `stt.js` | 15 failed, 11 passed | 67 passed | 31 passed |
| With fix | 26 passed | 67 passed | 31 passed |

The original and transport replay test files are unchanged. The 11 tests that pass on base cover behavior that
the change keeps.

## Limits

These are closed mocks and fake timers. There was no live Soniox call, socket or proxy, so this shows nothing
about live acceptance or how long real jobs take. A job that needs more than 120 s of polling now returns
`poll-timeout` while it may still complete and bill, as the source's ceiling implies. The module stays staged
and unregistered.
