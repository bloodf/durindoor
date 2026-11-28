# Notion Web cookie flow (#2034)

Status: **NOT PARITY — public-route evidence executed; two product defects reproduced (see "Public-route follow-up")**. This report describes repository behavior and proposed regression evidence, not a live sign-in or a verified upstream contract. No provider, browser, or real account was contacted.

The production registry entry at `open-sse/providers/registry/notion-web.js` declares `https://app.notion.com`, required `token_v2`, and extension capture. It declares no optional cookies, chunk prefixes, or localStorage keys. Its comment attributes the profile to OmniRoute `open-sse/config/providers/registry/notion-web/index.ts` at `4265bb2ad5477450a07d3a43ea33a62c6c874878`; that attribution is repository metadata, not an independent upstream comparison. No upstream source was inspected for this report.

Existing `provider-cookie-import-contracts.test.js` checks registry metadata; generic import suites use other providers or synthetic contracts. `notion-web-provider.test.js` exercises executor requests with credentials supplied directly. The new test connects the actual descriptor, extension selection, pairing handlers and SQLite repository, and passes the imported credential to the Notion executor using a synthetic proxy and network responses. It also covers pasted Cookie, cURL and HAR candidates, filtering, pairing authentication and one-use selection, replacement isolation, origin and expiration refusal, and response/header redaction. The allowlist rejects `token_v2.0`: this descriptor does not advertise chunked cookies. The parser drops `space_id`; the executor's existing `getSpaces` discovery supplies a workspace when the stored header has only `token_v2`.

The browser API, management guard authority, and provider network are mocked. SQLite migrations and connection repository, parser, provider descriptor, capture functions, import handlers and executor remain real. The test cannot establish actual browser permission behavior, real Notion response shapes, live authentication, or provider availability. It does not establish that every possible diagnostic path is secret-free. No product code or shared registration was changed.

The intended focused evidence command, from the repository root with isolated dependencies and private environment, is:

```sh
cd tests && node node_modules/vitest/vitest.mjs run unit/cookie-flow-notion-web-2034.test.js --maxWorkers=2
```

It was **not run**: root and test dependencies are absent in this checkout. No installation was attempted. The native gate must run the test and full required checks with its isolated dependencies before treating the proposed assertions as evidence. No product defect has been established by an executed reproduction in this unit.

The paragraphs above record the original unit as written. Its three cases are unchanged and now pass (see below).

## Public-route follow-up

A second `describe` block in the same test file uses the shared `tests/unit/helpers/cookiePublicFlow2034.js` fixture without modification. It unloads the legacy adapter mocks and replaces only operator authority and the external network. Real SQLite migrations, pairing, the import endpoint, connection storage, the listing route, proxy-pool resolution, account selection, the registry and `NotionWebExecutor` run unchanged behind the real `/api/v1/chat/completions` and `/api/v1/messages` POST handlers. Two synthetic accounts are imported through pairing, then each is bound to its own strict proxy pool with a distinct synthetic dispatcher. The fake vendor answers `getSpaces`, `getAvailableModels` and `runInferenceTranscript` by exact URL. It is not a copy of the production protocol.

Passing evidence (27 of 34 cases, synthetic network only):

- Pinning: for OpenAI and Anthropic, buffered and streamed, and for each of the two accounts, a pinned request (`x-connection-id`) sends all three vendor calls with only that account's `token_v2` cookie, `origin`, `x-notion-space-id` and strict-proxy dispatcher. The transcript carries the user turn, the response carries the assistant text, and streamed responses end with `[DONE]` or `message_stop`. Response text, the connection listing and every console channel contain neither account's cookie.
- Inputs: Cookie header, cURL and HAR inputs are parsed, filtered by the pairing's contract (`space_id` dropped), submitted through the import endpoint, read back from SQLite as `token_v2=<value>`, then dispatched pinned through the public route.
- Refusals without writes: a localStorage payload, a `token_v2.0` chunk, a foreign origin and expired metadata each return 400 from the import endpoint. Both stored rows stay byte-equal and no vendor call is made. The descriptor declares no localStorage keys and no chunk family, so these refusals are the documented behavior. An update pairing bound to account A returns 409 for account B without writing either row. A matching update replaces only B, and the replacement is then dispatched on B's proxy. A foreign operator token gets 403 at pairing with no write.
- Pinned 401 and 429 inference refusals, for both dialects and streamed, return errors without a success terminal and send exactly one call sequence on the pinned account.
- Fallback: without a pin, a `getSpaces` 401 on account A (before any inference) and an explicit inference 401 on A each fall back to B on B's proxy and succeed.
- A caller abort after the inference send returns an error after exactly one inference call.

Failing evidence: these 7 cases are kept as ordinary tests (no skip, `it.fails` or todo).

1. **Replay of accepted inference after an uncertain outcome.** Without a pin, an inference response that is a 200 HTML page, malformed NDJSON, a transport reset after the send, or partial NDJSON text followed by a broken body (streamed) makes the gateway send `runInferenceTranscript` again on account B. Pinned to A, a vendor 500 on inference is sent three times on A, for both dialects. Cause, from source: `NotionWebExecutor.runChat` (`open-sse/executors/notion-web.js`) turns every failure after the inference send into an ordinary `fail()` 502/5xx result. Nothing marks it as outcome-unknown, so `src/sse/handlers/chat/singleModel/postProcess.js` treats it as a retryable refusal.
2. **No body deadline on the inference body.** A stalled 200 inference body is still pending after 2 s, although the fixture sets `RESPONSE_BODY_TIMEOUT_MS`/`PROVIDER_BODY_TIMEOUT_MS` to 100 ms. The executor awaits `response.text()` with no bound. The test races a 2 s timer, then fails the synthetic bodies so the reproduction stays bounded (about 3 s).

Minimal repair path (product scope `open-sse/**`, not changed in this unit): in `runChat`, set an `inferenceSent` flag right before `request(INFERENCE, …)`. After that point, every non-success result except explicit 401/403/429 refusals returns `{ ...fail(…), claudeRequestScoped: true }` with `response.upstreamPartialOutput = true`. This is the contract `deepseek-web.js` already uses (`carry`), and `postProcess.js` treats it as terminal: no sibling account and no outer transient retry. Network throws after the send need the same marking. Read the inference body with a bounded reader that uses the provider body timeout, as `deepseek-web.js` does with `readBounded`, rather than an unbounded `response.text()`. The failing cases are the acceptance tests for that repair. No product code was changed here.

The shared helper needed no extension for this provider.

Commands, each run under `timeout 300 env -i` with explicit `PATH`, `LANG=C.UTF-8`, `CI=1`, and private `HOME`, `DATA_DIR`, `TMPDIR`, `XDG_CACHE_HOME`, pnpm store and npm cache under `/var/tmp/notion2034-l2`. Dependencies were installed into this checkout only with `pnpm install --frozen-lockfile` (root and `tests/`).

```sh
node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-notion-web-2034.test.js --config tests/vitest.config.js --maxWorkers=2
node tests/node_modules/vitest/vitest.mjs run tests/unit/notion-web-provider.test.js tests/unit/provider-cookie-import-contracts.test.js tests/unit/cookie-flow-conol-web-2034.test.js tests/unit/cookie-flow-tencent-aistudio-web-2034.test.js --config tests/vitest.config.js --maxWorkers=2
node node_modules/eslint/bin/eslint.js src
node scripts/build-anti-slop-plugin.mjs
node scripts/check-anti-slop.mjs
```

Results: the focused file exits 1, with 27 passed and 7 failed. The failures are exactly the cases listed above. The three original cases pass. The related run exits 0 (4 files, 83 tests). ESLint exits 0 with 0 errors and 348 warnings. Both anti-slop commands exit 0, and the generated bundle was unchanged. Full CI was outside this unit's scope.

Remaining uncertainty: every result uses synthetic vendor frames. Nothing here shows real Notion response shapes, whether Notion actually creates a thread on a failed inference, or live authentication. Treating a vendor 500 after the send as outcome-unknown is a judgment from the never-replay requirement, not a documented Notion contract. Browser capture is still covered only by the original mocked-extension case.
