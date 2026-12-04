// POST /v1/images/upscale: one image upscale on a topaz or stability-ai
// connection (open-sse/handlers/imageUpscaleCore.js). GET answers the model
// discovery list. The client key is admitted as on the other /v1 media routes;
// the request is validated before any account is selected; a success records
// its accounting once; a result that carries `acceptedJob` is recorded once as
// accepted work and is never resent to another connection.
import { corsHeaders } from "@/lib/http/cors.js";
import { credentialDispatchSnapshot } from "@/shared/utils/credentialFingerprint.js";
import { recordAcceptedJobUsage, recordApiKeyUsageForResponse } from "@/sse/services/apiKeyPolicy.js";
import { clearAccountError } from "@/sse/services/auth.js";
import { resolveMediaModel, runMediaAccounts, runMediaEndpoint } from "@/sse/handlers/media/pipeline.js";
import { toExecutorCredentials } from "@/sse/handlers/typeHelpers.js";
import { readBoundedRequest } from "@/sse/utils/readBoundedRequest.js";
import { getRequestId, withHttpRequestCorrelation, withRequestCorrelation } from "@/sse/utils/requestCorrelation.js";
import * as log from "@/sse/utils/logger.js";
import { isString } from "@/shared/utils/typeChecks.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import {
  IMAGE_UPSCALE_MAX_REQUEST_BYTES, IMAGE_UPSCALE_ROUTE, handleImageUpscaleCore, listImageUpscaleDiscovery, prepareImageUpscale,
} from "open-sse/handlers/imageUpscaleCore.js";
import { errorResponse, unavailableResponse } from "open-sse/utils/error.js";

export const runtime = "nodejs";

// combo.js ACCEPTED_JOB_HEADER: an accepted or uncertain submit stops every fallback.
const ACCEPTED_JOB_HEADER = "x-durindoor-accepted-job";

/** The module's (already redacted) error response. */
function resultResponse(result) {
  return result.response || errorResponse(result.status || HTTP_STATUS.BAD_GATEWAY, result.error || "Image upscale failed");
}

function withAcceptedHeader(response) {
  const headers = new Headers(response.headers);
  headers.set(ACCEPTED_JOB_HEADER, "1");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function POSTHandler(request) {
  const bounded = await readBoundedRequest(request, IMAGE_UPSCALE_MAX_REQUEST_BYTES);
  if (!bounded) return errorResponse(HTTP_STATUS.PAYLOAD_TOO_LARGE, `Image upscale request body exceeds ${IMAGE_UPSCALE_MAX_REQUEST_BYTES} bytes`);
  let body;
  try {
    body = await bounded.json();
  } catch {
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body");
  }
  log.request("POST", `${IMAGE_UPSCALE_ROUTE} | ${isString(body?.model) ? body.model : "-"}`);
  return runMediaEndpoint(request, {
    kind: "imageUpscale",
    pinConnection: true,
    route: (admission, pinOptions) => routeUpscale(request, body, admission, pinOptions),
  });
}

async function routeUpscale(request, body, { apiKey, auth }, pinOptions) {
  const prepared = await prepareImageUpscale(body);
  if (prepared.result) return resultResponse(prepared.result);

  const modelInfo = await resolveMediaModel(request, `${prepared.provider}/${prepared.model}`, body, apiKey, {
    target: { provider: prepared.provider, model: prepared.model },
    // The module catalog already resolved this upscale row.
    kindCheck: () => null,
  });
  if (modelInfo.error) return modelInfo.error;
  const { provider, model } = modelInfo;
  const apiKeyId = auth.apiKeyId ?? null;
  const usageContext = {
    billingEpoch: auth.billingEpoch,
    usageEventId: `${getRequestId(request)}:${IMAGE_UPSCALE_ROUTE}`,
    endpoint: IMAGE_UPSCALE_ROUTE,
    provider,
    model,
    apiKeyId,
  };

  return runMediaAccounts({
    provider, model, selectionOptions: { ...pinOptions, apiKeyId }, signal: request.signal,
    buildExhaustedResponse(credentials, { lastError, lastStatus, attempted }) {
      if (credentials?.providerDisabled) {
        return errorResponse(HTTP_STATUS.FORBIDDEN, `Provider '${provider}' is disabled. Enable it in Settings > Providers.`);
      }
      if (credentials?.allRateLimited) {
        const status = lastStatus || Number(credentials.lastErrorCode) || HTTP_STATUS.SERVICE_UNAVAILABLE;
        return unavailableResponse(status, `[${provider}/${model}] ${lastError || credentials.lastError || "Unavailable"}`, credentials.retryAfter, credentials.retryAfterHuman);
      }
      if (attempted === 0) return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${provider}`);
      return errorResponse(lastStatus || HTTP_STATUS.SERVICE_UNAVAILABLE, lastError || "All accounts unavailable");
    },
    async runAttempt(credentials) {
      const dispatch = credentialDispatchSnapshot(credentials);
      const result = await handleImageUpscaleCore({ body, credentials: toExecutorCredentials(credentials), signal: request.signal, log });
      const connectionId = credentials.connectionId || null;
      if (result.success) {
        await clearAccountError(credentials.connectionId, credentials, model, dispatch);
        const { modality, tokens, nativeUnits, cost, costStatus, costSource, meta } = result.accounting;
        return {
          response: await recordApiKeyUsageForResponse(apiKey, result.response, {
            ...usageContext, connectionId, modality, tokens, nativeUnits, cost, costStatus, costSource, meta,
          }),
        };
      }
      // The vendor may have run (and billed) this work: record it once, never resend it.
      if (result.acceptedJob) {
        await recordAcceptedJobUsage(apiKey, { ...result.acceptedJob, ...usageContext, connectionId });
        return { response: withAcceptedHeader(resultResponse(result)) };
      }
      // A refused request (source image, fields) or a caller abort says nothing about this account.
      if (result.status === HTTP_STATUS.BAD_REQUEST || result.status === 499) return { response: resultResponse(result) };
      return {
        result, dispatch, resetAt: result.rateLimitEvidence?.resetAtMs ?? null,
        failureContext: {
          ...(result.rateLimitEvidence ? { rateLimitEvidence: result.rateLimitEvidence } : null),
          ...(result.quotaExhausted === true ? { quotaExhausted: true } : null),
        },
      };
    },
    buildFailureResponse: resultResponse,
    onFallback(result, credentials) {
      log.warn("AUTH", `Account ${credentials.connectionName} unavailable (${result.status}), trying fallback`);
    },
  });
}

/** GET /v1/images/upscale: `{ object: "list", data: [{ id, name, provider, format }] }`. */
async function GETHandler(request) {
  return runMediaEndpoint(request, {
    kind: "imageUpscale",
    route: () => new Response(JSON.stringify(listImageUpscaleDiscovery()), {
      headers: { "Content-Type": "application/json", ...corsHeaders(["GET", "POST", "OPTIONS"]) },
    }),
  });
}

async function OPTIONSHandler() {
  return new Response(null, { headers: { ...corsHeaders(["GET", "POST", "OPTIONS"]) } });
}

export const POST = withHttpRequestCorrelation(POSTHandler);
export const GET = withHttpRequestCorrelation(GETHandler);
export const OPTIONS = withRequestCorrelation(OPTIONSHandler);
