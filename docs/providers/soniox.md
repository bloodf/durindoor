# Soniox speech and transcription

Soniox (`soniox`, alias `sx`) serves native text-to-speech and asynchronous
speech-to-text. It is an audio-only provider with no chat models.

## Connect

1. Open **Dashboard → Providers → Soniox** and choose **Add Connection**.
2. Paste an API key from your Soniox console and save.

Validation reads `GET https://api.soniox.com/v1/transcriptions` with the key;
401 or 403 means the key is invalid. The key is sent as
`Authorization: Bearer <key>` to `https://api.soniox.com` and
`https://tts-rt.soniox.com` only. A base URL saved on the connection does not
change those hosts, and redirects are refused.

## Models

| Kind | Endpoint | Models |
| --- | --- | --- |
| Speech | `POST /v1/audio/speech` | `sx/tts-rt-v2`, `sx/tts-rt-v1` (deprecated upstream) |
| Transcription | `POST /v1/audio/transcriptions` | `sx/stt-async-v5`, `sx/stt-async-v4` |

`soniox/<model>` works the same way. The list is static.

## Speech

One request to `https://tts-rt.soniox.com/tts`. The voice is `voice` or a
`model/voice` suffix (default `Adrian`; OpenAI stock voice names map to
`Adrian`). `language` defaults to `en`. `response_format` is `mp3` (the
default), `wav`, `opus` or `json`. Text is limited to 256 KiB and audio to
50 MiB; one request waits at most 2 minutes.

## Transcription

The file (at most 100 MiB) is uploaded to `/v1/files`, one job is created on
`/v1/transcriptions`, its status is polled every 2 seconds for at most
2 minutes, and the transcript is read once. The whole request ends within
4 minutes and each call within 1 minute. `response_format` is `json`, `text`
or `verbose_json`. Translations are not available.

## Usage and failures

Usage counts input characters for speech and audio seconds when reported for
transcription; cost is unknown. The upload, job create and speech request are
never retried. Once a job or speech request may have been accepted, an unknown
outcome (timeout, cancellation, server error, unreadable answer) is recorded
once on the selected connection and never retried on another account, model
or combo member. Error messages never echo the key or Soniox's own text.
