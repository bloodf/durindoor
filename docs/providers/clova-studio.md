# Naver CLOVA Studio embeddings

The existing Naver CLOVA Studio connection (`clova-studio`, alias `clova`)
serves text embeddings on `POST /v1/embeddings` through the CLOVA Studio
Embedding v2 API. Chat is unchanged.

## Connection

Use the CLOVA Studio API key already saved on the connection. It is sent as
`Authorization: Bearer <key>`, and only to
`https://clovastudio.stream.ntruss.com/v1/api-tools/embedding/v2`. A base URL
saved on the connection does not change that host, redirects are refused, and
the key is never refreshed.

## Model

| Model | Dimensions |
| --- | --- |
| `clova-studio/clova-embedding-v2` | 1024 |

The list is static and appears in `/v1/models/embedding`.

## Requests

- `input`: a string or 1 to 64 non-empty strings, each at most 20,000
  characters. Token arrays and structured inputs are refused.
- `encoding_format`: `float` (default) or `base64` (packed locally).
- `dimensions`: omit it, or send `1024`. It is never forwarded.

CLOVA embeds one text per call, so a batch is sent one input at a time, in
order. Each call has a 30-second deadline and the whole request has 120
seconds. An answer whose `status.code` is not `20000` is a failure even on
HTTP 200. Usage is the sum of the returned `inputTokens`; cost is unknown.

If a call fails after earlier calls succeeded, or a sent call times out or is
cancelled, the request is recorded once on the selected connection and is
never retried on another account.
