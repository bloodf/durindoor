import { parseMediaType } from "../../shared/utils/mediaType.js";
import { applyEdits, findNodeAtLocation, modify, parseTree } from "jsonc-parser";
import { parseAutoModel, getAutoModelCandidates } from "../services/autoModel.js";
import { getApiKeyByKey } from "@/lib/localDb";
import { credentialDispatchSnapshot } from "@/shared/utils/credentialFingerprint.js";
import { refreshMediaCredentials, resolveTypedMediaModel, runMediaEndpoint } from "./media/pipeline.js";
import { randomUUID } from "node:crypto";
import { createMediaJob, getMediaJob, finishMediaJob } from "@/lib/db/repos/mediaJobsRepo.js";
import { assertVideoBillingEpoch } from "@/lib/db/repos/reportQueriesRepo.js";
import { retractAcceptedUsage } from "@/lib/db/repos/usageRepo.js";
import { nativeUsageFromValue } from "../services/nativeUsage.js";
import { captureRequestBillingEpoch, getRequestId, withRequestCorrelation } from "../utils/requestCorrelation.js";
import { getProviderCredentialsWithQuotaPreflight, markAccountUnavailable, clearAccountError } from "../services/auth.js";
import { getProviderConnectionById, getApiKeyProviderConnectionIds } from "@/lib/localDb";
import { getModelInfo } from "../services/model.js";
// The core refresh entrypoints are app-free: the Antigravity lease exchange, the Codex
// refresh claim and the xAI token exchange exist only behind this adapter's frozen
// `refreshRuntime`. Import that one binding here and pass it to the video proxy core —
// never rebuild a runtime locally, and never let it travel through the request body,
// the credentials, the wire or the DB.
import { checkAndRefreshToken, refreshRuntime } from "../services/tokenRefresh.js";
import { handleVideoGenerationCore } from "open-sse/handlers/videoGenerationCore.js";
import { handleVideoProxyCore, getVideoConfig, sanitizeSecrets, VIDEO_ACTIONS } from "open-sse/handlers/videoCore.js";
import { errorResponse, unavailableResponse } from "open-sse/utils/error.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import { enforceApiKeyModelPolicy, recordAcceptedJobUsage, recordApiKeyUsage, recordApiKeyUsageForResponse } from "../services/apiKeyPolicy.js";
import * as log from "../utils/logger.js";
import { isObject, isString } from "@/shared/utils/typeChecks.js";
import { ACCEPTED_JOB_HEADER } from "open-sse/services/combo.js";
import { handleComboChat } from "@/sse/services/combo.js";
import { supportsVideoGeneration } from "open-sse/handlers/videoGenerationCore.js";
import {
  wantsDefaultRoute,
  resolveMediaRoute,
  defaultRouteComboOptions,
  listMediaRouteCandidates,
  providerOfModelId,
  supportsVideoJobs
} from "../services/mediaRoutes.js";
import { mediaEndpointSupport } from "../services/mediaTransport.js";
import { createAppFireflyWebVideoAdapter } from "../services/fireflyWebAdapters.js";

// App adapter boundary: adobe-firefly-web needs the app DATA_DIR for its browser
// profile, which the shared core registry must not import. The app adapter
// resolves it lazily (only when the flow reaches profile storage) and is passed
// to the core as a trusted in-process `adapterOverride`, never through the
// body or credentials. Every other provider keeps the shared registry adapter.
const appFireflyWebVideoAdapter = createAppFireflyWebVideoAdapter();
const appVideoAdapterOverride = (provider) => (provider === "adobe-firefly-web" ? appFireflyWebVideoAdapter : undefined);

// Success settles the accepted row from job creation; a provider failure removes it.
async function recordVideoJobUsage(job, apiKey) {
  if (!job?.terminal) return;
  if (job.terminal.status !== "succeeded") return retractAcceptedUsage({ usageEventId: job.usageEventId, billingEpoch: job.billingEpoch });
  const { timestamp, tokens, nativeUnits, cost, costStatus, costSource, meta } = job.terminal;
  await recordApiKeyUsage(apiKey, {
    billingEpoch: job.billingEpoch,
    usageEventId: job.usageEventId, provider: job.provider, model: job.model,
    connectionId: job.connectionId, endpoint: job.endpoint, modality: "video",
    timestamp, tokens, nativeUnits, cost, costStatus, costSource, meta,
    // The media job carries the stable id of the key that created it.
    apiKeyId: job.apiKeyId,
  });
}

function terminalVideoResponse(job) {
  const response = job.terminal.response;
  return withConnectionHeader(new Response(response?.body ?? JSON.stringify({
    request_id: job.resourceId,
    status: job.terminal.status === "succeeded" ? "done" : "failed",
  }), {
    status: response?.status ?? 200,
    headers: {
      "Content-Type": response?.contentType || "application/json",
      "Access-Control-Allow-Origin": "*",
    },
  }), job.connectionId);
}

function shouldMarkAccountUnavailable(status) {
  const code = Number(status);
  return code >= HTTP_STATUS.SERVER_ERROR
    || [HTTP_STATUS.UNAUTHORIZED, HTTP_STATUS.PAYMENT_REQUIRED, HTTP_STATUS.FORBIDDEN, HTTP_STATUS.RATE_LIMITED].includes(code);
}

// Anonymous video providers with an optional saved web session. With no saved
// row the request runs anonymously; with rows, the selected (or pinned via
// x-connection-id) row's session is sent, and an unavailable row never falls
// back to anonymous.
const OPTIONAL_SESSION_VIDEO_PROVIDERS = new Set(["veoaifree-web"]);

// `excluded` holds the rows this request already tried. Only an unpinned
// request reselects; the selector applies the same key scope and proxy rules.
// Both the first pick and every reselection go through the live quota
// preflight, so a saved row freshly reported exhausted is never dispatched.
// The anonymous no-row sentinel passes through the wrapper untouched and is
// normalized to {}; a bound row that is unavailable stays unavailable.
async function optionalSessionCredentials(request, modelInfo, apiKeyId, excluded = null) {
  const pinned = request.headers.get("x-connection-id") || null;
  const options = {
    apiKeyId, noAuthPath: true, signal: request.signal,
    ...(pinned ? { preferredConnectionId: pinned, strictConnectionId: pinned } : null),
  };
  const credentials = await getProviderCredentialsWithQuotaPreflight(modelInfo.provider, excluded?.size ? excluded : null, modelInfo.model, options);
  return credentials?.connectionId === "noauth" ? {} : credentials;
}

/**
 * Same-request account fallback for optional-session providers. Allowed only
 * when the adapter proves the failure came before the billable submit
 * (`preSubmitFailure`, no `acceptedJob`), the status is account evidence, the
 * caller is still connected, the request is not pinned, and a stored row was
 * used. Accepted or ambiguous work is never retried on any account or model.
 */
function canTryNextVideoAccount(request, credentials, result) {
  return result.preSubmitFailure === true && !result.acceptedJob
    && Boolean(credentials?.connectionId) && !request.headers.get("x-connection-id")
    && !request.signal?.aborted && Number(result.status) !== 499 && shouldMarkAccountUnavailable(result.status);
}

async function handleVideoGenerationHandler(request) {
  const billingEpoch = await captureRequestBillingEpoch(request);
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body");
  }

  return runMediaEndpoint(request, {
    kind: "video",
    rejectAborted: true,
    route: (admission) => routeVideoGeneration(request, body, billingEpoch, admission),
  });
}

async function routeVideoGeneration(request, body, billingEpoch, { settings, apiKey, auth: apiKeyAuth }) {
  const selector = parseAutoModel(body.model, "video");
  if (selector && selector.kind === "video") {
    const key = apiKey ? await getApiKeyByKey(apiKey) : null;
    if (key?.policy?.allowAutoCombos === false || (key?.allowedCombos?.length && !key.allowedCombos.includes(selector.name))) {
      return errorResponse(HTTP_STATUS.FORBIDDEN, "Access denied: auto combo is not allowed for this API key");
    }
    const candidates = await getAutoModelCandidates(body.model, "video", request, apiKeyAuth.apiKeyId);
    return handleComboChat({
      apiKeyId: apiKeyAuth.apiKeyId, body, models: candidates.models,
      handleSingleModel: (b, m) => handleSingleModelVideo(b, m, request, apiKey, apiKeyAuth.apiKeyId, billingEpoch, selector.name),
      log, signal: request.signal, ...defaultRouteComboOptions("video"), comboName: selector.name
    });
  }

  if (wantsDefaultRoute(body.model)) {
    // The pin also bounds which saved account can make the route available (#2034).
    const route = await resolveMediaRoute("video", {
      settings, supports: supportsVideoGeneration, apiKeyId: apiKeyAuth.apiKeyId,
      pinnedConnectionId: request.headers.get("x-connection-id") || null,
    });
    if (route.error) return route.error;
    return handleComboChat({
      apiKeyId: apiKeyAuth.apiKeyId,
      body,
      models: route.models,
      handleSingleModel: (b, m) => handleSingleModelVideo(b, m, request, apiKey, apiKeyAuth.apiKeyId, billingEpoch, "media-route:video"),
      log,
      signal: request.signal,
      ...defaultRouteComboOptions("video")
    });
  }
  return handleSingleModelVideo(body, body.model, request, apiKey, apiKeyAuth.apiKeyId, billingEpoch);
}

async function handleSingleModelVideo(body, modelStr, request, apiKey, apiKeyId, billingEpoch, comboName = null) {
  const modelInfo = await resolveTypedMediaModel(request, modelStr, body, apiKey, "video", { routingKind: "video" });
  if (modelInfo.error) return modelInfo.error;
  // The sync endpoint runs only the providers with a synchronous generator; a
  // job-only provider is not "unsupported at video", it is a different endpoint.
  const endpointSupport = mediaEndpointSupport("video", "/v1/video/generations", modelInfo.provider, modelInfo.model);
  if (!endpointSupport.supported) return errorResponse(HTTP_STATUS.BAD_REQUEST, endpointSupport.reason);
  if (!OPTIONAL_SESSION_VIDEO_PROVIDERS.has(modelInfo.provider)) {
    const credentials = await getProviderCredentialsWithQuotaPreflight(modelInfo.provider, null, modelInfo.model, { apiKeyId });
    return (await dispatchSingleModelVideo(body, modelInfo, credentials, request, apiKey, apiKeyId, billingEpoch, comboName)).response;
  }
  // Rows this request already dispatched to; each is attempted at most once,
  // which also bounds the loop by the number of eligible rows.
  const tried = new Set();
  // The last proven pre-submit failure, answered when no other row remains.
  let lastPreSubmit = null;
  for (;;) {
    let credentials;
    try {
      credentials = await optionalSessionCredentials(request, modelInfo, apiKeyId, tried);
    } catch (error) {
      // The caller left during selection or its quota preflight: nothing was
      // dispatched, so no row is tried, cooled or charged.
      if (error?.name === "AbortError") return errorResponse(499, "Request aborted");
      throw error;
    }
    if (lastPreSubmit && (!credentials?.connectionId || tried.has(credentials.connectionId))) return lastPreSubmit;
    const attempt = await dispatchSingleModelVideo(body, modelInfo, credentials, request, apiKey, apiKeyId, billingEpoch, comboName);
    if (!attempt.nextAccount) return attempt.response;
    tried.add(credentials.connectionId);
    lastPreSubmit = attempt.response;
  }
}

/**
 * One attempt on the selected credentials. `nextAccount` is set only for a
 * proven pre-submit failure (see canTryNextVideoAccount); every other outcome,
 * including an accepted or ambiguous job, is final for the request.
 */
async function dispatchSingleModelVideo(body, modelInfo, credentials, request, apiKey, apiKeyId, billingEpoch, comboName) {
  const final = (response) => ({ response, nextAccount: false });
  if (credentials?.providerDisabled) {
    log.warn("VIDEO", `[${modelInfo.provider}/${modelInfo.model}] free no-auth provider disabled by settings`);
    return final(errorResponse(HTTP_STATUS.FORBIDDEN, `Provider '${modelInfo.provider}' is disabled. Enable it in Settings > Providers.`));
  }
  if (credentials?.allRateLimited) {
    const status = Number(credentials.lastErrorCode) || HTTP_STATUS.SERVICE_UNAVAILABLE;
    const message = credentials.lastError || `All accounts unavailable for provider: ${modelInfo.provider}`;
    return final(unavailableResponse(status, message, credentials.retryAfter, credentials.retryAfterHuman));
  }
  if (!credentials) return final(errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${modelInfo.provider}`));

  // RenderHour and Grok CLI always refresh. xAI refreshes only an OAuth row.
  const refreshVideoCredential = modelInfo.provider === "renderhour"
    || modelInfo.provider === "grok-cli"
    || (modelInfo.provider === "xai" && credentials?.authType === "oauth");
  const dispatched = refreshVideoCredential ? await checkAndRefreshToken(modelInfo.provider, credentials) : credentials;
  /**
   * Health boundary: the one immutable dispatch context for this attempt,
   * taken after the optional RenderHour refresh and before any provider work
   * is awaited. Outcome writes reuse it as-is, so the fingerprint, the
   * dispatch time and the presented credential describe what was sent, not
   * whatever the credential object or the clock hold once the job settles.
   * A derived or exchanged token keeps a null fingerprint (fail-open).
   */
  const dispatch = Object.freeze({
    usedCredential: dispatched?.accessToken || dispatched?.apiKey || null,
    ...credentialDispatchSnapshot(dispatched),
  });
  const result = await handleVideoGenerationCore({
    provider: modelInfo.provider, model: modelInfo.model, body, credentials: dispatched, signal: request.signal, log,
    adapterOverride: appVideoAdapterOverride(modelInfo.provider),
  });
  if (!result.success) {
    // Account health for the selected connection only, as /v1/videos does it.
    // A caller disconnect says nothing about the account. Only structured
    // evidence from the result is carried: a bounded Retry-After reset and an
    // adapter's resetless quota flag (adobe-firefly-api `quota_exhausted`).
    if (credentials.connectionId && !request.signal?.aborted && Number(result.status) !== 499 && shouldMarkAccountUnavailable(result.status)) {
      const evidence = result.rateLimitEvidence ?? null;
      await markAccountUnavailable(credentials.connectionId, result.status, result.error, modelInfo.provider, modelInfo.model, evidence?.resetAtMs ?? null, {
        ...dispatch,
        ...(evidence ? { rateLimitEvidence: evidence } : null),
        ...(result.quotaExhausted === true ? { quotaExhausted: true } : null),
      });
    }
    // The provider took a job whose outcome is unknown: record it once on this
    // account with unknown cost. This route never resubmits it elsewhere.
    if (result.acceptedJob) {
      await recordAcceptedJobUsage(apiKey, {
        ...result.acceptedJob,
        billingEpoch,
        usageEventId: `${getRequestId(request)}:/v1/video/generations`,
        provider: modelInfo.provider, model: modelInfo.model,
        connectionId: credentials.connectionId ?? null,
        endpoint: "/v1/video/generations", modality: "video", comboName,
        apiKeyId,
      });
      const headers = new Headers(result.response.headers);
      headers.set(ACCEPTED_JOB_HEADER, "1");
      return final(new Response(result.response.body, { status: result.response.status, headers }));
    }
    return { response: result.response, nextAccount: canTryNextVideoAccount(request, credentials, result) };
  }
  return final(await recordApiKeyUsageForResponse(apiKey, result.response, {
    ...result.accounting,
    billingEpoch,
    usageEventId: `${getRequestId(request)}:/v1/video/generations`,
    provider: modelInfo.provider, model: modelInfo.model,
    connectionId: credentials.connectionId ?? null,
    endpoint: "/v1/video/generations", comboId: null, comboName,
    // The stable id of the admitted key travels with the usage.
    apiKeyId,
  }));
}

/**
 * Read the request body once, byte-preserving.
 * JSON bodies are additionally parsed so the `model` provider prefix can be
 * resolved (and stripped) — unrelated JSON bytes and multipart boundaries stay
 * intact. Unsupported types fail closed before model-dependent dispatch.
 */
async function readForwardableBody(request) {
  const contentType = request.headers.get("content-type") || "";
  const mediaType = parseMediaType(contentType);
  // Inspect before forwarding: opaque bodies cannot supply enforceable model policy.
  if (!["application/json", "multipart/form-data"].includes(mediaType)) {
    return { error: errorResponse(HTTP_STATUS.BAD_REQUEST, "Unsupported video content type") };
  }
  if (mediaType === "application/json") {
    const raw = await request.text();
    let parsed;
    try {
      parsed = JSON.parse(raw);
      if (!parsed || !isObject(parsed) || Array.isArray(parsed)) throw new Error("Expected object");
      const tree = parseTree(raw);
      if (tree.children.filter((property) => property.children?.[0]?.value === "model").length > 1) throw new Error("Ambiguous model");
    } catch {
      return { error: errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body") };
    }
    return { raw, parsed, contentType };
  }
  // Multipart: forward the exact bytes — parsing
  // and re-encoding FormData would change the multipart boundary. A copy is
  // parsed only to read the `model` field that picks the provider.
  const buf = Buffer.from(await request.arrayBuffer());
  let formModel = null;
  if (mediaType === "multipart/form-data") {
    try {
      const form = await new Response(buf, { headers: { "content-type": contentType } }).formData();
      if (form.getAll("model").length > 1) throw new Error("Ambiguous model");
      const value = form.get("model");
      formModel = isString(value) ? value : null;
    } catch {
      return { error: errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid multipart body") };
    }
  }
  return { raw: buf, parsed: null, contentType, formModel };
}

/**
 * Re-encode a multipart body with `model` set to the provider-local id. Only
 * used when the client sent a `provider/model` field; the new boundary comes
 * back in the content type.
 */
async function withMultipartModel(raw, contentType, model) {
  const form = await new Response(raw, { headers: { "content-type": contentType } }).formData();
  form.set("model", model);
  const encoded = new Request("http://localhost/", { method: "POST", body: form });
  return { body: Buffer.from(await encoded.arrayBuffer()), contentType: encoded.headers.get("content-type") };
}

/**
 * No model (or a multipart body, which is forwarded unparsed): the video
 * route's first model whose provider runs async jobs. Creation is a billable
 * upstream job, so it is never retried on a second model.
 */
async function resolveRoutedVideoModel(settings, apiKeyId) {
  const route = await resolveMediaRoute("video", { settings, supports: supportsVideoJobs, apiKeyId });
  if (route.error) return { error: route.error };
  const modelInfo = await getModelInfo(route.models[0]);
  return { provider: modelInfo.provider, model: modelInfo.model };
}

async function resolveVideoProvider(requestedModel, settings, apiKeyId) {
  if (wantsDefaultRoute(requestedModel)) return resolveRoutedVideoModel(settings, apiKeyId);

  const modelStr = String(requestedModel);
  // Bare model ids (no "provider/" prefix): prefix-less inference targets chat
  // providers, so match the id exactly against the connected video models
  // first. Two providers serving the same id is ambiguous.
  if (!modelStr.includes("/")) {
    const providers = [...new Set((await listMediaRouteCandidates("video", { apiKeyId }))
      .map((m) => m.id)
      .filter((id) => id.slice(id.indexOf("/") + 1) === modelStr)
      .map(providerOfModelId)
      .filter(supportsVideoJobs))];
    if (providers.length === 1) return { provider: providers[0], model: modelStr };
    if (providers.length > 1) {
      return { error: errorResponse(HTTP_STATUS.BAD_REQUEST, `Model '${modelStr}' is served by ${providers.join(", ")}; use a provider/model id`) };
    }
  }

  const modelInfo = await getModelInfo(modelStr);
  if (!modelInfo.provider) {
    return { error: errorResponse(HTTP_STATUS.BAD_REQUEST, "Combos are not supported for video generation") };
  }
  return { provider: modelInfo.provider, model: modelInfo.model };
}

function withConnectionHeader(response, connectionId) {
  if (!connectionId) return response;
  const headers = new Headers(response.headers);
  // Video jobs are account-bound upstream — clients echo this back as
  // `x-connection-id` on GET polls so the same account is used.
  headers.set("x-9router-connection-id", String(connectionId));
  // Allow clients to read the account-pinning header from CORS responses.
  const exposed = headers.get("Access-Control-Expose-Headers") || "";
  const exposedList = exposed.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  headers.set(
    "Access-Control-Expose-Headers",
    exposedList.includes("x-9router-connection-id")
      ? exposed
      : exposed ? `${exposed}, x-9router-connection-id` : "x-9router-connection-id",
  );
  return new Response(response.body, { status: response.status, headers });
}

/**
 * POST /v1/videos/{generations|edits|extensions} — async job creation proxy.
 *
 * Creation POSTs are billable upstream jobs, so there is NO account-rotation
 * loop here: one credential is selected (honoring a preferred `x-connection-id`)
 * and the upstream result is returned. A network error or 5xx is surfaced as-is
 * rather than re-sent, because the job may already exist upstream.
 * Ported from decolua/9router#2593, adapted to fork auth (`admit`
 * + `enforceApiKeyModelPolicy`) and single-credential dispatch.
 */
async function handleVideoCreateHandler(request, action) {
  const billingEpoch = await captureRequestBillingEpoch(request);
  if (!VIDEO_ACTIONS.has(action)) {
    return errorResponse(HTTP_STATUS.BAD_REQUEST, `Unknown video action: ${action}`);
  }

  return runMediaEndpoint(request, {
    kind: "video",
    pinConnection: "preferred",
    rejectAborted: true,
    route: (admission, pinOptions) => submitVideoJob(request, action, billingEpoch, admission, pinOptions),
  });
}

async function submitVideoJob(request, action, billingEpoch, { settings, apiKey, auth: apiKeyAuth }, pinOptions) {
  // Anonymous/operator requests have no durable caller key identity. Reject
  // before submission rather than creating a job anyone could later claim.
  if (!apiKeyAuth.apiKeyId) return errorResponse(HTTP_STATUS.FORBIDDEN, "Video jobs require a stored caller API key");

  const bodyInfo = await readForwardableBody(request);
  if (bodyInfo.error) return bodyInfo.error;

  const requestedModel = bodyInfo.parsed ? bodyInfo.parsed.model : bodyInfo.formModel;
  const resolved = await resolveVideoProvider(requestedModel, settings, apiKeyAuth.apiKeyId);
  if (resolved.error) return resolved.error;
  const { provider, model, error } = await resolveTypedMediaModel(
    request, requestedModel, bodyInfo.parsed || {}, apiKey, "video", { routingKind: "video", target: resolved },
  );
  if (error) return error;
  // Only providers with an async job API can serve /v1/videos. A sync-only
  // provider serves the other video endpoint, so say which one it serves.
  const endpointSupport = mediaEndpointSupport("video", "/v1/videos", provider, model);
  if (!endpointSupport.supported) {
    return errorResponse(HTTP_STATUS.BAD_REQUEST, endpointSupport.reason);
  }

  // Strip the provider prefix (e.g. "xai/grok-imagine-video") before forwarding;
  // otherwise forward the original bytes untouched.
  let forwardBody = bodyInfo.raw;
  let forwardContentType = bodyInfo.contentType || null;
  if (bodyInfo.parsed && model && bodyInfo.parsed.model !== model) {
    const node = findNodeAtLocation(parseTree(bodyInfo.raw), ["model"]);
    forwardBody = node
      ? applyEdits(bodyInfo.raw, [{ offset: node.offset, length: node.length, content: JSON.stringify(model) }])
      : applyEdits(bodyInfo.raw, modify(bodyInfo.raw, ["model"], model, {}));
  } else if (parseMediaType(bodyInfo.contentType) === "multipart/form-data" && model && bodyInfo.formModel !== model) {
    // A prefixed, missing, or blank multipart model: send the provider-local
    // id, like a JSON body, so upstream runs the model the gateway chose.
    ({ body: forwardBody, contentType: forwardContentType } = await withMultipartModel(bodyInfo.raw, bodyInfo.contentType, model));
  }

  const idempotencyKey = request.headers.get("idempotency-key") || null;

  const credentials = await getProviderCredentialsWithQuotaPreflight(provider, null, model, { preferredConnectionId: null, ...pinOptions, apiKeyId: apiKeyAuth.apiKeyId });
  if (!credentials || credentials.allRateLimited || credentials.providerDisabled) {
    if (credentials?.providerDisabled) {
      log.warn("VIDEO", `[${provider}/${model}] free no-auth provider disabled by settings`);
      return errorResponse(HTTP_STATUS.FORBIDDEN, `Provider '${provider}' is disabled. Enable it in Settings > Providers.`);
    }
    if (credentials?.allRateLimited) {
      return unavailableResponse(
        Number(credentials.lastErrorCode) || HTTP_STATUS.SERVICE_UNAVAILABLE,
        `[${provider}/${model}] ${credentials.lastError || "Unavailable"}`,
        credentials.retryAfter,
        credentials.retryAfterHuman,
      );
    }
    return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${provider}`);
  }

  const usageEventId = `video:${randomUUID()}`;
  const { refreshed: refreshedCredentials, persist } = await refreshMediaCredentials(provider, credentials);
  const dispatch = credentialDispatchSnapshot(refreshedCredentials);

  const result = await handleVideoProxyCore({
    provider,
    action,
    rawBody: forwardBody,
    contentType: forwardContentType,
    idempotencyKey,
    credentials: refreshedCredentials,
    signal: request.signal,
    log,
    // A 401/403 from upstream refreshes through the app-owned callbacks; without
    // this binding the core refresh fails closed and the job is not retried.
    runtime: refreshRuntime,
    onCredentialsRefreshed: persist,
  });

  if (result.success) {
    await clearAccountError(credentials.connectionId, credentials, model, dispatch);
    log.info("VIDEO", `${provider.toUpperCase()} | ${action} accepted (connection ${credentials.connectionId})`);
    if (!result.job?.resourceId) return errorResponse(HTTP_STATUS.BAD_GATEWAY, "Video provider did not return a job identity");
    await createMediaJob({
      provider, model, connectionId: credentials.connectionId, resourceId: result.job.resourceId,
      apiKeyId: apiKeyAuth.apiKeyId, usageEventId, endpoint: `/v1/videos/${action}`,
      billingEpoch,
    });
    // The provider may bill this job even if nobody polls it again.
    await recordAcceptedJobUsage(apiKey, {
      billingEpoch, usageEventId, provider, model, connectionId: credentials.connectionId,
      endpoint: `/v1/videos/${action}`, modality: "video",
    });
    return withConnectionHeader(result.response, credentials.connectionId);
  }

  // Record the failure (dashboard shows lastError/errorCode → user sees re-auth is needed).
  // A caller disconnect says nothing about the account.
  if (!request.signal?.aborted && shouldMarkAccountUnavailable(result.status)) {
    await markAccountUnavailable(
      credentials.connectionId, result.status, sanitizeSecrets(result.error, refreshedCredentials), provider, model, null, {
        // The credential this attempt actually presented, so a durable-key
        // provider can mark exactly the generation that was rejected.
        usedCredential: refreshedCredentials.accessToken || refreshedCredentials.apiKey || null,
        ...dispatch
      }
    );
  }
  return result.response;
}

/**
 * GET /v1/videos/{request_id} — poll job status.
 * Durable ownership supplies the original provider, model and account. The
 * connection header disambiguates upstream IDs; it never grants ownership.
 * Completion always bills the creation epoch; imports invalidate old jobs.
 */
async function handleVideoGetHandler(request, requestId) {
  await captureRequestBillingEpoch(request);
  return runMediaEndpoint(request, {
    kind: "video",
    pinConnection: "job",
    rejectAborted: true,
    route: (admission, pinOptions) => pollVideoJob(request, requestId, admission, pinOptions),
  });
}

async function pollVideoJob(request, requestId, { apiKey, auth: apiKeyAuth }, pinOptions) {
  if (!requestId) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Missing video request id");

  const { preferredConnectionId } = pinOptions;
  if (!apiKeyAuth.apiKeyId || !preferredConnectionId) {
    return errorResponse(HTTP_STATUS.FORBIDDEN, "Video polling requires durable ownership and x-9router-connection-id");
  }
  const pinnedConnection = await getProviderConnectionById(preferredConnectionId);
  if (!pinnedConnection?.provider || !getVideoConfig(pinnedConnection.provider)) {
    return errorResponse(HTTP_STATUS.NOT_FOUND, "Video job not found");
  }
  const job = await getMediaJob({ provider: pinnedConnection.provider, connectionId: preferredConnectionId, resourceId: requestId }, apiKeyAuth.apiKeyId);
  if (!job) return errorResponse(HTTP_STATUS.NOT_FOUND, "Video job not found");
  const { provider, model: policyModel } = job;
  const scopedConnectionIds = await getApiKeyProviderConnectionIds(apiKeyAuth.apiKeyId);
  if (scopedConnectionIds.length > 0 && !scopedConnectionIds.includes(preferredConnectionId)) {
    return errorResponse(HTTP_STATUS.FORBIDDEN, "Requested connection is not available for this API key");
  }
  const policyError = await enforceApiKeyModelPolicy(request, `${provider}/${policyModel}`, apiKey, { limits: false });
  if (policyError) return policyError;
  // Retry the ledger before replaying durable terminal evidence. Never consume
  // evidence on failure or contact an upstream job that may already have expired.
  if (job.terminal) {
    await recordVideoJobUsage(job, apiKey);
    return terminalVideoResponse(job);
  }

  // Polls carry no model, and `model = null` resolves to the account-wide lock
  // key, so a poll failure would otherwise cool down the whole account for
  // chat and every other modality. Scope poll cooldowns to their own key, and
  // never substitute another account for a job that only exists on this one.
  const credentials = await getProviderCredentialsWithQuotaPreflight(provider, null, null, {
    ...pinOptions,
    apiKeyId: apiKeyAuth.apiKeyId,
    videoPoll: true,
  });
  if (!credentials || credentials.allRateLimited || credentials.providerDisabled) {
    if (credentials?.providerDisabled) {
      log.warn("VIDEO", `[${provider}/${policyModel}] free no-auth provider disabled by settings`);
      return errorResponse(HTTP_STATUS.FORBIDDEN, `Provider '${provider}' is disabled. Enable it in Settings > Providers.`);
    }
    if (credentials?.allRateLimited) {
      return unavailableResponse(
        Number(credentials.lastErrorCode) || HTTP_STATUS.SERVICE_UNAVAILABLE,
        `[${provider}/${policyModel}] ${credentials.lastError || "Unavailable"}`,
        credentials.retryAfter,
        credentials.retryAfterHuman,
      );
    }
    return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${provider}`);
  }

  const { refreshed: refreshedCredentials, persist } = await refreshMediaCredentials(provider, credentials);
  const dispatch = credentialDispatchSnapshot(refreshedCredentials);
  await assertVideoBillingEpoch(job.billingEpoch);

  const result = await handleVideoProxyCore({
    provider,
    requestId,
    credentials: refreshedCredentials,
    signal: request.signal,
    log,
    // Same app-owned refresh callbacks as creation: a poll that hits 401/403
    // refreshes through them instead of failing closed.
    runtime: refreshRuntime,
    onCredentialsRefreshed: persist,
  });

  if (result.success) {
    await clearAccountError(credentials.connectionId, credentials, null, { videoPoll: true, ...dispatch });
    if (result.job?.resourceId && result.job.resourceId !== job.resourceId) {
      return errorResponse(HTTP_STATUS.BAD_GATEWAY, "Video provider returned a different job identity");
    }
    const completed = result.job?.terminal ? await finishMediaJob(job, apiKeyAuth.apiKeyId, {
      ...result.job.terminal,
      tokens: nativeUsageFromValue(result.job.terminal.usageValue) || {},
      usageValue: undefined,
      response: {
        body: sanitizeSecrets(await result.response.clone().text(), refreshedCredentials),
        status: result.response.status,
        contentType: result.response.headers.get("content-type"),
      },
    }) : job;
    await recordVideoJobUsage(completed, apiKey);
    if (completed.terminal) return terminalVideoResponse(completed);
    return withConnectionHeader(result.response, credentials.connectionId);
  }

  if (!request.signal?.aborted && shouldMarkAccountUnavailable(result.status)) {
    await markAccountUnavailable(
      credentials.connectionId, result.status, sanitizeSecrets(result.error, refreshedCredentials), provider, null, null, {
        videoPoll: true,
        usedCredential: refreshedCredentials.accessToken || refreshedCredentials.apiKey || null,
        ...dispatch
      }
    );
  }
  return result.response;
}
export const handleVideoGeneration = withRequestCorrelation(handleVideoGenerationHandler);
export const handleVideoCreate = withRequestCorrelation(handleVideoCreateHandler);
export const handleVideoGet = withRequestCorrelation(handleVideoGetHandler);
