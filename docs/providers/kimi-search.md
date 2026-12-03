# Kimi search

Kimi Search (`kimi-search`, alias `moonshot`) serves web search
(`POST /v1/search`) through the Moonshot search tool API. The `kimi` chat
provider keeps its own chat-based search; `kimi` is not an alias here.

## Connect

**Dashboard → Providers → Kimi Search**, **Add Connection**, and paste a
Moonshot API key. The key is sent as `Authorization: Bearer <key>`, and only
to `https://api.moonshot.ai/v1/tools/search`. A base URL saved on the
connection does not change that host, and redirects are refused. Connection
proxy settings apply.

## Request

Send `query` (at most 2,000 characters, no control characters). Optional:
`search_type: "web"` and `max_results` (a positive integer, capped at 20,
default 5). Every other field is refused before anything is sent.

## Results and usage

Results drop any link that is not a public `http(s)` address. One request
waits up to 10 seconds.

Usage is recorded once per success with unknown cost; the response's
`search_cost_usd` is the list price for a non-empty answer, not a receipt. A
request whose outcome is unknown is recorded once and never retried on
another account or combo member.

A refused key returns 401 or 403. Spent credit returns 402 and marks only the
selected connection; a rate limit returns 429. Error messages never echo the
key or Moonshot's own text.
