import { credentialDispatchSnapshot } from "@/shared/utils/credentialFingerprint.js";
import { isRecord, isString } from "@/shared/utils/typeChecks.js";
import { getRequestId, withRequestCorrelation } from "../utils/requestCorrelation.js";
import { readBoundedRequest } from "../utils/readBoundedRequest.js";
import { clearAccountError } from "../services/auth.js";
import { handleOcrCore, isOcrProvider } from "open-sse/handlers/ocrCore.js";
import { runWithModelFallback } from "open-sse/services/modelFallback.js";
import { errorResponse, unavailableResponse } from "open-sse/utils/error.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import { OCR_MAX_INLINE_DOCUMENT_BYTES } from "open-sse/services/providerParity/native-ocr-foundation/index.js";
import * as log from "../utils/logger.js";
import { toExecutorCredentials } from "./typeHelpers.js";
import { recordAcceptedJobUsage, recordApiKeyUsageForResponse } from "../services/apiKeyPolicy.js";
import { resolveTypedMediaModel, runMediaAccounts, runMediaEndpoint } from "./media/pipeline.js";

// combo.js ACCEPTED_JOB_HEADER: an accepted or uncertain submit stops every
// fallback. Kept local so this route does not load the combo engine.
const ACCEPTED_JOB_HEADER = "x-durindoor-accepted-job";

/** JSON body cap: the largest inline document as base64, plus envelope room. */
export const OCR_MAX_REQUEST_BYTES = Math.ceil(OCR_MAX_INLINE_DOCUMENT_BYTES / 3) * 4 + 64 * 1024;

/**
 * POST /v1/ocr: `{ model: "<provider>/<model>", document, ...provider options }`
 * answered as `{ model, pages: [{ index, markdown }], usage_info? }`.
 * Mistral, Azure Document Intelligence and Vertex DeepSeek-OCR run the native
 * OCR adapters; each connection gets one bounded submit.
 *
 * @param {Request} request
 * @returns {Promise<Response>}
 */
async function handleOcrHandler(request) {
  const bounded = await readBoundedRequest(request, OCR_MAX_REQUEST_BYTES);
  if (!bounded) return errorResponse(HTTP_STATUS.PAYLOAD_TOO_LARGE, `OCR request body exceeds ${OCR_MAX_REQUEST_BYTES} bytes`);
  let body;
  try {
    body = await bounded.json();
  } catch {
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body");
  }
  if (!isRecord(body)) return errorResponse(HTTP_STATUS.BAD_REQUEST, "OCR body must be a JSON object");

  const url = new URL(request.url);
  const modelStr = body.model;
  log.request("POST", `${url.pathname} | ${isString(modelStr) ? modelStr : "-"}`);

  return runMediaEndpoint(request, {
    kind: "ocr",
    pinConnection: true,
    route: (admission, pinOptions) => routeOcr(request, body, modelStr, url, admission, pinOptions),
  });
}

async function routeOcr(request, body, modelStr, url, { settings, apiKey, auth: apiKeyAuth }, pinOptions) {
  if (!isString(modelStr) || !modelStr) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Missing model");
  if (body.document === undefined || body.document === null) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Missing required field: document");

  const usageContext = { billingEpoch: apiKeyAuth.billingEpoch, usageEventId: `${getRequestId(request)}:${url.pathname}`, endpoint: url.pathname };
  // Once a provider may have processed the document, no fallback model
  // receives it: every later hop answers with that same recorded response.
  let accepted = null;
  return runWithModelFallback(
    modelStr,
    settings.modelFallbacks,
    async (m) => {
      if (accepted) return accepted.clone();
      const response = await handleSingleModelOcr(m, body, request, apiKey, apiKeyAuth.apiKeyId, usageContext, pinOptions);
      if (response.headers?.get?.(ACCEPTED_JOB_HEADER)) accepted = response.clone();
      return response;
    },
    log
  );
}

async function handleSingleModelOcr(modelStr, body, request, apiKey, apiKeyId, usageContext, pinOptions) {
  const modelInfo = await resolveTypedMediaModel(request, modelStr, body, apiKey, "ocr", {
    beforePolicy: (provider) => (isOcrProvider(provider)
      ? null
      : errorResponse(HTTP_STATUS.BAD_REQUEST, `Provider '${provider}' does not support OCR`)),
  });
  if (modelInfo.error) return modelInfo.error;
  const { provider, model } = modelInfo;
  log.info("ROUTING", `OCR provider: ${provider}, model: ${model}`);

  const recordSuccess = (result, credentials) => recordApiKeyUsageForResponse(apiKey, result.response, {
    ...result.accounting,
    ...usageContext,
    provider,
    model,
    connectionId: credentials.connectionId || null,
    modality: "ocr",
    apiKeyId,
  });
  /** A document the provider may have processed without a usable answer: recorded once, never replayed. */
  const recordAccepted = async (result, credentials) => {
    await recordAcceptedJobUsage(apiKey, {
      ...result.acceptedJob,
      ...usageContext,
      provider,
      model,
      connectionId: credentials.connectionId || null,
      modality: "ocr",
      apiKeyId,
    });
    const response = result.response || errorResponse(result.status, result.error);
    const headers = new Headers(response.headers);
    headers.set(ACCEPTED_JOB_HEADER, "1");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  };
  const failureResponse = (result) => result.response || errorResponse(result.status || HTTP_STATUS.BAD_GATEWAY, result.error || "OCR failed");

  return runMediaAccounts({
    provider, model, selectionOptions: { ...pinOptions, apiKeyId }, signal: request.signal,
    buildExhaustedResponse(credentials, { lastError, lastStatus, attempted }) {
      if (credentials?.providerDisabled) {
        return errorResponse(HTTP_STATUS.FORBIDDEN, `Provider '${provider}' is disabled. Enable it in Settings > Providers.`);
      }
      if (credentials?.allRateLimited) {
        const errorMsg = lastError || credentials.lastError || "Unavailable";
        const status = lastStatus || Number(credentials.lastErrorCode) || HTTP_STATUS.SERVICE_UNAVAILABLE;
        log.warn("OCR", `[${provider}/${model}] ${errorMsg} (${credentials.retryAfterHuman})`);
        return unavailableResponse(status, `[${provider}/${model}] ${errorMsg}`, credentials.retryAfter, credentials.retryAfterHuman);
      }
      if (attempted === 0) {
        log.error("AUTH", `No credentials for provider: ${provider}`);
        return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${provider}`);
      }
      return errorResponse(lastStatus || HTTP_STATUS.SERVICE_UNAVAILABLE, lastError || "All accounts unavailable");
    },
    async runAttempt(credentials) {
      log.info("AUTH", `\x1b[32mUsing ${provider} account: ${credentials.connectionName}\x1b[0m`);
      // Native OCR owns its single bounded submit: no token refresh, no resend
      // and no credential rewrite on a refusal (Vertex mints inside the adapter).
      const dispatch = credentialDispatchSnapshot(credentials);
      const result = await handleOcrCore({
        provider, model, body, credentials: toExecutorCredentials(credentials), signal: request.signal, log,
      });
      if (result.success) {
        await clearAccountError(credentials.connectionId, credentials, model, dispatch);
        return { response: await recordSuccess(result, credentials) };
      }
      if (result.acceptedJob) return { response: await recordAccepted(result, credentials) };
      // Nothing was sent: the request or this connection's configuration was refused locally.
      if (result.local) return { response: failureResponse(result) };
      return {
        result, dispatch, resetAt: result.resetsAtMs ?? null,
        failureContext: {
          ...(result.rateLimitEvidence ? { rateLimitEvidence: result.rateLimitEvidence } : null),
          ...(result.quotaExhausted === true ? { quotaExhausted: true } : null),
        },
      };
    },
    buildFailureResponse: failureResponse,
    onFallback(result, credentials) {
      log.warn("AUTH", `Account ${credentials.connectionName} unavailable (${result.status}), trying fallback`);
    },
  });
}
export const handleOcr = withRequestCorrelation(handleOcrHandler);
