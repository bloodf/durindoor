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

## Model discovery

`GET /api/providers/<connection id>/models` lists what a stored Bedrock
connection can see in its region: text foundation models and system-defined
inference profiles. It uses the read-only control-plane operations
`ListFoundationModels` and `ListInferenceProfiles` on
`https://bedrock.<region>.amazonaws.com`, so the identity needs
`bedrock:ListFoundationModels` and `bedrock:ListInferenceProfiles`. Nothing is
invoked.

The response is `{ provider, connectionId, models, source: "provider_api" }`,
plus `warning` when the inference profile list failed for a reason other than
authorization, timeout, cancellation or a refused redirect; the foundation
models are then still returned. Each model has `id`, `name`, `source`
(`foundation` or `inference_profile`), `provider`, `supportsStreaming` and
`supportsVision`; a value AWS did not report is `null`.

A listed model is a description only. It is not added to the model registry or
the embedding allowlist, model auto-sync does not cover Bedrock, and a listing
does not show that the account may invoke the model.

### Credentials and routes

| Connection | Discovery |
| --- | --- |
| Bedrock API key | Sent only as `Authorization: Bearer`. A stored session token is refused. |
| Static AWS keys | SigV4. Temporary `ASIA...` keys need their session token. |
| AWS profile or SSO | SigV4, only on a direct route. |

API key and static key requests use the connection's proxy, relay or strict
pool settings. Profile credentials are resolved by the AWS SDK outside that
route, so a profile connection whose route is a proxy, a relay, a strict pool
or an environment proxy is refused with `ProfileRouteUnsupported`.

`canDiscoverModels` in the provider list reports these rules from stored fields
without a request. It also reports `false` for a profile connection bound to a
proxy pool outside the `direct` and `legacy` proxy modes, because the flag does
not read the pool.

The dashboard playground loads this list for every active connection whose flag
is `true`.

### Limits and errors

One discovery has a 30-second deadline, reads at most 2 MiB per response and 10
pages of 100 inference profiles, refuses redirects and makes one attempt per
request. There is no cache and no fallback to another account. Cancelling the
request cancels discovery, but it cannot stop an AWS profile's own SSO or
`credential_process` work.

A failure returns `{ error, code }` with a fixed message and no model list:
`401` or `403` for refused or unresolvable credentials, `402` or `429` for
quota and throttling, `400` or another `4xx` for configuration, `499` for a
cancelled request, `504` for a timeout and `502` otherwise.
