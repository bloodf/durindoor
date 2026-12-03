# OpenRouter transcription

OpenRouter (`openrouter`) routes chat, embeddings, speech, rerank and
transcription. This page covers transcription.

## Connect

Use your OpenRouter API key connection. For transcription the key is sent as
`Authorization: Bearer <key>`, only to `https://openrouter.ai`, without the
attribution headers used for chat. A base URL saved on the connection does not
change that host, and redirects are refused.

## Models

| Endpoint | Models |
| --- | --- |
| `POST /v1/audio/transcriptions` | `openrouter/deepgram/nova-3`, `openrouter/microsoft/mai-transcribe-1.5`, `openrouter/nvidia/parakeet-tdt-0.6b-v3`, `openrouter/mistralai/voxtral-mini-transcribe`, `openrouter/qwen/qwen3-asr-flash-2026-02-10`, `openrouter/google/chirp-3`, `openrouter/openai/gpt-4o-mini-transcribe`, `openrouter/openai/whisper-large-v3`, `openrouter/openai/whisper-large-v3-turbo`, `openrouter/openai/whisper-1`, `openrouter/openai/gpt-4o-transcribe` |

The transcription list is static; the chat model feed does not change it.

## Request

Multipart form: `model`, `file` (wav, mp3, flac, m4a, ogg, webm or aac), and
optionally `language`, `temperature` (0 to 1), `response_format` (`json`,
`text` or `verbose_json`) and `timestamp_granularities` (`segment` or `word`,
with `verbose_json` only). The audio is sent base64-encoded in a JSON body. A
`prompt`, `srt` or `vtt` is refused with HTTP 400.

## Limits

Uploads through `/v1/audio/transcriptions` are capped at 25 MiB by the route.
Translations (`/v1/audio/translations`), streaming and a `url` input in place
of an uploaded file are refused before anything is sent. One request, no retries, a 5-minute deadline and an 8 MiB
answer ceiling. A request that reached OpenRouter without a usable answer is
recorded once with unknown cost and is not replayed on another account.
