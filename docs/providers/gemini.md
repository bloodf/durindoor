# Gemini Live file transcription

Gemini (`gemini`) serves chat, media and transcription. This page covers the
Gemini Live file transcription model; `gemini-3.5-transcribe` and the other
Gemini transcription models keep their existing path.

## Connect

Use your Gemini connection. An API key is sent as `x-goog-api-key`; an OAuth
connection sends `Authorization: Bearer <token>`. Both go only to
`wss://generativelanguage.googleapis.com`; a base URL saved on the connection
does not change that host.

## Models

| Endpoint | Models |
| --- | --- |
| `POST /v1/audio/transcriptions` | `gemini/gemini-3.5-transcribe-live` |

The same id stays listed as a `live` model for the realtime relay.

## Request

Multipart form: `model`, `file`, and optionally `language`, `prompt` and
`response_format=json`. The answer is `{ text }`. `temperature`, timestamp
granularities, diarization, `custom_vocabulary`, `mode` and
`chunking_strategy` are refused with HTTP 400.

A 16 kHz mono 16-bit PCM WAV is sent as is. Other uploads (MP3, FLAC, Ogg, M4A,
WebM, AAC or other WAV) are converted locally with ffmpeg found at
`/usr/bin`, `/usr/local/bin` or `/opt/homebrew/bin` (the Docker image ships
`/usr/bin/ffmpeg`). Without ffmpeg those uploads get HTTP 503.

## Limits

Uploads through `/v1/audio/transcriptions` are capped at 25 MiB by the route.
Translations (`/v1/audio/translations`), streaming and a `url` input in place
of an uploaded file are refused before anything is sent. Audio is limited to 10 minutes and the whole session to
2 minutes; the request is never retried. A session in which audio left without
a usable answer is recorded once with unknown cost and is not replayed on
another account.
