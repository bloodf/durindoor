# OmniRoute #19682 — DeepSeek search and fetch: provider scope parity

Read-only, source-only verification. No issue, PR, live provider call, install, generated file, public registration or merge was made, and no frozen head was altered.

## Identity and drift

| Item | Value | Evidence |
| --- | --- | --- |
| Source repository | `cheaper-inference/OmniRoute` | `gh api repos/cheaper-inference/OmniRoute/pulls/19682` |
| Source PR | #19682, `feat(search): add DeepSeek web search and fetch`, state open, base `release/v3.8.55` | same call |
| **Source exact head (resolved)** | **`650d22b2a6d7d25ec9943e8bcc0289413de253a8`** | `gh api …/pulls/19682 --jq .head.sha` |
| Observed head in the order | `650d22b2a6d7` | prefix matches the resolved SHA; **no drift at the observed head** |
| Source diff | 20 files, +874/−19; saved for review in scratchpad as `pr19682.diff` (untrusted data, not executed) | `gh api -H "Accept: application/vnd.github.v3.diff" …/pulls/19682` |
| **Prior recorded head (drift)** | `c733dd76211edd02896c6587787b6ccdae98f622` | `open-prs-nov25-26.md:25`, `2026-11-25-pending-open-prs.md:1032`, `2026-11-24-upstream-census.md:1956`, `full-parity-refresh` O0554 (`2026-11-27-full-parity-refresh.md:2222`). **The head moved after those reports; their verdicts apply to a superseded head and are not reused for `650d22b2`.** |
| Current census | `650d22b2a6d7`, "changed head", "No active claim found" | `2026-11-27-provider-incremental-census.md:59` |
| Target repository state | DurinDoor branch `orq/tp5znk/omni-19682-search-provider-scope-a1`, HEAD **`4224bab44f96f7d2b8e11655987a256f39857cb1`** | `git rev-parse HEAD` at start of pass |
| Upstream comparison pins | #5604 pinned head `9e9a189f150970d2a37a419af79708f055a44716` (`1072-keenable-web-provider-5604.md:3`); #5887 head `9117f9e12c020cc502c797daefbe4566093d2df9` (`1072-nov27-am.md:11`, `1072-nov27-b.md:13`) | recorded reports |

Note on the work order: #5604 is **not** a recorded not-applicable disposition. It was adopted, as a keyless Keenable provider, in `1072-keenable-web-provider-5604.md`. Only #5887 is recorded not-applicable.

## What the source PR does

Its source changes are a DeepSeek search provider and a DeepSeek fetch provider, both keyed by the DeepSeek API key:

- `open-sse/config/searchRegistry.ts`, hunk `+542,25` (new lines 545–563): new `deepseek-search` entry, `baseUrl https://api.deepseek.com/v1/tools/search`, `authType apikey`, `bearer`, `searchTypes ["web"]`, `costPerQuery 0.0007`.
- `open-sse/config/searchRegistry.ts`, hunk `+574,7` (line 577): `SEARCH_CREDENTIAL_FALLBACKS` maps `deepseek-search` to the chat `deepseek` key. This is a cross-provider credential borrow.
- `open-sse/config/searchRegistry.ts`, hunk `+619,7` (line 622): `SEARCH_PROVIDER_ALIASES` maps the bare id `deepseek` to `deepseek-search`.
- `open-sse/handlers/search/deepseekSearch.ts` (new, lines 1–75): request builder (`query`, `count`, trimmed query capped at 128 chars) and normalizer (`summary` preferred over `snippet`).
- `open-sse/executors/deepseek-fetch.ts` (new, lines 1–105): `POST https://api.deepseek.com/v1/tools/fetch`, markdown only (other formats return 400), `redirect: "error"`, 30 s timeout mapped to 504, non-OK upstream status passed through, content required as a string.
- `open-sse/handlers/webFetch.ts` (`+183`–`+190`) dispatch branch; `open-sse/config/webFetchProviders.ts` (`+12`) enum entry; `open-sse/mcp-server/**` and `src/shared/validation/schemas/apiV1.ts` (`+763`) enum additions.
- `src/app/api/v1/web/fetch/route.ts`: a fallback resolver that borrows the `deepseek` connection when the `deepseek-search` connection is missing (`resolveCredentials`, hunk `@@ -96`), and adds the markdown-only skip to both the fallback and auto-select pools (`findNextFallbackProvider`, `resolveAutoSelectTarget`).
- `src/app/api/search/providers/route.ts` (`+85`–`+90`), `src/shared/constants/providers/search.ts` (`+245`–`+256`): catalog entries.
- Tests: `tests/unit/deepseek-fetch.test.ts` (+167), `search-deepseek-provider.test.ts` (+243), `deepseek-web-routes-chat-key.test.ts` (+170), dispatch snapshot `tests/snapshots/executors/dispatch-rules.json` (+5).

The PR does **not** change the chat `deepseek` provider (`open-sse/providers/registry/deepseek.js`), the DeepSeek Web provider, or any chat transport. Search presence must not be read as chat-provider parity, and none is claimed here.

## Target (DurinDoor) state

- The chat `deepseek` provider is an API-key provider with transports and quirks, and has **no** `searchConfig` and **no** `fetchConfig`: `open-sse/providers/registry/deepseek.js:1-66`. A grep for `searchConfig|fetchConfig|webSearch|webFetch` in that file returns nothing.
- No DeepSeek search or fetch exists anywhere in the target. A case-insensitive grep for `deepseek` over `open-sse/handlers/search/`, `open-sse/handlers/fetch/`, `src/app/api/v1/search/`, `src/app/api/v1/web/`, and `src/shared/constants/providers` search files returns nothing.
- Search is driven by registry `searchConfig` (17 registry files, none for DeepSeek). The only keyless search provider with a dedicated builder is Keenable: `open-sse/providers/registry/keenable.js:1-44`, `open-sse/handlers/search/callers.js:573-630`, `open-sse/handlers/search/normalizers.js:358-369`.
- Fetch dispatch is explicit and per provider: `open-sse/handlers/fetch/index.js:174-210` (branches for firecrawl, jina-reader, tavily, exa, parallel, tinyfish, keenable at `:194`, nimble, anysearch). `src/sse/handlers/fetch.js` `handleSingleProviderFetch` (≈`:190-200`) requires `fetchConfig` on the resolved provider. I found no fetch auto-select pool in the target, so the PR's `WEB_FETCH_PROVIDERS` pool hunks have no direct target counterpart.
- No credential-fallback mechanism exists: a grep for `credentialFallback|CREDENTIAL_FALLBACK` over `open-sse` and `src` returns nothing. Search and fetch credentials are looked up by the provider's own id (`src/sse/handlers/fetch.js:241`, `open-sse/handlers/search/index.js:277`).
- Keyed search and fetch providers **are** in repository scope already: `tavily`, `exa`, `serper`, `kimi` (all `category/authType: "apikey"`, e.g. `open-sse/providers/registry/tavily.js:15-16`, `exa.js:15-16`, `serper.js:15-16`, `kimi.js:19`) and keyed fetch branches in `open-sse/handlers/fetch/index.js:177-186`, `:203`, `:206`.

## Repository-scope and existing-behavior assessment of the NA dispositions

1. **The prior NA for #19682 is not justified by repository scope.** Recorded NA rationales for `c733dd76` said "new DeepSeek web search and fetch product; the files are absent" (`open-prs-nov25-26.md:25`). That is a description of absence, not a scope exclusion. DurinDoor already ports paid, API-key search and fetch providers, so a paid or keyed search/fetch feature is not out of scope by category. **Superseded: re-disposition as Candidate (below).**
2. **#5887 NA stands for its own reason, but not for a "paid tier" reason.** It is recorded as "Keenable as a new API-key provider … porting would add a paid tier" (`1072-nov27-am.md:11`). The keyless Keenable adoption (`1072-keenable-web-provider-5604.md`, `open-sse/providers/registry/keenable.js:1-44`) already covers the provider. Paid tiers are in repository scope (point 1). The NA is therefore justified only as a duplicate of the keyless adoption, and whether to add a keyed Keenable tier is an owner product choice. A conflicting row says "No row-level implementation verdict located; review required" (`2026-11-27-full-parity-refresh.md:3278`). Flagged, not resolved here.
3. **#5604 was adopted, not NA** (see drift section).
4. **Existing behavior does not cover DeepSeek search or fetch.** The chat key already exists (`deepseek.js:1-66`), but no search or fetch surface uses it. The gap is real, not a repository-scope exclusion.

## Dispositions

Disposition vocabulary follows the #1073 triage rules (already-present, superseded, closed-unmerged, reverted, out-of-scope, deferred). **Candidate** means not yet ported.

| ID | Source surface (head `650d22b2a6d7`) | Target evidence (`4224bab44f96`) | Disposition | Owner decision |
| --- | --- | --- | --- | --- |
| D1 | Chat-provider DeepSeek (no change in PR) | `deepseek.js:1-66`; no search/fetch config | **No parity claimed.** PR has no chat change; none inferred | None |
| D2 | `deepseek-search` dedicated web search (`searchRegistry.ts` 545–563; `deepseekSearch.ts` 1–75) | No DeepSeek search in `callers.js`, `normalizers.js`, or registry (17 searchConfig files) | **Candidate.** Bounded real gap: one registry entry, one builder, one normalizer | Whether to expose a paid DeepSeek search (PR states 0.0007 per query; official price quoted in PR as 5 CNY per 1000 requests — not verified here) |
| D3 | `deepseek-fetch.ts` 1–105 (markdown only, `redirect: "error"`, 30 s, 504 on timeout) and `webFetch.ts` dispatch | No DeepSeek fetch branch in `fetch/index.js:174-210` | **Candidate.** Bounded real gap; the Keenable fetch path (`fetch/index.js:620-660`) is the closest in-tree pattern | Whether fetch is in scope with search |
| D4 | Credential borrowing: `SEARCH_CREDENTIAL_FALLBACKS` (`searchRegistry.ts:577`) and fetch route `resolveCredentials` (`fetch/route.ts` hunk `@@ -96`) reuse the chat `deepseek` key for search and fetch | No credential-fallback mechanism in target; provider id is the only key | **Owner product decision required.** Introduces a new cross-provider credential path | Whether a chat-provider key may be used for search and fetch |
| D5 | Alias `deepseek` → `deepseek-search` (`searchRegistry.ts:622`) | Bare `deepseek` is the chat provider id (`deepseek.js:4-6`) | **Candidate with check.** Possible id collision in the search namespace. Not verified against target search alias resolution | Whether the bare alias should exist |
| D6 | Fetch auto-select / fallback pool changes (`fetch/route.ts`, `findNextFallbackProvider`, `resolveAutoSelectTarget`) | No fetch auto pool found; `src/sse/handlers/fetch.js` is explicit single-provider | **Not portable as written.** Depends on a pool the target lacks; follows D3 | Follows D3 |
| D7 | Catalog and enums (`search.ts` +245–+256, `providers/route.ts` +85–+90, `apiV1.ts` +763, MCP `tools.ts`/`webTools.ts`) | Target catalogs have no `deepseek-search` | **Candidate, dependent on D2/D3.** Port only with D2/D3 | Follows D2/D3 |
| D8 | Dispatch snapshot `dispatch-rules.json` (+5) and four new test files | Target has no DeepSeek search/fetch to test against | **Candidate, dependent.** Tests describe behavior, not parity | Follows D2/D3 |
| D9 | Vendor contract (`api.deepseek.com/v1/tools/search`, `count` body field, `summary` vs `snippet`, fetch endpoint, price) | Not verified in this pass (no web or live calls) | **Unverified.** Must be checked against DeepSeek's official documentation before any port | None |

## Owner product choices not decided here

1. Whether DurinDoor exposes DeepSeek's paid search and fetch as search providers (D2, D3).
2. Whether a chat-provider API key may be reused for search and fetch (D4). This is the most consequential choice, because it is a new credential path with no existing precedent in the target.
3. Whether the bare `deepseek` alias may map to a search provider (D5).
4. Whether a keyed Keenable tier should be added, which decides the #5887 NA (point 2 above).

## Verification

- Source head resolved with `gh api`; diff read from the exact PR endpoint. Source-only; no install and no provider call.
- Target checks were `grep` and reads at `4224bab44f96f7d2b8e11655987a256f39857cb1`. No tests were run, because this pass changes no behavior.
- The `check-docs` and evidence commands are recorded in the section below.

## Verification results

- `env -i` with `PATH=/usr/local/bin:/usr/bin:/bin`, `HOME`, `DATA_DIR`, `TMPDIR`, `XDG_CACHE_HOME` all under `/var/tmp/omni19682`, no credentials, 300 s ceiling: `node scripts/check-docs.mjs` → exit 0, "Documentation integrity checks passed." Built-ins only; no install.
- `git diff --cached --check` on the staged report → exit 0.
- Contract evidence runner (`run-isolated-evidence.py` with payload `test -s … && git diff --check`) → **exit 1, refused before the payload.** The runner reports four AI-attributed commits already in this branch's history: `d7ad9d883fff`, `cd37572a17aa`, `3f0b7512cf4f`, `3cd0ca0fb00b` (all authored by Codex, all ancestors of HEAD, none on a remote-tracking branch). They are other authors' unpublished history and the runner's own rule forbids rewriting it, so nothing was rewritten. This is a blocker for the runner, not a defect in the report. The payload was run directly and passes (non-empty file; staged diff check clean).
- No unrelated failures were observed. The runner refusal above is the only failing step.
