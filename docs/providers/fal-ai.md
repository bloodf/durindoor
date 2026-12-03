# fal.ai HTTP over WebSockets

The fal.ai provider (`fal-ai`, alias `fal`) serves fal's HTTP-over-WebSockets
transport at `POST /v1/fal/run`, next to the existing queue-based image, video
and music routes on the same connection. One request opens one session to
`wss://ws.fal.run/{endpoint_id}`, sends one JSON input, and streams the replies
back as `text/event-stream`. This is fal's own protocol: it is not the
MessagePack realtime transport and not OpenAI Realtime.

## Connect

Use the existing fal.ai connection: **Dashboard → Providers → Fal.ai**, **Add
Connection**, and paste a fal API key. The key stays on the server and is sent
only as the WebSocket upgrade header `Authorization: Key <key>`, never in a
URL, event or error. Authenticate to DurinDoor with your client key, as on the
other `/v1` routes. Send `x-connection-id` to pin one connection.

The connection proxy is resolved for `https://ws.fal.run`. An HTTP or HTTPS
proxy is used. A Vercel/Cloudflare relay, a SOCKS proxy, or a strict proxy
setting with no usable proxy is refused with 409 before anything is sent.
Redirects are refused.

## Request

```json
{
  "transport": "http-websocket",
  "endpoint_id": "fal-ai/flux/schnell",
  "openapi": { "openapi": "3.0.4", "paths": { "...": {} } },
  "input": { "prompt": "a stone gate in a forest" }
}
```

- `transport` is optional and defaults to `http-websocket`. Other transports
  are refused with 400.
- `endpoint_id` is `owner/app[/subpath]`, at most 300 characters, with no `.`
  or `..` segments. The legacy short ids (for example `flux/schnell` or
  `nano-banana-pro`) map to their full `fal-ai/...` ids. Any other id is
  refused with 400 before a key is used or a socket is opened.
- `openapi` is the endpoint's OpenAPI document. The input is validated with
  its direct HTTP schema (`POST /{endpoint_id}`, else the only non-`/stream`
  POST without `{request_id}`). Unknown top-level keys are refused unless the
  schema allows them. The socket URL is built from the endpoint id only.
- `input` is at most 8 MiB as JSON.

The API key model policy applies to `fal-ai/<endpoint_id>`.

## Response

`200 text/event-stream` with `Cache-Control: no-store` and an
`X-Fal-Session-Id` header. Each invocation produces:

- `event: http-start` with fal's start frame (`request_id`, `status`, `headers`).
- For an event-stream body, each native SSE event, then `event: http-end` with
  `{ http }`.
- For a JSON or text body, `event: final` with
  `{ artifacts, output, http, partial: false }`. Other bodies are returned as a
  data URI in `output.file`.
- A fal status of 400 or above produces `event: error` with the same shape plus
  `error`.
- A protocol, transport or deadline failure produces `event: error` with
  `{ error, status }`, where `status` is `FAILED`, `IDLE_TIMEOUT` or
  `SUBMISSION_UNKNOWN`, and the stream ends.

## Follow-up inputs and closing

- `POST /v1/fal/jobs/{session id}` with `{ "input": { ... } }` sends the next
  invocation through the same session and answers `202`. Its replies arrive on
  the original event stream. A second input while one is pending is refused
  with 409. A closed session answers 410.
- `DELETE /v1/fal/jobs/{session id}` closes the session (`204`).
- Only the client key that opened a session can reach it. Sessions live in the
  server process and do not survive a restart. At most 64 can be open at once
  (429 beyond).

Closing the `/v1/fal/run` request also closes the socket.

## Limits

Handshake 15 s, frame 32 MiB, send buffer 1 MiB (429 beyond), response body
32 MiB, SSE event 8 MiB, queued output 64 MiB, idle session 120 s. Each
invocation is bounded by the configured upstream body timeout
(`PROVIDER_BODY_TIMEOUT_MS`, default 120 s).

## Usage

One dispatched session is recorded after the first input is sent, with
unknown cost. An invocation whose outcome is unknown (the session stopped or
the connection was lost before its end, reported as `SUBMISSION_UNKNOWN`) is
billable and is never retried or replayed. An `error` event that carries an
`http` field is a definite upstream HTTP failure.

## Not covered

The fal realtime (MessagePack) transport is not served by `/v1/fal/run`; it
has its own route, described below. There is no artifact store yet, so binary bodies come back as data URIs. The
upstream source's prompt-injection guard and `Idempotency-Key` refusal are not
ported.

# fal.ai native realtime

`POST /v1/fal/realtime` serves fal's native realtime transport on the same
`fal-ai` connection. One request opens one session to
`wss://fal.run/{endpoint_id}{path}`, sends one MessagePack-encoded input, and
streams each output back as `text/event-stream` with `Cache-Control: no-store`
and an `X-Fal-Session-Id` header. This is fal's own realtime protocol: it is
not OpenAI Realtime (`/v1/realtime`) and not a chat bridge.

The key, the `x-connection-id` pin and the client key authentication work as
for `/v1/fal/run`. The connection proxy is resolved for `https://fal.run`; an
HTTP or HTTPS proxy is used, and a relay, a SOCKS proxy, or a strict proxy
setting with no usable proxy is refused with 409 before anything is sent.
Redirects are refused.

## Request

```json
{
  "transport": "realtime",
  "endpoint_id": "fal-ai/fast-lcm-diffusion",
  "input": { "prompt": "a stone gate in a forest" }
}
```

- `transport` is optional and defaults to `realtime`. Other transports are
  refused with 400.
- `endpoint_id` is a full `owner/app[/subpath]` id, at most 300 characters,
  with no `.` or `..` segments. Short legacy ids are not mapped.
- `openapi` is optional: the endpoint's OpenAPI document. Its
  `x-fal-realtime.path` selects the socket path. The path must match
  `^/[a-zA-Z0-9_/-]+$` and must not contain `//`. Its
  `x-fal-realtime.input_schema` validates every input. Without an override,
  only `fal-ai/fast-lcm-diffusion` is served, on `/realtime` with the bundled
  schema. A path-only override, or an endpoint with no realtime path, is
  refused with 400 before a key is used or a socket is opened.
- `input` is one message object, validated without defaults or coercion. Its
  encoded frame is at most 8 MiB.

The API key model policy applies to `fal-ai/<endpoint_id>`.

## Response

- One `data: { artifacts, output }` event per output frame. Binary file
  content (`content` bytes with `content_type`) is listed in `artifacts` as a
  data URI; other binary values appear as `{ binary_base64 }`.
- A transport, protocol or idle failure produces `event: error` with
  `{ error, status }`, where `status` is `FAILED`, `IDLE_TIMEOUT` or
  `SUBMISSION_UNKNOWN`, and the stream ends.

Follow-up inputs use `POST /v1/fal/jobs/{session id}` with
`{ "input": { ... } }` (`202`). They are validated by the session and their
outputs arrive on the original event stream. `DELETE /v1/fal/jobs/{session id}`
closes the session. Closing the `/v1/fal/realtime` request also closes the
socket. The same ownership, 64-session cap and 410 rules apply as for
`/v1/fal/run`.

## Limits and usage

Handshake 15 s, frame 32 MiB, send buffer 1 MiB (429 beyond), input 8 MiB
(413 beyond), queued output 64 MiB, idle session 120 s. There is no reconnect
and no replay.

One dispatched realtime session is recorded after the first input is sent,
with unknown cost. An input with no output when the session ends is reported
as `SUBMISSION_UNKNOWN`: it is billable and never retried.
