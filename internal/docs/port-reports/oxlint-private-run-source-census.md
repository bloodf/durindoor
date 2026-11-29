# Private run files in the anti-slop census

Oxlint scans the repository root. A private gate HOME under `.local-ci/` can contain pnpm's generated dependency tree, so the scan included generated JavaScript. The config now ignores `.local-ci/**`, the canonical private-run state directory. Existing source rules and other ignore patterns are unchanged.

A disposable copy of commit `6fb866e2f562a2e67bd3d47fc6db99899efc5b1d` used the real gate and two `typeof` violations:

- `.local-ci/private-gate/home/.local/share/pnpm/package-manager-store/node_modules/pnpm/dist/census.js`
- `src/census-fixture.js`

Before the change, the gate exited 1 with two `anti-slop(no-runtime-typeof)` errors across 3,420 files. After the change, it exited 1 with one error at the source fixture across 3,419 files. Replacing the source violation with a constant made the gate exit 0 with zero diagnostics across 3,419 files, while the generated violation remained present. The existing gate test file passed all three tests, including the new real-oxlint regression. Runs used a credential-stripped environment and private HOME, DATA_DIR, TMPDIR, and cache in the disposable copy.
