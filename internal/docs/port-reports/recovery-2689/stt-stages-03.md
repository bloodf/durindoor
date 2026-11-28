# #2689 STT stages 03: private candidate assembly

Status: mechanical source-only assembly. The candidate is **NOT READY** for a PR, push, merge, or watch. Package gates and a fresh outside-family review remain separate parent work. No dependency installation or test execution was performed here.

## Prerequisite A

A was read from the completed `prepare-media-data-isolation-and-tts-stack` handoff and verified before assembly:

- Branch: `auth/2034-media-test-data-isolation`
- Base / captured `origin/main`: `795f37e414a149fae28531bc486e1918eda96320`
- HEAD: `0ada8bccba30a5e0211ce7b9c08afb09863abe71`
- Tree: `2a160f786f69cb223ee1a48bfb8cd2c08b0e0db3`
- Binary diff SHA-256 (base..A): `2964aa5f120385d197d2de3dcd4860d4d52bb41b06a073118368404ed3cc2228`
- A contains only the two setup hunks in `tests/unit/provider-media-registration-1127.test.js` and `tests/unit/register-native-01.test.js`. Their combined binary diff hash matches the handoff. The source `991f14a90adbb97b16df9a965d0f89514b29b0bf` has four changed paths; only the two specified test-file hunks were assembled. The handoff records 67 added/removed lines matching those source hunks byte-for-byte.
- The recorded main commit is an ancestor of A. A remains a separate prerequisite artifact; it is not assumed qualified or merged.

## Candidate

- Branch: `auth/recovery-2689-stt-stages-03`
- Exact base: A, `0ada8bccba30a5e0211ce7b9c08afb09863abe71`
- HEAD: `161a9ba83e0831a9e995649c8c229c7952bc7a7e`
- Tree: `a5664da9744136089a401fd6b9f67b636f86ff51`
- Binary diff SHA-256 (A..HEAD): `8f92cb96dae50e30853c22c0fc174884cb76548928365f4ffc6b7a943b158069`
- Exactly 27 paths differ from A. They are the three owned five-file adapter modules, their three original tests and three source reports, plus the three exact transport patches (three replay reports, three replay tests, and changed adapter send files). No registry, public import, generated index, or integration ancestry was added.

### Pick mapping and source fidelity

Stable patch IDs match the exact supplied source commits for all six picks. Each path changed by a source commit has the same resulting blob in the candidate as in that source commit. This verifies the per-file patch lines without editing the source.

| Order | Source commit | Candidate commit | Stable patch ID |
| --- | --- | --- | --- |
| Mistral stage | `79031b556833730d5bcb2ae0f40a628624434aea` | `49cefcd6de9c09d5613ec480fa255c91c2761247` | `0c68c71b9a47868b3987bdc881ab146f673e518f` |
| Mistral transport correction | `26c0c13a906969607f4ce200828d5035d6e98078` | `3ab020b740609480dc407847bde86834669ed743` | `31b836cfdb08483c7806b07e9f19c32a8eb68f3f` |
| Gladia stage | `4d50305dbceb612e5ad130a32b572a01f6572c33` | `b42812cac7f19292412055bc8c09c915bfbc0366` | `c6c31fd39431cce2f13890ef8a5ed863f1ddde78` |
| Gladia transport correction | `81cda84059b861fd0ef8ea2f42c2a436d8a93b66` | `55be8f3059e4ea623e34992764de423f0ba49d00` | `02ea1f020a74d66278d055cf5eda4d789ea527be` |
| Rev AI stage | `c11f9cd7157b791ca5691749b556120a50f40a56` | `687cd760803c6651e2be05c39919967036990a94` | `02957fa0a72d66894b38729d9c60de3d4984c94e` |
| Rev AI transport correction | `4cb7cc093e6724f1fe62227e6fd522d90c0f1302` | `161a9ba83e0831a9e995649c8c229c7952bc7a7e` | `664b8fae0ad52061b97505f22285bc649e78f2e4` |

The transport-correction source heads and source patch IDs are the exact supplied fix commits and stable patch IDs listed above. The candidate blobs match those source commits on every changed file:

- Mistral: `internal/docs/port-reports/2034-mistral-stt-transport-replay.md` (`f9e652bdf9cb6981f6471b60319179abaf143039`), adapter `http.js` (`eeb583b07e3cf460d5b452ef13b27dec7d30136f`), replay test (`11ca022cd8f3af342fc388283d7f8cab83feb973`).
- Gladia: replay report (`46a84d93fd068ec9268ca0bd97e30f8a6f4a7005`), adapter `http.js` (`b5c94e57676bf8cd34c1822c8c381d5b611de8b7`) and `stt.js` (`3b7b619f488d4cf5616ba579eec41caf70892d90`), replay test (`960c87bb6fa9c938bda9f973d9e8370a7907f778`).
- Rev AI: replay report (`37c3ef70a66bd9b39a642c8066400935603a2d8f`), adapter `http.js` (`0e45e60c9c4ad4a7de7315db19e9808511988d67`), replay test (`148150a34ead410b8f3d034dea01cc50e74158a6`).

The Mistral and Rev AI original stage report/module/test blobs match frozen reference `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`. Gladia’s five module files and original test also match. Its assigned `native-gladia-stt.md` report is the one exception: the supplied original stage adds a dated recovery-preparation section (82 lines) after the frozen report ending at line 90. The section records frozen blob IDs, closure gaps and unexecuted limits; the exact source blob `c3ac9d53cd81b7f0c1cb62e0d70139733f420d4d` was preserved unchanged. No source code or test assertion differs from its frozen blob.

The adapter corrections preserve each documented contract: the billable default send cannot replay after an uncertain proxy failure; free uploads and status/result GET fallback remain unchanged; injected transports retain their init contract; accepted/unknown-cost accounting and no-success-usage handling remain as in the supplied sources. No correction was authored in this assembly.

### Scope and static closure

The candidate’s complete path list is preserved in private evidence. It contains:

- `internal/docs/port-reports/2034-{mistral,gladia,revai}-stt-transport-replay.md`
- `internal/docs/port-reports/native-{mistral,gladia,revai}-stt.md`
- `open-sse/services/providerParity/native-{mistral,gladia,revai}-stt/{config.js,http.js,index.js,registration.json,stt.js}`
- `tests/unit/{native-mistral-stt.test.js,native-gladia-stt.test.js,native-revai-stt.test.js,mistral-stt-default-transport-replay-2034.test.js,gladia-stt-default-transport-replay-2034.test.js,revai-stt-default-transport-replay-2034.test.js}`

A static traversal from all three adapter entries and six focused tests resolved 736 local files against A plus the candidate, with zero missing relative, alias, or literal dynamic imports. This is an import-target check only; it is not runtime qualification.

## Provenance and execution limits

Source attribution and MIT notices remain in the supplied source files and reports. Commit wrapping is metadata-only; the six candidate commits identify their mapped source commit, and fix commits also record their stable source patch ID. Tracked source provenance remains `authorSet: unresolved` (opaque); no execution identity, model/family identity, or human-authorship claim is recorded. No model or AI identity, robot attribution, or `Co-Authored-By` trailer was added.

The source fix reports contain their own focused mocked-transport gate evidence; it was not re-executed on this assembly. No installs, tests, package gates, review, build, lint, live provider calls, or broader suites ran here. Tests remain unexecuted for this candidate.

Private candidate evidence is retained under `~/checkpoint-evidence/ownrun/recovery-2689-stt-stages-03/`: the binary patch, path list, base/head/tree and checksum manifest. Source-execution provenance remains only in the designated private provenance index.
