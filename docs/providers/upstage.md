# Upstage embeddings

The existing Upstage connection (`upstage`) serves Solar text embeddings on
`POST /v1/embeddings`. Chat is unchanged.

## Connection

Use the Upstage API key already saved on the connection. It is sent as
`Authorization: Bearer <key>`, and only to `https://api.upstage.ai/v1/embeddings`.
A base URL saved on the connection does not change that host, redirects are
refused, and the key is never refreshed.

## Models

| Model | Dimensions | Use |
| --- | --- | --- |
| `upstage/embedding-query` | 4096 | search queries |
| `upstage/embedding-passage` | 4096 | documents to search |

The list is static and appears in `/v1/models/embedding`.

## Requests

- `input`: a string or 1 to 100 non-empty strings, each at most 20,000
  characters. Token arrays and structured inputs are refused.
- `encoding_format`: `float` (default) or `base64` (packed locally).
- `dimensions`: omit it, or send `4096`. It is never forwarded.
- `input_type` and other fields are refused; pick the query or passage model
  instead.

One request has a 60-second deadline for sending and reading the answer. A
request that may have been accepted (timeout, cancellation after sending, 5xx,
an unreadable answer) is recorded once on the selected connection and is never
retried on another account.
