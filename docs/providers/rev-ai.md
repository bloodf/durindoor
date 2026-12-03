# Rev AI

Rev AI (`rev-ai`, alias `revai`) serves asynchronous transcription jobs. It has
no chat models.

## Connect

Add a Rev AI connection under **Dashboard → Providers → Rev AI** with an access
token. It is sent as `Authorization: Bearer <token>`, only to
`https://api.rev.ai`. A base URL saved on the connection does not change that
host, and redirects are refused.

## Models

| Endpoint | Models |
| --- | --- |
| `POST /v1/audio/transcriptions` | `revai/machine`, `revai/low_cost`, `revai/fusion` |

The model id is sent as the job's `transcriber`. The list is static.

## How a request runs

1. A job is submitted with the audio (`POST /speechtotext/v1/jobs`).
2. The job is polled until it is transcribed or failed.
3. The plain-text transcript is read and returned.

## Request

Multipart form: `model`, `file`, and optionally `response_format` (`json` or
`text`) and `language=en`. Other languages, `prompt`, a non-zero
`temperature`, timestamp granularities and diarization are refused with
HTTP 400.

## Limits

Uploads through `/v1/audio/transcriptions` are capped at 25 MiB by the route.
Translations (`/v1/audio/translations`), streaming and a `url` input in place
of an uploaded file are refused before anything is sent. The whole run has a 3-minute deadline and 60 s per call; the
submit is never retried. A submitted job without a usable answer is recorded
once with unknown cost and is not replayed on another account.
