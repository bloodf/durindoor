# Nebius images

The existing Nebius connection (`nebius`) serves image generation on
`POST /v1/images/generations` through a native adapter. Chat and embeddings are
unchanged.

## Connect

Use the Nebius API key already saved on the connection. It is sent as
`Authorization: Bearer <key>`, only to
`https://api.tokenfactory.nebius.com/v1/images/generations`, and to
`https://api.studio.nebius.com/v1/images/generations` when the first host
answers 404 or 410. A base URL saved on the connection does not change those
hosts, and redirects are refused. Connection proxy settings apply.

## Models

Send `nebius/<model id>`. The catalog lists
`nebius/black-forest-labs/flux-schnell`; any other model id with a safe shape is
passed through unchanged. The OpenAI `/v1/images/edits` route is not offered
for Nebius.

## Requests

- `prompt` (at most 32,000 characters), `n` from 1 to 10, `size` as `WxH` with
  sides from 64 to 2048, short `quality` and `style` words.
- `response_format` `url` (the default) or `b64_json`; `output_format` `png`,
  `jpeg` or `webp`.
- Input images, masks, `background`, `output_compression`, `partial_images`,
  GIF or SVG output, streaming and any other field are refused before anything
  is sent.

One request waits up to 2 minutes for the submit and 3 minutes in total, and
the answer may be at most 40 MiB with at most 16 images. Result URLs must be
public HTTPS URLs.

## Results and usage

Usage is recorded once per success on the selected connection, counted in
images. Cost is unknown unless Nebius reports a priced usage block.

A request whose outcome is unknown (a server error, a timeout or cancellation
after the send, a redirect, an answer from another origin, or a success without
a usable image) is recorded once on the selected connection with unknown cost.
It is never retried on another account, fallback model or combo member.
Cancelling stops the wait; it does not cancel work the provider already
started.

A refused key returns 401 or 403. Spent credit returns 402 and marks only the
selected connection; a rate limit returns 429 with its reset when the provider
gives one. Error messages never echo the key or the provider's own error text.
