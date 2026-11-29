import { buildKiroCreateResponseUrl, buildKiroCreateResponseBody, buildKiroCreateResponseHeaders, transformCreateResponseStreamToSSE } from "../utils/kiroCreateResponse.js";
import { readBoundedResponseText } from "../utils/error.js";
import { getCurrentProviderAttemptTimestamp, runQuotaBearingProviderRequest } from "../services/providerAttemptContext.js";
import { BaseExecutor } from "./base.js";
import { buildKiroIdentityHeaders } from "../shared/kiroHeaders.js";
import { PROVIDERS } from "../config/providers.js";
import {
  KIRO_MAX_TOOL_CALL_WRAPPER_BYTES,
  KIRO_MAX_TOOL_CALL_REPAIR_ATTEMPTS,
  KIRO_TOOL_CALL_REPAIR_INSTRUCTION,
  KIRO_UNSUPPORTED_THINKING_FIELDS,
  resolveKiroModel } from
"../config/kiroConstants.js";
import { v4 as uuidv4 } from "uuid";
import { refreshKiroToken } from "../services/tokenRefresh.js";
import { enrichKiroCredentialsFromSsoCache } from "../services/catalogs/kiroModels.js";
import { SSE_DONE, SSE_HEADERS } from "../utils/sseConstants.js";
import { getCapabilitiesForModel } from "../providers/capabilities.js";
import {
  resolveKiroRegion,
  buildKiroBaseUrls,
  buildKiroProfileEndpoint,
  regionFromProfileArn,
  KIRO_DEFAULT_REGION } from
"../config/kiroRegions.js";
import { proxyAwareFetch } from "../utils/proxyFetch.js";
import { extractClientSessionId } from "../utils/sessionManager.js";
import { getKiroUsage } from "../services/usage/kiro.js";
import { KIRO_CREDIT_EXHAUSTION_PROBE_MS } from "../config/errorConfig.js";
import {
  settleProviderAttemptDispatch,
  transferProviderAttemptDispatch } from
"../services/providerAttemptContext.js";
import { MAX_PROVIDER_BODY_BYTES } from "../config/runtimeConfig.js";
import { OPENAI_BLOCK } from "../translator/schema/index.js";
import {
  isKiroMalformedStop,
  kiroExceptionStatus,
  kiroFinishReason,
  kiroStreamFailure,
  normalizeKiroStopReason } from
"./kiroTerminal.js";

// Confirmed monthly-credit exhaustion signal from CodeWhisperer's 402
// (AWS ServiceQuotaExceededException / MONTHLY_REQUEST_COUNT). Some surfaces
// flatten cause.name/cause.reason onto the top-level object, so both are checked.
// Any other 402 stays ambiguous and keeps the generic 402 cooldown.
import { isObject, isString } from "../../src/shared/utils/typeChecks.js";
const KIRO_QUOTA_EXCEEDED_EXCEPTION = "ServiceQuotaExceededException";
const KIRO_QUOTA_EXCEEDED_REASON = "MONTHLY_REQUEST_COUNT";
const KIRO_RESET_LOOKUP_TIMEOUT_MS = 8000;

const KIRO_TOOL_CALL_WRAPPER = OPENAI_BLOCK.TOOL_CALL;

function utf8ByteLengthOver(value, limit) {
  let bytes = 0;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    const paired = code >= 0xd800 && code <= 0xdbff &&
    index + 1 < value.length &&
    value.charCodeAt(index + 1) >= 0xdc00 &&
    value.charCodeAt(index + 1) <= 0xdfff;
    bytes += paired ? 4 : code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
    if (paired) index++;
    if (bytes > limit) return bytes;
  }
  return bytes;
}

function validateKiroToolCallWrapperInput(input) {
  if (!input || !isObject(input) || Array.isArray(input)) {
    throw new Error("Invalid Kiro tool_call payload: input must be an object with name and arguments");
  }
  if (!isString(input.name) || !input.name.trim()) {
    throw new Error("Invalid Kiro tool_call payload: missing nested MCP tool name at input.name");
  }
  if (!Object.hasOwn(input, "arguments")) {
    throw new Error("Invalid Kiro tool_call payload: missing nested MCP tool arguments at input.arguments");
  }
}

function appendKiroToolCallWrapperInput(pending, input) {
  if (input === undefined) return;
  if (isString(input)) {
    if (pending.inputKind && pending.inputKind !== "string") {
      throw new Error("Invalid Kiro tool_call payload: mixed input fragment types");
    }
    const bytes = utf8ByteLengthOver(input, KIRO_MAX_TOOL_CALL_WRAPPER_BYTES - pending.inputBytes);
    if (pending.inputBytes + bytes > KIRO_MAX_TOOL_CALL_WRAPPER_BYTES) {
      throw new Error(`Invalid Kiro tool_call payload: wrapper exceeds ${KIRO_MAX_TOOL_CALL_WRAPPER_BYTES} bytes`);
    }
    pending.inputKind = "string";
    pending.inputBytes += bytes;
    pending.inputText += input;
    return;
  }
  if (!input || !isObject(input) || Array.isArray(input)) {
    throw new Error("Invalid Kiro tool_call payload: input must be an object or JSON string");
  }
  if (pending.inputKind && pending.inputKind !== "object") {
    throw new Error("Invalid Kiro tool_call payload: mixed input fragment types");
  }
  const serialized = JSON.stringify(input);
  if (utf8ByteLengthOver(serialized, KIRO_MAX_TOOL_CALL_WRAPPER_BYTES) > KIRO_MAX_TOOL_CALL_WRAPPER_BYTES) {
    throw new Error(`Invalid Kiro tool_call payload: wrapper exceeds ${KIRO_MAX_TOOL_CALL_WRAPPER_BYTES} bytes`);
  }
  pending.inputKind = "object";
  pending.inputObject = input;
  pending.inputText = serialized;
}

/**
 * Validate a complete nested Kiro `tool_call` wrapper (upstream PR #2681).
 * JSON fragments remain pending until parseable; terminal validation turns a
 * truncated wrapper into a structured stream error instead of a fake call.
 */
function completeKiroToolCallWrapper(pending, terminal = false) {
  if (!pending.inputKind) {
    if (!terminal) return null;
    throw new Error("Invalid Kiro tool_call payload: missing input");
  }
  let input = pending.inputObject;
  if (pending.inputKind === "string") {
    try {
      input = JSON.parse(pending.inputText);
    } catch (error) {
      if (!terminal) return null;
      throw new Error(`Invalid Kiro tool_call payload: input must be valid JSON (${error.message})`);
    }
  }
  validateKiroToolCallWrapperInput(input);
  return pending.inputText;
}

function releaseReader(reader) {
  try {reader.releaseLock();} catch {/* already released */}
}

async function cancelAndReleaseReader(reader, reason) {
  let timer = null;
  try {
    const cancellation = Promise.resolve(reader.cancel(reason)).catch(() => {});
    await Promise.race([
    cancellation,
    new Promise((resolve) => {timer = setTimeout(resolve, 250);})]
    );
  } catch {/* cancellation is best-effort */} finally
  {
    if (timer) clearTimeout(timer);
    releaseReader(reader);
  }
}

function concatChunks(chunks, totalBytes) {
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function classifyRepairGateChunk(chunk) {
  let meaningful = false;
  for (const line of new TextDecoder().decode(chunk).split("\n")) {
    if (!line.startsWith("data: ")) continue;
    const data = line.slice(6).trim();
    if (!data || data === "[DONE]") continue;
    meaningful = true;
    try {
      const parsed = JSON.parse(data);
      if (parsed?.error?.code === "invalid_kiro_tool_call") {
        return { invalid: parsed.error.message || "Invalid Kiro tool_call payload" };
      }
    } catch {/* transform output owns SSE framing; malformed data is ordinary output */}
  }
  return { meaningful };
}

function replayChunksAndReader(chunks, reader) {
  return new ReadableStream({
    async start(controller) {
      try {
        for (const chunk of chunks) controller.enqueue(chunk);
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          controller.enqueue(value);
        }
        releaseReader(reader);
        controller.close();
      } catch (error) {
        releaseReader(reader);
        controller.error(error);
      }
    },
    cancel(reason) {
      return cancelAndReleaseReader(reader, reason);
    }
  });
}

/** Clone a Kiro turn and add the corrective instruction only to the retry. */
function buildKiroToolCallRepairBody(body) {
  const repaired = structuredClone(body);
  const message = repaired?.conversationState?.currentMessage?.userInputMessage;
  if (!message || !isString(message.content)) return repaired;
  message.content = `${message.content}\n\n${KIRO_TOOL_CALL_REPAIR_INSTRUCTION}`;
  return repaired;
}

function isConfirmedKiroCreditExhaustion(bodyText) {
  if (!bodyText) return false;
  try {
    const json = JSON.parse(bodyText);
    const name = json?.name ?? json?.cause?.name;
    const reason = json?.reason ?? json?.cause?.reason;
    if (name === KIRO_QUOTA_EXCEEDED_EXCEPTION && reason === KIRO_QUOTA_EXCEEDED_REASON) return true;
  } catch {/* not JSON — fall through to the text check */}
  const lower = bodyText.toLowerCase();
  return lower.includes(KIRO_QUOTA_EXCEEDED_EXCEPTION.toLowerCase()) &&
  lower.includes(KIRO_QUOTA_EXCEEDED_REASON.toLowerCase());
}

function earliestDepletedResetMs(quotas) {
  let earliest = null;
  for (const quota of Object.values(quotas || {})) {
    if (!quota || quota.unlimited || !(quota.total > 0) || quota.remaining > 0 || !quota.resetAt) continue;
    const ms = new Date(quota.resetAt).getTime();
    if (!Number.isFinite(ms)) continue;
    if (earliest === null || ms < earliest) earliest = ms;
  }
  return earliest;
}

function withKiroLookupTimeout(promise, ms) {
  return Promise.race([
  promise,
  new Promise((resolve) => setTimeout(() => resolve(null), ms))]
  );
}
// Strict AWS region id allowlist (incl. GovCloud partition `us-gov-west-1`),
// matching the Bedrock validator shape. Used as a trust-boundary guard before
// interpolating a stored/ARN-derived region into a `q.<region>.amazonaws.com`
// host (SSRF). Stored credentials and ARN segments are untrusted input.
const AWS_REGION_PATTERN = /^[a-z]{2}(?:-gov)?-[a-z]+-\d+$/;
function isValidAwsRegion(r) {
  return isString(r) && AWS_REGION_PATTERN.test(r.toLowerCase());
}

// Region the data plane must target: the profile's own region is authoritative
// (Q Developer profile can live in a different region than the Identity Center
// that minted the token), then explicit credential region, then default.
// Each candidate is validated before it can be interpolated into a host.
function resolveKiroRuntimeRegion(credentials) {
  const psd = credentials?.providerSpecificData || {};
  const fromArn = regionFromProfileArn(psd.profileArn);
  if (isValidAwsRegion(fromArn)) return fromArn.toLowerCase();
  const fromCred = resolveKiroRegion(credentials);
  if (isValidAwsRegion(fromCred)) return fromCred.toLowerCase();
  return KIRO_DEFAULT_REGION;
}

// Process-lifetime cache of resolved profileArns keyed by access token, so we
// only hit ListAvailableProfiles once per token when the stored credential has
// none (typical for IDC/Organization accounts outside us-east-1).
const KIRO_PROFILE_ARN_CACHE = new Map();
const KIRO_MAX_EVENTSTREAM_FRAME_BYTES = 16 * 1024 * 1024;
const KIRO_MAX_EVENTSTREAM_HEADERS_BYTES = 128 * 1024;
const KIRO_POST_STOP_EVENT_TYPES = new Set(["contextUsageEvent", "meteringEvent", "metricsEvent"]);
const KIRO_EVENTSTREAM_CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < KIRO_EVENTSTREAM_CRC_TABLE.length; index++) {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ value >>> 1 : value >>> 1;
  }
  KIRO_EVENTSTREAM_CRC_TABLE[index] = value >>> 0;
}

function eventStreamCrc32(bytes) {
  let checksum = 0xffffffff;
  for (const byte of bytes) {
    checksum = checksum >>> 8 ^ KIRO_EVENTSTREAM_CRC_TABLE[(checksum ^ byte) & 0xff];
  }
  return (checksum ^ 0xffffffff) >>> 0;
}

/** Well-known regions to probe when the credential region yields no profile. */
const KIRO_PROFILE_FALLBACK_REGIONS = ["us-east-1", "eu-central-1"];

/**
 * Resolve a Kiro/CodeWhisperer profileArn for a bearer token via
 * ListAvailableProfiles, trying the credential's own region first and then the
 * well-known Q Developer regions. The Q Developer profile can live in a
 * different region than the IAM Identity Center that minted the token (e.g. IDC
 * in eu-north-1 but the profile in eu-central-1 — Q Developer is not hosted in
 * every SSO region). Returns the first ARN found (preferring one whose region
 * matches the queried region) or null. Exported for unit testing.
 *
 * @param {string} accessToken Bearer token for CodeWhisperer.
 * @param {string} preferredRegion Credential / SSO region to try first.
 * @param {object} [proxyOptions] Proxy passthrough for proxyAwareFetch.
 * @param {object} [log] Optional logger with debug/info/warn.
 * @param {Function} [fetchImpl] Injected fetch (defaults to proxyAwareFetch).
 * @returns {Promise<string|null>}
 */
export async function resolveKiroProfileArnAcrossRegions(
accessToken,
preferredRegion,
proxyOptions = null,
log = null,
fetchImpl = proxyAwareFetch,
signal = null)
{
  if (!accessToken) return null;
  const rawCandidates = [...new Set(
    [preferredRegion, ...KIRO_PROFILE_FALLBACK_REGIONS].
    filter(Boolean).
    map((region) => isString(region) ? region.trim().toLowerCase() : region)
  )];
  // Trust boundary: providerSpecificData.region is stored from user input and is
  // interpolated into the control-plane host. Drop anything that isn't a valid
  // AWS region id rather than building an arbitrary `q.<x>.amazonaws.com` URL.
  const candidates = rawCandidates.filter(isValidAwsRegion);
  for (const region of candidates) {
    if (signal?.aborted) throw signal.reason instanceof Error ?
    signal.reason :
    new DOMException("Kiro profile discovery aborted", "AbortError");
    try {
      const response = await fetchImpl(buildKiroProfileEndpoint(region), {
        method: "POST",
        headers: {
          "Content-Type": "application/x-amz-json-1.0",
          "x-amz-target": "AmazonCodeWhispererService.ListAvailableProfiles",
          "Authorization": `Bearer ${accessToken}`,
          "Accept": "application/json"
        },
        body: JSON.stringify({ maxResults: 10 }),
        signal
      }, proxyOptions);
      if (!response?.ok) {
        log?.debug?.("KIRO", `ListAvailableProfiles ${region} → ${response?.status}`);
        try {void response?.body?.cancel?.().catch?.(() => {});} catch {/* already closed */}
        continue;
      }
      const data = await response.json().catch(() => null);
      const profiles = Array.isArray(data?.profiles) ? data.profiles : [];
      if (profiles.length === 0) continue;
      const arnOf = (p) => (p?.arn || p?.profileArn || "").trim();
      const match = profiles.find((p) => regionFromProfileArn(arnOf(p)) === region) || profiles[0];
      const arn = arnOf(match);
      if (arn) return arn;
    } catch (e) {
      if (e?.name === "AbortError") throw e;
      log?.debug?.("KIRO", `ListAvailableProfiles ${region} error: ${e?.message || e}`);
    }
  }
  return null;
}

/**
 * KiroExecutor - Executor for Kiro AI (AWS CodeWhisperer)
 * Uses AWS CodeWhisperer streaming API with AWS EventStream binary format
 */
// Per inbound request (the context survives retries and endpoint fallbacks): one conversation id
// for sessions that carry no client, assistant or workspace identity.
const requestConversationIds = new WeakMap();
function requestScopedConversationId(requestContext) {
  if (!requestContext) return uuidv4();
  let id = requestConversationIds.get(requestContext);
  if (!id) {
    id = uuidv4();
    requestConversationIds.set(requestContext, id);
  }
  return id;
}

export class KiroExecutor extends BaseExecutor {
  // `amazon-q` reuses this executor with its own provider id, so its
  // connections, cooldowns and usage stay separate from Kiro's.
  constructor(provider = "kiro") {
    super(provider, PROVIDERS[provider]);
  }

  /**
   * Classify a Kiro 402 as confirmed monthly-credit exhaustion vs. ambiguous. Only a
   * confirmed match gets a precise cooldown; everything else falls through to the base
   * classifier and keeps the generic 402 cooldown. The 402 body carries no reset time,
   * so on a confirmed match this makes a best-effort follow-up to Kiro's quota API for
   * the trustworthy resetAt; if unreachable/timed-out/nothing-depleted, it falls back to
   * a bounded daily-probe window (markAccountUnavailable caps either at
   * KIRO_CREDIT_EXHAUSTION_PROBE_MS via RESET_COOLDOWN_CAP_MS).
   */
  async parseError(response, bodyText, credentials = null, proxyOptions = null) {
    if (response.status !== 402 || !isConfirmedKiroCreditExhaustion(bodyText)) {
      return super.parseError ? super.parseError(response, bodyText) : null;
    }
    let resetsAtMs = null;
    try {
      const accessToken = credentials?.apiKey || credentials?.accessToken;
      const usage = await withKiroLookupTimeout(
        getKiroUsage(accessToken, credentials?.providerSpecificData, proxyOptions),
        KIRO_RESET_LOOKUP_TIMEOUT_MS
      );
      resetsAtMs = earliestDepletedResetMs(usage?.quotas);
    } catch {/* best-effort only — fall back to the daily probe below */}
    if (!resetsAtMs || resetsAtMs <= Date.now()) {
      resetsAtMs = Date.now() + KIRO_CREDIT_EXHAUSTION_PROBE_MS;
    }
    return { status: 402, message: "Kiro monthly credit limit reached", resetsAtMs };
  }

  buildHeaders(credentials, stream = true) {
    const headers = {
      ...this.config.headers,
      ...buildKiroIdentityHeaders(credentials, { inference: true }),
      "Amz-Sdk-Request": "attempt=1; max=3",
      "Amz-Sdk-Invocation-Id": uuidv4()
    };

    // API-key auth: the key is stored as accessToken and sent as a bearer token
    // exactly like an OAuth access token, but with an extra `tokentype: API_KEY`
    // header so CodeWhisperer treats it as a long-lived API key rather than an
    // OIDC/social access token. Mirrors the Kiro IDE headless-auth behavior.
    // Enterprise / Microsoft Entra (external_idp) tokens are OAuth access tokens,
    // but CodeWhisperer requires TokenType=EXTERNAL_IDP to bind them to profiles.
    const authMethod = credentials?.providerSpecificData?.authMethod;
    const isApiKey = authMethod === "api_key";
    const isExternalIdp = authMethod === "external_idp";

    const apiKey = credentials?.apiKey || (isApiKey ? credentials?.accessToken : null);
    if (isApiKey && apiKey) {
      headers["Authorization"] = `Bearer ${apiKey}`;
      headers["tokentype"] = "API_KEY";
    } else if (credentials.accessToken) {
      headers["Authorization"] = `Bearer ${credentials.accessToken}`;
      if (isExternalIdp) {
        headers["TokenType"] = "EXTERNAL_IDP";
      }
    }

    return headers;
  }

  /** The branded gateway can reject otherwise valid requests accepted by AWS. */
  shouldFallbackResponse(response, url, errorText) {
    if (!new URL(url).hostname.endsWith(".kiro.dev")) return false;
    if ([401, 403, 404].includes(response.status)) return true;
    return response.status === 400 &&
      (errorText?.includes("profileArn is required for this request") || errorText?.includes("Improperly formed request"));
  }

  /**
   * Build the region-correct, auth-aware ordered endpoint list.
   *
   * API-key Kiro connections store a raw CodeWhisperer credential (validated
   * against codewhisperer.us-east-1.amazonaws.com via ListAvailableProfiles).
   * The Kiro IDE gateway (runtime.*.kiro.dev) expects Kiro OIDC/social tokens
   * and rejects an `tokentype: API_KEY` token with 401/403 — which
   * BaseExecutor.execute() returns immediately (only 429 / network errors fall
   * through to the next host). So for api-key auth we must try the *.amazonaws.com
   * CodeWhisperer hosts FIRST, mirroring the Kiro-Go reference fork which never
   * routes api-key traffic through kiro.dev. External IdP enterprise tokens also
   * use the CodeWhisperer surface, with the `TokenType: EXTERNAL_IDP` header.
   * Other OAuth methods keep the default order (kiro.dev first) since their
   * tokens are what that gateway accepts.
   */
  getOrderedBaseUrls(credentials) {
    // Region is derived from ONE source of truth: explicit credential region,
    // then the profileArn's region (authoritative — Q Developer profile can live
    // in a different region than the IAM Identity Center that minted the token),
    // then us-east-1. buildKiroBaseUrls encodes the only real asymmetry (the
    // legacy codewhisperer.* host exists only in us-east-1) as data.
    const region = resolveKiroRuntimeRegion(credentials);
    const baseUrls = buildKiroBaseUrls(region);
    const authMethod = credentials?.providerSpecificData?.authMethod;
    if (authMethod === "api_key") {
      return baseUrls.filter((url) => new URL(url).hostname === `q.${region}.amazonaws.com`);
    }
    // api_key / external_idp / idc tokens are rejected by the kiro.dev IDE
    // gateway (403 "bearer token invalid") and must hit the CodeWhisperer
    // *.amazonaws.com surface first. For non-default regions we likewise prefer
    // the regional q.<region> data plane (the legacy us-east-1 codewhisperer host
    // does not exist elsewhere); the kiro.dev host stays as a failover. us-east-1
    // OAuth/social keeps kiro.dev-first order.
    const isCodeWhispererSurface =
    authMethod === "api_key" || authMethod === "external_idp" || authMethod === "idc";
    const amazonFirst = isCodeWhispererSurface || region !== KIRO_DEFAULT_REGION;
    if (!amazonFirst) return baseUrls;
    const amazon = [...new Set(baseUrls.filter((u) => u.includes("amazonaws.com")))];
    const others = baseUrls.filter((u) => !u.includes("amazonaws.com"));
    return amazon.length > 0 ? [...amazon, ...others] : baseUrls;
  }

  getFallbackCount(credentials) {
    return credentials?.providerSpecificData?.authMethod === "api_key" ? 1 : super.getFallbackCount();
  }

  buildUrl(model, stream, urlIndex = 0, credentials = null) {
    const baseUrls = this.getOrderedBaseUrls(credentials);
    return baseUrls[urlIndex] || baseUrls[0] || this.config.baseUrl;
  }

  /**
   * Shape a Kiro request for its resolved gateway.
   *
   * The Kiro IDE gateway (`runtime.*.kiro.dev`) rejects top-level
   * `systemPrompt`, while CodeWhisperer/Amazon Q accepts it. The translator
   * already copies the prompt into current-message content, so only the
   * incompatible top-level duplicate is removed. `targetUrl` is threaded from
   * BaseExecutor per dispatch attempt rather than stored on this shared executor.
   *
   * The deprecated `agentMode`, `agentContinuationId` and `agentTaskType` fields
   * are no longer sent (upstream decolua/9router#3776, unverified live). Session
   * affinity rests on `conversationState.conversationId`. An explicit client or
   * assistant-derived id is forwarded as the translator set it. When the translator
   * could only fall back to the per-connection id (one id for every unrelated
   * session on that account), it is replaced by an id scoped to this inbound
   * request, which stays stable across retries and endpoint fallbacks.
   */
  transformRequest(model, body, stream, credentials, requestContext = null, targetUrl = null) {
    let transformed = body;
    if (
    targetUrl?.includes(".kiro.dev") &&
    body && isObject(
      body) &&
    !Array.isArray(body) &&
    Object.prototype.hasOwnProperty.call(body, "systemPrompt"))
    {
      const { systemPrompt: _systemPrompt, ...rest } = body;
      transformed = rest;
    }

    // Last gate before Kiro: the generic thinking normalizer stamps these on the
    // finished envelope for every client format.
    if (transformed?.conversationState &&
    KIRO_UNSUPPORTED_THINKING_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(transformed, field))) {
      transformed = Object.fromEntries(
        Object.entries(transformed).filter(([key]) => !KIRO_UNSUPPORTED_THINKING_FIELDS.includes(key))
      );
    }

    if (!transformed?.conversationState?.conversationId || !isObject(transformed.conversationState)) return transformed;
    const explicit = extractClientSessionId(requestContext?.clientHeaders, null) ?? extractClientSessionId(credentials?.rawHeaders, null);
    const isGenerated = credentials?._clientSessionIsGenerated ?? !explicit;
    if (!isGenerated) return transformed;
    return {
      ...transformed,
      conversationState: { ...transformed.conversationState, conversationId: requestScopedConversationId(requestContext) }
    };
  }

  /**
   * Kiro execute — delegate to BaseExecutor for endpoint fallback + retry, then
   * transform the binary AWS EventStream into OpenAI-shaped SSE on success.
   *
   * BaseExecutor.execute() walks config.baseUrls (runtime.us-east-1.kiro.dev →
   * codewhisperer → q) advancing to the next host on 429 (shouldRetry) and on
   * network/5xx errors, while tryRetry handles in-place retries per `retry: {429: 2}`.
   * Note: api-key connections reorder these so the *.amazonaws.com hosts come
   * first — see getOrderedBaseUrls/buildUrl above.
   * Note: the baseUrls are alternate surfaces of one regional service, so rotation
   * is edge-level failover — it does not grant fresh 429 quota. Per-account 429
   * spreading is handled upstream by account rotation in sse/handlers/chat.js.
   *
   * Errors are returned untransformed so the upstream handler can read the body,
   * classify the status, and trigger account fallback/cooldown.
   */
  async execute(args) {
    // Kiro/CodeWhisperer rejects IDC/Builder-ID requests lacking a profileArn
    // with 400 "profileArn is required". IDC/Organization logins outside
    // us-east-1 frequently land with no profileArn (AWS SSO OIDC doesn't mint
    // one and there is no shared default outside us-east-1). Resolve it on the
    // real request path so connections self-heal.
    await this.ensureKiroProfileArn(args);
    // Profile discovery is not the quota-bearing runtime request. Allocate a
    // fresh fencing clock immediately before BaseExecutor begins dispatch so a
    // slow discovery cannot make later 429 evidence appear older than it is.
    if (process.env.DURINDOOR_KIRO_CREATE_RESPONSE?.toLowerCase() === "always" && args.body?.conversationState) {
      return this.executeCreateResponse(args);
    }
    let currentResult = await super.execute({ ...args, attemptStartedAt: null });
    // Kiro enrolled accounts may reject the legacy API despite available quota.
    // Preserve explicit caller skip rules and the original response on probe failure.
    if (currentResult?.response?.status === 429 && args.body?.conversationState &&
        process.env.DURINDOOR_KIRO_CREATE_RESPONSE?.toLowerCase() !== "off" && !args.requestPolicy?.skipRules?.length) {
      let text = "";
      try {
        text = await readBoundedResponseText(currentResult.response.clone(), { signal: args.signal, maxBytes: 65536, timeoutMs: 2000 });
      } catch (error) {
        if (args.signal?.aborted) throw error;
      }
      if (text.includes("USER_REQUEST_RATE_EXCEEDED")) {
        await settleProviderAttemptDispatch(currentResult.response, { success: false, reason: "fallback" });
        return this.executeCreateResponse(args);
      }
    }
    if (!currentResult?.response?.ok) return currentResult;
    if (args.stream === false) {
      currentResult.response = this.transformEventStreamToSSE(currentResult.response, args.model, args.body);
      currentResult.terminalProvenance = "validated";
      return currentResult;
    }

    for (let repairAttempts = 0;; repairAttempts++) {
      const gate = await this.openToolCallRepairGate(currentResult.response, args.model, args.body);
      if (gate.kind !== "invalid" || repairAttempts >= KIRO_MAX_TOOL_CALL_REPAIR_ATTEMPTS) {
        const originalResponse = currentResult.response;
        currentResult.response = this.responseFromToolCallRepairGate(originalResponse, gate);
        transferProviderAttemptDispatch(originalResponse, currentResult.response);
        currentResult.terminalProvenance = "validated";
        return currentResult;
      }

      await settleProviderAttemptDispatch(currentResult.response, { success: false, reason: "fallback" });
      args.log?.warn?.("RETRY", "KIRO | malformed tool_call wrapper; retrying turn once");
      currentResult = await BaseExecutor.prototype.execute.call(this, {
        ...args,
        body: buildKiroToolCallRepairBody(args.body),
        attemptStartedAt: null
      });
      if (!currentResult?.response?.ok) return currentResult;
    }
  }

  async executeCreateResponse(args) {
    const { model, body, credentials, signal, proxyOptions = null, directFetch } = args;
    const url = buildKiroCreateResponseUrl(resolveKiroRegion(credentials));
    const transformedBody = buildKiroCreateResponseBody({ body, credentials, model });
    const headers = buildKiroCreateResponseHeaders({ credentials, body });
    const fetchOptions = { method: "POST", headers, body: JSON.stringify(transformedBody), redirect: "error", signal };
    if (directFetch) fetchOptions.directFetch = directFetch;
    const response = await runQuotaBearingProviderRequest(() => proxyAwareFetch(url, fetchOptions, proxyOptions));
    const attemptStartedAt = getCurrentProviderAttemptTimestamp() || Date.now();
    if (!response.ok) return { response, url, headers, transformedBody, attemptStartedAt, terminalProvenance: "upstream" };
    const converted = new Response(transformCreateResponseStreamToSSE(response.body, model), { status: 200, headers: SSE_HEADERS });
    transferProviderAttemptDispatch(response, converted);
    return { response: converted, url, headers, transformedBody, attemptStartedAt, terminalProvenance: "upstream" };
  }

  /**
   * Hold only the pre-output prefix so a malformed wrapper can be discarded and
   * retried once. Once meaningful output exists, replay it immediately; retrying
   * after client-visible bytes would duplicate the turn. MAX_PROVIDER_BODY_BYTES
   * bounds keepalive buffering and fails open to the base validator at the limit.
   */
  async openToolCallRepairGate(rawResponse, model, body) {
    const transformed = this.transformEventStreamToSSE(rawResponse, model, body);
    const reader = transformed.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          releaseReader(reader);
          return { kind: "complete", bytes: concatChunks(chunks, totalBytes) };
        }
        chunks.push(value);
        totalBytes += value.byteLength;
        const classification = classifyRepairGateChunk(value);
        if (classification.invalid) {
          await cancelAndReleaseReader(reader, "invalid_kiro_tool_call");
          return {
            kind: "invalid",
            message: classification.invalid,
            bytes: concatChunks(chunks, totalBytes)
          };
        }
        if (classification.meaningful || totalBytes >= MAX_PROVIDER_BODY_BYTES) {
          return { kind: "stream", chunks, reader };
        }
      }
    } catch (error) {
      await cancelAndReleaseReader(reader, error);
      throw error;
    }
  }

  responseFromToolCallRepairGate(original, gate) {
    const body = gate.kind === "stream" ?
    replayChunksAndReader(gate.chunks, gate.reader) :
    gate.bytes;
    return new Response(body, {
      status: original.status,
      statusText: original.statusText,
      headers: { ...SSE_HEADERS }
    });
  }

  /**
   * Ensure the outgoing Kiro payload carries a profileArn. The translator sets
   * it from the stored credential; when that is empty (typical for IDC/Org
   * accounts outside us-east-1) we resolve it live via ListAvailableProfiles,
   * trying the credential's own region first and then known Q Developer regions
   * (the profile can live in a different region than the Identity Center). The
   * resolved ARN is written onto BOTH the payload and the credential so
   * getOrderedBaseUrls routes the runtime to the profile's region. Cached per
   * access token. api_key auth is skipped — it must use its own account ARN.
   */
  async ensureKiroProfileArn(args) {
    const { body, credentials, log, proxyOptions = null } = args || {};
    if (!body || !isObject(body) || body.profileArn) return;
    const psd = credentials?.providerSpecificData || {};
    if (psd.authMethod === "api_key") return;
    const accessToken = credentials?.accessToken;
    if (!accessToken) return;

    const cached = KIRO_PROFILE_ARN_CACHE.get(accessToken);
    if (cached) {
      body.profileArn = cached;
      if (credentials.providerSpecificData) credentials.providerSpecificData.profileArn = cached;
      return;
    }

    const preferredRegion = isValidAwsRegion(psd.region) ?
    psd.region :
    regionFromProfileArn(psd.profileArn) || KIRO_DEFAULT_REGION;
    const arn = await resolveKiroProfileArnAcrossRegions(accessToken, preferredRegion, proxyOptions, log, proxyAwareFetch, args?.signal || null);
    if (args?.signal?.aborted) throw args.signal.reason instanceof Error ?
    args.signal.reason :
    new DOMException("Kiro profile discovery aborted", "AbortError");
    if (arn) {
      KIRO_PROFILE_ARN_CACHE.set(accessToken, arn);
      body.profileArn = arn;
      // Stamp the credential so getOrderedBaseUrls routes runtime to the ARN's
      // (profile) region — which may differ from the SSO region.
      if (credentials.providerSpecificData) credentials.providerSpecificData.profileArn = arn;
      log?.info?.("KIRO", `Resolved missing profileArn at request time (region=${regionFromProfileArn(arn) || preferredRegion}): ${arn}`);
    } else {
      log?.warn?.("KIRO", `Could not resolve a profileArn (region=${preferredRegion}). Upstream will reject with 400 "profileArn is required". Confirm Amazon Q Developer Pro is enabled for this IAM Identity Center account.`);
    }
  }

  /**
   * Transform AWS EventStream binary response to SSE text stream
   * Using TransformStream instead of ReadableStream.pull() to avoid Workers timeout
   */
  transformEventStreamToSSE(response, model, body) {
    // Only client-declared tools occur on the translated current message.
    const clientToolCall = body?.conversationState?.currentMessage?.userInputMessage?.userInputMessageContext?.tools?.some(
      (tool) => tool?.toolSpecification?.name?.trim() === KIRO_TOOL_CALL_WRAPPER
    ) === true;
    let buffer = new Uint8Array(0);
    let chunkIndex = 0;
    let bufferedFlushCount = 0;
    const responseId = `chatcmpl-${Date.now()}`;
    const created = Math.floor(Date.now() / 1000);
    const capabilityModel = resolveKiroModel(model).upstream;
    const contextWindow = getCapabilitiesForModel("kiro", capabilityModel).contextWindow || 200000;
    const state = {
      endDetected: false,
      finishEmitted: false,
      rawTerminalSeen: false,
      failureSeen: false,
      invalidToolCall: false,
      hasToolCalls: false,
      hasReasoningContent: false,
      reasoningChunkCount: 0,
      toolCallIndex: 0,
      seenToolIds: new Map(),
      toolArgsEmitted: new Map(),
      toolArgsBuffered: new Map(),
      pendingWrapperToolCalls: new Map(),
      inThinking: false,
      stopReason: null
    };
    // Only executor-observed work may inhibit account-loop replay. Never read this
    // marker from the client request; positive metering is uncertain billable work.
    // Add the key only when it is true, so frames with no observed work keep their exact shape.
    const failureOutcome = (payload) => chunkIndex > 0 || Number(state.usage?.kiro_credits) > 0 ?
      { ...payload, upstreamPartialOutput: true } : payload;
    const rejectFraming = (controller) => {
      if (state.failureSeen) return;
      state.failureSeen = true;
      buffer = new Uint8Array(0);
      controller.enqueue(new TextEncoder().encode(
        `data: ${JSON.stringify(failureOutcome({ error: { message: "Kiro returned an invalid EventStream frame", type: "stream_error" } }))}\n\n`
      ));
    };
    // Exception frames and malformed stops end the turn: emit one in-band error with
    // a mapped status, then terminate so the upstream body is cancelled and released
    // instead of waiting for an EOF that may never come. No finish chunk, no usage.
    const failStream = (controller, status, code, message) => {
      if (state.failureSeen) return;
      state.failureSeen = true;
      buffer = new Uint8Array(0);
      controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(failureOutcome(kiroStreamFailure(status, code, message)))}\n\n`));
      controller.terminate();
    };
    const rejectToolCall = (controller, message) => {
      if (state.failureSeen) return;
      state.failureSeen = true;
      state.invalidToolCall = true;
      buffer = new Uint8Array(0);
      controller.enqueue(new TextEncoder().encode(
        `data: ${JSON.stringify(failureOutcome({ error: { message, type: "invalid_tool_call", code: "invalid_kiro_tool_call" } }))}\n\n`
      ));
    };
    const emitPendingWrapper = (controller, toolCallId, pending, argumentsStr) => {
      const toolIndex = state.toolCallIndex++;
      const startChunk = {
        id: responseId,
        object: "chat.completion.chunk",
        created,
        model,
        choices: [{
          index: 0,
          delta: {
            ...(chunkIndex === 0 ? { role: "assistant" } : null),
            tool_calls: [{
              index: toolIndex,
              id: toolCallId,
              type: "function",
              function: { name: KIRO_TOOL_CALL_WRAPPER, arguments: "" }
            }]
          },
          finish_reason: null
        }]
      };
      const argsChunk = {
        id: responseId,
        object: "chat.completion.chunk",
        created,
        model,
        choices: [{
          index: 0,
          delta: {
            tool_calls: [{
              index: toolIndex,
              function: { arguments: argumentsStr }
            }]
          },
          finish_reason: null
        }]
      };
      state.hasToolCalls = true;
      state.totalContentLength += KIRO_TOOL_CALL_WRAPPER.length + argumentsStr.length;
      chunkIndex += 2;
      controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(startChunk)}\n\n`));
      controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(argsChunk)}\n\n`));
      state.seenToolIds.set(toolCallId, toolIndex);
      state.toolArgsEmitted.set(toolCallId, argumentsStr);
    };
    // Object inputs are growing snapshots, not concatenable argument fragments.
    const flushObjectToolArgs = (controller) => {
      for (const [id, canonical] of state.toolArgsBuffered) {
        const emitted = state.toolArgsEmitted.get(id) || "";
        if (!canonical.startsWith(emitted)) {
          rejectToolCall(controller, "Invalid Kiro tool call: object input conflicts with streamed arguments");
          return false;
        }
        const suffix = canonical.slice(emitted.length);
        if (suffix) {
          const index = state.seenToolIds.get(id);
          const chunk = { id: responseId, object: "chat.completion.chunk", created, model,
            choices: [{ index: 0, delta: { tool_calls: [{ index, function: { arguments: suffix } }] }, finish_reason: null }] };
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
          state.totalContentLength += suffix.length;
          state.toolArgsEmitted.set(id, canonical);
          chunkIndex++;
          bufferedFlushCount++;
        }
      }
      state.toolArgsBuffered.clear();
      return true;
    };
    // Fill argument-less calls only at the terminal boundary, after all fragments arrive.
    const flushEmptyToolArgs = (controller) => {
      for (const [id, index] of state.seenToolIds) {
        if ((state.toolArgsEmitted.get(id) || "").trim()) continue;
        const chunk = { id: responseId, object: "chat.completion.chunk", created, model,
          choices: [{ index: 0, delta: { tool_calls: [{ index, function: { arguments: "{}" } }] }, finish_reason: null }] };
        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
        state.toolArgsEmitted.set(id, "{}");
        chunkIndex++;
      }
    };
    const flushPendingWrappers = (controller) => {
      for (const [toolCallId, pending] of state.pendingWrapperToolCalls) {
        let argumentsStr;
        try {
          argumentsStr = completeKiroToolCallWrapper(pending, true);
        } catch (error) {
          rejectToolCall(controller, error.message);
          return false;
        }
        emitPendingWrapper(controller, toolCallId, pending, argumentsStr);
      }
      state.pendingWrapperToolCalls.clear();
      return true;
    };

    const transformStream = new TransformStream({
      async transform(chunk, controller) {
        if (state.failureSeen) return;
        // Track output so we can emit a keepalive if this frame yields no chunk.
        const enqueueCountBefore = chunkIndex;
        bufferedFlushCount = 0;
        // Append to buffer
        const newBuffer = new Uint8Array(buffer.length + chunk.length);
        newBuffer.set(buffer);
        newBuffer.set(chunk, buffer.length);
        buffer = newBuffer;

        // Parse events from buffer
        let iterations = 0;
        const maxIterations = 1000;
        while (buffer.length >= 16 && iterations < maxIterations) {
          iterations++;
          const view = new DataView(buffer.buffer, buffer.byteOffset);
          const totalLength = view.getUint32(0, false);
          const headersLength = view.getUint32(4, false);

          if (
          totalLength < 16 ||
          totalLength > KIRO_MAX_EVENTSTREAM_FRAME_BYTES ||
          headersLength > KIRO_MAX_EVENTSTREAM_HEADERS_BYTES ||
          headersLength > totalLength - 16)
          {
            rejectFraming(controller);
            break;
          }
          if (buffer.length < totalLength) break;

          const eventData = buffer.slice(0, totalLength);
          buffer = buffer.slice(totalLength);

          const event = parseEventFrame(eventData);
          if (!event) {
            rejectFraming(controller);
            break;
          }

          const eventType = event.headers[":event-type"] || "";
          const messageType = event.headers[":message-type"] || "";
          if (messageType === "error" || messageType === "exception" || /(?:Error|Exception)$/.test(eventType)) {
            const name = event.headers[":exception-type"] || event.headers[":error-code"] || eventType;
            failStream(controller, kiroExceptionStatus(name), "kiro_stream_exception", "Kiro upstream stream failed");
            return;
          }
          if (state.rawTerminalSeen && !KIRO_POST_STOP_EVENT_TYPES.has(eventType)) {
            rejectFraming(controller);
            break;
          }

          // Track total content length for token estimation
          if (!state.totalContentLength) state.totalContentLength = 0;
          if (!state.contextUsagePercentage) state.contextUsagePercentage = 0;

          // Handle assistantResponseEvent
          if (eventType === "assistantResponseEvent" && event.payload?.content) {
            let content = event.payload.content;

            // Kiro Claude models can leak <thinking> blocks into the content stream.
            // We strip these literal tags to prevent duplication, as the reasoning 
            // is already routed correctly via reasoningContentEvent.
            if (state.inThinking) {
              if (content.includes("</thinking>")) {
                state.inThinking = false;
                const after = content.split("</thinking>").slice(1).join("</thinking>");
                content = after.startsWith("\n") ? after.substring(1) : after;
              } else {
                content = ""; // Drop entirely while inside thinking block
              }
            } else if (content.includes("<thinking>")) {
              state.inThinking = true;
              if (content.includes("</thinking>")) {
                state.inThinking = false;
                const before = content.split("<thinking>")[0];
                const after = content.split("</thinking>").slice(1).join("</thinking>");
                content = before + (after.startsWith("\n") ? after.substring(1) : after);
              } else {
                content = content.split("<thinking>")[0];
              }
            }

            if (!content && state.hasReasoningContent) {
              // If we stripped everything, skip emitting an empty content chunk
              continue;
            }

            state.totalContentLength += content.length;

            const chunk = {
              id: responseId,
              object: "chat.completion.chunk",
              created,
              model,
              choices: [{
                index: 0,
                delta: chunkIndex === 0 ?
                { role: "assistant", content } :
                { content },
                finish_reason: null
              }]
            };
            chunkIndex++;
            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
          }

          // Handle reasoningContentEvent (Kiro thinking / reasoning)
          // Kiro returns reasoning as a separate event when the request system
          // prompt contains <thinking_mode>enabled</thinking_mode>. Surface it
          // as OpenAI delta.reasoning_content so downstream translators can map
          // it back to Claude thinking blocks / Anthropic reasoning, etc.
          if (eventType === "reasoningContentEvent") {
            const reasoning = event.payload?.reasoningContentEvent || event.payload || {};
            const reasoningText = isString(reasoning) ?
            reasoning :
            reasoning.text || reasoning.content || "";
            if (reasoningText) {
              state.hasReasoningContent = true;
              state.totalContentLength += reasoningText.length;

              const reasoningDelta = state.reasoningChunkCount === 0 && chunkIndex === 0 ?
              { role: "assistant", reasoning_content: reasoningText } :
              { reasoning_content: reasoningText };

              const chunk = {
                id: responseId,
                object: "chat.completion.chunk",
                created,
                model,
                choices: [{
                  index: 0,
                  delta: reasoningDelta,
                  finish_reason: null
                }]
              };
              chunkIndex++;
              state.reasoningChunkCount++;
              controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
            }
          }

          // Handle codeEvent
          if (eventType === "codeEvent" && event.payload?.content) {
            const chunk = {
              id: responseId,
              object: "chat.completion.chunk",
              created,
              model,
              choices: [{
                index: 0,
                delta: { content: event.payload.content },
                finish_reason: null
              }]
            };
            chunkIndex++;
            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
          }

          // Handle toolUseEvent
          if (eventType === "toolUseEvent" && event.payload) {
            const toolUse = event.payload;
            const toolUses = Array.isArray(toolUse) ? toolUse : [toolUse];

            for (const singleToolUse of toolUses) {
              // Kiro can batch several tool calls per event. A malformed
              // entry (null, non-object, or unserializable input) must drop
              // only that entry -- a valid sibling call in the same event
              // still has to reach the client.
              if (!singleToolUse || !isObject(singleToolUse)) {
                console.error("[Kiro] dropping malformed tool call entry");
                continue;
              }

              const toolCallId = singleToolUse.toolUseId || `call_${Date.now()}`;
              const toolName = isString(singleToolUse.name) ? singleToolUse.name : "";
              const toolInput = singleToolUse.input;
              let argumentsStr;

              if (toolName === KIRO_TOOL_CALL_WRAPPER && !clientToolCall) {
                let pendingWrapper = state.pendingWrapperToolCalls.get(toolCallId);
                if (!pendingWrapper) {
                  if (state.seenToolIds.has(toolCallId)) {
                    rejectToolCall(controller, "Invalid Kiro tool_call payload: duplicate toolUseId reused by wrapper");
                    return;
                  }
                  pendingWrapper = {
                    inputBytes: 0,
                    inputText: ""
                  };
                  state.pendingWrapperToolCalls.set(toolCallId, pendingWrapper);
                }
                try {
                  appendKiroToolCallWrapperInput(pendingWrapper, toolInput);
                  argumentsStr = completeKiroToolCallWrapper(pendingWrapper);
                } catch (error) {
                  rejectToolCall(controller, error.message);
                  return;
                }
                if (argumentsStr === null) continue;
                state.pendingWrapperToolCalls.delete(toolCallId);
                emitPendingWrapper(controller, toolCallId, pendingWrapper, argumentsStr);
                continue;
              } else {
                if (state.pendingWrapperToolCalls.has(toolCallId)) {
                  rejectToolCall(controller, "Invalid Kiro tool_call payload: mixed wrapper and direct tool fragments");
                  return;
                }
                if (toolInput !== undefined) {
                  if (isString(toolInput)) {
                    argumentsStr = toolInput;
                  } else if (isObject(toolInput)) {
                    try {
                      state.toolArgsBuffered.set(toolCallId, JSON.stringify(toolInput));
                    } catch (error) {
                      console.error(`[Kiro] dropping malformed tool input: ${error.message}`);
                      continue;
                    }
                  } else {
                    continue;
                  }
                }
              }

              state.hasToolCalls = true;
              let toolIndex;
              const isNewTool = !state.seenToolIds.has(toolCallId);

              if (isNewTool) {
                toolIndex = state.toolCallIndex++;
                state.seenToolIds.set(toolCallId, toolIndex);

                const startChunk = {
                  id: responseId,
                  object: "chat.completion.chunk",
                  created,
                  model,
                  choices: [{
                    index: 0,
                    delta: {
                      ...(chunkIndex === 0 ? { role: "assistant" } : null),
                      tool_calls: [{
                        index: toolIndex,
                        id: toolCallId,
                        type: "function",
                        function: {
                          name: toolName,
                          arguments: ""
                        }
                      }]
                    },
                    finish_reason: null
                  }]
                };
                chunkIndex++;
                // Tool-only turns have no assistant text/reasoning content, so
                // without counting the name here totalContentLength stays 0
                // and the fallback usage estimate reports completion_tokens: 0.
                state.totalContentLength += toolName.length;
                controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(startChunk)}\n\n`));
              } else {
                toolIndex = state.seenToolIds.get(toolCallId);
              }

              if (argumentsStr !== undefined) {
                const argsChunk = {
                  id: responseId,
                  object: "chat.completion.chunk",
                  created,
                  model,
                  choices: [{
                    index: 0,
                    delta: {
                      tool_calls: [{
                        index: toolIndex,
                        function: {
                          arguments: argumentsStr
                        }
                      }]
                    },
                    finish_reason: null
                  }]
                };
                chunkIndex++;
                state.totalContentLength += argumentsStr.length;
                state.toolArgsEmitted.set(toolCallId, (state.toolArgsEmitted.get(toolCallId) || "") + argumentsStr);
                controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(argsChunk)}\n\n`));
              }
            }
          }

          // A terminal event is the completion boundary for nested wrapper fragments.
          if (eventType === "messageStopEvent") {
            const stopReason = normalizeKiroStopReason(event.payload?.stopReason ?? event.payload?.stop_reason);
            // Wrapper validation runs first so an invalid wrapper keeps its one-shot repair.
            if (!flushPendingWrappers(controller)) return;
            // A malformed stop is a failed turn: no buffered object arguments, finish or usage.
            if (isKiroMalformedStop(stopReason)) {
              failStream(controller, 502, "kiro_malformed_stop", "Kiro stopped with a malformed response");
              return;
            }
            if (!flushObjectToolArgs(controller)) return;
            state.rawTerminalSeen = true;
            state.stopReason = stopReason;
          }

          // Handle contextUsageEvent to extract contextUsagePercentage
          if (eventType === "contextUsageEvent" && event.payload?.contextUsagePercentage) {
            state.contextUsagePercentage = event.payload.contextUsagePercentage;
            // Mark that we received context usage event
            state.hasContextUsage = true;
          }

          // Handle meteringEvent - preserve Kiro credit usage on state.usage
          if (eventType === "meteringEvent") {
            state.hasMeteringEvent = true;
            const metering = event.payload?.meteringEvent || event.payload || {};
            const credits = metering.usage !== null && metering.usage !== undefined ?
            Number(metering.usage) : NaN;
            // Consumption is never negative; ignore malformed values
            if (Number.isFinite(credits) && credits >= 0) {
              state.usage = {
                ...(state.usage || {}),
                kiro_credits: credits,
                kiro_credit_unit: isString(metering.unit) ? metering.unit : "credit"
              };
            }
          }

          // Handle metricsEvent for token usage
          if (eventType === "metricsEvent") {
            // Extract usage data from metricsEvent payload
            const metrics = event.payload?.metricsEvent || event.payload;
            if (metrics && isObject(metrics)) {
              const inputTokens = metrics.inputTokens || 0;
              const outputTokens = metrics.outputTokens || 0;
              // ponytail: Amazon Q upstream does not expose cache fields today,
              // but pick up cache_read_input_tokens / cache_creation_input_tokens
              // if the event shape grows them so cost tracking stays accurate.
              const cachedTokens = metrics.cacheReadInputTokens || metrics.cache_read_input_tokens || 0;
              const cacheCreationInputTokens = metrics.cacheCreationInputTokens || metrics.cache_creation_input_tokens || 0;

              if (inputTokens > 0 || outputTokens > 0) {
                state.usage = {
                  ...(state.usage || {}),
                  prompt_tokens: inputTokens,
                  completion_tokens: outputTokens,
                  total_tokens: inputTokens + outputTokens
                };
                // Kiro is Claude-backed: inputTokens EXCLUDES cache (Claude convention),
                // not inclusive like OpenAI's cached_tokens. Emit cache_read_input_tokens
                // (not cached_tokens) so canonicalizeUsage takes the Claude fold path and
                // correctly adds cache back into prompt_tokens instead of undercharging.
                if (cachedTokens > 0) state.usage.cache_read_input_tokens = cachedTokens;
                if (cacheCreationInputTokens > 0) state.usage.cache_creation_input_tokens = cacheCreationInputTokens;
              }
            }
          }

          // Emit final chunk only after receiving BOTH meteringEvent AND contextUsageEvent
          if (state.rawTerminalSeen && state.hasMeteringEvent && state.hasContextUsage && !state.finishEmitted) {
            flushEmptyToolArgs(controller);
            state.finishEmitted = true;

            // Estimate tokens if not available from events. Credit-only
            // metering (kiro_credits) means we have usage but no token counts,
            // so estimate whenever token counts are absent, preserving credits.
            const hasTokenUsage = Number.isFinite(Number(state.usage?.prompt_tokens)) ||
            Number.isFinite(Number(state.usage?.completion_tokens));
            if (!hasTokenUsage) {
              // Estimate output tokens from content length
              const estimatedOutputTokens = state.totalContentLength > 0 ?
              Math.max(1, Math.floor(state.totalContentLength / 4)) :
              0;

              // The context percentage includes the response, so split its total
              // rather than adding the estimated completion a second time.
              const estimatedTotalTokens = state.contextUsagePercentage > 0 ?
              Math.floor(state.contextUsagePercentage * contextWindow / 100) :
              0;
              const estimatedInputTokens = Math.max(0, estimatedTotalTokens - estimatedOutputTokens);

              state.usage = {
                ...(state.usage || {}),
                prompt_tokens: estimatedInputTokens,
                completion_tokens: estimatedOutputTokens,
                total_tokens: estimatedInputTokens + estimatedOutputTokens,
                estimated: true
              };
            }

            const finishChunk = {
              id: responseId,
              object: "chat.completion.chunk",
              created,
              model,
              choices: [{
                index: 0,
                delta: {},
                finish_reason: kiroFinishReason(state.stopReason, { hasToolCalls: state.hasToolCalls, emittedOutput: chunkIndex > 0 })
              }]
            };

            // Include usage in final chunk if available
            if (state.usage) {
              finishChunk.usage = state.usage;
            }

            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(finishChunk)}\n\n`));
          }
        }

        if (iterations >= maxIterations) {
          console.warn("[Kiro] Max iterations reached in event parsing");
        }

        // No client chunk produced this frame — emit an SSE comment keepalive
        // so the stall watchdog sees upstream activity (ignored by parser/client).
        if (chunkIndex - bufferedFlushCount === enqueueCountBefore && !state.finishEmitted && !state.failureSeen) {
          controller.enqueue(new TextEncoder().encode(": ka\n\n"));
        }
      },

      flush(controller) {
        if (!state.failureSeen && !flushPendingWrappers(controller)) return;
        if (buffer.length > 0) {
          state.failureSeen = true;
          controller.enqueue(new TextEncoder().encode(
            `data: ${JSON.stringify(failureOutcome({ error: { message: "Kiro stream ended with a truncated EventStream frame", type: "stream_error" } }))}\n\n`
          ));
        } else if (!state.rawTerminalSeen && !state.failureSeen) {
          state.failureSeen = true;
          controller.enqueue(new TextEncoder().encode(
            `data: ${JSON.stringify(failureOutcome({ error: { message: "Kiro stream ended before messageStopEvent", type: "stream_error" } }))}\n\n`
          ));
        }

        // Emit finish only for a raw application terminal, never arbitrary EOF.
        if (state.rawTerminalSeen && !state.failureSeen && !state.finishEmitted) {
          flushEmptyToolArgs(controller);
          state.finishEmitted = true;
          const hasTokenUsage = Number.isFinite(Number(state.usage?.prompt_tokens)) ||
          Number.isFinite(Number(state.usage?.completion_tokens));
          if (!hasTokenUsage && state.totalContentLength > 0) {
            const completionTokens = Math.max(1, Math.floor(state.totalContentLength / 4));
            const totalTokens = state.contextUsagePercentage > 0 ?
            Math.floor(state.contextUsagePercentage * contextWindow / 100) :
            0;
            const promptTokens = Math.max(0, totalTokens - completionTokens);
            state.usage = {
              ...(state.usage || {}),
              prompt_tokens: promptTokens,
              completion_tokens: completionTokens,
              total_tokens: promptTokens + completionTokens,
              estimated: true
            };
          }
          const finishChunk = {
            id: responseId,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [{
              index: 0,
              delta: {},
              finish_reason: kiroFinishReason(state.stopReason, { hasToolCalls: state.hasToolCalls, emittedOutput: chunkIndex > 0 })
            }]
          };
          if (state.usage) finishChunk.usage = state.usage;
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(finishChunk)}\n\n`));
        }

        if (state.rawTerminalSeen && !state.failureSeen) {
          controller.enqueue(new TextEncoder().encode(SSE_DONE));
        }
      }
    });

    if (!response.body) {
      return new Response(JSON.stringify({ error: { message: "Kiro upstream returned no response body" } }), {
        status: 502,
        headers: { "Content-Type": "application/json" }
      });
    }
    const transformedBody = response.body.pipeThrough(transformStream);
    let transformedReader;
    const transformedStream = new ReadableStream({
      async start(controller) {
        transformedReader = transformedBody.getReader();
        try {
          for (;;) {
            const { done, value } = await transformedReader.read();
            if (done) {
              releaseReader(transformedReader);
              controller.close();
              return;
            }
            controller.enqueue(value);
            if (state.invalidToolCall) {
              controller.close();
              await cancelAndReleaseReader(transformedReader, "invalid_kiro_tool_call");
              return;
            }
          }
        } catch (error) {
          releaseReader(transformedReader);
          controller.error(error);
        }
      },
      cancel(reason) {
        return transformedReader ? cancelAndReleaseReader(transformedReader, reason) : undefined;
      }
    });

    return new Response(transformedStream, {
      status: response.status,
      statusText: response.statusText,
      headers: { ...SSE_HEADERS }
    });
  }

  async refreshCredentials(credentials, log, proxyOptions = null) {
    if (!credentials.refreshToken) return null;

    try {
      // Re-associate the stored refresh token with its AWS SSO cache entry
      // before any network I/O, so imported external_idp/IDC connections
      // missing clientId/clientSecret/tokenEndpoint/scope hit the right
      // refresh endpoint (9router PR #2615).
      const enriched = await enrichKiroCredentialsFromSsoCache(credentials, log);

      // Use centralized refreshKiroToken function (handles both AWS SSO OIDC and Social Auth)
      return await refreshKiroToken(
        enriched.refreshToken,
        enriched.providerSpecificData,
        log,
        proxyOptions
      );
    } catch (error) {
      log?.error?.("TOKEN", `Kiro refresh error: ${error.message}`);
      return null;
    }
  }
}

/**
 * Parse AWS EventStream frame
 */
function parseEventFrame(data) {
  try {
    if (!(data instanceof Uint8Array) || data.byteLength < 16) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const totalLength = view.getUint32(0, false);
    const headersLength = view.getUint32(4, false);
    if (
    totalLength !== data.byteLength ||
    headersLength > KIRO_MAX_EVENTSTREAM_HEADERS_BYTES ||
    headersLength > totalLength - 16)
    return null;
    if (view.getUint32(8, false) !== eventStreamCrc32(data.subarray(0, 8))) return null;
    if (
    view.getUint32(totalLength - 4, false) !==
    eventStreamCrc32(data.subarray(0, totalLength - 4)))
    return null;

    const headers = {};
    let offset = 12; // After prelude
    const headerEnd = 12 + headersLength;
    const decoder = new TextDecoder("utf-8", { fatal: true });

    while (offset < headerEnd) {
      const nameLen = data[offset];
      offset++;
      if (nameLen === 0 || offset + nameLen + 1 > headerEnd) return null;

      const name = decoder.decode(data.subarray(offset, offset + nameLen));
      offset += nameLen;
      if (Object.prototype.hasOwnProperty.call(headers, name)) return null;

      const headerType = data[offset];
      offset++;
      // Kiro's application headers are strings. Reject unknown encodings rather
      // than partially accepting a frame with ambiguous header boundaries.
      if (headerType !== 7 || offset + 2 > headerEnd) return null;
      const valueLen = view.getUint16(offset, false);
      offset += 2;
      if (offset + valueLen > headerEnd) return null;
      headers[name] = decoder.decode(data.subarray(offset, offset + valueLen));
      offset += valueLen;
    }
    if (offset !== headerEnd) return null;

    const payloadStart = headerEnd;
    const payloadEnd = data.length - 4; // Exclude message CRC

    let payload = null;
    if (payloadEnd > payloadStart) {
      const payloadStr = decoder.decode(data.subarray(payloadStart, payloadEnd));

      // Skip empty or whitespace-only payloads
      if (!payloadStr || !payloadStr.trim()) {
        return { headers, payload: null };
      }
      payload = JSON.parse(payloadStr);
    }

    return { headers, payload };
  } catch {
    return null;
  }
}

export default KiroExecutor;
