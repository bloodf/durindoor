# Speechmatics

Speechmatics (`speechmatics`, alias `sm`) serves batch transcription jobs. It
has no chat models.

## Connect

Add a Speechmatics connection under **Dashboard → Providers → Speechmatics**
with an API key. It is sent as `Authorization: Bearer <key>`, only to
`https://asr.api.speechmatics.com`. A base URL saved on the connection does not
change that host, and redirects are refused.

## Models

| Endpoint | Models |
| --- | --- |
| `POST /v1/audio/transcriptions` | `sm/enhanced` (also `speechmatics/enhanced`) |

The model id is sent as the job's `operating_point`. The list is static.

## How a request runs

1. A job is submitted with its config and the audio (`POST /v2/jobs`).
2. The job is polled until it is done.
3. The plain-text transcript is read and returned.

## Request

Multipart form: `model`, `file`, and optionally `language` (a code such as
`en`, or `auto`, the default) and `response_format` (`json` or `text`).
`prompt`, a non-zero `temperature`, timestamp granularities and diarization are
refused with HTTP 400.

## Limits

Uploads through `/v1/audio/transcriptions` are capped at 25 MiB by the route.
Translations (`/v1/audio/translations`), streaming and a `url` input in place
of an uploaded file are refused before anything is sent. The whole run has a 4-minute deadline and 60 s per call; the
submission is never retried. A submitted job without a usable answer is
recorded once with unknown cost and is not replayed on another account.
