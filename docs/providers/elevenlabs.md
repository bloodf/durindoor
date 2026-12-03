# ElevenLabs transcription

ElevenLabs (`elevenlabs`, alias `el`) serves speech (TTS) and Scribe
speech-to-text. This page covers transcription; speech is unchanged.

## Connect

Add an ElevenLabs connection under **Dashboard → Providers → ElevenLabs** with
an API key. The key is sent as `xi-api-key`, only to
`https://api.elevenlabs.io`. A base URL saved on the connection does not change
that host, and redirects are refused.

## Models

| Endpoint | Models |
| --- | --- |
| `POST /v1/audio/transcriptions` | `el/scribe_v1`, `el/scribe_v2` (also `elevenlabs/scribe_v1`, `elevenlabs/scribe_v2`) |

The bare id `elevenlabs/speech-to-text` is a KIE model and keeps routing to KIE.

## Request

Multipart form: `model`, `file`, and optionally `language` (a two- or
three-letter code) and `response_format` (`json`, `text` or
`verbose_json`). Any other field is refused with HTTP 400.

## Limits

Uploads through `/v1/audio/transcriptions` are capped at 25 MiB by the route.
Translations (`/v1/audio/translations`), streaming and a `url` input in place
of an uploaded file are refused before anything is sent. One request, no retries, a 5-minute deadline and an 8 MiB
answer ceiling. A request that reached ElevenLabs without a usable answer is
recorded once with unknown cost and is not replayed on another account.
