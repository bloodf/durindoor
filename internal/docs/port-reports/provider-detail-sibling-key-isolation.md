# Provider-detail sibling key isolation

Assembled code candidate: `cd9e84ec412ad7abdcd5e49383c73b63eeae797d`.
Integration base: `d7674709e54b137006fe6cd38c34ff0bc4ddd605`.

The evidence below originated on `e4fb425886d3ad6e83cb423f010e32431ce920b4`
and the corrected root report `d8716f633068f863f7d0145d24eba74bbf3a779b`.
Current-candidate results appear separately below.

Provider-identity-derived keys collided across provider-detail children lists. Namespacing the auto-sync and visible-models keys keeps their original provider identity suffixes, preserving remount-on-provider-switch while preventing unsupported sibling reconciliation. The auto-sync panel now survives opening the visible-models modal. No modal, auth, registry, API or state-management logic changed. Both namespaced keys must survive incoming-main reconciliation.

The real-page mocked-network regression covers modal use, provider switches, selected connection and allowlist reset, freshness without refetch, timer cleanup, no mutations and duplicate-key diagnostics. The existing readiness-switch control is unchanged.

## Original-head evidence

Initial worker attempts lacked Vitest and ran no assertions; those MODULE_NOT_FOUND logs remain historical failures. Later isolated native setup passed both focused files, 17 assertions; its overall gate refused an actual browser suite before test execution. This is not a gate pass.

Orchestrator red/green proof: `/var/tmp/dd-sibling-proof-ekewmcj1`. With the exact authored regression and only the component replaced by its parent blob, the test timed out after 30 seconds (exit 1) and logged duplicate-key warnings. Restoring the authored component passed both files and 17 assertions (exit 0), with no duplicate-key warning. The before run selected only the new regression; the after run also selected the unchanged readiness control. This controlled mocked-runtime contrast supports the fix for this reproduction, not live deployment behavior.

Before log SHA-256: `40a36fa66c36f984288e8df29883af13836714108c966f04a0b1640f8be5420a`. After log SHA-256: `d54d4f4316920de1306db94ba4d71b3b4312e4a96860ea03f88dc56926917f67`.

Complete eligible selected run: `/var/tmp/dd-sibling-selected-1nfqgxjq`, exit 0, 10 files and 38 assertions. The exact original selection and exhaustive partition are recorded in `.orq/orders/provider-detail-key-explicit-selection.json`. The sole original deferral, `unit/visibility-dashboard-production-controls.test.js`, launches real Chromium and renders this component: its browser behavior remains unverified under the owner deferral. The unchanged readiness-switch file is an extra required control.

All proof runs used env-i, private /var/tmp HOME/DATA_DIR/TMPDIR/caches, <=300-second coordinators/children and maxWorkers2. Matching root/CLI/tests manifests and lockfiles were checked before reusing this lane's existing private dependency tree. Those dependencies are writable by the OS user; read-only describes how the runs used them, not enforced filesystem permissions or root ownership. No install, dependency repair or relink of the target tree occurred.

Independent review confirmed the two-line fix and selection partition from source and receipts; it did not rerun Vitest. Lint/build/remaining validations and final review coverage must be completed before READY. No full suite, real browser/running-app e2e, live provider or general production causality claim.


## Native gate on the assembled candidate

The retained native `gate-1.json` for this unit identifies exact head
`cd9e84ec412ad7abdcd5e49383c73b63eeae797d`. Setup exited 0.
The evidence command exited 0 with two files and 17 assertions passing:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/provider-detail-sibling-key-isolation.test.js && test -f unit/provider-readiness-switch.test.js && timeout 280 node node_modules/vitest/vitest.mjs run unit/provider-detail-sibling-key-isolation.test.js unit/provider-readiness-switch.test.js --maxWorkers=2'
```

The checks step and its retry each exited 1. Each retained tail shows all
10 files and 38 assertions passing. The adapter also runs lint and anti-slop,
and retains a nonzero exit if an earlier stage fails. The retained gate summary
does not include that earlier diagnostic. Passing test tails therefore do not
establish a checks pass or identify the rejection's cause. The full
`reviewed-unit-receipt.json` and lint/anti-slop logs from the failed native
runner are required to distinguish a diagnostic from a setup failure.

Earlier MODULE_NOT_FOUND attempts and deferred-selection rejections remain
historical failures. The current native gate executed tests, so those older
conditions do not explain this rejection. No waits or assertions were weakened.
The current native focused run did not reproduce the readiness timeout.

## Local follow-up and remaining limits

Local root and test dependencies remain absent. No install, dependency repair,
or relink occurred. A credential-stripped follow-up invoked the existing private
Oxlint CLI against this checkout's configuration and source:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'timeout 280 node /var/tmp/dd-sibling-proof-ekewmcj1/source/node_modules/oxlint/dist/cli.js -c .oxlintrc.json --quiet -f json .'
```

It exited 0 with zero diagnostics across 3418 files. Its output is
`/var/tmp/provider-sibling-current-oxlint.json`. This direct CLI result does not
replace the failed native adapter stage.

A separate local ESLint attempt used an existing private CLI and byte-identical
configuration. It exited 1 before parsing the component because this checkout
cannot resolve `next/babel`. The exact command was:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'timeout 280 node /var/tmp/dd-sibling-proof-ekewmcj1/source/node_modules/eslint/bin/eslint.js --config /var/tmp/dd-sibling-proof-ekewmcj1/source/eslint.config.mjs "src/app/(dashboard)/dashboard/providers/[id]/sections/ProviderDetailSections.jsx"'
```

Its output is `/var/tmp/provider-sibling-current-eslint.log`:

```text
0:0  error  Parsing error: Cannot find module 'next/babel'
```

That local dependency-resolution failure does not establish the native gate's
cause. Both local commands used the credential-stripped evidence wrapper with
private /var/tmp HOME, DATA_DIR, TMPDIR, and caches, and 280/295-second ceilings.
No local Vitest rerun or external re-gate was attempted.

This documentation correction preserves the component, regression test, and
readiness control bytes. Selectors, guards, configuration, and browser fixtures
are unchanged. The new head requires root to register an exact-head selection
before another native gate. No gate pass, PR readiness, push, merge, or
production behavior is claimed. The separate readiness-repro.log timeout has
no general production causality claim.


## Bounded recovery on the current integration base

Recovery base: `6fb866e2f562a2e67bd3d47fc6db99899efc5b1d`.
Recovered source: `5f92da744186aff65ccd05bda51aa2f3cda7552a`.
Native proof head `0523516be0338c6f0c85f405fabe2f8f55444e74` and report-only
head `2f1dd50a416a287c9628ed6da3ac1bba2ffd627b` remain preserved in Git.
Only the two key namespace hunks, regression test and this report are recovered.
The component keeps current integration context; the readiness control is unchanged.

The dependency report at `5200b76d83c4e821918d40f1550d7823c01ccd3c` is already
in the recovery base. It records a successful archived-candidate Chromium run,
with no reproduced launch failure and no fixture correction. That result does
not identify the original launch failure or establish a scoped gate pass here.

The original evidence command above was rerun locally through the private,
credential-stripped wrapper with its original 295/280-second ceilings and two
workers. It exited 1 before collecting tests because this checkout lacks
`tests/node_modules/vitest/vitest.mjs` (`MODULE_NOT_FOUND`). Output is retained
at `/var/tmp/sibling-resume-evidence.log`. No install or dependency relink was
performed. Native isolated setup must supply the frozen dependencies.

The current `scripts/checks.sh unit` uses `--maxWorkers=50%`, which does not
guarantee this unit's two-worker ceiling, and `--passWithNoTests`. It cannot
serve as the requested bounded check without the existing exact-head reviewed
selection adapter. Root must register the recovered head after verifying its
component/test semantics, retaining the native proof and all browser acceptance
requirements. This worker does not create or alter manifests, selectors, tests,
fixtures or gates to bypass that requirement. Local evidence is not a pass,
and no full-suite, final-integration or PR-readiness claim is made.
