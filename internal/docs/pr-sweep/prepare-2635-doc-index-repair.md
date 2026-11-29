# PR 2635 internal documentation index repair

Verdict: READY (report only, not product qualification)

## Pins
- Pinned source `2e9ca2c555ad592f64421627e7d775496b649ed2`, tree `d7246963fa9d9765c96a391ecf106f565cc99dc9`.
- Public base `fc0d7cdcdc61ca7cb8829eeb9a16755423e1e7af`, tree `0e939b00c34b1372d98054033cafb41b55593641`.
- Assigned base `1c138d9cd912f699e5e0a161340ba90529b8e62b`, tree `97bef2516420cdfbc645fbc509add5eed087c95e`.
- Side branch `orq/tp7i2n/prepare-2635-doc-index-repair-side-a3-l2`, private and unpushed.
  Same commit object as `orq/tp7i2n/prepare-2635-doc-index-repair-side-a1`.

## Side result
- Side head `36553a54b7f9dc3f0b17e2ff7cd724e571be81be`, parent `2e9ca2c555ad592f64421627e7d775496b649ed2`, tree `a922ae332c2873282ba104b9cf4540b2d125ec9f`.
- `internal/docs/README.md` blob `dd8778d6ca72b030231ae1ba41b1a4f8582e7288` (pinned blob `b53d4d307fe9d989279e40ca23b54d33df47c1c0`).
- Subject `docs(internal): index seven unlisted provider reference documents`.

## Delta
- `internal/docs/README.md` only: 7 insertions, 0 deletions. Every existing line kept.
- All seven targets exist at the pinned source. The pinned index listed 202 of 209
  top-level internal Markdown documents (205 `./` links; three are a subdirectory README
  or a JSON asset) and omitted exactly those seven. The side index lists 209 of 209.
- `provider-parity-refresh-2026-11-28.md` sits under Provider parity and sign-in
  investigations. The other six sit under Provider contracts and implementation notes.
  Each label is that document's own title. No new document and no new content claim.
- Those seven files are absent on the assigned integration, so the links stay on the side.

## Commands and counts
Private `env -i` with HOME, DATA_DIR, TMPDIR, and XDG_CACHE_HOME under
`/tmp/dd-2635-doc-index-run`, dead proxy `127.0.0.1:9`, `timeout -k 5s 295s`.
Root and `tests/` `node_modules` symlinked from the pinned-source private install.
No install and no shared `node_modules` repair.

- Pinned `node node_modules/vitest/vitest.mjs run unit/review-a-contrib-docs.test.js --maxWorkers=2` from `tests/`: exit 1, 4 passed / 1 failed, naming the seven omissions.
- Same command on the side: exit 0, 1 file, 5 passed.
- `node scripts/check-docs.mjs` on the side: exit 0, "Documentation integrity checks passed."
- `git diff --check` on `2e9ca2c555..36553a54` and the side worktree: exit 0.
- commitlint 18.6.1 `--from 2e9ca2c555 --to 36553a54`, plus the subject on stdin: exit 0.
- Recount: 209 top-level Markdown documents, 0 omissions, 7/7 linked and 7/7 present.

## Limits
- No push, no PR mutation, no merge of public main, and no link added on the assigned integration.
- No inventory generated, no test or assertion altered, no compiler, registry, story, or census change.
- Forbidden paths untouched on both branches. This report does not qualify PR 2635.
