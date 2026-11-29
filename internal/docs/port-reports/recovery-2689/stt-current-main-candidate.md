# STT recovery candidate on merged current main

## Candidate identity

- Exact base: `6b7b42834da133ae28d01e1eb3f521cbacd42b58`
- Candidate branch: `auth/recovery-2689-stt-current-main` (local only)
- Candidate commit: `84e48ffc8527f891d478c82e878f006e9804c205`
- Candidate tree: `46698400448bf2372d4f62f24a9087522671e16d`
- Frozen source: `98d55e2e003c450cc60f0cabd68e91ea21456349`, parent `6706590fadf303ad6d82fc201409fb237d43ecf9`
- Source comparison base: `911d99aa72368b5076d57d88b31aaa6aac948e3b`
- Candidate full binary diff SHA-256: `8d4ac414d9cbb37c499c4b51f69109c28d4e473fe311daad425c41718249cb4d`
- Changed paths: exactly 32: 31 additions and `src/sse/handlers/stt.js` modified.
- Commit subject: `port(upstream): #2034 - recover STT adapter fixes`

The patch was applied cleanly with three-way applicability checking. No conflict markers or manual conflict resolutions were needed. The 32-path binary diff hash equals the frozen `911d99..98d55e` authored diff. All 31 added candidate blobs are byte-identical to the corresponding frozen-source blobs. The handler uses the one authored hunk: import `ACCEPTED_JOB_HEADER`, then mark the single-model response as an accepted job while preserving its body, status, status text, and existing headers. On the requested base the route blob is `b839549da863bc6c8d42622e8f8511e8a1cea06d`; on the candidate it is `83f06a237a858e9c34cdd98e2b73d462e7d90686`.

## Per-path source identity

The source blob and candidate blob columns are git object IDs. Matching IDs establish byte identity.

| Path | Frozen source blob | Candidate blob |
|---|---|---|
| `internal/docs/port-reports/2034-gladia-stt-submit-503.md` | `0666a983befc8349acfc47f3883b7b77fcd5a361` | `0666a983befc8349acfc47f3883b7b77fcd5a361` |
| `internal/docs/port-reports/2034-gladia-stt-transport-replay.md` | `46a84d93fd068ec9268ca0bd97e30f8a6f4a7005` | `46a84d93fd068ec9268ca0bd97e30f8a6f4a7005` |
| `internal/docs/port-reports/2034-mistral-stt-transport-replay.md` | `f9e652bdf9cb6981f6471b60319179abaf143039` | `f9e652bdf9cb6981f6471b60319179abaf143039` |
| `internal/docs/port-reports/2034-revai-stt-submit-503.md` | `e74e6ea7412fab8595f001e214433a2c5939d37c` | `e74e6ea7412fab8595f001e214433a2c5939d37c` |
| `internal/docs/port-reports/2034-revai-stt-transport-replay.md` | `37c3ef70a66bd9b39a642c8066400935603a2d8f` | `37c3ef70a66bd9b39a642c8066400935603a2d8f` |
| `internal/docs/port-reports/native-gladia-stt.md` | `2ae37cda9b776621a4b7271020f7ce1cb92c2a78` | `2ae37cda9b776621a4b7271020f7ce1cb92c2a78` |
| `internal/docs/port-reports/native-mistral-stt.md` | `361e4aaaf14f4effecea6a38bfac7fcb6ffb3569` | `361e4aaaf14f4effecea6a38bfac7fcb6ffb3569` |
| `internal/docs/port-reports/native-revai-stt.md` | `a93f43256385a4e7bac3a025f16e3e424b6e02b8` | `a93f43256385a4e7bac3a025f16e3e424b6e02b8` |
| `open-sse/services/providerParity/native-gladia-stt/config.js` | `31bf3b408fcbea88d337c32fcaaf586def8470e4` | `31bf3b408fcbea88d337c32fcaaf586def8470e4` |
| `open-sse/services/providerParity/native-gladia-stt/http.js` | `3c7c6313e886c6d9f6831e5eb984716c79e8c8a6` | `3c7c6313e886c6d9f6831e5eb984716c79e8c8a6` |
| `open-sse/services/providerParity/native-gladia-stt/index.js` | `f02f4a2597a65f16c06929770bdac6a0a1cbdb31` | `f02f4a2597a65f16c06929770bdac6a0a1cbdb31` |
| `open-sse/services/providerParity/native-gladia-stt/registration.json` | `0aa1b1930d88856b8fabdf81a11da45784e8c4ba` | `0aa1b1930d88856b8fabdf81a11da45784e8c4ba` |
| `open-sse/services/providerParity/native-gladia-stt/stt.js` | `3b7b619f488d4cf5616ba579eec41caf70892d90` | `3b7b619f488d4cf5616ba579eec41caf70892d90` |
| `open-sse/services/providerParity/native-mistral-stt/config.js` | `80197b626fa1282dfad8e2010bb2eba425503567` | `80197b626fa1282dfad8e2010bb2eba425503567` |
| `open-sse/services/providerParity/native-mistral-stt/http.js` | `eeb583b07e3cf460d5b452ef13b27dec7d30136f` | `eeb583b07e3cf460d5b452ef13b27dec7d30136f` |
| `open-sse/services/providerParity/native-mistral-stt/index.js` | `f7e472f32845093b2a5a4f18ee6cc20a0e9d0762` | `f7e472f32845093b2a5a4f18ee6cc20a0e9d0762` |
| `open-sse/services/providerParity/native-mistral-stt/registration.json` | `721ed3049679ac793ce349b9125b1ac0e5bc6382` | `721ed3049679ac793ce349b9125b1ac0e5bc6382` |
| `open-sse/services/providerParity/native-mistral-stt/stt.js` | `dcf8620531c6a99d9b593680bbfd8acdc64c30e0` | `dcf8620531c6a99d9b593680bbfd8acdc64c30e0` |
| `open-sse/services/providerParity/native-revai-stt/config.js` | `e8c1db8da901d9626d7d161951ea7b012baddd02` | `e8c1db8da901d9626d7d161951ea7b012baddd02` |
| `open-sse/services/providerParity/native-revai-stt/http.js` | `201426d3567286bfbe81eddfcc30ba12a56f216a` | `201426d3567286bfbe81eddfcc30ba12a56f216a` |
| `open-sse/services/providerParity/native-revai-stt/index.js` | `e85281068c0ce25c5db9fcb2478b4934f25118c4` | `e85281068c0ce25c5db9fcb2478b4934f25118c4` |
| `open-sse/services/providerParity/native-revai-stt/registration.json` | `a4c2430ed877a0091b2d4348cacf00740956d26f` | `a4c2430ed877a0091b2d4348cacf00740956d26f` |
| `open-sse/services/providerParity/native-revai-stt/stt.js` | `8699996977189117672c9fe754fa9562e414fe7b` | `8699996977189117672c9fe754fa9562e414fe7b` |
| `src/sse/handlers/stt.js` | `83f06a237a858e9c34cdd98e2b73d462e7d90686` | `83f06a237a858e9c34cdd98e2b73d462e7d90686` |
| `tests/unit/gladia-stt-default-transport-replay-2034.test.js` | `960c87bb6fa9c938bda9f973d9e8370a7907f778` | `960c87bb6fa9c938bda9f973d9e8370a7907f778` |
| `tests/unit/gladia-stt-submit-503-2034.test.js` | `67a8e1668b9655278c2ab51ec1eca5bc04a4bd27` | `67a8e1668b9655278c2ab51ec1eca5bc04a4bd27` |
| `tests/unit/mistral-stt-default-transport-replay-2034.test.js` | `11ca022cd8f3af342fc388283d7f8cab83feb973` | `11ca022cd8f3af342fc388283d7f8cab83feb973` |
| `tests/unit/native-gladia-stt.test.js` | `ab03ba62fda139a852355b5d057368135263ae96` | `ab03ba62fda139a852355b5d057368135263ae96` |
| `tests/unit/native-mistral-stt.test.js` | `b90d726b3a793f89e2f0bc8dd5e6d5e5335eb8f5` | `b90d726b3a793f89e2f0bc8dd5e6d5e5335eb8f5` |
| `tests/unit/native-revai-stt.test.js` | `6a8145ebe8ba2096eb58368a9c2c361ef63f4cb8` | `6a8145ebe8ba2096eb58368a9c2c361ef63f4cb8` |
| `tests/unit/revai-stt-default-transport-replay-2034.test.js` | `148150a34ead410b8f3d034dea01cc50e74158a6` | `148150a34ead410b8f3d034dea01cc50e74158a6` |
| `tests/unit/revai-stt-submit-503-2034.test.js` | `4e48d4382e8565d4abbab39d68325eaf8d3b822c` | `4e48d4382e8565d4abbab39d68325eaf8d3b822c` |

## Closure and scope

- The candidate adds only the 31 paths in the table and the STT accepted-job header hunk. It does not import old public ancestry or additional report-only material beyond files in the frozen authored patch.
- Existing exact-base helper prerequisites remain supplied by `6b7b428`; this patch does not add or modify shared fixtures or helper files. The eight tests keep their original imports and local mock/fixture setup. The new adapter tests import only the staged adapter modules plus already-existing registry, STT core, proxy-fetch, credential-proxy, and shared type-check helpers. The default-transport replay tests exercise the existing `proxyFetch` test hooks with mocked physical transport. No translator registration hook is needed.
- `registration.json` files are staged metadata under the provider-parity directories. No provider registry/catalog index, probe, production import, or public provider advertisement was changed.
- The existing test assertions are retained byte-for-byte from the frozen source. No assertion relaxation, test removal, or baseline update was made.

## Review and qualification

The source-only candidate at `6706590fadf303ad6d82fc201409fb237d43ecf9` was reviewed as approving the adapter fixes. Its focused run recorded 219 collected, 214 passing, and 5 failing because the STT accepted-job response header was missing. This candidate recovers that authored prerequisite. Those prior counts are historical evidence only and do not qualify this new head.

Independent final artifact review and the exact reduced gate remain pending for candidate `84e48ffc8527f891d478c82e878f006e9804c205`. No tests, installs, product imports, overlays, cache work, network access, GitHub actions, push, merge, or production actions were performed for this recovery. Final execution JSON must be used for any future case totals; do not infer totals by counting `it` declarations.
