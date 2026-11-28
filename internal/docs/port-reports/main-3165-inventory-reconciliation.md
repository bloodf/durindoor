# Main 3165 inventory reconciliation

Merged exact public `1a790a2b16380245b33774e6c019407c1e00e252` (tree `32dd2746bd89ba5c56d7f126fbf56a1df6a128ad`, `fix(translator): preserve tool identity, images and token totals (#2764)`) into qualified private integration `759f20a25574ccec2285060c79ed631e7e4c240f`. The public parent of `1a790a2b16` is `4dc15e6a50875c765ef8e6fd253cf8417219c313` (#2761). `44c38b7b89ecc7af07a92e0d91e0fdfa41cf3e35` and reviewed `3165f9f925db8f24201d7747f3632aef82951e31` (tree `6b7205a05e3e81fb11d34b0080556961a527f0b9`) are ancestors of that public commit. No TrainA combo, playground, or ResetCredits story changes were imported. No main push.

`#2764` changes only four translators and seven regression tests:

- `open-sse/translator/request/gemini-to-openai.js`
- `open-sse/translator/request/openai-to-ollama.js`
- `open-sse/translator/response/claude-to-openai.js`
- `open-sse/translator/response/openai-to-claude-json.js`
- `tests/translator/fleet-upstream-gemini-id-collision.test.js`
- `tests/translator/ollama-cloud-thinking.test.js`
- `tests/translator/port-3254-empty-tool-calls.test.js`
- `tests/translator/v5-1335-tool-result-pairing.test.js`
- `tests/unit/non-streaming-forced-client-sse.test.js`
- `tests/unit/omni-nov21-translator-claude-gemini.test.js`
- `tests/unit/port-5250-claude-nonstream-usage.test.js`

Those files auto-merged. They do not touch UI or the Storybook inventory.

`git merge-tree --write-tree` against integration `759f20a255` and public `1a790a2b16` produced conflicted tree `50ea34df4888843846e5a3948e00e16768b39cec`. The only conflicts were:

- `src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js`. The single hunk is the qualified Azure import, absent on public and on merge base `4697907ce0`. The resolved file keeps `AzureDeploymentPoolFields`, `azureDeploymentDraft`, `azureDeploymentPayload`, and `validAzureDeployment`, and it keeps the reviewed `import api from "@/shared/utils/api"`. No body, payload, JSX, or API behavior was rewritten. The resolved file matches the conflicted automatic tree with those conflict markers removed.
- `tests/e2e/storybook-surfaces.json`. Hashes, approvals, scenario IDs, and retirements were not hand-edited.

`tests/vitest.config.js` is exact reviewed blob `f473e268cf8a820d0a04e42d02138b6ba4da1503` from the automatic merge. The earlier rollback of that file to `e14883854c615c3a7135c18350ba2284689c4f80` was unauthorized and stays retracted. No classifier, test, or generator was edited for the config. `tests/__baseline__/known-fails.txt` is the empty blob `e69de29bb2d1d6434b8b29ae775ad8c2e48c5391` on both parents and the result.

`node scripts/gen-v5-stories.mjs` exited 0: 206 surfaces, 1218 scenarios, no tracked story diff. `pnpm exec storybook build` exited 0 and wrote ignored `storybook-static/index.json`. Each parent manifest was reconciled with `reconcileStorybookInventory` against that index. The reconciled row sets matched, so no approval was selected by hand. `node scripts/sync-storybook-inventory.mjs --check` and `node scripts/check-storybook-coverage.mjs --mode inventory` both exited 0.

| Inventory | Private `759f20a255` | Public `1a790a2b16` | Merged result |
| --- | --- | --- | --- |
| Source rows | 661 | 661 | 665 |
| Approved rows | 195 | 194 | 192 |
| Pending rows | 466 | 467 | 473 |
| Reference rows | 1510 | 1510 | 1510 |
| Pending references | 1498 | 1498 | 1498 |

The 12 approved reference records and all 6 historical inventory rows remain. New pending rows with no prior approval: `AzureDeploymentPoolFields.js#AzureDeploymentPoolFields`, `ComboPromptFields.js#ComboPromptFields`, and `TokenSaverPolicyFields.js#TokenSaverPolicyFields`. `ModelsCardContext` and `ModelVisibilityControls` both remain. Changed source hashes demoted `apiKeyPolicy.js#[module]`, `updateCompatibleProviderNode.js#[module]`, and `ModelAvailabilityBadge.js#ModelAvailabilityBadge`; each kept one historical approval. `ComboPromptFields` is pending in this census. The separate combo successor was not started.

Built index SHA-256 is unchanged: `753d2cd214edadfe320d018c645d2147ba0a800d0693ffb3c8ac5c70c41869f2`. Source census SHA-256 changed from private `63051d891b06f81503e7118f4d837ed8fe37d4b28de66181554f89691f54ef1b` and public `ba5198f208ff46ce2df7c729db3a2390959259836a6586110b89075ec077e69a` to `4343f05fc0dd584d6cf53b9f3aac43f24c390142994baed1cfdd533dc3271f06`.

The conflicted automatic tree differs from this merge only in the AddApiKeyModal marker removal, the generated inventory, and this report. Catalog relocation fixture edits are not in this merge commit.

## Provenance retained from `708b78665f`

Commit `708b78665f14bc9b095e99bfed34333cc45c4d28` audited earlier automatic merges. It merged reviewed public `3165f9f925` into qualified `85fa4c9181` as `d719acc497`, then merged qualified `0a4cb12786` as `5e116c53ae`. Automatic trees were `2e69b954d788b46e01c5ecd5ff75d64088141a82` and `f726a8240aa854d1c90d98df6e97aa3b5be7821a`. Those committed results differed from the automatic trees only by inventory or this class of report. No source, test, or generator file was hand-edited there. Those merges are not this commit.

Private environment `/var/tmp/dd-orq.DqYYcQ` used stripped HOME, DATA_DIR, temporary and cache directories. Root and test installs were offline from the existing pnpm store. Each command had a 295-second ceiling. Root integration was `759f20a25574ccec2285060c79ed631e7e4c240f` immediately before this commit. No browser, app build, full suite, live provider, or main shipment is claimed.

## Fixture reproduction

On merge commit `910cd154ff1060a29bf6da5d73aaeee34055a4d3`, before the path correction, the private command `cd tests && node node_modules/vitest/vitest.mjs run unit/frozen-existing-contract-4959.test.js unit/qwen-cloud-region-discovery-2034.test.js --maxWorkers=2` exited 1. `frozen-existing-contract-4959.test.js` failed to collect: `Cannot find module '/open-sse/services/clinepassModels.js'`. `qwen-cloud-region-discovery-2034.test.js` ran 39 tests, 38 passed, and `leaves another provider's resolver untouched` failed with `Cannot read properties of undefined (reading 'map')` at line 393. Log: `/var/tmp/dd-orq.DqYYcQ/tmp/fixture-before.log`.

The correction changes only those two specifiers to `open-sse/services/catalogs/clinepassModels.js` and `open-sse/services/catalogs/cloudflareModels.js`. Assertions, mocked DTOs, and production behavior stay as they were.

## Focused verification

On fixture commit `4638347430dff2e637d7ecbd8c9691748d9a7f6d`, one private command ran the two corrected fixtures and the three focused files: `cd tests && node node_modules/vitest/vitest.mjs run unit/frozen-existing-contract-4959.test.js unit/qwen-cloud-region-discovery-2034.test.js unit/1300-v5-storybook-inventory.test.js unit/vitest-config-runtime.test.js unit/vitest-projects-classifier.test.js --maxWorkers=2`. Exit 0. Five files, 89 tests passed, 0 failed: classifier 43, Clinepass contract 2, config runtime 2, Qwen discovery 39, strict inventory 3. The Clinepass case still printed `Could not fetch System One provider nodes` and passed. Guards on that commit passed: non-empty report, config blob `f473e268cf8a820d0a04e42d02138b6ba4da1503`, empty known-fails blob, and ancestry of `3165f9f925`, `44c38b7b89`, `4dc15e6a50`, and `1a790a2b16`. Log: `/var/tmp/dd-orq.DqYYcQ/tmp/focused-after.log`.

This documentation commit does not change source, inventory, config, or tests. Root integration was still `759f20a25574ccec2285060c79ed631e7e4c240f` before the commit. No full suite, browser, main push, or live qualification is claimed.
