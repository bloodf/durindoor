# Mistral transcription and OCR

Mistral (`mistral`) serves chat, embeddings, Voxtral transcription and document
OCR. This page covers transcription and OCR.

## Connect

Use your Mistral API key connection. For transcription the key is sent as
`Authorization: Bearer <key>`, only to `https://api.mistral.ai`. A base URL saved
on the connection does not change that host, and redirects are refused.

## Models

| Endpoint | Models |
| --- | --- |
| `POST /v1/audio/transcriptions` | `mistral/voxtral-mini-latest`, `mistral/voxtral-mini-2602`, `mistral/voxtral-mini-transcribe-3` |

## Request

Multipart form: `model`, `file`, and optionally `language` (two letters such
as `en`), `temperature` (0 to 1), `timestamp_granularities` (`segment` or
`word`) and `response_format=json`. A `prompt` or any other response format is
refused with HTTP 400.

## Limits

Uploads through `/v1/audio/transcriptions` are capped at 25 MiB by the route.
Translations (`/v1/audio/translations`), streaming and a `url` input in place
of an uploaded file are refused before anything is sent. One request, no retries, a 5-minute deadline and an 8 MiB
answer ceiling. A request that reached Mistral without a usable answer is
recorded once with unknown cost and is not replayed on another account.

## OCR

`POST /v1/ocr` reads a document with Mistral OCR on the same API key connection.
The key is sent as `Authorization: Bearer <key>`, only to
`https://api.mistral.ai/v1/ocr`.

| Endpoint | Models |
| --- | --- |
| `POST /v1/ocr` | `mistral/mistral-ocr-latest`, `mistral/mistral-ocr-2512`, `mistral/mistral-ocr-4-1`, `mistral/mistral-ocr-4` |

Retired ids (`mistral-ocr-2503`, `mistral-ocr-2505`, `mistral-ocr-4-0`) are
refused.

```json
{
  "model": "mistral/mistral-ocr-latest",
  "document": { "type": "document_url", "document_url": "https://example.com/report.pdf" },
  "pages": [0, 1]
}
```

`document` is exactly one of `document_url` or `image_url` (`image_url` may be
`{ "url": ... }`): a public `https` URL, or a base64 data URL of a PDF, PNG,
JPEG, WebP, GIF or TIFF of at most 50 MiB. Besides `model` and `document`, only
`pages`, `image_limit` and `image_min_size` are forwarded. Other Mistral OCR
fields (`table_format`, `include_image_base64`, annotations and so on) are
refused with HTTP 400 before anything is sent.

The answer is `{ "model", "pages": [{ "index", "markdown" }], "usage_info" }`,
with pages sorted by index. One request, no retries, a 5-minute deadline, a
32 MiB answer ceiling and no redirects. A request that reached Mistral without a
usable answer is recorded once with unknown cost and is not replayed on another
account.
