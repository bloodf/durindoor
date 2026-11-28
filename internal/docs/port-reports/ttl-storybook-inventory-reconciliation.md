# TTL Storybook inventory reconciliation

## Candidate and build

- Base: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` (`origin/main`)
- Head: `e08b599d9349ddfec960b6b0cbe847ac555768e5`
- `pnpm run storybook:build` succeeded and produced the ignored `storybook-static/index.json` (built-index SHA-256 `753d2cd214edadfe320d018c645d2147ba0a800d0693ffb3c8ac5c70c41869f2`).

Canonical `sync-storybook-inventory.mjs --check` detected inventory drift. `--write` produced a proposal with 454 pending rows, 196 retained approved rows, 1,498 pending references, and runtime status pending. Inventory-mode coverage against that generated manifest and the newly built index passed: pending rows remained unapproved and no coverage was claimed.

## Stop condition: unrelated source drift

The generated delta was broader than the authorized TTL change, so it was discarded in full rather than accepting or manually filtering it. It also changed these source identities:

- `ProviderDetailSections.jsx`: recorded hash `620e0cc0121460b5037a249028ec8217366ccf31760c905086b1469494881bdf`; current hash `5591c3592ccd916d98113d789f2cdfa28b926d36c850600f933052b239867f5e` (affects `ProviderDetailSections` and `autoSyncPanel`).
- `SegmentedControl.jsx`: recorded hash `81ce92c4d51d4bd4d6e0b81f2704e2365f72142a28f31936c9903e6bdfcb457d`; current hash `6f4b7159a91d9c282ee4948f7c34d211fae0bde0fda8a0d7e250af8eb840c3be`. The generator consequently demoted its existing approval to pending and preserved that approval in history.
- The source census discovered `ModelVisibilityControls.jsx` (`31339090f710b1c212e6293cee6f1aabfb833a633461296032761086e37764db`) as a new visual candidate with no associated scenarios.

The TTL source hash at this head is `714fff3f2124ac351570032c125d4851ddd8eae0fdb0caf635fb1f023d84fa9b`. The generated proposal refreshed that hash and its existing story-source associations, preserving the existing scenario identities and pending status. It did not approve the UI or runtime. Because canonical generation includes the unrelated changes above, no inventory delta is retained until those changes receive their own reconciliation. The built output remains ignored and local.

## Checks

- Storybook build: passed.
- Canonical inventory `--check`: reported drift, as expected before `--write`.
- Canonical inventory `--write`: completed; generated diff inspected and discarded due to unrelated drift.
- Inventory-mode coverage against the generated manifest and actual built index: passed before discarding that manifest.
- `git diff --check`: passed.

No visual/runtime qualification, full CI, or deployment is claimed.
