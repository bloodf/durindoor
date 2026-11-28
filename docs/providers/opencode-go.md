# OpenCode Go

OpenCode Go (`opencode-go`, public alias `ocg`) is the API-key connection for the OpenCode Go subscription. It serves several upstream lanes under `https://opencode.ai/inference/go/`.

## Release note: Gemini identifiers use the native Google wire

An unlisted `gemini-*` identifier on the OpenCode Go passthrough now selects the native Gemini (Google) lane instead of falling back to the OpenAI chat lane.

- The request goes to `https://opencode.ai/inference/go/v1/models/<model>:generateContent`, or to `:streamGenerateContent?alt=sse` when the client streams.
- The credential is sent as a raw `x-goog-api-key` header. No `Authorization` and no `x-api-key` header is added for this lane.
- Google selects the model and the streaming mode in the URL, so both are removed from the JSON body. A recognized effort suffix such as `(max)` is stripped before the model segment is built.
- A model segment that is not a plain identifier is refused before any outbound request is made.

This is format recognition only. It does not change admission.

- The model catalog is not extended by this change. `gemini-4-argon-contributor` remains the one catalogued Gemini model on this provider, and `longcat-2.5-preview-free`, `step-5-preview` and `beam-free` remain on the chat lane.
- Recognition never adds an identifier to the catalog. An identifier that the catalog and the provider admission rules do not allow is still refused, and unknown identifiers stay refused.

## Unchanged lanes and endpoints

The existing lanes are untouched: OpenAI chat completions at `/inference/go/openai/v1/chat/completions`, Anthropic messages at `/inference/go/anthropic/v1/messages`, OpenAI Responses at `/inference/go/openai/v1/responses`, and usage at `/inference/go/v1/usage`. Per-model lane restrictions, request and session affinity, and the strict proxy guard behave as before.

## Verification scope

The behaviour above is covered by the repository test suite with a mocked upstream. No OpenCode Go account, subscription or live endpoint was contacted, so this page makes no claim about live availability, and it is not a whole-head parity statement about the upstream fork.
