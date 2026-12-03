# Azure Document Intelligence OCR

Azure Document Intelligence (`azure-document-intelligence`) reads documents
with the prebuilt Read model on `POST /v1/ocr`. It is an OCR-only provider: it
has no chat models and no chat endpoint here.

## Connect

1. Open **Dashboard → Providers → Azure Document Intelligence** and choose
   **Add Connection**.
2. Paste a key of your Document Intelligence (or Azure AI services) resource.
3. Set the connection endpoint (`providerSpecificData.baseUrl`) to the
   resource origin, for example `https://my-resource.cognitiveservices.azure.com`.

The endpoint must be a bare `https` origin on an Azure AI services host
(`*.cognitiveservices.azure.com`, `.azure.us`, `.azure.cn` or
`*.api.cognitive.microsoft.com`) with no path, query, port or credentials.
Any other endpoint is refused with HTTP 400 before the key is sent. The key is
sent as `Ocp-Apim-Subscription-Key`, only to that connection's own endpoint,
for the analyze request and every status check.

## Model

| Endpoint | Model |
| --- | --- |
| `POST /v1/ocr` | `azure-document-intelligence/prebuilt-read` |

## Request

```json
{
  "model": "azure-document-intelligence/prebuilt-read",
  "document": { "type": "document_url", "document_url": "https://example.com/report.pdf" }
}
```

`document` is exactly one of `document_url` or `image_url`: a public `https`
URL, or a base64 data URL of a PDF, PNG, JPEG or TIFF of at most 50 MiB. WebP,
GIF and any field other than `model` and `document` are refused with HTTP 400
before anything is sent.

## Answer

Azure analyzes the document asynchronously. DurinDoor polls the
`Operation-Location` status URL on the same endpoint (up to 30 checks, one
second apart) and returns the whole document as one markdown page:

```json
{ "model": "prebuilt-read", "pages": [{ "index": 0, "markdown": "..." }], "usage_info": { "pages_processed": 2 } }
```

## Limits

One analyze request, no retries, one 5-minute deadline for the request and its
status checks, a 32 MiB answer ceiling and no redirects. A status URL outside
the endpoint is not followed. A document Azure accepted without a usable result
(failed or canceled analysis, exhausted status checks, unreadable answer) is
recorded once with unknown cost and is not replayed on another account.
