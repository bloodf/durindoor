# Frozen 5096 completion speed observation

The three delivery handlers feed the existing measured speed state after successful completion. Live SSE uses the measured first-token timestamp and request start. Buffered SSE delivered as JSON uses the whole request window. Parsed JSON uses the explicit client delivery choice. JSON converted to client SSE supplies no streaming timing sample and cannot populate the JSON bucket.

Only useful, fully finished replies with provider-reported output tokens qualify. Errors, refusals, token-limit truncations, cancelled or abandoned streams, empty replies, estimated usage, unknown tokens and missing streaming TTFT do not qualify. The existing speed service retains its minimum-token, minimum-time, smoothing and expiry policy. Completion callbacks retain their existing once-only guard. Observation exceptions are swallowed without logging payloads or credentials.

The focused regression file is `tests/unit/completion-speed-observation-5096.test.js`. It uses real handler parsing, the real stream transform, controlled clocks and canonical speed state and ranking. Only database persistence is mocked. It checks body/status, finish markers, finalization and usage persistence along with timing and exclusions. No existing tests or metrics policy changed.

This slice does not complete frozen 5096. UI and configuration strategy wiring remain required. No real providers, accounts, service, gateway, browser, build or full suite were exercised.

## Scope and validation

Authored paths:

- `open-sse/handlers/chatCore/streamingHandler.js`: successful callback observation with measured TTFT, useful output, explicit terminal checks and existing completion idempotence.
- `open-sse/handlers/chatCore/nonStreamingHandler.js`: parsed successful JSON observation with explicit `streamToClient === false`, after response construction.
- `open-sse/handlers/chatCore/sseToJsonHandler.js`: successful Chat, native Responses and projected Responses usage branches, timed as client JSON.
- `tests/unit/completion-speed-observation-5096.test.js`: 25 native focused cases, including real stream-transform timing and canonical ranking, full JSON duration, forced SSE to JSON, JSON to client SSE, duplicate completion, accounting controls, failures, cancellation, truncation, refusal, unknown or estimated usage, empty output, short windows, missing TTFT/client context and malformed observation metadata.
- This report.

Base checkout: `b52abf2bad787ee9f20afd49b7907021ef20679a`. No speed-service or policy changes, existing test edits, baseline changes, client-tap changes, shared chatCore changes or placeholder changes.

Validation uses a disposable private HOME, DATA_DIR, temporary directory and cache, with an allowlisted child environment. Each command has a 295-second ceiling; Vitest uses at most two workers.

- `pnpm run lint:anti-slop`: passed, zero diagnostics.
- From `tests/`, `node node_modules/vitest/vitest.mjs run unit/completion-speed-observation-5096.test.js unit/model-speed-ranking-5096.test.js --maxWorkers=2`: 51 tests across two files, comprising 25 observation tests and 26 existing state/ranking tests.
- Existing handler controls: `unit/non-streaming-forced-client-sse.test.js` 24, `unit/forced-sse-responses-json.test.js` 29, `unit/forced-sse-claude-json.test.js` 41, and `unit/claude-output-placeholder-2702.test.js` 39. All 133 tests passed across four files.
- `node scripts/check-docs.mjs`: passed.
- `git diff --check`: passed.

Counts are native Vitest test counts. The table-driven JSON and buffered-SSE exclusion tests each exercise nine literal-response variants. These are correctness checks, not a performance benchmark. UI/configuration strategy wiring remains open; this report does not close all of 5096.
