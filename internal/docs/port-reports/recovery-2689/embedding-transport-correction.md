# #2689 embedding transport correction assembly

## Assembly identity

- Candidate branch: `auth/recovery-2689-embedding-transport-corrected`
- Candidate base: `ce0923a3262eedb51f1fc926efe44f6947bb1c60` (tree `0024aed00c72d34804e2169835fa55d407aa27b6`), whose parent is `58c83a144ca05627a4d9c38f6c3e069c5f8b5638` and whose original base is `795f37e414a149fae28531bc486e1918eda96320`.
- Correction source: `b4f8bdefdf3179c5131ce55caa757913fd14058e`, parent `649a6999bbabc09d4740a113bd4c7e2610433b39`.
- The correction source base (`649a6999...`) is not the candidate base (`ce0923a...`). The source correction was cherry-picked onto the requested candidate base.
- Candidate HEAD: `0a10696601df4550d7b7582a83ddf3d3c82434e9` (tree `8ee5ca79e03219518a704b16ed4994e7fb32f4b6`).
- SHA-256 of binary diff from candidate base to HEAD: `a6208dfe46bb47f7022f9d3aff75f1bef688f889cf00927ff28475fc00b12a0c`.
- SHA-256 of binary diff from original base to HEAD: `30a5b9ae7cf71cdde8f4d98b596a4a6516c81157dab1ca839f61ae534beede78`.

## Provenance and patch identity

The three source stage commits are unchanged and remain direct ancestors of the candidate:

| Stage | Original commit | Stable patch ID |
|---|---|---|
| Clova Studio | `e4cde045440fe8104c09859ea97d47652446dc74` | `91e5fde83ffacfe840ea502d8cc4cfbd96a0e9fa` |
| Mixedbread | `58c83a144ca05627a4d9c38f6c3e069c5f8b5638` | `7aa2b238957802bb81915f4eac470f28db6f91ee` |
| NanoGPT | `ce0923a3262eedb51f1fc926efe44f6947bb1c60` | `6a65b2b4793c58aa22171156d04f520f3ac49c0c` |

The reviewed fix and candidate pick both have stable patch ID `bb4f7a8b5d2198dfb0bd737de6baca29dafc38d2`. The candidate correction commit is `0a10696601df4550d7b7582a83ddf3d3c82434e9`. The commit author set is recorded only as opaque SHA-256 `7ae6d1112d9258b995dccba49da0049bbb77ccb03e70763aa8904e800e726227`; author identity details are intentionally omitted.

## Paths and scope

The original three commits add 24 paths: three internal stage reports; six files per provider under `open-sse/services/providerParity/native-{clova-studio,mixedbread,nanogpt}-embedding/` (`adapter.js`, `config.js`, `http.js`, `index.js`, `registration.json`, and `request.js`); and the three matching `tests/unit/native-{clova-studio,mixedbread,nanogpt}-embedding.test.js` files.

The correction changes only these four paths:

- `open-sse/services/providerParity/native-clova-studio-embedding/adapter.js`
- `open-sse/services/providerParity/native-mixedbread-embedding/adapter.js`
- `open-sse/services/providerParity/native-nanogpt-embedding/adapter.js`
- `tests/unit/embedding-stage-transport-replay-2034.test.js` (the requested 37-case suite)

Each adapter has a three-line addition and one-line removal. The test file is added with 273 lines. Relative to the original base, all existing test paths are unchanged byte for byte; the only test path differences are the three original stage test additions and this new transport suite. No registry, catalog, model, handler activation, transport-replay flag, or public-site/documentation path was added. No PR, push, publication, merge, or watch was created.

## Verification and limits

- `git diff --check 795f37e414a149fae28531bc486e1918eda96320 HEAD`: passed.
- Stable patch IDs and path/stat identity were checked for the reviewed correction and its candidate pick.
- Focused tests and lint were not executed: the candidate checkout has neither root nor `tests/` `node_modules`. No dependencies were installed. The test and lint results are therefore unverified.
- No broader gate or independent review is represented by this assembly report.
