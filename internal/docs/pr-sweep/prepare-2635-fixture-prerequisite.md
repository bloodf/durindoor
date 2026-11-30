# PR 2635 fixture prerequisite
Side branch only. No push, no PR mutation, no merge. The source commit stays private and
unpushed; this report is the only artifact committed on the assigned orq branch.

## Identity
- Side branch `orq/tp7i2n/prepare-2635-fixture-prerequisite-side-a1`, worktree
  `.../worktrees/durindoor-network/orq-tp7i2n-2635-typecheck-side`.
- Parent `dbabd9b6ec0896b07487aa9053696173398f7775` (tree
  `38ac6b14e4bd950d1109061e8c7fcf9123b84553`), the private source described in
  `prepare-2635-typecheck-recovery.md`.
- Side head `2e9ca2c555ad592f64421627e7d775496b649ed2`, tree
  `d7246963fa9d9765c96a391ecf106f565cc99dc9`.
- `8c4fb354b7cba6a1478fce7dfac8e7fa04f39b02` (accepted PR 2635 head) and
  `fc0d7cdcdc61ca7cb8829eeb9a16755423e1e7af` (public main) are ancestors of the side head
  (`git merge-base --is-ancestor`). The earlier side branch still points at `dbabd9b6ec`.

## The fixture copy
- `tests/unit/omni-explicit-tool-choice-none.test.js`, blob
  `e87f7311d0680b4be17bc762e2a3e5e2f4b9a91e`, taken byte-identical from the qualified
  `fix-omp-peer-advisory-2779` head `1889a3a61eeea4ce7bafefd5e677959d58b5a633`
  (`git diff 1889a3a61eee -- <path>` is empty).
- The two TS2839 diagnostics came from `tools === []`, an identity comparison that can never
  be true. The reviewed construction tests emptiness by length (`tools.length === 0`) and
  states each row's input and output `tools` shape separately, asserted with `expectTools`.
- Every existing assertion is preserved. Nothing was removed, broadened or weakened; the
  file only gains the length-based builder and the independent input/output assertions.

## Unchanged scope
`git diff --name-status dbabd9b6ec HEAD` lists exactly one path:
`tests/unit/omni-explicit-tool-choice-none.test.js` (1 file, +117 / -2). No source, config,
manifest, lock, thinking hunk or other test is touched. No `src/**`, `open-sse/**`,
`tests/__baseline__/known-fails.txt`, `tests/e2e/storybook-surfaces.json` or `.storybook/**`
path was modified. No suppression, ignore directive, exclusion, shim or `skipLibCheck` was
added, and no test assertion was bent to pass the compiler.

## Commands and results
Private HOME, DATA_DIR and TMPDIR under `/tmp/orq-2635-side`; XDG_CACHE_HOME and the npm
cache reused from `/var/tmp/dd-gate-2635-private/cache`; pnpm store
`/home/stormtrooper/.pnpm-store/v11`. `env -i`, no credentials, egress blocked by a dead
proxy (127.0.0.1:9), no provider calls, no install. Every command capped at 295 s.

| command | result |
| --- | --- |
| `node node_modules/typescript/bin/tsc --noEmit -p jsconfig.json` | exit 134, 84 s, V8 heap OOM at the 4 GB default limit; no diagnostics emitted |
| `node --max-old-space-size=12288 node_modules/typescript/bin/tsc --noEmit -p jsconfig.json` | exit 0, 75 s, 0 diagnostics (empty log) |
| `node node_modules/vitest/vitest.mjs run unit/omni-explicit-tool-choice-none.test.js unit/review-2635-efforts.test.js unit/omp-extension-install.test.js --maxWorkers=2` (from `tests/`) | exit 0, 11 s, 3 files / 40 tests passed |
| `npx commitlint --from=dbabd9b6ec --to=HEAD` and the subject alone | exit 0 |

The heap flag is a runtime flag on the command line, not a repository or configuration
change. The default-heap OOM is environmental and intermittent: the earlier preparation run
hit the same abort (`/tmp/orq-2635-side/logs/typecheck-isolation.log`) and then passed on a
re-run with the default limit. Logs for this run: `/var/tmp/dd-gate-2635-private/logs-fixture/`.

## Retained private dependency graph
No dependency change, no cold install. The prepared frozen graph is retained in place at
`/home/stormtrooper/.local/share/t3-stormtrooper/worktrees/durindoor-network/orq-tp7i2n-2635-typecheck-side/node_modules`
(root, `typescript` 6.0.3) and `.../orq-tp7i2n-2635-typecheck-side/tests/node_modules`
(`vitest` 4.1.12), with the private cache above and the shared pnpm store.

## Handover
This preparation is diagnostic. It is not an independent gate qualification and does not
make PR 2635 READY. The parent still has to arrange a clean-main independent reduced
qualification and a cross-family source review before PR 2635 changes.
