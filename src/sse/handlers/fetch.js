import { refreshMediaCredentials, runMediaAccounts, runMediaEndpoint } from "./media/pipeline.js";
import { credentialDispatchSnapshot } from "@/shared/utils/credentialFingerprint.js";
import { getRequestId, withRequestCorrelation } from "../utils/requestCorrelation.js";
import {
  getNoAuthProviderCredentials,
  getProviderCredentialsWithQuotaPreflight,
  clearAccountError,
  projectProviderCredentials } from
"../services/auth.js";
import { getCombos, getComboForModel, getApiKeyByKey, getProviderConnections } from "@/lib/localDb";
import { AI_PROVIDERS, resolveProviderId } from "@/shared/constants/providers.js";
import { handleFetchCore, parseContext7LibraryId, CONTEXT7_LIBRARY_REFERENCE_ERROR } from "open-sse/handlers/fetch/index.js";
import { errorResponse, unavailableResponse } from "open-sse/utils/error.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import * as log from "../utils/logger.js";
import { handleComboChat, getComboModelsFromData } from "open-sse/services/combo.js";
import { getAutoComboCatalog, filterDisabledComboModels } from "../services/model.js";
import { isAutoComboId } from "open-sse/services/autoComboResolver.js";
import { filterPaidModels } from "open-sse/providers/pricing.js";
import { assertPublicUrlResolved } from "@/shared/utils/ssrfGuard.js";
import { enforceApiKeyModelPolicy, recordApiKeyUsageForResponse } from "../services/apiKeyPolicy.js";
import { getComboRoutingPolicy } from "open-sse/services/comboRoutingPolicy.js";
import { wantsDefaultRoute, resolveMediaRoute, defaultRouteComboOptions } from "../services/mediaRoutes.js";

/**
 * Handle web fetch (URL extraction) request for the SSE/Next.js server.
 * Provider IS the model. Mirrors handleEmbeddings auth + fallback flow.
 *
 * @param {Request} request
 */
import { isNumber, isString } from "../../shared/utils/typeChecks.js";
async function handleFetchHandler(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    log.warn("FETCH", "Invalid JSON body");
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body");
  }

  const reqUrl = new URL(request.url);
  // Accept either `provider` or `model` (UI sends `model` since provider IS the model for webFetch)
  const providerInput = normalizeFetchProviderInput(body.provider || body.model);
  const targetUrl = body.url;

  log.request("POST", `${reqUrl.pathname} | ${providerInput}`);

  return runMediaEndpoint(request, {
    kind: "fetch",
    rejectAborted: true,
    onAdmission: logAdmission,
    route: (admission) => routeFetch(request, body, { reqUrl, providerInput, targetUrl }, admission),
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

async function routeFetch(request, body, { reqUrl, providerInput, targetUrl }, { settings, apiKey, auth: apiKeyAuth }) {
  if (!wantsDefaultRoute(providerInput) && !isString(providerInput)) {
    log.warn("FETCH", "Invalid provider/model");
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid field: provider (or model) must be a string");
  }

  if (!targetUrl || !isString(targetUrl)) {
    log.warn("FETCH", "Missing url");
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Missing required field: url");
  }

  // The target is NOT validated here: what `url` means depends on the concrete
  // provider, which is only known after alias/default-route/combo resolution.
  // handleSingleProviderFetch validates it per resolved provider before any
  // credential selection or dispatch (validateFetchTargetForProvider, #2775).

  // Keep the admission epoch unchanged across combo and account fallback attempts.
  const usageContext = { billingEpoch: apiKeyAuth.billingEpoch, usageEventId: `${getRequestId(request)}:${reqUrl.pathname}`, endpoint: reqUrl.pathname, comboId: null, comboName: null };
  if (wantsDefaultRoute(providerInput)) {
    const route = await resolveMediaRoute("webFetch", { settings, apiKeyId: apiKeyAuth.apiKeyId });
    if (route.error) return route.error;
    usageContext.comboName = defaultRouteComboOptions("webFetch").comboName;
    return handleComboChat({
      apiKeyId: apiKeyAuth.apiKeyId,
      body,
      models: route.models,
      handleSingleModel: (b, m) => handleSingleProviderFetch(b, normalizeFetchProviderInput(m), request, apiKey, apiKeyAuth.apiKeyId, usageContext, settings),
      log,
      signal: request.signal,
      ...defaultRouteComboOptions("webFetch")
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
    await filterDisabledComboModels(getComboModelsFromData(providerInput, combos, autoOptions), "fetch"),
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
    log.info("FETCH", `Combo "${comboName}" with ${comboModels.length} providers (strategy: ${comboStrategy}, sticky: ${comboStickyLimit})`);
    return handleComboChat({
      apiKeyId: apiKeyAuth.apiKeyId,
      body,
      models: comboModels,
      handleSingleModel: (b, m) => handleSingleProviderFetch(b, normalizeFetchProviderInput(m), request, apiKey, apiKeyAuth.apiKeyId, usageContext, settings, comboRouting),
      log,
      signal: request.signal,
      comboName,
      comboStrategy,
      comboStickyLimit,
      comboMembers: combo?.members || []
    });
  }
  return handleSingleProviderFetch(body, providerInput, request, apiKey, apiKeyAuth.apiKeyId, usageContext, settings);
}

/**
 * Normalize advertised webFetch model ids (e.g. tinyfish/fetch) to the provider
 * alias, but only when the raw id is unknown and the stripped alias maps to a
 * provider that supports web fetch.
 * @param {string} providerInput
 * @returns {string}
 */
export function normalizeFetchProviderInput(providerInput) {
  if (!isString(providerInput) || !providerInput.endsWith("/fetch")) {
    return providerInput;
  }
  const stripped = providerInput.slice(0, -"/fetch".length);
  const rawProvider = AI_PROVIDERS[resolveProviderId(providerInput)];
  const strippedProvider = AI_PROVIDERS[resolveProviderId(stripped)];
  if (!rawProvider?.fetchConfig && strippedProvider?.fetchConfig) {
    return stripped;
  }
  return providerInput;
}

/**
 * Validate the request `url` for the concrete resolved provider (#2775).
 *
 * Runs once per resolved provider — direct id, alias, default route, combo
 * member and fallback member alike — before credential selection or dispatch.
 * The decision keys off the resolved registry id, never the caller's label or
 * combo name, so no caller string can opt a request out of the URL rules.
 *
 * - context7: `url` is a library reference, not a fetch target. It must parse
 *   under the shared strict library-id grammar; handleFetchCore then dispatches
 *   only to the fixed trusted https://context7.com/api/v1 endpoint, so the
 *   caller never controls the host (no DNS lookup of caller input happens).
 * - every other provider: unchanged generic contract — an absolute URL that
 *   passes the resolved-DNS public-host SSRF guard. handleFetchCore still
 *   applies the shared literal outbound guard on top.
 *
 * @param {string} providerId Resolved registry provider id.
 * @param {string} targetUrl Raw request `url` (already checked to be a non-empty string).
 * @returns {Promise<Response|null>} Error response, or null when the target is allowed.
 */
async function validateFetchTargetForProvider(providerId, targetUrl) {
  if (providerId === "context7") {
    if (parseContext7LibraryId(targetUrl)) return null;
    log.warn("FETCH", "Invalid Context7 library reference", { url: targetUrl });
    return errorResponse(HTTP_STATUS.BAD_REQUEST, CONTEXT7_LIBRARY_REFERENCE_ERROR);
  }

  // Validate URL format
  try {
    new URL(targetUrl);
  } catch {
    log.warn("FETCH", "Invalid URL", { url: targetUrl });
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid URL format");
  }

  // SSRF guard: reject internal/private/metadata targets, including
  // hostnames that merely resolve to one (DNS lookup, not just literal checks).
  try {
    await assertPublicUrlResolved(targetUrl);
  } catch (err) {
    log.warn("FETCH", "Blocked URL", { url: targetUrl });
    return errorResponse(HTTP_STATUS.BAD_REQUEST, err.message);
  }
  return null;
}

async function handleSingleProviderFetch(body, providerInput, request, apiKey, apiKeyId, usageContext, settings, comboRouting = null) {
  const targetUrl = body.url;
  const format = body.format;
  const maxCharacters = body.max_characters;
  const providerId = resolveProviderId(providerInput);
  const resolvedProvider = AI_PROVIDERS[providerId];

  if (!resolvedProvider) {
    log.warn("FETCH", "Unknown provider", { provider: providerInput });
    return errorResponse(HTTP_STATUS.BAD_REQUEST, `Unknown provider: ${providerInput}`);
  }

  const targetError = await validateFetchTargetForProvider(resolvedProvider.id, targetUrl);
  if (targetError) return targetError;

  const resolvedPolicyError = await enforceApiKeyModelPolicy(request, `${providerId}/fetch`, apiKey);
  if (resolvedPolicyError) return resolvedPolicyError;

  const providerConfig = resolvedProvider.fetchConfig;
  if (!providerConfig) {
    log.warn("FETCH", "Provider does not support web fetch", { provider: providerId });
    return errorResponse(HTTP_STATUS.BAD_REQUEST, `Provider ${providerId} does not support web fetch`);
  }
  const fetchConfig = { ...providerConfig, firecrawlBaseUrl: settings.firecrawlBaseUrl || "" };

  if (providerInput !== providerId) {
    log.info("ROUTING", `${providerInput} → ${providerId}`);
  } else {
    log.info("ROUTING", `Provider: ${providerId}`);
  }

  /** Preserve the raw receipt; estimate only evidenced operations without a receipt. */
  const recordSuccess = (result, response, credentials) => {
    const accounting = result.accounting;
    const rate = providerConfig.costPerQuery;
    const operations = accounting.nativeUnits.operations;
    const cost = rate * operations;
    const priced = accounting.costStatus === "unknown" &&
      !accounting.meta?.providerUsage && !accounting.meta?.providerCost && !accounting.meta?.providerMetadata &&
      isNumber(rate) && Number.isFinite(rate) && rate >= 0 &&
      isNumber(operations) && Number.isFinite(operations) && operations > 0 && Number.isFinite(cost);
    return recordApiKeyUsageForResponse(apiKey, response, {
      ...accounting,
      ...usageContext,
      provider: providerId,
      model: "fetch",
      connectionId: credentials.connectionId || null,
      modality: "webFetch",
      cost: priced ? cost : accounting.cost,
      costStatus: priced ? "estimated" : accounting.costStatus,
      costSource: priced ? "pricing" : accounting.costSource,
      // The stable id of the admitted key travels with the usage.
      apiKeyId,
    });
  };

  // All registry no-auth fetch paths, including firecrawl_custom's optional
  // saved account, pass through the shared provider-account selector.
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
    const result = await handleFetchCore({
      url: targetUrl,
      format,
      maxCharacters,
      provider: resolvedProvider.id,
      providerConfig: fetchConfig,
      credentials: credentials.connectionId ? credentials : null,
      log
    });
    if (result.success) {
      const response = new Response(JSON.stringify(result.data), {
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
      });
      return recordSuccess(result, response, credentials);
    }
    return errorResponse(result.status || HTTP_STATUS.BAD_GATEWAY, result.error || "Fetch failed");
  }

  return runMediaAccounts({
    provider: providerId,
    model: null,
    signal: request.signal,
    selectionOptions: {
      webFetch: true,
      apiKeyId,
      allowedConnectionIds: comboRouting?.allowedConnectionIds || null,
      restrictionApplied: comboRouting?.restrictionApplied === true
    },
    selectCredentials: (excluded, model, options) => getProviderCredentialsWithQuotaPreflight(providerId, excluded, model, options),
    // All accounts unavailable or provider disabled
    buildExhaustedResponse(credentials, { lastError, lastStatus, attempted }) {
      if (credentials?.providerDisabled) {
        log.warn("FETCH", `[${providerId}] free no-auth provider disabled by settings`);
        return errorResponse(HTTP_STATUS.FORBIDDEN, `Provider '${providerId}' is disabled. Enable it in Settings > Providers.`);
      }
      if (credentials?.allRateLimited) {
        const errorMsg = lastError || credentials.lastError || "Unavailable";
        const status = lastStatus || Number(credentials.lastErrorCode) || HTTP_STATUS.SERVICE_UNAVAILABLE;
        log.warn("FETCH", `[${providerId}] ${errorMsg} (${credentials.retryAfterHuman})`);
        return unavailableResponse(status, `[${providerId}] ${errorMsg}`, credentials.retryAfter, credentials.retryAfterHuman);
      }
      if (attempted === 0) {
        log.error("AUTH", `No credentials for provider: ${providerId}`);
        return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${providerId}`);
      }
      log.warn("FETCH", "No more accounts available", { provider: providerId });
      return errorResponse(lastStatus || HTTP_STATUS.SERVICE_UNAVAILABLE, lastError || "All accounts unavailable");
    },
    async runAttempt(credentials) {
      log.info("AUTH", `\x1b[32mUsing ${providerId} account: ${credentials.connectionName}\x1b[0m`);

      const { refreshed } = await refreshMediaCredentials(providerId, credentials);
      const dispatch = credentialDispatchSnapshot(refreshed);

      const result = await handleFetchCore({
        url: targetUrl,
        format,
        maxCharacters,
        provider: resolvedProvider.id,
        providerConfig: fetchConfig,
        credentials: refreshed,
        log
      });

      if (result.success) {
        await clearAccountError(credentials.connectionId, credentials, null, { webFetch: true, usedCredential: credentials.accessToken || credentials.apiKey || null, ...dispatch });
        const response = new Response(JSON.stringify(result.data), {
          headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
        });
        return { response: await recordSuccess(result, response, credentials) };
      }
      // Web fetch failures have never named the presented credential.
      return { result, dispatch, failureContext: { webFetch: true, usedCredential: undefined } };
    },
    onFallback: (result, credentials) => log.warn("AUTH", `Account ${credentials.connectionName} unavailable (${result.status}), trying fallback`),
    buildFailureResponse: (result) => errorResponse(result.status || HTTP_STATUS.BAD_GATEWAY, result.error || "Fetch failed")
  });
}
export const handleFetch = withRequestCorrelation(handleFetchHandler);
