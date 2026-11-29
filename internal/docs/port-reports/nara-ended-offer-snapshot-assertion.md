# Nara ended-offer snapshot assertion

The [triage at `4cc27accbdd`](triage-nara-ended-offer-contract.md) and
[pinned catalog parity report](parity-catalog-current-provider-quotas.md) record
OmniRoute #21435 head `3bf2bcf3b4ad9c5540d4acbdb6be516b80dfd349` and implementation
`30da8386a3d9eda4d431817c7f7637788fa8f5f9`. Their November 27 plans/docs evidence
supports the existing registry notice and active `agnes-2.5-flash` catalog row.
This correction tests that source-backed restoration rather than suppressing a
test failure. Product, catalog and registry files are unchanged.

Only Nara's notice advances to `checked 2026-11-27`. Every other provider keeps
its existing assertions, including the November 23 date. Agnes 2.5 has a shared
`nara-free` recurring daily allowance of 7M tokens/day, normalized to 210M/month
using 30 days. Telegram is eligibility metadata in the catalog and provider copy;
these assertions do not demonstrate runtime gate enforcement or guarantee access.
All seven other Nara model IDs remain discontinued with zero current allowance.
Their retired ledger retains the exact dated November 23 empty-model observation,
the historical 210M allowance and `no-models` reason. No live verification occurred.

## Focused evidence

Base: `e69356476969acd969e167979ca903c82e9bfdde`. The initial command exited 1
before collection because this worktree had no Vitest dependency link. After
linking existing prepared dependencies locally without installing or editing
shared package contents, a second startup attempt exited 1 because the shared
root Playwright link was stale. Local dependency links then resolved directly to
existing package targets. No test filename or source shim was added.

The exact same command below ran before and after the assertion change:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/port-omniroute-free-flags-ended-offers.test.js && node node_modules/vitest/vitest.mjs run unit/port-omniroute-free-flags-ended-offers.test.js --maxWorkers=2'
```

Base result: exit 1, 2 passed and 1 failed. The failing assertion expected Nara's
notice to contain `checked 2026-11-23`; the received notice said
`Free plan: Agnes 2.5 Flash shares 7M tokens/day. Link Telegram before calling /v1 (checked 2026-11-27).`
Head result: exit 0, all 4 tests passed in the same focused file.
The wrapper creates a unique private `/var/tmp` HOME, DATA_DIR, TMPDIR and caches,
and executes with a credential-stripped environment. Both runs used at most two
workers under the 300-second ceiling. No baseline edits or ancestor attribution
changes were made. Manual probes had no unit base; the wrapper therefore did not
scan unrelated history. The actual unit gate supplies its explicit base.
