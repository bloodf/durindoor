# Vertex AI embeddings

The existing Vertex AI connection (`vertex`, alias `vx`) serves text
embeddings on `POST /v1/embeddings` through the Vertex AI `predict` API. Chat
and the media kinds in [Vertex AI native media](./vertex-media.md) are
unchanged.

## Connection

Embeddings need a **service account JSON key** in the connection's API Key
field. DurinDoor signs a token request with that key for each embeddings
request and does not cache the token. Other credentials are refused with `400`
before anything is sent: authorized-user (ADC) JSON, a pasted OAuth token, an
Express API key, and machine credentials (ambient ADC, metadata server or
files on disk).

The project is the key's `project_id`. The location is the connection's
`location`, or its legacy `region` when `location` is empty, otherwise
`us-central1`. If both are set and differ, the request is refused until the
connection is fixed. Location `eu` uses `aiplatform.eu.rep.googleapis.com`;
every other location uses `aiplatform.googleapis.com`. Redirects are refused.

## Models

| Model | Default dimensions |
| --- | --- |
| `vertex/text-embedding-005` | 768 |
| `vertex/text-multilingual-embedding-002` | 768 |
| `vertex/gemini-embedding-001` | 3072 |

`vx/<model>` works the same way. The list is static.

## Requests

- `input`: a string or 1 to 250 non-empty strings. Token arrays, structured
  and multimodal inputs are refused.
- `encoding_format`: `float` (default) or `base64` (packed locally).
- `dimensions`: optional positive whole number, sent as
  `outputDimensionality`. Every vector must come back at that width.

Every input is sent with task type `RETRIEVAL_QUERY`. Text models take the
batch in one call; `gemini-embedding-001` is sent one input at a time. Token
signing and every call share one 60-second deadline. Vertex returns no token
counts here, so usage is marked missing and cost is unknown.

A request that may have been accepted (timeout, cancellation after sending,
5xx, an unreadable answer, or any failure after part of a batch succeeded) is
recorded once on the selected connection and is never retried on another
account.
