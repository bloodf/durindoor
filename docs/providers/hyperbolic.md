# Hyperbolic speech and images

Hyperbolic (`hyperbolic`, alias `hyp`) serves speech
(`POST /v1/audio/speech`) with the `melo-tts` model and image generation
(`POST /v1/images/generations`) with `SDXL1.0-base`, next to its chat models
on the same connection.

## Connect

Use the existing Hyperbolic connection and its API key. The key is sent as
`Authorization: Bearer <key>`, and only to
`https://api.hyperbolic.xyz/v1/audio/generation`. A base URL saved on the
connection does not change that host, and redirects are refused. Connection
proxy settings apply.

## Speech

Send `model: "hyperbolic/melo-tts"` and `input`. Hyperbolic returns MP3. Omit
`response_format`, or use `mp3` for raw audio or `json` for
`{ audio, format }` with base64 audio. Other formats, `voice` (Melo TTS has
no voice selection), `speed` other than 1, `instructions`, `language` and
streaming are refused before anything is sent. One request waits up to
2 minutes; the audio may be at most 25 MiB and the request body at most
256 KiB.

## Results and usage

Usage is recorded once per success on the selected connection, counted in
input characters with unknown cost.

A request whose outcome is unknown (a server error, a timeout or cancellation
after the send, a redirect, or a success without usable audio) is recorded
once on the selected connection with unknown cost. It is never retried on
another account, fallback model or combo member. Cancelling stops the wait;
it does not cancel work the provider already started.

A refused key returns 401 or 403. Spent credit returns 402 and marks only the
selected connection; a rate limit returns 429 with its reset when the provider
gives one. Error messages never echo the key, the input text or the
provider's own error text.

## Images

Send `model: "hyperbolic/SDXL1.0-base"` (or `hyp/SDXL1.0-base`) and `prompt`
(at most 8,000 characters). The key goes only to
`https://api.hyperbolic.xyz/v1/image/generation`, under the same rules as
speech. `size` may be omitted or `1024x1024`, `n` must be 1, and
`response_format` is `b64_json` (the default). Other sizes, `n` above 1, input
images or masks, sampler options such as `negative_prompt`, `seed` or `steps`,
`quality`, `style`, `output_format`, `url` or binary output and streaming are
refused before anything is sent.

One request waits up to 2 minutes for the submit and 3 minutes in total; the
answer may be at most 24 MiB and only base64 PNG, JPEG or WebP images are
returned. Usage is recorded once per success, counted in images with unknown
cost. An image request whose outcome is unknown is recorded once and never
retried, as for speech.
