# native-syntx-media

SYNTX.ai media adapters (#1234, parent #2034), ported from OmniRoute commit
`c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT). SYNTX has no official API:
these adapters drive the unofficial web-session flow with a site JWT.
`registration.json` is the machine-readable record. `tests/unit/native-syntx-media.test.js`
checks it against the running gateway.

## Readiness

`status` is `registered-not-live-qualified`. The gateway registers and dispatches the
operations below under `syntx` and its alias `stx`. Only synthetic fixtures back
them. No live SYNTX request, account or capture has qualified any operation.

| Operation | Service kind | Routes | Dispatch |
| --- | --- | --- | --- |
| image | `image` | `/v1/images/generations` | `imageProviders` map → `syntxImageAdapter` |
| image edit | `image` | `/v1/images/edits` | `imageEditCore` map → mask/JSON refusal, then `syntxImageAdapter.edit` |
| video | `video` | `/v1/video/generations` (not `/v1/videos`) | `videoProviders` map → `syntxVideoAdapter` |
| speech | `tts` | `/v1/audio/speech` | `ttsProviders` map → `syntxTtsAdapter` |
| transcription | `stt` | `/v1/audio/transcriptions` (not translations) | `sttCore` → `syntxSttAdapter.transcribe` |
| music | `music` | `/v1/music/generations`, `/v1/audio/music` | `musicGenerationCore` → `syntxMusicAdapter.generate`; a `requestId` poll gets 400 |
| upscale | none | none | **unregistered** |

Upscale stays unregistered. The registry declares no upscale kind, config block or
model row. The upscale core registers only Topaz and Stability AI, so a SYNTX
upscale model gets 400 "No upscale adapter is configured". It reads no credential
and sends no request. The `modalities.upscale` block only records the upscale
unit's ownership. Its exact shape is checked by `tests/helpers/upscale-staging-guard.js`,
so do not edit it. Known gap: `GET /v1/images/upscale` still lists the upscale
unit's own source catalog, which includes the SYNTX rows. Removing those rows needs
a runtime change outside this unit.

## Contract

- Models: only exact seed-catalog ids for the requested kind, with an optional
  `syntx/` or `stx/` prefix. A bare id must be unique within that kind. There is no
  default model, passthrough or live discovery.
- Credentials: requests read only the selected connection's fields, with no shared
  cache or environment fallback. A non-JWT value gets 401 before any request. The
  JWT is sent only to `https://api.syntx.ai`, whatever base URL is stored, and
  traffic uses the connection's proxy. Downloads never carry a credential.
- Validation: `response_format` and input references (count, scheme, public
  https, uploads) are checked before any submit.
- No replay: chat creation and uploads are not retried. Generate and transcribe
  are sent once. Any failure after SYNTX may have received the request returns
  `acceptedJob`, and the route handlers record it once on the selected account
  and stop fallback.
- Errors never quote the upstream body. Accounting records an unknown cost.

## Tests

The tests run against closed mocks: an unexpected request fails, every JWT is
synthetic and DNS answers are injected. Passing says nothing about the live service.
