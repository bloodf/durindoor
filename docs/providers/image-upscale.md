# Image upscale

`POST /v1/images/upscale` upscales one source image on a saved Topaz or
Stability AI API-key connection. `GET /v1/images/upscale` lists the upscale
models. Both use the same client API key as the other `/v1` routes.

## Models

| Model | Provider | Factors | Notes |
| --- | --- | --- | --- |
| `topaz/topaz-enhance` | Topaz | 2, 4 | Raw image answer; optional `size` instead of a factor |
| `stability-ai/fast` | Stability AI | 4 | No prompt |
| `stability-ai/conservative` | Stability AI | 4 | `prompt` required |
| `stability-ai/creative` | Stability AI | 4 | `prompt` required; asynchronous job polled by the gateway |

A bare model id such as `topaz-enhance` or `fast` works when only one
provider offers it.

Other ids answer without a credential read or network call:

- `adobe-firefly/…`, `firefly/…` and `adobe-firefly-api/…` answer `501`. The
  consumer Firefly upsample needs a firefly.adobe.com web session, which this
  gateway does not accept, and the Firefly Services API documents no
  equivalent upscale operation.
- `syntx/…` and `stx/…` appear in the discovery list but answer `400` ("no
  upscale adapter is configured"). The SYNTX upscale adapter is not registered.

## Request

```json
{
  "model": "topaz/topaz-enhance",
  "image": "data:image/png;base64,iVBORw0KGgo...",
  "factor": 2,
  "response_format": "b64_json"
}
```

- **Source image**: exactly one, as a data URI, bare base64 or a public
  `http(s)` URL. Accepted fields: `image`, `image_url`, `imageUrl`, `images`,
  `image_urls`, `imageUrls`, `input_image`, `input_images`, `source_image`,
  `promptImage`, `prompt_image`, `reference_image`, `reference_images`,
  `referenceImages`, the same names under `provider_options`, or an image part
  in `messages[].content[]`. PNG, JPEG or WebP, at most 20 MiB.
- **Factor**: `factor`, `scale`, `upscale_factor`, `upscaleFactor`,
  `upsampler_factor` or `upsamplerFactor`. It must be one of the model's
  factors; other values are refused, not rounded.
- **Creativity**: Stability `conservative` and `creative` take `creativity`,
  `creativity_percent` or `creativityPercent`. Topaz takes `creativity` or
  `face_enhancement_creativity` only with `face_enhancement: true`.
- **Topaz options**: `size` or `output_size` (`WIDTHxHEIGHT`, each side at
  most 16000, not combined with a factor), `output_format`, `topaz_model`,
  `sharpen`, `denoise`, `fix_compression`, `face_enhancement`,
  `face_enhancement_strength`.
- **Stability options**: `output_format`, `negative_prompt`, `seed`;
  `creative` also takes `style_preset` and `timeout_ms`.
- `response_format` is `url` (default, a `data:` URL) or `b64_json`. `n`
  must be `1` and `stream` must be `false`.

Unknown fields, conflicting aliases, unsupported factors and options a model
does not take are refused with `400` before any account is selected.

## Response

```json
{
  "created": 1800000000,
  "data": [{ "b64_json": "..." }],
  "upscale": { "provider": "topaz", "model": "topaz-enhance", "factor": 2, "output_format": "png", "mime": "image/png", "width": 200, "height": 100 }
}
```

`GET /v1/images/upscale` answers `{ "object": "list", "data": [{ "id", "name", "provider", "format" }] }`.

## Safety and limits

- Remote source images are fetched by the gateway only from public hosts,
  with no credential, cookie or vendor header, at most 3 redirects (each
  re-validated) and a 30-second deadline. Loopback, private and credentialed
  URLs are refused before any account is selected.
- Vendor calls go only to `https://api.topazlabs.com` and
  `https://api.stability.ai`. Redirects and answers from another origin are
  refused. The submit deadline is 180 seconds and the whole operation 600
  seconds; the Stability creative job is polled every 3 seconds for at most
  300 seconds. Cancelling the request aborts the vendor call.
- Results are bounded to 48 MiB and must be the requested image format.
- Upstream error bodies and credentials are never returned.

## Accounting

A success records one image with unknown cost. A failure after the vendor may
have run the job (timeout or disconnect after send, 5xx, redirect, unreadable
or wrong-format result, Stability job failure) is recorded once as accepted
work, carries the `x-durindoor-accepted-job: 1` header and is never resent to
another connection. `402` marks the connection's quota as exhausted, `429`
keeps the vendor `Retry-After`, and `401`/`403` are returned without accepted
work.
