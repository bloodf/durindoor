# Xquik X search

Xquik (`xquik-search`, aliases `xquik` and `xquik_search`) searches X posts
through `POST /v1/search`.

## Connect

**Dashboard → Providers → Xquik X Search**, **Add Connection**, and paste an
Xquik API key. The key is sent as `x-api-key`, and only to
`https://xquik.com`. A base URL saved on the connection does not change that
host, and redirects are refused. Connection proxy settings apply.

Xquik is fallback-only: name it explicitly or put it in a combo.

## Request

Send `query` (at most 2,000 characters, no control characters). Optional:

- `search_type`: `x` (`web` is read as `x`; `news` is refused).
- `max_results`: a positive integer, capped at 20 (default 5).
- `time_range`: `hour`, `day`, `week`, `month` or `year`.
- `provider_options.queryType`: `Latest` (default) or `Top`. A connection
  may set the default with `providerSpecificData.queryType`.

`country`, `language`, `offset`, `domain_filter`, `content_options` and any
other field or option are refused before anything is sent.

## Results and usage

Each result links to the post on `https://x.com`; links from the response
are not used. Only one page is fetched. One request waits up to 15 seconds.

Xquik bills per returned post. Usage is recorded once per success with
unknown cost; the response's `search_cost_usd` is the registry estimate, not a
receipt. A request whose outcome is unknown (a server error, a timeout or
cancellation after the send, a redirect, or an unreadable success) is
recorded once and never retried on another account or combo member.

A refused key returns 401 or 403. Spent credit returns 402 and marks only the
selected connection; a rate limit returns 429. Error messages never echo the
key or Xquik's own text.
