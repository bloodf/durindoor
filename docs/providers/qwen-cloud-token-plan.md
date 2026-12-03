# Qwen Cloud Token Plan native image, video and speech

The existing Qwen Cloud Token Plan API-key connection (`qwen-cloud-token-plan`,
public alias `qct`) also serves native DashScope image generation and native
DashScope video generation and speech synthesis. There is no new sign-in or connection type: add one
Token Plan key in the dashboard and the same selected connection is used for
chat, image, video and speech. Chat keeps its OpenAI-compatible transport, connection
test and model list.

## Endpoints and models

| Kind | Endpoint | Models |
| --- | --- | --- |
| Image | `POST /v1/images/generations` | `wan2.7-image`, `wan2.7-image-pro` |
| Video | `POST /v1/video/generations` | `happyhorse-1.1-i2v`, `happyhorse-1.1-t2v`, `happyhorse-1.1-r2v` |
| Speech | `POST /v1/audio/speech` | `qwen-audio-3.0-tts-plus` |

These model lists are this identity's own. `qwen-cloud` and `bailian-coding-plan`
list some of the same ids, so the identity comes from the request's own provider
prefix (`qwen-cloud-token-plan/` or `qct/`), never from a bare model id. A model
outside this list, or one prefixed with another identity, is refused before any
call.

## Images

Send `model` and `prompt`. Also accepted: `n` from 1 to 10, `size` as
`WIDTHxHEIGHT` or `WIDTH*HEIGHT` with sides from 64 to 8192 (the source registry
lists `1024x1024` and `2048x2048`), up to 9 public HTTPS input images through
`image`, `image_url`, `imageUrls` or `image_urls`, `negative_prompt`,
`prompt_extend`, `watermark`, `seed`, `enable_sequential`, `thinking_mode`,
`color_palette` (1 to 16 objects), `response_format: "url"`, `stream: false` and
`user` (not sent).

Refused before anything is sent: a raw `parameters` object, an empty prompt, a
non-HTTPS, private-host or `data:` input image, `response_format: "b64_json"`,
streaming, any other non-null field, and `timeout_ms` or `poll_interval_ms`.

The answer is `{ created, data: [{ url }] }`. Result URLs must be public HTTPS
and are never downloaded by the gateway.

## Video

Send `model` and `prompt`. The source builders accept `resolution`, `ratio` or
`aspect_ratio` (or a matching `size`) for models that are not image-to-video,
`duration`, `negative_prompt`, `prompt_extend`, `watermark`, `seed` and
`shot_type`. Image-to-video takes one first frame, reference-to-video takes
reference images, and media must use public HTTPS URLs. Only
`response_format: "url"` is supported.

The gateway submits one task, polls it within bounds and answers
`{ created, data: [{ url, format: "mp4" }] }`. Native task ids are not exposed,
and `/v1/videos` is not supported for this identity.

Polling options:

- `timeout_ms`: whole milliseconds from 1, capped at 600000, and the total job
  deadline including the submit. The default is 300000.
- `poll_interval_ms`: whole milliseconds from 1, raised to 1000 and capped at
  120000. The default is 2500.

Refused before the submit: a non-numeric or non-positive value, `poll_timeout_ms`
(the DashScope handler reads `timeout_ms`), and an interval that is not shorter
than the timeout. Task cancellation is not offered: the upstream API is never
cancelled.

## Regions and credentials

The key of the selected connection (`apiKey`, or `accessToken` when there is no
`apiKey`) is sent as `Authorization: Bearer <key>` and only to this identity's
fixed DashScope origin:

| Region | Image and video origin |
| --- | --- |
| Global (Singapore), the default | `https://token-plan.ap-southeast-1.maas.aliyuncs.com` |
| China (Beijing) | `https://token-plan.cn-beijing.maas.aliyuncs.com` |

A connection without a region uses Global. A region value outside the two
regions, in any of their accepted spellings, is refused before the send, and so
is a custom base URL saved on the connection. A saved source chat preset of this
identity counts as no base URL, and the region still decides. Redirects are
never followed. Connection proxy settings apply.

## Failures and accounting

- 401 is passed through and 403 with an unpaid vendor code becomes a quota
  refusal; the key is never quoted in an error.
- 429 is a rate limit and carries the upstream `Retry-After`.
- A 5xx submit, a timeout, an abort after the send, an unknown task state or an
  answer about another task is an uncertain outcome: it is recorded once as
  accepted work with unknown cost and is never resubmitted.
- A task that reports `FAILED` is an ordinary failure and records no possibly
  billed work.
- A successful image call records the returned images, any reported token counts
  and the numeric usage receipt. A successful video call records the one video
  returned. Requested duration and prompt length are never treated as billed
  usage, and cost stays unknown.

Verification uses closed mocks with synthetic keys; no live account calls are
made, and this page does not establish that any account can reach these models.

## Speech

`POST /v1/audio/speech` accepts `qct/qwen-audio-3.0-tts-plus` (or the
canonical provider prefix), `input` text and an optional `voice`. The default
voice is `longanlingxin`; voice suffixes on model ids are refused. Only MP3
and the `response_format: "json"` base64 wrapper are supported; other formats
are refused before any network call. The upstream always receives MP3 at
24000 Hz through `/api/v1/services/audio/tts/SpeechSynthesizer` on the selected
region's origin listed above. Speech requires the selected connection's API key.

Speech submits once, with a 120-second deadline and a 256 KiB request cap.
Inline base64 audio takes priority; otherwise public HTTPS audio is downloaded
without credentials, redirects or retries, with a 60-second deadline and a
50 MiB cap. Cancellation, uncertain outcomes and credential redaction retain
the native adapter controls. Successful accounting uses reported tokens and
`usage.characters`, records the served region and keeps cost unknown. A JSON
vendor error code is a failure even under HTTP 200. No transcription is offered.
