# #2034 Bedrock timeout follow-up candidate

## Candidate provenance

- Approved base: `bf9b826e3ec31f301c582b39ef83b8ae47eedbd3` (approved PR #2719 head).
- Approved base tree: `a874a5fc6565edfe52310c5c686eaea420e2194c`.
- Source: exactly `7a85b063f6a7d04db950187dfec2e6fc2ca28eec`, cherry-picked without logical edits or conflict resolution.
- Source parent: `21e7ffb65000ed499fae0ed0d58b61f9c976adb4`.
- Source patch ID and candidate patch ID: `a9bd657037a1a73c57e8fb3ff7cab56df39dc404`.
- Candidate branch: `auth/2034-bedrock-timeout-followup-20261128`.
- Candidate head: `1d128e86e052397affee4f75af269ee2d4cf28b9`.
- Candidate tree: `4b0b539405a0fef0ccd9fce299a9192e5f287322`.
- Candidate range: one commit, exactly `bf9b826e3ec31f301c582b39ef83b8ae47eedbd3..1d128e86e052397affee4f75af269ee2d4cf28b9`.
- Candidate patch diff SHA-256: `fb2e226d7ebd7c25c0c323211b0efa6d47de7f533c4581feb1f1aa931ad57a03`.
- The three source and candidate blobs match byte-for-byte:
  - `internal/docs/port-reports/fix-bedrock-discovery-body-timeout-2034.md`: `00d2d9193b48d2c5841b4c1553a9bb00cb1d5954`.
  - `open-sse/services/providerParity/native-bedrock-discovery/index.js`: `93be4aac41c5c1be5355308ec9a1c364e4da5d73`.
  - `tests/unit/fix-bedrock-discovery-body-timeout-2034.test.js`: `425f235c00da40f2fe60a2b828bd1d46ce5f4cf9`.
- Source attribution retained: OmniRoute (MIT), Copyright (c) 2026 Cheaper Inference - Created by Diego Souza.
- Provenance: private source commit, recorded separately in private evidence and not restated here; this candidate is a mechanical assembly of that patch, with no new implementation decisions.
- Source freeze remains `2026-11-27T23:49:25.752045Z`; no upstream fetch was performed.

## Producer evidence clarification

The source producer's dedicated evidence selector used a planned filename that did not exist and therefore ran only the four existing suites (100 cases). The producer's native changed-file checks ran 123 cases, including the actual 23-case new suite. Do not interpret the dedicated selector as evidence for all 123 cases or retrofit that claim. Here the actual five file paths were each checked with `test -f`, then run together from `tests/` with two workers: 35 + 19 + 26 + 20 + 23 = 123 passing cases.

## Candidate validation

Commands used an empty child environment with explicit PATH, LANG and CI, private HOME, DATA_DIR, TMPDIR and caches, and a private pnpm store. Each bounded install/check command had a 300-second ceiling. Root and test dependencies were installed from their frozen lockfiles with `--ignore-scripts` and explicit `--store-dir /var/tmp/2034-bedrock-timeout-followup-20261128/private/pnpm-store`.

- `test -f` succeeded for all five selectors: `unit/bedrock-sigv4-discovery-2034.test.js`, `unit/fix-bedrock-discovery-profile-boundary-2034.test.js`, `unit/bedrock-aws-credentials.test.js`, `unit/bedrock-credential-boundaries.test.js`, and `unit/fix-bedrock-discovery-body-timeout-2034.test.js`.
- `node node_modules/vitest/vitest.mjs run --maxWorkers=2` with those five paths from `tests/`: 5 files passed, 123 passed, 0 failed, 0 skipped and 0 todo. Counts came from Vitest output.
- `node node_modules/eslint/bin/eslint.js src` from the repository root: exit 0, 0 errors, 349 warnings.
- `git diff bf9b826e3ec31f301c582b39ef83b8ae47eedbd3..HEAD --check`: passed.
- No full suite, build, browser, e2e or Docker validation was run. No timeout was raised, assertion weakened, or test skipped.

## Scope and gate status

The candidate branch contains only the one source commit and exact three-file patch above. The native preparation branch contains only this bookkeeping report. The approved #2719 base and parent integration/head work remain unchanged. This report records candidate provenance and evidence; it does not qualify the product change. Independent parent review, exact reduced gate, and train lock remain required. No push, GitHub action, merge, READY declaration, or upstream refresh was performed.
