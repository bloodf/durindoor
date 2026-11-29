# Storybook Token Saver source drift triage

## Finding

The inventory mismatch is expected after the authorized Claude cache lifetime control changed `TokenSaverClient.jsx`. Current main `dc624113dc5` has SHA-256 `b7ff2cfe3ae7c6502a74137cf2e51bd34b7a91fe0e581864282fb32b08d8d0b4`, which is what the current `tests/e2e/storybook-surfaces.json` records for both `TokenSaverClient` and `settingFeedback`. Integration head `056d10250eca80fd1da37142494beb53cff055ae` has source SHA-256 `1372ce2c151541cba9b4648ece4d668b52b8e888e1e95bc81ca3cdb47d03bc21`. The source delta adds Claude cache lifetime state, setting persistence/load handling, and the corresponding settings card. The originating authorized change is `35b3451514074d9d43603a1166f249c236d84794` (`feat: add Claude cache lifetime control`); subsequent `94863b7d836` and `8107fbcab0f` fix keyboard focus behavior in the shared control.

This is source-hash drift, not evidence that the new UI or its Storybook scenarios were built or visually verified. The source report `claude-cache-ttl-ui-nov27.md` explicitly says browser evidence was not captured and exact-head review/full CI remain outstanding.

## Scenario provenance and built identity

The existing `TokenSaverClient` row is `pending`, with three scenario IDs: `production-savers-tokensaverclient--settings`, `--unavailable-services`, and `--overview`. Their stored provenance names `TokenSaverClient.stories.jsx#Settings`, `#UnavailableServices`, and the overview composition, and records dependencies including `.storybook/network.js`, `.storybook/preview.jsx`, `.storybook/fixtures.js`, `TokenSaverOverview.js`, and `PxpipeClient.js`. The source-hash entries for TokenSaverClient are stale on integration. The sibling `settingFeedback` row also contains five scenario associations; reconciliation must preserve/remap their existing story IDs and update only pending proposals as the canonical tool specifies.

The manifest's `builtIndexSha256` (`753d2cd214edadfe320d018c645d2147ba0a800d0693ffb3c8ac5c70c41869f2` in the main inventory) identifies a prior built catalog; it is not proof of a build at integration head. `storybook-static/index.json` is absent in this worktree. Do not infer that a scenario's runtime artifact exists from its manifest ID or historical source evidence.

## Canonical workflow and minimal repair

`scripts/sync-storybook-inventory.mjs` states that it runs after `storybook:build`. Its reconciliation logic associates scenarios through the built index and exact story import path, refreshes source hashes, and demotes invalidated approvals to pending while preserving historical approval records. It explicitly cannot approve a surface, classify an exception, or produce runtime qualification evidence (`scripts/sync-storybook-inventory.mjs:1-3, 67-103, 123-125`). The coverage checker requires exact current source hashes and complete built identity even for pending scenarios (`scripts/check-storybook-coverage.mjs:155-165`).

Minimal paths when the allowed build environment is available:

1. On the exact candidate head, run the repository Storybook build to create `storybook-static/index.json`.
2. Run `node scripts/sync-storybook-inventory.mjs --check`; if it reports a difference, run `node scripts/sync-storybook-inventory.mjs --write`, then inspect the manifest diff. Preserve scenario provenance and historical dispositions; do not hand-edit hashes or mark proposals approved.
3. Run the inventory-mode coverage checker with the newly built index. Any runtime/visual claim still requires its separate candidate-bound artifact evidence and review; inventory reconciliation alone leaves `runtimeStatus` pending.

## Execution evidence and limits

Read-only attempt (credential-stripped environment, private `/var/tmp` paths, 295-second ceiling):

```text
env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/var/tmp/storybook-triage-home DATA_DIR=/var/tmp/storybook-triage-data TMPDIR=/var/tmp/storybook-triage-tmp XDG_CACHE_HOME=/var/tmp/storybook-triage-cache npm_config_cache=/var/tmp/storybook-triage-npm timeout --kill-after=5 295 node scripts/sync-storybook-inventory.mjs --check
```

It exited 1 before reading the inventory because this checkout has no installed `@babel/parser` dependency (`ERR_MODULE_NOT_FOUND` imported by `scripts/check-storybook-coverage.mjs`). No install or build was attempted, in keeping with the instruction. The missing `storybook-static/index.json` independently prevents canonical reconciliation here. No source, test, or inventory file was edited; this report is the only intended change.
