# Amazon Bedrock embeddings

The existing Amazon Bedrock connection (`bedrock`, short alias `br`) serves
text embeddings on `POST /v1/embeddings` through Bedrock's native InvokeModel
API. Chat, its regions and its three credential modes are unchanged.

## Connection

Embeddings need a connection that holds a **Bedrock API key** in the API Key
field. That key is sent as `Authorization: Bearer <key>`. Connections that use
static AWS keys (an Access Key ID is set) or an AWS profile/SSO login keep
working for chat, but embeddings refuse them with `400` before anything is
sent; the AWS secret is never sent as a bearer token.

The request goes to
`https://bedrock-runtime.<region>.amazonaws.com/model/<model>/invoke`. The
region is the connection's region, otherwise the region in its saved base URL,
otherwise `us-east-1`. Redirects are refused.

## Models

| Model | Default dimensions | `dimensions` accepted |
| --- | --- | --- |
| `bedrock/amazon.titan-embed-text-v2:0` | 1024 | 256, 512, 1024 |
| `bedrock/amazon.titan-embed-text-v1` | 1536 | 1536 |
| `bedrock/amazon.titan-embed-image-v1` | 1024 | 256, 384, 1024 |
| `bedrock/cohere.embed-v4:0` | 1536 | 256, 512, 1024, 1536 |
| `bedrock/cohere.embed-english-v3` | 1024 | 1024 |
| `bedrock/cohere.embed-multilingual-v3` | 1024 | 1024 |

`br/<model>` works the same way. Only these ids are accepted for embeddings;
inference profiles are not used.

## Requests

- `input`: a string or 1 to 96 non-empty strings, each at most 20,000
  characters. Text only: images, URLs and token arrays are refused.
- `encoding_format`: `float` (default) or `base64` (packed locally).
- `input_type` (Cohere models only): `search_document` (default),
  `search_query`, `classification` or `clustering`.
- `normalize` (Titan Text v2 only): a boolean.

Titan models take one input per call, so a batch is sent one input at a time.
Cohere models take the whole batch in one call. All calls for one request share
a 60-second deadline. Bedrock's `inputTextTokenCount` is recorded as usage when
it is returned; otherwise usage is marked missing and cost is unknown.

A request that may have been accepted (timeout, cancellation after sending,
5xx, an unreadable answer) is recorded once on the selected connection and is
never retried on another account.
