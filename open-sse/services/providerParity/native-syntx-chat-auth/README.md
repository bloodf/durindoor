# Native SYNTX chat and Bearer JWT auth

Issue #1234, related to #2034. Ported from OmniRoute `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT). `registration.json` is the machine-readable manifest for this module. `tests/unit/native-syntx-chat-auth.test.js` checks it against the runtime registry and executor map.

## Status

The module is registered. It has not been live qualified: every test uses synthetic tokens, a synthetic DNS lookup and a closed transport. No live SYNTX request, account or token was used, so a passing suite is not evidence of live compatibility.

- `open-sse/providers/registry/syntx.js` registers id `syntx` with alias `stx`. Its transport uses executor `syntx` and format `openai`, built from `SYNTX_PROVIDER_DEFINITION` (`config.js`).
- The registry has 71 rows. The 34 chat rows from the pure `modelCatalog.js` leaf come first, by identity and order. The 37 media rows (upscale excluded) belong to `native-syntx-media`.
- `open-sse/executors/index.js` maps `syntx` and `stx` to one process-wide `createSyntxChatExecutor()` instance.
- The registry entry imports only `config.js` and `modelCatalog.js`. `models.js` uses `node:crypto` and stays on the server.

## Public callers

A model id `syntx/<model>` or `stx/<model>` resolves to provider `syntx`, and `getExecutor` returns the one native instance for it. These routes reach it through `open-sse/handlers/chatCore.js`:

| Route | Inbound format |
| --- | --- |
| `POST /v1/chat/completions` | OpenAI Chat Completions |
| `POST /v1/messages` | Claude Messages, translated to and from OpenAI |
| `POST /v1/responses` | OpenAI Responses, translated to and from OpenAI |

These do not use this executor:

- Media routes for images, video, speech, transcription and music go to the `native-syntx-media` adapters.
- `SyntxChatExecutor#discoverModels` has no gateway caller. Model listings come from the static registry rows.

## Contract kept from the port

- **Auth.** The long-lived site JWT is sent as `Authorization: Bearer` to `api.syntx.ai` only. It is never sent to `sse.syntx.ai` or to client image hosts. There is no refresh: a 401 or 403 means the user pastes a new token. A credential that is not a JWT is refused with 401 before any network call.
- **Isolation.** Chat continuity and discovery caches are keyed per account and held per instance. `syntx_isolated` requests never reuse or remember a chat.
- **No replay.** Generate is sent once. A failure after it carries `acceptedTurn` (`uncertain` or `accepted`) and the gateway's `claudeRequestScoped` marker. That marker stops account fallback, auth refresh, transient retry and combo fallback. Failures before generate, and generate 401/403/429/other 4xx refusals, keep fallback.
- **Limits.** The `bounds` in `registration.json` apply: 600 s per turn, 60 s per auxiliary call, 300 s SSE idle, 16 MiB per stream, 8 images per turn.

The wire steps, failure mapping and fork deviations are in `registration.json` and `internal/docs/port-reports/native-syntx-chat-auth.md`.
