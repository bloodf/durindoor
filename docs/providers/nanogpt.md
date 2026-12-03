# NanoGPT embeddings

The existing NanoGPT connection (`nanogpt`) serves text embeddings on
`POST /v1/embeddings`. Chat, its model list and its model discovery are
unchanged.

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
