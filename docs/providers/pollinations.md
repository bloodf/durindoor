# Pollinations images and audio

The existing Pollinations connection (`pollinations`, alias `pol`) serves image
generation on `POST /v1/images/generations` through a native adapter. Chat is
unchanged.

## Connect

Pollinations works without a key for its free catalog. A saved API key is sent
as `Authorization: Bearer <key>`, only to
`https://gen.pollinations.ai/v1/images/generations`. Keyless placeholders are
sent without any `Authorization` header. A base URL saved on the connection does
not change that host, and redirects are refused. Connection proxy settings
apply.

## Models

| Model | Name |
| --- | --- |
| `pollinations/klein` | FLUX.2 Klein 4B |
| `pollinations/flux` | Flux Schnell |
| `pollinations/zimage` | Z-Image Turbo |
| `pollinations/qwen-image` | Qwen Image Plus (also takes one reference image) |
| `pollinations/wan-image` | Wan 2.7 Image |
| `pollinations/gpt-image-2` | GPT Image 2 |
| `pollinations/gptimage-large` | GPT Image 1.5 |
| `pollinations/gptimage` | GPT Image 1 Mini |

The `pol/` prefix works too. Some models need a key; a keyless request that
Pollinations refuses answers 401 and does not mark the connection out of
credit. The OpenAI `/v1/images/edits` route is not offered for Pollinations.

## Requests

`prompt` is required. `size` is `1024x1024` or `512x512`, `n` from 1 to 10, and
`response_format` is `url` (the default) or `b64_json`. Binary output and
streaming are refused before anything is sent. One request waits up to
3 minutes.

## Results and usage

Usage is recorded once per success on the selected connection, counted in
images with unknown cost.

A request whose outcome is unknown (a server error, a timeout or cancellation
after the send, a redirect, an answer from another origin, or a success without
a usable image) is recorded once on the selected connection with unknown cost.
It is never retried on another account, fallback model or combo member.
Cancelling stops the wait; it does not cancel work the provider already
started.

A refused key returns 401 or 403. Spent credit returns 402 and marks only the
selected connection; a rate limit returns 429 with its reset when the provider
gives one. Error messages never echo the key or the provider's own error text.

## Speech and transcription

| Kind | Endpoint | Models |
| --- | --- | --- |
| Speech | `POST /v1/audio/speech` | `pollinations/default` (also `pol/default`) |
| Transcription | `POST /v1/audio/transcriptions` | `pollinations/whisper` (also `pol/whisper`) |

Audio needs a saved Pollinations API key on the selected connection. Without
one, or with a placeholder key, the request is refused before anything is
sent; keyless chat and images are unchanged. The list is static and is not
inferred from the chat model list.

Speech sends one request to `https://gen.pollinations.ai/v1/audio/speech`.
The voice is `voice` or a `model/voice` suffix (default `alloy`).
`response_format` is `mp3` (the default), `opus`, `ogg`, `aac`, `flac`,
`wav` or `json`. Text is limited to 256 KiB and audio to 50 MiB; one request
waits at most 2 minutes.

Transcription sends one multipart request to
`https://gen.pollinations.ai/v1/audio/transcriptions` with a file of at most
25 MiB. `response_format` is `json`, `text` or `verbose_json`. One request
waits at most 5 minutes. Translations are not available.

The key is sent as `Authorization: Bearer <key>` to
`https://gen.pollinations.ai` only and redirects are refused. Usage counts
input characters for speech and audio seconds when reported for
transcription; cost is unknown. A request whose outcome is unknown after the
send is recorded once on the selected connection and never retried.
