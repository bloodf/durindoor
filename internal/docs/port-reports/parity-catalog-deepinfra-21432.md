# DeepInfra catalog parity for OmniRoute #21432

The 22 existing DeepInfra catalog rows now record zero one-time credits, zero recurring tokens, and a discontinued free offer. Their model IDs, display names, `deepinfra` pool and caution classification match the pinned source. The former one-million-token credit was one shared pool, not 22 separate allowances. A discontinued offer does not assert that the model itself is unavailable.

## Evidence and scope

- Source head: `8f2d9f4c37b5f81ad82291dfffaf6e0882ee1946`.
- Implementation: `a521b745ebc1af667285ae66dbb96bc2729d3287`, verified as an ancestor of the source head. The longer hash in the intake report is incorrect.
- Source head blobs: catalog `2c919f562b9cf3ed9587e3992bbd15b9ec399945`, historical ledger `0fef31cab72dd5396ab9a14bbd89de2b0035e769`, DeepInfra registry `141efa21a0e341d5fdb137b7e8252d4bb94ef5ce`, provider coverage test `2beb38fdd8cd476bbabc3cec07b0367f9d7114f8`. The implementation diff changes the 22 rows; the head's complete row values match the local rows after this port. The source coverage test includes DeepInfra among covered providers, but does not independently specify these row values.
- Local starting head: `2cfd8256f5bb9524685072ee988a94fec5bc45ad`. Prior work: [provider delta scope](1072-1073-nov27-provider-delta-21435-scope.md), [current provider quotas](parity-catalog-current-provider-quotas.md), and [AI21 parity](parity-catalog-ai21-21432.md).

The source catalog cites DeepInfra pricing, checked upstream on 2026-11-27, as evidence that starting requires a card or prepayment. No live provider was contacted for this port. The source retains these discontinued rows in its main catalog, with no DeepInfra entry in its retired ledger; the local representation does the same. The local registry already uses dynamic model discovery and passthrough with an empty static list, whereas the source registry uses a shared static model list. This slice leaves the local discovery behavior intact. It changes no registry, OpenRouter discovery, baseline, generated file, unrelated provider row, or LLM7 history. Existing #21435 and AI21 work is reused. Gates are metadata, not local hard-stop guarantees.

## Verification

The assigned test checks all literal model IDs, both token fields, the shared pool, discontinued classification, active and explicit-pricing classifier behavior, dynamic registry configuration, and representative unrelated current and historical pools. A direct comparison of all 22 complete DeepInfra catalog rows against the pinned source head passed.

With private HOME, DATA_DIR and cache, an empty credential environment, and 300-second command ceilings, the assigned test and four related catalog test files passed 48 tests. Scoped ESLint passed for the catalog and assigned test. The protected OpenRouter test was unchanged and passed. Full CI and independent review were not run.
