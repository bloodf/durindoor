// Fetch and cache suggested models for providers that expose a public models API
// Fetches via backend proxy to avoid CORS issues
import api from "./api.js";

export const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const cache = new Map(); // key: serialized [type, url] → { data, expiresAt }

/**
 * Fetch suggested models for a provider using its modelsFetcher config.
 * Results are cached by type and URL for CACHE_TTL_MS; force bypasses the cache for
 * the provider page's manual Sync models action.
 * Never rejects: a non-OK status (body left unread), a transport error, or an unreadable
 * body (including an empty 204/205) or a JSON null body resolves [] and is not cached.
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
    // Bare GET; any 2xx body must parse, and an error body is never read.
    const json = await api.get(`/api/providers/suggested-models?${params}`, {
      defaultHeaders: false,
      strictSuccessJson: true,
      parseEmptyJson: true,
      skipErrorBody: true,
    });
    const data = json.data ?? [];
    cache.set(cacheKey, { data, expiresAt: Date.now() + CACHE_TTL_MS });
    return data;
  } catch {
    return [];
  }
}
