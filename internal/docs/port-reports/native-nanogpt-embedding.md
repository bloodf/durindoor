# #2689 NanoGPT native embeddings preparation

Prepared 2026-11-28 from frozen source `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`, with source base `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`. Current main reread: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`. No newer upstream was used. This is local preparation only; it does not claim READY, merge, registration, qualification, or live parity.

## Main and claims check

All eight assigned frozen paths are absent from current main. Their inventory disposition is `slice-NANOGPT_EMBEDDING`; each row says the frozen/main blobs differ and carries no equivalence or ownership claim. The recovery plan lists the open #2722 and #2727 path claims; neither covers these paths. #2719 and #2725 have zero frozen-path overlap. No existing main implementation or duplicate open-path claim was found for this slice.

The prepared slice is a newly based candidate branch, `auth/recovery-2689-nanogpt-embedding-prep1`, rooted at current main. Its product commit is `f2c82e7c9a53996129b3688f5ea07928419d0672` (base `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`; base tree `72e2dc165fd81c4f1f2adf8e7f10022de21140d6`; candidate tree `3b05fe60955a0dbf922bdf86d329240cd59551b3`). The candidate restores only the eight assigned frozen blobs. Per-path candidate blobs equal source blobs exactly; no source/test assertion/guard loss was found. The complete binary diff from base to candidate is retained privately at `~/checkpoint-evidence/ownrun/recovery-2689-nanogpt-embedding/candidate.patch` (64,399 bytes, SHA-256 `b417a342f98ca28d1901668c17e0ab9e914f7297ff824c139716bf698879cb58`).

| Assigned path | Frozen source blob | Current main | Candidate blob |
| --- | --- | --- | --- |
| `internal/docs/port-reports/native-nanogpt-embedding.md` | `78de148c72cf0068b55bfd2cd0432c4b0b440897` | absent | `78de148c72cf0068b55bfd2cd0432c4b0b440897` |
| `open-sse/services/providerParity/native-nanogpt-embedding/adapter.js` | `496fffebc6203607d4f23ba859fda76f74d13c7c` | absent | `496fffebc6203607d4f23ba859fda76f74d13c7c` |
| `open-sse/services/providerParity/native-nanogpt-embedding/config.js` | `99c5366d898797596ce1427f0ac1607696ff614f` | absent | `99c5366d898797596ce1427f0ac1607696ff614f` |
| `open-sse/services/providerParity/native-nanogpt-embedding/http.js` | `ff873b352e8e98842294a2e79da324e5130f99ce` | absent | `ff873b352e8e98842294a2e79da324e5130f99ce` |
| `open-sse/services/providerParity/native-nanogpt-embedding/index.js` | `8c8710043b201225de66736886ace38d6b4928d1` | absent | `8c8710043b201225de66736886ace38d6b4928d1` |
| `open-sse/services/providerParity/native-nanogpt-embedding/registration.json` | `7ecd0c9cf3c03cb360fc1bff4a58c8a3bd4d2992` | absent | `7ecd0c9cf3c03cb360fc1bff4a58c8a3bd4d2992` |
| `open-sse/services/providerParity/native-nanogpt-embedding/request.js` | `fa1b0b125950fe43a09bb18f397c69665525eb6a` | absent | `fa1b0b125950fe43a09bb18f397c69665525eb6a` |
| `tests/unit/native-nanogpt-embedding.test.js` | `9704a24273b590252778afea47aa615d52e6f69b` | absent | `9704a24273b590252778afea47aa615d52e6f69b` |

The whole candidate path union is exactly those eight paths. The source-changing commit list for this slice is `829b099e5e6960e756fe94688ff1e2a470dfb12e`. Source attribution retained in the candidate commit body: OmniRoute `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT), `open-sse/config/embeddingRegistry.ts` and `open-sse/handlers/embeddings.ts`. The candidate commit retains the original source commit author; the author set is opaque/unresolved because no private native-launch `usedFamily` plus source-patch mapping was available. Git author identity was not used as family evidence.

## Static import closure and exact dependencies

The frozen source directly imports the following shared paths. All other resolved shared imports inspected match their frozen blobs on current main: `open-sse/config/runtimeConfig.js`, `open-sse/handlers/mediaAccounting.js`, `open-sse/utils/proxyFetch.js`, `open-sse/services/oauthCredentialManager.js`, `src/shared/utils/typeChecks.js`, and `open-sse/providers/registry/nanogpt.js`.

Two minimum foundation dependencies are present because the candidate imports shared files whose current-main blobs differ from the frozen versions:

- `open-sse/utils/error.js`: frozen `2d93579193e4246d7a0291adcd9ff4a8a203e2d3`; main `649b93280735bcbb12160571f6450594c49cec48`.
- `open-sse/handlers/embeddingProviders/index.js`: frozen `f0422163f8e14e2f0ed7986e601e50e08b03873a`; main `3de5ca3e02cf15d424ef9b8b64324e459265bb49`.

These shared paths are named dependencies only; they were not copied, edited, stubbed, or claimed. Their current API compatibility must be resolved before the candidate can be qualified. Registration/import wiring remains outside this slice.

## Focused test and limits

The candidate test graph is unavailable in this checkout: neither root nor `tests/node_modules` exists. No installation or dependency repair was performed, and `tests/unit/native-nanogpt-embedding.test.js` was not executed. Static scan found 32 `it(...)` declaration sites (including parameterized sites); executed test/assertion counts are **not run**, not zero and not passed. There is no empty-collection or passing-test claim.

The candidate remains unqualified pending resolution of the two named foundation dependencies, an intact focused-test graph and run, and independent review. No registry, catalog, model list, product logic, or shared integration file was changed.

## Incoming main source record (historical)

# NanoGPT native embeddings (staged), 2026-11-27

Issue: #2034. The inventory row for `nanogpt` embeddings (`open-sse/config/embeddingRegistry.ts` → `handlers/embeddings.ts`, missing from `EMBEDDING_ADAPTERS`) was missing. Decision 15 accepted this delta.

## Source

OmniRoute at `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT). The read-only checkout `/tmp/omni-2034` had this commit as `HEAD`.

- `open-sse/config/embeddingRegistry.ts`, entry `nanogpt`: id `nanogpt`, baseUrl `https://nano-gpt.com/v1/embeddings`, authType `apikey`, authHeader `bearer`. It lists two models: `text-embedding-3-small` ("Text Embedding 3 Small", 1536) and `text-embedding-3-large` ("Text Embedding 3 Large", 3072). Neither has `modalities`, `defaultParams` or a native protocol. The provider has no `tokenField` and no `requiresArrayInput`. `EMBEDDING_PROVIDER_ALIASES` and `EMBEDDING_MODEL_ALIASES` have no NanoGPT entries.
- `open-sse/handlers/embeddings.ts` sends NanoGPT down the generic path:
  - Makes one `POST` to the fixed baseUrl. Only local providers honor a connection base URL. Headers are `Content-Type: application/json` and `Authorization: Bearer <apiKey || accessToken>`.
  - Sends `{ model, input, dimensions?, encoding_format?, ...unknown client fields }`. String items longer than 20,000 characters are silently cut.
  - Refuses structured input, because neither model advertises modalities.
  - Unwraps one redundant row per vector and fills a missing `index` by position. When the client asked for `base64` and got floats, it packs little-endian float32.
  - Echoes `body.model` when it has no `/`, else `nanogpt/<model>`. A missing `usage` becomes zeros.
  - Relays a non-2xx with the upstream body text, and marks the connection unavailable.
  - Uses `AbortSignal.timeout(FETCH_TIMEOUT_MS)` only. It does not handle redirects or bound the body, and it does not check vectors.
- Bare `text-embedding-3-*` resolves to `openai` in the source. NanoGPT is reached only as `nanogpt/<model>`.
- Discovery: the source's live NanoGPT discovery (`src/app/api/providers/[id]/models/discovery/providerSets.ts`) reads the chat catalog. Nothing feeds `EMBEDDING_PROVIDERS`, so the embeddings list is static.

## Fresh-main check

- `open-sse/providers/registry/nanogpt.js` already exists:
  - API key auth.
  - Chat at `https://nano-gpt.com/api/v1/chat/completions` and `modelsFetcher` at `/api/v1/models`.
  - `passthroughModels: true` and `serviceKinds: ["llm"]`.
  - No `media.embeddingConfig` and no embedding model rows.
- `getEmbeddingAdapter("nanogpt")` is null. `nanogpt` is not in `OPENAI_COMPAT_PROVIDERS` and has no compatible-node prefix.
- The generic `createOpenAIEmbeddingAdapter` would read `PROVIDER_MEDIA.nanogpt.embeddingConfig.baseUrl`, which is `undefined`. The chat entry has the same name, but it has no embeddings endpoint (`/v1/embeddings`, not `/api/v1/...`) or envelope.
- `providerQuota.js` lists `nanogpt` as `provider-not-present` (no quota adapter). This is unchanged.
- Result: the existing provider identity and API key mode are reused. The embeddings adapter and its two model rows are the whole delta. No provider metadata is duplicated.

## What landed

All new files are under `open-sse/services/providerParity/native-nanogpt-embedding/`. The module follows the staged deAPI embeddings adapter's contract (`embed()`, `acceptedJob`, `mediaAccounting`, abort):

| File | Role |
| --- | --- |
| `config.js` | Fixed origin and URL, auth header and scheme, the existing provider facts plus the kind to add (`NANOGPT_PROVIDER`), the two models, encodings and bounds. |
| `request.js` | `buildNanogptEmbeddingRequest`: validates the body and refuses anything unsupported with a 400. |
| `http.js` | Key selection, a bounded and abortable send, redirect and foreign-origin checks, refused-answer mapping that never quotes upstream text, and accepted-work accounting. |
| `adapter.js` | `createNanogptEmbeddingAdapter` with `embed()`, plus `buildUrl`, `buildHeaders` and `buildBody`; `normalizeNanogptEmbeddings`; `packFloat32Base64`. |
| `index.js` | Re-exports, plus the default `nanogptEmbeddingAdapter`. |
| `registration.json` | Exports, canonical ID and alias, existing and added service kinds, models, addressing, endpoint, auth, supported input and integration points. |

The tests are in `tests/unit/native-nanogpt-embedding.test.js`: 59 tests over a closed network. Nothing is registered. Two tests in the isolated `staging state` block assert this: no `EMBEDDING_ADAPTERS` key, and a registry entry that is still chat-only (`["llm"]`, no embedding rows). No other test depends on that state.

## Supported subset

`POST https://nano-gpt.com/v1/embeddings`. Headers are exactly `Content-Type: application/json` and `Authorization: Bearer <key>`, and redirects are set to `manual`.

- The model must be `text-embedding-3-small` or `text-embedding-3-large`. The core passes the unprefixed id.
- `input` is a string, or an array of 1 to 256 strings. Each must be non-blank and at most 20,000 characters.
- The upstream body is `{ model, input, dimensions?, encoding_format: "float" }`, in source order.
- `dimensions` may be absent, or an integer from 1 to the model's width (1536 or 3072). It is forwarded as the source does. The answer must then carry vectors of exactly that width. When it is absent, the full width is required.
- `encoding_format` may be `float` (the default) or `base64`. Base64 is packed locally from the checked floats.
- `user` is accepted and not forwarded.
- The key is the selected connection's `apiKey`, then `accessToken`. A key with CR or LF is refused.
- `providerSpecificData.baseUrl` is ignored, so the key only goes to `nano-gpt.com`.
- The transport is `proxyAwareFetch` with the connection's proxy options.

## Refused before sending

These return a 400:

- Any other model, including a prefixed id at the adapter.
- Empty or missing input, blank items, token arrays, and structured or multimodal items.
- Strings over 20,000 characters. The source cut them silently.
- More than 256 items.
- A `dimensions` value that is not an integer, is out of range, or is a string.
- Any other `encoding_format`.
- Any other field (`input_type`, ...). The source forwarded these blindly.

A missing or header-unsafe key returns a 401.

## Answers

- **2xx:** the body is read within a 32 MiB bound and the deadline. An unparseable body, an in-band `error` envelope (never quoted), a wrong count or width, non-finite numbers, a string vector, or bad or duplicate indices make the answer unusable. That returns a 502 with `acceptedJob` (`completed-unusable`). A usable answer is ordered by index and returned as an OpenAI list with the source's model echo rule.
- **Usage and cost:** accounting comes only from NanoGPT's own `usage`. Cost is always unknown, and `nativeUnits.inputs` is the input count. With no receipt, the tokens stay empty and `meta.usageMissing` is set. The body still carries the source's zero fallback, but it is never counted.
- **401/403:** final for the call (no refresh for an API key).
- **402:** `quotaExhausted` on this connection only. Two-key tests show the next call on the other key proceeds with that key's header.
- **429:** keeps a bounded Retry-After.
- **Other 4xx:** keep their status.
- **5xx:** become a 502 with `acceptedJob` (`submit-unknown`).
- **Redirects:** a 3xx or opaque redirect is refused. An answer from another origin is uncertain.
- **Upstream text:** never relayed, and credentials are redacted.

## Deadlines, cancellation and replay

- One 60-second deadline covers the send and the body read, even when a transport ignores its signal.
- Abort before send returns 499 with nothing sent. Abort after send aborts the socket and returns 499 with `acceptedJob`.
- Pre-connect failures return 502 without `acceptedJob`. A timeout, a reset, or a 5xx after send is uncertain.
- Exactly one request per call. Nothing is ever resent.

## Registration steps (serial, not done here)

From `registration.json`:

1. Add `nanogpt: nanogptEmbeddingAdapter` to `EMBEDDING_ADAPTERS`, not to `OPENAI_COMPAT_PROVIDERS`.
2. In `handleEmbeddingsCore`, delegate to `adapter.embed` when present. This is the same hook the deAPI registration needs.
3. In `open-sse/providers/registry/nanogpt.js`, add `"embedding"` to `serviceKinds` and the two model rows (`kind: "embedding"`). Keep the chat transport, chat models, `modelsFetcher` and `passthroughModels` unchanged. Registration must not change how bare `text-embedding-3-*` ids resolve (`openai.js` and `github.js` list them).
4. In `src/sse/handlers/embeddings.js`, record `acceptedJob` as unknown-cost usage on the selected connection. Do not fall through to another account for such a result.
5. Add the embedding kind to the NanoGPT row in `docs/providers/catalog.mdx`. Promote the isolated staging test block to positive identity checks.

## Remaining restrictions

- NanoGPT image, video, TTS and STT are separate inventory rows and are not claimed here.
- Only the source's two static models are supported. NanoGPT's chat catalog discovery does not list embedding models, and the source does not use it for embeddings.
- It is unverified whether NanoGPT honors `dimensions`. It is forwarded as the source does, and a wrong-width answer is refused as unusable accepted work rather than returned. `encoding_format: "base64"` is never forwarded.
- Closed mocks only. Nothing here says anything about the live service.

## Evidence

- `cd tests && node node_modules/vitest/vitest.mjs run unit/native-nanogpt-embedding.test.js --maxWorkers=2`: 59 passed.
- `npx eslint` and `npx oxlint -c .oxlintrc.json` on the module and test: clean.
