# Z.AI search

Z.AI Coding Plan Search (`zai-search`) serves web search (`POST /v1/search`)
with the `web_search_prime` tool over an MCP session.

The existing GLM Coding provider (`glm`) keeps its own search on the same
endpoint, unchanged.

## Connect

A `zai-search` connection is used first; otherwise a **GLM Coding**
connection, then a **Z.AI** connection, since the coding-plan key covers
search. The key is sent as `Authorization: Bearer <key>`, and only to
`https://api.z.ai/api/mcp/web_search_prime/mcp`. A base URL saved on the
connection does not change that host, and redirects are refused. Connection
proxy settings apply.

## Request

Send `query`. Optional:

- `search_type`: `web`.
- `max_results`: 1 to 50 (default 5), applied to the returned list.
- `domain_filter`: at most 20 hostnames to include.

Excluded domains, `offset`, `country`, `language`, `time_range`,
`content_options` and `provider_options` are refused before anything is
sent.

## Results and usage

Each request opens a new MCP session (initialize, then the tool call); no
session is kept between requests or connections. Each step waits up to 10
seconds and the whole request up to 15 seconds.

Usage is recorded once per success with unknown cost. A tool call whose
outcome is unknown is recorded once and never retried on another account or
combo member. A tool error or unreadable tool text is a failure, not an
empty result. Error messages never echo the key or the provider's own text.
