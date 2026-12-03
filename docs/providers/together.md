# Together AI rerank

Together AI (`together`) is a chat provider whose existing API-key connection also
serves native rerank. Chat, image, video, speech and transcription keep their existing transports.

## Connect

1. Open **Dashboard → Providers → Together AI** and choose **Add Connection**.
2. Paste an API key from https://api.together.xyz/settings/api-keys and save.

The selected connection's key is sent as `Authorization: Bearer <key>`, and
only to `https://api.together.xyz`. A base URL saved on the connection does not change that
host for rerank, and redirects are refused. Connection proxy settings apply.

## Models

| Kind | Endpoint | Models |
| --- | --- | --- |
| Rerank | `POST /v1/rerank` | `together/Salesforce/Llama-Rank-V2` |

`/v1/models/rerank` lists these rows. The chat model list from Together AI's
`/v1/models` is unchanged and never adds rerank rows. Other rerank models can
be named as `together/<organization>/<model>`; they are sent as given, with no
claim about what they support. A listed model of another kind is refused on
the rerank route.

## Rerank

Send `model`, `query` and `documents` (strings or `{ text }` objects, up to
1,024; the query and each document at most 20,000 characters). Optional:
`top_n` (1 to the number of documents, default all) and `return_documents`
(boolean, default true). The request goes to `https://api.together.xyz/v1/rerank`.
Any other field, such as `rank_fields`, structured documents, media or
`stream`, is refused before anything is sent.

The gateway checks Together AI's results, sorts them by score and returns
`{ id, model, results: [{ index, relevance_score, document? }], usage? }`.
Document text comes from the request, not from the upstream answer. `usage`
appears only when Together AI returns numeric token or cost fields; no billed or
search units are invented.

## Deadlines, results and usage

A rerank request allows 30 seconds, including the body read. Successful
answers are capped at 8 MiB and error bodies at 16 KiB. Usage is recorded once
per success on the selected connection, with unknown cost unless Together AI
reports one.

A request whose outcome is unknown (a server error, a timeout, a cancellation
after the send, an answer from another origin, or a success without a usable
result) is recorded once on the selected connection and is never retried on
another account, model, fallback model or combo member. No credential is
refreshed or rewritten. A refused key returns 401; a spent balance returns 402
and marks only the selected connection, so another connection can still serve
the next request; a rate limit returns 429 with its reset when given. Error
messages never echo the key or Together AI's error text.
