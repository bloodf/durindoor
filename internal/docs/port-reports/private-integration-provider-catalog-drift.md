# Private integration provider catalog drift

## Result and scope

REPORT ONLY. The configured `check:provider-catalog` command exits 1 on private integration launch head `f8eaf43219b933a71be0d661d72a6d31f29f6cc1`. Four generated model-count cells differ. This is generated-document drift, not evidence of an accounting defect, invalid capability, incorrect price, or a public-main regression.

Launch branch: `orq/tp5znk/diagnose-private-integration-provider-catalog-drift-a1`. Exact comparison base and merge base: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`. Launch checkout was clean. Launch head has parents `aed031c59b042e485c6804bc97d15de3c5d7835d` and `3ea3100ad2969e71be0ec5ca7ece8f476e83952d`. This report commit follows that pinned source head.

The reported unrelated #2726 reduced qualification is context supplied with the assignment, not a rerun or transferable pass. An independent private `git archive` snapshot of the exact comparison base exits 0 for this same command. No dependencies were installed, copied, repaired, or linked. The archive runs directly without additional dependencies.

## Check contract

[package.json:31](../../../package.json), line 31 defines the actual command:

```sh
node scripts/gen-provider-catalog.mjs --check
```

The checker compares the complete generated string with [docs/providers/catalog.mdx](../../../docs/providers/catalog.mdx), then returns 1 on inequality. It does not validate prices, quotas, status, capabilities, or runtime availability. See [generator:28](../../../scripts/gen-provider-catalog.mjs), line 28, [generator:60](../../../scripts/gen-provider-catalog.mjs), line 60, and [generator:86](../../../scripts/gen-provider-catalog.mjs), line 86.

Model count means the length of `PROVIDER_MODELS[entry.alias || entry.id]`. [providerModels.js:4](../../../open-sse/config/providerModels.js), line 4 imports the registry-derived map. [providers/index.js:48](../../../open-sse/providers/index.js), line 48 normalizes registry models and appends distinct configured media IDs; [providers/index.js:65](../../../open-sse/providers/index.js), line 65 builds the map. Thus OpenRouter's count includes existing paid/media entries. It is not a count of free chat offers.

The generator, committed catalog, `providerModels.js`, and `providers/index.js` have no diff between the exact base and launch head. No schema or generator behavior change is implicated by the observed difference. The Node module-type warning appears on both snapshots and is separate from the mismatch.

## Entries and smallest work orders

These are literal expected generated values at the pinned integration head. They are local snapshot counts, not live vendor inventory claims.

| Entry and committed line | Committed | Expected | Responsible narrow unit and source |
| --- | ---: | ---: | --- |
| BytePlus, [catalog:64](../../../docs/providers/catalog.mdx), line 64 | 7 | 19 | `catalog-current-provider-quotas`; [registry:26](../../../open-sse/providers/registry/byteplus.js), line 26, twelve additions, all seven old entries retained |
| Doubao, [catalog:132](../../../docs/providers/catalog.mdx), line 132 | 9 | 12 | `catalog-doubao-current-models`; [registry:18](../../../open-sse/providers/registry/doubao.js), line 18, three additions, nine old entries retained |
| OpenRouter, [catalog:301](../../../docs/providers/catalog.mdx), line 301 | 19 | 28 | `catalog-current-provider-quotas`; [registry:62](../../../open-sse/providers/registry/openrouter.js), line 62, nine additions, existing nineteen retained |
| X-Kiro, [catalog:419](../../../docs/providers/catalog.mdx), line 419 | 0 | 38 | `catalog-current-provider-quotas`; [registry:23](../../../open-sse/providers/registry/xkiro.js), line 23, empty seed replaced with 38 entries |

Each row's work order is to refresh only its generated count cell from the authorized registry snapshot. Coordinate one catalog regeneration after both units are integrated, inspect the diff for exactly these four count changes, and run the unchanged configured check. No registry rollback, fabricated model metadata, quota multiplication, checker exception, schema relaxation, or generator edit is supported. This diagnostic unit makes none of those changes. A future fix needs explicit ownership of the generated catalog path, which neither original unit's recorded path list included.

Attribution comes from owned file diffs and recorded unit scope, not commit timing:

- `add3406fbd7a66e79e5a05044c515e1d37988da4`, `port(omniroute): align current provider catalog quotas`, owns the BytePlus, OpenRouter, and X-Kiro registry deltas. Its [port record:30](parity-catalog-current-provider-quotas.md), line 30 states the twelve/nine/38 seed mappings. The existing order is `/home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/catalog-current-provider-quotas.md`. Its generated path contract excludes `docs/providers/catalog.mdx`.
- `feac2655f486b14e96e0f47bb7f2a0ad2bc30a97`, `port(omniroute): reconcile Doubao free catalog`, owns the three Doubao IDs. Its [port record:3](parity-catalog-doubao-21432.md), line 3 pins the source registry. Existing order: `/home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/catalog-doubao-current-models.md`. Its path contract also excludes the generated document.
- `git log 1f86b3..HEAD -- <four registry paths>` identifies those two content commits and integration merge `b009d429d118b25e2975a8df49d8df63137542a9`. The direct base/head registry diff has twelve, three, nine, and 38 additions respectively. No other row differs in the generated result.
- The provider-models management-policy order owns an exact auth classification and tests, forbids `open-sse/**`, and supplies no catalog models. Its diagnostic observation does not establish authorship. The accounting source is outside these two catalog units.

## Frozen source evidence and fact boundaries

No new upstream intake, fetch, search, or live vendor request occurred. Existing records were read and local frozen Git objects reused.

The [current quotas source pins:7](parity-catalog-current-provider-quotas.md), line 7 record OmniRoute #21435 head `3bf2bcf3b4ad9c5540d4acbdb6be516b80dfd349`, implementation `30da8386a3d9eda4d431817c7f7637788fa8f5f9`, and test commit `6ed63d1537cfebc5dc2796b7b1a47d4b44a67ab1`. The head's changelog alone is not implementation proof.

- BytePlus source `3bf2bcf3b4ad9c5540d4acbdb6be516b80dfd349:open-sse/config/providers/registry/byteplus/index.ts`, blob `cf4bff8244b28280698847175e620cb1a3812040`, lines 21–42 contains the fourteen current snapshot IDs. Two were already local; twelve are newly seeded. Source lines 16–19 retain different older source identities; copying the source array wholesale would discard local identities. Expected local length is therefore 19, not fourteen. Saved extraction: `/var/tmp/dd-catalog-diagnostic.pIazPa2w/source-byteplus.ts:21`.
- OpenRouter's nine exact added IDs are in `3bf2bcf3b4ad9c5540d4acbdb6be516b80dfd349:open-sse/config/freeModelCatalog.data.ts`, blob `ca0991e80792fb5c17895d81004a35e7fb92bd48`, lines 451–459. Local registry lines 62–70 carry those IDs. Saved extraction: `/var/tmp/dd-catalog-diagnostic.pIazPa2w/source-21435-catalog.ts:451`. They supplement existing entries, yielding 28.
- X-Kiro source `3bf2bcf3b4ad9c5540d4acbdb6be516b80dfd349:open-sse/config/providers/registry/xkiro/index.ts`, blob `ac2a8daa9e0d31aaa7c5daae683ae2def99b68a1`, seeds the 38 current models. Its array begins at line 9, first ID at line 11 and last ID at line 354. Saved extraction: `/var/tmp/dd-catalog-diagnostic.pIazPa2w/source-xkiro.ts:9`. The recorded mapping distinguishes twenty source-added identities from eighteen other source-current identities. Local expected length is 38.
- Doubao's [source record:3](parity-catalog-doubao-21432.md), line 3 pins #21432 head `8f2d9f4c37b5f81ad82291dfffaf6e0882ee1946`, implementation `a521b745ebc1af667285ae66dbb96bc2729d3287`, registry blob `8789404ad508469e256429c15774b547f74a0f1a`. Source `open-sse/config/providers/registry/doubao/index.ts` lines 13–15 contains `doubao-seed-2-1-pro-260915`, `doubao-seed-2-1-lite-260915`, and `doubao-seed-2-1-turbo-260628`. Saved extraction: `/var/tmp/dd-catalog-diagnostic.pIazPa2w/source-doubao.ts:13`. Three additions to nine local seeds yield 12. Removing an obsolete free-offer row did not discontinue the older registry model.

The existing [source constraints](parity-catalog-current-provider-quotas.md), line 66 describe BytePlus's 500,000 one-time shared pool and KYC/new-account metadata; OpenRouter's 1,200,000-token estimate from a shared 50-request/day pool; and X-Kiro's 15,000,000 per 30 days from a shared daily pool. These are frozen source statements, not fresh entitlements or independent live verification. Do not sum allowances over models or infer current price, status, capability, or enforcement from names, seed counts, `hasFree`, or `:free`.

Doubao's [record:5](parity-catalog-doubao-21432.md), line 5 explicitly treats zero recorded quota as unquantified, not no quota. Those constraints require no adjustment to repair these count cells. Any disputed provider fact remains unresolved pending separately authorized evidence. No capability/pricing fact work order is justified by this check.

Source boundary: frozen Git blobs and existing port/unit records only. Runtime boundary: local Node generator imports and string comparison only. Mock boundary: no mocked provider response or mock-derived availability claim. Live boundary: no provider, account, quota, pricing, storage, or gateway probe. Root helper, storage, runtime activation, security, and review gates remain unchanged.

## Retained evidence and execution

Private evidence directory: `/var/tmp/dd-catalog-diagnostic.pIazPa2w`. It is retained, not cleaned up. The environment was credential-stripped for commands, with private `HOME`, `DATA_DIR`, `TMPDIR`, and `XDG_CACHE_HOME`, `LANG=C.UTF-8`, `CI=true`, and a 300-second ceiling. No package-manager install/lint, full unit inventory, browser, e2e, production, host settings, issue, or PR operation ran.

Exact environment and source pins are in `/var/tmp/dd-catalog-diagnostic.pIazPa2w/launch.json`. The executable diagnostic was:

```sh
env -i PATH=/usr/local/bin:/usr/bin:/bin \
  HOME=/var/tmp/dd-catalog-diagnostic.pIazPa2w/home DATA_DIR=/var/tmp/dd-catalog-diagnostic.pIazPa2w/data \
  TMPDIR=/var/tmp/dd-catalog-diagnostic.pIazPa2w/tmp XDG_CACHE_HOME=/var/tmp/dd-catalog-diagnostic.pIazPa2w/cache \
  LANG=C.UTF-8 CI=true timeout 300 \
  node scripts/gen-provider-catalog.mjs --check
```

The first broad record-read output was difficult to inspect, and the initial check ran before the narrowed record review was complete. That sequencing did not follow the requested read-first order. Its entire stdout, stderr, and exit remain in `catalog.stdout`, `catalog.stderr`, and `catalog.exit`. After reading the narrow unit and port records, the same command ran again and also exited 1. The authoritative post-record files are `/var/tmp/dd-catalog-diagnostic.pIazPa2w/catalog-after-records.stdout`, `/var/tmp/dd-catalog-diagnostic.pIazPa2w/catalog-after-records.stderr`, and `/var/tmp/dd-catalog-diagnostic.pIazPa2w/catalog-after-records.exit`. Stdout is empty. Complete stderr follows:

```text
(node:3802681) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-diagnose-pri-05c923d243e88438/open-sse/config/providerModels.js is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-diagnose-pri-05c923d243e88438/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)
docs/providers/catalog.mdx drift detected. Run `npm run gen:provider-catalog` and commit the result.
```

The expected document was produced in memory with the existing exported `generateCatalog()` and written only to `/var/tmp/dd-catalog-diagnostic.pIazPa2w/expected.mdx`. Repository generator output was never written. Complete comparison is `/var/tmp/dd-catalog-diagnostic.pIazPa2w/catalog.diff`:

```diff
--- docs/providers/catalog.mdx	2026-11-28 04:51:47.915211593 +0000
+++ /var/tmp/dd-catalog-diagnostic.pIazPa2w/expected.mdx	2026-11-28 04:53:26.878776150 +0000
@@ -61,7 +61,7 @@
 | Blackbox Web | `blackbox-web` | cookie | 6 | [site](https://app.blackbox.ai) |
 | BluesMinds | `bluesminds` | apikey | 22 | [site](https://www.bluesminds.com) |
 | Brave Search | `brave-search` | apikey | 0 | [site](https://brave.com/search/api) |
-| BytePlus ModelArk | `byteplus` | freeTier | 7 | [site](https://console.byteplus.com/ark) |
+| BytePlus ModelArk | `byteplus` | freeTier | 19 | [site](https://console.byteplus.com/ark) |
 | Bytez | `bytez` | apikey | 3 | [site](https://bytez.com) |
 | CablyAI | `cablyai` | apikey | 0 | [site](https://cablyai.com) |
 | CanopyWave | `canopywave` | apikey | 5 | [site](https://canopywave.com) |
@@ -129,7 +129,7 @@
 | DIT.ai | `dit` | apikey | 2 | [site](https://dit.ai) |
 | Docker Model Runner | `docker-model-runner` | apikey | 0 | [site](https://docs.docker.com/ai/model-runner/) |
 | DotHoosh | `dothoosh` | apikey | 0 | [site](https://gateway.dothoosh.com) |
-| Doubao | `doubao` | apikey | 9 | [site](https://www.volcengine.com/product/doubao) |
+| Doubao | `doubao` | apikey | 12 | [site](https://www.volcengine.com/product/doubao) |
 | Doubao Web | `doubao-web` | cookie | 2 | [site](https://www.dola.com) |
 | DuckDuckGo AI Chat | `duckduckgo-web` | none | 6 | [site](https://duckduckgo.com/aichat) |
 | DXNT | `dxnt` | apikey | 0 |  |
@@ -298,7 +298,7 @@
 | OpenDesign Go | `opendesign-go` | apikey | 33 | [site](https://go.open-design.ai) |
 | Openference | `openference` | oauth | 0 | [site](https://openference.com) |
 | Openference (API key) | `openference-api` | apikey | 0 | [site](https://openference.com) |
-| OpenRouter | `openrouter` | freeTier | 19 | [site](https://openrouter.ai) |
+| OpenRouter | `openrouter` | freeTier | 28 | [site](https://openrouter.ai) |
 | OpenVecta | `openvecta` | apikey | 0 | [site](https://openvecta.com) |
 | Opper | `opper` | apikey | 0 |  |
 | OrcaRouter | `orcarouter` | apikey | 5 | [site](https://www.orcarouter.ai) |
@@ -416,7 +416,7 @@
 | Xiaomi MiMo Token Plan | `xiaomi-mimo-token-plan` | apikey | 2 | [site](https://mimo.mi.com) |
 | Xiaomi MiMo (Token Plan) | `xiaomi-tokenplan` | apikey | 12 | [site](https://mimo.xiaomi.com) |
 | XInference | `xinference` | apikey | 0 | [site](https://inference.readthedocs.io) |
-| X-Kiro | `xkiro` | apikey | 0 | [site](https://xkiro.com) |
+| X-Kiro | `xkiro` | apikey | 38 | [site](https://xkiro.com) |
 | Y-API | `y-api` | apikey | 0 | [site](https://y-api.bestvirtualgoods.com) |
 | Yi (01.AI) | `yi` | apikey | 1 | [site](https://01.ai) |
 | Yolo-Auto | `yolo-auto` | apikey | 1 |  |
```

Baseline comparison used `git archive 1f86b3852f74cf07c8e04f8c925235d4e3d684b8`, extracted privately to `main-source/`, then ran the same direct command there. Exit is 0; stdout is exactly `docs/providers/catalog.mdx is up to date.`. Full `/var/tmp/dd-catalog-diagnostic.pIazPa2w/main.stdout`, `/var/tmp/dd-catalog-diagnostic.pIazPa2w/main.stderr`, and `/var/tmp/dd-catalog-diagnostic.pIazPa2w/main.exit` remain. This baseline result does not override the integration failure.

## Report qualification

The initial direct `node scripts/check-docs.mjs` run exited 0 before this report was tracked. That result did not qualify the new report. The subsequent gate rejected the report because private artifact Markdown links were resolved as repository targets. The correction preserves those citations as literal private paths and line references. The tracked-report docs check was rerun in the same private environment with a 300-second ceiling and exited 0. Complete stdout is `Documentation integrity checks passed.`; stderr is empty. Files `docs.stdout`, `docs.stderr`, and `docs.exit` retain the initial output. The first tracked-report correction exposed invalid Markdown line anchors; its failure remains in `docs-link-fix.stdout`, `docs-link-fix.stderr`, and `docs-link-fix.exit`. Line numbers are now citation text, and file links have no line anchors. The final corrected result is retained as `docs-link-fix-final.stdout`, `docs-link-fix-final.stderr`, and `docs-link-fix-final.exit`. This qualifies REPORT ONLY. It does not qualify the catalog or product.

Only this report is changed. Catalog, tests, CI, generator output, and failure baseline remain untouched. The catalog failure remains diagnostic evidence and is not recast as a unit-report gate failure or a pass from a prior green stage.
