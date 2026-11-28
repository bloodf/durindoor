# Compare published Vertex embedding source with local scope (#20103)

Status: **read-only comparison.** No product, test, CI, registry, auth-registration or probe change. No port, no install, no network probe. The embedding gaps recorded in [omni-20103-vertex-embeddings-scope.md](omni-20103-vertex-embeddings-scope.md) remain open. This report adds only what that report does not cover: the source-identity check for the published head, the region-versus-location resolution, and one host-mapping difference that a port must decide on.

Speech, audio and video are not embeddings. The staged native Vertex TTS/STT and music/video adapters are out of this comparison. See [native-vertex-tts-stt.md](native-vertex-tts-stt.md).

## Read before work

Existing dispositions read first, so unchanged work is not repeated:

- [omni-20103-vertex-embeddings-scope.md](omni-20103-vertex-embeddings-scope.md): verified gaps 1 to 5, the four unresolved decisions (mint ordering, location field, client error ordering, mint cancellation), the usage decision, and the proposed offline fixtures. All still stand. This report does not re-derive them.
- [1072-1073-post-2690-dispositions.md](1072-1073-post-2690-dispositions.md): integration reference recorded there. Not re-derived here.
- [native-vertex-tts-stt.md](native-vertex-tts-stt.md) and [parity-catalog-vertex-21432.md](parity-catalog-vertex-21432.md): speech and catalog context. Not embedding completion.

## Identity of the compared objects

| Name in brief | Resolved here | Result |
| --- | --- | --- |
| Requested source `3a17f7e908308a217887a7617c2c793b95ea83c0` | Commit present in the local object store. Merge commit "Merge remote-tracking branch 'origin/release/v3.8.55' into HEAD". Parents `f86e7cab9978aacc4f33005534a43b5509798c8f` and `c71f0065a7efe9230ec23b96a12253b050c4d7ad`. | **Resolved.** Compared by `git show <sha>:<path>`. |
| Published auth head `8f4fc37ee778aeb99f59e450de5ff932e95dae1b` | `git cat-file -t` returns `fatal: remote error: upload-pack: not our ref`. Not in this clone. | **Unresolved. Not compared.** Nothing below is a claim about its contents. |
| Existing staging `6ffbc92fd928deecf3b352709f167a9034c66de3` | Commit present locally. Subject `fix(parity): satisfy anti-slop rules in staged Vertex audio adapters`. It is **not** an ancestor of the current HEAD. | **Resolved.** Speech and audio staging. Not embedding completion. |
| Existing registration `014c33` | `git cat-file -t 014c33` returns `Not a valid object name`. The full registration identifier named in [omni-20103-vertex-embeddings-scope.md](omni-20103-vertex-embeddings-scope.md) (`014c33b57a3a4a87119bb9038af420d1d00761c6d8`) is also not a local object. | **Unresolved identity.** Not inspected. |
| Local HEAD | `e69356476969acd969e167979ca903c82e9bfdde` on `orq/tp5znk/compare-published-vertex-embedding-20103-a1`. Tracked tree clean. Untracked `.omc/` directories only. | Local side of the comparison. |

Flag to Auth: the published head `8f4fc37` and the registration `014c33…` are not reachable from this clone. Auth must make the object reachable from a ref this clone can fetch, or state the commit that the published claim names. Until then, no published-versus-source claim is made for this slice.

## Embedding paths: source versus local

Source paths are read from `3a17f7e` (`git show`). Local paths are read from the working tree at HEAD.

| Path | Source at `3a17f7e` | Local HEAD | Result |
| --- | --- | --- | --- |
| Route dispatch | `open-sse/handlers/embeddings.ts` has a `vertex-predict` plan and a `vertexServiceAccount` slot. | `open-sse/handlers/embeddingsCore.js` looks up `getEmbeddingAdapter(provider)`. `EMBEDDING_ADAPTERS` has no `vertex` key. Returns 400 `does not support embeddings`. | Gap 1 in the scope report. Unchanged. |
| Catalog | `open-sse/config/embeddingRegistry.ts` has a `vertex` entry with three models. | No Vertex embedding catalog. `open-sse/providers/registry/vertex.js` `serviceKinds` has no embedding kind. | Gap 2. Unchanged. |
| Predict URL | `resolveVertexEmbeddingUrl(model, project, region)` in `open-sse/handlers/vertexEmbeddings.ts`. Default location `us-central1`. | None. Chat URLs come from `vertexLocationBase` in `open-sse/executors/vertex.js`. | Gap 3. Unchanged. |
| Body and fan-out | `instances` with `RETRIEVAL_QUERY`. `parameters.outputDimensionality` only for a positive integer. Max 250 instances. Single-instance model sends one body per input. | None. | Gaps 3 and 4. Unchanged. |
| Response and count check | `predictions[].embeddings.values` mapped to OpenAI list. Count mismatch fails closed. Reply capped at 16 MiB. | None. | Gap 3. Unchanged. |
| Usage | `estimateInputTokens` sets `prompt_tokens` and `total_tokens` (no provider usage block). | `open-sse/handlers/mediaAccounting.js` defaults to `state: "complete"`, empty tokens, `cost: null`. | Gap 5 and the usage decision. Unchanged. |
| Region or location credential | Embedding path reads `region`. Source comment says `region || us-central1`. | Chat executor reads `providerSpecificData.location` (`open-sse/executors/vertex.js` line 103). No embedding reader. | **Naming gap, plus a host behavior gap below.** |
| Host helper | `getVertexHost(region)` in `open-sse/config/vertexModels.ts`. | Absent. `git grep getVertexHost` in HEAD finds no match. Local `vertexLocationBase` in `open-sse/executors/vertex.js` lines 74 to 76 instead. | Helper not in tree. Port must write one (already in scope report). |
| Express key | Refused with 400 before any network call. | Chat path puts a raw key into the URL query. | Must hold in any port (already in scope report). |
| Token mint | Embedding dispatch mints in the dispatch stage. | `refreshVertexToken` in `open-sse/services/tokenRefresh.js`, reactive 401/403 refresh in `embeddingsCore.js`. No `signal` parameter. | Mint ordering and cancellation decisions. Unchanged. |
| Tests | `tests/unit/vertex-embeddings-handler.test.ts` present at source. | None for Vertex embeddings. | Fixture plan in scope report. Unchanged. |

## Region versus location: resolution

Question: is the source `region` field a naming difference or a behavior difference from the local `location` field?

**Naming.** Both names select the same thing, a Vertex location (`us-central1`, `us`, `eu`, `global`). Source embeddings read `providerSpecificData.region`. Local chat reads `providerSpecificData.location`. A port that reads `region` gives a second field name for one connection. A port that reads `location` differs from source. The scope report already lists this as an open decision. It is still open.

**Behavior.** The field name is not the only difference. The host mapping differs for `us`:

| Input | Source `getVertexHost` plus source path | Local `vertexLocationBase` |
| --- | --- | --- |
| `eu` | host `aiplatform.eu.rep.googleapis.com`, path `locations/eu` | host `aiplatform.eu.rep.googleapis.com`, path `locations/eu` |
| `us` | host `aiplatform.googleapis.com` (global), path `locations/us` | host `aiplatform.us.rep.googleapis.com`, path `locations/us` |
| `us-central1` or other | host `aiplatform.googleapis.com`, path `locations/<name>` | host `aiplatform.googleapis.com`, path `locations/<name>` |
| empty | host global, path `locations/us-central1` | `us-central1` default, global host |

Source's own comment in `vertexModels.ts` says the host and location "cannot be mixed". A multi-region path (`locations/us`) on the global host is the mix it describes. So the `us` row of the source is either a source defect or an undocumented choice. This comparison cannot tell which. No live probe was run, so neither outcome is confirmed against Google.

Disposition: a port must not copy `getVertexHost` literally. It must choose one of two mappings and test it:

1. Match local chat (`us` and `eu` both use `.rep` hosts). Consistent with the chat path that already works in this tree.
2. Match source (`eu` only). Consistent with upstream, but gives a different host for `us` than local chat uses for the same connection.

This decision belongs with the location-field decision. It is not resolved by this report.

## Confirmed without change

- Source embedding paths exist only at `3a17f7e`. None of the source embedding files are in HEAD. The source-only files are `open-sse/handlers/vertexEmbeddings.ts`, `open-sse/config/vertexModels.ts`, `open-sse/executors/vertexAuth.ts`, `open-sse/executors/vertex.ts` (source version), and `tests/unit/vertex-embeddings-handler.test.ts`. `open-sse/handlers/embeddings.ts` exists in both trees with different content. Port work is still open for all five gaps.
- No speech, music or video file is an embedding path. The `native-vertex-*` directories are not consumed by any embedding route in HEAD.

## Auth boundary

- Published-head claim (`8f4fc37`): not verified. Not duplicated here.
- Registration `014c33…`: not verified. Not duplicated here.
- Public activation work: not part of this report. This report records only the comparison result for the embedding slice.

## Verification

Read-only evidence collected:

- `git cat-file -t` on `3a17f7e…`, `6ffbc92…`, `8f4fc37…`, `014c33` (results in the identity table).
- `git log -1` and `git cat-file -e` for the source embedding paths at `3a17f7e…` and for HEAD.
- `git show 3a17f7e…:<path>` for the source embedding handler, the host helper, and the `embeddings.ts` dispatch.
- `git grep` and `grep` over HEAD for `getVertexHost`, the `vertex` embedding adapter key, the `text-embedding-005` catalog entry and the Vertex location reads.

Not run: installs, the test suite, provider or network probes, `gh` calls, any upstream script, filesystem-wide search, and any write outside this file. No product, test, CI or registry file changed.

The docs check and whitespace check run against this file only. Results are in the commit notes.
