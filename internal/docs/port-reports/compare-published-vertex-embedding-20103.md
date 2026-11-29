# Compare published Vertex embedding source with local scope (#20103)

Status: **unresolved embedding implementation**. The published auth head was inspected and does not contain the Vertex embedding adapter or catalog described below. This corrects the earlier report's claim that the published object was unavailable. It does not change product code, registration or public activation. Flag the missing embedding slice to Auth; do not duplicate its activation work. No parity or runtime claim follows from this static comparison.

The existing [#20103 scope disposition](omni-20103-vertex-embeddings-scope.md) records the five embedding gaps, decisions and proposed fixtures. The [#1072/#1073 post-#2690 dispositions](1072-1073-post-2690-dispositions.md) record the integration context. Those dispositions were read before this correction; unchanged work is not repeated. Earlier statements in the scope report about the published objects being unavailable describe that earlier checkout, not this comparison.

## Objects and boundaries

- Source: OmniRoute #20103, exact commit `3a17f7e908308a217887a7617c2c793b95ea83c0`. Published Auth: exact commit `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`. Both resolve as commits with `git cat-file -t` and their files were read with `git show`.
- Local comparison: HEAD `e08b599d9349ddfec960b6b0cbe847ac555768e5`. Published and local files differ in places, so findings below identify the side inspected. Neither is assumed identical to the other.
- `6ffbc92fd928deecf3b352709f167a9034c66de3` is an ancestor of the published head; its staged Vertex audio work is not embedding completion. The previously recorded full registration identifier `014c33b57a3a4a87119bb9038af420d1d00761c6d8` is not a valid object in this checkout. No conclusion about its contents follows. Speech, music and video remain separate capabilities; see [native Vertex TTS/STT](native-vertex-tts-stt.md).

References below use `source:path:line` for `3a17f7e` and `auth:path:line` for `8f4fc37`; line numbers refer to the pinned Git objects, not the working tree.

## Embedding comparison

| Scope | Source at `3a17f7e` | Published Auth at `8f4fc37` |
| --- | --- | --- |
| Routing | `open-sse/handlers/embeddings.ts:56-68,521-522` imports the Vertex transport and auth helpers and selects `vertex-predict`. | `open-sse/handlers/embeddingsCore.js:7,72-76` imports `getEmbeddingAdapter` from `embeddingProviders/index.js` and returns unsupported when lookup fails. That registry's imports and entries at `index.js:3-41` contain no Vertex adapter or `vertex` key; its fallback only matches `openai-compatible-` and `custom-embedding-` prefixes. Thus lookup for `vertex` returns null. |
| Catalog | `open-sse/config/embeddingRegistry.ts:229-246` registers `vertex-predict` and three models: `text-embedding-005` and `text-multilingual-embedding-002` at 768 dimensions, `gemini-embedding-001` at 3072. | `open-sse/providers/registry/vertex.js:59` lists LLM, image-to-text, video, TTS, STT and music, without embeddings. Its TTS, STT and music configurations at lines 65-89 are media capabilities, not an embedding catalog. |
| Transport | `open-sse/handlers/vertexEmbeddings.ts:16-23,37-101` builds native `:predict` requests, validates inputs and dimensions, fans out `gemini-embedding-001`, maps predictions and checks their count. The handler dispatches the plan at `embeddings.ts:797-864`. | The published embedding registry has no Vertex route to a corresponding transport. The Vertex chat executor is not an embedding adapter. The earlier scope report records the request and response gaps in detail. |
| Usage | `vertexEmbeddings.ts:93-101` estimates prompt tokens and returns the same total. | `embeddingsCore.js:185` calls `mediaAccounting`; `mediaAccounting.js:13-17,22-33` starts with empty tokens and unknown cost and populates tokens from a provider usage object when present. There is no Vertex embedding response path on which to observe accounting. The treatment of estimates remains a design decision. |
| Credentials | `embeddings.ts:801-830` requires service-account JSON and its project, email and private key, validates the plan before dispatch, and reads `providerSpecificData.region`. Lines 842-847 mint a bearer token with a timeout before the predict calls. | `embeddingsCore.js:131` invokes media credential refresh after an authentication response; `open-sse/executors/vertex.js:151-158` delegates service-account refresh to `refreshVertexToken`. Chat's `execute` mints before sending at lines 161-173. Neither establishes a Vertex embedding mint path. Express keys are rejected by the source embedding prepare step; chat's raw-key behavior is not embedding support. |

The local scope report independently records the same missing Vertex adapter, catalog, transport, fan-out and usage estimate in its checkout. At the present local HEAD, these remain unresolved embedding work, not an already-present or not-applicable disposition. The existing credential helper is reusable infrastructure, not a completed embedding implementation. Mint ordering, validation ordering, cancellation and accounting remain with their recorded owners and decisions.

## Region, location and hosts

The field names describe the same intended location input, but reading a different property is observable behavior. Source `embeddings.ts:817-829` reads only `providerSpecificData.region`; `vertexEmbeddings.ts:16,37-44` defaults a missing or empty value to `us-central1`. Published chat `open-sse/executors/vertex.js:101-119` reads `providerSpecificData.location` and uses a model default where applicable, otherwise `us-central1`. A connection containing only one of these fields can therefore select different locations. No fallback between them is established by these paths. The field choice remains open.

The host mapping is a separate difference. Source `open-sse/config/vertexModels.ts:20-31` returns the EU representative host only for `eu`, and the global host otherwise. Published `open-sse/executors/vertex.js:74-77` uses the matching representative host for both `us` and `eu`. The local executor also contains this mapping. For project-scoped paths:

| Selected location | Source embedding host | Published chat host | Path location |
| --- | --- | --- | --- |
| `eu` | `aiplatform.eu.rep.googleapis.com` | `aiplatform.eu.rep.googleapis.com` | `eu` |
| `us` | `aiplatform.googleapis.com` | `aiplatform.us.rep.googleapis.com` | `us` |
| `us-central1`, `global` or another value | `aiplatform.googleapis.com` | `aiplatform.googleapis.com` | selected value |

This table compares the URL construction in the two paths, not live endpoint behavior. The source comment says multi-region hosts and paths must match, while its implementation sends `us` to the global host. The reason and provider acceptance are unverified. A future embedding implementation must explicitly decide and test both the field and host mapping; this report does not decide that source or published chat behavior is correct.

## Verification and limits

Read the pinned objects with `git cat-file` and `git show`, including the source embedding dispatch, transport, catalog and host helper, and the published embedding registry, core, Vertex registry, executor and accounting. Checked ancestry of `6ffbc92` against the published head and inspected the local comparison paths. Static inspection does not prove provider availability, quota, endpoint acceptance or runtime execution. No installs, network or provider calls, registration, probes, production, test, CI or registry edits were made. The required docs checker and `git diff --check` are run for this correction separately.
