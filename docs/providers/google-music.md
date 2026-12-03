# Gemini music

The Gemini API (`gemini`) serves chat, embeddings, image, speech,
transcription, Live and Lyria 3 music on one connection. This page covers
music; the other kinds are unchanged.

This is the Gemini API (AI Studio) Lyria 3 path. Vertex AI Lyria 2 is a
different provider and a different wire call: use `vx/lyria-002` for it.

## Connect

There is no new sign-in. Use the Gemini connection you already have:

- **API key.** It is sent as `x-goog-api-key` and wins when an access token is
  also present.
- **OAuth access token.** It is sent as `Authorization: Bearer`.

Requests go only to `https://generativelanguage.googleapis.com/v1beta/models`.
A base URL saved on the connection does not change that host, and redirects are
refused.

## Models

| Endpoint | Models |
| --- | --- |
| `POST /v1/music/generations` | `gemini/lyria-3-pro-preview`, `gemini/lyria-3-clip-preview`, `gemini/lyria-3.5` |

The three ids are static. Model discovery on a Gemini connection also reads
`models.list`: a row whose id starts with `lyria-` and that lists
`generateContent` is classified as music, never as chat. This page describes
what the gateway sends and accepts; it does not claim that any of these models
is available on your account.

## Request

JSON body with `model` and `prompt`. `response_format` accepts `b64_json` only,
`stream` accepts `false` only, and `user` must be a string. Any other field is
refused with HTTP 400.

The prompt is trimmed and sent as
`{ contents: [{ role: "user", parts: [{ text }] }] }`, with no
`generationConfig`.

## Limits

- `prompt` is required, non-empty after trimming, and at most 32000
  characters.
- Streaming is refused on this route, and there is no job id to poll: a
  `request_id` is refused with HTTP 400.

## Response

`{ object: "music.generation", created, provider: "gemini", model, status: "completed", data: [{ b64_json, format, mime_type, duration_seconds? }] }`

The audio comes from the first inline part of the answer, so `format` follows
that part's mime type (`mp3`, `wav`, `ogg`, `flac`, `aac`, `m4a` or `webm`).
`duration_seconds` is present only for a WAV answer. An unknown mime type,
invalid base64 or bytes that do not match the claimed container are refused.

## Failures

One request, never retried. A 400, 401, 403, 404, 429 or 503 refusal is
returned as is, except that an unlisted status becomes HTTP 502. Any other
5xx, a lost answer, an unusable 2xx body or a blocked prompt may have been
billed by Google: it is recorded once with unknown cost, is not replayed on
another account, and the response carries the accepted-job header. The whole
call is bounded by a 5-minute deadline and a 64 MiB answer ceiling, and a
client that disconnects cancels the request.
