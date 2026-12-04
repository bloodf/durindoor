# Alibaba native image

The existing Alibaba API-key connection (`alibaba`, public alias `ali`) also
serves native DashScope image generation. There is no new sign-in, connection
type or chat change: add one Alibaba API key in the dashboard and the same
selected connection is used for chat, native video and native image. Native
video on this identity is unchanged and is documented in
[Alibaba native video](./alibaba-video.md). `alibaba-cn` and the other
Alibaba-family ids are not served by this registration.

## Endpoint and models

Use `POST /v1/images/generations` with `model: "alibaba/qwen-image-3.0-pro"` (or
the `ali/` prefix) and a `prompt`. The dashboard catalog and `/v1/models/image`
list these five models for this identity:

- `qwen-image-3.0-pro`
- `qwen-image-2.0-pro-2026-06-22`
- `qwen-image-2.0`
- `z-image-turbo` (text only)
- `wan2.6-t2i` (text only)

The identity comes from the request's own provider prefix. Several identities
list the same image ids, so a bare model id never selects one of them, and a
prefix of an identity that does not list the id is refused before any call.

## Request

Accepted fields:

- `model`, `prompt` (required, up to 8192 characters)
- `n` from 1 to 10
- `size` as `WIDTHxHEIGHT` or `WIDTH*HEIGHT` with sides from 64 to 8192, sent
  upstream as `WIDTH*HEIGHT`. The source registry lists `1024x1024`,
  `1280x1280` and `2048x2048`.
- `image`, `image_url`, `imageUrls` or `image_urls`: at most 9 public HTTPS
  URLs, and only for models that take input images
- `negative_prompt`, `prompt_extend`, `watermark`, `seed`, `enable_sequential`,
  `thinking_mode`, `color_palette` (1 to 16 objects of strings or numbers)
- `response_format: "url"`, `stream: false`, `user` (accepted and not sent)

Refused before anything is sent: a raw `parameters` object, a model outside this
identity's list or prefixed with another identity, an empty prompt, a non-HTTPS,
private-host or `data:` input image, an input image for a text-only model,
`response_format: "b64_json"`, streaming, any other non-null field, and
`timeout_ms` or `poll_interval_ms` (the image endpoint reads no timeout or poll
option).

The answer is `{ created, data: [{ url }] }`. Result URLs must be public HTTPS
and are returned as they are; the gateway never downloads them.

## Regions, credentials and bounds

The key of the selected connection (`apiKey`, or `accessToken` when there is no
`apiKey`) is sent as `Authorization: Bearer <key>` and only to this identity's
fixed DashScope origin:

| Region | Origin |
| --- | --- |
| Global (Singapore), the default | `https://dashscope-intl.aliyuncs.com` |
| China (Beijing) | `https://dashscope.aliyuncs.com` |

A connection without a region uses Global. A region value that is not one of
the two regions, in any of its accepted spellings, is refused before the send,
and so is a custom base URL saved on the connection. A saved source chat preset
of this identity counts as no base URL, and the region still decides. Redirects
are never followed, so the key stays on the origin it was issued for. Connection
proxy settings apply.

One call is bounded by a 180 second submit deadline and a 240 second total
deadline, reads at most 1 MiB of response and 16 KiB of error text, and returns
at most 16 images. A caller disconnect stops the request.

## Failures and accounting

- 401 and 403 are passed through; the key is never quoted in an error.
- 402, or 400/403 with the vendor codes `Arrearage` or
  `AccessDenied.Unpurchased`, marks quota exhaustion on the selected connection
  only.
- 429 is a rate limit and carries the upstream `Retry-After`.
- A 5xx, a timeout, an abort after the send, an answer from another origin, or a
  2xx that cannot be read or carries no safe image is an uncertain outcome: it
  is recorded once as accepted work with unknown cost and is never resent, on
  this account or another.
- A successful call records the returned images, any token counts DashScope
  reported, and the numeric usage receipt. Cost stays unknown.

Verification uses closed mocks with synthetic keys; no live account calls are
made, and this page does not establish that any account can reach these models.
