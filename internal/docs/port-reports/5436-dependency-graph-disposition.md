# Frozen #5436 dependency graph disposition

## Scope and authority

This report accounts for every package facet in frozen `decolua/9router` #5436, base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head `f475fe71babbbf10eccc1278b34e927c390ebb12`. Local `git diff --stat` and the exact two-object diff show only `package.json` and `gitbook/package.json`, with eight added and five removed lines. There is no source lockfile hunk. No moving PR head or new intake was consulted.

The parent packet is `.orq/orders/frozen-packet-sync-a.json`, inventory `eb7029a6ae`, frozen at `2026-11-27T23:49:25.752045Z`. Decision 17, `.orq/orders/decision-17-frozen-sync-policies.md` in the parent checkout, directs retention of ESLint 9 and scoped overrides. It authorizes a compatible graph substitution, not blanket security certification. This refines the dependency row in [the prior qualification](frozen-sync-qualification-a.md) and preserves [the credited deepmerge subport](open-prs-nov25-02-port-2.md).

Inspection on 2026-11-28 used worker/imported integration HEAD `b52abf2bad787ee9f20afd49b7907021ef20679a` and cached `origin/main` `44c38b7b89ecc7af07a92e0d91e0fdfa41cf3e35`. Both refs have the package versions and lock inventories below. Their complete graphs are not claimed identical; unrelated passkey dependencies differ. No fetch, checkout, dependency resolution, installation or product edit was performed.

## Per-facet accounting

| Frozen facet | Disposition | Current manifest and lock witness |
| --- | --- | --- |
| Root Next `^16.4.2` to `^16.4.3` | Demonstrated implemented by a later pinned version | `package.json` dependencies.next is `16.4.5`; `pnpm-lock.yaml` root importer next has specifier `16.4.5` and version `16.4.5`, with package and snapshot entries `next@16.4.5`. |
| Root direct minimatch `^11.0.4` addition | Deliberate exclusion under Decision 17 | `package.json` has no direct minimatch dependency. The root lock importer has none. Consumers remain transitive and receive only the scoped exceptions below. Adding a direct dependency would not itself replace their resolutions. |
| Root blanket minimatch override `^11.0.4` | Deliberate compatible substitution under Decision 17 | `pnpm-workspace.yaml` overrides `@typescript-eslint/typescript-estree@8.72.1>minimatch` to `11.0.1` and docgen's glob to `14.0.3`. The lock snapshots resolve those exact edges and glob's external minimatch to `11.0.5`. Older callable consumers retain `3.1.5`. CLI independently overrides nodemon's minimatch to `11.0.1`. These are advisory-range witnesses, not source version equality. |
| ESLint `^9` to `^10.14.0` | Deliberate preservation under Decision 17 | `package.json` devDependencies.eslint remains `^9`; root lock importer and `eslint@9.39.5` snapshot resolve `9.39.5`. `eslint-config-next` remains `16.4.3`. Root lock peer contracts for `eslint-plugin-import@2.32.0`, `eslint-plugin-jsx-a11y@6.10.2` and `eslint-plugin-react@7.37.5` stop at ESLint 9. The decision retains the supported lint graph rather than forcing an unqualified major transition. |
| Deepmerge override `^4.3.1` addition | Demonstrated resolved outcome; preserve prior credit | Root lock contains only `deepmerge@4.3.1`, including its empty snapshot and the `puppeteer-extra@3.3.6` and `puppeteer-extra-plugin-user-preferences@2.4.1` dependency edges. No literal deepmerge override exists in root manifest or workspace settings. The resolved version already meets the frozen floor. |
| Gitbook Next `16.1.1` to `16.4.3` | Source package absent; deliberate target exclusion | `git ls-tree -r --name-only HEAD -- gitbook` and the same command for cached main return no paths. The actual documentation/demo target is `website/package.json`, which pins Next `16.4.5`; `website/pnpm-lock.yaml` importer, package and snapshot resolve `16.4.5`. This demonstrates actual target coverage without inventing a gitbook package. |

The unchanged source `eslint-config-next: 16.4.2` line is context, not an extra frozen upgrade facet. Glob, estree and nodemon below are evidence for the retained substitution, not additional source hunks.

## Actual consumer graph and primary contracts

The [primary minimatch advisory](https://github.com/isaacs/minimatch/security/advisories/GHSA-g3hv-75wg-m249) describes globparts amplification denial of service. Its recorded affected npm range is `>= 7.0.0, < 11.0.1`, first patched `11.0.1`. The [primary glob advisory](https://github.com/isaacs/node-glob/security/advisories/GHSA-3g3m-2fjr-6pw4) describes AbortSignal cancellation bypass and post-timeout filesystem traversal. Its affected range is `>= 9.0.0, <= 14.0.1`, first patched `14.0.2`. Exact range records were retrieved read-only from GitHub's official `/advisories/GHSA-g3hv-75wg-m249` and `/advisories/GHSA-3g3m-2fjr-6pw4` API endpoints on the inspection date after the web reader failed. Neither record was withdrawn. These are two separate contracts; glob's advisory is not inferred from minimatch's version.

| Checked consumer | Exact lock witness | Bounded assessment |
| --- | --- | --- |
| Root lint parser | `eslint-config-next@16.4.3` through `typescript-eslint@8.72.1`, parser and `@typescript-eslint/typescript-estree@8.72.1` to minimatch `11.0.1` | Patched floor for the named minimatch advisory. Root workspace selector binds the estree edge. |
| Root Storybook docgen | `@storybook/react-vite` through `@joshwooding/vite-plugin-react-docgen-typescript@0.7.0` to glob `14.0.3`; glob snapshot to external minimatch `11.0.5` | Outside both named affected ranges. Workspace comments document why fixing only the external matcher misses the bundled entry and why glob 13 raw internals cannot accept a blanket minimatch 11 replacement. |
| Retained older root consumers | ESLint `9.39.5`, `@eslint/config-array`, `@eslint/eslintrc`, import/react/jsx-a11y lint plugins and glob `7.2.3` resolve minimatch `3.1.5`. `puppeteer-extra-plugin-user-data-dir@2.4.1` to rimraf `3.0.2` to glob `7.2.3` is a concrete retained glob chain. | Minimatch 3 and glob 7 fall outside these two advisories' affected ranges. This does not certify them against other advisories. |
| CLI watcher | `cli/package.json` nodemon `^3.1.14`; CLI lock importer nodemon `3.1.14`, snapshot to minimatch `11.0.1`; `cli/pnpm-workspace.yaml` scoped selector | Patched floor for the named minimatch advisory. The exception is limited to nodemon's named-function consumer. |
| Website and test packages | `website/pnpm-lock.yaml` and `tests/pnpm-lock.yaml` contain no minimatch, glob or deepmerge package/snapshot entries | No affected package instance for these named contracts in those checked-in locks. Similar names such as fast-glob are not node-glob. This is not an installed-files inventory. |

Across all four checked-in lockfiles, the complete minimatch version set is `3.1.5`, `11.0.1`, `11.0.5`; the glob set is `7.2.3`, `14.0.3`. No instance falls in the two named affected ranges. Therefore no actual unresolved affected dependency chain was found for these contracts. ESLint 10 and blanket minimatch 11.0.4 remain excluded by policy, not missing security fixes inferred from major-version differences.

The earlier deepmerge report records [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) as withdrawn, with range `>=4.2.0, <=4.3.1` and no patched version. This report reuses that recorded content and credits only the observed `4.3.1` resolution. It does not label that version a newly patched security release.

## Verification and limits

Source inspection of `tests/unit/root-cli-advisories.test.js` found real-consumer fixtures for docgen transformation and globSync, CJS/ESM bundled/raw bounded globstar expansion, estree allowDefaultProject admission/rejection and CLI nodemon matching. They explain the compatibility rationale. They were not run in this report-only task, and their presence supplies no new runtime pass receipt.

The required check is `timeout 295 node scripts/check-docs.mjs`, executed with `env -i` and private HOME, DATA_DIR, TMPDIR and XDG_CACHE_HOME, retaining only PATH, locale, timezone, CI and the optional ORQ gate variables. The report was staged before checking so the checker's tracked-file inventory includes it. No test, build, full suite, account/provider call, browser or service action is needed or claimed.

All six frozen facets are accounted for individually. The result is implemented version floors plus Decision 17's deliberate graph substitution and absent-package exclusion. It is not literal whole-head parity or a generic vulnerability-free claim. No unresolved gap was found within the two exact advisory ranges; broader vulnerability review and fresh runtime qualification remain outside this report. All existing shipments, external authors and failure baselines are preserved.
