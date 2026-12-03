# Codex web search

Codex web search (`codex-search`, alias `codex_search`) answers
`POST /v1/search` with a Codex (ChatGPT) Responses turn that must call the
`web_search` tool. It is separate from the `codex` chat provider, which is
unchanged; `codex` is not a search alias.

## Connect

No separate key is needed. A `codex-search` connection is used first when
one exists; otherwise a connected **Codex** account is used. The account's
token is sent as `Authorization: Bearer`, with its ChatGPT account id when it
has one, and only to `https://chatgpt.com/backend-api/codex/responses`.
Redirects are refused. Connection proxy settings apply.

Search failures cool the account only for search (`websearch:codex`); Codex
chat traffic on the same account is not blocked or cleared.

Codex search is fallback-only: name it explicitly or put it in a combo.

## Request

Send `query` (at most 2,000 characters). Optional:

- `search_type`: `web` or `news`.
- `max_results`: a positive integer, capped at 10 (default 5).
- `time_range` (`any`, `day`, `week`, `month`, `year`) and `domain_filter`
  (at most 20 hostnames). These are hints in the instructions, not hard
  filters.
- `provider_options.model` and `provider_options.reasoning_effort` (`low`,
  `medium`, `high`, `xhigh`; `minimal` and `none` become `low`).

`country`, `language`, `offset`, `content_options`, a base URL and any other
field are refused before anything is sent.

## Results and usage

Only rows backed by a source or citation the turn reported are returned, and
only with public `http(s)` links. One request waits up to 60 seconds.

Each search spends Codex subscription quota. Usage is recorded once per
success with the turn's token counts and unknown cost. A request whose
outcome is unknown is recorded once and never retried on another account or
combo member. Error messages never echo the token or the provider's own text.
