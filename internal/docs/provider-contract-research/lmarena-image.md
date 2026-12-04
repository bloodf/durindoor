# LMArena image provider contract research

Status: research only. No native image-generation contract is proved, so there is no safe generation implementation to activate from the available references. This report is not an activation or code-completion claim.

## Source provenance and evidence

The provider-image reference is OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (repository states MIT). The image registry, `directModels.ts`, image-generation dispatcher, and generic image fetcher are reachable at that immutable GitHub revision. The corresponding objects are not available in this worktree's Git object database (`git cat-file -t` fails); source behavior below was checked against the pinned public files, not inferred from the staged fork implementation. The Bedrock manifest's separate OmniRoute pin, `3a17f7e908308a217887a7617c2c793b95ea83c0`, is not evidence of a different Arena image protocol.

Primary source links:

- [`imageRegistryData.ts` at c71f006](https://github.com/cheaper-inference/OmniRoute/blob/c71f0065a7efe9230ec23b96a12253b050c4d7ad/open-sse/config/imageRegistryData.ts#L788-L801) declares `lmarena`, alias `lma`, `https://arena.ai/nextjs-api/stream/create-evaluation`, `authType: "apikey"`, `authHeader: "cookie"`, `format: "openai"`, the direct image model list and three supported sizes.
- [`directModels.ts` at c71f006](https://github.com/cheaper-inference/OmniRoute/blob/c71f0065a7efe9230ec23b96a12253b050c4d7ad/open-sse/config/providers/registry/lmarena/directModels.ts#L400-L640) labels 27 rows `category: "Image"`; [`resolveLmarenaArenaId`](https://github.com/cheaper-inference/OmniRoute/blob/c71f0065a7efe9230ec23b96a12253b050c4d7ad/open-sse/config/providers/registry/lmarena/directModels.ts#L721-L739) strips one `lmarena/`, `lma/` or `arena/` prefix, accepts UUID-shaped strings as-is, otherwise resolves catalog/public/display names case-insensitively in source order. This proves a source catalog mapping, not that those UUIDs remain valid or that they are accepted by an image operation.
- [`imageGeneration.ts` at c71f006](https://github.com/cheaper-inference/OmniRoute/blob/c71f0065a7efe9230ec23b96a12253b050c4d7ad/open-sse/handlers/imageGeneration.ts#L910-L960) dispatches specialized formats and falls back to `handleOpenAIImageGeneration` for the unhandled `openai` format.
- [`openAiImageFetch.ts` at c71f006](https://github.com/cheaper-inference/OmniRoute/blob/c71f0065a7efe9230ec23b96a12253b050c4d7ad/open-sse/handlers/imageGeneration/openAiImageFetch.ts#L116-L175) uses ordinary `fetch`, POSTs the prepared body, and propagates caller cancellation / timeout. The OpenAI image path does not make it an Arena transport.
- The corresponding [OmniRoute chat executor at the manifest's pinned SHA](https://github.com/cheaper-inference/OmniRoute/blob/3a17f7e908308a217887a7617c2c793b95ea83c0/open-sse/executors/lmarena.ts) is chat code and does not establish an image contract.

No MaxAI session source pin or Arena image evidence was established. `native-maxai-image` is a separate, registered MaxAI provider bundle; its local attribution points to OmniRoute `c71f006`, while its public-bundle constants discovery is explicitly dynamic. Neither MaxAI session lineage nor MaxAI's image endpoint is evidence for LMArena image transport. No unpinned lineage has been filled in by assumption.

## What the references prove

**Pinned source behavior.** Arena image rows are placed in an OpenAI-shaped image registry, but `format: "openai"` routes to the generic OpenAI image handler. The advertised URL is Arena's `stream/create-evaluation` endpoint, which the source's own LMArena executor uses for chat. The image handler's generic request uses an OpenAI images body (`model`, `prompt`, `n`, `size`, `quality`, `response_format`, `style`) and generic auth handling; `authHeader: "cookie"` does not establish that a Cookie header is sent. The generic fetcher returns an OpenAI-style parsed response. This is a misrouted declaration, not a working Arena image protocol.

The source also contains the chat executor's Arena request envelope: random evaluation/message ids, `mode: "direct-battle"`, `modelAId` as an Arena UUID, `userMessage`, and `modality: "chat"`, with session cookie and AI-SDK SSE handling. It does **not** prove an image modality, image request fields, image event names/payloads, completion semantics, or result retrieval. The chat SSE parser is not evidence of image events.

**Local fork policy and integration at frozen input `0d4536d3fc125ba8eccd02d62d60fcc0b1e9fe06`.** The staged bundle under `open-sse/services/providerParity/native-lmarena-image/` is explicitly unregistered. `adapter.js` returns 400 for an unknown model and 501 for a recognized source catalog id before network or credential access; it is fail-fast protection, not a transport. `config.js` carries the 27 source catalog rows and their UUIDs plus source-like name resolution. Its comments and `contract.js` call the generic source wire a defect/evidence only. `registration.json` records `staged-unregistered`. The staged list is a July 9, 2026 static source scrape and must not be treated as current Arena discovery.

The working chat implementation is separate and must not be duplicated: [`open-sse/executors/lmarena.js`](../../../open-sse/executors/lmarena.js) sends only `modality: "chat"` to `create-evaluation`, uses `tlsFetchLMArena`, cookie auth, proxy scoping, billing dispatch and abort propagation. Its text SSE conversion does not implement image output. `open-sse/providers/registry/lmarena.js` exposes `serviceKinds: ["llm"]`. `open-sse/handlers/imageProviders/index.js` has neither `lmarena` nor `lma` in `IMAGE_ADAPTERS`; the fail-fast staged bundle is not imported. Thus actual image integration currently has no equivalent native transport; the image route's existing behavior for `lmarena` is unsupported-provider handling, not image generation.

The port report [`native-lmarena-image.md`](../port-reports/native-lmarena-image.md) records the same source mismatch and why enabling the staged fail-fast adapter would only change the diagnostic response. Its references and staged assertions are local research artifacts, not independent provider captures.

## Contract matrix

| Concern | Proven contract | Unresolved / prohibited inference |
|---|---|---|
| Endpoint | Source registry advertises `https://arena.ai/nextjs-api/stream/create-evaluation`; chat uses this endpoint. | No image endpoint or image operation on this URL is proved. |
| Auth | Source image registry says `apikey` plus header selector `cookie`; existing local chat takes the Arena session cookie. | Generic OpenAI image forwarding does not establish Cookie propagation. No image credential requirements, cookie scope, refresh, or challenge/recaptcha requirements are proved. |
| Model | Static source has 27 Image catalog rows and UUID mappings; resolver strips the three prefixes and accepts UUID-shaped input. | No mapping has been verified against live/current Arena. UUID acceptance by image-generation is unknown. Do not emit calls using these ids. |
| Request format | Generic source sends OpenAI image fields. Chat source envelope is as described above and explicitly `modality: "chat"`. | No valid image modality/envelope, prompt/edit fields, attachment encoding, dimensions, `n`, or model UUID behavior is established. |
| Response / SSE | Generic path expects OpenAI image JSON; chat path handles text-oriented AI-SDK SSE. | No image SSE event, payload, terminal event, output URL/base64 contract, or polling/download route is known. |
| Redirects / cancellation / deadlines | Generic OpenAI source fetch forwards abort and timeout; existing local chat uses its TLS transport, manual redirect only for validation, same-origin redirect behavior for request, and abort signal. | These are adjacent handlers' policies, not a native Arena image transport contract. Image redirect policy, cancel cutoff, timeout, and response size limits remain unknown. |
| Ownership / quota / replay | Generic source owns its generic request/response path. Local chat wraps dispatch in `withBillableDispatch`. Staged adapter makes no call and has no billing/quota effect. | Arena image submit ownership, quota accounting, accepted-job criteria, safe retry/replay behavior, and provider-side idempotency are unknown. Never replay a potentially accepted image submit by inference. |
| Cache / affinity | No image cache or affinity behavior is evidenced. | Cookie/session affinity, cached outputs, and cross-request reuse are unknown. |

## Compatibility and acceptance boundaries

The public-facing gateway shape may accept OpenAI `/v1/images/generations` input, but Arena compatibility is **not** proved by that request shape. The source catalog metadata and supported-size list are not evidence that the provider accepts OpenAI fields. The 501 staged response is deliberately not a supported-generation result. Keep the existing Arena chat path, model catalog, cookie capture, and provider auth policy unchanged. Do not register image models as working, do not add image aliases, and do not send the generic OpenAI body to `create-evaluation`.

A future implementation needs primary evidence for one complete successful image flow: a pinned source implementation that actually constructs/sends image requests, or an explicitly approved sanitized provider capture/reference including request envelope, auth, image SSE events/terminal semantics and output retrieval. It must also establish failure-after-submit behavior sufficiently to implement no-replay and accounting safely. No live provider/OAuth/API calls were made for this research.

## Successor write set

There is no valid CODE successor yet: the needed Arena image wire contract is absent. The smallest genuine bounded successor, after evidence and the coordinator's source-path ACK, is:

1. One new native image transport/adapter in `open-sse/services/providerParity/native-lmarena-image/` using only the newly proven endpoint and envelope; keep the current refusal path until then.
2. One changed physical unit file, `tests/unit/native-lmarena-image.test.js`, replacing only the fail-fast expectation with exact request/auth/SSE, cancellation, timeout, no-replay, accounting, and leak/refusal assertions supported by that evidence. Do not duplicate chat implementation or broad-test unchanged contracts.
3. Update this contract research disposition and the provider docs/catalog only if the implementation's public support boundary changes. Register `lmarena`/`lma` only after transport and its exact-file test are ready and independently reviewed.

No source write is authorized by this research work order. The report is ready to hand to the coordinator for path ACK and evidence sourcing.
