# Review: OmniRoute PR 21108 (recent cache-read completeness)

Status: review only. No product code, tests, or ledger rows were changed. This report does not claim parity without evidence.

## Scope

- Upstream PR: [cheaper-inference/OmniRoute#21108](https://github.com/cheaper-inference/OmniRoute/pull/21108), `fix(usage): preserve recent cache-read completeness`. Base `release/v3.8.55`. Upstream state at read time: closed, merged 2026-11-26.
- Upstream commits read at their exact SHAs (read-only, via the GitHub commits API):
  - `e26184c21f0d444fce8611ca568851a54f417e63` (ledger row C022)
  - `df035aa2890bf229e5190ba720c438cbc74d3cda` (ledger row C077)
- Related PR commits listed by the upstream PR commits endpoint. They are recorded in the ledger but were not assigned to this unit, and their diffs were not read here:
  - `7fa2a13336bab04bfc9b6235ed44b9ce610027d0` (C023, changelog)
  - `eb1333ef3d2fa60687ca2c4e23dbc0f4f110f151` (C084, merge of the release branch)
  - `caf9afff597b384a48b58b8006f0147ee2ee8c37` (C171, merge of the PR into upstream)
- Ledger: `internal/docs/port-reports/2026-11-27-full-parity-refresh.md` rows C022, C077 (and related C023, C084, C171, which are shown only for cross-reference).

## What the upstream commits change

- C022 `e26184c` (`src/lib/usage/usageStats.ts`, test `tests/unit/usage-recent-cache-buckets.test.ts`): in the ten-minute bucket query, it adds `SUM(CASE WHEN tokens_cache_read IS NULL ...) AS cached_input_unknown_requests` and removes `COALESCE` from `SUM(tokens_cache_read)`. A group whose cache reads are all unknown stays `NULL`, and a group with any unknown read is marked incomplete. The test asserts `cachedInputTokens` and `cachedInputTokensComplete` on each bucket.
- C077 `df035aa` (new `src/lib/db/usageRecentStats.ts`, test `tests/unit/db/usage-recent-stats.test.ts`): moves that same bucket query out of `usageStats.ts` into a new `getRecentUsageRows(sinceIso, untilIso)` in the database module. It also adds a cost split (`cost_tokens_*`, `stored_cost`) and asserts both window bounds are inclusive.

The upstream files use the `usage_history` table with snake_case columns such as `tokens_cache_read`. DurinDoor's table is `usageHistory` with camelCase columns, so the upstream SQL cannot be applied as written. Comparison below is by behaviour and by the data the query would read.

## Ledger rows

### C022 — `e26184c21f0d444fce8611ca568851a54f417e63` — fix(usage): preserve recent cache-read completeness

- Disposition: **needs implementation**
- Upstream intent: a recent bucket reports cache-read tokens together with a completeness flag, so an unknown cache read is never shown as zero.
- Local evidence:
  - `src/lib/db/repos/usage/reporting.js:226` — the last-ten-minutes bucket is initialised as `{ requests, promptTokens, completionTokens, cost, unknownCostRequests }`. It has no cache-read field and no completeness flag.
  - `src/lib/db/repos/usage/reporting.js:230` — the recent-bucket SQL selects `COUNT(*)`, `promptTokens`, `completionTokens`, `cost` and an unknown-cost count. It does not read the cache-read column.
  - `src/lib/db/repos/usage/reporting.js:233-241` — the aggregation loop copies only those fields into each bucket.
  - `src/lib/db/schema.js:265` — `usageHistory.cachedTokens` is `REAL NOT NULL DEFAULT 0`, so an unknown cache read cannot be stored as `NULL`.
  - `src/lib/db/migrations/usage-token-columns.js:4` — the write path coalesces a missing `cached_tokens` or `cache_read_input_tokens` to `0`, so unknown and zero are indistinguishable at write time.
  - `src/shared/ui/v5/usage/fixtures.js:26` — the only other reference to `last10Minutes` is an empty fixture. No consumer reads cache-read from buckets.
- What a later unit must build: add nullable recent-bucket cache-read fields (`cachedInputTokens`, `cachedInputTokensComplete`) to `getUsageStats`. Choosing how an unknown cache read is stored is a schema decision, because today's `NOT NULL DEFAULT 0` column cannot represent it. The unit should also cover a bucket test for known zero, known sum, partial sum and unknown.

### C077 — `df035aa2890bf229e5190ba720c438cbc74d3cda` — fix(usage): move recent bucket query into database module

- Disposition: **missing**
- Upstream intent: the recent-bucket SQL is a named function in the database module, with a cost split and its own test.
- Local evidence:
  - `src/lib/db/repos/usage/reporting.js:229-230` — the recent-bucket SQL is inline in `getUsageStats`. It is already inside the database layer (`src/lib/db/repos/usage/`), so placement is not the gap.
  - `src/lib/usage/` (tracked files: `geminiApiKeyQuotaAdapter.js`, `receipt.js`, `statsBroadcaster.js`, `xaiQuotaAdapter.js`) contains no `usageStats` module. There is no `src/lib/db/usageRecentStats.*` file.
  - There is no `getRecentUsageRows` or equivalent helper, and no recent-row cost split (`cost_tokens_*`, `stored_cost`) in the local code.
- What a later unit must build: extract the recent-bucket query into a named repo function, and add the columns that C022 needs. If the cost split is wanted, the unit must also add a local equivalent based on `usageHistory.cost` and the split columns in `src/lib/db/schema.js`. The extraction itself adds no behaviour, so it can be folded into the C022 unit.

## Related rows (not assigned; dispositions recorded for cross-reference only)

- C023 `7fa2a13` (docs changelog): not read in this unit. It documents C022 and needs no separate code work.
- C084 `eb1333e` (merge of release branch into the PR branch): merge commit, not read in this unit. Its content is covered by C022 and C077.
- C171 `caf9aff` (merge of PR 21108 into upstream): merge commit, not read in this unit. Its content is covered by C022 and C077.

## Prior assessments checked and not relied on

- `internal/docs/port-reports/omni-review-catalog.md:101` says PR 21108 is "Already ported" in DurinDoor commit `a24152ee1`. That commit is a sync commit. Its stat contains no usage or cache files, so the claim has no evidence here and is contradicted by the code above (C022 is a needs-implementation row). The catalog entry should be corrected in a separate change.
- `internal/docs/port-reports/open-prs-nov25-19-port-3.md:13` marks the change as not applicable because buckets carry no cache-read value. That matches the evidence for C022 (`reporting.js:226`). Its cited `usageRepo.js` is a re-export; the bucket code lives in `src/lib/db/repos/usage/reporting.js`. Its conclusion is retained only as "no bucket cache-read exists today", not as "no action needed", because the upstream fix still applies once cache-read is added.
- `internal/docs/port-reports/1073-nov26-night.md:175` marks the moved query as not applicable because `src/lib/db/usageRecentStats.js` is absent. That is true, and it is why C077 is recorded as missing rather than already present.

## Concerns

- The unit boundary for C022 depends on a storage decision (nullable cache-read versus a completeness flag beside a zero-default column). That decision belongs to the implementation unit, not this report.
- The ledger still shows C022, C077 and C171 as "Unrecorded at this head; review required". This report is the evidence for C022 and C077; the ledger itself was not edited.
