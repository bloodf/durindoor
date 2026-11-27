# OmniRoute #20146 — nonpositive numeric Retry-After: disposition

Read-only disposition. No code, tests, issues, PRs or settings were changed. Probes ran offline under `env -i` with private `HOME`, `DATA_DIR`, `TMPDIR` and cache under `/var/tmp/omni20146-probe`, no credentials, 300-second ceiling.

## Identifiers

| Item | Value |
|---|---|
| Upstream PR | `cheaper-inference/OmniRoute#20146`, open, not draft, `mergeable_state: blocked` |
| Upstream title | fix(resilience): ignore nonpositive numeric Retry-After values |
| Upstream head (full SHA) | `558919c3acb2017ab7e11a3ef0823e1cbe98bfb2` (branch `fix/negative-retry-after`) |
| Upstream base | `release/v3.8.55` at `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (PR body still says `release/v3.8.54`) |
| Upstream main | `332e93b95be914b8258ff96f3514ee60b7788c4e` (2026-11-21) |
| Census head | `558919c3acb2`, matches the full SHA above |
| Target (DurinDoor) | branch `orq/tp5znk/omni-20146-retry-after-scope-a1`, HEAD `de463e2da47b46311f5a4ad439ba3cf09e025bfc` at observation time |
| Source inventory | issue `bloodf/durindoor#1073` (closed, read). Row for #20146 reads `skipped: CI not green \| not mergeable`. That is an intake status, not a port verdict |

## Source drift (recorded separately)

- Previously recorded upstream head: `1db1a99d6ac53517cafe9aa4a90a11c064e9d0a4` (`open-prs-nov25-24.md:34`, `2026-11-24-upstream-census.md:1872`).
- Head moved to `558919c3`. Commit subject is a merge of `release/v3.8.55` into `fix/negative-retry-after`. Base changed from `release/v3.8.54` to `release/v3.8.55`.
- The three PR files are byte-identical at both heads (full-file compare, `gh api contents?ref=` for each SHA):
  - `open-sse/utils/retryAfterInstant.ts`
  - `tests/unit/quota-reset-timing.test.ts`
  - `changelog.d/fixes/20146-negative-retry-after.md`
- Drift is base-merge only. The existing port disposition for the PR's code stands and is not redone.

## What upstream changes

Upstream fix is in `open-sse/utils/retryAfterInstant.ts`, function `parseRetryAfterHeader` (head lines 50–61):

- Head line 54: `if (Number.isFinite(seconds)) {` then line 55 `if (seconds <= 0) return null;`.
- Main (`332e93b`) line 54 is `if (Number.isFinite(seconds) && seconds > 0) {`. A negative numeric falls through to `Date.parse(raw)` at line 59.
- Static claim, checked directly in Node 24.22.2: `Date.parse("-3000")` = `3000-01-01T00:00:00.000Z`. So upstream main still has the bug. Not a runtime reproduction of main; main's function was not executed.

## Local state (DurinDoor)

Upstream `parseRetryAfterHeader` has no local file. The equivalent paths are:

1. **`open-sse/utils/error.js`**
   - `retryAfterReset` at lines 224–230:
     - 224–226: non-string, empty or over 128 chars returns null.
     - 227: `/^\d{1,9}$/` → `relativeReset` (217–222). `duration <= 0` returns null.
     - 228–229: any other finite number returns null, with the comment `Date.parse reads "-3000" as a year`.
     - 230: otherwise `absoluteFromIso` (212–215), bounded by `boundedAbsoluteReset` (199–202).
   - Caller `parseRateLimitEvidence` (427) at lines 452–454. Executor reset (449) takes precedence.
   - Cap: `maxDelayMs` defaults to `MAX_RATE_LIMIT_COOLDOWN_MS` = 7 days (`open-sse/config/errorConfig.js:72`).
2. **`open-sse/handlers/chatCore/githubRateLimit.js`**, lines 9–16:
   - 12: runs only when `x-ratelimit-reset` is absent.
   - 14: `/^\d{1,8}$/` → `now + seconds*1000`. Zero is not excluded here.
   - 15: non-numeric → `Date.parse`. Numeric strings are skipped.
   - Output is persisted as `providerSpecificData.lastRateLimit` on 429 (`open-sse/handlers/chatCore.js:1856`). Not used for cooldown scheduling.
3. **Port test**: `tests/unit/port-omni-20146-negative-retry-after.test.js`, present in target history (`5f1fbc9d146`). Covers `-1`, `-0`, `-3000`, `-9999`, `"  -3000  "` through `parseRateLimitEvidence` and `githubRateLimit`, plus `90` and an HTTP date. It does not cover `"0"` for `githubRateLimit`.
4. Earlier record: `open-prs-nov25-24-port-2.md:13` (row 948) says "ported in this change" for head `1db1a99`. Since the PR files are unchanged, that stands.

## Runtime probe (offline, `env -i`, Node v24.22.2)

Script in scratchpad (`omni20146-probe.mjs`), output `/var/tmp/omni20146-probe/out.json`, exit 0. Calls local exported `parseRateLimitEvidence` and `githubRateLimit`, plus upstream `parseRetryAfterHeader` (head source copied to `/var/tmp/omni20146-upstream/`, loaded as-is). Values are seconds from receipt; `null` = no cooldown or reset.

| Retry-After | local `parseRateLimitEvidence` | local `githubRateLimit` `resetAt` | upstream head `parseRetryAfterHeader` |
|---|---|---|---|
| `0` | null | **receipt time (0 s)** | null |
| `-0` | null | null | null |
| `-1`, `-3000`, `-9999` | null | null | null |
| `"  -3000  "` | null | null | null |
| `+90` | null | null | 90 |
| `90` | 90 | 90 | 90 |
| `1.5` | null | null | 2 |
| `1e3` | null | null | 1000 |
| `1000000000` | null | null | 1,000,000,000 |
| `garbage`, `90garbage` | null | null | null |
| HTTP date +90 s | 89 | 89 | 89 |
| HTTP date −1 h (past) | null | **−3601 s (past, persisted)** | null |
| HTTP date +2 d | 172799 (within 7-day cap) | 172799 | 172799 |

Notes:
- Second truncation of HTTP dates gives 89 s, not 90. Same for all three.
- Local behavior for `-3000` and `-0` matches upstream fix.
- Local `"0"` through `githubRateLimit` is the only divergence on a nonpositive value.

## Gap assessment

1. **Negative and zero numerics through the cooldown parser (`parseRateLimitEvidence`)**: no gap. Covered by the local port.
2. **`githubRateLimit` with `Retry-After: 0`**: real divergence from the PR principle. `resetAt` becomes receipt time and is persisted as `lastRateLimit` on 429. Low impact: a stored snapshot, no cooldown. Upstream PR does not touch `githubRateLimit`, so this is a local residual, not a PR-derived gap. Candidate follow-up: exclude zero at `githubRateLimit.js:14` and add `"0"` to the port test. Not done here.
3. **Positive fractional, exponent or 10-digit seconds**: local returns null where upstream accepts. Local matches RFC 7231 `delay-seconds = 1*DIGIT`. Do not port.
4. **HTTP-date cap**: local bounds by `maxDelayMs` (returns null past the cap). Upstream is unbounded. Deliberate local design. Do not port.
5. **Past HTTP date persisted by `githubRateLimit`** (−3601 s above): outside this PR. Recorded as residual only.

## Scope boundaries

- Refresh, abort, and auth-cooldown behavior are not claimed here. Census row 11 (`2026-11-27-provider-incremental-census.md:62`) says to fold into the auth cooldown unit if claimed. This report does not claim it.
- Upstream PR files were not executed; only the local exported functions and the copied upstream function were. Static evidence is not a runtime reproduction of the upstream main bug.

## Disposition

- **Upstream PR #20146 at `558919c3acb2`**: no port needed. Fix semantics already present locally at `error.js:228` and `githubRateLimit.js:13`, with the port test in history.
- **Residual**: `githubRateLimit` zero-seconds `resetAt` (gap 2). Low severity, owner decision. Next step if wanted: a one-line guard plus `"0"` test case, in a separate unit.
- **Upstream merge state**: #1073's `CI not green` row is an inventory status. Current upstream `mergeable_state` is `blocked`. Not a port verdict.

## Evidence commands

- `gh api repos/cheaper-inference/OmniRoute/pulls/20146`, `.../pulls/20146/files`, `.../contents/open-sse/utils/retryAfterInstant.ts?ref=<sha>` for `1db1a99…`, `558919c…`, `332e93b…`.
- `gh api repos/bloodf/durindoor/issues/1073` and `/comments` (paginated, grep for 20146).
- Full-file compares of the three PR files across both heads, `git log -- <path>` for provenance.
- Offline probe: `timeout --kill-after=5 280 env -i PATH=/usr/bin:/bin HOME=… DATA_DIR=… TMPDIR=… XDG_CACHE_HOME=… node omni20146-probe.mjs`, exit 0.
