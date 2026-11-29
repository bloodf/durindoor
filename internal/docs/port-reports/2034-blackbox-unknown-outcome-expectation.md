# Blackbox unknown-outcome accounting expectation (#2034)

Status: the `keeps B's chat %s terminal after A's setup failed` matrix in
`tests/unit/blackbox-safe-prework-fallback-2034.test.js` held a stale assertion. It rejected the
one unknown-outcome receipt that the gateway writes for a dispatched Blackbox chat whose result
cannot be proven. That assertion is replaced with an exact, source-backed expectation for the
receipt. The runtime was not edited.

Base: `11aec893e741a8e1724ec4402aa7b7d238f3a90e`. Head: the single commit on
`orq/tp47m5/repair-blackbox-unknown-accounting-contract-2034-a1` that adds this report and the
fixture change.

## The literal first failure

The integration final-fail run at head `ee12cd6e0d59` failed on the first case of the chat matrix,
"keeps B's chat connection reset terminal after A's setup failed". The line

```js
expect(rows().filter((row) => row?.status !== "error" || row?.costStatus === "unknown")).toEqual([]);
```

expected no row at all, and the gateway had recorded one row: the selected B connection, the
admitted key id, `status: "error"`, `cost: null`, `costStatus: "unknown"`, and no raw key.
Reproduced unchanged on this base: 5 failed, 19 passed of 24. All five failures were the same
single line, one per chat-failure kind.

## Why the old assertion was stale

The receipt is the intended contract, not a regression. `internal/docs/port-reports/register-cookie-outcome-accounting-02-2034.md`
records it as "Selected cookie providers: one unknown-cost receipt", lists the Blackbox uncertain
turn as "chat POST after session prep: 5xx, HTML, malformed, reset, stall, partial, abort after
send", and names this file as a protected assertion left as written that the receipt then
contradicts.

The runtime source decides uncertain versus explicit refusal. `open-sse/executors/blackbox-web.js`
authors `claudeRequestScoped: true` only on the paths where the chat POST was sent and the answer
cannot be proven:

- line 92 `uncertain()` returns that marker with the `upstream_outcome_unknown` envelope. It is
  reached from line 99 when the billable send throws, line 105 for a non-refusal non-2xx chat
  answer, line 107 for an HTML chat answer, line 112 for a body read deadline, and line 118 for an
  empty or HTML body.
- line 28 `outcomeUnknownError()` throws the same marker when the chat body breaks mid-read. It is
  line 116.

The refusal paths stay unmarked and therefore write nothing: a 3xx, 401 or 403 chat answer becomes
`EXPIRED`, a 429 becomes a rate limit, and the text-matched refusals on line 119 use the same
unmarked shape. Line 48 `setupFailure()` marks the session-probe envelope `claudeRequestScoped:
false`, so A's setup is never billable.

`open-sse/handlers/chatCore.js` consumes that marker and nothing else. `blackbox-web` is in
`COOKIE_OUTCOME_RECEIPT_PROVIDERS` (line 396). Line 1695 records the receipt when the result is
request-scoped and not ok; line 1742 records it when a request-scoped error is thrown. Line 1448
memoizes the promise, so one turn writes one row. `recordMinimaxUnknown` (lines 1669-1684) writes
`apiKey: null` for a selected provider, `cost: null`, `costStatus: "unknown"`, `status: "error"`,
`costSource: "blackbox-web-unknown-outcome"`, zero tokens, and `meta: { outcome: "unknown",
tokenStatus: "unknown" }`.

So the five chat failures in the matrix are one uncertain dispatched case, not five kinds of
billable error, and they are not the same as an explicit refusal. Every other failure in this file
is pre-send and writes no row.

## The change

Only the rejecting line changed, in `tests/unit/blackbox-safe-prework-fallback-2034.test.js`.
The matrix now requires exactly one receipt and checks it exactly: B's connection id, the admitted
key id, `status: "error"`, `cost: null`, `costStatus: "unknown"`, the `blackbox-web` provider,
model, modality and endpoint, the `blackbox-web-unknown-outcome` source, the unknown outcome and
token markers, zero tokens, and `apiKey: null` with the raw key absent from the serialized row. It
also requires that A has no row and that no row reports a non-error status.

Every other assertion in the file is unchanged: the fixed public error, the redaction of the
socket text, the partial body, the provider detail and `cause:`, one chat send, the A-then-B
cookie and proxy order, the cancellation case, the success matrix, the both-fail matrix, the
stalled-probe cases, the key-scope case, the pin case and the three client-metadata cases. The
predicate was not relaxed into a filter that ignores unknown rows.

## Falsification

Each probe was applied to `open-sse/handlers/chatCore.js`, run, and reverted with
`git checkout --`. `git diff --stat` after the probes listed only the fixture.

| Probe | Result |
| --- | --- |
| Leak the raw key into the receipt (`apiKey: apiKey`) | 5 failed on the receipt shape |
| Disable the receipt write | 5 failed, "expected [] to have a length of 1 but got +0" |
| Mark the receipt as a success (`status: "ok"`) | 5 failed on the receipt shape |
| Drop the selected-account identity (`connectionId: null`) | 5 failed on the receipt shape |

## Evidence

Every command ran with `env -i` and an explicit `PATH`, `LANG=C.UTF-8`, `LC_ALL=C.UTF-8`,
`CI=true`, a private `HOME`, `DATA_DIR`, `TMPDIR`, npm cache and `XDG_*` under `/var/tmp/dd2034`,
`timeout -k 5s 295s`, and no credential in the environment. Vitest 4.1.12, `--maxWorkers=2`, run
from `tests/` through `node node_modules/vitest/vitest.mjs`. The native gate was run under
`taskset -c 0,1` so its `--maxWorkers=50%` resolves to at most two workers.

| Command | Result |
| --- | --- |
| owned file, before the change | 5 failed, 19 passed of 24, duration 14.36s |
| owned file, after the change | 24 passed of 24, duration 13.51s, start 16:07:19 |
| owned file plus the four related files | 5 files, 200 passed, duration 28.59s |
| `sh scripts/checks.sh unit`, scoped to the owned file and this report | exit 0, 24 passed, duration 18.62s |
| `pnpm run lint` | exit 0, 0 errors and 365 pre-existing warnings in `src`, anti-slop gate OK with 0 diagnostics across 3760 files |
| `pnpm exec eslint tests/unit/blackbox-safe-prework-fallback-2034.test.js` | exit 0 |
| `git diff --check` | clean |

The related run covers `unit/blackbox-safe-prework-fallback-2034.test.js` (24),
`unit/cookie-flow-blackbox-web-2034.test.js` (69),
`unit/blackbox-prework-fallback-redaction-2034.test.js` (8),
`unit/blackbox-web-provider.test.js` (7) and
`unit/register-cookie-outcome-accounting-02-2034.test.js` (92). The last one is the accounting
suite that already proved the receipt, so the two files now agree instead of contradicting.

No full inventory, `test:ci`, browser, e2e, Docker, live provider or real-credential run was
performed. No push, merge, or GitHub write. `node_modules` is not part of the commit.

## What remains

The NoTrack matrix in `tests/unit/cookie-flow-notrack-web-2034.test.js` still carries the same
shape of stale assertion and is owned by another agent. The accounting-02 report still describes
this file as protected and unchanged; that section is now stale and belongs to its owner. Neither
file was edited here.

Account-access live acceptance is waived by Heitor on 2026-11-28. That waiver is not a pass. The
receipt is a possible-billing marker for transport the tests mock. It is not a measured charge and
not evidence that Blackbox accepted a turn.

Refs #2034.
