# Mistral transcription

Mistral (`mistral`) serves chat, embeddings and Voxtral transcription. This page
covers transcription.

## Connect

Use your Mistral API key connection. For transcription the key is sent as
`Authorization: Bearer <key>`, only to `https://api.mistral.ai`. A base URL saved
on the connection does not change that host, and redirects are refused.

## Models

| Endpoint | Models |
| --- | --- |
| `POST /v1/audio/transcriptions` | `mistral/voxtral-mini-latest`, `mistral/voxtral-mini-2602`, `mistral/voxtral-mini-transcribe-3` |

## Request

Multipart form: `model`, `file`, and optionally `language` (two letters such
as `en`), `temperature` (0 to 1), `timestamp_granularities` (`segment` or
`word`) and `response_format=json`. A `prompt` or any other response format is
refused with HTTP 400.

## Limits

Uploads through `/v1/audio/transcriptions` are capped at 25 MiB by the route.
Translations (`/v1/audio/translations`), streaming and a `url` input in place
of an uploaded file are refused before anything is sent. One request, no retries, a 5-minute deadline and an 8 MiB
answer ceiling. A request that reached Mistral without a usable answer is
recorded once with unknown cost and is not replayed on another account.
