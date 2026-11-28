# Frozen #2719 dependency impact evidence

Scope is the immutable Git diff from base
`dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` to frozen head
`bf9b826e3ec31f301c582b39ef83b8ae47eedbd3`. The exact binary Git diff SHA-256
is `589ccdb4e6cd97e6606323caa4bf1a52e8b6402c41f56a9f7041458c5285828c`.
The machine-readable evidence is in [impact.json](impact.json). The native
checkout branch was not used as candidate identity.

## Complete dependency diff

`package.json` adds only `@aws-sdk/client-bedrock` with exact specifier
`3.1132.0`. There are no removed packages and no existing dependency version
changes. The complete lockfile diff has 19 insertions and no deletions: one
importer reference, a new `@aws-sdk/client-bedrock@3.1132.0` package record
with integrity `sha512-S0gkV7lA0l9smmfqrIgs7cDOcvlJrHdAZN3NrSCuy8dVkwj13MMpudqUMigXaW/isaEgaFTmNl6EC9eLkYo+yw==`
and Node engine `>=20.0.0`, and its new snapshot. Existing package identities,
versions, integrity values, and snapshots are unchanged. The new snapshot points
to already-present identities (`@aws-sdk/core@3.978.0`,
`@aws-sdk/credential-provider-node@3.972.83`,
`@aws-sdk/token-providers@3.1132.0`, `@aws-sdk/types@3.974.5`,
`@smithy/core@3.34.1`, `@smithy/fetch-http-handler@5.8.0`,
`@smithy/node-http-handler@4.12.1`, `@smithy/types@4.18.0`, and `tslib@2.8.1`).
No changed or removed package is omitted from that accounting.

## Source impact and gate anchors

The one tracked non-test executable import of the added package is
`open-sse/services/providerParity/native-bedrock-discovery/index.js:23`, a static
ESM import of `BedrockClient`, `ListFoundationModelsCommand`, and
`ListInferenceProfilesCommand`. That source's seven direct local imports are recorded in JSON as one-hop
contextual dependency evidence. They are not additional changed-input anchors,
and no dependency affecting their versions changed. `normalize.js` has no AWS SDK import. Package-name hits in `package.json` and `pnpm-lock.yaml` are dependency-manifest importer/resolution metadata, not source imports. The only selected test
with a package-name hit is
`tests/unit/fix-bedrock-discovery-profile-boundary-2034.test.js:5`, which mocks
the SDK package. Other exact package-name hits are the non-import comment at
`index.js:8`, the manifest dependency metadata, and the three listed internal
reports. The preexisting `@aws-sdk/client-bedrock-runtime` name is distinct and
is not counted as coverage of the exact added package. No other tracked
static/dynamic/require import match was found.

Every non-manifest changed source file is an explicit gate anchor:

- `open-sse/services/providerParity/native-bedrock-discovery/index.js`
- `open-sse/services/providerParity/native-bedrock-discovery/normalize.js`

Both changed tests are explicit gate anchors:

- `tests/unit/bedrock-sigv4-discovery-2034.test.js`
- `tests/unit/fix-bedrock-discovery-profile-boundary-2034.test.js`

Also changed are the activation manifest, dependency manifests, and four report
documents; their paths appear in JSON.

## Required present suites

At the frozen head the required selectors are these four tracked test files:

| Test file | Required cases |
| --- | ---: |
| `tests/unit/bedrock-sigv4-discovery-2034.test.js` | 35 |
| `tests/unit/fix-bedrock-discovery-profile-boundary-2034.test.js` | 19 |
| `tests/unit/bedrock-aws-credentials.test.js` | 26 |
| `tests/unit/bedrock-credential-boundaries.test.js` | 20 |
| **Total** | **100** |

`tests/unit/fix-bedrock-discovery-body-timeout-2034.test.js` is absent at frozen
candidate `bf9b826e3ec31f301c582b39ef83b8ae47eedbd3`. The suite is present at
#2725 head `1d128e86e052397affee4f75af269ee2d4cf28b9` under the fix-prefixed
path, and is also present at authored-equivalent commit `7a85b063`. It remains
excluded from the frozen-head required-suite total. Its 23-case count is
derived from the source: `describe.each` has 3 orders × 2 plain tests (6),
`it.each` has 4 statuses × 3 orders (12), and the neighboring failures block
has 5 plain tests, for 6 + 12 + 5 = 23. Thus
`requiredCaseCountAt2725=23`; no suite is altered and no count of 33 is used.

## Static runner inspection and limits

Inspected `scripts/run-related-tests.mjs` at the candidate without invoking it.
Its `--discover` branch creates Vitest with `related` changed paths, gets
relevant test specifications, and writes the selected paths. Normal related
mode then runs those selections in batches of 50 with four fork workers. The
review lane observed package-only related-discovery fanout at its train head,
and rejected that selection before tests. This is an observation from a
different train/artifact context, not an assertion that 3408 is a frozen-head
inventory count. The underlying Vitest default cause is unproven. The root gate
owner must inspect discovery before any suite execution, investigate unexpected
additional selection, reject full-inventory/browser/e2e fanout, and re-ask if
discovery fans out. No arbitrary skip/filter is permitted; all genuinely
selected related tests must pass.

The exact data-only `--discover` input is these six paths: `open-sse/services/providerParity/native-bedrock-discovery/index.js`, `open-sse/services/providerParity/native-bedrock-discovery/normalize.js`, `tests/unit/bedrock-sigv4-discovery-2034.test.js`, `tests/unit/fix-bedrock-discovery-profile-boundary-2034.test.js`, `tests/unit/bedrock-aws-credentials.test.js`, and `tests/unit/bedrock-credential-boundaries.test.js`. These are four changed source/test anchors plus two unchanged required-present credential suites; the latter two are discovery coverage inputs, not changed paths. This input excludes `package.json`, `pnpm-lock.yaml`, and unchanged local import helpers. The root gate owner must inspect discovery before execution. No install, Vitest discovery, suite, browser/e2e run, or runtime execution was performed for this report. Static inspection cannot establish computed dynamic
loading or generated/bundled runtime behavior. This is impact evidence only; it
does not claim gate PASS or READY. Root lint, typecheck, build (including CLI),
docs/catalog/inventory checks, exact-head related tests, and commitlint remain
with the gate owner. Independent review of this exact impact data by a reviewer
outside the product author family remains required. Reported author metadata is
opaque and contains no model or source-execution identity.
