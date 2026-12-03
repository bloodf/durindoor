# Gladia

Gladia (`gladia`) serves pre-recorded transcription. It has no chat models.

## Connect

Add a Gladia connection under **Dashboard → Providers → Gladia** with an API
key. The key is sent as `x-gladia-key`, only to `https://api.gladia.io`. A base
URL saved on the connection does not change that host, and redirects are
refused.

## Models

| Endpoint | Models |
| --- | --- |
| `POST /v1/audio/transcriptions` | `gladia/solaria-1`, `gladia/solaria-mini` |

The list is static; Gladia is not asked for models.

## How a request runs

1. The audio is uploaded (`POST /v2/upload`).
2. A pre-recorded job is submitted with the returned audio URL and the model.
3. The job result is polled until it is done, then `{ text }` is returned.

## Request

Multipart form: `model`, `file`, and optionally `response_format` (`json` or
`text`). `language`, `prompt`, a non-zero `temperature`, timestamp
granularities and diarization are refused with HTTP 400.

## Limits

Uploads through `/v1/audio/transcriptions` are capped at 25 MiB by the route.
Translations (`/v1/audio/translations`), streaming and a `url` input in place
of an uploaded file are refused before anything is sent. The whole run has a 4-minute deadline (60 s per upload or
submit call, 15 s per poll, 2 minutes of polling). The upload and the submit are
never retried. A submitted job without a usable answer is recorded once with
unknown cost and is not replayed on another account.
