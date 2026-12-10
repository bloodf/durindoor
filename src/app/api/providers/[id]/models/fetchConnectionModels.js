import { buildJamaiBaseProjectHeaders } from "open-sse/providers/registry/jamaibase.js";
import { resolveProfile } from "open-sse/services/fireflyWebUi/profile.js";
import { DATA_DIR } from "@/lib/dataDir.js";
import { parseFireflyWebUiConfig } from "open-sse/services/fireflyWebUi/config.js";
import { isPromptQlSessionError, readPromptQlCredentials } from "open-sse/executors/promptql.js";
import {
  antigravityCatalogRouteFingerprint,
  antigravityCatalogUserAgent,
  antigravityForbiddenBackoff,
  buildAntigravityCapabilityHintsPsdPatch,
  recordAntigravityForbidden,
  reuseAntigravityCapabilityHints
} from "open-sse/services/catalogs/antigravityCatalog.js";
import { guardedProbeFetch, getProviderValidationGuard } from "open-sse/utils/outboundUrlGuard.js";
import { cerebriumBaseUrl } from "open-sse/config/cerebrium.js";
import { getProviderModels } from "open-sse/config/providerModels.js";
import { LOCAL_CATALOG_WEB_PROVIDERS } from "@/lib/providers/localCatalogProviders.js";
import yuanbaoWebRegistry from "open-sse/providers/registry/yuanbao-web.js";
import { isOpenAICompatibleProvider, isAnthropicCompatibleProvider, AI_PROVIDERS } from "@/shared/constants/providers";
import { PROVIDER_MODELS_CONFIG, resolveQwenModelsUrl, resolveKimiWebModelsUrl, parseOpenAIStyleModels } from "./modelsConfig.js";
import { resolveConnectionProxyConfig } from "@/lib/network/connectionProxy";
import { applyCodexAccountHeader } from "open-sse/shared/codexAccountId.js";
import { PROVIDERS, resolveXiaomiTokenplanBaseUrl } from "open-sse/config/providers.js";
import { buildProviderProbeHeaders } from "../../providerProbe.js";
import { proxyAwareFetch } from "open-sse/utils/proxyFetch.js";
import { credentialFetch } from "open-sse/utils/credentialFetch.js";
import { classifyUpstreamError, sanitizeErrorMessage } from "open-sse/utils/error.js";
import { discoverZedHostedModels } from "open-sse/shared/zedHostedAuth.js";
import { discoverTtokenModels } from "open-sse/services/providerParity/native-ttoken/index.js";
import { BedrockDiscoveryError, discoverBedrockModels } from "open-sse/services/providerParity/native-bedrock-discovery/index.js";
import { updateProviderConnection } from "@/lib/localDb";
import { PROVIDER_MEDIA_CATALOGS, resolveProviderMediaCatalog } from "@/shared/models/modelCatalogSources.js";
import { registryAllowsKeylessCredential } from "@/lib/providers/validation/registryCredentials.js";
import { isFunction, isString } from "../../../../../shared/utils/typeChecks.js";

// The public Kilo catalog is shared across accounts. Never send stored credentials
// or follow redirects when fetching it; keep the existing one-hour catalog TTL.
const KILO_CATALOG_URL = "https://api.kilo.ai/api/gateway/models";
let kiloCatalog = null;
let kiloCatalogTimestamp = 0;

async function fetchKiloCatalog() {
  if (kiloCatalog && Date.now() - kiloCatalogTimestamp < 60 * 60 * 1000) return { models: kiloCatalog };
  try {
    const response = await fetch(KILO_CATALOG_URL, {
      headers: { Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Kilo catalog returned ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data.data)) throw new Error("Invalid Kilo catalog");
    kiloCatalog = data.data.filter((model) => isString(model?.id) && model.id.trim()).map((model) => ({ id: model.id, name: isString(model.name) ? model.name : model.id }));
    kiloCatalogTimestamp = Date.now();
    return { models: kiloCatalog };
  } catch {
    if (kiloCatalog) return { models: kiloCatalog, warning: "Kilo catalog refresh failed" };
    return { error: "Kilo catalog unavailable", status: 502 };
  }
}

// Safety cap on paginated list endpoints (1000 models/page for Gemini).
const MAX_MODEL_LIST_PAGES = 20;

// Discovery is not inference: an upstream that cannot answer in time is down for this connection.
const MODELS_FETCH_TIMEOUT_MS = 8000;

/** A per-request deadline that still honours the caller's own abort signal. */
function discoverySignal(signal) {
  const deadline = AbortSignal.timeout(MODELS_FETCH_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, deadline]) : deadline;
}

// Resolved options override stored fields, so they must carry only what resolution decided.
// A legacy or no-pool result has empty relay, strict and env-proxy defaults: omit them to
// keep the stored restrictions. A selected HTTP pool has no relay field: clear it so a
// stored relay cannot replace the pool. Direct and failed bindings pass through unchanged.
function bedrockProxyOptions(resolved) {
  if (resolved.source === "pool") return { ...resolved, vercelRelayUrl: "" };
  if (resolved.source !== "none" && resolved.source !== "legacy") return resolved;
  const options = { ...resolved };
  delete options.vercelRelayUrl;
  delete options.strictProxy;
  delete options.disableEnvProxy;
  return options;
}

async function fetchCompatibleModels(connection, headersFor, proxyOptions) {
  const baseUrl = connection.providerSpecificData?.baseUrl;
  if (!baseUrl) return { error: "Missing custom base URL", status: 400 };
  const token = connection.accessToken || connection.apiKey;
  // Stored URLs are API bases (including any /v1), just like native chat URLs.
  // Provider-node credentials must not follow an unvalidated redirect. The
  // outbound guard validates the initial URL and forces manual redirect mode.
  const res = await guardedProbeFetch(`${baseUrl.replace(/\/$/, "")}/models`, {
    method: "GET",
    headers: headersFor(token),
    cache: "no-store",
    signal: discoverySignal()
  }, getProviderValidationGuard(), (url, options) => proxyAwareFetch(url, options, proxyOptions));
  if (!res.ok) {
    const text = await res.text();
    return { error: sanitizeErrorMessage(text || res.statusText), status: res.status };
  }
  const data = await res.json();
  return { models: Array.isArray(data) ? data : data.data || [] };
}

async function fetchRegistryFetcherModels(connection, fetcher, proxyOptions) {
  // Mirror canDiscoverModels: required-key registry modelsFetcher providers
  // must have a non-empty API key before any outbound discovery request, while
  // noAuth and optional/none authType providers stay keyless-capable.
  const hasApiKey = isString(connection.apiKey) && connection.apiKey.trim().length > 0;
  const allowsKeyless =
    AI_PROVIDERS[connection.provider]?.noAuth === true ||
    registryAllowsKeylessCredential(connection.provider);
  if (!allowsKeyless && !hasApiKey) {
    return { error: "No valid token found", status: 401 };
  }
  // Same auth scheme and pinned headers (X-API-Key, User-Agent, ...) the
  // connection test uses, so discovery cannot fail where validation passes.
  const headers = buildProviderProbeHeaders(
    PROVIDERS[connection.provider] || {},
    hasApiKey ? connection.apiKey : undefined,
  );
  if (connection.provider === "jamaibase") Object.assign(headers, buildJamaiBaseProjectHeaders(connection.providerSpecificData?.projectId));
  try {
    const response = await proxyAwareFetch(fetcher.url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(8000)
    }, proxyOptions);
    if (!response.ok) {
      const errorText = await response.text();
      console.log(`Error fetching models from ${connection.provider}:`, sanitizeErrorMessage(errorText));
      return { error: `Failed to fetch models: ${response.status}`, status: response.status };
    }
    const data = await response.json();
    // Optional `excludeIdPattern` drops non-chat entries (whisper, embeddings, tts) from mixed catalogs.
    const exclude = isString(fetcher.excludeIdPattern) ? new RegExp(fetcher.excludeIdPattern, "i") : null;
    const models = parseOpenAIStyleModels(data).filter((model) => !exclude || !exclude.test(String(model?.id ?? "")));
    return { provider: connection.provider, connectionId: connection.id, models };
  } catch (error) {
    console.log(`Error fetching models from ${connection.provider}:`, sanitizeErrorMessage(error?.message));
    const failure = classifyUpstreamError(error);
    if (failure.status === 500) return { error: "Failed to fetch models", status: 500 };
    return { error: failure.message, code: failure.code, status: failure.status };
  }
}

/**
 * Append a provider's native media catalog (AI Horde image models) to its chat
 * discovery. A chat failure is returned unchanged, so a known catalog is never
 * replaced by a media-only list; a chat id keeps its chat row.
 */
async function withProviderMediaCatalog(provider, result) {
  const catalog = PROVIDER_MEDIA_CATALOGS[provider];
  if (!catalog || result?.error || !Array.isArray(result?.models)) return result;
  const chatIds = new Set(result.models.map((model) => model?.id));
  const rows = (await resolveProviderMediaCatalog(provider, catalog.kinds)).filter((row) => !chatIds.has(row.id));
  return { ...result, models: [...result.models, ...rows] };
}

/**
 * Fetch a stored connection's raw model list from its provider's list-models
 * API. Shared by `GET /api/providers/[id]/models` and the model auto-sync
 * service (src/lib/modelAutoSync), so both hit the same endpoint with the same
 * auth headers, proxy route and response parser.
 *
 * @param {object} connection - stored provider connection
 * @param {{ requestUrl?: string|null, signal?: AbortSignal|null }} [options] - the
 *   incoming request URL, read by capability-scoped resolvers (OrcaRouter) for
 *   their query string, and the request's abort signal
 * @returns {Promise<{ models: object[], warning?: string, source?: string, degraded?: boolean, provider?: string, connectionId?: string } | { error: string, status: number, classification?: string }>}
 */
export async function fetchConnectionModels(connection, { requestUrl = null, signal = null } = {}) {
  if (connection.provider === "adobe-firefly-web") {
    try {
      const config = parseFireflyWebUiConfig(connection);
      resolveProfile({ dataDir: DATA_DIR, connectionId: connection.id, profileHandle: config.profileHandle });
      return { provider: connection.provider, connectionId: connection.id, source: "operator_configured", warning: "Configured labels only; live entitlement is unknown", models: Object.entries(config.modelMap).map(([id, entry]) => ({ id, name: entry.label, kind: entry.kind })) };
    } catch (error) {
      return { error: error.message, status: error.status || 400, outcome: error.outcome };
    }
  }
  if (connection.provider === "kilocode") return fetchKiloCatalog();

  // T3 Chat, Adapta and the staged web-session providers publish a curated
  // catalog; model discovery sends no session cookie or token.
  if (LOCAL_CATALOG_WEB_PROVIDERS.has(connection.provider)) {
    return {
      provider: connection.provider, connectionId: connection.id,
      models: getProviderModels(connection.provider), source: "local_catalog",
    };
  }

  // PromptQL exposes its model catalog through an authenticated GraphQL
  // operation rather than an OpenAI-style /models endpoint.
  if (connection.provider === "promptql") {
    const endpoint = PROVIDERS.promptql?.baseUrl;
    const { token } = readPromptQlCredentials(connection);
    if (!endpoint || !token) return { error: "PromptQL requires a playground JWT for model discovery", status: 401 };
    const promptQlProxyOptions = await resolveConnectionProxyConfig(connection.providerSpecificData || {});
    const response = await proxyAwareFetch(endpoint, {
      method: "POST",
      redirect: "manual",
      headers: { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${String(token).replace(/^Bearer\\s+/i, "")}`, origin: "https://prompt.ql.app", referer: "https://prompt.ql.app/" },
      body: JSON.stringify({ query: "query FetchLlmConfigs { llm_config(where: {deleted_at: {_is_null: true}}, order_by: {display_label: asc}) { id display_label model_reference model_id } }", operationName: "FetchLlmConfigs" }),
      signal: signal || AbortSignal.timeout(8000),
      cache: "no-store",
    }, promptQlProxyOptions);
    if (isPromptQlSessionError(response.status)) return { error: "PromptQL session expired or invalid", status: 401 };
    if (!response.ok) return { error: `PromptQL model discovery failed: ${response.status}`, status: response.status };
    const data = await response.json();
    if (data.errors?.length) return { error: data.errors.map((entry) => entry.message || "GraphQL error").join("; "), status: 502 };
    const models = (data.data?.llm_config || []).map((row) => ({ id: row.model_reference || row.model_id || row.id, name: row.display_label || row.model_reference || row.model_id || row.id, owned_by: "promptql" })).filter((row) => row.id);
    return { provider: connection.provider, connectionId: connection.id, models, source: "provider_api" };
  }

  // Zed-hosted lists models only after a per-connection LLM-token exchange, and only
  // for connections that opted in with providerSpecificData.enableSessionDispatch.
  if (connection.provider === "zed-hosted") {
    try {
      const zedProxyOptions = await resolveConnectionProxyConfig(connection.providerSpecificData || {});
      const models = await discoverZedHostedModels({
        accessToken: connection.accessToken || connection.apiKey,
        providerSpecificData: connection.providerSpecificData || {},
      }, {
        fetch: (url, init) => credentialFetch((target, options) => proxyAwareFetch(target, options, zedProxyOptions), url, init),
        signal: signal || AbortSignal.timeout(15000),
      });
      return { provider: connection.provider, connectionId: connection.id, models, source: "provider_api" };
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 502;
      return { error: sanitizeErrorMessage(error?.message || "Zed model discovery failed"), status: status === 403 && error?.code !== "zed_hosted_dispatch_disabled" ? 401 : status };
    }
  }

  if (connection.provider === "yuanbao-web") {
    return { provider: connection.provider, connectionId: connection.id, models: yuanbaoWebRegistry.models };
  }

  // Reka publishes no list-models endpoint of its own: its catalog is the
  // curated registry list, so that list is the discovery answer. The
  // connection's key is never used here and no request leaves the gateway.
  // Port of OmniRoute #1956.
  if (connection.provider === "reka") {
    const models = getProviderModels("reka");
    if (models.length > 0) {
      return {
        provider: connection.provider, connectionId: connection.id,
        models: models.map((model) => ({
          id: model.id,
          name: model.name || model.id,
          owned_by: connection.provider,
        })),
        source: "local_catalog",
      };
    }
  }

  if (connection.provider === "antigravity" && connection.id) {
    if (connection.isActive === false) return { error: "Provider connection is disabled", status: 409 };
    const backedOff = antigravityForbiddenBackoff(connection);
    if (backedOff) return backedOff;
  }

  // Model discovery is connection traffic too. Resolve the durable OAuth
  // egress contract once and reuse it for initial, refresh, and retry calls.
  const proxyOptions = await resolveConnectionProxyConfig(connection.providerSpecificData || {});

  // Antigravity capability hints: when a prior probe for this connection,
  // project, endpoint and route fingerprint is still fresh, reuse it instead
  // of hitting Cloud Code again. Hints live in connection PSD under
  // `antigravity_capability_hints` (nested, transfer-filtered, credential-free).
  if (connection.provider === "antigravity" && connection.id) {
    const reused = reuseAntigravityCapabilityHints(connection, { proxyOptions, userAgent: antigravityCatalogUserAgent(connection) });
    if (reused) {
      return {
        provider: connection.provider,
        connectionId: connection.id,
        models: reused.models,
        source: reused.source,
        routeFingerprint: reused.routeFingerprint
      };
    }
  }

  // Bedrock lists models through the AWS control plane. The helper owns the origin,
  // credential mode, deadline, bounds and redaction. Rows only describe what the
  // account can see: nothing is invoked, registered or retried on another account.
  if (connection.provider === "bedrock") {
    try {
      const { models, warnings } = await discoverBedrockModels({ credentials: connection, proxyOptions: bedrockProxyOptions(proxyOptions), signal });
      const result = { provider: connection.provider, connectionId: connection.id, models, source: "provider_api" };
      if (warnings.length > 0) result.warning = warnings.join("; ");
      return result;
    } catch (error) {
      if (error instanceof BedrockDiscoveryError) return { error: error.message, status: error.status, code: error.code };
      return { error: "Bedrock model discovery failed", status: 502 };
    }
  }

  // TTOken lists the models one key may run. Its own reader keeps the caller's
  // signal, a deadline, manual redirects and no-store; customResolver gets no signal.
  if (connection.provider === "ttoken") return discoverTtokenModels(connection, { signal, proxyOptions });

  if (connection.provider === "cerebrium") {
    const baseUrl = cerebriumBaseUrl(connection.providerSpecificData?.baseUrl);
    if (!baseUrl || !connection.apiKey) return { error: "Cerebrium requires a deployment /run URL and project API key", status: 400 };
    const res = await guardedProbeFetch(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${connection.apiKey}` }, signal: AbortSignal.timeout(8000) }, getProviderValidationGuard(), (url, options) => proxyAwareFetch(url, options, proxyOptions));
    if (!res.ok) return { error: `Model discovery failed: ${res.status}`, status: res.status };
    const data = await res.json();
    return { models: parseOpenAIStyleModels(data) };
  }

  if (isOpenAICompatibleProvider(connection.provider)) {
    return fetchCompatibleModels(connection, (token) => {
      const headers = { "Content-Type": "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;
      return headers;
    }, proxyOptions);
  }

  if (isAnthropicCompatibleProvider(connection.provider)) {
    return fetchCompatibleModels(connection, (token) => {
      const headers = { "anthropic-version": "2023-06-01", "Content-Type": "application/json" };
      if (token) headers["x-api-key"] = token;
      return headers;
    }, proxyOptions);
  }

  // NLP Cloud publishes its chatbot catalog in documentation, not a model-list API.
  if (connection.provider === "nlpcloud") {
    return { models: getProviderModels("nlpcloud"), source: "static" };
  }

  const config = PROVIDER_MODELS_CONFIG[connection.provider];
  if (!config) {
    // Platform model discovery must never borrow a Coding OAuth token.
    if (connection.provider === "kimi" && !connection.apiKey) return { error: "No valid token found", status: 401 };
    // Generic fallback for registry providers that declare a modelsFetcher
    // (e.g. Qiniu) but have no hard-coded PROVIDER_MODELS_CONFIG entry.
    const fetcher = AI_PROVIDERS[connection.provider]?.modelsFetcher;
    if (fetcher && isString(fetcher.url)) {
      return withProviderMediaCatalog(connection.provider, await fetchRegistryFetcherModels(connection, fetcher, proxyOptions));
    }
    return { error: `Provider ${connection.provider} does not support models listing`, status: 400 };
  }

  // Config-driven custom resolver path (OAuth refresh, non-OpenAI shape, etc.)
  if (isFunction(config.customResolver)) {
    // The caller's abort signal is forwarded so a resolver that talks to an
    // upstream can stop when the request is cancelled. Resolvers that do not
    // need it ignore the extra argument; the selected proxy options are
    // unchanged.
    const result = await config.customResolver(connection, proxyOptions, requestUrl, signal);
    if (result.error) return { error: result.error, status: result.status || 500 };
    const payload = { models: result.models || [], warning: result.warning };
    // Catalogs that can degrade (OrcaRouter) report where the list came from
    // so the UI can label a fallback instead of presenting it as live data.
    if (result.source) payload.source = result.source;
    if (result.degraded !== undefined) payload.degraded = result.degraded;
    return payload;
  }

  const token = config.apiKeyOnly ? connection.apiKey :
    connection.providerSpecificData?.copilotToken || connection.accessToken || connection.apiKey;
  if (!token) return { error: "No valid token found", status: 401 };

  let url = config.url;
  if (connection.provider === "xiaomi-tokenplan") url = `${resolveXiaomiTokenplanBaseUrl(connection)}/models`;
  if (connection.provider === "qwen") url = resolveQwenModelsUrl(connection);
  if (connection.provider === "kimi-web") url = resolveKimiWebModelsUrl(connection);
  if (config.authQuery) url += `?${config.authQuery}=${token}`;

  const headers = config.buildHeaders ? config.buildHeaders(token, connection) || {} : { ...config.headers };
  if (connection.provider === "antigravity") headers["User-Agent"] = antigravityCatalogUserAgent(connection);
  if (!config.buildHeaders && config.authHeader && !config.authQuery) {
    headers[config.authHeader] = (config.authPrefix || "") + token;
  }
  if (connection.provider === "codex") {
    // Account-scoped catalog: the id_token is the fallback source for the
    // ChatGPT account binding, exactly like the executor and the usage client.
    // Upstream provenance: router-for-me/CLIProxyAPI
    // `cmd/fetch_codex_models/main.go` at
    // 6faa8d20b2673404cff70a2f2d9537ae0d0e684d (`fetchModels`).
    applyCodexAccountHeader(
      headers,
      connection.providerSpecificData,
      "ChatGPT-Account-ID",
      connection.idToken
    );
  }

  const fetchOptions = { method: config.method || "GET", headers, cache: "no-store" };
  if (config.redirect) fetchOptions.redirect = config.redirect;
  // A provider whose request body depends on the connection builds it per
  // call: the Antigravity catalog carries the signed-in account's project.
  const requestBody = isFunction(config.buildBody) ? config.buildBody(token, connection) : config.body;
  if (requestBody && config.method === "POST") fetchOptions.body = JSON.stringify(requestBody);

  // Antigravity applies the Hub User-Agent and a credential-free route
  // fingerprint (proxy URL + UA) to every catalog probe so persisted hints
  // stay bound to the egress contract that produced them.
  const antigravityRouteFingerprint = connection.provider === "antigravity"
    ? antigravityCatalogRouteFingerprint(proxyOptions, headers["User-Agent"] || headers["user-agent"])
    : null;

  // A provider may declare how its probe outcome is classified, so a caller
  // can tell an auth rejection (the credential is the problem) from a
  // transient upstream failure (the catalog is temporarily unavailable).
  const classificationOf = (httpStatus) => {
    if (!isFunction(config.classifyStatus)) return null;
    const classification = config.classifyStatus(httpStatus);
    return classification ? { classification } : null;
  };

  // Cursor-paginated list endpoints (Gemini models.list: pageSize<=1000 +
  // nextPageToken) declare `pageSize` and `nextPageToken`; all others are one request.
  const models = [];
  const seenTokens = new Set();
  let pageToken = null;
  for (let page = 0; page < MAX_MODEL_LIST_PAGES; page++) {
    let pageUrl = url;
    if (config.pageSize) pageUrl += `${pageUrl.includes("?") ? "&" : "?"}pageSize=${config.pageSize}`;
    if (pageToken) pageUrl += `&pageToken=${encodeURIComponent(pageToken)}`;
    const response = await proxyAwareFetch(pageUrl, { ...fetchOptions, signal: discoverySignal(signal) }, proxyOptions);
    if (!response.ok) {
      const text = await response.text();
      const result = {
        error: sanitizeErrorMessage(text || response.statusText),
        status: response.status,
        ...classificationOf(response.status)
      };
      if (connection.provider === "antigravity" && connection.id && response.status === 403) {
        recordAntigravityForbidden(connection, result);
      }
      return result;
    }
    let data;
    try {
      data = await response.json();
    } catch {
      // An unreadable body is a transient upstream failure, not an empty
      // catalog: returning an empty list here would replace a known catalog.
      return {
        error: `Invalid model catalog response from ${connection.provider}`,
        status: 502,
        ...classificationOf(502)
      };
    }
    const parsed = config.parseResponse(data);
    if (parsed === null) {
      // The provider parser could not classify this payload. Treat it as a
      // transient upstream failure so the caller keeps its known catalog.
      return {
        error: `Unrecognized model catalog from ${connection.provider}`,
        status: 502,
        ...classificationOf(502)
      };
    }
    models.push(...(parsed || []));
    pageToken = isFunction(config.nextPageToken) ? config.nextPageToken(data) : null;
    if (!pageToken) {
      if (connection.provider === "antigravity" && connection.id) {
        const psdPatch = buildAntigravityCapabilityHintsPsdPatch(connection, data, { proxyOptions, userAgent: antigravityCatalogUserAgent(connection) });
        if (psdPatch) {
          try {
            // Only touch capability hints in PSD. Deep-merge leaves tokens alone;
            // transfer still filters the nested hints object out of exports.
            const registration = (item) => JSON.stringify({
              provider: item.provider, isActive: item.isActive, accessToken: item.accessToken,
              refreshToken: item.refreshToken, projectId: item.projectId,
              providerSpecificData: item.providerSpecificData
            });
            const expected = registration(connection);
            const result = await updateProviderConnection(connection.id, { providerSpecificData: psdPatch }, {
              expectedUpdatedAt: connection.updatedAt, signal, returnCommitResult: true,
              shouldCommitConnection: (current) => current.isActive !== false && registration(current) === expected
            });
            if (!result || result.applied === false) return { error: "Provider connection changed during model discovery", status: 409 };
          } catch (error) {
            if (signal?.aborted || error?.code === "PROVIDER_CONNECTION_REVISION_CONFLICT") return { error: "Provider connection changed during model discovery", status: 409 };
            // Without a successful fence the probe cannot publish a live catalog.
            return { error: "Unable to publish model discovery", status: 500 };
          }
        }
        const result = { models };
        if (antigravityRouteFingerprint) {
          result.routeFingerprint = antigravityRouteFingerprint;
        }
        return result;
      }
      return { models };
    }
    // A repeated cursor would loop forever; a truncated list must not pass as complete.
    if (seenTokens.has(pageToken)) return { error: "Models list pagination cursor repeated", status: 502 };
    seenTokens.add(pageToken);
  }
  return { error: `Models list exceeded ${MAX_MODEL_LIST_PAGES} pages`, status: 502 };
}
