# Recovery #2689: three embedding stages, source assembly

Status: assembled as an unqualified local candidate. This report records source fidelity and static checks only. It is not a product activation or readiness claim; the parent reduced gate and independent review remain separate.

## Source identity and attribution

Frozen comparison tree: `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`.

| Module | Private source ref and full commit | Candidate commit | Opaque provenance reference |
|---|---|---|---|
| CLOVA Studio | `auth/recovery-2689-clova-studio-embedding-a1` / `17709fec354169a24012c084c0e289cf5d84bdae` | `e4cde045440fe8104c09859ea97d47652446dc74` | `provider-source-provenance.json#native-clova-studio-embedding` |
| Mixedbread | `auth/recovery-2689-mixedbread-embedding-nov28` / `5e977e3d495a37724134fc9f5e5fd9ea5ee9ec49` | `58c83a144ca05627a4d9c38f6c3e069c5f8b5638` | `provider-source-provenance.json#native-mixedbread-embedding` |
| NanoGPT | `auth/recovery-2689-nanogpt-embedding-prep1` / `f2c82e7c9a53996129b3688f5ea07928419d0672` | `ce0923a3262eedb51f1fc926efe44f6947bb1c60` | `provider-source-provenance.json#native-nanogpt-embedding` |

Each source commit has the stated base `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`, one parent, and exactly eight paths for its module, focused test, and original report. The private provenance index maps exactly one source commit per module, with no unmapped commits. The native report uses opaque provenance references; identity details remain in the private index at `/home/stormtrooper/checkpoint-evidence/auth-2689-private-provenance-20261128/provider-source-provenance.json`.

## Assembly and fidelity

Candidate branch: `auth/recovery-2689-embedding-stages-01-assembly`, based on current `origin/main` `795f37e414a149fae28531bc486e1918eda96320`. The three source commits were cherry-picked in CLOVA, Mixedbread, NanoGPT order. Subjects were normalized to the `port(omniroute): stage <provider> embedding adapter` form; bodies retain source attribution and `Refs #2689` / `Refs #2034`.

- Source-to-candidate stable patch IDs match for all three commits: CLOVA `91e5fde83ffacfe840ea502d8cc4cfbd96a0e9fa`; Mixedbread `7aa2b238957802bb81915f4eac470f28db6f91ee`; NanoGPT `6a65b2b4793c58aa22171156d04f520f3ac49c0c`.
- Every one of the 24 candidate paths has the same blob as both its source commit and the frozen tree. The candidate range has exactly those 24 paths and no extras (18 module files, 3 focused tests, 3 original source reports).
- Candidate head: `ce0923a3262eedb51f1fc926efe44f6947bb1c60`; tree: `0024aed00c72d34804e2169835fa55d407aa27b6`; full `git archive` tar SHA-256: `c47bb47aecdc2d9b236b508ed2bce665170cd822b0f7fb815c01edf2d26c462f` (96,737,280 bytes).
- Static relative and alias import closure resolves for the modules against `origin/main`. Test imports resolve to shared files on `origin/main` plus each module included by this candidate. No shared missing foundation was found.
- The candidate retains staged-unregistered boundaries. No registry, catalog, model, or handler paths are in the candidate range.

## Focused checks and limits

Selectors: `tests/unit/native-clova-studio-embedding.test.js` (40 `it` declarations), `tests/unit/native-mixedbread-embedding.test.js` (33), and `tests/unit/native-nanogpt-embedding.test.js` (32). Not executed: the borrowed dependency graph is unavailable (`tests/node_modules/vitest/vitest.mjs` and root `node_modules/vitest/vitest.mjs` are absent). No install or substitute test dependency was used. These declaration counts are not test results.

No lint, build, full inventory, browser, e2e, or live-provider checks were run. No live behavior, qualification, or readiness is claimed. Private source/candidate patches, assembly log, and checksums are retained under `/home/stormtrooper/checkpoint-evidence/ownrun/recovery-2689-embedding-stages-01-assembly/`.
