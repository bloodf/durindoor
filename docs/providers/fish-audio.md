# Fish Audio speech

Fish Audio (`fish-audio`, aliases `fish` and `fishaudio`) serves speech
(`POST /v1/audio/speech`) through a native adapter.

## Connect

**Dashboard → Providers → Fish Audio**, **Add Connection**, and paste a Fish
Audio API key. The key is sent as `Authorization: Bearer <key>`, and only to
`https://api.fish.audio`. A base URL saved on the connection does not change
that host, and redirects are refused. Connection proxy settings apply.

## Models

`fish-audio/s2.1-pro-free`, `fish-audio/s2.1-pro`, `fish-audio/s2-pro`,
`fish-audio/s1` and the legacy `fish-audio/speech-1.6` and
`fish-audio/speech-1.5`. The model id travels in Fish's `model` header.

## Speech

Send `model` and `input`. Pick a voice model (reference id) with `voice`,
with the model suffix `fish-audio/s1/<reference_id>`, or with
`provider_options.fishaudio.reference_id` (one id or up to 16). A suffix and
`voice` that name different voices are refused.

`response_format` (in the body or the query) may be `mp3` (default), `wav`,
`pcm` or `opus` (`ogg` means `opus`); a query `json` wraps the audio as
`{ audio, format }`. `speed` from 0.5 to 2 becomes `prosody.speed`.

`provider_options.fishaudio` accepts `temperature`, `top_p`, `chunk_length`,
`normalize`, `sample_rate`, `mp3_bitrate` (mp3 only), `opus_bitrate` (opus
only), `latency`, `max_new_tokens`, `repetition_penalty`,
`min_chunk_length`, `condition_on_previous_chunks`, `early_stop_threshold`,
`features` and `prosody` (`speed`, `volume`, `normalize_loudness`).
Unknown options, inline `references`, `instructions`, `language` and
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
