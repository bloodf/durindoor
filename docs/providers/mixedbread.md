# Mixedbread AI

Mixedbread AI (`mixedbread`) is an embeddings-only API key provider. It has no
chat models. Requests go through `POST /v1/embeddings`.

## Connect

1. Open **Dashboard → Providers → Mixedbread AI** and choose **Add Connection**.
2. Paste an API key from your Mixedbread account and save.

The selected connection's key is sent as `Authorization: Bearer <key>`, and
only to `https://api.mixedbread.com/v1/embeddings`. A base URL saved on the
connection does not change that host, redirects are refused, and the key is
never refreshed.

## Models

| Model | Dimensions |
| --- | --- |
| `mixedbread/mixedbread-ai/mxbai-embed-large-v1` | 1024 |
| `mixedbread/mixedbread-ai/mxbai-embed-2d-large-v1` | 1024 |

Always use the `mixedbread/` prefix. The dashboard shows the short name
`mxbai`, but `mxbai/` is not a model prefix. The list is static; Mixedbread is
not asked for models.

## Requests

- `input`: a string or 1 to 100 non-empty strings, each at most 20,000
  characters. Token arrays and structured inputs are refused.
- `encoding_format`: `float` (default) or `base64` (packed locally).
- `dimensions`: omit it, or send `1024`. Reduced dimensions are refused.
- `prompt`, `normalized`, `truncation_strategy` and other fields are refused.

One request has a 60-second deadline for sending and reading the answer. A
request that may have been accepted (timeout, cancellation after sending, 5xx,
an unreadable answer) is recorded once on the selected connection and is never
retried on another account.
