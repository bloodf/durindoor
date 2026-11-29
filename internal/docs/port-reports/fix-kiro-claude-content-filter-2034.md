# Kiro Claude safety terminal

Refs #2034.

Base: `7625d465a37904008e57ed142edfd0870a751a3f`. The prerequisite Kiro terminal work
(`5bc6d51cbe7`, exception/stop mapping) and the marker fix (`532ac52bbd5`) are already in
the base. No executor, account-loop, provider config, `src/**` or baseline edits.

## Defect

KiroExecutor (`open-sse/executors/kiroTerminal.js`) already turns a known Kiro safety stop
(`CONTENT_FILTERED`, `GUARDRAIL_INTERVENED`, any case) into the OpenAI finish reason
`content_filter`. On `/v1/messages` that terminal was lost in both Claude paths:

| Path | Real code path | Before (measured on base) |
| --- | --- | --- |
| Streamed | `translator/response/kiro-to-claude.js` (`register(FORMATS.KIRO, FORMATS.CLAUDE)`) | `convertFinishReason` fell through to `end_turn`. The empty `end_turn` is not a safety stop for `utils/safetyStopFrame.js`, so the gateway treated it as an empty completion and replayed on account B: `wire = [a@proxy-a, b@proxy-b]`, client got B's "sibling answer" with `end_turn`. |
| Buffered | `handlers/chatCore/nonStreamingHandler.js`: SSE text → `parseSSEToOpenAIResponse` → `translateNonStreamingResponse` → generic `completionProjector` | Generic policy (`concerns/finishReason.js`, `fromOpenAIFinish`) maps `content_filter` to `end_turn`. Stayed on account A (`wire = [a@proxy-a]`) but answered `stop_reason: "end_turn"`. |

The buffered Kiro request does not use `handleForcedSSEToJson` (Kiro is not force-stream), and
never calls `kiroToClaudeNonStreaming`. A first attempt that changed only the direct translator
fixed the streamed case and left buffered at `end_turn`; that is the gate failure this change
resolves.

## Policy and change

No new stop enum. The Claude terminal chosen is the existing `CLAUDE_STOP.REFUSAL`
(`translator/schema/finishReasons.js`). It is the one Claude terminal that the gateway's
existing guards already treat as a finished, non-replayable answer:
`utils/safetyStopFrame.js` (`message_delta.stop_reason === "refusal"`), the streamed
empty-completion/cooldown checks in `handlers/chatCore/streamingHandler.js`, and the buffered
refusal checks. The generic OpenAI→Claude rule in `concerns/finishReason.js` (provider
`content_filter` → `end_turn`, not refusal) is unchanged for every other provider; the
mapping is scoped to the Kiro route, where the executor has already identified a Kiro
safety stop.

1. `open-sse/translator/response/kiro-to-claude.js`
   - `convertFinishReason` uses the schema constants and maps `content_filter` →
     `refusal` (streamed route and the defensive `kiroToClaudeNonStreaming`).
   - New export `applyKiroClaudeSafetyStop(message, completion)`: rewrites a projected
     `end_turn` to `refusal` only when the aggregated completion's finish reason is
     `content_filter`. Every other combination is unchanged.
2. `open-sse/handlers/chatCore/nonStreamingHandler.js`: one call to that helper after the
   Claude projection, gated on `targetFormat === FORMATS.KIRO && sourceFormat === FORMATS.CLAUDE`.

Unchanged and covered by the suite: OpenAI routes keep `content_filter` (streamed and
buffered), uppercase `MAX_TOKENS` stays `max_tokens`, ordinary stop stays `end_turn`,
malformed stops and the missing-`messageStopEvent` cut stay errors with no `message_delta`,
no finish and no usage, throttling still fails over to account B on B's proxy, a
`ValidationException` stays request-scoped on account A, and a caller abort releases the
upstream with no finish, no usage and no sibling.

## Regression suite

`tests/unit/fix-kiro-claude-content-filter-2034.test.js` (34 tests). Real code: KiroExecutor's
EventStream transform, isolated SQLite, two Kiro accounts each on its own strict proxy pool, the
gateway `handleChat`. Only `proxyAwareFetch` is mocked; frames are synthetic CRC-valid AWS
EventStream messages. The transport also sees Kiro's control-plane probe to
`https://codewhisperer.us-east-1.amazonaws.com/`, which the boundary refuses; the suite counts
generations as `generateAssistantResponse` calls only (`wire`, `served`), not every transport
call. Assertions: one generation on account A and A's proxy, `refusal` exactly once with one
`message_stop` and no error event (streamed), HTTP 200 `refusal` with no sibling text
(buffered, both stop names, and text-then-filter), plus direct translator and helper cases.
Existing tests and goldens are not modified or migrated.

## Evidence

All commands ran in a private copy (`git archive HEAD`) under
`/var/tmp/kiro2034-a3.0XxG3I`, with `env -i`, explicit `PATH`/`LANG`/`CI`, private
`HOME`/`DATA_DIR`/`TMPDIR`/`XDG_CACHE_HOME`, no credentials, `timeout 300` per command, and
Vitest `--maxWorkers=2`. Dependencies were installed in that copy only with
`pnpm install --frozen-lockfile --ignore-scripts --store-dir /var/tmp/kiro2034-a3.0XxG3I/store`
(root and `tests/`). No borrowed or shared dependencies were used or changed.

- Before fix (base sources, new suite): 8 failed / 26 passed. Streamed:
  `expected ['end_turn'] to deeply equal ['refusal']` for both stop names; buffered:
  `expected 'end_turn' to be 'refusal'` (three cases); translator cases `end_turn` and
  `applyKiroClaudeSafetyStop is not a function`. A one-off probe on base recorded the
  streamed replay `wire = [a@…, b@…]` with the sibling answer and the buffered
  `wire = [a@…]`, `end_turn`.
- Translator-only change (first attempt): streamed fixed (`wire = [a@…]`, `refusal`),
  buffered still `end_turn`, which confirms the separate buffered path.
- After fix: new suite 34/34 passed. Related named suites, 22 files / 424 tests passed:
  the new suite, `unit/kiro-exception-terminal-19723`, `translator/claude-kiro-direct`,
  `translator/bugs-kiro`, `translator/kiro-tool-index`, `unit/kiro-parity-pass`,
  `unit/kiro-one-shot-toolcall-repair`, `unit/kiro-credit-usage`,
  `unit/kiro-mitm-eventstream-pipeline`, `unit/omni-kiro-direct-claude-turn-order`,
  `unit/verify-kiro-contention-1636-2034`, `unit/claude-refusal-nonstream`,
  `unit/claude-refusal-nonstream-passthrough`, `unit/claude-refusal-stream`,
  `unit/claude-refusal-stream-empty-cooldown`, `unit/omni-stream-safety-terminal`,
  `unit/empty-stream-guard`, `unit/combo-empty-json-failover-port`,
  `unit/combo-empty-stream-3463`, `unit/port9r-nonstream-gemini-finish-5094`,
  `translator/anthropic-parity-audit`, `translator/v5-conformance-matrix-chat`.
- Root lint components, run separately: `node node_modules/eslint/bin/eslint.js src` exit 0
  (0 errors, 348 existing warnings); ESLint on the three touched files exit 0 with no output;
  `node scripts/build-anti-slop-plugin.mjs` exit 0; `node scripts/check-anti-slop.mjs` exit 0
  ("0 diagnostics across 3714 files"). The generated bundle was rebuilt only in the private
  copy; the checkout's bundle is untouched.

No full inventory, `test:ci`, real provider, token, `~/.9router`, Docker, e2e or browser run.
No live Kiro behaviour is claimed: the evidence is the synthetic EventStream through the real
gateway code.

## Attribution

DurinDoor (fork of decolua/9router), MIT. Local sources at base `7625d465a37`:
`open-sse/translator/response/kiro-to-claude.js`, `open-sse/handlers/chatCore/nonStreamingHandler.js`,
`open-sse/executors/kiroTerminal.js`, and the harness of
`tests/unit/kiro-exception-terminal-19723.test.js`. The Kiro stop table itself was adapted
earlier from cheaper-inference/OmniRoute (MIT, `df8c91dd298e`), `open-sse/executors/kiro.ts`,
as recorded in `internal/docs/port-reports/kiro-exception-terminal-19723.md`; it was not
re-fetched or compared after the source freeze.
