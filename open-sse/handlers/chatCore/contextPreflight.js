/**
 * Ingress context-limit preflight stage of the chat core (C1/C2).
 *
 * Moved out of `runChatCore` without reordering: the stage still runs after the
 * classifier compat short-circuit and before admission. It is split into a
 * synchronous preparation step, which resolves the limits and the frozen
 * dispatch context, and an asynchronous check, which counts input tokens and
 * builds the existing rejection result. Neither step catches errors; the outer
 * chat-core error handler stays authoritative.
 *
 * estimateTokens only fed compression planning, so an oversize request was
 * still shipped upstream just to come back as a 400. The check rejects here
 * instead, using the SAME output reservation the executor will clamp to, so
 * the check and the clamp can never disagree.
 *
 * Deliberately silent when the limit is unknown: resolveModelLimits reports
 * `known: false` for the bare capability floor, and rejecting on a guessed
 * 200K would break every model whose real window is larger but undeclared.
 * The message intentionally carries "input is too long" so the existing
 * isDeterministicPayloadError classifier treats it as terminal and the
 * fallback chain is skipped for a request no other model would accept.
 *
 * @module open-sse/handlers/chatCore/contextPreflight
 */

import { HTTP_STATUS } from "../../config/runtimeConfig.js";
import { resolveOllamaLocalHost } from "../../config/providers.js";
import { resolveModelLimits } from "../../providers/capabilities.js";
import { getCachedLiveLimits } from "../../services/liveModelLimits.js";
import { getOllamaCatalogModel } from "../../services/catalogs/ollamaCatalog.js";
import { getOpenRouterModelCapabilities } from "../../services/catalogs/openrouterCatalog.js";
import { isString } from "../../utils/typeChecks.js";
import { countInputTokens } from "../countTokensCore.js";

/**
 * @typedef {object} ContextPreflightPreparation
 * @property {Readonly<object>} requestContext - Frozen dispatch context carrying
 *   translation provenance and `modelCapabilities: preflightCaps`. The caller
 *   must assign it before running the check so OAuth retries and the executor
 *   reservation see the same object.
 * @property {{ known: boolean, contextWindow?: number, maxOutput?: number }} preflightLimits -
 *   Result of `resolveModelLimits` for this provider/model.
 * @property {object} preflightCaps - Merged capabilities (effective < live <
 *   operator, then resolved window/output). Holds a non-enumerable
 *   `customKeys` Set naming the operator-owned keys.
 */

/**
 * Resolve the model limits and build the frozen dispatch context.
 *
 * Precedence: account-scoped cached live limits override OpenRouter catalog
 * metadata, which overrides inherited (materialized) caller capabilities;
 * operator keys from the caller override all live data.
 *
 * @param {object} input
 * @param {string} input.provider - Provider id.
 * @param {string} input.cleanModel - Catalog model id (may carry a `vendor/` prefix).
 * @param {object|null|undefined} input.credentials - Request-scoped credentials.
 * @param {string|null|undefined} input.connectionId - Connection id, if any.
 * @param {object|null|undefined} input.ollamaCatalogModel - Already resolved
 *   ollama-local catalog entry; looked up again when absent.
 * @param {Readonly<object>} input.requestContext - Current frozen request context.
 * @param {object|null|undefined} input.effectiveModelCapabilities - Capabilities used for dispatch.
 * @param {string} input.sourceFormat - Client request format.
 * @param {string} input.finalFormat - Shape of the body handed to the executor.
 * @param {string} input.targetFormat - Provider target format.
 * @param {boolean} input.passthrough - Whether translation was skipped.
 * @returns {ContextPreflightPreparation}
 */
export function prepareContextPreflight({
  provider, cleanModel, credentials, connectionId, ollamaCatalogModel, requestContext,
  effectiveModelCapabilities, sourceFormat, finalFormat, targetFormat, passthrough,
}) {
  const baseModel = isString(cleanModel) && cleanModel.includes("/") ? cleanModel.split("/").pop() : cleanModel;
  const ollamaModel = provider === "ollama-local" ?
  ollamaCatalogModel || getOllamaCatalogModel(resolveOllamaLocalHost(credentials), connectionId || credentials?.id || credentials?.connectionId || "", baseModel) :
  null;
  /** Read the server-owned cache without letting client-shared capabilities import it. */
  const cachedLiveLimits = ollamaModel?.capabilities || getCachedLiveLimits(provider, cleanModel, credentials) ||
  getCachedLiveLimits(provider, baseModel, credentials);
  const catalogLimits = provider === "openrouter" ? getOpenRouterModelCapabilities(cleanModel) : null;
  const callerCaps = requestContext?.modelCapabilities;
  // Materialized request metadata is live/inherited, not operator data. Keep
  // account-scoped cache values above provider-level synced/shared metadata.
  const inheritedCaps = callerCaps?.customKeys instanceof Set ? callerCaps : null;
  const liveLimits = inheritedCaps || catalogLimits || cachedLiveLimits
    ? { ...inheritedCaps, ...catalogLimits, ...cachedLiveLimits } : null;
  const preflightLimits = resolveModelLimits(provider, cleanModel, callerCaps, credentials, liveLimits, true);
  const operatorKeys = callerCaps?.customKeys instanceof Set ? callerCaps.customKeys : new Set(Object.keys(callerCaps || {}));
  const operator = Object.fromEntries([...operatorKeys].map((key) => [key, callerCaps[key]]));
  const preflightCaps = {
    ...effectiveModelCapabilities,
    ...liveLimits,
    ...operator,
    contextWindow: preflightLimits.known ? preflightLimits.contextWindow : undefined,
    maxOutput: preflightLimits.maxOutput,
  };
  Object.defineProperty(preflightCaps, "customKeys", { value: new Set(operatorKeys), enumerable: false });
  // Dispatch/clamping and preflight consume the same resolved ceiling, while
  // BaseExecutor separately reserves explicit output or a documented default.
  // Capture translation provenance once so OAuth retries reuse the same
  // frozen dispatch context, including the resolved limits.
  const preparedContext = Object.freeze({
    ...requestContext,
    sourceFormat,
    // Shape of the body handed to the executor.
    upstreamBodyFormat: finalFormat,
    modelCapabilities: preflightCaps,
    translatedToCodex: provider === "codex" && !passthrough && sourceFormat !== targetFormat,
  });
  return { requestContext: preparedContext, preflightLimits, preflightCaps };
}

/**
 * Count input tokens against the prepared limits and reject an oversize request.
 *
 * Skips counting entirely when neither a known context window nor a positive
 * `maxInput` exists. On rejection it runs, in order: warn log, awaited quota
 * settlement, fire-and-forget request log, timeline finish, formatted error.
 * Errors from counting or settlement propagate to the caller unchanged.
 *
 * @param {object} input
 * @param {Readonly<object>} input.requestContext - Context returned by `prepareContextPreflight`.
 * @param {ContextPreflightPreparation["preflightLimits"]} input.preflightLimits - Prepared limits.
 * @param {object} input.preflightCaps - Prepared capabilities.
 * @param {object} input.translatedBody - Body handed to the executor.
 * @param {{ resolveEffectiveOutputReservation?: (body: object, context: object) => number }} input.executor -
 *   Executor; the reservation method is called on it as receiver.
 * @param {string} input.provider - Provider id.
 * @param {string} input.cleanModel - Catalog model id.
 * @param {object|null|undefined} input.credentials - Request-scoped credentials.
 * @param {AbortSignal|null} input.abortSignal - Forwarded unchanged to token counting.
 * @param {object|null|undefined} input.log - Logger.
 * @param {import("./runtime.js").ChatCoreRuntime} input.runtime - Injected host runtime.
 * @param {string|null|undefined} input.connectionId - Connection id for the request log.
 * @param {(success: boolean, reason: string) => Promise<void>} input.settleQuota - Quota settlement.
 * @param {(status: string, type: string, summary: string) => void} input.finishTimeline - Timeline finisher.
 * @param {(status: number, message: string) => object} input.createErrorResult - Formatted error builder.
 * @returns {Promise<object|null>} The rejection result, or `null` when the request fits.
 */
export async function checkContextPreflight({
  requestContext, preflightLimits, preflightCaps, translatedBody, executor, provider, cleanModel, credentials,
  abortSignal, log, runtime, connectionId, settleQuota, finishTimeline, createErrorResult,
}) {
  const knownContext = preflightLimits.known && Number.isFinite(preflightLimits.contextWindow) && preflightLimits.contextWindow > 0;
  const maxInput = Number.isFinite(preflightCaps.maxInput) && preflightCaps.maxInput > 0 ? preflightCaps.maxInput : null;
  if (!knownContext && maxInput === null) return null;
  const reservation = executor.resolveEffectiveOutputReservation?.(translatedBody, requestContext) ?? 0;
  // Prefer the provider's own /messages/count_tokens when it exposes one —
  // the 4-chars-per-token heuristic is only a fallback, and rejecting on a
  // bad count is worse than not rejecting at all. countInputTokens itself
  // falls back to the estimate when the native call is absent or fails.
  const { tokens: countedInput } = await countInputTokens({
    body: translatedBody,
    modelInfo: { provider, model: cleanModel },
    credentials,
    log,
    signal: abortSignal
  });
  const required = countedInput + reservation;
  if (!(knownContext && required > preflightLimits.contextWindow || maxInput !== null && countedInput > maxInput)) return null;
  const detail = maxInput !== null && countedInput > maxInput
    ? `input is too long: ${countedInput} input tokens exceeds the ${maxInput}-token input length of ${provider}/${cleanModel}`
    : `input is too long: ${required} tokens required (${countedInput} input + ${reservation} output reservation) exceeds the ${preflightLimits.contextWindow}-token context length of ${provider}/${cleanModel}`;
  log?.warn?.("CHAT", `preflight reject | ${detail}`);
  // The reservation was taken before translation; releasing it here keeps a
  // locally-rejected request from holding provider capacity until the lease
  // expires, since no dispatch path will settle it.
  await settleQuota(false, "context_limit");
  runtime.appendRequestLog({ model: cleanModel, provider, connectionId, status: "REJECTED (context limit)" }).catch(() => { });
  finishTimeline("error", "error", "input exceeds context window");
  return createErrorResult(HTTP_STATUS.BAD_REQUEST, detail);
}
