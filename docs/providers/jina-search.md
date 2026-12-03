# Jina search

Jina Search (`jina-search`) serves web search (`POST /v1/search`) through
`s.jina.ai`. On `/v1/search` only, `jina` and `jina-ai` also name this
provider; everywhere else they still mean the Jina AI embedding provider.

## Connect

A `jina-search` connection is used first; otherwise a **Jina AI** connection
is used, since the same Jina key works for both. The key is sent as
`Authorization: Bearer <key>`, and only to `https://s.jina.ai/`. A base URL
saved on the connection does not change that host, and redirects are
refused. Connection proxy settings apply.

## Request

Send `query` (1 to 500 characters after normalization, no control
characters). Optional:

- `search_type`: `web`.
- `max_results`: a positive integer, capped at 50 (default 5).
- `country` (two letters) and `language` (two or three letters, with an
  optional short region).
- `offset`: 0 to 100, sent as Jina's page number.
- `time_range`: only `any`.

`domain_filter`, `content_options` and `provider_options` are refused before
anything is sent.

## Results and usage

Results drop any link that is not a public `http(s)` address. One request
waits up to 15 seconds.

Usage is recorded once per success with unknown cost; Jina's token count is
kept as a native unit. A request whose outcome is unknown is recorded once
and never retried on another account or combo member.

A refused key returns 401 or 403. Spent credit returns 402 and marks only the
selected connection; a rate limit returns 429. Error messages never echo the
key or Jina's own text.
