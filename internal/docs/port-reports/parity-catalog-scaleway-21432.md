# Scaleway catalog parity for OmniRoute #21432

Scaleway retains a shared one-time allowance of 1,000,000 tokens, not zero. The pinned implementation keeps three catalog rows, removes the two Llama 3.1 rows and DeepSeek V3 from the free-offer catalog, and adds a payment-method gate. The three retained rows now match its model IDs, names, token values, pool, classification and gate. Their repeated credit values describe one shared allowance, not three allowances.

## Evidence and scope

- Source head: `8f2d9f4c37b5f81ad82291dfffaf6e0882ee1946`. Implementation: `a521b745ebc1af667285ae66dbb96bc2729d3287`, verified as an ancestor. The full implementation hash in the intake report is incorrect.
- Source head blobs: catalog `2c919f562b9cf3ed9587e3992bbd15b9ec399945`, retired ledger `0fef31cab72dd5396ab9a14bbd89de2b0035e769`, and Scaleway registry `1676dde025cb95aca994e7ec886c4f6760488540`. The implementation changes the six catalog rows to three and adjusts registry display names. The source ledger has no Scaleway history row.
- The source's `tests/unit/free-catalog-reaudit-2026-11.test.ts` blob `318977674a61d0f737c7f25e3bb869067e111bf` checks the payment gate and its effect on public figures. The source evidence file cites [signup](https://www.scaleway.com/en/generative-apis-signup/), [supported models](https://www.scaleway.com/en/docs/generative-apis/reference-content/supported-models/) and [payment methods](https://www.scaleway.com/en/docs/billing/how-to/add-payment-method/), checked upstream on 2026-11-27.
- Local starting head: `dd16f211e146cb9f92194404c2b104a6c80cf24c`. Reused [provider delta scope](1072-1073-nov27-provider-delta-21435-scope.md), [current provider quotas](parity-catalog-current-provider-quotas.md), [AI21](parity-catalog-ai21-21432.md) and [DeepInfra](parity-catalog-deepinfra-21432.md) work. The intake's zero-credit Scaleway lead conflicts with the implementation and was not applied.

The local registry already contains the three retained IDs and additional later models; it is unchanged. Removal from the free catalog does not claim that a model is unavailable. The source retains those three removed IDs in its registry, and its registry comment about no card conflicts with its catalog evidence. Gates are metadata, not local hard-stop guarantees. No live provider was contacted. OpenRouter discovery, unrelated catalog rows, LLM7 history, generated files and baseline remain unchanged.

## Verification

The assigned test checks literal model IDs, separate recurring and credit values, the shared pool and gate, active and discontinued classifier behavior, registry preservation and representative unrelated current and historical pools. A direct comparison of the three complete rows against the pinned source passed. The assigned test and five related catalog files passed 51 tests, including the unchanged OpenRouter test. Scoped ESLint and `git diff --check` passed. Installs and checks used private HOME, DATA_DIR and caches, a credential-stripped environment, and 300-second ceilings. Full CI and independent review were not run.
