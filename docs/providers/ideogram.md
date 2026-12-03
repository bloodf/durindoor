# Ideogram images

Ideogram (`ideogram`, alias `ideo`) serves image generation on
`POST /v1/images/generations` through a native adapter.

## Connect

Add an Ideogram connection with its API key. The key is sent as the raw
`Api-Key` header, and only to `https://api.ideogram.ai`. A base URL saved on
the connection does not change that host, and redirects are refused.
Connection proxy settings apply.

## Models

| Model | Operation |
| --- | --- |
| `ideogram/V_3` | `POST /v1/ideogram-v3/generate` (multipart, aspect ratio `16x9`) |
| `ideogram/V_2A` | `POST /generate` (JSON `image_request`, aspect ratio `ASPECT_16_9`) |

`ideo/V_3` and `ideo/V_2A` work too.

## Requests

- `prompt` is required. `size` may be omitted or `1792x1024`; any other size is
  refused, because both operations generate a 16:9 image.
- `n` from 1 to 10 sends one call per image within one 5-minute deadline (each
  call waits up to 2 minutes).
- `response_format` is `b64_json` (the default). `url`, binary output, masks,
  input images and streaming are refused before anything is sent.

Ideogram returns short-lived result URLs; DurinDoor downloads each one (public
HTTPS hosts only, at most 10 MiB, PNG/JPEG/WebP checked by content) and
answers with base64 images.

## Results and usage

Usage is recorded once per success on the selected connection, counted in
images with unknown cost.

A request whose outcome is unknown (a server error, a timeout or cancellation
after the send, a redirect, an answer from another origin, or a success without
a usable image) is recorded once on the selected connection with unknown cost.
It is never retried on another account, fallback model or combo member.
Cancelling stops the wait; it does not cancel work the provider already
started.

A refused key returns 401 or 403. Spent credit returns 402 and marks only the
selected connection; a rate limit returns 429 with its reset when the provider
gives one. Error messages never echo the key or the provider's own error text.
