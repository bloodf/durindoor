# Vertex DeepSeek-OCR

Vertex DeepSeek-OCR (`vertex-deepseek-ocr`) reads documents with a DeepSeek-OCR
model you deployed yourself on Vertex AI Model Garden, through
`POST /v1/ocr`. It is an OCR-only provider with no built-in model list.

Google's managed `deepseek-ocr-maas` model was retired on 2026-10-21 and is
refused in any spelling.

## Connect

1. Open **Dashboard → Providers → Vertex DeepSeek-OCR** and choose
   **Add Connection**.
2. Paste a Service Account JSON key, an authorized-user (ADC) JSON file, or an
   access token.
3. Set `providerSpecificData.project` (or `projectId`) to your Google Cloud
   project, unless the Service Account JSON carries it, and optionally
   `region` (or `location`; default `us-central1`).

Requests go only to
`https://aiplatform.googleapis.com/v1/projects/{project}/locations/{region}/endpoints/openapi/chat/completions`
with `Authorization: Bearer <token>`. A Service Account or ADC token is minted
for each request (bounded to 15 seconds) after the request was validated. A
base URL saved on the connection is refused, not followed.

## Request

```json
{
  "model": "vertex-deepseek-ocr/<your-deployed-model-id>",
  "document": { "type": "image_url", "image_url": "https://example.com/page.png" }
}
```

`document` is exactly one of `document_url` or `image_url`: a public `https`
URL, or a base64 data URL of a PNG, JPEG, WebP, GIF or TIFF image. Inline PDFs
and any field other than `model` and `document` are refused with HTTP 400 before
anything is sent.

## Answer

```json
{ "model": "...", "pages": [{ "index": 0, "markdown": "..." }] }
```

When the model answers with a JSON `pages` document, its pages are returned;
otherwise the answer text is one markdown page.

## Limits

One request, no retries, a 5-minute deadline, a 32 MiB answer ceiling and no
redirects. A request that reached Vertex without a usable answer is recorded
once with unknown cost and is not replayed on another account.
