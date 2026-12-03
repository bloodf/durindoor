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

## Video

`POST /v1/video/generations` runs OpenRouter's video job API on the same API
key connection. The key is sent as `Authorization: Bearer <key>`, only to
`https://openrouter.ai`, without the chat attribution headers. A saved base URL
does not change that host, and redirects are refused. `/v1/videos` is not
available for OpenRouter.

Models: `openrouter/google/veo-3.1`, `openrouter/google/veo-3.1-fast`,
`openrouter/google/veo-3.1-lite`, `openrouter/openai/sora-2-pro`,
`openrouter/kwaivgi/kling-v3.0-pro`, `openrouter/kwaivgi/kling-v3.0-std`,
`openrouter/bytedance/seedance-2.5`, `openrouter/bytedance/seedance-2.0`,
`openrouter/minimax/hailuo-3-max`, `openrouter/minimax/hailuo-3`,
`openrouter/alibaba/wan-3.0`, `openrouter/alibaba/wan-3.0-prime`,
`openrouter/x-ai/grok-imagine-video-1.5` and `openrouter/runway/gen-4.5`. The
list is static; the chat model feed does not change it.

The request takes `model` and `prompt`, and optionally `duration` or `seconds`
(whole seconds) and `aspect_ratio` (such as `16:9`). `poll_interval_ms`
(1,000 to 120,000; default 2,000) and `max_polls` (default 180) bound the
gateway's wait inside a 10-minute window and are not forwarded. Streaming,
`n` other than 1 and any other field are refused before anything is sent.

The finished clip is read from OpenRouter's own content URL (at most 64 MiB)
and returned as `{ created, data: [{ b64_json, format: "mp4", mime_type }] }`;
`b64_json` is the only `response_format`. With a saved ZDR requirement, video
is refused unless the video exception is enabled, because OpenRouter video is
not eligible for ZDR. Usage records one video per success with unknown cost. A
job whose outcome is unknown after the submit is recorded once on the selected
connection and is never replayed on another account, model or combo member.
