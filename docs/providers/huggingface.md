# HuggingFace speech

HuggingFace (`huggingface`, alias `hf`) serves speech
(`POST /v1/audio/speech`) through the Inference Providers router's
`hf-inference` provider, next to the existing image and transcription
models on the same connection.

## Connect

Use the existing HuggingFace connection and its access token. The token is
sent as `Authorization: Bearer <token>`, and only to
`https://router.huggingface.co/hf-inference/models/<owner>/<name>`. A base URL
saved on the connection does not change that host, and redirects are refused.
Connection proxy settings apply.

## Models

`huggingface/canopylabs/orpheus-3b-0.1-ft`, `huggingface/ResembleAI/chatterbox`
and `huggingface/hexgrad/Kokoro-82M` are listed on `/v1/models/tts`. Any other
Hub id of the form `owner/name` is also sent.

## Speech

Send `model` and `input`; the router receives `{ inputs }`. The answer is
whatever container the model produces (WAV, FLAC, MP3 or Ogg), served with
its own content type. Omit `response_format`, or use `json` for
`{ audio, format }` with base64 audio. Any other format, `voice`, `speed`
other than 1, `instructions`, `language`, a third path segment in the model
and streaming are refused before anything is sent. One request waits up to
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
