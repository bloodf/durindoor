# Current provider catalog quotas

Status: implemented; the previously reproduced offline assertion conflict is corrected and the two complete catalog test files pass. Historical scoped results remain below. No PR or GitHub writes.

## Source pins

- OmniRoute #21435 head: `3bf2bcf3b4ad9c5540d4acbdb6be516b80dfd349`.
- Implementation: `30da8386a3d9eda4d431817c7f7637788fa8f5f9`, verified locally as an ancestor of the head. The head itself changes only the changelog; it is not the implementation evidence.
- Test commit: `6ed63d1537cfebc5dc2796b7b1a47d4b44a67ab1`, also an ancestor of the head.
- Local starting head: `dfe5295189b8b762a26b6754f961d53bbacead5b`.
- Intake: [provider delta scope](1072-1073-nov27-provider-delta-21435-scope.md). Review-lane disposition supplied with this task says #2677 does not cover this delta.

Read the actual implementation diff, head data, evidence JSON, registry blobs, and upstream tests. These are the exact head blob pins:

| Source path | Git blob |
| --- | --- |
| `open-sse/config/freeModelCatalog.data.ts` | `ca0991e80792fb5c17895d81004a35e7fb92bd48` |
| `open-sse/config/freeModelCatalog.retired.data.ts` | `f33823f275f6abcb082157871c61634018702894` |
| `config/quality/free-catalog-evidence.json` | `1a575d2b48727085bb6c06113f87b37994adb1bc` |
| `open-sse/config/providers/registry/byteplus/index.ts` | `cf4bff8244b28280698847175e620cb1a3812040` |
| `open-sse/config/providers/registry/nara/index.ts` | `3be6f0bafab2efadac24351d30adc43e99149ded` |
| `open-sse/config/providers/registry/xkiro/index.ts` | `ac2a8daa9e0d31aaa7c5daae683ae2def99b68a1` |
| `tests/unit/free-provider-coverage-e1c.test.ts` | `11707bc0ec27721bbf55c8a7ca04cdb39952f729` |
| `tests/unit/free-provider-coverage.expectations.ts` | `7e86e7bdf8ab9e518118f6b7dddcd298041ee006` |
| `tests/unit/free-provider-xkiro.test.ts` | `362a6af1be5d8028f8f0b3ba96124bf37aa8a0dd` |
| `tests/unit/free-catalog-reaudit-2026-11.test.ts` | `d174777f7ce8c28d28c8dc2d6003cd307843e12e` |

## Local comparison and mapping

Actual local registry paths are `open-sse/providers/registry/{byteplus,nara,xkiro,openrouter}.js`. No duplicate provider or generated index was added. The local starting catalog had no BytePlus, Nara or xKiro rows. It already had OpenRouter's `auto` discontinued row and active `google/gemma-4-31b-it:free` row; both remain byte-for-byte unchanged. The nine added OpenRouter rows reuse that existing pool. Upstream's two additional old OpenRouter discontinued rows are outside the requested nine-row delta and are not imported.

| Provider | Catalog mapping | Registry mapping |
| --- | --- | --- |
| BytePlus | 14 missing active rows added; one conservative `byteplus` pool, 500,000 one-time tokens, zero recurring tokens | Existing provider retained; two exact current IDs already present, twelve missing IDs added; all seven previous models preserved |
| Nara | One active Agnes 2.5 row and seven sourced discontinued rows added; 210,000,000 tokens per 30 days in `nara-free` | All eight IDs already present, no model rework; stale notice corrected |
| xKiro | 59 missing snapshot rows added: 38 active, 21 discontinued. Includes the twenty source-added current IDs and eighteen other source-current IDs | Existing dynamic discovery, passthrough, URL, auth and alias retained; 38 source-current models seeded |
| OpenRouter | Nine missing active rows added; existing 1,200,000 token estimate in `openrouter-free` stays one shared pool | Nine missing IDs seeded; existing paid/media rows and discovery untouched |

BytePlus, Nara and xKiro receive the source-backed `hasFree` display flag.

The exact source-added xKiro IDs are:

- `cohere/aya-expanse-32b`
- `cohere/aya-vision-32b`
- `cohere/command-a`
- `cohere/command-a-plus`
- `cohere/command-a-reasoning`
- `cohere/command-a-translate`
- `cohere/command-a-vision`
- `cohere/command-r-08-2024`
- `cohere/command-r-plus-08-2024`
- `cohere/command-r7b-12-2024`
- `cohere/north-mini-code`
- `cohere/north-small-translate`
- `cohere/tiny-aya-earth`
- `cohere/tiny-aya-fire`
- `cohere/tiny-aya-global`
- `cohere/tiny-aya-water`
- `qwen/qwen3.7-flash:free`
- `qwen/qwen3.8-max-preview:free`
- `qwen/qwen3.8-omni-flash:free`
- `stealth/big-pickle`

The assigned test pins all fourteen BytePlus IDs, all 38 active xKiro IDs, all nine new OpenRouter IDs, the seven Nara discontinued IDs, all 21 xKiro discontinued IDs, and the eight newly retired Mistral history rows as literal values.

## Source constraints

- BytePlus evidence: `https://ai.byteplus.com/ark/region:ap-southeast-1/docs/free-tokens-only-mode`, `/docs/free-inference-quota` and `/docs/model-list`, checked upstream on 2026-11-27. Source describes 500k trial tokens, per-model quotas shared under the primary account, verified new accounts, and opt-in Free Tokens Only mode. We preserve upstream's conservative single pool identity rather than sum fourteen allowances. KYC and new-account gates are metadata; the gateway does not enforce them or enable free-only mode. No hard-stop guarantee is added.
- Nara evidence: `https://router.bynara.id/api/plans` and `https://router.bynara.id/docs`, upstream 2026-11-27. Free plan has `token_cap_daily:7000000` and only `agnes-2.5-flash`; Telegram linking is required before /v1. The 210M figure is 7M × 30, with a Telegram metadata gate. It is not ungated guaranteed capacity. No local retired Agnes 2.5 row existed to remove; the imported current ledger excludes it.
- xKiro evidence: `https://api.xkiro.com/v1/models`, `https://xkiro.com/`, `https://docs.xkiro.com/api/rate-limits/`, `https://docs.xkiro.com/api/usage/`, and `https://xkiro.com/terms/`, upstream 2026-11-27. Source lists 38 zero-price free chat models with one 500K/day pool, 15M per 30 days. Hard-stop metadata records documented 429/reset and wallet isolation; it is not local enforcement. The optional Telegram bonus is not added to the base pool. Eight missing Mistral IDs have 15M historical quota, date 2026-11-27 and reason `id-retired`. The thirteen older discontinued rows retain their original source history.
- OpenRouter evidence: `https://openrouter.ai/api/v1/models` and `https://openrouter.ai/docs/api_reference/limits.md`, upstream 2026-11-27. Nine new zero-price :free chat IDs join the existing 50 requests/day account pool. 1.2M is an estimate at 800 tokens/request × 30 days, not a published token entitlement. No discovery, cache or synchronization change is required by this row/registry port.
- These are pinned upstream observations, not a fresh live-provider audit. No live provider was contacted. Eligibility metadata and one-time credits remain distinct from recurring allowances. The test's pool arithmetic gives 226.2M recurring and 500k one-time across these four providers before eligibility gates; it does not claim an ungated user budget or exercise a production budget aggregator, which this local catalog does not expose.

## History and preserved scope

Retired ledger count changes from 96 to 124 solely through seven Nara and 21 xKiro source rows. Every prior row remains unchanged, including LLM7's single 3M historical allowance. LLM7 remains discontinued. All existing ledger invariants remain, with the evidence-date assertion explicitly extended only for the eight new Mistral rows dated 2026-11-27.

No aliases, credentials, routing, paid models, baseline, generated files, shared discovery/sync files or `open-sse/services/openrouterCatalog.js` were edited. The initial catalog port left `tests/unit/openrouter-free-catalog.test.js` unchanged. The later authorized assertion correction is recorded below.

## Verification

Dependencies installed with all three assigned frozen-lockfile/prefer-offline commands. Commands use a private HOME, DATA_DIR and cache under `/tmp/catalog-current-evidence`, an environment without publisher/provider credentials, a 300-second ceiling and at most two Vitest workers.

- Assigned evidence: `tests/unit/parity-catalog-current-provider-quotas.test.js`; literal source IDs, counts, quotas, pools, separate credit/monthly counters, metadata distinctions, ID uniqueness, active/retired Mistral classification, provider-deduplicated accounting and LLM7 history.
- Related: retired catalog, recurring allowances, model catalog consistency, OpenRouter free catalog, xKiro provider, fleet xKiro acceptance.
- Scoped ESLint covers all changed JS files. Initial invocation failed because linked eslint-config-next could not resolve Next's parser. Adding the worktree node_modules to NODE_PATH resolves it without dependency changes.
- Final command outcomes recorded below.

## Protected-test conflict

`tests/unit/openrouter-free-catalog.test.js:336` expects no static Google :free row when dynamic discovery is unreachable. The explicitly authorized registry addition `google/gemma-4-26b-a4b-it:free` makes that assertion false. This is an observed test failure, not a green gate. Resolving it requires authorization to update the protected fallback assertion or changing the authorized registry requirement. No discovery edit or test weakening was made.

## Final scoped results

- Exact assigned path, run independently: 10/10 tests pass.
- Related six files: 52/53 tests pass, five files pass and the protected OpenRouter file fails only at line 336 as described above.
- Scoped ESLint: exit 0, zero errors and four pre-existing anonymous-default-export warnings in the four registry modules.
- `git diff --check`: exit 0.
- Direct before/after comparison against local HEAD: every original catalog and historical row is deeply equal; all 90 added catalog rows deeply equal their pinned upstream source rows; the history has exactly 28 sourced additions.
- No full local CI or independent model review was performed. This is not a merge-ready or all-green claim.

Reproduce the assigned test from `tests/` with the installed dependencies:

```sh
env -i PATH="$PATH" HOME=/tmp/catalog-current-evidence/home \
  DATA_DIR=/tmp/catalog-current-evidence/data \
  XDG_CACHE_HOME=/tmp/catalog-current-evidence/cache \
  timeout 300 node node_modules/vitest/vitest.mjs run \
  unit/parity-catalog-current-provider-quotas.test.js --maxWorkers=2
```

The related command uses the same environment and runner with these explicit files:
`unit/port-omniroute-free-catalog-retired.test.js`,
`unit/port-omniroute-recurring-allowances.test.js`,
`unit/model-catalog-consistency.test.js`,
`unit/openrouter-free-catalog.test.js`,
`unit/xkiro-provider.test.js`, and
`unit/fleet-provider-xkiro-acceptance.test.js`.


## Authorized offline assertion correction, November 27, 2026

Source remains OmniRoute #21435 head `3bf2bcf3b4ad9c5540d4acbdb6be516b80dfd349`.
Reproduction base is integration head `d30f6a27efe69cbd8d321f9880b4efdae61f8be4`.
`git merge-base --is-ancestor add3406fbd7a66e79e5a05044c515e1d37988da4 HEAD` exited 0.
Bounded `rg` located the actual assertion in `tests/unit/openrouter-free-catalog.test.js:336`, matching the protected path recorded above.

Before editing, the entire OpenRouter catalog file reproduced 24 passing tests and one failure.
The sole failure was `/v1/models > falls back to the static list when the catalog is unreachable` at line 336, `expected true to be false`.
This was a direct file run, not an assumption about scoped gate selection.

The correction replaces only the broad no-Google-free assertion with literal presence of
`openrouter/google/gemma-4-26b-a4b-it:free` and absence of the live-only
`openrouter/google/gemma-4-31b-it:free` and unknown `openrouter/unknown/model:free`.
The static embedding assertion, all other assertions, mocked fetch and credential-isolation checks remain unchanged.
All nine source-pinned static free models remain in the registry, with their exact IDs covered by the parity test.
No discovery, cache, sync, registry or runtime fallback code changed.

All three dependency installations completed with `--frozen-lockfile --prefer-offline`.
Verification used `env -i` with only PATH, private HOME, DATA_DIR and XDG_CACHE_HOME under
`/tmp/catalog-offline-correction-evidence`, plus NODE_PATH for ESLint only.
Every command had a 300-second ceiling. Tests used two workers and mocked provider fetches.
No live provider calls, GitHub writes, main merge or frozen train edits were made.

Exact test commands, run from `tests/` with that isolated environment:

```sh
timeout 300 node node_modules/vitest/vitest.mjs run unit/openrouter-free-catalog.test.js --maxWorkers=2
timeout 300 node node_modules/vitest/vitest.mjs run unit/openrouter-free-catalog.test.js unit/parity-catalog-current-provider-quotas.test.js --maxWorkers=2
```

The first command reproduced 24/25 passing before the edit. The second passed 35/35 tests in both complete files after the edit.
Scoped lint from the repository root, `timeout 300 node node_modules/eslint/bin/eslint.js tests/unit/openrouter-free-catalog.test.js`, exited 0 with no output.
The docs checker, `timeout 300 node scripts/check-docs.mjs`, exited 0 with `Documentation integrity checks passed.`
Raw local evidence is in `before.log`, `after.log`, `lint.log` and `docs.log` under the private evidence directory above.
Baseline impact is zero; no baseline file changed. Full CI and independent review were not run, so this is not a merge-ready claim.
