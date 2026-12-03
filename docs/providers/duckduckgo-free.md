# DuckDuckGo (free) web search

DuckDuckGo (free) (`duckduckgo-free`, alias `duckduckgo`) serves web search
(`POST /v1/search`) from the DuckDuckGo lite HTML page. It needs no key.

`ddg` and `ddgw` still name the separate DuckDuckGo AI Chat provider
(`duckduckgo-web`).

## Connect

No credential is required. A no-auth connection, when you add one, only
chooses the proxy and the account that usage is recorded against; nothing
secret is sent. Requests go only to `https://lite.duckduckgo.com/lite/`, and
redirects are refused.

The provider is fallback-only in the source registry: name it explicitly
(`"provider": "duckduckgo-free"` or `"duckduckgo"`), or put it in a combo.

## Request

Send `query` (at most 2,000 characters after whitespace is collapsed).
Optional: `max_results` (1 to 100, capped at 25, default 5) and
`search_type: "web"`. `country`, `language`, `time_range`, `offset`,
`domain_filter`, `content_options` and `provider_options` are refused before
anything is sent.

## Results and usage

Results come from the lite page's result links and snippets. Links that are
not public `http(s)` addresses are dropped. One request waits up to 10
seconds.

Usage is recorded once per success as one operation with unknown cost. An
anti-bot page, a deferred (202) answer or a 429 returns 429. A request whose
outcome is unknown (a server error, a timeout or cancellation after the send,
or a success that cannot be read) is recorded once with unknown cost and is
never retried on another account or combo member. Error messages never
include DuckDuckGo's own text.
