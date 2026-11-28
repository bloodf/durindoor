# #2034 / #2689 corrected speech submit-503 candidate

Status: **NOT READY**. Mechanical source-only assembly record; no gate, qualification, runtime, review, or acceptance claim. No dependencies were installed and no tests or package gates were run.

## Frozen base

The frozen D2 candidate `auth/recovery-2689-speech-stages-04-corrected` at head `2109e1132783af5337e06e4c676483353ad4ac5e` is review-rejected because the staged Soniox, NanoGPT and Hyperbolic speech submit 503 carried no accepted-job marker, so the account loop could send the same input again on the next account. That ref was left unchanged: it is the base of this candidate, no path inside it was edited, and it was not merged, published, or pushed.

## Candidate

| Artifact | Base | Head | Tree | SHA-256 (`git diff --binary base..head`) |
| --- | --- | --- | --- | --- |
| `auth/recovery-2689-speech-submit-503-corrected` | D2 `2109e1132783af5337e06e4c676483353ad4ac5e` | `8d937b284ce8e79909588508388fc83370d38b9c` | `9156b0e561098d1b9da907ffb0633b7b07837799` | `ea76d97f0ecb146345201066271fd994b314efe8d70777380fa5529813edc720` |

Incremental patch ID `b669fa2d984770175e67b4f5da94c3038be431e7`. The candidate is exact D2 plus nine picks and nothing else: 21 paths, 2146 insertions, 38 deletions.

### Source-to-pick mapping

Each candidate commit carries the authored patch of exactly one source commit, with the source commit and its stable patch ID recorded in the commit message. Six picks reproduce their source stable patch ID exactly. The two Soniox poll-window picks reproduce their source patch at zero context and with identical changed lines; their context-sensitive stable patch ID differs only because the neighbouring lines of the same report file were changed by the earlier Soniox 503 pick.

| Candidate commit | Source commit | Stable patch ID | Zero-context patch ID | Scope |
| --- | --- | --- | --- | --- |
| `51870844015a28df8d26d1dc653dc4680c558d97` | `f242d376d01fe9ad2b8f838b1189e515b01ad925` | `1198227ff5fc82a7bfeba3869972c06b3345b105` | `6d28ab0b50e9f5424e8632095c0b51f4d99de15f` | Soniox billable submit 503 accepted-job accounting: http, new suite, report |
| `21b17ff1600a63efce1473e07ef8bd8b6ddac90f` | `ae03855e3aa170b013c11e20539c4e997dbc9362` | `0414bd2cc19f8102c11a3baa95bb39c81c62ad44` | `7c0a4775530bd0cbb4cdbaeca042b0790b7752b8` | Soniox 503 suite required evidence path |
| `ea2adb2d2b0e8afa76e854866ea7c7289af01296` | `0b797a33c0b1755733f8dad7646e81c0f89c677d` | `77e356f8247953d0eceb5346fad55e47be0d6bc2` | `52a31722c951426d2fd9b85c49c63a714a0d755e` | NanoGPT speech submit 503 accepted-job accounting: http, new suite, report |
| `168a98e44d1f920a5b395edc13dd578d3a8bde01` | `9f856deebbfa29dc0f555715e9294668c2bdde21` | `e21c0e7e772dca7b7c75e0f0c365ad41a7db2957` | `e72170975c51f6cd642814f2879cbe3868e1c392` | NanoGPT approved assertion migration |
| `e3a06d4bf54c02b68e0f7d3a8afed2d7d7d2e854` | `ead7544161382640409d31f0e5f03314376e5f7f` | `4b6a0e9b749009188402e554b0475e59c3146507` | `c0b7b82e814c499588179f4cb0af6a075e114370` | Hyperbolic speech submit 503 accepted-job accounting: http, new suite, report |
| `b370c96fb143d1b57a6b67252fdc2a5c03c7eb26` | `6a50d301d421926568b98798bb1c962636141db7` | `60848731abd98dc1d499846bf0ab754e83a0eec0` | `619dd8fa3da84a7a4b9d28e6f1455d01ac967f90` | Hyperbolic approved assertion migration |
| `261ca99ae4fa8d812241bbaffd99ffcfd48c0a56` | `1307bb2619f1827373bcbb399fb04c2464369571` | source `4bac9a0d949b4a233a23d19bd05de365825ff84b`, candidate `29b78cfbb9409ff8a9aa352b092a80670d04e445` | `f9fca180aa4de8dc3cd398f2ffb577e7997a7c6e` | Soniox source polling window: stt, new suite, report |
| `bd66e36cddd541b421a1433302f1c1e75d27bfa0` | `d2188bfcc68dbc0cb4d7db583fdfcbe001bb16c2` | source `12357d5af85d317aea9857deeb0118be03317a8b`, candidate `1904f42af5095eb60006626c4b25f54a789202b4` | `fa675d85dfe4c631d6fbdd416d5af91ba67394d5` | Soniox poll window suite required path |
| `8d937b284ce8e79909588508388fc83370d38b9c` | `f7188bc8dd7d683cdacd89ef70344415c71dd1cc` | `e995eb349ee50d595658ff5dcc73c48943b11ec3` | `e995eb349ee50d595658ff5dcc73c48943b11ec3` | Recovered NanoGPT audio-format regression suite, test-only |

All nine resulting blobs are byte-identical to the authored source blobs.

| Path | Candidate blob | Authored source blob |
| --- | --- | --- |
| `open-sse/services/providerParity/native-soniox-tts-stt/http.js` | `e7898a6e69aff15ff5f9b9a2d51df59aeb9f660d` | `f242d376d01` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/http.js` | `df776398969587ab8a1da8c514829090e37ef9c6` | `0b797a33c0b` |
| `open-sse/services/providerParity/native-hyperbolic-tts/http.js` | `fb702cb7a344e0064a925a52b16dfb38682977ad` | `ead75441613` |
| `open-sse/services/providerParity/native-soniox-tts-stt/stt.js` | `f203c38198181783c9586885652bc8887679f09a` | `1307bb2619f` |
| `tests/unit/soniox-503-accounting-2034.test.js` | `6d73aa163b54674895f9f6d1097a36b5452a81be` | `ae03855e3aa` |
| `tests/unit/nanogpt-tts-stt-submit-503-2034.test.js` | `551d043efa413d4715f7bd5f34574c01712852b6` | `0b797a33c0b` |
| `tests/unit/hyperbolic-tts-submit-503-accepted-job-2034.test.js` | `e89b972e1d922692ab2ef45310d108eb22b8d5f9` | `ead75441613` |
| `tests/unit/soniox-stt-poll-window-2034.test.js` | `94150f2e41fc2598fc889ed7464dd096dd89ed35` | `d2188bfcc68` |
| `tests/unit/nanogpt-native-audio-formats.test.js` | `911eaca8ea2c113363a2f1fd5a06fea50197b5aa` | `f7188bc8dd7` |

### Recovered original test blob

D2 carries the NanoGPT pcm and subtitle source but not its regression suite, so the coverage was missing. The suite was restored as a test-only pick of the exact original blob, which is identical in the producer commit `f7188bc8dd7d683cdacd89ef70344415c71dd1cc` and in the frozen `8f4fc37ee77`. No producer code or ancestry was imported and no feature source was changed. The suite retains all 56 cases and their assertions unchanged. The source file mapping and the producer provenance are held outside the repository; the tracked author set is recorded only as `authorSet: opaque`.

### Required test selectors

| Selector | Cases | Source blob |
| --- | --- | --- |
| `tests/unit/soniox-503-accounting-2034.test.js` | 22 | `6d73aa163b54674895f9f6d1097a36b5452a81be` |
| `tests/unit/nanogpt-tts-stt-submit-503-2034.test.js` | 16 | `551d043efa413d4715f7bd5f34574c01712852b6` |
| `tests/unit/hyperbolic-tts-submit-503-accepted-job-2034.test.js` | 14 | `e89b972e1d922692ab2ef45310d108eb22b8d5f9` |
| `tests/unit/soniox-stt-poll-window-2034.test.js` | 26 | `94150f2e41fc2598fc889ed7464dd096dd89ed35` |
| `tests/unit/nanogpt-native-audio-formats.test.js` | 56 | `911eaca8ea2c113363a2f1fd5a06fea50197b5aa` |

### Protected suite blob table

The only edits to existing provider suites are the separately approved five 503 absence-assertion migrations: the Soniox 503 suite moved to its required evidence path, NanoGPT's `describe.each` covers two cases plus its native case, and Hyperbolic's default-transport and native cases. No other assertion, case, or model list in these files changed, and the case totals are unchanged.

| Protected suite | D2 blob | Candidate blob | Cases |
| --- | --- | --- | --- |
| `tests/unit/native-nanogpt-tts-stt.test.js` | `b050182a67d5a98662520c5806e09e9f308ecf84` | `43a8f1b38ef01f4ace35b039ed321b797e4e8688` | 33 |
| `tests/unit/nanogpt-tts-stt-default-transport-replay-2034.test.js` | `77b92a24c20f002c61c41548b083538a112d3491` | `c0dab0f99c44218953103ce76e6179141325e3a8` | 16 |
| `tests/unit/native-hyperbolic-tts.test.js` | `50bc66cfc92ec5d44f66c368ddd8614142c25edd` | `ef2c0582a6a20613bc124168afa36ed97e837265` | 25 |
| `tests/unit/hyperbolic-tts-default-transport-replay-2034.test.js` | `c2af8d9d998668e4bc21ff2e533e4335b5f70bfd` | `82e3ce4c45fbb268ed87a88b988004b5a411fcfb` | 12 |
| `tests/unit/nanogpt-native-audio-formats.test.js` (recovered exact blob) | absent on D2 | `911eaca8ea2c113363a2f1fd5a06fea50197b5aa` | 56 |

### Exclusions

- **Native integration ancestry.** Every source fix is based on an integration merge. Only the authored per-commit patches were picked. No merge, ancestry, or unrelated commit was carried into the candidate.
- **Unrelated feedback and provider model lists.** No commit outside the four source fix lanes and the producer test blob was picked, and no source assertion or provider model list outside the owned corrections was transplanted.
- **Registration.** No provider registration, catalog, map, or shared/public surface was touched. The three adapters stay staged and unregistered.
- **Source config constants.** The Soniox 120 s poll window and 240 s total constants in the source config are unchanged; the poll-window pick edits only the adapter that reads them.
- **Frozen refs.** The frozen D2 ref, the four source fix branches, and the producer branch were not edited, and nothing was published, pushed, or merged.

### Overlap and conflict status

No pick needed a conflict marker and no hunk was re-authored by hand. One owned-correction overlap exists in `internal/docs/port-reports/native-soniox-tts-stt.md`, and both sides are authored patches:

- The Soniox 503 pick `f242d376d01` edits the `submit-unknown` accounting bullet and the `429 and 503` refusal bullet, and states that a billable 503 also carries `acceptedJob`.
- The Soniox poll-window pick `1307bb2619f` edits the `Deadlines` bullet and the `poll-timeout` bullet, and its follow-up `d2188bfcc68` restores those two bullets to their D2 wording because that file sits outside the unit paths and the poll-window report records the superseded lines.

The competing hunks are on disjoint lines, so the three-way merge resolved them mechanically: the final file keeps the 503 accepted-job correction and the poll-window correction's own report carries its two superseded lines. No third-party implementation was introduced.

### Case and import closure

Static path evidence only, not runtime qualification.

The Soniox 503 suite imports `vitest`, `node:fs`, `node:os`, `node:path`, `../../open-sse/utils/proxyFetch.js`, `../../open-sse/config/errorConfig.js`, the Soniox adapter config and index, `../../src/sse/handlers/stt.js`, and `../../src/sse/handlers/tts.js`. The NanoGPT 503 suite imports `vitest` and the NanoGPT adapter modules. The Hyperbolic 503 suite imports `vitest`, `node:fs`, `node:os`, `node:path`, `../utils/requestDetailsCleanup.js`, `./helpers/closeAdapterWithin.js`, the Hyperbolic adapter modules, and `@/lib/db/driver.js`. The Soniox poll-window suite imports `vitest`, the Soniox adapter config, and the Soniox adapter index. The recovered NanoGPT audio-format suite imports `vitest`, `node:fs`, the NanoGPT adapter index, and `../../src/shared/utils/typeChecks.js`.

Every relative and aliased specifier resolves in the candidate tree. The `@/` alias is configured in `tests/vitest.config.js` as `../src/`, so `@/lib/db/driver.js`, `@/lib/db/repos/connectionsRepo.js`, `@/lib/localDb`, `@/shared/constants/providers`, `@/sse/handlers/stt.js`, and `@/sse/handlers/tts.js` all resolve under `src/`, and both test helpers exist. The `open-sse` and `vitest` specifiers resolve through the same alias table and the test package. This is source closure evidence, not an executed test result.

### Record provenance

This record is the only commit on top of the assembly base `7a51011bea783dfabeac180b2931f6bd38562aae` and touches only `internal/docs/port-reports/recovery-2689/speech-submit-503-candidate.md`. The candidate branch above is a separate ref and was not merged, published, or pushed.

The tracked author set is recorded only as `authorSet: opaque`. Private execution identity and family information is excluded. No gate, READY, review, or live acceptance claim is made.
