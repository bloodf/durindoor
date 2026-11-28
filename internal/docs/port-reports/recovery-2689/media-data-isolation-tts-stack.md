# #2034 media fixture isolation and TTS stack preparation

## Scope and disposition

This report records mechanical preparation only. Candidate A contains the two requested test-storage isolation hunks. Candidate B is A followed by the six original TTS commits in their original order. Neither candidate has run package gates or independent reviews. Do not treat either as ready, and do not retry the previously red TTS evidence against the old head.

The native worktree remained on `orq/tp47m5/prepare-media-data-isolation-and-tts-stack-a1`. Its captured HEAD before this report was `1abcbfa96435169cc837acd5750318cc8307d95b`; the native commit below contains only this report.

## Captured base and fixture-isolation source

- Captured `origin/main`: `795f37e414a149fae28531bc486e1918eda96320` (the expected full SHA).
- Isolation source: `991f14a90adbb97b16df9a965d0f89514b29b0bf`; its parent is `80e6ea8f7d9978dc62e3067ff25996ef21871770`.
- The source commit changes four paths. Assembly extracted only its per-file patch for `tests/unit/provider-media-registration-1127.test.js` and `tests/unit/register-native-01.test.js`; the other two source paths were not introduced.
- The candidate per-file added and removed lines were compared byte-for-byte with the source patch: 67 lines matched. Original test cases, assertions, deadlines, mock responses and model IDs were not edited. Only those two test paths differ from captured main in A.

## Candidate A

- Branch: `auth/2034-media-test-data-isolation`
- Base: `795f37e414a149fae28531bc486e1918eda96320`
- HEAD: `0ada8bccba30a5e0211ce7b9c08afb09863abe71`
- Tree: `2a160f786f69cb223ee1a48bfb8cd2c08b0e0db3`
- Binary diff SHA256 (base..HEAD): `2964aa5f120385d197d2de3dcd4860d4d52bb41b06a073118368404ed3cc2228`
- Paths: `tests/unit/provider-media-registration-1127.test.js`; `tests/unit/register-native-01.test.js`.
- Commit subject: `test(providers): isolate media registration fixture databases`.
- The commit records `Refs #2034 #2689` and source `991f14a90adbb97b16df9a965d0f89514b29b0bf`.

The source fix addresses the known fixture leak: `src/lib/db/paths.js` prefers inherited `process.env.DATA_DIR` over the mocked `@/lib/dataDir.js`, allowing workers to share a SQLite file. The source hunks establish file-private temporary storage before application imports and restore/clean only their owned state. This report does not claim the test gate passed.

## Candidate B

- Branch: `auth/recovery-2689-tts-stages-02-isolated`, created from A.
- A base: `0ada8bccba30a5e0211ce7b9c08afb09863abe71`.
- HEAD: `3d37942f6c118bffd62105ee17839d02655f88c3`.
- Tree: `b6b42a6109951b42253ac058e2a9bcab8d4f7895`.
- Binary diff SHA256 (A..B): `d4dd50476ffa4f0f330746053fb69568bec9bd069f7f7cc91145b056fa4afd70`.
- Binary diff SHA256 (captured main..B): `b9411bf77e2673a7a65f50c3f00beaea3ad2c815b6c7028cc9db9ca17522ad6b`.
- B adds exactly 29 paths above A. All 29 path blobs are identical to the original `228c9e2741ed7ec33161fe56cc2cb1c9b0acc376` tree. The complete main..B diff consists of those 29 paths plus A's two test paths.

Original-to-candidate commit mapping; stable patch IDs match for every row:

| Original commit | Candidate commit | Stable patch ID |
| --- | --- | --- |
| `ed5538fdc5036715076b048f6d0687c357815ea3` | `2add0ddb1915fcd83e64bda6ab9d42ccfcb1fdea` | `0c5117e2171876c403aacbe3e6a88a5c0e60311e` |
| `1337445d854014b6b5954dc27ebed7acc6a192d0` | `0248f12e1e029fab40dc5681bc7be3c85ad9a1a9` | `0e8138bf956528e96df068aea1599f7130fee9e9` |
| `4c61be55f7e5024b7a65892da05a892881485e72` | `d9d20d0e7aaf79838b8e1cf66ed14e2b2f0aa9b2` | `8756b1ba300bb17d5cc529d60c2256b700ab2000` |
| `2d9d75052f39ce596479e1b5997163a5610bbbc6` | `bb63df483f5a2e08dd70b4d6898e0018ebaee07e` | `7495bc4a9148e5ce6eacefaf06ceb0c3b89aab56` |
| `c244afe02d2223482b77e694a42f2da2829e9060` | `8741fffe85818c8f6235fc405e320b9f25ddbd90` | `d6eb0ae7ea230f7e9f6be022bab5d3028dfe961d` |
| `228c9e2741ed7ec33161fe56cc2cb1c9b0acc376` | `3d37942f6c118bffd62105ee17839d02655f88c3` | `f5e0ee3e6870b2c498f153a1e132a8163f5ae288` |

Source provenance recorded from the task context: the isolation source is attributed to Anthropic; the original TTS stack spans OpenAI and Anthropic; all three transport-replay fixes are attributed to Anthropic. Author identities are omitted and represented only as an opaque source-author set. These are source-attribution notes, not claims about model agency or human functional authorship. The local mechanical assembly commit uses an opaque assembly identity.

A duplicate cherry-pick was inadvertently started after the six source commits had already completed. That extra operation produced an add/add conflict in `open-sse/services/providerParity/native-huggingface-tts/http.js`; it was aborted without resolving or editing the hunk. The duplicate conflict showed the existing default transport wrapper versus the staged `proxyAwareFetch` default at `boundedSend`. B remains the clean six-commit mapping above; no conflict resolution or test rewrite is part of B.

The exact conflict excerpts from that aborted duplicate operation were:

```diff
<<<<<<< HEAD
// The default transport. A POST whose outcome is unknown after a proxy failure
// must never be resent directly, so the replayable JSON body is not replayed.
// An injected fetchImpl receives the init unchanged.
const defaultFetch = (url, init, proxyOptions) => proxyAwareFetch(url, { ...init, noTransportReplay: true }, proxyOptions);
=======
>>>>>>> 1337445d854 (port(omniroute): stage native HuggingFace TTS recovery)
```

```diff
<<<<<<< HEAD
export async function boundedSend(url, init, { fetchImpl = defaultFetch, credentials, signal, timeoutMs }) {
=======
export async function boundedSend(url, init, { fetchImpl = proxyAwareFetch, credentials, signal, timeoutMs }) {
>>>>>>> 1337445d854 (port(omniroute): stage native HuggingFace TTS recovery)
```

## Static inspection and outstanding gates

A static local-import closure walk from the 20 changed JavaScript entrypoints resolved 526 JavaScript/JSON modules. This only checks local import targets; it is not a build or runtime test. No dependencies were installed and no test, lint, typecheck, build, browser, e2e, Docker or live-provider command was run during mechanical assembly.

The earlier `228c9e` evidence remains red: `provider-media-registration-1127` refused chat with 500 rather than 400 and `register-native-01` returned 500 rather than 200; both logs reported `SqliteError: database is locked`. Those observations belong to the old head and were not retried here.

Required next work belongs to the parent gate/review process: run the exact four package gates separately for A and B, then obtain independent outside-family reviews for both exact heads. Do not reduce worker counts, skip tests, or infer green status from static checks. No readiness, PR, push, merge or watch status is asserted by this report.

