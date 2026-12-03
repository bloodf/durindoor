# Hyperbolic speech

Hyperbolic (`hyperbolic`, alias `hyp`) serves speech
(`POST /v1/audio/speech`) with the `melo-tts` model, next to its chat models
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
