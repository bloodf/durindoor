# Xiaomi MiMo speech

Xiaomi MiMo (`xiaomi-mimo`, aliases `mimo`, `mimo-desktop`, `xmd`) serves
speech (`POST /v1/audio/speech`) with the MiMo V2.5 TTS models, next to its
chat models.

## Connect

Speech needs an **API key** connection (`sk-…`). A Xiaomi account session
connection is refused with 401 before anything is sent; its session is never
sent to the speech API. The key is sent as `Authorization: Bearer <key>`, and
only to `https://api.xiaomimimo.com/v1/chat/completions`. A base URL saved on
the connection does not change that host, and redirects are refused.
Connection proxy settings apply.

## Models

`xiaomi-mimo/mimo-v2.5-tts`, `xiaomi-mimo/mimo-v2.5-tts-voicedesign` and
`xiaomi-mimo/mimo-v2.5-tts-voiceclone`.

## Speech

Send `model` and `input`. The voice comes from `voice`, else the
connection's default voice, else `mimo_default`; a `model/voice` suffix is
refused. `response_format` may be `mp3` (default), `wav`, or `json` for
`{ audio, format }` with base64 MP3. Other formats, `speed` other than 1,
`instructions`, `language` and streaming are refused before anything is
sent. One request waits up to 2 minutes; the audio may be at most 25 MiB and
the request body at most 256 KiB.

## Results and usage

Usage is recorded once per success on the selected connection, counted in
input characters with unknown cost.

A request whose outcome is unknown (a server error, a timeout or cancellation
after the send, a redirect, or a success without usable audio) is recorded
once on the selected connection with unknown cost. It is never retried on
another account, fallback model or combo member. Cancelling stops the wait;
it does not cancel work the provider already started.

A refused key returns 401 or 403. Spent credit returns 402 and marks only the
selected connection; a rate limit returns 429 with its reset when the provider
gives one. Error messages never echo the key, the input text or the
provider's own error text.
