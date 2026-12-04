// Fetch and cache suggested models for providers that expose a public models API
// Fetches via backend proxy to avoid CORS issues

import { get } from "./api.js";

export const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const cache = new Map(); // key: serialized [type, url] → { data, expiresAt }

/**
 * Fetch suggested models for a provider using its modelsFetcher config.
 * Results are cached by type and URL for CACHE_TTL_MS; force bypasses the cache for
 * the provider page's manual Sync models action.
 *
 * The read is a same-origin JSON request through the shared client. Anything that is
 * not a readable catalog (a non-OK status, a transport failure, a JSON `null` body, a
 * malformed body, an empty body, a 204/205 reply) resolves to an empty list and is
 * not cached, so the next call asks the route again.
 * @param {{ url: string, type: string }} fetcher
 * @param {{ force?: boolean }} options
 * @returns {Promise<Array<{ id: string, name: string, contextLength?: number }>>}
 */
export async function fetchSuggestedModels(fetcher, { force = false } = {}) {
  if (!fetcher?.url || !fetcher?.type) return [];

  const cacheKey = JSON.stringify([fetcher.type, fetcher.url]);
  const cached = force ? null : cache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  try {
    const params = new URLSearchParams({ url: fetcher.url, type: fetcher.type });
    // Same-origin read: the shared client is asked for a bare GET, so the request
    // keeps the shape the dashboard sent before the migration (no default JSON
    // content type, no body).
    const json = await get(`/api/providers/suggested-models?${params}`, { defaultHeaders: false });
    // A JSON `null` body, a malformed body, an empty body and a 204/205 reply all
    // mean "no readable catalog": the shared client reports every one of them as
    // null, and reading `.data` from them used to fail. Keep that failure an empty
    // list that is NOT cached, so the next call asks again.
    if (json === null || json === undefined) return [];
    const data = json.data ?? [];
    cache.set(cacheKey, { data, expiresAt: Date.now() + CACHE_TTL_MS });
    return data;
  } catch {
    // A non-OK answer and a transport failure were both an empty list here; the
    // shared client reports them as a structured HTTP error or a network error.
    return [];
  }
}
