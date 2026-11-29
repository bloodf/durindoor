# Authorized late-read fixture correction

The revised work order authorizes only the late-bulk-refresh fixture to model an already-in-flight read resolving after cancellation. This supersedes the outstanding fixture-blocker statements below; it does not reclassify earlier native timeouts as passes.

On exact committed head `107abf2c3db0a4794be7560df9b636a999076530`, the complete `models-card-probe-context.test.js` file reproduced 9 passes and 1 failure. The old native ReadableStream fixture threw `TypeError: Invalid state: Controller is already closed` at line 77 before reaching its stale-result assertions. Log: `/var/tmp/dd-inventory-compose.asafkark/tmp/fixture-before-107abf.log`.

Only that case now uses a controlled reader with a pending `read()` promise, a cancellation spy and lock release. It asserts exactly one read before refresh, exactly one cancellation on refresh, then resolves the original in-flight read with the same late failure payload. The existing no-error and no-persistence assertions are unchanged. The late payload is still delivered; no thrown error is caught or ignored to satisfy the test. All other cases, assertions and production code remain unchanged. The complete fixture then passed 10/10, exit 0. Log: `/var/tmp/dd-inventory-compose.asafkark/tmp/fixture-after.log`.

The final integration refresh `107abf2c3d` passed canonical inventory `--check`, documentation integrity and five existing suites, 80/80 tests, on its exact committed head. Logs: `tmp/final-refresh-sync.log` and `tmp/final-refresh-evidence.log` under `/var/tmp/dd-inventory-compose.asafkark`. This correction changes only this report and `tests/unit/models-card-probe-context.test.js`. The inventory and production census are unchanged, so no additional inventory authoring occurred. Latest private integration remains `fd2234f3a4a7b8225d3f6f743c5b337cefea1526`; reviewed public remains `1a790a2b16380245b33774e6c019407c1e00e252`. Exact revised evidence passed on committed correction `256c4d464c060ea6346a9b1029642f041c61d6de`: documentation integrity exit 0 and all six unchanged evidence targets passed, 90/90 tests, exit 0. The exact-config and public-ancestry guards passed in that same command. Log: `/var/tmp/dd-inventory-compose.asafkark/tmp/six-suite-committed.log`. Against final automatic integration tree `dbf94ae9e218916ac1553c4a913a1313b2ff5637`, this correction changes only the explicitly authorized fixture and this report. All required scoped failures are resolved. Prior broad native timeouts remain failed receipts; full-inventory and live qualification are not claimed. This documentation receipt changes no tested source, fixture or generated inventory.

---

# Final integration refresh

After the committed five-suite evidence also passed 80/80 on `3b98c2767f1edceb2b49acee7f96cb26cdb9d722` with docs integrity exit 0, root integration advanced to `fd2234f3a4a7b8225d3f6f743c5b337cefea1526`. Its four-file delta is the independently qualified atomic passkey enrollment change `513f256b42bb56b43dc9b01c8c0d66cc1e898d3f`: one report, two backend source files and one test. There is no UI or Storybook census delta.

This final refresh merges retained parent `3b98c2767f1edceb2b49acee7f96cb26cdb9d722` and qualified root `fd2234f3a4a7b8225d3f6f743c5b337cefea1526` automatically. Exact automatic tree is `dbf94ae9e218916ac1553c4a913a1313b2ff5637`; only this report is authored against that tree. The generated inventory remains unchanged and will receive a canonical read-only check and exact committed-head evidence. No source, test or generated file is hand-edited in this refresh. Prior five-suite log is `/var/tmp/dd-inventory-compose.asafkark/tmp/exact-final-evidence.log`. The additional legacy late-event fixture failure recorded below remains outstanding; no broad native pass is claimed.

---

# Authorized batch-probe composition and inventory refresh

This receipt supersedes the previous unresolved-conflict and documentation-link status below. It does not turn earlier timed-out native runs into passes. The updated work order authorizes exactly the six ModelsCard conflict hunks and the twelve recorded missing-target corrections.

Current private integration `01c66f89a8425b6d020c292ca5b6eb0328d1d821` is merged into retained result `561a65f5c685ffeacc271434689513b411e2611c`. Actual fetched public remains `1a790a2b16380245b33774e6c019407c1e00e252`, with reviewed `3165f9f925db8f24201d7747f3632aef82951e31` retained. New private imports include provider batch probes, canonical client writer names, models.dev persistence/readback, guarded passkey APIs and pending-MFA identity. They are automatic reviewed imports; none was discarded to satisfy old forbidden-path flags.

The reconstructed automatic merge tree is `e55eed2f288f3aabe76cc2bf058b4fd908fea876`. Its sole source conflict is ModelsCard. All six conflict resolutions select the verified incoming batch behavior: progress/error/account state, exact expected-map lookup, completion tracking, incomplete-stream errors, user-visible catch errors, and ownership-guarded persistence. The expected map retains full IDs such as `org/model`, including provider aliases containing slashes, while rejecting unknown and duplicate events. Incoming cancellation cleanup and retired-context ownership remain intact. The reader implementation is byte-identical to the incoming candidate. Outside the conflict hunks the automatic source merge is retained.

The exact resolved tree before adding this receipt is `7196d087a239f52315dc4b9fb3c8aa23f5f9eb1f`. Against the automatic tree, changes are confined to the authorized ModelsCard conflict, generated inventory and ten historical reports containing the twelve link diagnostics. This receipt adds the port report itself. No tests, config, generator, classifier, baseline, registry workflow or dependency manifest differs from the automatic merge tree. The immutable reviewed config remains `f473e268cf8a820d0a04e42d02138b6ba4da1503`. Test-removal heuristic flags on earlier automatic imports are not grounds to roll back reviewed coverage.

Only Markdown link destinations were changed in the ten historical reports. Each destination was verified as a tracked module using `git cat-file -e HEAD:<path>`; the current locations are `open-sse/services/catalogs/{copilot,qoder,cline,clinepass,kiro,cursor}Models.js`. Link labels, historical text and recorded dispositions were preserved. `node scripts/check-docs.mjs` now exits 0. Exact replacements are recorded in the private run's `tmp/docs-replacements.json`.

Canonical generation produced 206 review surfaces and 1218 scenarios with no tracked generated-story changes. The Storybook-only build passed on composed source. Canonical `sync-storybook-inventory.mjs --write` and `--check` passed. The inventory remains 667 rows, 192 retained approved, 475 pending, 1510 references including 1498 pending, and 6 historical rows. All approvals remain reconciler-controlled; no scenarios, approvals or retirements were hand-edited. Source census SHA-256 changed from `f9f6cfb2d7678e8fc517019380719160c21c4aff6a796038830739bc6f36204b` to `2bbbc797f534bdb834636ecf66ad24026ebe14ac3725d433c3af1773ba0d66d8`. Built index SHA-256 remains `753d2cd214edadfe320d018c645d2147ba0a800d0693ffb3c8ac5c70c41869f2`. Runtime status remains pending.

Private run: `/var/tmp/dd-inventory-compose.asafkark`. All build/test children use stripped environments, private HOME/DATA_DIR/TMPDIR/cache, two test workers, and 295-second command ceilings. Existing batch-probe UI/API suites passed 32/32 before commit. Additional probe checks ran 27 tests: 26 passed, one failed in `models-card-probe-context.test.js`, case `ignores late bulk events after an account refresh`. Its line 77 enqueues into the stream after account refresh has cancelled the reader, throwing `TypeError: Invalid state: Controller is already closed`. The reader is unchanged from the incoming batch candidate. This is a concrete retained compatibility failure, not a full checkpoint pass; neither the test nor the cancellation contract was weakened. Logs are `tmp/batch-probe.log` and `tmp/probe-regressions.log` under the private run.

The exact updated evidence from the plan passed on committed merge `1d251d9a12d5ef16fcf658a9f9575e98248b77fa`: documentation integrity exit 0; five existing suites, 80/80 tests, exit 0. The immutable-config and public-ancestry guards passed in the same command. Log: `/var/tmp/dd-inventory-compose.asafkark/tmp/exact-evidence.log`. Merge parents are `561a65f5c685ffeacc271434689513b411e2611c` and `01c66f89a8425b6d020c292ca5b6eb0328d1d821`; committed merge tree is `6204983b822a709c3d688c0499a5ca656222cadb`. Latest private integration remained `01c66f89a8425b6d020c292ca5b6eb0328d1d821` at the final recheck. This subsequent receipt changes only documentation. The additional failing fixture requires a separate authorized resolution before broad native qualification can pass. No whole-app build, browser, full-inventory replay, live provider, push, or main shipment was performed.

---

# Current combined inventory reconciliation

This section supersedes prior candidate qualification statements below. The earlier config rollback rationale is retracted. The exact reviewed incoming Vitest config remains `f473e268cf8a820d0a04e42d02138b6ba4da1503`; no classifier, test assertion, generator, or baseline was changed.

Private integration `66a4940b0480f09b8f42216009a89bfc1682ebf2` was merged with actual fetched public `1a790a2b16380245b33774e6c019407c1e00e252` as `b8240281ba`. Its reconstructed conflicted automatic tree is `95b3f966e7fc61cd6cdf2cf3f437fb2cae3ce8a7`. The only source resolution removed import conflict markers while retaining both Azure deployment helpers and the reviewed API import. The inventory used the private parent temporarily and was regenerated below. No body or JSX behavior was authored.

This correction retains exact prior receipt `0260bbb0e45f3e50e78ecaf76d8d084912aef19d` as its second merge parent, first parent `b8240281ba`. The reconstructed automatic tree is `96ed4ec7318583be076737b64b5f8237960ba9b9`. Only generated inventory and this report differ from that automatic tree. Both catalog fixture relocations arrive automatically from the retained receipt. Earlier fixture reproduction and provenance of `708b78665f14bc9b095e99bfed34333cc45c4d28` remain below.

Canonical `node scripts/gen-v5-stories.mjs` produced 206 surfaces and 1218 scenarios with no tracked story changes. The Storybook build completed successfully. Each of the private, public, and retained receipt manifests was passed through `reconcileStorybookInventory` against the actual built index. Only approvals surviving that reconciler were retained; inconsistent approvals would fail the combination. Historical retirement records were preserved. Canonical `sync-storybook-inventory.mjs --write` and `--check` both passed.

The final inventory contains 667 rows, 192 retained approved rows, 475 pending rows, 1510 references including 1498 pending references, and 6 historical rows. The retained receipt had 665 rows, 192 approved, and 473 pending. New CheckinClient and CheckinPage rows and changed Sidebar source hashes are honestly pending. ComboPromptFields remains inventoried and pending. Runtime qualification remains pending.

Source census SHA-256 changes from retained `4343f05fc0dd584d6cf53b9f3aac43f24c390142994baed1cfdd533dc3271f06`, private `63051d891b06f81503e7118f4d837ed8fe37d4b28de66181554f89691f54ef1b`, and public `ba5198f208ff46ce2df7c729db3a2390959259836a6586110b89075ec077e69a` to `f9f6cfb2d7678e8fc517019380719160c21c4aff6a796038830739bc6f36204b`. Built index SHA-256 remains `753d2cd214edadfe320d018c645d2147ba0a800d0693ffb3c8ac5c70c41869f2`.

Private run directory is `/var/tmp/dd-inventory-final.5oqkjy5y`. Offline installation lacked pinned package-manager metadata. Existing installed dependencies were copied into this checkout and broken copied links repaired; no dependency manifests changed. All build and test children use a credential-stripped environment, private HOME/DATA_DIR/TMPDIR/cache, two test workers, and a 295-second command ceiling. The two fixture tests plus exact-list settings, complete-settings, and MCP guards passed 94/94 before commit. Required focused tests on the committed result are recorded in the subsequent receipt. No full checkpoint, browser, live provider, main push, or release qualification is claimed. Earlier broad native timeouts remain failed, not superseded by focused checks.

## Committed focused receipt

Candidate `df3079c5c88722f24bff16ffc993fccc00a5387c` passed the unchanged strict inventory, config runtime, and project classifier suites: 3 files, 48 tests, exit 0. The config immutable-blob guard and public `3165f9f925` / `1a790a2b16` ancestry guards passed in the same private command. Log: `/var/tmp/dd-inventory-final.5oqkjy5y/tmp/focused-committed.log`. Its merge parents are `b8240281baba72444cab7cef33ee3e333c0a1922` and `0260bbb0e45f3e50e78ecaf76d8d084912aef19d`. The automatic merge tree comparison allows exactly the generated inventory and this report. This receipt establishes focused correctness only and does not qualify the newer integration described below.

The same three suites also passed 48/48 on committed documentation successor `b77f8eee2db68e2b8adb61a2770d6e0bb6ac5db7`, with clean-tree, exact-config, and public ancestry guards. Log: `/var/tmp/dd-inventory-final.5oqkjy5y/tmp/focused-final.log`. Repository documentation integrity exited 1 with 12 missing-target findings in other existing port reports referencing relocated catalog modules, including copilotModels, qoderModels, clineModels, and clinepassModels. Full output: `/var/tmp/dd-inventory-final.5oqkjy5y/tmp/docs.log`. Those reports are outside this correction; no links or source were rewritten to suppress the failure. This final documentation receipt changes no tested source or generated inventory.

## New integration conflict blocks final handoff

The final recheck found root integration had advanced from `66a4940b0480f09b8f42216009a89bfc1682ebf2` to `64a99a2a899cb31e5f42d4ed7913741a167b01af`, merging provider batch-probe candidate `be006e7a3a7f41975441612e357103e0f34783ac`. This is an eight-file source/test/report delta. It is not silently omitted from the qualification claim: this candidate is incomplete against that new root and is not a qualified handoff.

Read-only `git merge-tree --write-tree df3079c5c88722f24bff16ffc993fccc00a5387c 64a99a2a899cb31e5f42d4ed7913741a167b01af` produced conflicted automatic tree `aa7007bef88525a1cbc8e554fdab77bb5a11cc17`. The only conflicting path is `src/app/(dashboard)/dashboard/providers/components/ModelsCard.js`. No merge was started and no source resolution was authored. The current authorization requires reporting new source conflicts before editing. Exact conflict hunks from that tree follow. The line numbers refer to the temporary merge-tree blob, not production source.

```text
155: <<<<<<< HEAD
156: ||||||| 66a4940b04
157:   const [probeErrors, setProbeErrors] = useState({});
158:   const testError = formatModelProbeErrors(probeErrors);
159: =======
160:   const [batchMessage, setBatchMessage] = useState("");
161:   const [batchError, setBatchError] = useState("");
162:   const [probeConnectionId, setProbeConnectionId] = useState("");
163: >>>>>>> orq/tp5znk/integration

495: <<<<<<< HEAD
496:           const modelId = result.model.slice(`${providerAlias}/`.length);
497: ||||||| 66a4940b04
498:           // Drop events that arrive after Stop so a cancelled run cannot write.
499: =======
500:           const modelId = expected.get(result.model);
501: >>>>>>> orq/tp5znk/integration

505: <<<<<<< HEAD
506: ||||||| 66a4940b04
507:           const modelId = result.model.substring(result.model.lastIndexOf("/") + 1);
508: =======
509:           completed.add(result.model);
510:           setBatchMessage(`Testing ${completed.size} of ${currentSelected.length} models…`);
511: >>>>>>> orq/tp5znk/integration

520: <<<<<<< HEAD
521: ||||||| 66a4940b04
522: =======
523:       if (!abortCtrl.signal.aborted && (streamError || !streamDone || completed.size !== currentSelected.length)) {
524:         setBatchError(streamError || "The batch ended before all selected models completed. Retry selected models.");
525:       }
526:       setBatchMessage(`${abortCtrl.signal.aborted ? "Cancelled" : "Completed"} ${completed.size} of ${currentSelected.length} models.`);
527: >>>>>>> orq/tp5znk/integration

538: <<<<<<< HEAD
539:       if (err.name !== "AbortError") console.error("Bulk test failed:", err);
540: ||||||| 66a4940b04
541:       if (err.name !== "AbortError") console.error("Bulk test failed:", err);
542: =======
543:       if (!abortCtrl.signal.aborted) setBatchError(err.message || "Batch test failed. Retry selected models.");
544:       setBatchMessage(`${abortCtrl.signal.aborted ? "Cancelled" : "Completed"} ${completed.size} of ${currentSelected.length} models.`);
545: >>>>>>> orq/tp5znk/integration

554: <<<<<<< HEAD
555:       persistModelTestResults(collector.results());
556: ||||||| 66a4940b04
557:       persistModelTestResults(collector.results());
558:       setTestingBulk(false);
559:       abortControllerRef.current = null;
560: =======
561:       // A retired context cannot write over its replacement run.
562:       if (abortControllerRef.current === abortCtrl) persistModelTestResults(collector.results());
563: >>>>>>> orq/tp5znk/integration
```

The source merge must be resolved under a further explicit scope judgment, then the inventory must be regenerated on that combined source and exact-head checks rerun. Full native qualification remains outstanding. The retained broad runs that timed out remain failed.

---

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


## Canonical successor after combo, Check-in and GLM story integration

Exact input base: `ca8351c814d1e0705b504e8b1f199bdaa7cff40d`. This is the current private integration ref and includes qualified Check-in `4f1ac7bbb4f369d0fb9f9d1ffa45495194907053`, the combo UI, and the integrated Check-in and GLM story registrations. The latest implementer instruction resumed this work after the earlier #2792 generation hold. No accepted #2792 successor is included or claimed. Any subsequent Modal source change requires regeneration before the writer is released.

Built the actual integrated source with `pnpm run storybook:build`, then ran `node scripts/sync-storybook-inventory.mjs --write`. Both exited 0 under a stripped environment with disposable HOME, DATA_DIR, cache and temporary directories in `/var/tmp/dd-storybook-7w0qc8qi`; each command used `timeout 295`. Build warnings are retained in `storybook-build.log`; no browser or runtime qualification is claimed.

Generated inventory: 670 source rows, 192 retained approved rows, 478 pending rows, 1512 reference rows, 12 approved references, 1500 pending references, and 6 historical rows. The built catalog contains 2554 stories. All approved rows and reference records are unchanged from the base. The generator added four pending scenario associations each to CheckinClient and GlmResetCardsModal. Combo and navigation hashes were already current in the base and remain unchanged. No approval was granted.

Built-index SHA-256: `0257950122f915bb14a7435518ce1a67cf190d2d00840c26e58427c15551ebc7`. Source-census SHA-256: `1b871c8fbf8fb15219f5e5bd59e3b26e28ef63eaa70f4203fda3a046639d2f47`.

Exact input-source snapshot: `/var/tmp/dd-storybook-7w0qc8qi/input-source.json`, SHA-256 `34a86a152a0e750f05064357855ccfc5f952bd52b9b1d67e08be4c04c992c98b`. This sorted path-to-SHA-256 map covers tracked src and .storybook inputs, inventory generator and validator, root package/lockfile and Vitest config. It was recorded before generation and compared against the source with no drift. Relevant input hashes:

- `src/app/(dashboard)/dashboard/combos/components/ComboFormModal.jsx`: `ff97e3b54f43acc1a410df19eb2ffc3cc24510e479b67a8e5b7788c03518d672`
- `src/shared/components/ComboPromptFields.js`: `8061e2e5e80408baa0f7a7fa196798b2b8e63fca6b26da4431a8dbac85f387e1`
- `src/app/(dashboard)/dashboard/checkin/page.js`: `ec49c63231e87402169c3d547ecd879ddf08f955ea2c7fed07494146f7e7c3be`
- `src/app/(dashboard)/dashboard/checkin/CheckinClient.js`: `04199956c6172ebadd5068f985ac1ec46b1628a1d4f122f9e167fcb9d8704f14`
- `src/app/(dashboard)/dashboard/checkin/CheckinClient.stories.jsx`: `c4e5bbdbbb948500af2a0448c303dee9f90322e335abe516b04f4acc18c1f88f`
- `src/shared/components/SidebarNavIcons.js`: `ed2616352bfba512f291d0a5b319cdb24651723ab5e41d60ab74a26c7de4a083`
- `src/shared/ui/shell/Sidebar.jsx`: `7345de5df10de9d3cfa37d78b8e6e940ad6e514c181d1d0f60416bd393148000`
- `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/GlmResetCardsModal.js`: `0432ef351f40582f98dfc1301f954bc461df845b9b29e8418a26d68ff73e1e7d`

Reviewed public `3165f9f925db8f24201d7747f3632aef82951e31` remains an ancestor. Vitest config blob remains `f473e268cf8a820d0a04e42d02138b6ba4da1503`. Production source, validators, tests, and baseline are unchanged. Exact candidate head and post-commit verification are recorded below once available. Sync retains the writer pending independent evidence and a source-drift check.

Post-commit candidate verification: exact inventory head `25ea8d799fdbdf094c44287f52484f2ca70d12b6`, based on `ca8351c814d1e0705b504e8b1f199bdaa7cff40d`. `timeout 295 node scripts/sync-storybook-inventory.mjs --check` exited 0. From `tests/`, `timeout 295 node node_modules/vitest/vitest.mjs run unit/1300-v5-storybook-inventory.test.js unit/vitest-config-runtime.test.js unit/vitest-projects-classifier.test.js --maxWorkers=2` exited 0: 3 files and 48 tests passed (3 inventory, 2 config runtime, 43 classifier). Logs: `/var/tmp/dd-storybook-7w0qc8qi/canonical-check.log` and `focused.log`. Input snapshot comparison still reports no drift; the private integration ref still equals the exact input base. The failure baseline remains empty. This appended verification receipt changes only this report; the same canonical check and focused tests will also run after its commit, with the resulting exact head and logs recorded outside the tree. Independent exact-head review remains outstanding, and Sync retains writer authority.
