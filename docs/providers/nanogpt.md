# NanoGPT embeddings and images

The existing NanoGPT connection (`nanogpt`) serves text embeddings on
`POST /v1/embeddings` and text-to-image generation on
`POST /v1/images/generations`. Chat, its model list and its model discovery
are unchanged.

## Connection

Use the NanoGPT API key already saved on the connection. It is sent as
`Authorization: Bearer <key>`, and only to `https://nano-gpt.com/v1/embeddings`.
A base URL saved on the connection does not change that host, redirects are
refused, and the key is never refreshed.

## Models

| Model | Dimensions |
| --- | --- |
| `nanogpt/text-embedding-3-small` | 1536 |
| `nanogpt/text-embedding-3-large` | 3072 |

Send the `nanogpt/` prefix. A bare `text-embedding-3-small` keeps going to
OpenAI. Only these two ids are accepted for NanoGPT embeddings.

## Requests

- `input`: a string or 1 to 256 non-empty strings, each at most 20,000
  characters. Token arrays and structured inputs are refused.
- `encoding_format`: `float` (default) or `base64` (packed locally; NanoGPT is
  always asked for floats).
- `dimensions`: optional whole number from 1 to the model's width. It is
  forwarded, and every vector must come back at that width.

One request has a 60-second deadline for sending and reading the answer. A
request that may have been accepted (timeout, cancellation after sending, 5xx,
an unreadable answer) is recorded once on the selected connection and is never
retried on another account.

## Images

Send `nanogpt/<model id>`. The catalog lists `nanogpt/qwen-image`,
`nanogpt/z-image-turbo`, `nanogpt/chroma` and `nanogpt/hidream`; other model
ids with a safe shape are passed through. The key is sent as
`Authorization: Bearer <key>`, only to
`https://nano-gpt.com/api/v1/images/generations`, with the same host and
redirect rules as embeddings. Connection proxy settings apply. The OpenAI
`/v1/images/edits` route is not offered for NanoGPT.

- `prompt` (at most 32,000 characters), `n` from 1 to 10, `size` as `WxH` with
  sides from 64 to 2048, short `quality` and `style` words.
- `response_format` `url` (the default) or `b64_json`; `output_format` `png`,
  `jpeg` or `webp`.
- Input images (`image`, `image_url`, `image_urls`), masks, `background`,
  `output_compression`, `partial_images`, GIF or SVG output, streaming and any
  other field are refused before anything is sent.

One request waits up to 2 minutes for the submit and 3 minutes in total, and
the answer may be at most 40 MiB with at most 16 images. Usage is recorded
once per success, counted in images; cost is unknown unless NanoGPT reports a
priced usage block. A request whose outcome is unknown (server error, timeout
or cancellation after sending, redirect, unusable success) is recorded once on
the selected connection and never retried. Spent credit (402) marks only the
selected connection; 429 returns the provider's reset when it gives one.
