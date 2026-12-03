# Deepgram speech

Deepgram (`deepgram`, alias `dg`) serves speech (`POST /v1/audio/speech`)
with its Aura voices, next to the existing transcription models on the same
connection.

## Connect

Use the existing Deepgram connection: **Dashboard → Providers → Deepgram**,
**Add Connection**, and paste a Deepgram API key. The key is sent as
`Authorization: Token <key>`, and only to `https://api.deepgram.com`. A base
URL saved on the connection does not change that host, and redirects are
refused. Connection proxy settings apply.

## Models

`deepgram/aura-asteria-en`, `deepgram/aura-luna-en` and
`deepgram/aura-stella-en` are listed on `/v1/models/tts`. Any other Aura id
of the form `aura-<voice>-<lang>` or `aura-2-<voice>-<lang>` is also sent.
The model is the voice: an OpenAI voice name in `voice` is ignored, and a
different Aura id in `voice` is refused.

## Speech

Send `model` and `input` (at most 2,000 characters). Optional: `language`,
which must match the model's language (`en` for `aura-asteria-en`).

Deepgram returns MP3. Omit `response_format`, or use `mp3` for raw audio or
`json` for `{ audio, format }` with base64 audio. Other formats, `speed`
other than 1, `instructions` and streaming are refused before anything is
sent. One request waits up to 2 minutes; the audio may be at most 50 MiB.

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
