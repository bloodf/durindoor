import { buildSystemOneRouteRequest, DEFAULT_SYSTEMONE_ROUTER_MODEL, DEFAULT_SYSTEMONE_TIMEOUT_MS, parseSystemOneRouteAnswer, orderModelsByChoice } from "open-sse/services/systemoneRouter.js";
import { handleSystemoneCore } from "open-sse/handlers/systemoneCore.js";
import { resolveCredentialProxyOptions } from "open-sse/services/oauthCredentialManager.js";
import { isLiquidDecisionModel } from "open-sse/config/liquid.js";
import { resolveConnectionTimeoutMs } from "@/lib/providers/requestTimeout.js";
import { getModelInfo } from "./model.js";
import { getProviderCredentialsWithQuotaPreflight } from "./auth.js";
import { enforceApiKeyModelPolicy } from "./apiKeyPolicy.js";

/**
 * Classify an already-admitted candidate pool. context is trusted server state:
 * request, apiKey, apiKeyId, connectionId. enabled/model/timeoutMs are configured
 * caller options, never request-body fields. Returns a fresh candidate array;
 * client cancellation throws AbortError, all other failures preserve order.
 */
export async function routeSystemOneCandidates({ body, models, canonicalComboName, settings, context, enabled = false, model = DEFAULT_SYSTEMONE_ROUTER_MODEL, timeoutMs = DEFAULT_SYSTEMONE_TIMEOUT_MS }) {
  const original = [...models];
  const signal = context.request.signal;
  const cancelled = () => new DOMException("Candidate classification cancelled", "AbortError");
  if (signal.aborted) throw cancelled();
  if (!enabled) return original;
  const payload = buildSystemOneRouteRequest({ body, models: original, model,
    smartInstructions: settings.comboStrategies?.[canonicalComboName]?.smartInstructions });
  if (!payload || !context.connectionId) return original;

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  const boundedMs = Math.min(resolveConnectionTimeoutMs({ timeoutMs }) || DEFAULT_SYSTEMONE_TIMEOUT_MS, DEFAULT_SYSTEMONE_TIMEOUT_MS);
  const timer = setTimeout(onAbort, boundedMs);
  const aborted = new Promise((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(cancelled()), { once: true });
  });
  // A synchronous boundary failure can precede the first race.
  void aborted.catch(() => undefined);
  // Race every boundary, including response decoding, against the same deadline.
  const bounded = (work) => Promise.race([work, aborted]);
  try {
    const modelInfo = await bounded(getModelInfo(model));
    if (!modelInfo.provider || (modelInfo.provider === "liquid" && !isLiquidDecisionModel(modelInfo.model))) return original;
    const denied = await bounded(enforceApiKeyModelPolicy(context.request, `${modelInfo.provider}/${modelInfo.model}`, context.apiKey));
    if (denied || controller.signal.aborted) return original;
    const credentials = await bounded(getProviderCredentialsWithQuotaPreflight(modelInfo.provider, null, modelInfo.model, {
      preferredConnectionId: context.connectionId, strictConnectionId: context.connectionId,
      apiKeyId: context.apiKeyId, signal: controller.signal,
    }));
    if (controller.signal.aborted || !credentials || credentials.connectionId !== context.connectionId || credentials.allRateLimited || credentials.providerDisabled) return original;
    const proxyOptions = resolveCredentialProxyOptions(credentials);
    if (proxyOptions.connectionProxyEnabled || proxyOptions.proxyPoolId || proxyOptions.vercelRelayUrl) {
      proxyOptions.strictProxy = true;
      proxyOptions.disableEnvProxy = true;
    }
    const result = await bounded(handleSystemoneCore({
      body: payload, modelInfo, routingPolicy: structuredClone(settings.openrouterRouting),
      credentials: structuredClone(credentials), signal: controller.signal,
      proxyOptions,
    }));
    if (!result.success) return original;
    const answer = parseSystemOneRouteAnswer(await bounded(result.response.json()));
    // The pure helper deduplicates the promoted slug; retain repeated members too.
    if (!answer || !original.includes(answer.choice)) return original;
    const ordered = orderModelsByChoice([...new Set(original)], answer);
    return ordered.flatMap((candidate) => original.filter((entry) => entry === candidate));
  } catch {
    // Credential and upstream error strings may contain secrets. Expose none.
    return original;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
    controller.abort();
    if (signal.aborted) throw cancelled();
  }
}
