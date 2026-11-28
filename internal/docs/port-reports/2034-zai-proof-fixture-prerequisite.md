# #2034 Z.ai proof fixture prerequisite — native bookkeeping

This native report is bookkeeping only. It records a separately frozen private candidate and its
exact provenance. No product logic, test assertion, dependency wiring or execution was changed on
the native branch, and no readiness, merge, parity or publication claim is made here.

## Native branch and scope

- Native branch: `orq/tp47m5/complete-zai-proof-candidate-fixture-prerequisite-a3-l2`.
- Native base above which this report is committed: `a268e00a2249ab2031ebde020d09790cf62be4d6`.
- Only tracked output of this unit: `internal/docs/port-reports/2034-zai-proof-fixture-prerequisite.md`.
- The private candidate branch and its whole ancestry are **not** merged, cherry-picked, rebased or
  imported onto the native branch. The native branch carries no candidate source or test file.

## Candidate identity (separate private artifact)

| Item | Value |
| --- | --- |
| Private candidate branch | `auth/2034-zai-proof-with-public-fixture` |
| Candidate head | `ba324f7a5f392928777d284477e470de4e948368` |
| Candidate head tree | `49b517461d2e8ae733af93fb0aea72c711736b6c` |
| Head parent | `d5333072145` (tree `fabf6348159f7e3d1e750d96460a990e29951550`) |
| Candidate base (`babb`) | `babb84acfae234255b6830c694d3cba5b85b065c` (tree `f980814601344d45a446a34c29f5a1646ed2be85`) |
| Original base (`dc6241`) | `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` (tree `b72c25f3ab7cc7eba224e398fe039d8680061326`) |

The candidate head is `ba324f7a5f3`, two commits on top of the `babb` base:
`d5333072145` (`test(zai-web): restore public flow fixture prerequisite (#2034)`) and
`ba324f7a5f3` (`docs(zai-web): clarify proof fixture evidence provenance (#2034)`).
It is frozen: it was not edited, rebased or recommitted in this unit.

## Exact hashes

- Full range `dc624113dc5` → `ba324f7a5f3` diff SHA-256:
  `fe4bf7cc937f2db9e4957defb114ddaa3023325b7178ac4c3dbb9450ed373b04`.
  Stable patch ID: `8654e798c53c7644d76707eada5684d75ac30d1e`.
- Increment `babb84acfae` → `ba324f7a5f3` diff SHA-256:
  `a460ca6904b0129521acaf6fa33e9160f43c93757b846e49977767f3100b1123`.
  Stable patch ID: `62c7eeab90064b8e62540807a789c1bb4294e5e8`.
- Frozen range `dc624113dc5` → `babb84acfae` (12 commits) diff SHA-256:
  `566772bf96c89fea307fdbf96e1d946fffeeca7520403de0912924f598aedefb`.
- Fixture-path-only increment `babb84acfae` → `ba324f7a5f3` diff SHA-256:
  `b26c7cc66f561dd917b25b00788388c7ac930209d9e0650b98d8a51e8889622e`.

## Scope relative to the `babb` base: exactly three paths

| Path | Status | Lines |
| --- | --- | --- |
| `internal/docs/port-reports/2034-zai-proof-fixture-prerequisite.md` | added | +22 |
| `internal/docs/zai-request-proof-provider-isolation-2034.md` | modified | +2 |
| `tests/unit/helpers/cookiePublicFlow2034.js` | added | +87 |

**Scope correction.** The fixture `tests/unit/helpers/cookiePublicFlow2034.js` is the sole
TEST-path addition. The candidate is not fixture-only: it also adds its own report
`internal/docs/port-reports/2034-zai-proof-fixture-prerequisite.md` and clarifies
`internal/docs/zai-request-proof-provider-isolation-2034.md`. That is two documentation paths plus
the one immutable fixture — three paths in total. The candidate's own "adds only the fixture"
sentence is scoped accurately here in the native assembly evidence; the frozen candidate head was
not rewritten to say it.

## Native tree context

The native branch already carries `tests/unit/helpers/cookiePublicFlow2034.js` at the same blob
`3ac4504379112cf34bf49ff28046699c297314b1`, introduced by the pre-existing native commit
`fd062bdfd11` (`test: prove Tencent cookie import through public routes and isolate replay
defects`). That path is untouched by every commit above the native base
`a268e00a2249ab2031ebde020d09790cf62be4d6`, and it was not touched by this unit's commit. The
candidate restores the fixture because its original base `dc624113dc5` predates that native
commit; the blob is identical on both sides, so no fixture content difference exists between the
native tree and the candidate tree.

## Source fixture blob

- Fixture path: `tests/unit/helpers/cookiePublicFlow2034.js`.
- Blob: `3ac4504379112cf34bf49ff28046699c297314b1`.
- The same blob is carried at source commit `fda0d35c0eae7e26444eb436682d99579761e4fd`
  (`test: extend cookie public authorization fixture`), at the candidate commit that introduced it
  (`d5333072145`) and at the frozen head (`ba324f7a5f3`). The fixture is byte-identical at all three.
- The 12 commits in the frozen range `dc624113dc5` → `babb84acfae` touch 23 paths; every
  `src/**`, `open-sse/**` and `tests/**` path among them carries an identical blob at
  `ba324f7a5f3`. The single changed blob among the 23 is
  `internal/docs/zai-request-proof-provider-isolation-2034.md`, which `ba324f7a5f3` clarifies by
  adding two lines.

## Static import-closure check (path resolution only)

The fixture is imported literally by exactly two suites in the candidate tree:
`tests/unit/zai-legacy-proof-envelope-isolation-2034.test.js` and
`tests/unit/zai-request-proof-provider-isolation-2034.test.js`, both via
`./helpers/cookiePublicFlow2034.js`.

The fixture's own literal targets were resolved against the candidate tree:
`tests/utils/requestDetailsCleanup.js`, `open-sse/utils/proxyFetch.js`,
`src/app/api/providers/cookie-import/pairing/route.js`,
`src/app/api/providers/cookie-import/route.js`, `src/app/api/providers/route.js`,
`src/app/api/v1/chat/completions/route.js`, `src/app/api/v1/messages/route.js`, and the `@/`
aliases `src/lib/db/index.js` and `src/lib/usageDb.js` (the tests alias maps `@/` → `src/`).
All nine resolve to existing paths in the candidate tree; no missing import closure was found.
This is a static path-resolution check, not an assertion or runtime result.

## Limits and execution status

- **No tests were executed in this unit.** No install, dependency wiring, shared graph mutation or
  test run was performed here; the private 4-package gate and a fresh review remain separate
  upstream steps.
- The source-lineage runs and the reviewer's 105-passing-tests / 179-test-baseline figures are
  historical evidence from those contexts. They are **not** runs on this candidate head and are not
  claimed as such.
- The candidate carries no product logic change and no test-assertion change relative to `babb`;
  the fixture restore is a prerequisite blob only.
- Source attribution is limited to the source commit and blob above; MIT terms are unchanged, and
  no source ancestry was picked.

Refs #2034

## Incoming main source record (historical)

# #2034 Z.ai proof fixture prerequisite

This branch carries one exact prerequisite blob onto the previously gated candidate. It is mechanical source assembly only; no product logic or test assertions were changed.

## Provenance

- Base commit: `babb84acfae234255b6830c694d3cba5b85b065c` (`auth/2034-zai-provider-proof-isolation-candidate`).
- Source commit: `fda0d35c0eae7e26444eb436682d99579761e4fd`.
- Source path: `tests/unit/helpers/cookiePublicFlow2034.js`.
- Source blob: `3ac4504379112cf34bf49ff28046699c297314b1`; target file hashes to the same blob.
- The frozen range from original `dc624113dc5` through base contains 12 commits. Its full binary diff SHA-256 is `566772bf96c89fea307fdbf96e1d946fffeeca7520403de0912924f598aedefb`; its base tree is `b72c25f3ab7cc7eba224e398fe039d8680061326`, and base-candidate tree is `f980814601344d45a446a34c29f5a1646ed2be85`.
- Source attribution is limited to the exact source commit and blob above; no source ancestry was picked.

## Static prerequisite check

The base has two literal imports of `./helpers/cookiePublicFlow2034.js`: `tests/unit/zai-legacy-proof-envelope-isolation-2034.test.js` and `tests/unit/zai-request-proof-provider-isolation-2034.test.js`. The fixture's relative, alias, and dynamic literal import targets were checked against the candidate tree. All resolve, including `tests/utils/requestDetailsCleanup.js`, the proxy fetch utility, database entry point, cookie-import pairing and ingest routes, provider listing, public chat and messages routes, and usage module. No missing import closure was found. This is a path-resolution check, not an assertion/runtime result.

## Scope and limits

The change adds only `tests/unit/helpers/cookiePublicFlow2034.js` relative to the base; the 12 frozen commits and their tests remain unchanged. No product code, import resolution, or tests were rewritten. The source-lineage evidence page contains historical validation results and identifies the helper blob used for those runs. A separate reviewer reported 105 passing tests against a 179-test baseline, with differential/fuzz evidence, after restoring the fixture in that review context. Neither that report nor the source-lineage results are execution on this candidate head. The two new proof suites and previous Z.ai suites were not executed here because no intact read-only dependency graph in a private exact tree with isolated environment was established. The parent final-head gate and review remain separate; this work makes no readiness or merge claim.

The incremental patch SHA-256 for the fixture path relative to the base is `b26c7cc66f561dd917b25b00788388c7ac930209d9e0650b98d8a51e8889622e`. The resulting branch head and tree are recorded in the task completion report. The branch's only native report is this file.
