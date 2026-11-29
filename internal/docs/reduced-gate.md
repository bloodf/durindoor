# Reduced gate runner

Run `node scripts/checks-reduced.mjs` with explicit full `ORQ_BASE_SHA`,
`ORQ_HEAD_SHA` and `ORQ_PR_TITLE`. HEAD is checked before and after each child.
Children have a 300-second ceiling and private HOME, data, caches and reports;
only basic process environment fields are inherited. Evidence stays in the
printed temporary directory. No provider or publisher credentials are inherited.

The runner installs frozen root, CLI and tests dependencies, runs the reduced
checks and inventory-only Storybook coverage, discovers configured tests without
execution, and executes explicit changed/related tests with two isolated forks.
Deleted and renamed paths also feed textual dependency selection. Empty selection,
collection failures, missing suites, failed assertions and baseline changes fail.
Commitlint uses the local-ci pins for both the exact range and title.

BLOCKED prerequisite: root has no typecheck script or tsconfig; no valid existing
checker has been identified. Default execution fails closed before children.
A build is not typecheck. Synthetic injected commands/checkers are for unit tests;
this runner introduces no typing policy.

Historical seven failures: docs/cookie five repaired via `4fbce5d` and
`cd802340`; Storybook/modal two held by `durindoor-review`.
This note claims neither final acceptance nor runtime approval.
