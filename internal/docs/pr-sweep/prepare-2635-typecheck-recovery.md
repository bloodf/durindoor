# PR 2635 typecheck recovery preparation
Side branch only. No push, no PR mutation, no merge. The source commit stays private and
unpushed; this report is the only artifact committed on the assigned orq branch.
## Identity
- Side branch `orq/tp7i2n/prepare-2635-typecheck-recovery-side-a1`, worktree
  `.../worktrees/durindoor-network/orq-tp7i2n-2635-typecheck-side`.
- Base (exact8c, accepted PR2635 head) `8c4fb354b7cba6a1478fce7dfac8e7fa04f39b02`;
  public main merged `fc0d7cdcdc61ca7cb8829eeb9a16755423e1e7af` (= `origin/main`);
  merge commit `b0b97fdf7235493a0954ef6383af429a1246cb36`.
- Side head `dbabd9b6ec0896b07487aa9053696173398f7775`, tree
  `38ac6b14e4bd950d1109061e8c7fcf9123b84553`; correction source is the
  `fix-omp-peer-advisory-2779` immutable head `1889a3a61eeea4ce7bafefd5e677959d58b5a633`,
  and `8c4fb35` is an ancestor of the side head (`git merge-base --is-ancestor`).
## Composition
The merge was clean. Public main touches `open-sse/translator/concerns/thinkingUnified.js`
at a different hunk (GLM-5.3 scalar tiers, ~line 722) than the accepted PR hunk
(`resolveOpenAiEffort` comment, ~line 560). No conflict, no conflict marker.

Qualified scope from the immutable 2779 head: `package.json`, `pnpm-lock.yaml`,
`pnpm-workspace.yaml`, `jsconfig.json`, `internal/docs/local-ci.md`,
`omp-extension/index.ts`, `omp-extension/index.test.ts`, `omp-extension/typeChecks.js`,
`omp-extension/README.md`. One omitted prerequisite was added with parent authorization:
`tests/unit/omp-extension-install.test.js`, byte-identical to the 2779 head and unchanged
since 2768. Nothing else is touched. Public main changed `package.json` (+1 line) and
`pnpm-lock.yaml` (+19 lines) relative to the common base `1a790a2b16`, so both were
composed by three-way merge over that base (`git merge-file`, clean) instead of a branch
copy; the other eight scoped files are unchanged on public main and were taken verbatim.
## Pins preserved
- Public `@aws-sdk/client-bedrock` `3.1132.0` retained in `package.json` and in the lock
  importers, packages and snapshots. A branch copy from 2779 would drop it.
- compiler2774 `typescript` `6.0.3` kept as a pinned root devDependency;
  `@oh-my-pi/pi-coding-agent` `19.2.1` and `@types/bun` `1.4.5` added as exact pins.
- Workspace override `'@oh-my-pi/pi-coding-agent@19.2.1>puppeteer-core': 25.18.1` retained;
  `zod@3.25.76` and the 25.3.0-only subgraph stay out of the lock. No other pin moved:
  `git diff fc0d7cdc -- package.json` is exactly the three added devDependencies.
## Accepted reasoning blobs (three)
- `docs/reference/model-limits.mdx`: PR `7717e49335`, side head `7717e49335` (identical).
- `open-sse/translator/concerns/thinkingUnified.js`: PR `c093e09d15`, side head
  `f6ee42fde0` (accepted comment hunk kept plus main's separate GLM hunk; no conflict).
- `tests/unit/review-2635-efforts.test.js`: PR `bebb80815fc`, side head `bebb80815fc`
  (identical).
## Composed blob ids at the side head
`package.json` `3d597b2b3a` · `pnpm-lock.yaml` `1f0fc12281` · `pnpm-workspace.yaml`
`d5f5587f07` · `jsconfig.json` `1a06961908` · `internal/docs/local-ci.md` `cc45fd292b` ·
`omp-extension/index.ts` `b50f6568e9` · `omp-extension/index.test.ts` `59aa62c085` ·
`omp-extension/typeChecks.js` `e31935488a` · `omp-extension/README.md` `a0bd85bd85` ·
`tests/unit/omp-extension-install.test.js` `98e98ec7ff`
## Commands and limits
Private HOME, DATA_DIR and TMPDIR under `/tmp/orq-2635-side`; XDG_CACHE_HOME reused from
`/var/tmp/dd-gate-2635-private/cache`; pnpm store `/home/stormtrooper/.pnpm-store/v11`; no
credentials in the environment, no provider calls, no global installs, no shared root
`node_modules` repair. Every command ran under a 290 s cap.

| command | result |
| --- | --- |
| `pnpm install --frozen-lockfile --prefer-offline --ignore-scripts` | exit 0, 3.5 s, "Lockfile is up to date, resolution step is skipped", 847 packages, 814 reused, 33 downloaded (the `@oh-my-pi` peer tree) |
| `node node_modules/typescript/bin/tsc --noEmit -p jsconfig.json` | exit 2, 68 s, 2 diagnostics |
| `node node_modules/vitest/vitest.mjs run unit/omp-extension-install.test.js unit/review-2635-efforts.test.js --maxWorkers=2` (from `tests/`) | exit 0, 20 s, 2 files / 12 tests passed |
| `bun test --no-env-file --max-concurrency 2` (from `omp-extension/`) | exit 0, 11 pass / 0 fail (Bun 1.4.5) |
| `node scripts/check-anti-slop.mjs` | exit 0, 0 diagnostics across 3784 files, bundle not rebuilt |
| `npx commitlint --from=b0b97fdf72 --to=dbabd9b6ec` | exit 0 |
## Diagnostic: the recovered gate is not green yet
`tsc --noEmit` exits 2 with exactly two diagnostics, both TS2839 in
`tests/unit/omni-explicit-tool-choice-none.test.js` lines 144 and 182 (`tools === []`
compares an array by reference). That path is a public main file, blob `812df54e41`,
outside the qualified scope and outside PR 2635; this unit did not modify it. An isolation
re-run without the added OMP install test reproduces the same two diagnostics, so they are
not caused by this preparation. The 2779 head carries a different blob for that path
(`e87f7311d06`), which is why the 2779 unit measured an empty log on its own tree. The 23
`omp-extension` diagnostics and the TS5101 `baseUrl` error are gone here. Nothing was
weakened: no `exclude`, no `skipLibCheck`, no ignore directive, no shim, no type
suppression. The two remaining diagnostics need separately reviewed scope.
## Handover
The prepared source is a side branch, private and unpushed. This report is the only commit
on the assigned orq branch. The parent must still arrange a clean-main independent reduced
qualification and a cross-family source review before PR 2635 changes or anyone calls it
READY. The preparation runs above are diagnostic.
