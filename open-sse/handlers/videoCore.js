import { createErrorResult, errorEnvelopeMessage } from "../utils/error.js";
import { HTTP_STATUS, MAX_PROVIDER_BODY_BYTES } from "../config/runtimeConfig.js";
import { readBounded } from "./codexSttAudio.js";
import { refreshTokenByProvider } from "../services/tokenRefresh.js";
import { proxyAwareFetch } from "../utils/proxyFetch.js";
import { resolveCredentialProxyOptions } from "../services/oauthCredentialManager.js";
import { PROVIDER_MEDIA } from "../providers/index.js";
import { MINIMAX_V1_JOB_PREFIX, prepareMinimaxVideoRequest, normalizeMinimaxVideoResponse, prepareMinimaxLegacyVideoRequest, normalizeMinimaxLegacyVideoResponse } from "./videoProviders/minimax.js";

// Upstream fetch deadline for video job submission/polling (the job itself is
// async upstream — this only bounds the HTTP round-trip, not video rendering).
import { isFunction, isNumber, isString } from "../utils/typeChecks.js";
const VIDEO_FETCH_TIMEOUT_MS = Number(process.env.VIDEO_FETCH_TIMEOUT_MS || 120000);

// POST /videos/* creates a billable upstream job. A network error after the
// request left the socket may still have created the job, so creation is NEVER
// auto-retried (the only re-send is the auth retry after a 401/403 refresh,
// which upstream rejects before job creation).
export const VIDEO_ACTIONS = new Set(["generations", "edits", "extensions"]);

export function getVideoConfig(provider) {
  return PROVIDER_MEDIA[provider]?.videoConfig || null;
}

/** Strip bearer tokens / obvious secrets from text destined for clients or logs. */
export function sanitizeSecrets(text, credentials = null) {
  if (!text) return text;
  let out = String(text).replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [redacted]");
  for (const key of ["accessToken", "refreshToken", "apiKey"]) {
    const secret = credentials?.[key];
    if (isString(secret) && secret.length >= 8) {
      out = out.split(secret).join("[redacted]");
    }
  }
  return out;
}

function buildUpstreamUrl(config, action, requestId) {
  const base = config.baseUrl.replace(/\/$/, "");
  return requestId ? `${base}/${encodeURIComponent(requestId)}` : `${base}/${action}`;
}

function modelFromRawBody(rawBody) {
  try { return JSON.parse(String(rawBody || "{}")).model; } catch { return null; }
}

function prepareRequest(config, options) {
  if (config.format === "minimax-v2") return prepareMinimaxVideoRequest(config, options);
  if (config.format === "minimax-multi") {
    if (options.requestId?.startsWith(MINIMAX_V1_JOB_PREFIX)) return prepareMinimaxLegacyVideoRequest(config, { ...options, requestId: options.requestId.slice(MINIMAX_V1_JOB_PREFIX.length) });
    return config.legacyModels?.includes(modelFromRawBody(options.rawBody)) ? prepareMinimaxLegacyVideoRequest(config, options) : prepareMinimaxVideoRequest(config, options);
  }
  if (config.format === "together") {
    if (options.requestId) return { method: "GET", url: `${config.queryUrl.replace(/\/$/, "")}/${encodeURIComponent(options.requestId)}`, body: undefined, contentType: null };
    if (options.action !== "generations") return { error: createErrorResult(HTTP_STATUS.BAD_REQUEST, "Together video generation supports the generations action only") };
    return { method: "POST", url: config.createUrl, body: options.rawBody, contentType: options.contentType };
  }
  const method = options.requestId ? "GET" : "POST";
  return { method, url: buildUpstreamUrl(config, options.action, options.requestId), body: method === "POST" ? options.rawBody : undefined, contentType: method === "POST" ? options.contentType : null };
}

function buildHeaders({ token, contentType, idempotencyKey }) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (contentType) headers["Content-Type"] = contentType;
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  return headers;
}

function combineSignals(signal, timeoutMs) {
  const timeoutSignal = isFunction(AbortSignal?.timeout) ? AbortSignal.timeout(timeoutMs) : null;
  if (signal && timeoutSignal && isFunction(AbortSignal.any)) {
    return AbortSignal.any([signal, timeoutSignal]);
  }
  return signal || timeoutSignal || undefined;
}

/**
 * Read a provider body under the shared complete-body cap. Resolves null when the body is over
 * the cap (the stream is cancelled), and "" when it cannot be read.
 */
async function readVideoBody(response, signal) {
  if (!response.body) return "";
  try {
    const bytes = await readBounded(response.body, MAX_PROVIDER_BODY_BYTES, signal, HTTP_STATUS.BAD_GATEWAY);
    return new TextDecoder().decode(bytes);
  } catch (error) {
    return error?.status === HTTP_STATUS.BAD_GATEWAY ? null : "";
  }
}

const OVERSIZED_BODY_MESSAGE = `video response body exceeded ${MAX_PROVIDER_BODY_BYTES} bytes`;

// Only response evidence is billable. Requested duration and prompt length are
// not measured output, and absent USD pricing must never become free usage.
function videoJobEvidence(responseBody, bodyText) {
  let value;
  let raw;
  try { value = JSON.parse(responseBody); raw = JSON.parse(bodyText); } catch { return null; }
  const resourceId = value?.request_id ?? value?.id;
  const status = String(value?.status || "").toLowerCase();
  const failed = Boolean(value?.error) || ["failed", "fail", "cancelled", "canceled", "expired"].includes(status);
  const succeeded = !failed && ["done", "completed", "succeeded", "success"].includes(status);
  const evidence = raw?.task || raw;
  const nativeUnits = {};
  if (succeeded) nativeUnits.videoJobs = 1;
  const seconds = value?.video?.duration ?? evidence?.video?.duration ?? evidence?.duration ?? evidence?.seconds;
  if (seconds !== undefined) {
    const numeric = isString(seconds) && /^\d+(?:\.\d+)?$/.test(seconds) ? Number(seconds) : seconds;
    if (isNumber(numeric) && Number.isFinite(numeric) && numeric >= 0) nativeUnits.videoSeconds = numeric;
  }
  const usageValue = evidence?.usage ? { usage: evidence.usage } : value;
  const costField = usageValue?.usage?.cost_usd != null ? "cost_usd" : "cost_in_usd";
  const reportedCost = usageValue?.usage?.[costField];
  const usagePath = raw?.task?.usage ? "task.usage" : "usage";
  const meta = usageValue?.usage ? { providerUsage: { path: usagePath, value: usageValue.usage } } : {};
  if (reportedCost != null) meta.providerCost = { path: `${usagePath}.${costField}`, value: reportedCost };
  const knownCost = isNumber(reportedCost) && Number.isFinite(reportedCost) && reportedCost >= 0;
  return {
    resourceId: isString(resourceId) && resourceId ? resourceId : null,
    terminal: failed ? { status: "failed" } : succeeded ? {
      status: "succeeded", usageValue, nativeUnits, meta,
      cost: knownCost ? reportedCost : null,
      costStatus: knownCost ? "known" : "unknown",
      costSource: knownCost ? "provider" : "unavailable",
    } : null,
  };
}

/**
 * Transparent proxy for async video jobs (xAI Grok Imagine shape).
 *
 * - Forwards the raw body byte-for-byte (JSON or multipart) — no reshaping.
 * - Passes upstream JSON (request_id, status, video.url, error) back verbatim.
 * - 401/403 with a refresh token: refresh ONCE, retry ONCE. No other retry.
 * - Upstream error text is sanitized before it reaches the client.
 *
 * Ported from decolua/9router#2593 (`open-sse/handlers/videoCore.js`).
 *
 * @param {object} options
 * @param {string} options.provider - Provider id (must have registry videoConfig)
 * @param {"generations"|"edits"|"extensions"|null} options.action - Creation action (POST)
 * @param {string|null} [options.requestId] - Poll target (GET /videos/{id})
 * @param {Buffer|string|null} [options.rawBody] - Exact body to forward
 * @param {string|null} [options.contentType] - Original Content-Type header
 * @param {string|null} [options.idempotencyKey] - Forwarded Idempotency-Key
 * @param {object} options.credentials - { accessToken?, apiKey?, refreshToken?, authType? }
 * @param {AbortSignal} [options.signal] - Client cancellation signal
 * @param {number} [options.timeoutMs]
 * @param {object} [options.log]
 * @param {function} [options.onCredentialsRefreshed]
 * @param {object} [options.runtime] Trusted in-process refresh callbacks, forwarded
 *   unchanged as `options.runtime` to `refreshTokenByProvider` (Antigravity lease
 *   exchange, Codex refresh claim, xAI token exchange). The owning app adapter supplies
 *   this binding directly in-process: it is never read from the request body, the
 *   credentials, the wire or the DB. Without it the 401/403 refresh fails closed, so no
 *   unfenced exchange runs.
 * @returns {Promise<{ success: boolean, response: Response, status?: number, error?: string }>}
 */
export async function handleVideoProxyCore({
  provider,
  action = null,
  requestId = null,
  rawBody = null,
  contentType = null,
  idempotencyKey = null,
  credentials,
  signal,
  timeoutMs = VIDEO_FETCH_TIMEOUT_MS,
  log,
  onCredentialsRefreshed,
  runtime = null
}) {
  const config = getVideoConfig(provider);
  if (!config) {
    // This is the async job API. A provider that only generates video
    // synchronously serves /v1/video/generations, so do not deny it video.
    return createErrorResult(HTTP_STATUS.BAD_REQUEST, `Provider '${provider}' does not support asynchronous video jobs on /v1/videos`);
  }
  if (!requestId && !VIDEO_ACTIONS.has(action)) {
    return createErrorResult(HTTP_STATUS.BAD_REQUEST, `Unknown video action: ${action}`);
  }

  const request = prepareRequest(config, { action, requestId, rawBody, contentType });
  if (request.error) return request.error;
  const { method, url } = request;
  const fetchSignal = combineSignals(signal, timeoutMs);
  const proxyOptions = resolveCredentialProxyOptions(credentials);

  const doFetch = (token) =>
  proxyAwareFetch(url, {
    method,
    headers: buildHeaders({ token, contentType: request.contentType, idempotencyKey: method === "POST" ? idempotencyKey : null }),
    body: request.body,
    signal: fetchSignal
  }, proxyOptions);

  // A caller abort (499) is not an upstream deadline (408) (9router #5864).
  const isAbortError = (error) => error?.name === "AbortError" || error?.name === "TimeoutError";
  const abortResult = (error) => createErrorResult(
    signal?.aborted ? 499 : HTTP_STATUS.REQUEST_TIMEOUT,
    sanitizeSecrets(`[${provider}] video ${method} aborted: ${error.message}`, credentials),
  );

  let upstream;
  try {
    upstream = await doFetch(credentials?.accessToken || credentials?.apiKey);
  } catch (error) {
    if (isAbortError(error)) return abortResult(error);
    // Never re-send a creation POST on network error — the job may already exist upstream.
    return createErrorResult(HTTP_STATUS.BAD_GATEWAY, sanitizeSecrets(`[${provider}] video upstream fetch failed: ${error.message}`, credentials));
  }

  // 401/403 → refresh once → retry once (OAuth accounts only; API keys can't refresh)
  if (
  (upstream.status === HTTP_STATUS.UNAUTHORIZED || upstream.status === HTTP_STATUS.FORBIDDEN) &&
  credentials?.refreshToken)
  {
    let refreshed = null;
    try {
      // The app-owned refresh callbacks reach core only through `options.runtime`;
      // a caller that supplies none keeps the previous fail-closed behaviour.
      refreshed = await refreshTokenByProvider(provider, credentials, log, proxyOptions, { runtime });
    } catch (error) {
      log?.warn?.("TOKEN", `${provider} | video refresh error: ${sanitizeSecrets(error.message, credentials)}`);
    }
    if (refreshed?.accessToken) {
      log?.info?.("TOKEN", `${provider.toUpperCase()} | refreshed for video ${method}`);
      Object.assign(credentials, refreshed);
      if (onCredentialsRefreshed) await onCredentialsRefreshed(refreshed);
      try {
        await upstream.body?.cancel?.();
      } catch {/* noop */}
      try {
        upstream = await doFetch(credentials.accessToken || credentials.apiKey);
      } catch (error) {
        if (isAbortError(error)) return abortResult(error);
        return createErrorResult(HTTP_STATUS.BAD_GATEWAY, sanitizeSecrets(`[${provider}] video retry after refresh failed: ${error.message}`, credentials));
      }
    } else {
      log?.warn?.("TOKEN", `${provider.toUpperCase()} | video refresh failed — account needs re-auth`);
    }
  }

  let bodyText = await readVideoBody(upstream, fetchSignal);

  if (!upstream.ok) {
    if (bodyText === null) return createErrorResult(upstream.status, `[${provider}] HTTP ${upstream.status}: ${OVERSIZED_BODY_MESSAGE}`);
    const message = sanitizeSecrets(bodyText || `HTTP ${upstream.status}`, credentials);
    return createErrorResult(upstream.status, `[${provider}] ${message.slice(0, 2000)}`);
  }
  if (bodyText === null) return createErrorResult(HTTP_STATUS.BAD_GATEWAY, `[${provider}] ${OVERSIZED_BODY_MESSAGE}`);
  if (config.format === "minimax-multi" && requestId?.startsWith(MINIMAX_V1_JOB_PREFIX) && config.legacyFileRetrieveUrl) {
    try {
      const legacyTask = JSON.parse(bodyText);
      const status = String(legacyTask?.status || legacyTask?.task?.status || "").toLowerCase();
      const fileId = legacyTask?.file_id || legacyTask?.task?.file_id;
      if (status === "success" && fileId) {
        const fileResponse = await proxyAwareFetch(`${config.legacyFileRetrieveUrl}?file_id=${encodeURIComponent(fileId)}`, { headers: buildHeaders({ token: credentials?.accessToken || credentials?.apiKey, contentType: null, idempotencyKey: null }), signal: fetchSignal }, proxyOptions);
        // An unreadable or over-cap file lookup keeps the task body without a download URL.
        const filePayload = fileResponse.ok ? JSON.parse(await readVideoBody(fileResponse, fetchSignal)) : null;
        if (filePayload?.file?.download_url) bodyText = JSON.stringify({ ...legacyTask, content: { url: filePayload.file.download_url } });
      }
    } catch {}
  }

  let responseBody = bodyText;
  if (config.format === "minimax-v2") {
    const normalized = normalizeMinimaxVideoResponse(bodyText, requestId);
    if (normalized.error) return normalized.error;
    responseBody = normalized.bodyText;
  } else if (config.format === "minimax-multi") {
    const legacy = requestId?.startsWith(MINIMAX_V1_JOB_PREFIX) || !requestId && config.legacyModels?.includes(modelFromRawBody(rawBody));
    const normalized = legacy ? normalizeMinimaxLegacyVideoResponse(bodyText, requestId?.slice(MINIMAX_V1_JOB_PREFIX.length)) : normalizeMinimaxVideoResponse(bodyText, requestId);
    if (normalized.error) return normalized.error;
    responseBody = normalized.bodyText;
  }
  const job = videoJobEvidence(responseBody, bodyText);
  // videoJobEvidence is null only for a body that is not JSON.
  if (!job) return createErrorResult(HTTP_STATUS.BAD_GATEWAY, `[${provider}] upstream returned invalid video JSON`);
  // A creation must hand back a job to poll. Poll answers, failed jobs included,
  // keep passing through.
  if (method === "POST" && (!job.resourceId || job.terminal?.status === "failed")) {
    const message = errorEnvelopeMessage(JSON.parse(responseBody)) || "upstream did not accept the video job";
    return createErrorResult(HTTP_STATUS.BAD_GATEWAY, sanitizeSecrets(`[${provider}] ${message}`, credentials));
  }
  return {
    success: true,
    job,
    response: new Response(responseBody, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "application/json",
        "Access-Control-Allow-Origin": "*"
      }
    })
  };
}