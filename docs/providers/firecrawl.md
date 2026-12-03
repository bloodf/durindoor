# Firecrawl web search

Firecrawl (`firecrawl`) serves web search (`POST /v1/search`) next to the
existing web fetch (`POST /v1/web/fetch`) on the same connection.

## Connect

Use the existing Firecrawl connection: **Dashboard → Providers → Firecrawl**,
**Add Connection**, and paste a Firecrawl API key. For search the key is sent
as `Authorization: Bearer <key>`, and only to
`https://api.firecrawl.dev/v2/search`. A base URL saved on the connection or
in `provider_options` does not change that host, and redirects are refused.
Connection proxy settings apply. Self-hosted Firecrawl (`firecrawl_custom`)
stays fetch-only.

## Request

Send `query` (at most 2,000 characters after normalization). Optional:

- `search_type`: `web` or `news`.
- `max_results`: 1 to 100 (default 5).
- `time_range`: `any`, `day`, `week`, `month` or `year`.
- `country` (two letters) and `language`.
- `domain_filter`: at most 50 hostnames; a leading `-` excludes one.

`offset`, `content_options` and `provider_options` are refused before
anything is sent.

## Results and usage

Results drop any link that is not a public `http(s)` address. One request
waits up to 15 seconds (the shared search budget).

Firecrawl charges per started block of ten results. Usage is recorded once
per success as that block count, priced at the registry list price as an
estimate; `creditsUsed` is kept as native credits. A request whose outcome
is unknown is recorded once and never retried on another account or combo
member.

A refused key returns 401 or 403. Spent credit returns 402 and marks only the
selected connection; a rate limit returns 429. Error messages never echo the
key or Firecrawl's own text.
