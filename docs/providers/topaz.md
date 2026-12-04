# Topaz image enhancement

Use `topaz/topaz-enhance` with `POST /v1/images/generations` and a saved
Topaz API key. The native adapter sends one multipart request to
`https://api.topazlabs.com/image/v1/enhance`, using `X-API-Key` (saved `apiKey`,
then `accessToken`). Connection base URLs are ignored; connection proxy settings apply.

Supply exactly one inline PNG, JPEG or WebP (data URI or bare base64, at most
20 MiB) using `image`, `image_url`, `image_urls` or `imageUrls`. Remote URLs
are refused. Optional `size` is `WIDTHxHEIGHT`, with each side from 1 to 8192;
the advertised size is `1024x1024`. Only `n: 1` is supported. The optional
prompt is echoed as `revised_prompt`, never sent upstream (maximum 8000 characters).

The default `response_format: "url"` returns an inline data URL;
`"b64_json"` returns base64. Output is bounded to 48 MiB. Streaming, binary
output, masks, edits, upscale-specific controls and unknown fields are refused.
This registration does not expose `/v1/images/edits` or an upscale endpoint.

Submission has a 180-second deadline and the complete operation a 240-second
deadline. Cancellation aborts the request. Redirects and foreign-origin responses
are refused. Uncertain submissions and unreadable successful responses retain
accepted-job accounting and are never replayed. A successful response records
one image with unknown cost; 402 marks connection quota exhaustion and 429
preserves bounded Retry-After evidence. Upstream error bodies and credentials
are not returned to callers.
