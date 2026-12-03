/**
 * Native /v1/search adapters (#2034, register-native-12-search).
 *
 * Each provider below owns one bounded request on a fixed origin: it checks
 * the whole body before sending, never follows a redirect, never relays the
 * provider's error text and marks work the provider may already have billed
 * with `acceptedJob`. handleSearchCore sends these providers here instead of
 * the generic builder (callers.js/normalizers.js), and never falls back to a
 * chat-wrapped search after a native attempt.
 *
 * Every adapter returns the handleSearchCore result shape:
 * `{ success, status, data, accounting, response }`, or an error result with a
 * `response` and optional `acceptedJob`, `rateLimited`, `quotaExhausted`,
 * `resetsAtMs` and `rateLimitEvidence`.
 */
import { handleDuckDuckGoFreeSearchNative } from "../../services/providerParity/native-duckduckgo-search-search/index.js";
import { handleXquikSearchNative } from "../../services/providerParity/native-xquik-search/index.js";
import { handleCodexSearchNative } from "../../services/providerParity/native-codex-search-search/index.js";
import { handleFirecrawlSearchNative, MAX_TIMEOUT_MS as FIRECRAWL_MAX_TIMEOUT_MS } from "../../services/providerParity/native-firecrawl-search/index.js";
import { handleJinaSearchNative } from "../../services/providerParity/native-jina-search-search/index.js";
import { handleKimiSearchNative } from "../../services/providerParity/native-kimi-search-search/index.js";
import { handleZaiSearchNative } from "../../services/providerParity/native-zai-search-search/index.js";

/**
 * Provider id -> adapter call. Each adapter keeps its own default deadline
 * (DuckDuckGo and Kimi 10 s, Xquik and Jina 15 s, Z.AI 10 s per step and
 * 15 s total, Codex 60 s). The caller's signal cancels any of them. Firecrawl gets min(30 s, the remaining global
 * search budget), as its registration describes.
 */
const NATIVE_SEARCH_HANDLERS = Object.freeze({
  "duckduckgo-free": ({ body, credentials, signal, log }) => handleDuckDuckGoFreeSearchNative({ body, credentials, signal, log }),
  "xquik-search": ({ body, credentials, signal }) => handleXquikSearchNative({ body, credentials, signal }),
  "codex-search": ({ body, credentials, signal }) => handleCodexSearchNative({ body, credentials, signal }),
  firecrawl: ({ body, credentials, signal, remainingMs }) => handleFirecrawlSearchNative({
    body, provider: "firecrawl", credentials, signal,
    timeoutMs: Math.max(1, Math.min(FIRECRAWL_MAX_TIMEOUT_MS, Math.floor(remainingMs))),
  }),
  "jina-search": ({ body, credentials, signal }) => handleJinaSearchNative({ body, credentials, signal }),
  "kimi-search": ({ body, credentials, signal }) => handleKimiSearchNative({ body, credentials, signal }),
  // The MCP session client. The existing glm provider keeps its stateless
  // tools/call path (callers.js); zai-search may borrow glm and zai keys.
  "zai-search": ({ body, credentials, signal }) => handleZaiSearchNative({ body, credentials, signal, providerId: "zai-search" }),
});

/** The native adapter for a provider id, or null for the generic path. */
export function getNativeSearchHandler(providerId) {
  return Object.hasOwn(NATIVE_SEARCH_HANDLERS, providerId) ? NATIVE_SEARCH_HANDLERS[providerId] : null;
}

export const NATIVE_SEARCH_PROVIDER_IDS = Object.freeze(Object.keys(NATIVE_SEARCH_HANDLERS));
