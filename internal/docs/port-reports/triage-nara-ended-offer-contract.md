# Nara ended-offer contract triage

## Finding

The 2026-11-23 Nara observation is valid historical evidence, but it is no longer the current offer contract. The pinned OmniRoute #21435 implementation records a later, provider-specific observation from 2026-11-27: the free plan lists `agnes-2.5-flash`, with a 7,000,000-token daily cap, and the docs require Telegram linkage before `/v1` calls. The later observation supersedes the earlier empty model list for current availability; it does not erase the fact that the offer had ended or disappeared on November 23.

This is a source-backed restoration, not a test-only inconsistency. The refreshed upstream copy, active catalog row, and retired ledger all agree. The report does not authorize a live-provider check.

## Exact source pins

- OmniRoute PR #21435 head: `3bf2bcf3b4ad9c5540d4acbdb6be516b80dfd349`. This head is a changelog-only commit, so it is not the implementation blob used as behavior evidence.
- Implementation commit: `30da8386a3d9eda4d431817c7f7637788fa8f5f9`, recorded as an ancestor of that head in [the existing catalog parity report](parity-catalog-current-provider-quotas.md).
- Relevant head blobs recorded there: `open-sse/config/freeModelCatalog.data.ts` `ca0991e80792fb5c17895d81004a35e7fb92bd48`; `open-sse/config/freeModelCatalog.retired.data.ts` `f33823f275f6abcb082157871c61634018702894`; Nara registry `open-sse/config/providers/registry/nara/index.ts` `3be6f0bafab2efadac24351d30adc43e99149ded`; coverage test `tests/unit/free-provider-coverage-e1c.test.ts` `11707bc0ec27721bbf55c8a7ca04cdb39952f729`.
- The existing intake record attributes the new observation to `https://router.bynara.id/api/plans` and `https://router.bynara.id/docs`, checked upstream on 2026-11-27. It records `token_cap_daily: 7000000`, only `agnes-2.5-flash` on the free plan, and Telegram linkage as the `/v1` gate.

The task-named `head-056d10250eca.log` was not present in the worktree or the searched task/worktree artifact locations. The repository does contain commit `056d10250eca80fd1da37142494beb53cff055ae`, a merge changing a 9router dispositions report; it is not the OmniRoute #21435 source pin. No claims below rely on that log or treat the similarly prefixed local commit as upstream evidence.

## Current local state

- [Nara registry](../../../open-sse/providers/registry/nara.js) now says “Agnes 2.5 Flash shares 7M tokens/day” and “checked 2026-11-27.” Its provider identity, API-key auth, base and validation URLs, model list, and service kind remain intact.
- The current free catalog contains `nara/agnes-2.5-flash` as `recurring-daily`, `monthlyTokens: 210000000` (7M × 30), in the shared `nara-free` pool, with `gates: ["telegram"]`. This is an accounting normalization of the published daily cap, not a guaranteed ungated allowance.
- The retired ledger still records the seven other Nara IDs as discontinued, with the 2026-11-23 evidence `token_cap_daily:7000000 … models:[]`. It contains no retired `agnes-2.5-flash` row. Thus only the model whose status changed was restored; the other ended offers retain their prior dispositions.
- The existing catalog parity disposition explicitly says that no local retired Agnes 2.5 row existed to remove and that the imported current ledger excludes it. The earlier `no-models` snapshot is retained as dated evidence in the report and ledger for other IDs, not reused as the current availability assertion for Agnes.

## Minimal correction to record

In `tests/unit/port-omniroute-free-flags-ended-offers.test.js`, the shared assertion at line 15 requires every provider notice to contain `checked 2026-11-23`. Keep that date expectation for providers whose notices still reflect that snapshot, and make the Nara case assert its refreshed `checked 2026-11-27` notice. Keep the test's ended-offer checks for Nara's other retired IDs. Do not loosen the test globally or rewrite the historical ledger evidence.

No provider controls need changing: preserve Nara's API-key authentication, URLs, aliases, model routing and all non-Nara provider checks. The refreshed evidence supports only the Agnes 2.5 restoration and its Telegram eligibility gate. Per this triage unit, no test or catalog edit was made.

## Evidence limits

This disposition reuses the recorded #21435 pins and source observations in the repository; it does not claim a fresh fetch. The requested `integration/main` artifact was not found under that name among the available local refs/artifacts, so no independent comparison to a separately materialized `integration/main` snapshot is claimed. Local current-state statements above refer to the checked-out integration worktree.

The prescribed isolated evidence wrapper was invoked with the required private, credential-free environment and 300-second ceiling. It failed before running its payload with exit 1 and this exact output: `isolated-evidence: AI-attributed unit commit(s): d7ad9d883fff, cd37572a17aa, 3f0b7512cf4f, 3cd0ca0fb00b. Correct only own unpublished unit metadata; never rewrite published/frozen/other-author history.` No commit metadata was changed. The payload is only the required report-presence and whitespace check; its result is not claimed because the wrapper did not run it.
