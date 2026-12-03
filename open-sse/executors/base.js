import { observeClaudeUsageHeaders } from "../services/usage/claude.js";
import { claudeRequestedBetas, isClaudeFastRequest, isClaudeRequestScopedError } from "../utils/claudeProtocol.js";
import { HTTP_STATUS, RETRY_CONFIG, DEFAULT_RETRY_CONFIG, resolveRetryEntry, matchSkipRule, resolveRequestRetryPolicy } from "../config/runtimeConfig.js";
import { shouldRefreshCredentials } from "../services/oauthCredentialManager.js";
import { evictResponseDispatcher } from "../utils/proxyFetch.js";
import { cancelDiscardedResponse, carriesCredential, createRequestSender, requestAbortError, resolveHeaderTimeout } from "./sendRequest.js";
import { dbg } from "../utils/debugLog.js";

import { ANTHROPIC_API_VERSION, OPENAI_COMPAT_BASE, ANTHROPIC_COMPAT_BASE } from "../providers/shared.js";
import { getOpenAICompatibleType } from "../services/provider.js";
import { findOffendingField, findRejected422Field, findRejectedMessageField, stripAssistantMessageFields } from "../config/providerFieldStrips.js";
import { parseRateLimitEvidence, readBoundedResponseText } from "../utils/error.js";
import { isRetryableThrownError } from "../utils/thrownErrorRetry.js";
import { settleProviderAttemptDispatch } from "../services/providerAttemptContext.js";
import { isQuotaDispatchUnavailable } from "../services/quota/dispatch.js";
import { ROLE, OPENAI_BLOCK } from "../translator/schema/index.js";
import { FORMATS } from "../translator/formats.js";
import { stringifyWellFormed } from "../utils/wellFormedJson.js";
import { openaiToOpenAIResponsesRequest } from "../translator/request/openai-responses.js";


// Format byte count to human-readable string for debug logs
import { isFunction, isNumber, isObject, isString } from "../../src/shared/utils/typeChecks.js";
function fmtBytes(n) {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / (1024 * 1024)).toFixed(2)}MB`;
}
function removeBetaFlag(headers, flag) {
  for (const key of ["anthropic-beta", "Anthropic-Beta"]) {
    if (!headers[key]) continue;
    const filtered = headers[key].
    split(",").
    map((s) => s.trim()).
    filter(Boolean).
    filter((f) => f !== flag).
    join(",");
    if (filtered) headers[key] = filtered;else
    delete headers[key];
  }
}

/** Collapse case variants before fetch combines duplicate Anthropic headers. */
export function normalizeAnthropicHeaders(headers) {
  for (const name of ["anthropic-version", "anthropic-beta"]) {
    const keys = Object.keys(headers).filter((key) => key.toLowerCase() === name);
    if (!keys.length) continue;
    const values = [...new Set(keys.flatMap((key) => String(headers[key] ?? "").split(",")).map((value) => value.trim()).filter(Boolean))];
    // Keep the first spelling: callers and tests read the canonical key as set.
    const [kept, ...duplicates] = keys;
    for (const key of duplicates) delete headers[key];
    if (values.length) headers[kept] = name === "anthropic-version" ? values[0] : values.join(",");
    else delete headers[kept];
  }
}

/**
 * Read an OPTIONAL cloned error body used to match a provider-side hint.
 *
 * The probe is advisory: a body that cannot be read (stream error, disturbed
 * body, oversized payload) must never replace the upstream HTTP response with a
 * transport error. A read failure is therefore a NON-MATCH (empty text) and the
 * caller keeps the original response together with its status. A caller abort
 * during the probe still propagates: the request is cancelled, never silently
 * downgraded into a successful-looking response.
 *
 * The source is cloned before reading, so the original body stays intact for the
 * caller and the translator.
 */
async function readOptionalProbeText(source, { signal = null, maxBytes = 64 * 1024, timeoutMs = 2_000 } = {}) {
  if (!source || !isFunction(source.clone)) return "";
  try {
    return await readBoundedResponseText(source.clone(), { signal, maxBytes, timeoutMs });
  } catch (probeError) {
    if (probeError?.name === "AbortError" || signal?.aborted) throw probeError;
    // Unreadable body → no match. The caller keeps the original HTTP response.
    return "";
  }
}


/** Abort-aware retry delay with deterministic listener/timer cleanup. */
export function waitForRetryDelay(delayMs, signal = null) {
  if (signal?.aborted) return Promise.reject(requestAbortError(signal.reason));
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", onAbort);
      callback(value);
    };
    const onAbort = () => finish(reject, requestAbortError(signal?.reason));
    const timer = setTimeout(() => finish(resolve), Math.max(0, delayMs));
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}

/**
 * Race a caller wait against `signal` without cancelling the underlying
 * operation (so an already-started refresh can finish and persist safely).
 * Removes the abort listener synchronously before settling and absorbs late
 * rejections from detached operations.
 */
export function raceCallerAbort(pending, signal = null) {
  if (!signal) return pending;
  const operation = Promise.resolve(pending);
  if (signal.aborted) {
    operation.catch(() => {});
    return Promise.reject(requestAbortError(signal.reason));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener?.("abort", onAbort);
      callback(value);
    };
    const onAbort = () => finish(reject, requestAbortError(signal.reason));
    signal.addEventListener?.("abort", onAbort, { once: true });
    operation.then(
      (value) => {
        if (signal.aborted) finish(reject, requestAbortError(signal.reason));
        else finish(resolve, value);
      },
      (error) => finish(reject, error)
    );
  });
}

/**
 * Typed deadline reasons a caller can compose into its own signal.
 *
 * `AbortSignal.timeout()` aborts with a `TimeoutError`, and a body deadline
 * arrives as a `BodyTimeoutError` (undici's `UND_ERR_BODY_TIMEOUT`). Both are
 * deadlines, not generic aborts, so the executor boundary keeps their identity
 * instead of collapsing them into a caller abort.
 */
export function isTypedDeadlineReason(reason) {
  const name = reason?.name;
  return name === "TimeoutError" || name === "BodyTimeoutError";
}

/**
 * The executor boundary for a caller abort.
 *
 * A typed deadline keeps its own reason (name and code) so the caller can tell
 * a deadline from a plain abort. Every other reason is normalized to the
 * generic caller abort, which also redacts an arbitrary reason message: a
 * secret carried by the reason never reaches the error surface.
 */
export function callerAbortBoundaryError(reason) {
  if (isTypedDeadlineReason(reason)) return reason;
  return requestAbortError(reason);
}

/**
 * BaseExecutor - Base class for provider executors
 */
export class BaseExecutor {
  /**
   * Consume bridge-only error metadata at final OpenAI serialization, including
   * custom execute() paths. Keep failure text on a wire-only copy so internal
   * bodies, retries, and native Claude block flags remain unchanged.
   */
  prepareOpenAIToolMessagesForWire(body) {
    if (!Array.isArray(body?.messages) || !body.messages.some((message) =>
      message?.role === ROLE.TOOL && Object.hasOwn(message, "is_error"))) return body;
    return {
      ...body,
      messages: body.messages.map((message) => {
        if (message?.role !== ROLE.TOOL || !Object.hasOwn(message, "is_error")) return message;
        const { is_error, ...wireMessage } = message;
        if (is_error === true) {
          wireMessage.content = Array.isArray(message.content)
            ? [{ type: OPENAI_BLOCK.TEXT, text: "[Tool error]" }, ...message.content]
            : `[Tool error]\n${message.content ?? ""}`;
        }
        return wireMessage;
      })
    };
  }

  /**
   * Clamp token-limit fields to the resolved published/operator maxOutput.
   * Runs centrally in execute() after transformRequest, covering every
   * executor: OpenAI-style (max_tokens/max_completion_tokens), Responses
   * (max_output_tokens), Claude (max_tokens), and Gemini-envelope bodies
   * (generationConfig.maxOutputTokens, incl. Antigravity's request wrapper).
   * Executors building non-JSON/binary bodies clamp in their own transform.
   * No-op without a known ceiling; never invents absent fields.
   */
  clampCustomMaxOutput(body, requestContext, fields = ["max_tokens", "max_completion_tokens", "max_output_tokens"]) {
    const customMax = requestContext?.modelCapabilities?.maxOutput;
    if (!body || !isObject(body) || !(Number.isFinite(customMax) && customMax > 0)) return body;
    for (const field of fields) {
      if (isNumber(body[field]) && body[field] > customMax) {
        body[field] = customMax;
      }
    }
    for (const holder of [body, body.request]) {
      const gc = holder?.generationConfig;
      if (gc && isNumber(gc.maxOutputTokens) && gc.maxOutputTokens > customMax) {
        gc.maxOutputTokens = customMax;
      }
    }
    return body;
  }

  /**
   * Reserve the output actually requested/sent, not a published maximum.
   * Explicit body values are clamped to maxOutput. With no body value, an
   * operator maxOutput retains its explicit reservation semantics; otherwise
   * use the executor's sent default or the documented defaultOutput. A ceiling
   * alone supplies no default reservation. customKeys distinguishes operator
   * declarations from inherited catalog fields.
   *
   * Mirrors the clamp's field list, including both Gemini-envelope shapes.
   */
  resolveEffectiveOutputReservation(body, requestContext) {
    const caps = requestContext?.modelCapabilities;
    const maxOutput = caps?.maxOutput;
    const cap = Number.isFinite(maxOutput) && maxOutput > 0 ? maxOutput : 0;
    const operatorCap = cap > 0 && (!(caps?.customKeys instanceof Set) || caps.customKeys.has("maxOutput"));
    const configuredDefault = this.config?.requestDefaults?.maxTokens;
    const defaultOutput = Number.isFinite(configuredDefault) && configuredDefault > 0 ? configuredDefault : caps?.defaultOutput;
    const fallback = operatorCap ? cap : Number.isFinite(defaultOutput) && defaultOutput > 0
      ? cap > 0 ? Math.min(defaultOutput, cap) : defaultOutput : 0;
    if (!body || !isObject(body)) return fallback;
    const candidates = [
    body.max_tokens,
    body.max_completion_tokens,
    body.max_output_tokens,
    body?.generationConfig?.maxOutputTokens,
    body?.request?.generationConfig?.maxOutputTokens];

    for (const value of candidates) {
      if (Number.isFinite(value) && value > 0) return cap > 0 ? Math.min(value, cap) : value;
    }
    return fallback;
  }

  constructor(provider, config) {
    this.provider = provider;
    this.config = config;
    this.noAuth = config?.noAuth || false;
  }

  getProvider() {
    return this.provider;
  }

  getBaseUrls() {
    return this.config.baseUrls || (this.config.baseUrl ? [this.config.baseUrl] : []);
  }

  getFallbackCount() {
    return this.getBaseUrls().length || 1;
  }

  buildUrl(model, stream, urlIndex = 0, credentials = null) {
    if (this.provider?.startsWith?.("openai-compatible-")) {
      const baseUrl = credentials?.providerSpecificData?.baseUrl || OPENAI_COMPAT_BASE;
      const normalized = baseUrl.replace(/\/$/, "");
      // The stored apiType is authoritative: a node created as "…-responses-…"
      // and later edited to Chat Completions must follow the edit. A bare
      // substring check on the provider id ignores that and keeps dispatching
      // to /responses. getOpenAICompatibleType applies the same precedence the
      // rest of the runtime uses (stored apiType, then the id heuristic).
      const path = getOpenAICompatibleType(this.provider, credentials) === "responses" ? "/responses" : "/chat/completions";
      return `${normalized}${path}`;
    }
    if (this.provider?.startsWith?.("anthropic-compatible-")) {
      const baseUrl = credentials?.providerSpecificData?.baseUrl || ANTHROPIC_COMPAT_BASE;
      const normalized = baseUrl.replace(/\/$/, "");
      return `${normalized}/messages`;
    }
    const baseUrls = this.getBaseUrls();
    return baseUrls[urlIndex] || baseUrls[0] || this.config.baseUrl;
  }

  buildHeaders(credentials, stream = true) {
    const headers = {
      "Content-Type": "application/json",
      ...this.config.headers
    };

    if (this.provider?.startsWith?.("anthropic-compatible-")) {
      // Anthropic-compatible providers use x-api-key header
      if (credentials.apiKey) {
        headers["x-api-key"] = credentials.apiKey;
      } else if (credentials.accessToken) {
        headers["Authorization"] = `Bearer ${credentials.accessToken}`;
      }
      if (!Object.keys(headers).some((key) => key.toLowerCase() === "anthropic-version")) {
        headers["anthropic-version"] = ANTHROPIC_API_VERSION;
      }
    } else {
      // Standard Bearer token auth for other providers
      if (credentials.accessToken) {
        headers["Authorization"] = `Bearer ${credentials.accessToken}`;
      } else if (credentials.apiKey) {
        headers["Authorization"] = `Bearer ${credentials.apiKey}`;
      }
    }

    if (stream) {
      headers["Accept"] = "text/event-stream";
    }

    normalizeAnthropicHeaders(headers);
    return headers;
  }

  /**
   * Override for provider-specific transformations. `targetUrl` is the resolved
   * URL for this dispatch attempt, keeping surface-specific shaping request-local.
   */
  transformRequest(model, body, stream, credentials, requestContext = null, targetUrl = null) {
    return body;
  }

  shouldRetry(status, urlIndex) {
    return status === HTTP_STATUS.RATE_LIMITED && urlIndex + 1 < this.getFallbackCount();
  }

  shouldFallbackResponse(response, url, errorText) {
    return false;
  }

  // Override in subclass for provider-specific refresh
  async refreshCredentials(credentials, log, proxyOptions = null) {
    return null;
  }

  needsRefresh(credentials) {
    return shouldRefreshCredentials(this.provider, credentials);
  }

  parseError(response, bodyText) {
    return { status: response.status, message: bodyText || `HTTP ${response.status}` };
  }

  async execute({ model, body, stream, credentials, signal, log, proxyOptions = null, requestContext = null, attemptStartedAt = null, onProviderAttempt = null, requestPolicy = null, directFetch = null, accountFailoverAvailable = false }) {
    // A pre-aborted caller never dispatches. The reason keeps its identity when
    // it is a typed deadline, so a caller that already timed out sees that
    // deadline instead of a generic abort.
    if (signal?.aborted) throw callerAbortBoundaryError(signal.reason);
    // Callers (direct execute() calls, tests) may omit requestContext entirely.
    // Allocate a fresh per-call object so executor request-scoped metadata
    // (Grok session/req/turn ids, etc.) is always threaded, never dropped.
    requestContext ??= {};
    const fallbackCount = this.getFallbackCount(credentials);
    let lastError = null;
    let lastStatus = 0;
    const retryAttemptsByUrl = {};
    const dispatchesByUrl = {};
    // Keep explicit 400 downgrades across rebuilt attempts in this execution.
    const strippedFields = new Set();
    const strippedMessageFields = new Set();
    // Merge default retry config with provider-specific config (base ceiling per status).
    // NOTE: never mutate this.config — executors are cached singletons shared across
    // concurrent requests. All per-request policy lives in local vars derived from requestPolicy.
    const baseRetry = { ...DEFAULT_RETRY_CONFIG, ...this.config.retry };
    // Provider skip-error rules + transport retry policy (9router #2588).
    // requestPolicy == null → nulls everywhere → identical pre-port behavior.
    const policy = resolveRequestRetryPolicy(this.provider, requestPolicy);
    const maxTransportAttempts = policy.maxTransportAttempts;
    const skipRules = policy.skipRules;
    const hasContainsRule = policy.hasContainsRule;
    // Header/connect timeout: per-request policy override → provider config → global default.
    const headerTimeoutMs = resolveHeaderTimeout(this.config, policy);

    const sender = createRequestSender({
      attemptStartedAt,
      onProviderAttempt,
      headerTimeoutMs,
      // Decided per send below: only a request that carries a credential is guarded.
      credentialed: false,
      deferHeaders: true
    });

    // Count actual sends separately from status retries: every recovery spends
    // the per-URL ceiling, without changing status-specific retry allowances.
    const transportBudgetLeft = (urlIndex) => {
      return maxTransportAttempts == null || (dispatchesByUrl[urlIndex] ?? 0) < maxTransportAttempts;
    };

    const chargeDispatch = (urlIndex) => {
      dispatchesByUrl[urlIndex] = (dispatchesByUrl[urlIndex] ?? 0) + 1;
    };

    // Resolve how many in-place retries a failure gets, honoring skip-rules and the
    // transport-attempt ceiling (see the attempts table in runtimeConfig.js).
    const resolveAttempts = ({ statusKey, errorKind, text }) => {
      const base = resolveRetryEntry(baseRetry[statusKey]);
      const rule = skipRules ?
      matchSkipRule(this.provider, { status: statusKey, errorKind, text }, skipRules) :
      null;
      const cap = maxTransportAttempts != null ? Math.max(0, maxTransportAttempts - 1) : null;

      if (rule?.action === "skip") return { attempts: 0, delayMs: base.delayMs };
      if (rule?.action === "retry") {
        return { attempts: cap != null ? cap : base.attempts, delayMs: base.delayMs };
      }
      // No explicit rule: connect_timeout gets 0 in-place retries; the account
      // layer fails over instead of re-hitting a stalled upstream.
      if (errorKind === "connect_timeout") return { attempts: 0, delayMs: base.delayMs };
      const attempts = cap != null ? Math.min(base.attempts, cap) : base.attempts;
      return { attempts, delayMs: base.delayMs };
    };

    // A matched skip-rule means: abandon this account entirely — do NOT cycle the
    // remaining transport fallback URLs on the same account (which would keep hitting
    // a stalled/at-capacity upstream). The account-selection layer picks the next
    // account/model. Returns the matched rule ({action:"skip", ...}) or null.
    const matchedSkip = ({ statusKey, errorKind, text }) => {
      if (!skipRules) return null;
      const rule = matchSkipRule(this.provider, { status: statusKey, errorKind, text }, skipRules);
      return rule?.action === "skip" ? rule : null;
    };

    // Schedule retry via resolveAttempts. Returns true when caller should `urlIndex--; continue`
    // response (optional) lets a subclass hook compute a dynamic delay (e.g. antigravity Retry-After).
    const tryRetry = async (urlIndex, statusKey, reason, response = null, errorKind = null, text = null) => {
      // The caller has another account ready, so a 503 goes back to it unretried.
      if (accountFailoverAvailable && response?.status === HTTP_STATUS.SERVICE_UNAVAILABLE) return false;
      const { attempts, delayMs } = resolveAttempts({ statusKey, errorKind, text });
      if (attempts <= 0 || retryAttemptsByUrl[urlIndex] >= attempts || !transportBudgetLeft(urlIndex)) return false;
      const matchedRule = skipRules ?
      matchSkipRule(this.provider, { status: statusKey, errorKind, text }, skipRules) :
      null;
      // Hook: subclass may derive delay from the response (headers/body). null → skip retry, use fallback.
      let waitMs = delayMs;
      if (response && this.computeRetryDelay) {
        let dynamic;
        try {
          dynamic = await this.computeRetryDelay(response, retryAttemptsByUrl[urlIndex] + 1, delayMs, {
            signal,
            maxBytes: 64 * 1024,
            timeoutMs: 2_000
          });
        } catch (error) {
          await settleProviderAttemptDispatch(response, { success: false, reason: "upstream_error" });
          cancelDiscardedResponse(response);
          throw error;
        }
        // Upstream #2588 removed the hardcoded antigravity 503-capacity veto so an
        // explicit user retry-rule wins. Dev keeps that veto inside computeRetryDelay
        // (antigravity.js untouched), so base converts ONLY that exact veto to the
        // base delay when a matching explicit retry-rule exists. Every other veto
        // (Retry-After too long, non-transient, etc.) still stands.
        const isAntigravityCapacityVeto = this.provider === "antigravity" &&
        Number(statusKey) === 503 && isString(
          text) && text.toLowerCase().includes("capacity");
        if (dynamic === false && !(isAntigravityCapacityVeto && matchedRule?.action === "retry")) {
          return false; // hook vetoes retry (e.g. Retry-After too long)
        }
        if (dynamic != null && dynamic !== false) waitMs = dynamic;
      }
      // Hooks own their hint decisions; an explicit operator retry also wins.
      // Only inspect an eligible generic 429, and keep the original response intact.
      if (response && Number(statusKey) === HTTP_STATUS.RATE_LIMITED &&
          !this.computeRetryDelay && matchedRule?.action !== "retry") {
        const now = Date.now();
        let evidence = parseRateLimitEvidence({ status: 429, headers: response.headers, provider: this.provider, now });
        if (evidence?.source !== "retry_after") {
          const bodyText = await readOptionalProbeText(response, { signal });
          evidence = parseRateLimitEvidence({ status: 429, bodyText, provider: this.provider, now });
        }
        const remaining = Math.min(attempts - retryAttemptsByUrl[urlIndex],
          maxTransportAttempts == null ? Infinity : maxTransportAttempts - dispatchesByUrl[urlIndex]);
        if (["retry_after", "structured_body"].includes(evidence?.source) &&
            evidence.resetAtMs - now > remaining * delayMs) return false;
      }
      retryAttemptsByUrl[urlIndex]++;
      log?.debug?.("RETRY", `${reason} retry ${retryAttemptsByUrl[urlIndex]}/${attempts} after ${waitMs / 1000}s`);
      await settleProviderAttemptDispatch(response, { success: false, reason: "fallback" });
      cancelDiscardedResponse(response);
      await waitForRetryDelay(waitMs, signal);
      return true;
    };

    for (let urlIndex = 0; urlIndex < fallbackCount; urlIndex++) {
      if (signal?.aborted) throw callerAbortBoundaryError(signal.reason);
      // Request context carries internal, request-scoped routing metadata without
      // placing private markers on provider credentials or outbound JSON bodies.
      // Fork contract: buildHeaders(credentials, stream, requestContext, model).
      // The third slot deliberately differs from upstream's URL slot so executor
      // adaptations can consume request-scoped state without retaining it.
      // Extra arguments are backward-compatible with executors that do not use them.
      let url = this.buildUrl(model, stream, urlIndex, credentials, requestContext);
      const transformedBody = this.clampCustomMaxOutput(
        this.transformRequest(model, body, stream, credentials, requestContext, url),
        requestContext
      );
      let headers = this.buildHeaders(credentials, stream, requestContext, model, body, transformedBody);
      // 9router #656: some OpenAI-compatible gateways reject SDK metadata.
      // Inspect the path, not query text; Anthropic's SDK identity stays intact.
      if (this.provider?.startsWith("openai-compatible-") ||
          /\/v1\/(?:chat\/completions|responses)\/?$/.test(new URL(url).pathname)) {
        headers = headers instanceof Headers ? new Headers(headers) : { ...headers };
        const entries = headers instanceof Headers ? [...headers] : Object.entries(headers);
        for (const [key, value] of entries) {
          if (key.toLowerCase().startsWith("x-stainless-")) {
            if (headers instanceof Headers) headers.delete(key);
            else delete headers[key];
          } else if (key.toLowerCase() === "user-agent" &&
              /openai/i.test(value) && /node|axios|undici/i.test(value)) {
            const userAgent = "Mozilla/5.0 (compatible; OpenAI Compatible)";
            if (headers instanceof Headers) headers.set(key, userAgent);
            else headers[key] = userAgent;
          }
        }
      }
      const claudeOAuth = this.provider === "claude" && !credentials?.apiKey && Boolean(credentials?.accessToken);
      const claudeFast = claudeOAuth && isClaudeFastRequest(transformedBody, claudeRequestedBetas(body, requestContext.clientHeaders));
      // Relay correlation is server-owned. Never trust the client's x-request-id;
      // preserve an executor-supplied upstream ID when one is intentional.
      if (proxyOptions?.vercelRelayUrl && requestContext?.requestId &&
      new Headers(headers).get("x-request-id") == null) {
        if (headers instanceof Headers) headers.set("x-request-id", requestContext.requestId);else
        headers["x-request-id"] = requestContext.requestId;
      }
      if (transformedBody?.thinking?.display === "summarized") {
        removeBetaFlag(headers, "redact-thinking-2026-02-12");
      }

      if (!retryAttemptsByUrl[urlIndex]) retryAttemptsByUrl[urlIndex] = 0;

      try {
        // Native executors may advertise OpenAI input without using its wire API.
        // Require a selected wire format or the resolved Chat Completions endpoint;
        // provider defaults (including unknown-provider fallbacks) are not evidence.
        const wireFormat = credentials?.runtimeTransport?.format?.replace(/-(apikey|oauth)$/, "") ||
          (/\/chat\/completions\/?$/.test(new URL(url).pathname) ? FORMATS.OPENAI : null);
        const openAIChatWire = wireFormat === FORMATS.OPENAI;
        let requestBody = openAIChatWire ? this.prepareOpenAIToolMessagesForWire(transformedBody) : transformedBody;
        if (strippedFields.size && requestBody && isObject(requestBody) && !Array.isArray(requestBody)) {
          requestBody = { ...requestBody };
          for (const field of strippedFields) delete requestBody[field];
        }
        if (strippedMessageFields.size && Array.isArray(requestBody?.messages)) {
          requestBody = stripAssistantMessageFields(requestBody, strippedMessageFields);
        }
        const claudeWire = wireFormat === FORMATS.CLAUDE || /\/messages\/?$/.test(new URL(url).pathname);
        const serialize = claudeWire ? stringifyWellFormed : JSON.stringify;
        let bodyStr = serialize(requestBody);
        const fetchT0 = Date.now();
        dbg("FETCH", `${this.provider.toUpperCase()} → ${url} | model=${model} | body=${fmtBytes(bodyStr.length)} | connectTimeout=${headerTimeoutMs}ms`);
        const boundTransport = this.boundRequestTransport?.(url, proxyOptions, credentials);
        const send = async (serializedBody) => {
          chargeDispatch(urlIndex);
          const response = await sender.sendRequest(url, {
            method: "POST", headers, body: serializedBody, signal,
            // Credentials never follow a redirect unless the registry entry says why it must.
            ...(!this.config?.quirks?.allowRedirects && carriesCredential(url, headers, credentials) ? { redirect: "error" } : null),
            ...(directFetch ? { directFetch } : null)
          }, proxyOptions, boundTransport ? { transport: boundTransport } : undefined);
          if (claudeOAuth) observeClaudeUsageHeaders(credentials.accessToken, response.headers);
          return response;
        };
        let response = await send(bodyStr);
        let responseFormat;
        // Only the official Chat endpoint can negotiate its token field or
        // fall back to Responses. Each replay uses the ordinary dispatch budget.
        if (this.provider === "openai" && openAIChatWire && Array.isArray(requestBody?.messages) &&
            /\/chat\/completions\/?$/.test(new URL(url).pathname)) {
          const replay = async () => {
            await settleProviderAttemptDispatch(response, { success: false, reason: "fallback" });
            cancelDiscardedResponse(response);
            response = await send(serialize(requestBody));
          };
          const errorPayload = async () => {
            try { return JSON.parse(await readOptionalProbeText(response, { signal })); }
            catch (error) { if (signal?.aborted) throw error; return null; }
          };
          if (response.status === 400 && requestBody.max_tokens !== undefined && transportBudgetLeft(urlIndex)) {
            const err = (await errorPayload())?.error;
            const message = String(err?.message || "").toLowerCase();
            if ((["unsupported_parameter", "unknown_parameter"].includes(err?.code) && err?.param === "max_tokens") ||
                (message.includes("max_tokens") && (message.includes("unknown parameter") || message.includes("max_completion_tokens")))) {
              requestBody = { ...requestBody, max_completion_tokens: requestBody.max_completion_tokens ?? requestBody.max_tokens };
              delete requestBody.max_tokens;
              await replay();
            }
          }
          if ((response.status === 400 || response.status === 404) && transportBudgetLeft(urlIndex)) {
            const message = String((await errorPayload())?.error?.message || "").toLowerCase();
            if (message.includes("/chat/completions") &&
                (message.includes("not a chat model") || (message.includes("/v1/responses") && message.includes("instead")))) {
              requestBody = openaiToOpenAIResponsesRequest(model, requestBody, stream, credentials);
              url = url.replace(/\/chat\/completions\/?(?=\?|$)/i, "/responses");
              responseFormat = FORMATS.OPENAI_RESPONSES;
              await replay();
            }
          }
        }
        for (let round = 0; !claudeFast && [400, 422].includes(response.status) && round < 4 && this.config?.quirks?.allowFieldStripping !== false && transportBudgetLeft(urlIndex); round++) {
          // OPTIONAL probe: an unreadable body is a non-match, never a transport
          // error that would discard the upstream 400.
          const errorText = await readOptionalProbeText(response, { signal });
          const field = response.status === 422 && requestBody && isObject(requestBody) && !Array.isArray(requestBody) ?
            findRejected422Field(errorText, requestBody) : response.status === 400 ? findOffendingField(errorText) : null;
          if (
          field &&
          // Azure and OpenAI negotiate token-limit spellings. Dropping a
          // limit here would silently remove the caller's output cap.
          !(["azure", "openai"].includes(this.provider) && (field === "max_tokens" || field === "max_completion_tokens" || field === "max_output_tokens")) &&
          requestBody && isObject(
            requestBody) &&
          !Array.isArray(requestBody) &&
          Object.prototype.hasOwnProperty.call(requestBody, field))
          {
            requestBody = { ...requestBody };
            delete requestBody[field];
            strippedFields.add(field);
            bodyStr = serialize(requestBody);
            log?.debug?.("RETRY", `Provider rejected field ${field}; stripping and retrying`);
          } else {
            const messageField = findRejectedMessageField(response.status, errorText, requestBody);
            if (!messageField) break;
            requestBody = stripAssistantMessageFields(requestBody, [messageField]);
            strippedMessageFields.add(messageField);
            bodyStr = serialize(requestBody);
            log?.debug?.("RETRY", `Provider rejected message field ${messageField}; stripping and retrying`);
          }
          await settleProviderAttemptDispatch(response, { success: false, reason: "fallback" });
          cancelDiscardedResponse(response);
          response = await send(bodyStr);
        }
        if ((this.provider === "antigravity" || this.provider === "agy") && (response.status === 401 || response.status === 403)) {
          evictResponseDispatcher(response);
        }
        response = sender.finishHeaders(response, proxyOptions);
        const ct = response.headers?.get?.("content-type") || "";
        const cl = response.headers?.get?.("content-length") || "?";
        dbg("FETCH", `${this.provider.toUpperCase()} ← ${response.status} | ttft=${Date.now() - fetchT0}ms | ct=${ct} | cl=${cl}`);

        // Read the error body ONLY when a contains-rule for this provider could fire
        // (and the status is an error). Clone + bounded read so a provider-controlled
        // body cannot hang the request or grow memory; the original body stays intact
        // for the caller/translator. Unreadable/oversized → no contains match.
        // readOptionalProbeText owns that contract: a failed read is a non-match
        // (never a transport error that would discard the upstream response), while
        // a caller abort during the probe still cancels the request.
        let errorText = null;
        if ((hasContainsRule && response.status >= 400) || (claudeOAuth && !claudeFast && response.status === 429) ||
          ((this.provider === "kiro" || this.provider === "amazon-q") && url.includes(".kiro.dev") && response.status === 400)) {
          errorText = await readOptionalProbeText(response, { signal });
        }

        if (claudeOAuth && !response.ok && (claudeFast || response.status === 429)) {
          let message = errorText ?? "";
          if (errorText) {
            try {
              const parsed = JSON.parse(errorText);
              if (isString(parsed?.error?.message)) message = parsed.error.message;
            } catch {
              // Some upstream refusals have a plain-text body.
            }
          }
          const claudeRequestScoped = isClaudeRequestScopedError(response.status, response.headers, message, claudeFast);
          if (claudeRequestScoped || claudeFast) {
            return { response, url, headers, transformedBody: requestBody,
              attemptStartedAt: sender.attemptStartedAt, terminalProvenance: "upstream",
              claudeRequestScoped };
          }
        }

        // AgentRouter's burst-sensitive WAF can clear after a short cooldown.
        // Respect explicit skip rules and the per-URL transport budget.
        if (this.provider === "agentrouter" && response.status === HTTP_STATUS.BAD_REQUEST &&
            retryAttemptsByUrl[urlIndex] < 2 && transportBudgetLeft(urlIndex)) {
          const wafText = errorText ?? await readOptionalProbeText(response, { signal });
          if (/content[_-]blocked/i.test(wafText) &&
              !matchedSkip({ statusKey: response.status, errorKind: `http_${response.status}`, text: wafText })) {
            const attempt = ++retryAttemptsByUrl[urlIndex];
            const baseDelay = 1500 * 2 ** (attempt - 1);
            await settleProviderAttemptDispatch(response, { success: false, reason: "fallback" });
            cancelDiscardedResponse(response);
            await waitForRetryDelay(baseDelay * (0.5 + Math.random() * 0.5), signal);
            urlIndex--;
            continue;
          }
        }

        // Antigravity 504s move to the account layer without replaying this URL.
        const antigravityGatewayTimeout = this.provider === "antigravity" && response.status === HTTP_STATUS.GATEWAY_TIMEOUT;
        if (!antigravityGatewayTimeout && await tryRetry(urlIndex, response.status, `status ${response.status}`, response, `http_${response.status}`, errorText)) {urlIndex--;continue;}

        // A skip-rule matched this HTTP failure → abandon this account now; do NOT
        // fall through to shouldRetry()/other base URLs on the same account. The
        // response is returned to the caller unchanged. Reachability note: this
        // fires only when a caller passes `requestPolicy.skipRules` into execute().
        // The account layer (chatCore/chat.js, outside this port's named files)
        // re-matches via matchSkipRule/findMatchingSkipRule to read `sweep` and
        // decide whether to re-try the whole pool.
        if (matchedSkip({ statusKey: response.status, errorKind: `http_${response.status}`, text: errorText })) {
          return {
            response,
            url,
            headers,
            transformedBody: requestBody,
            responseFormat,
            attemptStartedAt: sender.attemptStartedAt,
            terminalProvenance: "upstream"
          };
        }

        if (!antigravityGatewayTimeout && urlIndex + 1 < fallbackCount &&
          (this.shouldRetry(response.status, urlIndex) || this.shouldFallbackResponse(response, url, errorText))) {
          log?.debug?.("RETRY", `${response.status} on ${url}, trying fallback ${urlIndex + 1}`);
          lastStatus = response.status;
          await settleProviderAttemptDispatch(response, { success: false, reason: "fallback" });
          cancelDiscardedResponse(response);
          continue;
        }

        return {
          response,
          url,
          headers,
          transformedBody: requestBody,
          responseFormat,
          attemptStartedAt: sender.attemptStartedAt,
          terminalProvenance: "upstream",
          ...(claudeFast ? { claudeFast: true } : null)
        };
      } catch (error) {
        sender.clearHeaderTimer();
        if (isQuotaDispatchUnavailable(error) || this.isTerminalRequestError?.(error)) throw error;
        const timeoutReason = sender.timeoutReason;
        const isConnectTimeout = Boolean(timeoutReason);
        if (isConnectTimeout) error = timeoutReason;
        lastError = error;
        // Classify: our header-timeout vs a caller-initiated abort vs a generic network error.
        const errorKind = isConnectTimeout ? "connect_timeout" : "network";
        dbg("FETCH", `${this.provider.toUpperCase()} ✖ ${error?.name}: ${error?.message}${isConnectTimeout ? " (connect timeout)" : ""}`);
        // A caller-initiated abort (signal aborted but NOT our connect timer) must propagate.
        if (!isConnectTimeout && (error?.name === "AbortError" || signal?.aborted)) {
          // A typed deadline the caller composed into its own signal (an
          // AbortSignal.timeout, a body deadline) keeps its reason identity:
          // it is a deadline, not a generic caller abort, so it must not be
          // relabeled with errorKind "aborted".
          const deadlineReason = signal?.aborted ? signal.reason : null;
          if (isTypedDeadlineReason(deadlineReason)) {
            deadlineReason.providerAttemptStartedAt ??= sender.attemptStartedAt;
            throw deadlineReason;
          }
          const abortError = error?.name === "AbortError" ? error : requestAbortError(signal?.reason);
          abortError.errorKind = "aborted";
          abortError.providerAttemptStartedAt = sender.attemptStartedAt;
          throw abortError;
        }

        if (claudeFast) {
          error.errorKind = errorKind;
          error.providerAttemptStartedAt = sender.attemptStartedAt;
          error.claudeRequestScoped = true;
          throw error;
        }

        // A confirmed Antigravity header deadline has consumed the account's
        // full budget. Preserve the original reason for account-level failover.
        if (isConnectTimeout && (this.provider === "antigravity" || this.provider === "agy")) {
          const timeout = timeoutReason;
          timeout.errorKind = "connect_timeout";
          timeout.antigravityPreResponseTimeout = true;
          timeout.providerAttemptStartedAt = sender.attemptStartedAt;
          throw timeout;
        }

        // A programming error repeats on every send and URL, and says nothing
        // about the transport, so it surfaces untagged (OmniRoute #20416).
        if (!isConnectTimeout && !isRetryableThrownError(error)) {
          error.providerAttemptStartedAt = sender.attemptStartedAt;
          throw error;
        }

        // connect_timeout / network → retryable per resolveAttempts (default: connect_timeout=0 retries)
        if (await tryRetry(urlIndex, HTTP_STATUS.BAD_GATEWAY, `${errorKind} "${error.message}"`, null, errorKind, error.message)) {urlIndex--;continue;}

        // A skip-rule matched this exception → abandon this account now; do NOT cycle
        // the remaining base URLs on the same account. Fires only when a caller
        // passes requestPolicy.skipRules into execute() (account layer wires that).
        if (matchedSkip({ statusKey: HTTP_STATUS.BAD_GATEWAY, errorKind, text: error.message })) {
          error.errorKind = errorKind;
          error.providerAttemptStartedAt = sender.attemptStartedAt;
          throw error;
        }

        if (urlIndex + 1 < fallbackCount) {
          log?.debug?.("RETRY", `Error on ${url}, trying fallback ${urlIndex + 1}`);
          continue;
        }
        error.errorKind = errorKind;
        error.providerAttemptStartedAt = sender.attemptStartedAt;
        throw error;
      }
    }

    const error = lastError || new Error(`All ${fallbackCount} URLs failed with status ${lastStatus}`);
    error.providerAttemptStartedAt = sender.attemptStartedAt;
    throw error;
  }
}

export default BaseExecutor;
