# Frozen auth residual packet D — Atlas/SubQ offline request proof (2026-11-28)

Scope: the two `kind: proof` frozen heads of `.orq/orders/frozen-auth-packet-20261128/packet.json` (#4849 Atlas, #4800 SubQ). Only that packet's cached diffs were read — no fetch, no
  upstream intake, no product/test/config/baseline edit. Refs #2034, Refs #1072.

## Frozen refs (exact)

- **#4849** base `5ae63d22847e07042e235b40e1d926b65e509013` → head `8d5a697f2198553d13064f731dde57fe8a688eb8`; diffSHA256 `e5453ee4beb47431de0a4d0c19d48954141045809fca7eea52f29e4bfc4c4afc`; 2 changed files (`open-sse/providers/registry/atlascloud.js` new, `registry/index.js` import + array entry).
- **#4800** base `f39d8f07481ae8518e93175f0ecaaafa61573c6c` → head `87372642011cc4c8aaad4e0acfae3626cfacb29c`; diffSHA256 `9e64109c6c91b27e49037133df342388088998e335ef61628bfc53c6253ba6ac`; 7 changed files (`registry/subq.js`, `registry/avalai.js`, `registry/index.js`, `images/avalai-logo.png`, `public/providers/subq.png`, `tests/__baseline__/alias-baseline.json`, `tests/unit/subq-provider.test.js`).
- Frozen source attribution: local `open-sse/providers/registry/atlascloud.js` and `registry/subq.js` are byte-identical to the frozen heads' new files (text re-extracted from the cached diffs, sha256 `76cbe1fd7f35d5ac…` / `14933accd2a5208a…`). No upstream fixture logic was copied: both heads ship registry metadata only — **no executor, no translator, no handler code** — so the dispatch proven below is durindoor's own runtime driven by the frozen registry entries.

## What changed (2 new test files, no product edit)

- `tests/unit/atlascloud-request-path.test.js` — 8 tests; `tests/unit/subq-systemone-request-path.test.js` — 11 tests. Closed mock network (`globalThis.fetch` stub) fails on any host but the expected endpoint; synthetic credentials and payloads only; no account, no live provider.

## Atlas assertions (offline)

- Registry-selected executor: `getExecutor("atlascloud")` → shared `DefaultExecutor` (`hasSpecializedExecutor("atlascloud") === false`); `buildUrl` → `https://api.atlascloud.ai/v1/chat/completions`.
- Mock network receives `POST https://api.atlascloud.ai/v1/chat/completions`, `Authorization: Bearer <synthetic key>`, `Content-Type: application/json`, wire `model: deepseek-ai/deepseek-v4-pro`, `messages: [{role:"user",content:"ping"}]`.
- Buffered mapping: upstream `chat.completion` → `translateNonStreamingResponse(…, openai, claude)` → Anthropic Messages `{type:"message", role:"assistant", content:[{type:"text",text:"atlas-buffered"}]}`.
- Stream mapping: `Accept: text/event-stream`, wire `stream:true`, 3 SSE frames → `translateResponse(openai→claude)` → `message_start` / `content_block_delta "atlas-stream"` / `message_delta` / `message_stop`.
- Claude-format client request → `translateRequest(claude→openai)` → wire keeps the `system` turn and the user message.
- Credentials deep-equal before/after dispatch (no mutation); upstream `401` → `response.ok === false`, status 401, upstream error text preserved (not a success); `proxyOptions.strictProxy` → no fetch, `execute()` rejects `[ProxyFetch] Proxy required but unavailable` (fail-closed egress; one transport attempt via `requestPolicy.maxTransportAttempts: 1`).

## SubQ assertions (offline)

- Registry selection: `getProvidersByKind("systemone")` contains `subq`; `PROVIDER_MEDIA.subq.systemoneConfig` = `{baseUrl:"https://api.subq.ai/v1/systemone", authType:"apikey", authHeader:"bearer"}`; `getModelInfoCore("subq/subq-snap-preview")` → `{provider:"subq", model:"subq-snap-preview"}`.
- Mock network receives `POST https://api.subq.ai/v1/systemone`, `Authorization: Bearer <synthetic key>`, native decision envelope (`state` + `questions`) with `model` forced to `subq-snap-preview`.
- Response behavior: `answers` pass through verbatim, `usage.input_tokens/output_tokens` → `prompt_tokens/completion_tokens`, `Access-Control-Allow-Origin: *`.
- Identity guard: a body `baseUrl` and a stored `providerSpecificData.baseUrl` pointing at `https://evil.example/v1/systemone` do **not** move the endpoint — it stays registry-fixed (the body is a native passthrough, so the inert field reaches the upstream verbatim and is unused for routing).
- Credential immutability: credentials unchanged after dispatch; the key never appears in the request body.
- Rejected auth/body are not false successes: upstream `401` → `success:false`/401; upstream `400` → `success:false`/400; unreadable provider body → `success:false`/502.
- Proxy guard: `strictProxy` → no fetch, `success:false`/502. Provider without a System One endpoint → 400, no fetch. Chat lane fails closed: `getExecutor("subq").buildUrl(...)` throws `Unknown provider "subq": no supported transport endpoint` (no invented chat host).

## Defects

None reproduced in the scoped request paths: no `it.fails` row was preserved and no test was weakened; expected and observed agreed on every assertion above.

## Execution log

cwd `tests/`, config `tests/vitest.config.js`, `--maxWorkers=2`, each command ≤ 300 s; isolated `HOME`/`TMPDIR`/`XDG_*`/`DATA_DIR` under `/tmp/orq-tp47m5-atlas-iso`; installs used `pnpm
  install --frozen-lockfile --store-dir /tmp/orq-tp47m5-atlas-iso/store` (root, then `tests/`).

| # | selectors | result |
|---|---|---|
| 1 | `unit/atlascloud-request-path.test.js` | 1 file, 8 tests, exit 0 |
| 2 | `unit/subq-systemone-request-path.test.js` | 1 file, 11 tests, exit 0 |
| 3 | `unit/atlascloud-request-path.test.js`, `unit/subq-systemone-request-path.test.js`, `unit/atlascloud-provider.test.js`, `unit/subq-provider.test.js`, `unit/avalai-provider.test.js`, `unit/systemoneCore.test.js` | 6 files, 56 tests, exit 0 |

Scoped lint: `npx eslint tests/unit/atlascloud-request-path.test.js tests/unit/subq-systemone-request-path.test.js` → exit 0, no findings; the repo oxlint config ignores `tests/**` and
  `**/*.test.js`, so no oxlint scope applies. Not run: full inventory, `test:ci`, e2e/browser, Docker, live providers, `~/.9router`, any new upstream intake.

## Remaining gaps / boundaries

- **wholeHeadParityClaim = false** for both heads: each ships registry metadata only; the proven request path is durindoor's own executor/translator/SystemOne core, not upstream code.
- AvalAI is **not** proved here: its moderation/embedding service kinds, `logo` field and both PNG assets, and the frozen `"subq"` row in `tests/__baseline__/alias-baseline.json` remain absent/unproved. A repo-scoped grep found no test or script referencing `alias-baseline.json`, so the missing row carries no local assertion, and that file is outside this change's editable scope.
- Nothing is claimed about the live Atlas or SubQ services; no credential was used. No product code, registry, config, baseline, workflow or upstream file was edited — the two new test files and this report are the only writes.
