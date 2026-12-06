import { PROVIDERS } from "open-sse/config/providers.js";

/**
 * Exchange a GigaChat Basic credential for an access token.
 *
 * `fetcher(url, options)` performs the request, so each caller keeps its own
 * transport (connection proxy, validation probe, ...). Returns the access token,
 * or null when the exchange is not ok or the body is not JSON.
 */
export async function exchangeGigaChatApiKey(apiKey, fetcher) {
  const cfg = PROVIDERS.gigachat;
  const res = await fetcher(cfg.tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      Authorization: `Basic ${apiKey}`,
      RqUID: crypto.randomUUID()
    },
    body: new URLSearchParams({ scope: cfg.tokenScope || "GIGACHAT_API_PERS" })
  });

  if (!res.ok) return null;
  const token = await res.json().catch(() => null);
  return token?.access_token || null;
}
