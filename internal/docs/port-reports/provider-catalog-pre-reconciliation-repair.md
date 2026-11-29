# Provider catalog pre-reconciliation repair

## Scope and base

This bounded docs repair uses worktree base `7c152831e8da4cb4633f97fdcaaa3de8533ef6f0`. It refreshes the generated [provider catalog](../../../docs/providers/catalog.mdx) before main reconciliation. The final after-main catalog refresh remains required because later source changes can invalidate these generated counts.

The unchanged generator, `scripts/gen-provider-catalog.mjs`, derives each model count from the length of `PROVIDER_MODELS[entry.alias || entry.id]` in `open-sse/config/providerModels.js`. That map is built from the local provider registry in `open-sse/providers/`. Running the generator against this exact worktree changed only four generated count cells:

| Provider | Old count | Generated count | Local source evidence |
| --- | ---: | ---: | --- |
| BytePlus ModelArk (`byteplus`) | 7 | 19 | [`byteplus.js`](../../../open-sse/providers/registry/byteplus.js) has 19 model entries; its current snapshot additions coexist with the retained older entries. |
| Doubao (`doubao`) | 9 | 12 | [`doubao.js`](../../../open-sse/providers/registry/doubao.js) has 12 model entries, including the three Seed 2.1 entries and nine retained entries. |
| OpenRouter (`openrouter`) | 19 | 28 | [`openrouter.js`](../../../open-sse/providers/registry/openrouter.js) has 28 entries, including chat, embedding, TTS, image, rerank, and systemone IDs. This is the registry-backed catalog count, not a free-chat offer count. |
| X-Kiro (`xkiro`) | 0 | 38 | [`xkiro.js`](../../../open-sse/providers/registry/xkiro.js) has 38 model entries. |

These are counts from the local registry snapshot only. This repair makes no claim about live availability, prices, quotas, or capabilities. The complete generated diff contains only those four count replacements; provider names, IDs, auth labels, site links, prose, and all other rows are unchanged. No source, generator, checker, schema, or hand-edited count was changed.

## Checks

Using a private credential-stripped environment with isolated `HOME`, `DATA_DIR`, `TMPDIR`, and cache directories:

- `timeout 120 node scripts/gen-provider-catalog.mjs` regenerated the catalog successfully.
- `timeout 120 node scripts/gen-provider-catalog.mjs --check` passed on the regenerated file.
- `timeout 120 node scripts/check-docs.mjs` passed documentation integrity.

This is a docs-only prerequisite. It does not replace the final post-reconciliation catalog check.
