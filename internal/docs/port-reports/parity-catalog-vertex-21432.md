# Vertex catalog parity for OmniRoute #21432

The Vertex catalog records zero token credits and zero recurring tokens. Five Gemini Express entries remain active with the `new-accounts-only` metadata gate. Eleven source entries have discontinued offers. The former 300 million tokens represented one shared trial pool, not an allowance per model. Discontinuing an offer does not remove the model or assert it is unavailable.

## Evidence and mapping

- Source head: `8f2d9f4c37b5f81ad82291dfffaf6e0882ee1946`. Implementation: `a521b745ebc1af667285ae66dbb96bc2729d3287`, verified as an ancestor. The longer implementation hash in the intake report is incorrect.
- Source head blobs: catalog `2c919f562b9cf3ed9587e3992bbd15b9ec399945`, retired ledger `0fef31cab72dd5396ab9a14bbd89de2b0035e769`, Vertex registry `f5c781ffadb6406283c9abf4c49c8a27baa7bbc4`, coverage test `2beb38fdd8cd476bbabc3cec07b0367f9d7114f8`. The source test checks the five Express IDs and their zero credits. A direct comparison confirms all 16 complete source rows match locally.
- Starting local head: `6468c15c70e331bf3843060f3661268decffd00d`. Reused the [provider delta intake](1072-1073-nov27-provider-delta-21435-scope.md) and existing [AI21](parity-catalog-ai21-21432.md), [DeepInfra](parity-catalog-deepinfra-21432.md), and [Scaleway](parity-catalog-scaleway-21432.md) ports.
- Ported five active Express rows and eleven discontinued source rows. Three Gemini and two Claude IDs were already in the local catalog; the other eleven source IDs were added. Five local-only Gemma and partner IDs remain in the catalog as discontinued offers because the source says the Cloud trial excludes Vertex for new signups and limits the Express offer to the five listed Gemini models. They are not source row matches.
- The source retains ended offers in its current catalog and has no Vertex retired-ledger rows. Local history follows that representation. The existing local registry includes native media and local model identities, and is unchanged; the source registry is a different static catalog. No registry model availability claim follows from offer status.

The source cites [Express mode](https://cloud.google.com/vertex-ai/generative-ai/docs/start/express-mode/overview) and [Cloud free features](https://docs.cloud.google.com/free/docs/free-cloud-features#during), checked upstream on 2026-11-27. No live provider was contacted. Gates are metadata, not local hard-stop guarantees. Other provider rows, LLM7 history, OpenRouter discovery, generated files, and the failure baseline remain unchanged.

## Verification

With private HOME, DATA_DIR, temporary directory and caches, a credential-stripped environment and 300-second ceilings, the assigned test and five related catalog test files passed. Scoped ESLint passed for the catalog and assigned test. The protected OpenRouter test was unchanged and passed. Full CI and independent review were not run.
