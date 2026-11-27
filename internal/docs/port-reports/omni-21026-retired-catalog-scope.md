# OmniRoute #21026 retired Groq and Cloudflare catalog: source comparison (2026-11-27)

Read-only comparison. No port, no source, test, catalog, public-doc or root-config change, no live provider probe, no install, no GitHub write. Scratch downloads stayed in `/var/tmp/omni21026` (private, not committed).

Prior dispositions: [1073-nov22-verify-os01.md](1073-nov22-verify-os01.md) (deferred, recorded head `14b4620eef21`), [2026-11-24-upstream-census.md](2026-11-24-upstream-census.md), [2026-11-25-afternoon-upstream-delta.md](2026-11-25-afternoon-upstream-delta.md), [1073-nov25-pm.md](1073-nov25-pm.md) (carried deferred), [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md) (row O0193, head `c0cd743984278f`, "Unrecorded at this head; review required"), [2026-11-27-recurring-retired-catalog.md](2026-11-27-recurring-retired-catalog.md) (active catalog lane).

## Pins

| Item | Value | Source |
| --- | --- | --- |
| PR state, fetched 2026-11-27 | open, not merged, `mergeable_state` unstable | `GET repos/cheaper-inference/OmniRoute/pulls/21026` |
| Live head (observed pin) | `294d3f3b3fd1b5289d37cb9a23d316db9d7a59d3` (committed 2026-11-27T18:03:51Z) | live API `head.sha`; matches the requested observed head |
| Live base | `9671192011beb2d7f83979f40be488c5da8772b9`, base ref `release/v3.8.55` | live API `base.sha` |
| Head ref | `fix/retired-groq-cloudflare-models` | live API |
| Commits / changed files | 6 / 10 | live API |
| Earlier recorded head A | `14b4620eef213e577af0ad8e3f05e9f488fb542c` | os01 (2026-11-23), census, delta |
| Earlier recorded head B | `c0cd74398427` (merge of `release/v3.8.55`, parents `14b4620` and `9671192`) | full-parity refresh (2026-11-27) |
| Current integration | `04e6a8a49cf` on `orq/tp5znk/omni-21026-retired-catalog-scope-a1` | local `git rev-parse` |

Commit chain on the PR head: `e56de00b61bd` (Groq, 2026-11-22T15:33:39Z), `248f5254c240` (Cloudflare, retired 2026-11-20, 15:34:02Z), `df57a4e5ebe6` (pin test, 15:35:45Z), `14b4620eef21` (docs screenshot, 16:08:51Z), `c0cd74398427` (merge, 2026-11-27T00:37:15Z), `294d3f3b3fd1` (test, 18:03:51Z).

## Head change: merge and test edit, with one catalog behavior change

- **Recorded head A to head B (`14b4620` to `c0cd743`).** This is a merge of the base, not a rebase. Groq registry and Groq test blobs are byte-identical at both heads. The Cloudflare registry file differs only by a base-side `mistral-small-3.1` entry. The catalog gained four Cloudflare rows and `groq/qwen3.6-27b` as `discontinued` zero rows. Head A had none of them (grep at `14b4620` finds five Cloudflare rows and four Groq rows, none retired). The merge subject "keep retired rows as discontinued" describes this change. The catalog and two test files also carry base-side content (AgentRouter, API Airforce, Gemini thinking) that is out of scope here.
- **Head B to pin (`c0cd743` to `294d3f3`).** One test file, `tests/unit/provider-ids-cohere-mistral-cloudflare.test.ts` (2 lines in, 2 out). The assertion for `@cf/moonshotai/kimi-k2.6` flips from declared to undeclared. No runtime file changes.

Conclusion: not rebase-only. Since the recorded head, the catalog behavior for the retired IDs changed (rows restored as `discontinued`). The current head adds a test-only assertion change. Prior review of the registry removals (Groq `e56de00`, Cloudflare `248f525`) still applies unchanged.

## Source evidence

- **Cloudflare**: changelog "Planned model deprecations on Workers AI", dated November 5, 2026 (`datetime="2026-11-05"`). Its body says the models "will stop returning responses" starting November 20, 2026, with HTTP `410 Gone` and error code `5028`. Listed IDs include `@cf/deepseek-ai/deepseek-r1-distill-qwen-32b`, `@cf/qwen/qwq-32b`, `@cf/moonshotai/kimi-k2.6` and `@cf/meta/llama-3.2-3b-instruct`. Fetched 2026-11-27 from `developers.cloudflare.com/changelog/post/2026-11-05-planned-model-deprecations/`.
- **Groq**: deprecations page. `qwen/qwen3.6-27b` retired 09/14/26 (successor `qwen/qwen3.8-27b`). `groq/compound` and `groq/compound-mini` decommission 09/21/26, announced August 24, 2026. Fetched 2026-11-27 from `console.groq.com/docs/deprecations.md`. The local ledger cites the same page on 2026-11-23.
- The PR title ("drop retired Groq and Cloudflare Workers AI models") is not the evidence. The evidence is the registry and catalog diff and the two public pages above.

## Per-ID disposition

Upstream = PR head `294d3f3` (identity checked by blob and diff). Local = current integration. "Present" means the local tree already matches upstream for that item.

| ID | Upstream at pin | Local now | Disposition |
| --- | --- | --- | --- |
| `groq/qwen3.6-27b` (`qwen/qwen3.6-27b`) registry | removed | still listed, `open-sse/providers/registry/groq.js:25` | verified gap |
| `qwen/qwen3.6-27b` catalog | `discontinued` row, line 245 | `discontinued` row, `open-sse/config/freeModelCatalog.data.js:204` | already present |
| `qwen/qwen3.6-27b` retired ledger | listed for `groq` | listed, `open-sse/config/freeModelCatalog.retired.data.js:135-144`, plus `tests/unit/port-omniroute-free-catalog-retired.test.js` | already present |
| `groq/compound` registry | removed | still listed, `groq.js:30` | verified gap |
| `groq/compound-mini` registry | removed | still listed, `groq.js:31` | verified gap |
| `compound` / `compound-mini` catalog rows | no rows at head A, `c0cd` or pin | `recurring-daily`, 15,000,000 tokens, `freeModelCatalog.data.js:205-206` (modelId `compound`, not `groq/compound`) | verified gap; row shape and freeType need a decision (see unresolved) |
| `groq/compound` reasoning denial | added to `REASONING_UNSUPPORTED_PATTERNS`, `src/lib/modelCapabilities.ts:142` | absent; `open-sse/services/modelCapabilities.js` lists antigravity patterns only | verified gap |
| `groq/compound` in retired ledger | not added | not present | no gap; nothing required |
| `@cf/deepseek-ai/deepseek-r1-distill-qwen-32b` registry | removed | absent (test `port9r-cloudflare-catalog-ecb4d49.test.js` asserts it) | already present |
| same, catalog | `discontinued` zero row, line 159 | `recurring-daily` zero-token row, `freeModelCatalog.data.js:123` | verified gap |
| `@cf/qwen/qwq-32b` registry | removed | absent (asserted by `tests/unit/cloudflare-ai-registry.test.js` and the ecb4d49 test) | already present |
| same, catalog | `discontinued` row, line 162 | no row | verified gap |
| `@cf/meta/llama-3.2-3b-instruct` registry | removed | absent (asserted by `cloudflare-ai-registry.test.js`) | already present |
| same, catalog | `discontinued` row, line 161 | no row | verified gap |
| `@cf/moonshotai/kimi-k2.6` registry | removed | absent (asserted by the ecb4d49 test) | already present |
| same, catalog | `discontinued` row, line 164 | no row | verified gap |
| Retired Cloudflare IDs, capability metadata | upstream capability table not changed by PR (not inspected beyond the PR file list) | present, `open-sse/providers/capabilities.js:324, 326, 328, 330` (`CLOUDFLARE_CAPS`) | unresolved |

Retired-ledger note: `freeModelCatalog.retired.data.js` requires every entry to stay a zeroed `discontinued` row. Neither upstream nor the PR adds the Cloudflare IDs or the Groq compound IDs to the ledger, so no ledger change is needed for parity.

## Local overlap

- **Catalog file** `open-sse/config/freeModelCatalog.data.js` is shared with the recurring-allowance lane ([2026-11-27-recurring-retired-catalog.md](2026-11-27-recurring-retired-catalog.md)). Sequence any change after that lane's review. A scan of the 19 sibling worktrees (`git status --short`, filtered to catalog, registry, capability and retired paths) found no uncommitted edits to these files.
- **Reasoning path**: `open-sse/services/modelCapabilities.js` `supportsReasoning` has one caller, `open-sse/services/reasoningTokenBuffer.js:83`. A `groq/compound` denial changes only that buffer decision for Groq compound IDs.
- **Capability path**: `open-sse/providers/capabilities.js` `CLOUDFLARE_CAPS` supplies metadata for retired IDs. Removing or keeping entries changes capability lookups for those IDs; this needs an owner decision.
- **Auth**: no touched file holds credentials or auth logic. Cloudflare `accountId` transport in `open-sse/providers/registry/cloudflare-ai.js` is not affected.
- **Test fixtures**: `tests/unit/port9r-cloudflare-string-content-4586.test.js` uses `@cf/deepseek-ai/deepseek-r1-distill-qwen-32b` as a fixture model string. Re-check it before any catalog change.
- **Counts**: no local test asserts `accessRows` or `freeModels` totals, so the upstream count change (213 to 210, 184 to 181) has no local counterpart to update.

## Minimal future unit scope (not implemented)

Two per-provider units. Each needs its own review, tests and verification.

1. **Groq** (`open-sse/providers/registry/groq.js`, `open-sse/config/freeModelCatalog.data.js`, `open-sse/services/modelCapabilities.js`, one test file under `tests/unit/`):
   - delete `qwen/qwen3.6-27b`, `groq/compound` and `groq/compound-mini` from the registry (lines 25, 30, 31);
   - rows 205-206: decide between deleting them and converting them to zero-token `discontinued` rows (see unresolved);
   - add `"groq/compound"` to `REASONING_UNSUPPORTED_PATTERNS` (matches `groq/groq/compound` and `groq/groq/compound-mini` by substring);
   - test: registry excludes the three IDs; `supportsReasoning` is false for `groq/groq/compound` and `groq/groq/compound-mini`.
2. **Cloudflare** (`open-sse/config/freeModelCatalog.data.js`, `open-sse/providers/capabilities.js`, one test file):
   - change line 123 (`deepseek-r1-distill-qwen-32b`) from `recurring-daily` to `discontinued`;
   - add `discontinued` zero-token rows for `@cf/qwen/qwq-32b`, `@cf/meta/llama-3.2-3b-instruct` and `@cf/moonshotai/kimi-k2.6` (`poolKey: "cloudflare-ai"`, `tos: "caution"`, names as upstream lines 161, 162, 164);
   - capability metadata: decide whether to keep `CLOUDFLARE_CAPS` entries for retired IDs;
   - test: extend `cloudflare-ai-registry.test.js` or the ecb4d49 test to assert the deepseek and kimi absences and the discontinued rows.

Do not copy the earlier worker's catalog patch. Use the upstream diff above as the reference, not as an implementation.

## Unresolved

- U1: keep or remove the `CLOUDFLARE_CAPS` entries for the four retired Cloudflare IDs.
- U2: for Groq compound, delete rows 205-206 or convert them to `discontinued`. Local `compound` IDs also differ in shape from registry `groq/compound`.
- U3: local `groq.js:27` still lists `llama-3.3-70b-versatile`. Upstream's comment in the base already marks it retired (2026-08-16), so it is an adjacent gap outside #21026. It needs its own disposition.
- U4: `AGENTS.md` requires `pnpm run gen:registry-index` after registry changes. Whether the generated barrel changes was not checked; running it is out of scope here.

## Verification

Evidence commands used (credential-free, `env -i`, private `HOME` and TMPDIR under `/var/tmp`):

```sh
env -i HOME=/var/tmp/omni21026/home PATH=/usr/bin:/bin curl -sS -m 60 \
  -H 'Accept: application/vnd.github+json' -H 'User-Agent: durindoor-readonly-compare' \
  https://api.github.com/repos/cheaper-inference/OmniRoute/pulls/21026 -o /var/tmp/omni21026/pr21026.json
python3 -I -c "import json;d=json.load(open('/var/tmp/omni21026/pr21026.json'));print(d['head']['sha'],d['base']['sha'])"
git grep -nF -e 'groq/compound' -e 'qwen/qwen3.6-27b' -e '@cf/moonshotai/kimi-k2.6' -- open-sse src tests
git diff --check
node scripts/check-docs.mjs
```

Pinned results observed: head `294d3f3b3fd1b5289d37cb9a23d316db9d7a59d3`, base `9671192011beb2d7f83979f40be488c5da8772b9`. No other test, lint or build was run; this is a documentation-only change.
