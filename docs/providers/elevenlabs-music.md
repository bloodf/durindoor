# ElevenLabs music

ElevenLabs (`elevenlabs`, alias `el`) serves speech (TTS), Scribe
speech-to-text and Eleven Music on one connection. This page covers music; the
other kinds are unchanged.

## Connect

There is no new sign-in. Use the ElevenLabs connection you already have. The
API key is sent as `xi-api-key`, only to `https://api.elevenlabs.io/v1/music`.
An access token saved on the connection is used as `xi-api-key` only when no
API key is present. A base URL saved on the connection does not change that
host, and redirects are refused.

## Models

| Endpoint | Models |
| --- | --- |
| `POST /v1/music/generations` | `el/music_v1`, `el/music_v2`, `el/music_v2_5` (also `elevenlabs/music_v1`, `elevenlabs/music_v2`, `elevenlabs/music_v2_5`) |

The list is static: ElevenLabs publishes no music model listing, so the gateway
keeps the three pinned ids. This page describes what the gateway sends and
accepts; it does not claim that any of them is available on your account.

## Request

JSON body with `model` and exactly one of `prompt` or `composition_plan`.
Optional fields: `music_length_ms` (or `duration` in seconds),
`force_instrumental` (or `instrumental`), `seed`, `finetune_id`,
`respect_sections_durations`, `store_for_inpainting`, `sign_with_c2pa`,
`output_format`, `response_format` (`b64_json` only), `stream` (`false` only)
and `user`. Any other field is refused with HTTP 400.

`music_length_ms` wins over `duration`, and `force_instrumental` wins over
`instrumental`.

## Limits

- `prompt` is at most 4100 characters; `composition_plan` is at most 256 KiB.
- `music_length_ms` is an integer from 3000 to 600000.
- `seed` is an integer from 0 to 2147483647.
- `output_format` is `<codec>_<sample rate>[_<bitrate>]` with codec `mp3`,
  `pcm`, `ulaw`, `alaw`, `opus` or `wav`. It defaults to `mp3_44100_128`.

Streaming is refused on this route, and there is no job id to poll: a
`request_id` is refused with HTTP 400.

## Response

`{ object: "music.generation", created, provider: "elevenlabs", model, status: "completed", data: [{ b64_json, format, mime_type, duration_seconds? }] }`

`format` comes from the answer's content type, then from the requested codec.
`duration_seconds` is present only for a WAV answer. Containers the gateway
cannot recognise are refused.

## Failures

One request, never retried. A 4xx refusal is returned as is, except that an
unlisted 4xx becomes HTTP 502. A 5xx, a lost answer or an unusable 2xx body may
have been billed by ElevenLabs: it is recorded once with unknown cost, is not
replayed on another account, and the response carries the accepted-job header.
The whole call is bounded by a 5-minute deadline and a 128 MiB answer ceiling,
and a client that disconnects cancels the request.
