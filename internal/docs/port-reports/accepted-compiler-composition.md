# Accepted compiler composition receipt

Author-scoped source head: `1505134d379bdae1bc3b78134c825497d53ded29`. Source tree: `14ee17e0fc746c1d7102f49b2add66392ca747eb`.
Parent: `a2cdd73a3c6313eb5178dc7586bda8d611882bce`. This receipt is a documentation-only successor.

## Inputs and bounded composition

Integrated canonical source `c956002185d8ab6fc7446a2f666c3588a4800a77`
and its receipt at `/var/tmp/dd-compose-2791.tqAChxCB/composition-receipt.json`
were present before application. Its tracked receipt is
[public-2791-canonical-inventory.md](public-2791-canonical-inventory.md).

Applied only the ten-path compiler patch from
`fc0d7cdcdc61ca7cb8829eeb9a16755423e1e7af` to
`dbabd9b6ec0896b07487aa9053696173398f7775`, and the tool-choice fixture
from that same base to `1889a3a61eeea4ce7bafefd5e677959d58b5a633`.
Both artifact bytes were verified against scope-filtered Git diffs before application.
The artifacts are `/var/tmp/dd-compiler-union.ockBG9/compiler.patch` and
`/var/tmp/dd-compiler-union.ockBG9/fixture.patch`. Neither branch was merged.

The source parent includes a later valid inventory-document delta after
`700332b4f80af33375e9634908d923e40298ccb2`; it remains intact.
A disposable index with only that document restored to the proof-base blob
reproduced expected tree `3592a02eb87b45bd99fe7461f31cb5349e582f0d`.
The actual source tree above includes the later document delta.

## Exact blob ledger

All non-manifest/lock results equal the corresponding Review public blobs.
The manifest and lock retain additive private dependencies. Every pre-existing
root manifest dependency specifier and lock package integrity value is unchanged.
Bedrock client remains exactly `3.1132.0`; Bedrock runtime remains
`^3.1132.0`; private WebAuthn server remains exactly `14.1.0`.
The proof's shorthand caret for the Bedrock client was not applied over its exact pin.

| Path | Parent blob | Source blob | Comparison to Review |
| --- | --- | --- | --- |
| `internal/docs/local-ci.md` | `3b09c28eff0b2f297722e8f56fc57de86a935820` | `cc45fd292b7a99b38063b32030f6ee806a7fe6d1` | equal |
| `jsconfig.json` | `e8d49426f3d915532939f0e2ceb85fff305ed524` | `1a06961908f898812aca895ccc065c5cd34abe36` | equal |
| `omp-extension/README.md` | `8d5006391e8eb55fd6fbe0f226e057b60eb3cb3d` | `a0bd85bd8555fe36d56788b5d2e9c9942db3cc66` | equal |
| `omp-extension/index.test.ts` | `35b401e94a37ce4251400b53bf3c501eee58f72f` | `59aa62c08509c27968470cc3d8d5281ca389b123` | equal |
| `omp-extension/index.ts` | `25d87d026d14e44d85577554628e59cdad092f2d` | `b50f6568e9693c6aa0aa60ad2a8c7a34cfc8ad0d` | equal |
| `omp-extension/typeChecks.js` | `absent` | `e31935488ad0cfd9ce30c530bbe79ae286d8b6db` | equal |
| `package.json` | `f70f88f524ea658ac6171f8195750133d90e1016` | `4bd07fb1f3e7070f4e5a9003b3605e12684e4217` | private additive delta |
| `pnpm-lock.yaml` | `a75303121b768bd6c89d6cace98fac5db5550076` | `af62fe730771bf57ea8dc5385d018e1e664282d8` | private additive delta |
| `pnpm-workspace.yaml` | `397ee932d6ff675d63d15aebdc0ec8361e795b2f` | `d5f5587f0725e7b23bebc133b68948e540242538` | equal |
| `tests/unit/omp-extension-install.test.js` | `absent` | `98e98ec7ff09692525a0695fcc67aaf6147bb727` | equal |
| `tests/unit/omni-explicit-tool-choice-none.test.js` | `812df54e418b5c6e14b790310a035962563d24d2` | `e87f7311d0680b4be17bc762e2a3e5e2f4b9a91e` | equal |

## Installed graph and checks

Installed direct development dependencies are TypeScript `6.0.3`,
OMP `19.2.1` and `@types/bun` `1.4.5`; the latter resolves `bun-types` `1.4.5`.
The parent-scoped OMP override resolves `puppeteer-core` `25.18.1`.
No broad advisory exclusion or Zod-major override was added.
Existing project file coverage and assertion behavior remain in the accepted patch.

Every qualification command below used a private HOME, DATA_DIR, caches,
temporary directory and reports, with an allowlisted child environment containing
no provider or publisher credentials. Each command had a 295-second deadline
and a five-second termination grace. The heap allowance was only a Node
argument for this compiler process.

| Receipt | Exact command | Exit | Seconds |
| --- | --- | --- | --- |
| `frozen-exact-head` | `pnpm install --frozen-lockfile` | 0 | 0.165 |
| `install-cli` | `pnpm -C cli install --frozen-lockfile` | 0 | 1.769 |
| `install-tests` | `pnpm -C tests install --frozen-lockfile` | 0 | 0.872 |
| `noemit` | `node --max-old-space-size=12288 node_modules/typescript/bin/tsc --noEmit -p jsconfig.json` | 0 | 175.625 |
| `focused` | `node node_modules/vitest/vitest.mjs run unit/omp-extension-install.test.js unit/omni-explicit-tool-choice-none.test.js --maxWorkers=2 --reporter=json --outputFile=/var/tmp/dd-compiler-qualification.krwqkhd5/reports/focused-vitest.json` | 0 | 48.139 |
| `omp-bun` | `bun test omp-extension/index.test.ts` | 0 | 0.265 |
| `advisory` | `node node_modules/vitest/vitest.mjs run unit/root-cli-advisories.test.js --maxWorkers=2 --reporter=json --outputFile=/var/tmp/dd-compiler-qualification.krwqkhd5/reports/advisory-vitest.json` | 0 | 23.179 |
| `lint` | `pnpm run lint` | 0 | 113.209 |
| `commitlint-npx` | `npx --yes --package=@commitlint/cli --package=@commitlint/config-conventional commitlint --from=a2cdd73a3c6313eb5178dc7586bda8d611882bce --to=HEAD` | 0 | 11.699 |
| `installed-graph` | `pnpm list --depth 0 --json` | 0 | 0.215 |
| `installed-omp-edge` | `pnpm why puppeteer-core bun-types --json` | 0 | 0.516 |

The Vitest commands ran from `tests/`; other commands ran from the root.
Project-wide noEmit emitted no diagnostics. Its pass is specific to the source
head above, and is not a transferable final-controller pass.
The focused Vitest pair passed 33 tests; the advisory suite passed 8;
the OMP Bun suite passed 11. The failure baseline remains empty and unchanged.
Root lint passed with existing warnings and zero errors.

An initial commitlint invocation used an absent local CLI path and failed with
`MODULE_NOT_FOUND`; the recorded npx invocation above passed without changing
tracked dependency files. Initial root install passed before the source commit;
the frozen exact-head repetition above passed on the committed source.

Private machine-readable command receipts and raw logs are in
`/var/tmp/dd-compiler-qualification.krwqkhd5/reports/`. Exact source diff is `/var/tmp/dd-compiler-qualification.krwqkhd5/source.diff`;
`composition-verification.json`, `source-blobs.json` and `integrity-diff.json`
in that directory record the tree proof, blob comparisons and empty integrity delta.

## Remaining authority

This is the bounded author composition and its checks. Independent final
controller qualification, outside-family review and inventory custody release
remain separate. No public push, merge or release occurred. No browser,
end-to-end or full-inventory run was performed by this unit.
