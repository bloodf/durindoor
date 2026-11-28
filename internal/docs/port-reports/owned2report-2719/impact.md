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
`ListInferenceProfilesCommand`. That source's local imports are recorded in
the JSON closure. `normalize.js` has no AWS SDK import. The only selected test
with a package-name hit is
`tests/unit/fix-bedrock-discovery-profile-boundary-2034.test.js:5`, which mocks
the SDK package. Other package-name matches are dependency metadata and the
three listed internal reports. No other tracked static/dynamic/require import
match was found.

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

`tests/unit/fix-bedrock-discovery-body-timeout-2034.test.js` is absent at this
candidate. It exists only at #2725 head
`1d128e86e052397affee4f75af269ee2d4cf28b9` and is excluded here.

## Static runner inspection and limits

Inspected `scripts/run-related-tests.mjs` at the candidate without invoking it.
Its `--discover` branch creates Vitest with `related` changed paths, gets
relevant test specifications, and writes the selected paths. Normal related
mode then runs those selections in batches of 50 with four fork workers. This
inspection does not establish whether a package-only change causes discovery
fanout in practice. The `forceRerunTriggers` account remains a hypothesis until
the gate owner verifies it. The review lane must inspect discovery before any
suite execution, reject full-inventory/browser/e2e fanout, and re-ask if
discovery still fans out without manifests.

No install, Vitest discovery, suite, browser/e2e run, or runtime execution was
performed for this report. Static inspection cannot establish computed dynamic
loading or generated/bundled runtime behavior. This is impact evidence only; it
does not claim gate PASS or READY. Root lint, typecheck, build (including CLI),
docs/catalog/inventory checks, exact-head related tests, and commitlint remain
with the gate owner. Independent review of this exact impact data by a reviewer
outside the product author family remains required. Reported author metadata is
opaque and contains no model or source-execution identity.
