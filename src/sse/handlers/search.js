import { refreshMediaCredentials, runMediaAccounts, runMediaEndpoint } from "./media/pipeline.js";
import { credentialDispatchSnapshot } from "@/shared/utils/credentialFingerprint.js";
import { getRequestId, withRequestCorrelation } from "../utils/requestCorrelation.js";
import {
  getProviderCredentialsWithQuotaPreflight,
  getNoAuthProviderCredentials,
  clearAccountError,
} from "../services/auth.js";
import { getCombos, getComboForModel, getApiKeyByKey } from "@/lib/localDb";
import { AI_PROVIDERS, resolveProviderId } from "@/shared/constants/providers.js";
import { handleSearchCore } from "open-sse/handlers/search/index.js";
import { errorResponse, unavailableResponse } from "open-sse/utils/error.js";
import { ACCEPTED_JOB_HEADER } from "open-sse/services/combo.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import * as log from "../utils/logger.js";
import { handleComboChat, getComboModelsFromData } from "open-sse/services/combo.js";
import { getAutoComboCatalog, filterDisabledComboModels } from "../services/model.js";
import { isAutoComboId } from "open-sse/services/autoComboResolver.js";
import { filterPaidModels } from "open-sse/providers/pricing.js";
import { enforceApiKeyModelPolicy, recordAcceptedJobUsage, recordApiKeyUsageForResponse } from "../services/apiKeyPolicy.js";
import { getComboRoutingPolicy } from "open-sse/services/comboRoutingPolicy.js";
import { wantsDefaultRoute, resolveMediaRoute, defaultRouteComboOptions } from "../services/mediaRoutes.js";

/**
 * Handle web search request for the SSE/Next.js server.
 * Provider IS the model (no model field). Mirrors handleEmbeddings auth + fallback flow.
 *
 * @param {Request} request
 */
import { isNumber, isString } from "../../shared/utils/typeChecks.js";
async function handleSearchHandler(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    log.warn("SEARCH", "Invalid JSON body");
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body");
  }

  const url = new URL(request.url);
  // Accept either `provider` or `model` (UI sends `model` since provider IS the model for webSearch)
  const providerInput = normalizeSearchProviderInput(body.provider || body.model);
  const query = body.query;

  log.request("POST", `${url.pathname} | ${providerInput}`);

  return runMediaEndpoint(request, {
    kind: "search",
    rejectAborted: true,
    onAdmission: logAdmission,
    route: (admission) => routeSearch(request, body, { url, providerInput, query }, admission),
  });
}

function logAdmission({ apiKey, auth, error }) {
  if (apiKey) {
    log.debug("AUTH", `API Key: ${log.maskKey(apiKey)}`);
  } else {
    log.debug("AUTH", "No API key provided (local mode)");
  }
  if (error) log.warn("AUTH", auth.reason === "missing" ? "Missing API key (requireApiKey=true)" : "Invalid API key");
}

async function routeSearch(request, body, { url, providerInput, query }, { settings, apiKey, auth: apiKeyAuth }) {
  if (!wantsDefaultRoute(providerInput) && !isString(providerInput)) {
    log.warn("SEARCH", "Invalid provider/model");
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid field: provider (or model) must be a string");
  }

  if (!query || !isString(query) || !query.trim()) {
    log.warn("SEARCH", "Missing query");
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Missing required field: query");
  }

  // Keep the admission epoch unchanged across combo and account fallback attempts.
  const usageContext = { billingEpoch: apiKeyAuth.billingEpoch, usageEventId: `${getRequestId(request)}:${url.pathname}`, endpoint: url.pathname, comboId: null, comboName: null };
  if (wantsDefaultRoute(providerInput)) {
    const route = await resolveMediaRoute("webSearch", { settings, apiKeyId: apiKeyAuth.apiKeyId });
    if (route.error) return route.error;
    usageContext.comboName = defaultRouteComboOptions("webSearch").comboName;
    return handleComboChat({
      apiKeyId: apiKeyAuth.apiKeyId,
      body,
      models: route.models,
      handleSingleModel: (b, m) => handleSingleProviderSearch(b, normalizeSearchProviderInput(m), request, apiKey, apiKeyAuth.apiKeyId, usageContext, settings),
      log,
      signal: request.signal,
      ...defaultRouteComboOptions("webSearch")
    });
  }

  // Per-key combo access control. Auto-combo catalog computed lazily — only
  // for `auto/<family>` ids — so named-combo traffic keeps its current DB cost.
  const autoCatalog = isAutoComboId(providerInput) ? await getAutoComboCatalog() : null;
  const autoOptions = autoCatalog ? { catalog: autoCatalog, settings } : { settings };
  if (apiKey && providerInput) {
    const keyData = await getApiKeyByKey(apiKey);
    if (keyData && Array.isArray(keyData.allowedCombos) && keyData.allowedCombos.length > 0) {
      const combosData = await getCombos();
      const isCombo = getComboModelsFromData(providerInput, combosData, autoOptions);
      if (isCombo && !keyData.allowedCombos.includes(providerInput)) {
        log.warn("AUTH", `API key "${keyData.name}" not allowed to access combo "${providerInput}"`);
        return errorResponse(HTTP_STATUS.FORBIDDEN, `Access denied: combo "${providerInput}" is not allowed for this API key`);
      }
    }
  }

  // Combo expansion: providerInput may be a combo name → run fallback/round-robin across providers
  const combos = await getCombos();
  // #6495 / F-4: filter paid members when the toggle is on. The auth ACL check
  // above calls getComboModelsFromData without filtering so combo existence/ACL
  // stay against the real member list.
  const comboModels = filterPaidModels(
    await filterDisabledComboModels(getComboModelsFromData(providerInput, combos, autoOptions), "search"),
    settings.hidePaidModels === true
  );
  if (comboModels) {
    const combo = isAutoComboId(providerInput) ? null : await getComboForModel(providerInput);
    const comboName = combo?.name || providerInput;
    usageContext.comboId = combo?.id || null;
    usageContext.comboName = comboName;
    const comboStrategies = settings.comboStrategies || {};
    const perCombo = comboStrategies[comboName] || {};
    const comboSpecificStrategy = isAutoComboId(providerInput) ?
    perCombo.strategy ?? perCombo.fallbackStrategy :
    perCombo.fallbackStrategy;
    const comboStrategy = comboSpecificStrategy || settings.comboStrategy || "fallback";
    const comboStickyLimit = settings.comboStickyRoundRobinLimit;
    const comboRouting = await getComboRoutingPolicy(comboName);
    log.info("SEARCH", `Combo "${comboName}" with ${comboModels.length} providers (strategy: ${comboStrategy}, sticky: ${comboStickyLimit})`);
    return handleComboChat({
      apiKeyId: apiKeyAuth.apiKeyId,
      body,
      models: comboModels,
      handleSingleModel: (b, m) => handleSingleProviderSearch(b, normalizeSearchProviderInput(m), request, apiKey, apiKeyAuth.apiKeyId, usageContext, settings, comboRouting),
      log,
      signal: request.signal,
      comboName,
      comboStrategy,
      comboStickyLimit,
      comboMembers: combo?.members || []
    });
  }
  return handleSingleProviderSearch(body, providerInput, request, apiKey, apiKeyAuth.apiKeyId, usageContext, settings);
}

async function handleSingleProviderSearch(body, providerInput, request, apiKey, apiKeyId, usageContext, settings, comboRouting = null) {
  const query = body.query;
  const providerId = resolveSearchProviderId(providerInput);
  const resolvedProvider = AI_PROVIDERS[providerId];

  if (!resolvedProvider) {
    log.warn("SEARCH", "Unknown provider", { provider: providerInput });
    return errorResponse(HTTP_STATUS.BAD_REQUEST, `Unknown provider: ${providerInput}`);
  }

  const resolvedPolicyError = await enforceApiKeyModelPolicy(request, `${providerId}/search`, apiKey);
  if (resolvedPolicyError) return resolvedPolicyError;

  const providerConfig = resolvedProvider.searchConfig;
  const supportsSearch = !!providerConfig || !!resolvedProvider.searchViaChat;

  if (!supportsSearch) {
    log.warn("SEARCH", "Provider does not support web search", { provider: providerId });
    return errorResponse(HTTP_STATUS.BAD_REQUEST, `Provider ${providerId} does not support web search`);
  }

  if (providerInput !== providerId) {
    log.info("ROUTING", `${providerInput} → ${providerId}`);
  } else {
    log.info("ROUTING", `Provider: ${providerId}`);
  }

  // Sanitized body forwarded to core
  const coreBody = {
    query: query.trim(),
    provider: providerId,
    max_results: body.max_results,
    search_type: body.search_type,
    country: body.country,
    language: body.language,
    time_range: body.time_range,
    offset: body.offset,
    domain_filter: body.domain_filter,
    content_options: body.content_options,
    provider_options: body.provider_options
  };

  /** Preserve the raw receipt; estimate only evidenced operations without a receipt. */
  const recordSuccess = (result, credentials) => {
    const accounting = result.accounting;
    const rate = providerConfig?.costPerQuery;
    const operations = accounting.nativeUnits.operations;
    const cost = rate * operations;
    const priced = accounting.costStatus === "unknown" &&
      !accounting.meta?.providerUsage && !accounting.meta?.providerCost && !accounting.meta?.providerMetadata &&
      isNumber(rate) && Number.isFinite(rate) && rate >= 0 &&
      isNumber(operations) && Number.isFinite(operations) && operations > 0 && Number.isFinite(cost);
    return recordApiKeyUsageForResponse(apiKey, result.response, {
      ...accounting,
      ...usageContext,
      provider: providerId,
      model: result.data?.answer?.model || "search",
      connectionId: credentials.connectionId || null,
      modality: "webSearch",
      cost: priced ? cost : accounting.cost,
      costStatus: priced ? "estimated" : accounting.costStatus,
      costSource: priced ? "pricing" : accounting.costSource,
      // The stable id of the admitted key travels with the usage.
      apiKeyId,
    });
  };

  /** Work a native adapter may already have billed: recorded once on the
   * sending connection with unknown cost, marked so no account, fallback
   * model or combo member replays it. */
  const recordAccepted = async (result, credentials) => {
    await recordAcceptedJobUsage(apiKey, {
      ...result.acceptedJob,
      ...usageContext,
      provider: providerId,
      model: "search",
      connectionId: credentials.connectionId || null,
      modality: "webSearch",
      apiKeyId,
    });
    const response = result.response || errorResponse(result.status, result.error);
    const headers = new Headers(response.headers);
    headers.set(ACCEPTED_JOB_HEADER, "1");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  };

  // No-auth execution still resolves provider-account scope first.
  if (resolvedProvider.noAuth) {
    const credentials = await getNoAuthProviderCredentials(providerId, null, {
      apiKeyId,
      allowedConnectionIds: comboRouting?.allowedConnectionIds || null,
      restrictionApplied: comboRouting?.restrictionApplied === true
    });
    if (!credentials || credentials.allRateLimited || credentials.providerDisabled) {
      if (credentials?.providerDisabled) {
        return errorResponse(HTTP_STATUS.FORBIDDEN, `Provider '${providerId}' is disabled. Enable it in Settings > Providers.`);
      }
      return errorResponse(
        credentials?.allRateLimited ? Number(credentials.lastErrorCode) || HTTP_STATUS.SERVICE_UNAVAILABLE : HTTP_STATUS.BAD_REQUEST,
        credentials?.lastError || `No credentials for provider: ${providerId}`,
      );
    }
    log.info("AUTH", `\x1b[32m${providerId} no-auth mode\x1b[0m`);
    const result = await handleSearchCore({
      body: coreBody,
      provider: resolvedProvider,
      providerConfig,
      credentials: credentials.connectionId ? credentials : null,
      log,
      signal: request.signal
    });
    if (result.success) return recordSuccess(result, credentials);
    if (result.acceptedJob) return recordAccepted(result, credentials);
    return result.response;
  }

  // Connections may come from the provider itself, then from the providers
  // its searchConfig names (codex-search borrows codex accounts). Each owner
  // is tried only when the previous one has no connection at all.
  const owners = [providerId, ...(providerConfig?.credentialProviders || []).filter((owner) => owner !== providerId)];
  for (const [index, owner] of owners.entries()) {
    const response = await runSearchAccounts(owner, index === owners.length - 1);
    if (response !== NO_ACCOUNTS) return response;
  }
  return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${providerId}`);

  function runSearchAccounts(owner, last) {
    // A failed search must not lock the same connection's chat traffic.
    // Read, write, and clear the same search-only model lock.
    const searchLockKey = `websearch:${owner}`;

    return runMediaAccounts({
      provider: owner,
      model: searchLockKey,
      signal: request.signal,
      selectionOptions: {
        apiKeyId,
        allowedConnectionIds: comboRouting?.allowedConnectionIds || null,
        restrictionApplied: comboRouting?.restrictionApplied === true,
        webSearch: true
      },
      selectCredentials: (excluded, lockKey, options) => getProviderCredentialsWithQuotaPreflight(owner, excluded, lockKey, options),
      buildExhaustedResponse(credentials, { lastError, lastStatus, attempted }) {
        if (!last && !credentials && attempted === 0) return NO_ACCOUNTS;
        if (credentials?.providerDisabled) {
          log.warn("SEARCH", `[${providerId}] free no-auth provider disabled by settings`);
          return errorResponse(HTTP_STATUS.FORBIDDEN, `Provider '${providerId}' is disabled. Enable it in Settings > Providers.`);
        }
        if (credentials?.allRateLimited) {
          const errorMsg = lastError || credentials.lastError || "Unavailable";
          const status = lastStatus || Number(credentials.lastErrorCode) || HTTP_STATUS.SERVICE_UNAVAILABLE;
          log.warn("SEARCH", `[${providerId}] ${errorMsg} (${credentials.retryAfterHuman})`);
          return unavailableResponse(status, `[${providerId}] ${errorMsg}`, credentials.retryAfter, credentials.retryAfterHuman);
        }
        if (attempted === 0) {
          log.error("AUTH", `No credentials for provider: ${providerId}`);
          return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${providerId}`);
        }
        log.warn("SEARCH", "No more accounts available", { provider: providerId });
        return errorResponse(lastStatus || HTTP_STATUS.SERVICE_UNAVAILABLE, lastError || "All accounts unavailable");
      },
      async runAttempt(credentials) {
        log.info("AUTH", `\x1b[32mUsing ${providerId} account: ${credentials.connectionName}\x1b[0m`);

        const { refreshed, persist } = await refreshMediaCredentials(owner, credentials);
        const dispatch = credentialDispatchSnapshot(refreshed);

        const result = await handleSearchCore({
          body: coreBody,
          provider: resolvedProvider,
          providerConfig,
          credentials: refreshed,
          log,
          signal: request.signal,
          onCredentialsRefreshed: persist,
          onRequestSuccess: async () => {
            await clearAccountError(credentials.connectionId, credentials, searchLockKey, { provider: owner, webSearch: true, ...dispatch });
          }
        });

        if (result.success) return { response: await recordSuccess(result, credentials) };
        if (request.signal?.aborted && result.acceptedJob) return { response: await recordAccepted(result, credentials) };
        return {
          result, dispatch, resetAt: result.resetsAtMs ?? null,
          failureContext: {
            usedCredential: credentials.accessToken || credentials.apiKey || null,
            webSearch: true,
            ...(result.rateLimitEvidence ? { rateLimitEvidence: result.rateLimitEvidence } : null),
            ...(result.quotaExhausted === true ? { quotaExhausted: true } : null),
          }
        };
      },
      onAttemptResult(result, credentials) {
        if (result.status !== 499) return null;
        return result.acceptedJob ? recordAccepted(result, credentials) : result.response;
      },
      onAccountFailure: (result, credentials) => (result.acceptedJob ? recordAccepted(result, credentials) : null),
      onFallback: (result, credentials) => log.warn("AUTH", `Account ${credentials.connectionName} unavailable (${result.status}), trying fallback`)
    });
  }
}

/** Returned by an owner without any connection, so the next owner is tried. */
const NO_ACCOUNTS = Symbol("no search accounts");

/**
 * Resolve a /v1/search provider. A searchConfig may name request-only
 * aliases (jina-search answers `jina` and `jina-ai`); they apply only when
 * the normal resolution names a provider without web search, so they never
 * change routing anywhere else.
 */
export function resolveSearchProviderId(providerInput) {
  const providerId = resolveProviderId(providerInput);
  const provider = AI_PROVIDERS[providerId];
  if (provider?.searchConfig || provider?.searchViaChat) return providerId;
  const requestOnly = Object.values(AI_PROVIDERS).find((entry) => entry?.searchConfig?.requestAliases?.includes(providerInput));
  return requestOnly?.id || providerId;
}

/** Normalize advertised `<alias>/search` model IDs to their provider alias. */
export function normalizeSearchProviderInput(providerInput) {
  if (!isString(providerInput) || !providerInput.endsWith("/search")) return providerInput;
  const stripped = providerInput.slice(0, -"/search".length);
  const rawProvider = AI_PROVIDERS[resolveProviderId(providerInput)];
  const strippedProvider = AI_PROVIDERS[resolveProviderId(stripped)];
  if (!rawProvider?.searchConfig && !rawProvider?.searchViaChat && (strippedProvider?.searchConfig || strippedProvider?.searchViaChat)) {
    return stripped;
  }
  return providerInput;
}
export const handleSearch = withRequestCorrelation(handleSearchHandler);
