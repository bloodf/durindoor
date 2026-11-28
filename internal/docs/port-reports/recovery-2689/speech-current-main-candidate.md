# Speech recovery candidate on merged current main

## Candidate identity

- Native report branch: `orq/tp47m5/prepare-speech-current-main-candidate-a1-l2`
- Native launch HEAD (report-only commit parent): `f44f52ca6e27c9424eda349c1695c0e74fc270db`
- Exact required parent branch: `auth/recovery-2689-stt-current-main`
- Exact parent commit: `84e48ffc8527f891d478c82e878f006e9804c205`
- Parent tree: `46698400448bf2372d4f62f24a9087522671e16d`
- Private source branch: `auth/recovery-2689-speech-current-main`
- Private candidate commit: `686dfca52e8ef83eef3594322ae5a263f2e6307e`
- Private candidate tree: `c10d3d7479ce2418e9de77bcdc4d4f1a0062e4fa`
- Candidate parent: `84e48ffc8527f891d478c82e878f006e9804c205`
- Private parent-to-candidate binary diff SHA-256: `ea60c8b0494439e42df4a5d8dc94bf912cc398cf853577b188698060699f0c8c`
- Authored cumulative speech source: `911d99aa72368b5076d57d88b31aaa6aac948e3b..8d937b284ce8e79909588508388fc83370d38b9c`
- Authored speech binary patch SHA-256: `e078e9120dc19dc062a2c16d3b2e2d93ba07b0f8f2d9f5763128bccf4e5f0874`
- Source review: approved for `8d937b2` content and pick fidelity; zero executions.

## Assembly evidence

The required STT branch still resolves to the immutable report head `84e48ffc8527f891d478c82e878f006e9804c205`; its tree and STT route blob match the parent report (`46698400448bf2372d4f62f24a9087522671e16d` and `83f06a237a858e9c34cdd98e2b73d462e7d90686`). The private candidate is based directly on that commit.

All 40 new speech paths from the authored cumulative diff are present. Each candidate blob is identical to the corresponding authored source blob, as listed below. The nine pick deltas, recovered NanoGPT 56-case source blob `911eaca8ea2c113363a2f1fd5a06fea50197b5aa`, five stronger 503 expectations, and Soniox 120-second polling window are retained through byte-identical source blobs. Existing Soniox and Hyperbolic route regression cases remain included.

The only additional private delta is the two requested TTS accepted-job marker hunks from source `2798fdf502a676aa51ce0385e34bc74a1615bf35`: the `ACCEPTED_JOB_HEADER` import and the cloned response with the header set to `1`. The candidate `src/sse/handlers/tts.js` blob is `2833c9f88ab168a819b3c6440786cd0450b40a71`. The Kie `NAMED_FORMAT_PROVIDERS` change and all registration, catalog, and probe changes from that source commit are excluded. No other authored hunk was applied.

| Path | Authored source blob | Private candidate blob |
|---|---|---|
| `internal/docs/port-reports/2034-hyperbolic-tts-submit-503.md` | `70334ca323cd5a8a9036a5627e639e00fe2484bd` | `70334ca323cd5a8a9036a5627e639e00fe2484bd` |
| `internal/docs/port-reports/2034-hyperbolic-tts-transport-replay.md` | `ff982be8eeadb46788f8f7682be3ffe336f2fa06` | `ff982be8eeadb46788f8f7682be3ffe336f2fa06` |
| `internal/docs/port-reports/2034-nanogpt-tts-stt-submit-503.md` | `d023137f20d44fe6b526037675a9a24028f7fa60` | `d023137f20d44fe6b526037675a9a24028f7fa60` |
| `internal/docs/port-reports/2034-nanogpt-tts-stt-transport-replay.md` | `713a329b273fd30b0c5d1d4281b90741be76ce0c` | `713a329b273fd30b0c5d1d4281b90741be76ce0c` |
| `internal/docs/port-reports/2034-soniox-billable-503.md` | `4726dd35e9ee36188637ad887cb34cd2be4d1c9f` | `4726dd35e9ee36188637ad887cb34cd2be4d1c9f` |
| `internal/docs/port-reports/2034-soniox-stt-poll-window.md` | `6a70fcdd7cd71381531e153327569935d4f46be0` | `6a70fcdd7cd71381531e153327569935d4f46be0` |
| `internal/docs/port-reports/2034-soniox-tts-stt-transport-replay.md` | `4ef0836409d78da66438c237cd37a7afaa1eccd5` | `4ef0836409d78da66438c237cd37a7afaa1eccd5` |
| `internal/docs/port-reports/native-hyperbolic-tts.md` | `70075a68f7bc6dd552bc55e3f589a29e0da7fa42` | `70075a68f7bc6dd552bc55e3f589a29e0da7fa42` |
| `internal/docs/port-reports/native-nanogpt-tts-stt.md` | `56e03873f70ede43dac7127e61bf0c1cb5d1ffe5` | `56e03873f70ede43dac7127e61bf0c1cb5d1ffe5` |
| `internal/docs/port-reports/native-soniox-tts-stt.md` | `f5212f5e335174c2c379f1121ede1a27da6bf94a` | `f5212f5e335174c2c379f1121ede1a27da6bf94a` |
| `open-sse/services/providerParity/native-hyperbolic-tts/config.js` | `7bff45faa372734b5759eda7c37ab2b6d20f5d79` | `7bff45faa372734b5759eda7c37ab2b6d20f5d79` |
| `open-sse/services/providerParity/native-hyperbolic-tts/http.js` | `fb702cb7a344e0064a925a52b16dfb38682977ad` | `fb702cb7a344e0064a925a52b16dfb38682977ad` |
| `open-sse/services/providerParity/native-hyperbolic-tts/index.js` | `f92a63c8ed230be0bf0e9ad4ac464c9e1b3c632c` | `f92a63c8ed230be0bf0e9ad4ac464c9e1b3c632c` |
| `open-sse/services/providerParity/native-hyperbolic-tts/registration.json` | `87f53bea2a95557e233c801f7fb849acd15bd066` | `87f53bea2a95557e233c801f7fb849acd15bd066` |
| `open-sse/services/providerParity/native-hyperbolic-tts/tts.js` | `f68e2dfcb793ba65093a8868f9316fda01ca0073` | `f68e2dfcb793ba65093a8868f9316fda01ca0073` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/config.js` | `2a63aabb03c8c916cb18a8977d765e32792a4872` | `2a63aabb03c8c916cb18a8977d765e32792a4872` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/http.js` | `df776398969587ab8a1da8c514829090e37ef9c6` | `df776398969587ab8a1da8c514829090e37ef9c6` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/index.js` | `aa7e8299f5c893622bb7bcd61976a5f0527d8ba2` | `aa7e8299f5c893622bb7bcd61976a5f0527d8ba2` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/pcm.js` | `943418f0908b32e811f5520e5a15841f3bec2a94` | `943418f0908b32e811f5520e5a15841f3bec2a94` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/registration.json` | `ec2ae4929e930e26f128ef843e94e5519af20fd2` | `ec2ae4929e930e26f128ef843e94e5519af20fd2` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/stt.js` | `8a62b2ab6091fdcd24027adee9a7dd96a589d256` | `8a62b2ab6091fdcd24027adee9a7dd96a589d256` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/subtitles.js` | `1a60b3d5518374c26b69758defea94006f8ae05a` | `1a60b3d5518374c26b69758defea94006f8ae05a` |
| `open-sse/services/providerParity/native-nanogpt-tts-stt/tts.js` | `d0cddcfebb63c0f5053fe94b5fadd44329fe3985` | `d0cddcfebb63c0f5053fe94b5fadd44329fe3985` |
| `open-sse/services/providerParity/native-soniox-tts-stt/config.js` | `03618ba8f715ee2766b157489f22fc484092641e` | `03618ba8f715ee2766b157489f22fc484092641e` |
| `open-sse/services/providerParity/native-soniox-tts-stt/http.js` | `e7898a6e69aff15ff5f9b9a2d51df59aeb9f660d` | `e7898a6e69aff15ff5f9b9a2d51df59aeb9f660d` |
| `open-sse/services/providerParity/native-soniox-tts-stt/index.js` | `1a7b16b7eb1f905262256f05ac5d3fa6310b4629` | `1a7b16b7eb1f905262256f05ac5d3fa6310b4629` |
| `open-sse/services/providerParity/native-soniox-tts-stt/registration.json` | `72d21ba9d23fec26c56efa9a68cbee59ef263b1c` | `72d21ba9d23fec26c56efa9a68cbee59ef263b1c` |
| `open-sse/services/providerParity/native-soniox-tts-stt/stt.js` | `f203c38198181783c9586885652bc8887679f09a` | `f203c38198181783c9586885652bc8887679f09a` |
| `open-sse/services/providerParity/native-soniox-tts-stt/tts.js` | `f1a3a4d80d8db0d3351e15a9b6b5916bd754135e` | `f1a3a4d80d8db0d3351e15a9b6b5916bd754135e` |
| `tests/unit/hyperbolic-tts-default-transport-replay-2034.test.js` | `82e3ce4c45fbb268ed87a88b988004b5a411fcfb` | `82e3ce4c45fbb268ed87a88b988004b5a411fcfb` |
| `tests/unit/hyperbolic-tts-submit-503-accepted-job-2034.test.js` | `e89b972e1d922692ab2ef45310d108eb22b8d5f9` | `e89b972e1d922692ab2ef45310d108eb22b8d5f9` |
| `tests/unit/nanogpt-native-audio-formats.test.js` | `911eaca8ea2c113363a2f1fd5a06fea50197b5aa` | `911eaca8ea2c113363a2f1fd5a06fea50197b5aa` |
| `tests/unit/nanogpt-tts-stt-default-transport-replay-2034.test.js` | `c0dab0f99c44218953103ce76e6179141325e3a8` | `c0dab0f99c44218953103ce76e6179141325e3a8` |
| `tests/unit/nanogpt-tts-stt-submit-503-2034.test.js` | `551d043efa413d4715f7bd5f34574c01712852b6` | `551d043efa413d4715f7bd5f34574c01712852b6` |
| `tests/unit/native-hyperbolic-tts.test.js` | `ef2c0582a6a20613bc124168afa36ed97e837265` | `ef2c0582a6a20613bc124168afa36ed97e837265` |
| `tests/unit/native-nanogpt-tts-stt.test.js` | `43a8f1b38ef01f4ace35b039ed321b797e4e8688` | `43a8f1b38ef01f4ace35b039ed321b797e4e8688` |
| `tests/unit/native-soniox-tts-stt.test.js` | `ab9707d2d677e50e1134f3af108ad3c1f49c6470` | `ab9707d2d677e50e1134f3af108ad3c1f49c6470` |
| `tests/unit/soniox-503-accounting-2034.test.js` | `6d73aa163b54674895f9f6d1097a36b5452a81be` | `6d73aa163b54674895f9f6d1097a36b5452a81be` |
| `tests/unit/soniox-stt-poll-window-2034.test.js` | `94150f2e41fc2598fc889ed7464dd096dd89ed35` | `94150f2e41fc2598fc889ed7464dd096dd89ed35` |
| `tests/unit/soniox-tts-stt-default-transport-replay-2034.test.js` | `1740f94cf6515d7a8796ddb9fc5a135639d89b94` | `1740f94cf6515d7a8796ddb9fc5a135639d89b94` |

## Qualification and gates

**NOT READY — source assembly only.** No tests, installs, imports, overlays, cache work, network access, GitHub actions, push, merge, or production actions were performed. The source review recorded zero executions. Reduced gate, independent final artifact review, and runtime JSON remain pending.

Static inspection found the main TTS return lacked the accepted-job marker; no D3 runtime reproduction is claimed. The private supplemental `.orq/orders/speech-case-count-correction.json` was not present in this checkout, so this report deliberately publishes no expanded static case totals and no runtime counts. Do not infer execution counts from test declarations. A later run must use its actual JSON artifact for any runtime counts.

No original suite paths were removed, and no whole-native ancestry was imported. This report is the only deliverable change on the native launch branch; product source exists only on the separate local private candidate branch.
