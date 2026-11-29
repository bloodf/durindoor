# #1072/#1073: OmniRoute #20103 Vertex embeddings scope (read-only)

Status: **scope disposition only.** No product, test, CI, script or provider change. No port. Vertex embeddings are **not** ported, and no global or completed-port parity is claimed for #20103 or for the Vertex provider. The verified gaps below are open. The unresolved items need a design decision before any implementation.

Scope: the Vertex AI text embedding slice of OmniRoute #20103 only. Bedrock IAM keys, ElevenLabs Scribe, the Moonshot probe, Ollama, Grok Build and the Azure check are out of scope. Native Vertex speech (TTS/STT), music and video are separate staged capabilities and are not conflated with this slice.

## Source identity and drift

| Item | Value |
| --- | --- |
| Upstream repo | `cheaper-inference/OmniRoute` |
| PR | [#20103](https://github.com/cheaper-inference/OmniRoute/pull/20103), OPEN, last updated 2026-11-27T17:08:15Z |
| Title | `feat(providers): Bedrock IAM keys, Vertex embeddings, ElevenLabs Scribe and more (8 features)` |
| Base | `release/v3.8.55` |
| Live head (verified by `gh pr view`) | `3a17f7e908308a217887a7617c2c793b95ea83c0` (merge of `origin/release/v3.8.55` into the PR branch) |
| Requested head | `3a17f7e908308a217887a7617c2c793b95ea83c0`. Matches live; no drift during this run. |
| Changed files at live head | 46, matching the 2026-11-27 census row 3 ([provider incremental census](2026-11-27-provider-incremental-census.md)) |
| Earlier recorded head | `f86e7cab9978aacc4f33005534a43b5509798c8f` (the "provider batch 24" and "pending" inventories, [open PR batch 24 port 3](open-prs-nov25-24-port-3.md) row 955, [1073 Nov 25 PM](1073-nov25-pm.md) row 476) |

Drift and superseded record:

- The head moved from `f86e7cab` to `3a17f7e`. The move is a merge of the base branch, so the PR's own content is the diff against `release/v3.8.55`. A `compare f86e7cab...3a17f7e` is not a usable file delta (it reports 2842 commits and 300 files from the release merge), so it was not reviewed as one.
- The earlier record marked "Vertex embeddings" as **not applicable** because `open-sse/handlers/vertexEmbeddings.ts` was absent and the Vertex registry entry declared no embedding service. At the live head the file exists and the Vertex embedding entry is present. That is a demonstrated delta, so the "not applicable" verdict is superseded for this feature. The rest of the earlier record stands.
- The earlier record for the pending upstream PR said to split #20103 into per-provider slices before any claim. This report is the Vertex embeddings slice of that split.

Upstream changed files for this slice (from `gh pr diff 20103` at the live head):

- `open-sse/config/embeddingRegistry.ts`: new `vertex` entry, `nativeInvokeProtocol: "vertex-predict"`, three models.
- `open-sse/handlers/vertexEmbeddings.ts` (new): URL, body, batching and response mapping.
- `open-sse/handlers/embeddings.ts`: prepare and dispatch stages for the new protocol.
- `open-sse/executors/vertexAuth.ts` (new) and `open-sse/executors/vertex.ts`: service-account helpers moved out of the chat executor. `getAccessToken` gains an optional `signal`. The scope list is unchanged.
- `tests/unit/vertex-embeddings-handler.test.ts` (new, 200 lines).
- `changelog.d/features/20103-vertex-embeddings.md`.

Upstream helper not in the PR diff: `open-sse/config/vertexModels.ts` at the live head defines `getVertexHost(region)`. It returns `aiplatform.eu.rep.googleapis.com` for `eu` and `aiplatform.googleapis.com` otherwise.

## Local pins and evidence

| Item | Value |
| --- | --- |
| Local checkout | `orq/tp5znk/omni-20103-vertex-embeddings-scope-a1`, HEAD `003cd48cf3e`, clean tracked tree (untracked `.omc/` only) |
| Integration reference | Recorded in [post-#2690 dispositions](1072-1073-post-2690-dispositions.md). Not re-derived here. |

Local paths read (all paths below exist in this checkout):

- [`handleEmbeddingsCore`](../../../open-sse/handlers/embeddingsCore.js): adapter lookup at lines 63–70 returns 400 `Provider '<provider>' does not support embeddings.` when no adapter exists. The adapter contract is `buildUrl(model, credentials, ctx)`, `buildHeaders(credentials, ctx)`, `buildBody(model, {input, encoding_format, dimensions})` and `normalize(body, model)`, all synchronous. On 401/403 it calls `refreshMediaCredentials` and retries once with the merged credentials. It does not mint a token before the first request.
- [Embedding adapter registry](../../../open-sse/handlers/embeddingProviders/index.js): `EMBEDDING_ADAPTERS` has no `vertex` key. `getEmbeddingAdapter("vertex")` returns null.
- [Vertex registry](../../../open-sse/providers/registry/vertex.js): `serviceKinds` is `["llm","imageToText","video","tts","stt","music"]`. No embedding service and no embedding config.
- [Vertex executor](../../../open-sse/executors/vertex.js): service-account credentials use a project-scoped publisher URL built by `vertexLocationBase` (`us` and `eu` use the `.rep` host). A raw key goes into the URL query. `buildHeaders` sets `Authorization` only when `credentials.accessToken` is present. `refreshCredentials` calls `refreshVertexToken`. `execute` mints the token before chat requests.
- [Vertex credential and token helpers](../../../open-sse/services/tokenRefresh.js): `classifyVertexCredential`, and `refreshVertexToken(saJson, log, proxyOptions)` at line 195. The token is minted with the `cloud-platform` scope only and cached with a 5 minute buffer. The function takes **no `signal` parameter**.
- [Media refresh owner](../../../open-sse/handlers/mediaRefresh.js): `refreshMediaCredentials` owns reactive 401/403 refresh for media and embeddings. It uses the injected refresher when there is one. Otherwise it calls `executor.refreshCredentials` through `refreshWithRetry(…, 3)`. It races the caller's abort only when a `signal` is given.
- [Media accounting](../../../open-sse/handlers/mediaAccounting.js): with no provider usage block, the record defaults to `state: "complete"`, empty `tokens` and `cost: null`.
- [Credential refresh predicate](../../../open-sse/services/oauthCredentialManager.js) (`shouldRefreshCredentials`): with no `expiresAt` and no `refreshToken`, a Vertex service account is not refreshed proactively. Read from the code, not executed.
- [Embeddings route](../../../src/sse/handlers/embeddings.js) runs `checkAndRefreshToken` ([src/sse/services/tokenRefresh.js](../../../src/sse/services/tokenRefresh.js)) before the core, and passes `refreshCredentials: leasedAntigravityRefresher(...)`.
- Existing unsupported-provider assertion: [embeddingsCore test](../../../tests/unit/embeddingsCore.test.js) line 316.

Staged native Vertex capabilities in the same tree (kept separate):

- `open-sse/services/providerParity/native-vertex-tts-stt/` (commit `6ffbc92fd928deecf3b352709f167a9034c66de3` is the local staging fix). The [native Vertex TTS/STT report](native-vertex-tts-stt.md) says "nothing in production imports it". At this checkout, `open-sse/handlers/sttCore.js` and `open-sse/handlers/ttsProviders/index.js` **do** import that directory, and `musicGenerationCore.js` and `videoProviders/index.js` import the native music and video adapters. This is a demonstrated delta to that report. It is recorded here as drift, not as a change to that capability. The staged auth module mints tokens with the same local `refreshVertexToken`, so any Vertex embedding work must not add a second token path.

## Upstream behavior (Vertex embeddings only)

Endpoint and region:

- `POST https://{host}/v1/projects/{project}/locations/{location}/publishers/google/models/{model}:predict`. This is native `:predict`, not a chat call.
- Host from `getVertexHost(location)`. Default location `us-central1`. Upstream reads the location from `providerSpecificData.region` in the embedding path. The local chat executor reads `providerSpecificData.location`. See the unresolved items.
- The project comes from the service-account `project_id`. Express-mode API keys are refused with a 400 before any network call.

Model catalog (`embeddingRegistry.ts`):

- `text-embedding-005`, 768 dimensions.
- `text-multilingual-embedding-002`, 768 dimensions.
- `gemini-embedding-001`, 3072 dimensions.

Body and batching:

- `{ instances: [{ content, task_type: "RETRIEVAL_QUERY" }], parameters?: { outputDimensionality } }`. `dimensions` must be a positive integer.
- Inputs must be non-empty strings, at most 250 per request. An empty input is refused with 400.
- `gemini-embedding-001` sends one instance per call and merges the vectors in input order.

Response and accounting:

- `predictions[].embeddings.values` maps to an OpenAI-shaped list with `index` and `object: "embedding"`. A count mismatch or non-numeric vector fails closed.
- No usage block exists upstream. Prompt tokens are estimated locally with `estimateInputTokens`, and `total_tokens` equals `prompt_tokens`.
- The reply body is read under a 16 MiB cap.

Auth and failure split:

- The service-account token is minted in the dispatch stage, after client validation. A failed token exchange is an upstream 502/504, not a 400. The token exchange takes a caller-bounded signal.
- The token scope list adds `generative-language.retriever` for model discovery. That addition is irrelevant to `:predict`.

## Local versus upstream

| Behavior | Local now | Upstream at live head | Disposition |
| --- | --- | --- | --- |
| `vertex` embedding adapter | absent. The core answers 400 `does not support embeddings`. | `vertex` entry plus `vertex-predict` protocol | **verified gap** |
| Embedding catalog (3 models, dimensions) | absent | present | **verified gap** |
| `:predict` URL with host from region | absent. Chat URLs exist with an inline host helper. `getVertexHost` is not in this checkout. | `getVertexHost` plus project-scoped URL | **verified gap** (the URL can reuse the chat host logic, but the embedding helper must be written) |
| `instances` body with `task_type` and `outputDimensionality` | absent | present | **verified gap** |
| Per-instance fan-out for `gemini-embedding-001` | absent. The core makes one fetch per request. | present | **verified gap** |
| `predictions` to OpenAI list, count check | absent. The adapter `normalize` contract exists. | present | **verified gap** |
| Local usage estimate for Vertex | absent. `mediaAccounting` returns empty tokens. | estimated from input | **verified gap** |
| Express key refusal on embeddings | not applicable yet (no adapter). Chat raw-key path puts the key in the query string. | refused with 400 | **must hold in any port** (no raw key in URL) |
| Native embeddings versus chat emulation | no Vertex chat emulation of embeddings exists | native `:predict` only | **already present** as "no emulation". No emulation is proposed. |
| Service-account token mint | present: `refreshVertexToken` through `VertexExecutor.refreshCredentials` and the media refresh owner | mint in a dispatch stage with signal | **already present** (reuse). Ordering and signal are unresolved. |
| Reactive 401/403 refresh and one retry | present in `embeddingsCore.js` | n/a (upstream mints first) | **already present** |
| Caller cancellation of token mint | absent. `refreshVertexToken` has no `signal`, and `refreshWithRetry` cannot be aborted. | `getAccessToken(sa, signal)` | **verified gap, owned elsewhere** (see ownership) |
| Chat `getAccessToken` scope list | `cloud-platform` only | `cloud-platform` plus `generative-language.retriever` | **unchanged for chat**. Not required for embeddings. Not ported here. |

## Verified gaps (open)

1. No Vertex embedding adapter. `getEmbeddingAdapter("vertex")` returns null, so `POST /v1/embeddings` with a `vertex/` model returns 400 today.
2. No Vertex embedding catalog rows, so the three models and their dimensions are not advertised.
3. No `:predict` request builder, instance body, response mapper or count check.
4. No per-instance fan-out for `gemini-embedding-001`.
5. No local usage estimate. Today a Vertex response would have no token counts (`mediaAccounting` default).

## Unresolved (decide before any implementation)

- **Mint before or after the first request.** Local embeddings send the first request with no `Authorization` header for a service account, because `shouldRefreshCredentials` does not refresh it proactively. The first call then gets a 401, refreshes through the media owner and retries once. That path works by reading, but it costs an extra upstream request and can count a 401 against the account. Upstream mints first. A port needs either a pre-dispatch mint that does not change `embeddingsCore.js` for other providers, or an explicit decision to accept the reactive path.
- **Location field.** Upstream embeddings read `providerSpecificData.region`. The local chat executor and the staged native Vertex capabilities read `providerSpecificData.location`. Choosing `region` would give a second field name for the same connection. Choosing `location` would differ from upstream. Decide once, with a fallback that is tested.
- **Client error ordering.** Upstream validates the body and project before any token mint. The local core has no prepare/dispatch split, so a bad model or empty input would run after any pre-dispatch mint unless validation is moved first.
- **Cancellation of the token mint.** `refreshVertexToken` cannot be aborted. The local candidate unit `parity-abort-refresh-scope` (OmniRoute #21427, see [post-#2686 provider refresh](1072-1073-nov27-post-2686-provider-refresh.md)) names exactly this gap and requires an overlap check against open PR #2633 before implementation. This lane must not fix it.
- **Usage for Vertex embeddings.** Estimated usage is an upstream choice. Local accounting may treat an estimate as a complete record or as unknown. Needs a decision that matches the local cost rules.
- **Upstream `vertexModels.ts` is not in this checkout.** A port needs a local host helper or an explicit mapping. It must not import an upstream file.
- **Regional availability and live quota.** Not checked. No provider network probe was run.

## Ownership and overlap

- This lane owns only this report. No source, test or CI path is claimed here.
- The local worktree list shows three sibling `omni-20103` lanes at the same base commit: Bedrock IAM (`orq/tp5znk/omni-20103-bedrock-iam-scope-a1`), ElevenLabs Scribe (`…elevenlabs-scribe-scope-a1`) and Moonshot probe (`…moonshot-probe-scope-a1`). Their status is clean apart from `.omc/`. None claims Vertex embedding paths. This was checked by branch and worktree status only.
- `open-sse/handlers/mediaRefresh.js`, `open-sse/services/tokenRefresh.js` and the abort path belong to the refresh and cancellation lane (`parity-abort-refresh-scope`, which needs an overlap check with #2633 first). Any Vertex embedding port must consume these helpers, not change them.
- The staged native Vertex TTS/STT, music and video adapters are production-imported (see the drift above). They are not the Vertex embedding slice and must not be edited for it.
- Auth integration `34171a4e7791a17fa442d0867aac4fe0e66adbf2` is not resolvable in this checkout (the remote reports it is not one of its refs). It is unqualified, unpublished and untouched here. The registration identifier `014c33b57a3a4a87119bb9038af420d1d00761c6d8` is not a local object. It is recorded as unresolved identity and untouched.

## Proposed future offline fixtures (only for confirmed gaps)

These names are proposals for a later unit. Prerequisites for any of them: an explicit `vertex/` embedding route, no change to the default embedding behavior of other providers, service-account credentials only, no Express key in any URL or log, no change to the media refresh owner or its cancellation path without the #2633 overlap check, and no live provider call in tests.

- `tests/unit/vertex-embedding-catalog.test.js`: "vertex lists text-embedding-005, text-multilingual-embedding-002 and gemini-embedding-001 with their dimensions."
- `tests/unit/vertex-embedding-adapter.test.js`: "publisher :predict URL uses the project and the location field, defaulting to us-central1."
- `tests/unit/vertex-embedding-adapter.test.js`: "body sends RETRIEVAL_QUERY instances and outputDimensionality only for a positive integer."
- `tests/unit/vertex-embedding-adapter.test.js`: "predictions map to an OpenAI list and usage is estimated locally."
- `tests/unit/vertex-embedding-adapter.test.js`: "a predictions count mismatch fails closed with 502."
- `tests/unit/vertex-embedding-adapter.test.js`: "gemini-embedding-001 sends one instance per request and merges vectors in input order."
- `tests/unit/vertex-embedding-adapter.test.js`: "an Express API key is refused before any network call."
- `tests/unit/vertex-embedding-adapter.test.js`: "a 401 refreshes through the media owner and retries once with the new token."
- `tests/unit/embeddingsCore.test.js` (extend): "vertex embedding without a service account is a 400 before any token mint."

## Verification

Read-only evidence collected for this report:

- `gh pr view 20103 --repo cheaper-inference/OmniRoute --json …`: live head, state and file list.
- `gh pr diff 20103 --repo cheaper-inference/OmniRoute`: Vertex embedding hunks reviewed in full.
- `gh api …/contents/open-sse/config/vertexModels.ts?ref=3a17f7e…`: `getVertexHost` read.
- `git cat-file -t` on the requested SHAs; `git worktree list`; `git status` for the checkout and three sibling lanes.
- Local reads and greps listed under "Local pins and evidence".

Not run: provider or network probes, installs, the test suite, and any upstream script. No GitHub writes. No product, test or CI file changed.

The docs check and whitespace check run against this file only (see the commit notes).
