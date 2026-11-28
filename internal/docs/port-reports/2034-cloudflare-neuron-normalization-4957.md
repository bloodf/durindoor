# #4957 Cloudflare neuron normalization

Local base: `18928ce4594d957d791ca003b25c1b81ee78de45`.
Evaluated code/test head: `d9701b50cc9eec47069e61eea2091ecb98596947`.
The following report-only commit does not change the evaluated code or tests.
Frozen source: decolua/9router #4957, head `5e0bb52d7d5f95d876e7e320745c5235c72f1aaf`.
Source file: `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js`.
Verified frozen diff SHA256:
`cb7f4ee3f8423bc037d6cbf9c70066196da30f5e4774fafcc0a9b8d7b6759b2c`.

The actual utils export reexports quotaParsers.js. Its generic fallback dropped
the supplied display name and neuron unit. The explicitly cleared parser blob
`013a86d17e09f36aad5b68a31d7c158fd9cf7269` receives only the five-line
Cloudflare case from the frozen diff. Every other provider case is unchanged.
Read-only utils retains blob `b9dee27e93cafbfee372675b87af8766f2e29549`.
The prior red-proof test from `a316520788dc0d22f2cf3511d55712b6a40080fd`
is restored byte-for-byte: blob `f25f1280fa69f69a81572022b263075953eb30d2`.

The literal backend DTO retains fractional usage, overage, authorized zero,
reset, unit and name fallback. Message-only unavailable data produces no rows
and unknown availability. The 10,000-neuron total is a daily free-allocation
reference, not a paid spending cap. Existing percentage/reset/availability
consumers and seven other-provider controls are exercised without backend calls.

Exact private evidence command (from the repository root):
```sh
env -i PATH="$PATH" HOME=/tmp/durindoor-4957.X0Kdm5bq/home DATA_DIR=/tmp/durindoor-4957.X0Kdm5bq/data TMPDIR=/tmp/durindoor-4957.X0Kdm5bq/tmp XDG_CACHE_HOME=/tmp/durindoor-4957.X0Kdm5bq/cache npm_config_cache=/tmp/durindoor-4957.X0Kdm5bq/cache CI=true timeout 295 sh -c 'test -f tests/unit/cloudflare-neuron-normalization-4957.test.js && test -f tests/unit/provider-usage-route.test.js && test -f tests/unit/cloudflare-ai-registry.test.js && cd tests && node node_modules/vitest/vitest.mjs run unit/cloudflare-neuron-normalization-4957.test.js unit/provider-usage-route.test.js unit/cloudflare-ai-registry.test.js --maxWorkers=2 --reporter=json --outputFile=/tmp/durindoor-4957.X0Kdm5bq/evidence-head.json'
```
Exit 0: 3 files, 28/28 tests passed (16 normalization, 7 route, 5 registry).
All three formerly red name/unit assertions pass without assertion changes.
Protected route and registry tests are unchanged. Native no-regression verifier
exits 0: zero failures, zero known failures, zero stale baseline entries.
Frozen root, CLI and test graphs installed without lockfile changes or ad-hoc
dependencies; root reused the shared pnpm store, CLI/tests used private stores.
Initial offline setup lacked cached package metadata; frozen online setup passed.

Native reduced checks use the same stripped environment and 295-second ceiling:
- Root lint: exit 0 (365 warnings, no errors); anti-slop: zero diagnostics.
- Docs integrity, registry index, agent index: exit 0.
- Configured inventory: 3,631 files matches tracked eligible inventory exactly;
  configured live/cloud exclusions respected, failure baseline remains empty.
- Provider catalog: exit 1, existing docs/providers/catalog.mdx drift; catalog
  and model inputs are unchanged from the local base. No regeneration permitted.
- Parser-related Vitest: initial default heap exhausted (exit 134); retry uses
  NODE_OPTIONS=--max-old-space-size=8192 and --maxWorkers=2: exit 0,
  293/293 tests passed across 35 files, none pending. From tests/, run:
  `node node_modules/vitest/vitest.mjs related "../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/quotaParsers.js" --run --maxWorkers=2 --reporter=json --outputFile=/tmp/durindoor-4957.X0Kdm5bq/related.json`.
- Commitlint CLI is absent from the frozen dependency graph; no ad-hoc install.
  Subjects use the required Conventional Commits form and bodies cite source/Refs.
- No typecheck script is defined; build/full-suite/browser/e2e are explicitly
  outside this work order. This is not a complete independent merge-gate receipt.

Backend commit `3d86e8d3a0a337dca67ee1fe11625d925059bf49` is owned and
integrated elsewhere, not a local prerequisite. Whole #4957 still requires
backend plus normalization composition validation on their combined head.
No live-account, production, main-shipment, visual or independent-review claim.
