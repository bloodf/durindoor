# Fireworks image provider contract research

**Research result: DONE_WITH_CONCERNS. Do not activate. No activation CODE successor.**

Checked 2026-12-03 at local base `0d4536d3fc125ba8eccd02d62d60fcc0b1e9fe06`. Issue #2034.

Fireworks' own [changelog](https://docs.fireworks.ai/updates/changelog) has an entry dated **2026-06-10**: "Audio inference and image generation are deprecated."
It gives no shutdown date, replacement or product scope (serverless or dedicated). Client code still describes three wire shapes, recorded below, but that does not
show that Fireworks serves them today. This corrects the picture in the [2026-11-27 port report](../port-reports/native-fireworks-image.md), which does not
mention the announcement and found "no explicitly retired/unsupported row".

No Fireworks API, account, key, OAuth, browser or paid call was made. Public docs, pages, repositories and packages were read; downloaded code was not executed.
Synthetic fixtures in the local tests are not provider proof.

## Source pins

| Source | Pin and path | License | What it establishes |
| --- | --- | --- | --- |
| OmniRoute | `cheaper-inference/OmniRoute` [`c71f0065a7efe9230ec23b96a12253b050c4d7ad`](https://github.com/cheaper-inference/OmniRoute/tree/c71f0065a7efe9230ec23b96a12253b050c4d7ad) | MIT (`LICENSE`) | What the reference gateway sends |
| Vercel AI SDK | `vercel/ai` `52a423fb060fb6526ca0d53655c2508aa33f3564`, `packages/fireworks/src/`; the image model, image API and model catalog files match npm `@ai-sdk/fireworks@3.0.103` byte for byte | Apache-2.0 | Third-party client wire shapes |
| Fireworks Python SDK, old | PyPI [`fireworks-ai==0.19.20`](https://pypi.org/project/fireworks-ai/0.19.20/) (2025-10-17), `fireworks/client/image.py`, `image_api.py`, `api_client.py` | MIT | First-party client wire shape for `image_generation` |
| Fireworks docs | `updates/changelog.md`, SHA-256 `46289c62…6238c`; `llms.txt`, `4ece4669…dfd6d`; `guides/inference-error-codes.md`, `b76a4a19…462d5` | Not stated | Deprecation, error codes |
| apicity (independent) | `justintanner/apicity` [`fc2d2ae85d3715f1b7ac385c68fe83cc07878ef3`](https://github.com/justintanner/apicity/blob/fc2d2ae85d3715f1b7ac385c68fe83cc07878ef3/packages/provider/fireworks/CHANGELOG.md), merged [PR 638](https://github.com/justintanner/apicity/pull/638) | MIT | Someone else's reported probe results |

Artifact SHA-256: wheel `9a89220c11138c0e9ac2e1b7f93e581e3ffcf7515511419c14e3ff1f23da8aee`; npm tarball `adfc5c4e67d26c8d8dcdeba95fe4caacf6ebfa5e6f7ff00e38d7d18e32f3b464`.

The Bedrock pin (`3a17f7e9…`) and the unpinned MaxAI session provenance belong to other research units and play no part here.

## Availability evidence

- **First-party, announced:** the 2026-06-10 deprecation above. The current `llms.txt` index lists no image generation page.
- **Third-party, not reproduced:** apicity reports that on 2026-11-05 a valid-key request with an empty body returned 404 "Model not found, inaccessible, and/or not deployed" on its
  `workflows.textToImage`, `kontext` and `getResult` routes, for `flux-1-dev-fp8`, `flux-1-schnell-fp8`, `flux-1-schnell`, `flux-1-dev-controlnet-union`, `flux-kontext-pro` and
  `flux-kontext-max`, the same answer as a made-up model. It also reports `flux-kontext-pro` returning 200 on 2026-04-16. Its entry does not report an `image_generation` (SDXL) probe.
- **Public model library, observed:** `https://app.fireworks.ai/models/fireworks/<name>` answers HTTP 200 with the title "Model not found" for all five names below, as it does for a
  made-up name. The `glm-5p2` control resolves. `fireworks.ai/models/fireworks/<name>` returned 404 for all five and for a made-up name, and 200 for two text models.
  An anonymous page does not show account entitlement or dedicated deployment support.
- A separate public page exists for `flux-1-schnell` (no `-fp8`), marked `supportsServerless: false`. It is not one of the five rows and is not an alias for one.

## Reference gateway behavior (OmniRoute, source only)

| Item | Source behavior |
| --- | --- |
| Registration | `open-sse/config/imageRegistryData.ts:364-378`: id `fireworks`, API key as Bearer, format `openai`, sizes `1024x1024`, `512x512` |
| Endpoint | POST `https://api.fireworks.ai/inference/v1/images/generations` |
| Request | `open-sse/handlers/imageGeneration.ts:1398-1457`: JSON `{model,prompt}` plus prepared output options and caller `n`, `size`, `quality`, `response_format`, `style` |
| Model ID | `imageRegistry.ts:123-153` strips the `fireworks/` prefix and the handler sends the rest unchanged. The chat `modelIdPrefix` (`providers/registry/fireworks/index.ts`, `tests/unit/fireworks-model-id-prefix.test.ts`) is not applied |
| Editing | `image_url` is added only for allow-listed names (`imageGeneration.ts:193-198`, `1446-1449`); the list has bare Kontext names, so none of the five rows match |
| Response | `handlers/imageGeneration/openAiImageFetch.ts:53-99`: needs `data[]` with `url` or `b64_json`; an empty 2xx becomes 502 |
| Cancel and deadline | `openAiImageFetch.ts:116-157`: deadline covers headers and body; caller abort returns 499 only when the long-jobs option passes a signal (`imageGeneration.ts:1489-1493`) |
| Redirects | `fetch` is called with no `redirect` option |
| Replay | No `fallbackUrl` for this row. `src/sse/services/imageCredentialRetry.ts` tries another account only on 401, an explicit `retryable` result, or an Antigravity quota case |

Neither Fireworks client below, nor any Fireworks page read here, uses `/images/generations` for images. The URL, the `{model,prompt,size,n}` body and the `data[]` answer remain unproven for Fireworks.

## Client wire shapes (historical or unverified, never dispatch targets)

Base `https://api.fireworks.ai/inference/v1`, `Authorization: Bearer <key>`. `{id}` is the full `accounts/fireworks/models/<name>`.

| Family | Submit | Request | Success answer |
| --- | --- | --- | --- |
| FLUX workflows | POST `/workflows/{id}/text_to_image` | JSON `prompt`, `aspect_ratio`, `seed`, `samples`, provider options | Raw image bytes |
| Kontext async | POST `/workflows/{id}` | Same, plus `input_image` data URI for editing | `{request_id}`, then poll |
| Kontext result | POST `/workflows/{id}/get_result` | `{id: request_id}` | `{id,status,result:{sample?}\|null}`; `sample` is a URL, downloaded separately |
| Legacy diffusion | POST `/image_generation/{id}` | JSON `prompt`, `width`, `height`, `samples`, `steps`, `cfg_scale`, `seed`, provider options | Raw image bytes |

AI SDK evidence (`fireworks-image-model.ts`, `fireworks-model-catalog.ts`, `fireworks-image-api.ts`):

- URL families: lines 30-52. Catalog lines 666-721 assigns FLUX dev and schnell to workflows, Kontext pro and max to async, SDXL and four other models to `image_generation`.
- Body: lines 185-193 (`width` and `height` are strings split from `size`). One image per call and one input image; no masks.
- Options: `guidance_scale`, `num_inference_steps`, `output_format` (`jpeg`/`png`), `webhook_url`, `webhook_secret`, `prompt_upsampling`, `safety_tolerance` (0-6), `cfg_scale`, `steps`; unknown keys pass through.
- Polling, lines 298-372: every 500 ms for at most 120 s. `Ready` needs `result.sample`; `Error` and `Failed` throw; **every other status, including moderation and not-found strings, keeps polling**.
- Result download, lines 267-282: URL validation on, credentials limited to the API origin.
- Cancellation: the caller's signal reaches submit, poll and download. The 120 s timer covers polling only.
- Not set here: submit or download deadline, idempotency key, `redirect` option. Helper internals were not read.
- Unlisted IDs default to the workflows family (lines 755-768). Do not copy that default.

Fireworks Python SDK evidence:

- `text_to_image` and `image_to_image` use `{base}/image_generation/accounts/{account}/models/{model}`; editing appends `/image_to_image` as multipart with `init_image`.
- `samples == 1`: `Accept: image/png` or `image/jpeg`, binary body, `finish-reason` header. More samples: `Accept: application/json`, array of `{base64, finishReason}`, PNG only.
- The serialized text body carries nulls and a default `model: "stable-diffusion-xl-1024-v1-0"` even when the URL names another model.
- Default timeout 600 s. `follow_redirects` is not set. Default model is SDXL; this release has no workflows or Kontext methods in `image.py`.

The old Fireworks SDK and the AI SDK agree on the SDXL path. The workflow and Kontext rows rest here on third-party code plus the historical indexed pages summarized in the port report.

## The five source rows

All five stay in `FIREWORKS_IMAGE_MODELS` as inventory. None is supported or advertised.

| OmniRoute ID | Nearest client-code identity | Identity match | Family in client code | Disposition |
| --- | --- | --- | --- | --- |
| `accounts/fireworks/flux-kontext-max` | `accounts/fireworks/models/flux-kontext-max` | No (`models/` missing) | Async | Unsupported here: deprecated service, no alias proof |
| `accounts/fireworks/flux-kontext-pro` | `accounts/fireworks/models/flux-kontext-pro` | No | Async | Same |
| `accounts/fireworks/flux-1-schnell-fp8` | `accounts/fireworks/models/flux-1-schnell-fp8` | No | Workflows | Same |
| `accounts/fireworks/models/flux-1-dev-fp8` | Same string | Yes | Workflows | Deprecated service; third-party 404 |
| `accounts/fireworks/models/stable-diffusion-xl-1024-v1-0` | Same string | Yes | `image_generation` | Deprecated service; no current probe evidence |

Do not add `models/`, accept bare names or map to `flux-1-schnell`. Similar IDs under `black-forest-labs`, `kie`, `huggingface` or `cloudflare-ai` belong to those providers.

## Local seams at the exact base

- **Staged only.** `open-sse/services/providerParity/native-fireworks-image/` is imported by `tests/unit/native-fireworks-image.test.js` and `tests/unit/fireworks-image-source-contract.test.js`; no `src/` or other `open-sse/` module imports it.
- `image.js:11-31` refuses every request with 400 before reading credentials. `config.js:15-17` has a null URL and an empty supported list. `registration.json` has `activationAllowed: false`.
- `open-sse/handlers/imageProviders/index.js:43-131` has no `fireworks` key or alias.
- `open-sse/providers/registry/fireworks.js` declares only `llm` and `embedding`, with no `imageConfig` or image row. `docs/providers/catalog.mdx:154` lists the provider.
- A request for an unregistered ID such as `fireworks/accounts/fireworks/models/flux-1-dev-fp8` passes `imageModelKindError` (`src/sse/handlers/imageModelKind.js:10-27`).
  Account selection (`src/sse/handlers/media/pipeline.js:111-116`) happens before `imageGenerationCore.js:178-183` returns "does not support image generation". Account health effects of that path were not exercised.
- `http.js` already holds fixed-origin, deadline, bounded-read, redirect-detection, status-mapping and accepted-job helpers. No production request uses them. A caller of `boundedFetch` must still set `redirect: "manual"`.

There is no wired equivalent. The staged refusal is the correct current behavior.

## Contract status

| Area | Proven today | Fork rule for any future implementation |
| --- | --- | --- |
| Endpoint and format | None for current service | Only a source-established family per exact ID; no fallback route |
| Auth and owner | Bearer API key | Selected connection's key only, to `https://api.fireworks.ai`; submit, poll and download stay on that connection; ignore connection base URL |
| Redirects | Not specified by Fireworks | Manual mode, refuse, never forward the key |
| Cancellation and deadline | Client behavior only | Abort every stage; one whole-call deadline (staged value 180 s); client abort causes no cooldown |
| Result | Client code: bytes, or `result.sample` URL | Bound size; return `b64_json` for bytes; URL only if public HTTPS; CDN downloads, if any, carry no key |
| Quota and errors | Generic inference codes: 400, 401, 402, 403, 404, 408, 412, 413, 429, 5xx | Keep bounded `Retry-After`; no upstream text; a model or route 404 must not disable chat or embeddings on the account |
| Replay | No idempotency contract | Never replay a billable submit; uncertain outcome records unknown-cost accepted job |
| Cache | None | No prompt, image or job cache; never expose or share `request_id` across owners |
| Billing | No current image price found | Cost stays unknown |

## Remaining unknowns

1. Whether any image route still answers for any account. Deprecated does not by itself mean removed.
2. Whether the deprecation covers dedicated or on-demand deployments.
3. Shutdown date and replacement; none was published in the entry read.
4. Current state of `image_generation` and SDXL.
5. Kontext status strings, result URL host and lifetime, billing point and cancellation of an accepted job.
6. Current request limits, response headers and per-image price.
7. Provenance of the five OmniRoute IDs and its `/images/generations` URL; no upstream citation was found at the pinned registry row.
8. Contents of the archived API reference pages. The Wayback availability API reports snapshots (`20260614133802` text-to-image, `20260722050630` Kontext submit,
   `20260416203148` Kontext result), but their contents were not read. They would be historical evidence only.

## Successor and boundaries

**Activation: no CODE successor.** Required missing input: a first-party Fireworks statement, later than 2026-06-10, that image generation is offered, naming the product scope,
exact model IDs, method and path, request and response formats, poll states where used, errors and billing. A client library that still contains the route is not enough.

**Optional evidence refresh**, only after coordinator path ACK, with behavior unchanged:

- `open-sse/services/providerParity/native-fireworks-image/registration.json`: record the deprecation, new check date and sources.
- `open-sse/services/providerParity/native-fireworks-image/config.js`: update the evidence comment only.
- `tests/unit/fireworks-image-source-contract.test.js`: match the new date and source count, keep every refusal assertion; run only this exact file.
- `internal/docs/port-reports/native-fireworks-image.md`: record the deprecation and correct the earlier conclusion.

If the missing input ever arrives, scope a new private unit around the proven families: the staged module's `config.js`, `http.js`, `image.js`, `index.js` and `registration.json`,
both unit tests and the port report. Registration is separate and shared: `imageProviders/index.js`, the Fireworks registry entry, generated indexes, `docs/providers/catalog.mdx`
and accounting. It needs its owners' approval.

Compatibility and acceptance:

- Existing Fireworks chat, embeddings, validation, model discovery and stored keys stay unchanged.
- `/v1/images/generations` and `/v1/images/edits` gain no Fireworks capability; the dashboard shows no Fireworks image kind or model.
- Removing the five rows or the staged module is an owner decision, not part of this research.
- Acceptance of a refresh is source review plus the exact unit file. Neither it nor closed mocks qualify live service.
