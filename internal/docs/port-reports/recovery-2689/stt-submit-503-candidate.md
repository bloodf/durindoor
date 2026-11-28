# #2034 / #2689 corrected STT submit-503 candidate

Status: **NOT READY**. Mechanical source-only assembly record; no gate, qualification, runtime, review, or acceptance claim. No dependencies were installed and no tests or package gates were run.

## Frozen base

The frozen C2 candidate `auth/recovery-2689-stt-stages-03-corrected` at head `9c55eef81963b0775db5c017c2d501e07688b7b9` is review-rejected because the Gladia and Rev AI billable submit 503 carried no accepted-job marker, so the account loop could upload and submit the same audio again on the next account. That ref was left unchanged: C2 is an ancestor of this candidate, which is three authored picks above it. `git merge-base` of the immutable base and candidate heads returns C2; no path inside the frozen ref was edited.

## Candidate

| Artifact | Base | Head | Tree | SHA-256 (`git diff --binary base..head`) |
| --- | --- | --- | --- | --- |
| `auth/recovery-2689-stt-submit-503-corrected` | C2 `9c55eef81963b0775db5c017c2d501e07688b7b9` | `6706590fadf303ad6d82fc201409fb237d43ecf9` | `9a585799628f81f573cadbc24735e1ef48115562` | `cddadf148f1c6c712e8e03eabc4cad8423703533ab8013a145593a48389704f7` |

Incremental patch ID `a847edf251b1960862981d175814c75ba350557b`. The candidate is exact C2 plus three picks and nothing else: 8 paths, 951 insertions, 12 deletions.

### Source-to-pick mapping

Stable patch IDs below were computed from each exact source commit; every pick retains a matching stable patch ID, so each candidate commit carries the authored patch and nothing else.

| Candidate commit | Source commit | Stable patch ID | Scope |
| --- | --- | --- | --- |
| `11e49d0a18fa335ea066168cf692596b7b725d94` | `5198461fe67ddcb9967442648dbe3261196a67c8` | `73d14a6ffda7ce697f0934a39224a56acc0bfe65` | Gladia submit 503 accepted-job accounting: http, new suite, report |
| `19f76f9c6f5fb54d28fa34432937e8e721df8908` | `20d5c012ecbce976235ff8dc043cae2b03bb5e43` | `c0d9f65fce84ca1268e18e0811d0092ed7d39dc3` | Gladia suite required file name |
| `6706590fadf303ad6d82fc201409fb237d43ecf9` | `4010c48c57bd41e2432648ac18efe6c47f33299d` | `15e4547b8e01c6d07fcdb56dfaa1332e35597019` | Rev AI submit 503 accepted-job accounting: http, new suite, report |

Seven candidate blobs match their initial authored source blobs. The eighth, `internal/docs/port-reports/2034-gladia-stt-submit-503.md`, includes the intentional suite-path correction from required rename pick `19f76f9c6f5fb54d28fa34432937e8e721df8908` (source `20d5c012ecbce976235ff8dc043cae2b03bb5e43`); it is byte-identical to that cumulative final authored result, rather than the initial `5198461fe67ddcb9967442648dbe3261196a67c8` blob.

| Path | Added | Removed |
| --- | ---: | ---: |
| `internal/docs/port-reports/2034-gladia-stt-submit-503.md` | 56 | 0 |
| `internal/docs/port-reports/2034-revai-stt-submit-503.md` | 70 | 0 |
| `internal/docs/port-reports/native-gladia-stt.md` | 2 | 2 |
| `internal/docs/port-reports/native-revai-stt.md` | 2 | 2 |
| `open-sse/services/providerParity/native-gladia-stt/http.js` | 13 | 4 |
| `open-sse/services/providerParity/native-revai-stt/http.js` | 8 | 4 |
| `tests/unit/gladia-stt-submit-503-2034.test.js` | 390 | 0 |
| `tests/unit/revai-stt-submit-503-2034.test.js` | 410 | 0 |

### Exclusions

- **Native integration ancestry.** Both source lanes are based on an integration merge. Only the three authored per-commit patches were picked. The source-fix parents differ from C2 in 1235 paths; none of those unrelated changes were imported, and no native integration merge, native integration ancestry, or unrelated commit was carried into the candidate. C2 ancestry is retained.
- **Unrelated feedback and provider model lists.** No commit outside the two source fix lanes was picked, and no source assertion or provider model list outside the owned corrections was transplanted.
- **Registration.** No provider registration, catalog, map, or shared/public surface was touched. Both adapters stay staged and unregistered.
- **Protected suites.** `tests/unit/native-gladia-stt.test.js` and `tests/unit/native-revai-stt.test.js` are byte-identical to their C2 blobs.

### Conflict status

No competing hunks, so there is no conflict to report and no own implementation. Each owned path in C2 was byte-identical to the same path in its source-fix parent before the pick, so all three patches applied without a conflict marker and without a re-authored hunk.

### Case and import closure

Static path evidence only, not runtime qualification.

The Gladia suite imports `vitest` plus `open-sse/utils/proxyFetch.js`, `open-sse/services/providerParity/native-gladia-stt/index.js`, `open-sse/services/providerParity/native-gladia-stt/http.js`, `open-sse/services/combo.js`, `open-sse/config/errorConfig.js`, and `@/sse/handlers/stt.js`. The Rev AI suite imports `vitest` plus `open-sse/utils/proxyFetch.js`, `open-sse/services/providerParity/native-revai-stt/index.js`, `open-sse/services/providerParity/native-revai-stt/config.js`, `open-sse/services/providerParity/native-revai-stt/http.js`, `open-sse/services/providerParity/native-gladia-stt/index.js`, `open-sse/services/combo.js`, `src/sse/services/auth/accountErrors.js`, and `src/sse/handlers/stt.js`. Every one of these resolves in the candidate tree, and the `@/` alias used by the Gladia suite is configured in `tests/vitest.config.js` at C2.

Behaviour carried by the picks, taken from the authored source patches: the billable submit 503 keeps its status and a bounded `Retry-After` and now carries an `acceptedJob` (`submit-unknown`, unknown cost), so the account loop records it and never resends the audio. A plain 429 stays a plain refusal with no accepted job, the free upload and the result reads are unchanged, and the accepted-job tracking that already existed after a creation or poll failure is unchanged.

### Record provenance

This record is the only commit on top of the assembly base `17b22fd77939dd6a23af9d2520bf447de10da5e9` and touches only `internal/docs/port-reports/recovery-2689/stt-submit-503-candidate.md`. The candidate branch above is a separate ref and was not merged, published, or pushed.

The tracked author set is recorded only as `authorSet: opaque`. Private execution identity and family information is excluded. No gate, READY, review, or live acceptance claim is made.
