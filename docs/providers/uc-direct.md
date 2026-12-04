# UC Direct

UC Direct (`uc-direct`, alias `ucd`) is the metered developer API at
`https://api.uncensored.com/api/v1`. Save a `uai_sk_live_...` key; it is sent
raw in the `X-api-key` header. Chat completions use the existing transport and
the live `/api/v1/models` catalog. This page covers the native image and video
kinds. The retired consumer-app persona surface is not used.

## Images

Use `uc-direct/<model>` or `ucd/<model>` with `POST /v1/images/generations`.
Models: `model-dev`, `model-pro`, `model-1.1`, `model-1.2`, `seedream-v4.5`,
`seedream-v5`, `flux-2`, `flux-2-pro`, `lustify-v7`, `nano-banana`,
`nano-banana-2`, `nano-banana-pro`, `nano-banana-ultra`, `gpt-image`,
`gpt-image-2`, `realism`, `realism-2`, `z-image-turbo`, `prefect-pony-xl`,
`wan-2.6`, `wan-2.7-text-to-image` and `wan-2.7-text-to-image-pro`. Several of
these ids also exist under other providers, so always use the `uc-direct/` or
`ucd/` prefix.

The adapter sends one `POST https://api.uncensored.com/api/v1/images/generations`
with `{ model, prompt, n, size? }`. `prompt` is required (at most 32,000
characters), `n` is 1 to 4 and `size` must look like `1024x1024`.
`response_format` may be `url` (default) or `b64_json`; it filters the
returned items and is not sent upstream. Streaming, input images, persona
options and unknown fields are refused. The call has a 120-second deadline.

## Video

Use `uc-direct/<model>` or `ucd/<model>` with `POST /v1/video/generations`.
Text-only: `t2v-turbo`, `t2v-standard`. Need one input image: `i2v-turbo`,
`i2v-standard`, `i2v-pro`, `i2v-sora`, `i2v-sora-pro`. Either: `cosmos-predict`,
`av-gen`, `ltx-distilled`, `seedance-2.0`, `seedance-2.0-fast`, `happyhorse`.

The adapter submits once to `https://api.uncensored.com/api/v1/videos/generations`
with `{ model, prompt, size?, aspect_ratio?, resolution?, duration?, image? }`.
Give the input image as `image`, `image_url`, `input_image` or `media` (a
`data:image/...;base64` URL or a public https URL). Only `n: 1` and
`response_format: "url"` are supported. The adapter then polls the returned
`status_url` every 3 seconds. That URL is followed only under
`https://api.uncensored.com/api/v1/videos/`. The whole job has a 300-second deadline. The
response is `{ data: [{ url, format: "mp4", request_id? }] }`; the video is
never downloaded. `/v1/videos` async jobs are not available for UC Direct.

## Safety and accounting

Connection base URLs are ignored; connection proxy settings apply. Redirects
are refused, cancellation aborts the request, and nothing is resent. A send
whose outcome is unknown, a 5xx answer, or a successful answer without a usable
result records accepted-job accounting with unknown cost. Successes record the
images or the one video returned; UC credit charges are not converted to a cost.
402 (and quota codes) marks the connection out of funds, 403 is moderation or
key scope, and 429 keeps bounded Retry-After evidence. Upstream error bodies and
keys are never returned to callers.
