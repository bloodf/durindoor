# Private provider catalog regeneration

## Parent and result

Parent: `564ce417816ce3422531864924672591c2f48630` (`orq/tp5znk/integration`). The report-only diagnostic at `7cc4367dcc` is present in this checkout. The qualified-main reconciliation and the owned BytePlus, Doubao, OpenRouter, and X-Kiro registry changes are already in the parent's ancestry.

Ran the unchanged `node scripts/gen-provider-catalog.mjs` against that parent. It completed successfully and wrote the same bytes already present in `docs/providers/catalog.mdx`; therefore the generated-file diff against the parent is empty. The requested rows in the generated file are BytePlus 19, Doubao 12, OpenRouter 28, and X-Kiro 38. The comparison-base values recorded by the diagnostic were 7, 9, 19, and 0.

## Other generated differences from the diagnostic base

The full generated catalog at the diagnostic base differs in these additional rows because later qualified-main source is also in the parent:

- The provider-module count is 408, up from 407, because the qualified-main reconciliation adds `open-sse/providers/registry/trustedrouter.js` (21 models). Its source commit is `50e51b616e` (`port(omniroute): add TrustedRouter API-key provider`); the qualified-main merge carries it.
- Liquid AI is 6, up from 1, from five model entries in its registry. The source commits are `f5fce2028c` (`port(omniroute): update Liquid AI endpoint and catalog`) and `e878b578cf` (`port(omniroute): add Liquid native System One decisions`), with the latter source integrated through qualified main.

The complete generated diff from the diagnostic comparison base contains the four diagnosed count changes, these two legitimate qualified-main deltas, and no other row changes. These are registry snapshot counts only. They make no claim about live price, free allowance, capability, or availability.

## Checks

Ran `timeout 300 node scripts/gen-provider-catalog.mjs --check` and `timeout 300 node scripts/check-docs.mjs` in the private credential-stripped evidence environment. Both exited 0. The generator check reported the catalog up to date; the docs checker reported `Documentation integrity checks passed.` Node emitted the existing module-type warning for `open-sse/config/providerModels.js`. No dependencies were installed, and no runtime or live-service checks ran.
