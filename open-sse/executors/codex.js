import { codexBillingQuotaCode } from "../shared/codexQuotaWindow.js";
import { normalizeResponsesImageReplay } from "../translator/concerns/responsesImageReplay.js";
import stagedGapGpt from "../providers/staging/gapgpt.json" with { type: "json" };
import { BaseExecutor } from "./base.js";
import { CODEX_DEFAULT_INSTRUCTIONS } from "../config/codexInstructions.js";
import { PROVIDERS } from "../config/providers.js";
import {
  refreshProviderCredentials,
  shouldRefreshCredentials } from
"../services/oauthCredentialManager.js";
import { normalizeResponsesInput, normalizeStatelessResponseInput } from "../translator/formats/responsesApi.js";
import { RESPONSES_ITEM, RESPONSES_INCLUDE, ROLE } from "../translator/schema/index.js";
import { createBudgetedImageFetcher } from "../translator/concerns/prefetch.js";
import { proxyAwareFetch, resolveProxyForRequest } from "../utils/proxyFetch.js";
import { resolveOpenAiEffort } from "../translator/concerns/thinkingUnified.js";
import { getModelUpstreamId } from "../config/providerModels.js";
import {
  CODEX_SSE_PEEK_TIMEOUT_MS,
  DEFAULT_RETRY_CONFIG,
  HTTP_STATUS,
  resolveRetryEntry } from
"../config/runtimeConfig.js";
import { CODEX_ACCOUNT_MODEL_REJECTION_TEXT } from "../config/errorConfig.js";
import { dbg } from "../utils/debugLog.js";
import { repairCodexToolHistory } from "./codexToolHistory.js";
import { readBoundedResponseText } from "../utils/error.js";
import { resolveSessionId } from "../utils/sessionManager.js";
import { stripCodexUnsupportedPatterns } from "../utils/codexToolSchema.js";
import {
  applyCodexClientIdentityHeaders,
  applyCodexClientMetadata,
  applyCodexOriginalIdentityHeaders,
  withCodexFingerprintCredentials } from
"../config/codexIdentity.js";
import { applyCodexAccountHeader } from "../shared/codexAccountId.js";
import { getCodexClientVersionFromHeaders } from "../config/codexClientVersion.js";
import { CODEX_CLI_VERSION } from "../config/appConstants.js";
import { settleProviderAttemptDispatch } from "../services/providerAttemptContext.js";
import { extractCompleteSseFrames } from "../utils/streamHelpers.js";
import { cancelAndReleaseReader, releaseReader } from "../utils/streamReader.js";

// Recognized Codex effort suffixes, lowest-to-highest. Single source of truth for
// routing normalization: transformRequest strips the suffix from the wire id.
import { isBoolean, isFunction, isNumber, isObject, isString } from "../utils/typeChecks.js";
const CODEX_EFFORT_LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const CODEX_SPARK_MODEL = "gpt-5.3-codex-spark";
const CODEX_SPARK_COMPACT_THRESHOLD = 100_000;

/**
 * Split a Codex model id into its bare upstream id and recognized effort suffix.
 * e.g. `gpt-5.5-xhigh` → `{ model: "gpt-5.5", effort: "xhigh" }`;
 * `gpt-5.5` → `{ model: "gpt-5.5", effort: null }`. A trailing segment not in
 * CODEX_EFFORT_LEVELS is part of the model id, not an effort.
 *
 * @param {unknown} modelId Candidate model id.
 * @returns {{model: string, effort: string|null}} Bare id and effort (null when absent/unrecognized).
 */
function splitCodexEffortSuffix(modelId) {
  const model = isString(modelId) ? modelId : "";
  for (const level of CODEX_EFFORT_LEVELS) {
    if (model.endsWith(`-${level}`)) {
      return { model: model.slice(0, -`-${level}`.length), effort: level };
    }
  }
  return { model, effort: null };
}

function isCodexSparkModel(model) {
  return model === CODEX_SPARK_MODEL;
}

function normalizeSparkContextManagement(value) {
  const compactThreshold = Array.isArray(value) ?
    value.find((entry) => entry?.type === "compaction")?.compact_threshold :
    undefined;
  const threshold = isNumber(compactThreshold) && Number.isFinite(compactThreshold) && compactThreshold > 0 ?
    Math.min(compactThreshold, CODEX_SPARK_COMPACT_THRESHOLD) :
    CODEX_SPARK_COMPACT_THRESHOLD;
  return [{ type: "compaction", compact_threshold: threshold }];
}

// SSE error patterns inside 200-OK bodies. Some retry same account first; capacity rotates accounts.
const CODEX_SSE_RETRY_PATTERNS = ["server_is_overloaded", "service_unavailable_error"];
const CODEX_SSE_CONTEXT_OVERFLOW_PATTERNS = [
"exceeds the context window",
"maximum context length",
"context_length_exceeded"];

const CODEX_SSE_FAILURE_EVENTS = new Set(["error", "failed", "response.failed"]);

const CODEX_SSE_ACCOUNT_FALLBACK_PATTERNS = ["selected model is at capacity", "model_at_capacity"];
const CODEX_SSE_USER_OUTPUT_EVENTS = new Set([
"response.output_text.delta",
"response.function_call_arguments.delta",
"response.reasoning_text.delta",
"response.reasoning_summary_text.delta"]
);
const CODEX_SSE_PEEK_BYTES = 256 * 1024;
const CODEX_MODEL_CAPACITY_MESSAGE = "Selected model is at capacity. Please try a different model.";
// Codex sometimes disguises an overload as a successful output_text stream (#3232).
const CODEX_OVERLOADED_OUTPUT_MESSAGE = "Our servers are currently overloaded. Please try again later.";
const CODEX_PRIORITY_SHORT_CONTEXT_LIMIT = 272_000;
const CODEX_PRIORITY_ESTIMATED_INPUT_LIMIT = 256_000;
const CODEX_TOKEN_PART_PATTERN = /[A-Za-z0-9_]+|\s+|[^\sA-Za-z0-9_]/g;

// Responses Lite transport: official codex CLI exec subagents send this opt-in
// header plus a slim metadata envelope. Forward the contract verbatim only when
// the client opted in, scoped to the immutable request-local context so
// concurrent requests never leak headers across shared credentials.
const CODEX_RESPONSES_LITE_HEADER = "x-openai-internal-codex-responses-lite";
const CODEX_LITE_METADATA_HEADERS = [
"openai-beta",
"x-client-request-id",
"x-codex-beta-features",
"x-codex-installation-id",
"x-codex-parent-thread-id",
"x-codex-turn-metadata",
"x-codex-turn-state",
"x-codex-window-id",
"x-openai-memgen-request",
"x-openai-subagent",
"x-responsesapi-include-timing-metrics"];

// Apply Codex transport-level effort aliases after model-aware semantic resolution.
// Official openai/codex serializes semantic Ultra as Max for requests; other efforts identity-map.
// Upstream provenance: decolua/9router#2523 — aliases are matched case-sensitively (no
// toLowerCase), so an unknown uppercase effort (e.g. "ULTRA") is never promoted to a wire alias.
function resolveCodexWireEffort(effort, config) {
  const aliases = config?.quirks?.reasoningEffortAliases;
  if (!aliases || effort == null) return effort;
  return aliases[effort] ?? effort;
}

/** Codex rejects `content` on an `additional_tools` input item (decolua/9router#2796). */
function stripAdditionalToolsContent(input) {
  if (!Array.isArray(input)) return input;
  return input.map((item) => {
    if (item?.type !== "additional_tools" || !("content" in item)) return item;
    const { content, ...envelope } = item;
    return envelope;
  });
}

function estimateCodexInputTokens(body, stopAt = Number.POSITIVE_INFINITY) {
  let json;
  try {
    json = JSON.stringify(body);
  } catch {
    return 0;
  }

  // ponytail: Codex sends no input-token count; replace this lexical estimate when one becomes available.
  let tokens = 0;
  for (const match of json.matchAll(CODEX_TOKEN_PART_PATTERN)) {
    const part = match[0];
    tokens += /^[A-Za-z0-9_\s]/.test(part) ? Math.ceil(part.length / 4) : 1;
    if (tokens >= stopAt) return tokens;
  }
  return tokens;
}

const CODEX_LITE_METADATA_MAX_BYTES = 16_384;
const CODEX_LITE_USER_AGENT_RE = /^codex(?:_cli_rs|_exec|-cli)\//i;
const CODEX_LITE_ORIGINATOR_RE = /^[A-Za-z0-9_.-]{1,128}$/;

/**
 * Whether the inbound request opted into the Codex Responses Lite transport.
 * The client sets the `x-openai-internal-codex-responses-lite` header to the
 * literal string `"true"`; the comparison is case-insensitive and tolerates
 * surrounding whitespace. Missing header or any other value means "off".
 *
 * @param {object} [requestContext] Immutable per-request context carrying `clientHeaders`.
 * @returns {boolean} `true` when Responses Lite is explicitly requested.
 */
function usesResponsesLite(requestContext) {
  const value = requestContext?.clientHeaders?.[CODEX_RESPONSES_LITE_HEADER];
  return String(value || "").trim().toLowerCase() === "true";
}

/**
 * Forward the Responses Lite allowlist onto an outbound `headers` object.
 * No-op unless {@link usesResponsesLite} is true for the request, so the
 * lite transport never leaks onto ordinary requests. Copies the marker header,
 * allowlisted metadata headers (skipped when absent, non-string, or over the
 * length cap), and forwards the Codex CLI `User-Agent` / `originator` only when
 * they match the expected shapes. Mutates `headers` in place.
 *
 * @param {Record<string, string>} headers Destination headers object to populate.
 * @param {object} [requestContext] Immutable per-request context carrying `clientHeaders`.
 * @returns {void}
 */
function copyResponsesLiteHeaders(headers, requestContext) {
  if (!usesResponsesLite(requestContext)) return;
  const clientHeaders = requestContext?.clientHeaders || {};
  headers[CODEX_RESPONSES_LITE_HEADER] = "true";

  for (const name of CODEX_LITE_METADATA_HEADERS) {
    const value = clientHeaders[name];
    if (isString(value) && value && value.length <= CODEX_LITE_METADATA_MAX_BYTES) {
      headers[name] = value;
    }
  }

  const userAgent = clientHeaders["user-agent"];
  if (isString(userAgent) && CODEX_LITE_USER_AGENT_RE.test(userAgent)) {
    headers["User-Agent"] = userAgent;
  }

  const originator = clientHeaders.originator;
  if (isString(originator) && CODEX_LITE_ORIGINATOR_RE.test(originator)) {
    headers.originator = originator;
  }
}

// Compact (/responses/compact) uses a unary JSON contract — narrower allowlist,
// no stream/store/include fields — distinct from streaming Responses.
const COMPACT_API_ALLOWLIST = new Set([
"model", "input", "instructions", "tools", "parallel_tool_calls", "reasoning",
"service_tier", "prompt_cache_key", "text"]
);

/**
 * Canonicalize an SSE event name for case-insensitive comparison.
 * Non-string inputs collapse to the empty string rather than throwing.
 *
 * @param {unknown} value Raw `event` field (or payload `type`/`event`) value.
 * @returns {string} Trimmed, lowercased name, or `""` for non-strings.
 */
function normalizeEventName(value) {
  return isString(value) ? value.trim().toLowerCase() : "";
}

/**
 * Recognize explicit error event names.
 * Matches the bare `error` event and any name ending with `.error`
 * (e.g. `response.error`).
 *
 * @param {unknown} value Candidate event name (raw `event`/`type` field).
 * @returns {boolean} `true` when the value names an explicit error event.
 */
function isExplicitErrorEvent(value) {
  const name = normalizeEventName(value);
  return name === "error" || name.endsWith(".error");
}

/**
 * Return the first `patterns` entry that appears as a substring of any value.
 * Comparison is case-insensitive; `values` are coerced to strings so `null` /
 * `undefined` entries simply never match. Used to classify an SSE error frame
 * as retryable vs account-rotating from a list of message substrings.
 *
 * @param {unknown[]} values Candidate strings to search (e.g. error messages).
 * @param {string[]} patterns Lowercased substrings to look for, in priority order.
 * @returns {string|null} The matching pattern, or `null` when none match.
 */
function firstPattern(values, patterns) {
  const lowered = values.map((value) => String(value || "").toLowerCase());
  return patterns.find((pattern) => lowered.some((value) => value.includes(pattern))) || null;
}

/** Empty model-authored announcements carry no generated text or tool arguments. */
function codexEmptyBootstrapAnnouncement(name, payload) {
  const emptyPart = (part) => part && ["output_text", "summary_text", "text", "reasoning_text"].includes(part.type) &&
    (part.text == null || part.text === "");
  if (["response.content_part.added", "response.reasoning_summary_part.added"].includes(name)) return emptyPart(payload?.part);
  if (name !== "response.output_item.added") return false;
  const item = payload?.item;
  if (!item || !["message", "reasoning", "function_call", "custom_tool_call"].includes(item.type)) return false;
  if ([item.arguments, item.input, item.encrypted_content].some(value => value != null && value !== "")) return false;
  return [item.content, item.summary].every(parts => parts == null || (Array.isArray(parts) && parts.every(emptyPart)));
}

/**
 * Parse and classify one complete SSE frame, including terminal Codex context
 * overflow failures from decolua/9router#3386. Incomplete data never reaches
 * this seam; {@link extractCompleteSseFrames} retains it as a remainder.
 */
function classifyCodexSseFrame(frame) {
  let eventName = "";
  const dataLines = [];
  for (const rawLine of String(frame || "").split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith(":")) continue;
    const colon = rawLine.indexOf(":");
    const field = colon === -1 ? rawLine : rawLine.slice(0, colon);
    let value = colon === -1 ? "" : rawLine.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") eventName = normalizeEventName(value);
    if (field === "data") dataLines.push(value);
  }

  const data = dataLines.join("\n");
  let payload = null;
  if (data && data !== "[DONE]") {
    try {payload = JSON.parse(data);} catch {/* explicit text error events are handled below */}
  }

  const payloadType = normalizeEventName(payload?.type);
  const payloadEvent = normalizeEventName(payload?.event);
  const userOutput = CODEX_SSE_USER_OUTPUT_EVENTS.has(eventName) ||
  CODEX_SSE_USER_OUTPUT_EVENTS.has(payloadType) ||
  CODEX_SSE_USER_OUTPUT_EVENTS.has(payloadEvent);
  // An empty delta commits nothing, and response.failed may follow it (decolua/9router#4373).
  if (userOutput && payload?.delta === "") return { userOutput: false, kind: null, matched: null, message: null };
  if (userOutput) {
    const isOutputTextDelta = eventName === "response.output_text.delta" ||
    payloadType === "response.output_text.delta" ||
    payloadEvent === "response.output_text.delta";
    const delta = isOutputTextDelta && isString(payload?.delta) ? payload.delta : null;
    return { userOutput: true, kind: null, matched: null, message: null, delta };
  }

  const errorObjects = [payload?.error, payload?.response?.error].
  filter((value) => value && isObject(value) && !Array.isArray(value));
  const responseStatus = normalizeEventName(payload?.response?.status);
  const failureEvent = CODEX_SSE_FAILURE_EVENTS.has(eventName) ||
  CODEX_SSE_FAILURE_EVENTS.has(payloadType) ||
  CODEX_SSE_FAILURE_EVENTS.has(payloadEvent) ||
  CODEX_SSE_FAILURE_EVENTS.has(responseStatus);
  const explicitError = failureEvent ||
  isExplicitErrorEvent(payloadType) ||
  isExplicitErrorEvent(payloadEvent) ||
  errorObjects.length > 0;
  if (!explicitError) {
    // Quota bootstrap uses a closed preamble list: unknown events may already
    // represent hosted tool side effects and must commit the selected account.
    const name = payloadType || eventName;
    const preamble = ["response.created", "response.in_progress", "codex.rate_limits", "codex.response.metadata", "response.metadata", "keepalive"].includes(name);
    const heartbeat = !data.trim();
    return { userOutput: false, kind: null, matched: null, message: null, bootstrapCommitted: !preamble && !heartbeat && !codexEmptyBootstrapAnnouncement(name, payload) };
  }

  const values = [];
  for (const error of errorObjects) {
    values.push(error.code, error.type, error.message);
  }
  if (payload && isObject(payload) && !Array.isArray(payload)) {
    values.push(payload.code, payload.type, payload.message);
  } else if (eventName === "error") {
    values.push(data);
  }

  const message = errorObjects.find((error) => isString(error.message))?.message || (
  isString(payload?.message) ? payload.message : null) || (
  eventName === "error" && data ? data : null);
  const quotaCode = codexBillingQuotaCode(payload);
  if (quotaCode) return { userOutput: false, kind: "quota", matched: quotaCode, message };
  const contextMatch = (failureEvent || errorObjects.length > 0) &&
  firstPattern(values, CODEX_SSE_CONTEXT_OVERFLOW_PATTERNS);
  if (contextMatch) return { userOutput: false, kind: "context", matched: contextMatch, message };

  // OmniRoute #19487: only an explicit failed response with a structured error
  // message routes the overload phrase to the existing account fallback.
  const failedResponse = [eventName, payloadType, payloadEvent].includes("response.failed");
  const failedOverload = failedResponse && firstPattern(
    errorObjects.map((error) => error.message), ["currently overloaded"]
  );
  const accountMatch = failedOverload || firstPattern(values, CODEX_SSE_ACCOUNT_FALLBACK_PATTERNS);
  if (accountMatch) return { userOutput: false, kind: "account", matched: accountMatch, message };

  // decolua/9router#4381: the account cannot serve this model, so retrying it is useless.
  const modelMatch = firstPattern(values, CODEX_ACCOUNT_MODEL_REJECTION_TEXT);
  if (modelMatch) return { userOutput: false, kind: "model", matched: modelMatch, message };

  const retryMatch = firstPattern(values, CODEX_SSE_RETRY_PATTERNS);
  if (retryMatch) return { userOutput: false, kind: "retry", matched: retryMatch, message };
  return { userOutput: false, kind: null, matched: null, message };
}


// Hosted tool types that Codex/OpenAI Responses executes server-side
const CODEX_HOSTED_TOOL_TYPES = new Set([
"image_generation", "web_search", "web_search_preview", "file_search",
"computer", "computer_use_preview", "code_interpreter", "mcp", "local_shell",
"tool_search"]
);

// Responses-native freeform tools carry a name plus format payload and must pass through intact.
const CODEX_PASSTHROUGH_TOOL_TYPES = new Set(["custom"]);

// Allowlist of fields accepted by Codex Responses API — anything else is stripped
const RESPONSES_API_ALLOWLIST = new Set([
"model", "input", "instructions", "tools", "tool_choice", "parallel_tool_calls", "stream", "store",
"reasoning", "service_tier", "include", "prompt_cache_key", "client_metadata",
"text", "context_management"]
);

// Convert role=system → role=developer in body.input (keeps content in cacheable prefix)
function convertSystemToDeveloperRole(body) {
  if (!Array.isArray(body.input)) return;
  for (const item of body.input) {
    if (!item || !isObject(item) || Array.isArray(item)) continue;
    const isSystemMsg = item.role === "system" && (!item.type || item.type === "message");
    if (isSystemMsg) item.role = "developer";
  }
}

// Legacy `{role, content: "text"}` items reach Codex /responses without the
// message type or typed parts it expects, so repair only role-bearing messages.
// Tool calls, reasoning and already-typed content pass through (upstream #3361).
function normalizeCodexMessageItems(body) {
  if (!Array.isArray(body.input)) return;
  body.input = body.input.map((item) => {
    if (!item || !isObject(item) || Array.isArray(item) || !item.role) return item;
    if (item.type && item.type !== RESPONSES_ITEM.MESSAGE) return item;
    const message = { ...item, type: RESPONSES_ITEM.MESSAGE };
    if (!isString(item.content)) return message;
    const partType = item.role === ROLE.ASSISTANT ? RESPONSES_ITEM.OUTPUT_TEXT : RESPONSES_ITEM.INPUT_TEXT;
    return { ...message, content: [{ type: partType, text: item.content }] };
  });
}

// Assistant history in the Responses API must use `output_text` (or `refusal`),
// never `input_text` (which is user-only). codex-cli replays assistant turns as
// `input_text` (or legacy `text`); normalize them so the Codex/OpenAI backend
// accepts the replay. Applies to every Codex model id (bare or prefixed) — the
// wire contract is model-agnostic. User and function items are untouched.
// Upstream provenance: diegosouzapw/OmniRoute#6932.
function normalizeCodexAssistantHistory(body) {
  if (!Array.isArray(body.input)) return;
  for (const item of body.input) {
    if (!item || !isObject(item) || Array.isArray(item)) continue;
    if (item.role !== "assistant" || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (!part || !isObject(part) || Array.isArray(part)) continue;
      if (part.type === "input_text" || part.type === "text") {
        part.type = "output_text";
        delete part.annotations;
        delete part.logprobs;
        delete part.obfuscation;
      }
    }
  }
}


// Flatten Chat-Completions tool shape into Responses flat format + filter unsupported tools
function normalizeCodexTools(body, { dropFreePlanImageGeneration = false } = {}) {
  if (!Array.isArray(body.tools)) return;
  const explicitImageChoice = isObject(body.tool_choice) && !Array.isArray(body.tool_choice) &&
    body.tool_choice.type === "image_generation";
  const requiredImageOnlyChoice = body.tool_choice === "required" &&
    body.tools.some((tool) => isObject(tool) && !Array.isArray(tool) && tool.type === "image_generation") &&
    !body.tools.some((tool) => {
      if (!tool || !isObject(tool) || Array.isArray(tool) || tool.type === "image_generation") return false;
      const type = isString(tool.type) ? tool.type : "";
      if (type === "function") {
        const fn = tool.function && isObject(tool.function) && !Array.isArray(tool.function) ? tool.function : null;
        return isString(tool.name) && tool.name.trim() !== "" || isString(fn?.name) && fn.name.trim() !== "";
      }
      if (type === "namespace") return Array.isArray(tool.tools) && tool.tools.some((subtool) => isString(subtool?.name) && subtool.name.trim() !== "");
      return CODEX_PASSTHROUGH_TOOL_TYPES.has(type) ||
        CODEX_HOSTED_TOOL_TYPES.has(type) && !tool.function && !isString(tool.name);
    });
  const preserveImageGeneration = explicitImageChoice || requiredImageOnlyChoice;
  const validNames = new Set();
  const tools = [];
  for (let tool of body.tools) {
    if (!tool || !isObject(tool) || Array.isArray(tool)) continue;
    const type = isString(tool.type) ? tool.type : "";
    // Codex CLI injects this optional hosted declaration into routine text chat.
    // Keep it when the caller explicitly selects it, or requires tools and it is
    // the sole executable option, so the choice never loses its declaration.
    if (dropFreePlanImageGeneration && type === "image_generation" && !preserveImageGeneration) continue;
    if (type === "namespace") {
      if (Array.isArray(tool.tools)) {
        let subtools = tool.tools;
        for (let index = 0; index < tool.tools.length; index++) {
          const subtool = tool.tools[index];
          const name = isString(subtool?.name) ? subtool.name.trim().slice(0, 128) : "";
          if (name) validNames.add(name);
          if (!subtool?.parameters || !isObject(subtool.parameters) || Array.isArray(subtool.parameters)) continue;
          const parameters = stripCodexUnsupportedPatterns(subtool.parameters);
          if (parameters === subtool.parameters) continue;
          if (subtools === tool.tools) subtools = tool.tools.slice();
          subtools[index] = { ...subtool, parameters };
        }
        if (subtools !== tool.tools) tool = { ...tool, tools: subtools };
      }
      tools.push(tool);
      continue;
    }
    if (type !== "function") {
      if (CODEX_PASSTHROUGH_TOOL_TYPES.has(type) || CODEX_HOSTED_TOOL_TYPES.has(type) && !tool.function && !isString(tool.name)) {
        tools.push(tool);
      }
      continue;
    }
    const fn = tool.function && isObject(tool.function) && !Array.isArray(tool.function) ? tool.function : null;
    const rawName = isString(tool.name) ? tool.name : isString(fn?.name) ? fn.name : "";
    const name = rawName.trim();
    if (!name) continue;
    const description = isString(tool.description) ? tool.description : isString(fn?.description) ? fn.description : "";
    const parameters = tool.parameters && isObject(tool.parameters) && !Array.isArray(tool.parameters) ?
    tool.parameters :
    fn?.parameters && isObject(fn.parameters) && !Array.isArray(fn.parameters) ? fn.parameters : { type: "object", properties: {} };
    // Preserve an explicit strict flag (flat or nested under .function) across the
    // in-place rewrite below; leave it unset when the caller never set one.
    const strict = isBoolean(tool.strict) || tool.strict === null ? tool.strict : fn?.strict;
    // Responses function declarations preserve only explicit boolean deferred-loading metadata.
    const deferLoading = isBoolean(tool.defer_loading) ? tool.defer_loading : fn?.defer_loading;
    for (const k of Object.keys(tool)) delete tool[k];
    tool.type = "function";
    if (isBoolean(strict) || strict === null) tool.strict = strict;
    if (isBoolean(deferLoading)) tool.defer_loading = deferLoading;
    tool.name = name.slice(0, 128);
    if (description) tool.description = description;
    tool.parameters = stripCodexUnsupportedPatterns(parameters);
    validNames.add(name);
    tools.push(tool);
  }
  body.tools = tools;
  // Drop tool_choice if it references an unknown function name
  if (body.tool_choice && isObject(body.tool_choice) && !Array.isArray(body.tool_choice)) {
    if (body.tool_choice.type === "function") {
      const rawName = body.tool_choice.name ?? body.tool_choice.function?.name;
      const n = isString(rawName) ? rawName.trim() : "";
      if (!n || !validNames.has(n)) delete body.tool_choice;
      else body.tool_choice = { type: "function", name: n };
    }
  }
}

// Resolve prompt-cache session id: client session → conversation anchor → assistant-text-hash → workspaceId → connection
function resolveCacheSessionId(body, credentials, requestContext = null) {
  return resolveSessionId({
    headers: requestContext?.clientHeaders || credentials?.rawHeaders,
    body,
    connectionId: credentials?.connectionId,
    workspaceId: credentials?.providerSpecificData?.workspaceId,
    scope: "codex"
  });
}

function cloneRequestBody(body) {
  if (!body || !isObject(body)) return body;
  return structuredClone(body);
}

// Image fetches follow the connection's egress route; strictProxy fails closed.
function createProxiedImageFetcher(proxyOptions) {
  return (url, init) => {
    // GET is explicit: the DNS-bypass transport defaults to POST.
    const options = { ...init, method: "GET" };
    // A relay dials its own host, so the dispatcher pinned to the image host must not apply.
    if (resolveProxyForRequest(url, proxyOptions).source === "relay") delete options.dispatcher;
    return proxyAwareFetch(url, options, proxyOptions);
  };
}

function abortReason(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  return new DOMException("The operation was aborted", "AbortError");
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortReason(signal);
}

function waitForRetry(delayMs, signal) {
  throwIfAborted(signal);
  if (delayMs <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener?.("abort", onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", onAbort);
      reject(abortReason(signal));
    };
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}


function peekTimeoutError() {
  const error = new Error("Codex SSE prefix timeout");
  error.name = "TimeoutError";
  return error;
}

async function readBeforeDeadline(reader, { signal = null, deadlineAt }) {
  throwIfAborted(signal);
  const remaining = deadlineAt - Date.now();
  if (remaining <= 0) throw peekTimeoutError();
  let timer = null;
  let onAbort = null;
  try {
    return await Promise.race([
    reader.read(),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(peekTimeoutError()), remaining);
      if (signal) {
        onAbort = () => reject(abortReason(signal));
        signal.addEventListener("abort", onAbort, { once: true });
      }
    })]
    );
  } finally {
    if (timer) clearTimeout(timer);
    if (onAbort) signal?.removeEventListener?.("abort", onAbort);
  }
}

/** Replay consumed bytes under backpressure, then continue the same reader. */
function createReplayBody(reader, chunks, terminalError = null) {
  let index = 0;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    releaseReader(reader);
  };

  return new ReadableStream({
    async pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(chunks[index++]);
        return;
      }
      if (terminalError) {
        finish();
        controller.error(terminalError);
        return;
      }
      try {
        const { done, value } = await reader.read();
        if (done) {
          finish();
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        finish();
        controller.error(error);
      }
    },
    async cancel(reason) {
      if (finished) return;
      finished = true;
      try {await reader.cancel(reason);} finally {releaseReader(reader);}
    }
  });
}

// Codex sometimes rejects a request whose historical reasoning item carries an
// `encrypted_content` blob it can no longer verify (cache/account boundary),
// returning 400 invalid_encrypted_content. Detect that exact failure so the
// executor can retry ONCE with the bad encrypted reasoning stripped (#2667).
export async function isInvalidEncryptedContentResponse(response) {
  if (response?.status !== HTTP_STATUS.BAD_REQUEST || !isFunction(response.clone)) return false;
  try {
    // Bounded: an over-cap or stalled error body reads as "" and is not this refusal.
    const payload = JSON.parse(await readBoundedResponseText(response.clone()));
    const error = payload?.error || payload;
    if (error?.code === "invalid_encrypted_content") return true;
    const message = isString(error?.message) ? error.message.toLowerCase() : "";
    return message.includes("encrypted content") && (
    message.includes("could not be verified") || message.includes("could not be decrypted or parsed"));
  } catch {
    return false;
  }
}

// Drop the unverifiable encrypted_content from reasoning items; keep the item
// only when it still carries a usable summary/content, else remove it entirely.
function removeInvalidEncryptedReasoning(body) {
  if (!Array.isArray(body?.input)) return 0;
  let removed = 0;
  body.input = body.input.filter((item) => {
    if (!item || item.type !== "reasoning" || !Object.hasOwn(item, "encrypted_content")) return true;
    delete item.encrypted_content;
    removed++;
    const hasSummary = Array.isArray(item.summary) ? item.summary.length > 0 : Boolean(item.summary);
    const hasContent = Array.isArray(item.content) ? item.content.length > 0 : Boolean(item.content);
    return hasSummary || hasContent;
  });
  return removed;
}

// Grok Build reasoning items carry UUID-shaped ids (`rs_<uuid>`); OpenAI's own
// are `rs_<hex>` without dashes. A UUID-shaped id is therefore local format
// evidence that another provider sealed the item. Codex cannot decrypt a
// foreign blob and rejects the whole request with 400 invalid_encrypted_content,
// so a combo that fell back to Grok keeps falling back on every later turn.
// Upstream provenance: decolua/9router#5141.
//
// Only the id shape is inspected. The blob is opaque ciphertext, so reasoning
// whose provenance cannot be established locally (no id, or an id this fork
// does not recognize) is preserved, and the one-shot invalid_encrypted_content
// recovery below still handles a stale OpenAI-sealed blob.
const FOREIGN_REASONING_ID = /^rs_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Drop reasoning items another provider sealed, before the replayed item ids
 * are normalized away. Messages, tool calls, and reasoning of unknown
 * provenance are untouched. Returns the number of dropped items.
 */
export function dropForeignReasoningItems(body) {
  if (!Array.isArray(body?.input)) return 0;
  const before = body.input.length;
  body.input = body.input.filter((item) => !(
    isObject(item) &&
    !Array.isArray(item) &&
    item.type === "reasoning" &&
    isString(item.id) &&
    FOREIGN_REASONING_ID.test(item.id)
  ));
  return before - body.input.length;
}

// Report the *effective* service tier — the transformed body may have been
// normalized (fast→priority) or stripped entirely for long contexts, so the
// tier the client requested is not necessarily what upstream received (#3316).
export function formatCodexTierLog(model, transformedBody) {
  const effectiveTier = transformedBody?.service_tier || "default";
  return `CODEX | ${model} | TIER:${effectiveTier}`;
}

function codexSseErrorResponse(status, message) {
  return new Response(JSON.stringify({
    error: {
      message,
      type: status >= 500 ? "server_error" : "invalid_request_error",
      code: status === HTTP_STATUS.PAYLOAD_TOO_LARGE ?
      "context_length_exceeded" :
      status === HTTP_STATUS.SERVICE_UNAVAILABLE ? "service_unavailable" : "upstream_error"
    }
  }), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

/**
 * Codex Executor - handles OpenAI Codex API (Responses API format)
 * Automatically injects default instructions if missing
 */
export class CodexExecutor extends BaseExecutor {
  constructor(providerId = "codex") {
    super(providerId, PROVIDERS[providerId] || (providerId === "gapgpt" ? stagedGapGpt.transport : undefined));
  }

  /**
   * Add Codex identity headers from immutable request-local context.
   */
  buildHeaders(credentials, stream = true, requestContext = null) {
    const headers = super.buildHeaders(credentials, this.provider !== "codex" && this.config.forceStream ? true : stream);
    // Third-party Responses credentials must never inherit ChatGPT account identity.
    if (this.provider !== "codex") return headers;
    headers["session_id"] = requestContext?.sessionId || credentials?.connectionId || "default";
    // Identify client type to Codex backend (matches official codex CLI)
    if (!headers["originator"]) headers["originator"] = "codex_cli_rs";
    // Forward the caller's own Codex CLI version (Version header + matching
    // User-Agent) when it sent one, instead of always clamping to our pin —
    // OpenAI gates some models on client version. Falls back to the pin.
    const callerVersion = getCodexClientVersionFromHeaders(requestContext?.clientHeaders);
    const wireVersion = callerVersion || CODEX_CLI_VERSION;
    headers["Version"] = wireVersion;
    headers["User-Agent"] = `codex_cli_rs/${wireVersion}`;
    // Responses Lite transport: forward the opt-in header + slim metadata
    // envelope from the immutable request context (never from shared credentials).
    copyResponsesLiteHeaders(headers, requestContext);
    // are configured. OAuth import stores ChatGPT account ID as chatgptAccountId;
    // older/custom rows may use workspaceId/accountId. Prefer explicit workspaceId
    // but fall back to chatgptAccountId/accountId so requests don't cross-bind to
    // the wrong OpenAI account and surface as token_invalid after adding another account.
    applyCodexAccountHeader(headers, credentials?.providerSpecificData, "ChatGPT-Account-ID", credentials?.idToken);
    // Converge Codex OAuth requests onto an account-scoped identity so the caller's
    // own client identity does not leak upstream; respects codexFingerprintMode.
    const identity = credentials?.providerSpecificData?.codexClientIdentity;
    if (identity) {
      applyCodexClientIdentityHeaders(headers, identity);
    } else {
      const original = credentials?.providerSpecificData?.codexOriginalIdentityHeaders;
      if (original) applyCodexOriginalIdentityHeaders(headers, original);
    }
    return headers;
  }

  buildUrl(model, stream, urlIndex = 0, credentials = null, requestContext = null) {
    if (this.provider === "gapgpt") return stagedGapGpt.transport.baseUrl;
    const base = super.buildUrl(model, stream, urlIndex, credentials);
    return requestContext?.compact ? `${base}/compact` : base;
  }

  /**
   * Reactive/proactive refresh through the shared credential manager.
   *
   * @param {object} credentials - Selected connection credentials.
   * @param {object|null} log
   * @param {object|null} [proxyOptions] - The request's selected egress route.
   * @param {object} [options] - Core caller options, forwarded unchanged as the
   *   manager's fifth argument. `options.runtime` carries the app callbacks; a
   *   persisted Codex grant needs `claimCodexRefreshAttempt` there and fails
   *   closed (no exchange) without it.
   * @returns {Promise<object|null>}
   */
  async refreshCredentials(credentials, log, proxyOptions = null, options = {}) {
    if (!credentials?.refreshToken) return null;
    return refreshProviderCredentials(this.provider, credentials, log, proxyOptions, options);
  }

  needsRefresh(credentials) {
    return shouldRefreshCredentials(this.provider, credentials);
  }

  /**
   * Prefetch remote image URLs and inline them as base64 data URIs.
   * Runs before execute() because Codex backend cannot fetch remote images.
   * Fetches sequentially within the shared per-request image count and byte caps;
   * images beyond them, or after the signal aborts, keep their URL.
   * Mutates body.input in place.
   */
  async prefetchImages(body, { signal, proxyOptions } = {}) {
    if (!Array.isArray(body?.input)) return;
    body.input = body.input.map((item) => item?.role === "assistant" ? normalizeResponsesImageReplay([item])[0] : item);
    const fetchImage = createBudgetedImageFetcher({
      timeoutMs: 15000,
      signal,
      ...(proxyOptions && { fetcher: createProxiedImageFetcher(proxyOptions) })
    });
    for (const item of body.input) {
      if (!Array.isArray(item.content)) continue;
      const content = [];
      for (const c of item.content) {
        const isNative = c.type === RESPONSES_ITEM.INPUT_IMAGE;
        if (!isNative && c.type !== "image_url") {
          content.push(c);
          continue;
        }
        const url = isString(c.image_url) ? c.image_url : c.image_url?.url;
        if (!url || isNative && url.startsWith("data:")) {
          content.push(c);
          continue;
        }
        // Non-HTTP values are never fetched and must not use up the allowance.
        const fetched = /^https?:\/\//i.test(url) ? await fetchImage(url) : null;
        const imageUrl = fetched?.url || url;
        content.push(isNative ?
          { ...c, image_url: imageUrl } :
          { type: "input_image", image_url: imageUrl, detail: c.image_url?.detail || "auto" });
      }
      item.content = content;
    }
  }

  async execute(args) {
    if (this.provider === "gapgpt") {
      const transport = args.credentials?.runtimeTransport;
      if ((transport?.baseUrl && transport.baseUrl !== stagedGapGpt.transport.baseUrl) ||
          (transport?.headers && Object.entries(transport.headers).some(([key, value]) =>
            key !== "originator" || value !== "codex_cli_rs"))) {
        throw new Error("GapGPT transport overrides are unsupported");
      }
    }
    // GapGPT bearer credentials belong only to its fixed origin. CONNECT proxies
    // preserve that destination; HTTP relays receive the headers themselves.
    if (this.provider === "gapgpt" && args.proxyOptions?.vercelRelayUrl) {
      throw new Error("GapGPT does not support HTTP relay routing");
    }
    const requestBody = cloneRequestBody(args.body) || {};
    const legacyCompact = requestBody?._compact === true;
    delete requestBody._compact;
    const hasSearchHistory = Array.isArray(requestBody.input) && requestBody.input.some((item) => item?.type === "web_search_call");
    const clientHeaders = hasSearchHistory && usesResponsesLite(args.requestContext) ?
      { ...args.requestContext.clientHeaders, [CODEX_RESPONSES_LITE_HEADER]: "false" } : args.requestContext?.clientHeaders;
    const requestContext = Object.freeze({
      ...(args.requestContext || {}),
      clientHeaders,
      compact: args.requestContext?.compact === true || legacyCompact,
      sessionId: args.requestContext?.sessionId ||
      resolveCacheSessionId(requestBody, args.credentials, args.requestContext)
    });
    const credentials = this.provider !== "codex" ? args.credentials : withCodexFingerprintCredentials(
      args.credentials,
      requestContext.clientHeaders,
      requestContext.compact ? "/compact" : null
    );

    const imgCount = Array.isArray(requestBody.input) ? requestBody.input.reduce((n, it) => n + (Array.isArray(it.content) ? it.content.filter((c) => c.type === "image_url" || c.type === RESPONSES_ITEM.INPUT_IMAGE).length : 0), 0) : 0;
    const inputLen = Array.isArray(requestBody.input) ? requestBody.input.length : 0;
    dbg("CODEX", `execute start | inputItems=${inputLen} | images=${imgCount}`);
    if (imgCount > 0) {
      const t0 = Date.now();
      await this.prefetchImages(requestBody, { signal: args.signal, proxyOptions: args.proxyOptions });
      dbg("CODEX", `prefetchImages done | ${Date.now() - t0}ms`);
    } else {
      await this.prefetchImages(requestBody, { signal: args.signal, proxyOptions: args.proxyOptions });
    }

    // Reuses 503 retry config — same semantic: upstream temporarily unavailable.
    // Each attempt receives a fresh body because BaseExecutor transforms in place.
    const retryConfig = { ...DEFAULT_RETRY_CONFIG, ...this.config.retry };
    const { attempts, delayMs } = resolveRetryEntry(retryConfig[HTTP_STATUS.SERVICE_UNAVAILABLE]);
    let attempt = 0;
    let encryptedRecoveryAttempted = false;
    // Reasoning ciphertext is bound to the account that made it. After a rotation the new
    // account would answer 400 invalid_encrypted_content, so drop it before the first send.
    if (requestContext.accountSwitched) removeInvalidEncryptedReasoning(requestBody);
    let tierLogged = false;
    while (true) {
      throwIfAborted(args.signal);
      const result = await super.execute({
        ...args,
        credentials,
        body: cloneRequestBody(requestBody),
        requestContext
      });
      // Surface the effective tier once per request (#3316).
      if (!tierLogged) {
        args.log?.info?.("TIER", formatCodexTierLog(args.model, result.transformedBody));
        tierLogged = true;
      }
      // One-shot recovery: on a 400 invalid_encrypted_content, strip the
      // unverifiable encrypted reasoning and retry the SAME account once (#2667).
      if (!encryptedRecoveryAttempted && (await isInvalidEncryptedContentResponse(result.response))) {
        const removed = removeInvalidEncryptedReasoning(requestBody);
        if (removed > 0) {
          encryptedRecoveryAttempted = true;
          args.log?.warn?.("RETRY", `CODEX | invalid encrypted reasoning; retrying same account without ${removed} encrypted item(s)`);
          continue;
        }
      }
      let peek;
      try {
        peek = await this._peekSseTransientError(result.response, args.signal);
      } catch (error) {
        const reason = error?.name === "AbortError" ?
        "abort" :
        error?.name === "TimeoutError" ? "timeout" : "stream_error";
        await settleProviderAttemptDispatch(result.response, { success: false, reason });
        throw error;
      }
      if (!peek.matched) {
        // Replace body with re-assembled stream (prefix bytes already read + rest)
        if (peek.replacementBody) {
          result.response = new Response(peek.replacementBody, {
            status: result.response.status,
            statusText: result.response.statusText,
            headers: result.response.headers
          });
        }
        return result;
      }
      if (peek.billingQuota) {
        await settleProviderAttemptDispatch(result.response, { success: false, reason: "upstream_error" });
        result.response = new Response(JSON.stringify({ error: { code: peek.matched, type: "insufficient_quota", message: peek.message } }), { status: 429, headers: { "Content-Type": "application/json" } });
        return result;
      }
      if (peek.contextOverflow) {
        args.log?.warn?.("CODEX", `SSE context overflow "${peek.message}"`);
        await settleProviderAttemptDispatch(result.response, { success: false, reason: "upstream_error" });
        result.response = codexSseErrorResponse(
          HTTP_STATUS.PAYLOAD_TOO_LARGE,
          peek.message || peek.matched
        );
        return result;
      }
      if (peek.modelRejected) {
        // Same 400 the HTTP path returns, so the lock stays scoped to this model.
        args.log?.warn?.("RETRY", `CODEX | SSE model rejection "${peek.message}"`);
        await settleProviderAttemptDispatch(result.response, { success: false, reason: "upstream_error" });
        result.response = codexSseErrorResponse(HTTP_STATUS.BAD_REQUEST, peek.message || peek.matched);
        return result;
      }
      if (peek.accountFallback) {
        args.log?.warn?.("RETRY", `CODEX | SSE account fallback "${peek.message}"`);
        await settleProviderAttemptDispatch(result.response, { success: false, reason: "upstream_error" });
        result.response = codexSseErrorResponse(HTTP_STATUS.SERVICE_UNAVAILABLE, peek.message || CODEX_MODEL_CAPACITY_MESSAGE);
        return result;
      }
      if (attempt >= attempts) {
        args.log?.warn?.("RETRY", `CODEX | SSE overloaded "${peek.matched}" — retries exhausted (${attempt}/${attempts})`);
        await settleProviderAttemptDispatch(result.response, { success: false, reason: "upstream_error" });
        result.response = codexSseErrorResponse(HTTP_STATUS.SERVICE_UNAVAILABLE, peek.message || peek.matched);
        return result;
      }
      attempt++;
      args.log?.debug?.("RETRY", `CODEX | SSE "${peek.matched}" retry ${attempt}/${attempts} after ${delayMs / 1000}s`);
      dbg("CODEX", `SSE overloaded "${peek.matched}" → retry ${attempt}/${attempts} in ${delayMs}ms`);
      await settleProviderAttemptDispatch(result.response, { success: false, reason: "fallback" });
      await waitForRetry(delayMs, args.signal);
    }
  }

  /**
   * Inspect complete SSE frames within a bounded byte prefix. Context overflow
   * failures are terminal (#3386); non-matches replay byte-for-byte through a
   * stream retaining the original reader.
   */
  async _peekSseTransientError(response, signal = null) {
    if (!response || !response.ok || !response.body) return { matched: null, message: null, accountFallback: false, contextOverflow: false, replacementBody: null };
    const reader = response.body.getReader();
    const deadlineAt = Date.now() + CODEX_SSE_PEEK_TIMEOUT_MS;
    const decoder = new TextDecoder();
    const chunks = [];
    let buffer = "";
    let inspectedBytes = 0;
    let classification = null;
    let terminalError = null;
    let outputStarted = false;
    let quotaAfterOutput = false;
    // Codex sometimes disguises an overload as a successful output_text stream (#3232).
    let outputDeltaAccumulator = "";

    while (inspectedBytes < CODEX_SSE_PEEK_BYTES) {
      let read;
      try {
        read = await readBeforeDeadline(reader, { signal, deadlineAt });
      } catch (error) {
        if (error?.name === "AbortError" || error?.name === "TimeoutError") {
          await cancelAndReleaseReader(reader, error.name);
          throw error;
        }
        terminalError = error;
        dbg("CODEX", `peek read error: ${error.message}`);
        break;
      }
      if (read.done) break;

      const value = read.value;
      chunks.push(value);
      const remainingBytes = CODEX_SSE_PEEK_BYTES - inspectedBytes;
      const inspectable = value.byteLength > remainingBytes ?
      value.subarray(0, remainingBytes) :
      value;
      inspectedBytes += inspectable.byteLength;
      buffer += decoder.decode(inspectable, { stream: true });

      const batch = extractCompleteSseFrames(buffer);
      buffer = batch.remainder;
      let sawOutputInBatch = false;
      for (const frame of batch.frames) {
        const frameResult = classifyCodexSseFrame(frame);
        if (frameResult.bootstrapCommitted) outputStarted = true;
        if (frameResult.userOutput) {
          outputStarted = true;
          if (isString(frameResult.delta)) outputDeltaAccumulator += frameResult.delta;else
          sawOutputInBatch = true;
        }
        if (frameResult.kind === "quota") {
          quotaAfterOutput = outputStarted;
          classification = outputStarted ? null : frameResult;
          break;
        }
        if (frameResult.kind === "context") classification = frameResult;else
        if (frameResult.kind === "account" && classification?.kind !== "context") classification = frameResult;else
        if (frameResult.kind === "model" && !["context", "account"].includes(classification?.kind)) classification = frameResult;else
        if (frameResult.kind === "retry" && !["context", "account", "model"].includes(classification?.kind)) classification = frameResult;
      }

      if (classification) break;
      if (sawOutputInBatch || (outputStarted && !outputDeltaAccumulator)) break;
      if (outputDeltaAccumulator) {
        const normalizedOutput = outputDeltaAccumulator.toLowerCase();
        const normalizedOverload = CODEX_OVERLOADED_OUTPUT_MESSAGE.toLowerCase();
        // Keep peeking only while accumulated output is still an exact prefix of the
        // known overload message; an answer that quotes and continues past it must
        // not be misclassified as an outage.
        if (!normalizedOverload.startsWith(normalizedOutput)) break;
      }
      if (inspectedBytes >= CODEX_SSE_PEEK_BYTES) break;
    }

    // #3232: full-match overload detection after the loop terminates.
    if (!quotaAfterOutput && classification?.kind !== "context" &&
    outputDeltaAccumulator &&
    outputDeltaAccumulator.toLowerCase() === CODEX_OVERLOADED_OUTPUT_MESSAGE.toLowerCase()) {
      await cancelAndReleaseReader(reader, "codex-sse-retry");
      return {
        matched: "codex_overloaded_output",
        message: CODEX_OVERLOADED_OUTPUT_MESSAGE,
        accountFallback: false,
        contextOverflow: false,
        replacementBody: null
      };
    }

    if (classification) {
      await cancelAndReleaseReader(reader, "codex-sse-retry");
      return {
        matched: classification.matched,
        message: classification.message || classification.matched,
        accountFallback: classification.kind === "account",
        contextOverflow: classification.kind === "context",
        modelRejected: classification.kind === "model",
        billingQuota: classification.kind === "quota",
        replacementBody: null
      };
    }

    return {
      matched: null,
      message: null,
      accountFallback: false,
      contextOverflow: false,
      replacementBody: createReplayBody(reader, chunks, terminalError)
    };
  }

  // Parse Codex usage_limit_reached to extract precise resetsAtMs; fallback to default otherwise
  parseError(response, bodyText) {
    try {
      const payload = JSON.parse(bodyText);
      const code = codexBillingQuotaCode(payload);
      if (code) return { status: 429, message: "Codex credential quota exhausted", errorBody: { error: { code, type: "insufficient_quota", message: "Codex credential quota exhausted" } } };
    } catch { /* malformed data is not billing evidence */ }
    if (response.status === 429 && bodyText) {
      try {
        const json = JSON.parse(bodyText);
        // CLIProxyAPI also accepts top-level and nested transport envelopes.
        for (const err of [json?.error, json, json?.body?.error]) {
          if (!isString(err?.type) || err.type.trim().toLowerCase() !== "usage_limit_reached") continue;
          const now = Date.now();
          let resetsAtMs = null;
          if (isNumber(err.resets_at) && err.resets_at > 0) {
            const ms = err.resets_at * 1000;
            if (ms > now) resetsAtMs = ms;
          }
          if (!resetsAtMs && isNumber(err.resets_in_seconds) && err.resets_in_seconds > 0) {
            resetsAtMs = now + err.resets_in_seconds * 1000;
          }
          if (resetsAtMs) {
            return { status: 429, message: err.message || bodyText, resetsAtMs };
          }
        }
      } catch {/* fall through to default */}
    }
    return super.parseError(response, bodyText);
  }

  /**
   * Transform request before sending - inject default instructions if missing.
   * Image fetching is handled separately in prefetchImages() so this stays sync.
   */
  transformRequest(model, body, stream, credentials, requestContext = null, targetUrl = null) {
    delete body._compact;
    const isCompact = requestContext?.compact === true;
    const responsesLite = usesResponsesLite(requestContext);
    // Responses Lite normally serializes tool calls; delegation models need
    // parallel calls to implement their max/ultra variants (OmniRoute 5ffa68e83544).
    const delegationModel = /^(?:gpt-6\.1-(?:sol|terra)|gpt-5\.6-(?:sol|terra)|gpt-6-(?:astra|sol))(?:-ultra|\(ultra\))$/.test(model) ||
      /^gpt-5\.6-luna(?:-max|\(max\))$/.test(model);
    if (responsesLite && !delegationModel) body.parallel_tool_calls = false;
    else if (!responsesLite && !isCompact) delete body.parallel_tool_calls;
    // Resolve conversation-stable session_id (priority: body → anchor → assistant-text → workspace → machine)
    const sessionId = requestContext?.sessionId || resolveCacheSessionId(body, credentials, requestContext);
    // Convert string input to array format (Codex API requires input as array)
    const normalized = normalizeResponsesInput(body.input);
    if (normalized) body.input = normalizeResponsesImageReplay(normalized);

    // Hosted search history requires a declaration and the standard transport.
    // An explicit empty tool list (compaction) must stay unable to call anything
    // once those declarations are added back (decolua/9router#4932).
    const toolsCleared = !isCompact && Array.isArray(body.tools) && body.tools.length === 0;
    if (Array.isArray(body.input) && body.input.some((item) => item?.type === "web_search_call")) {
      const prefixTools = body.input.flatMap((item) => item?.type === "additional_tools" && Array.isArray(item.tools) ? item.tools : []);
      body.input = body.input.filter((item) => item?.type !== "additional_tools");
      body.tools = [...(Array.isArray(body.tools) ? body.tools : []), ...prefixTools];
      if (!body.tools.some((tool) => tool?.type === "web_search")) body.tools.push({ type: "web_search" });
      if (toolsCleared) body.tool_choice = "none";
    }

    // A translated Chat system prompt belongs in the cacheable input prefix.
    // Native Responses instructions keep their original semantics.
    if (requestContext?.translatedToCodex) {
      const neutralInstructions = "You are a helpful assistant.";
      if (isString(body.instructions) && body.instructions.trim() && body.instructions !== neutralInstructions) {
        const instruction = { type: "message", role: "developer", content: [{ type: "input_text", text: body.instructions }] };
        body.input = [instruction, ...(Array.isArray(body.input) ? body.input : [])];
      }
      body.instructions = neutralInstructions;
    }

    // Ensure input is present and non-empty (Codex API rejects empty input)
    if (!body.input || Array.isArray(body.input) && body.input.length === 0) {
      body.input = [{ type: "message", role: "user", content: [{ type: "input_text", text: "..." }] }];
    }

    // Keep system prompts in body.input as role=developer so they stay in the cacheable prefix
    convertSystemToDeveloperRole(body);
    normalizeCodexMessageItems(body);
    // Rewrite replayed assistant history input_text/text parts → output_text (#6932)
    normalizeCodexAssistantHistory(body);
    // Drop reasoning another provider sealed (Grok Build) before the replayed
    // item ids are normalized away (#5141). Reasoning of unknown provenance is
    // kept here and still covered by the one-shot invalid_encrypted_content
    // recovery in execute().
    dropForeignReasoningItems(body);
    // Remove replay-only call item IDs and stored references that store=false cannot resolve.
    body.input = stripAdditionalToolsContent(normalizeStatelessResponseInput(body.input));

    if (Array.isArray(body.input)) {
      body.input = repairCodexToolHistory(body.input);
      if (body.input.length === 0) body.input = [{ type: RESPONSES_ITEM.MESSAGE, role: ROLE.USER, content: [{ type: RESPONSES_ITEM.INPUT_TEXT, text: "..." }] }];
    }
    // Apply Codex OAuth fingerprint identity to body.client_metadata (post-allowlist).
    const bodyIdentity = credentials?.providerSpecificData?.codexClientIdentity;
    if (this.provider === "codex" && bodyIdentity) applyCodexClientMetadata(body, bodyIdentity);
    // Flatten function tools + drop unsupported types. Match the dedicated
    // image adapter: chatgptPlanType takes precedence over workspacePlanType.
    const providerSpecificData = credentials?.providerSpecificData;
    const rawCodexPlanType = providerSpecificData?.chatgptPlanType || providerSpecificData?.workspacePlanType;
    const codexPlanType = isString(rawCodexPlanType) ? rawCodexPlanType.trim().toLowerCase() : "";
    normalizeCodexTools(body, { dropFreePlanImageGeneration: codexPlanType === "free" });

    // Ensure streaming is enabled (Codex API requires it); /responses/compact is unary JSON.
    if (isCompact) delete body.stream;else
    body.stream = true;

    // If no instructions provided, inject default Codex instructions.
    // Responses Lite / compact carry instructions inside body.input (developer
    // message); injecting the default top-level string would duplicate it.
    if (!responsesLite && !isCompact && (!isString(body.instructions) || body.instructions.trim() === "")) {
      body.instructions = CODEX_DEFAULT_INSTRUCTIONS;
    } else if (responsesLite && body.instructions === "") {
      delete body.instructions;
    }

    // Ensure store is false (Codex requirement); compact has no store field.
    if (isCompact) delete body.store;else
    body.store = false;

    // Inject prompt_cache_key for stable Codex prompt caching
    if (!body.prompt_cache_key && sessionId) {
      body.prompt_cache_key = sessionId;
    }

    // Map virtual Codex review models to the upstream Codex model before suffix parsing.
    body.model = getModelUpstreamId(this.provider === "codex" ? "cx" : this.provider, body.model || model);

    // Extract thinking level from model name suffix
    // e.g., gpt-5.3-codex-high → high, gpt-5.3-codex → low (default)
    const effortSplit = splitCodexEffortSuffix(body.model);
    const modelEffort = effortSplit.effort;
    if (modelEffort) {
      // Strip suffix from model name for actual API call
      body.model = effortSplit.model;
    }

    // Codex only accepts `effort`/`summary` on the reasoning object; any other
    // client-declared key (e.g. `max_tokens`, `enabled`) is rejected as an
    // unknown parameter. `enabled: false` without an explicit effort maps to
    // effort "none" before the whitelist strips it.
    // Upstream provenance: diegosouzapw/OmniRoute de428cef8 (#14065).
    if (body.reasoning && isObject(body.reasoning)) {
      if (body.reasoning.enabled === false && body.reasoning.effort === undefined) {
        body.reasoning.effort = "none";
      }
      for (const key of Object.keys(body.reasoning)) {
        if (key !== "effort" && key !== "summary") delete body.reasoning[key];
      }
    }

    const isSpark = isCodexSparkModel(body.model);
    // Priority: explicit reasoning.effort > reasoning_effort param > model suffix > default (low)
    // resolveOpenAiEffort keeps model-aware semantic support; resolveCodexWireEffort maps Ultra→Max for wire.
    if (!body.reasoning) {
      const explicitEffort = body.reasoning_effort;
      const requestedEffort = explicitEffort || modelEffort || "low";
      const semantic = explicitEffort === "none" || explicitEffort && !CODEX_EFFORT_LEVELS.includes(explicitEffort) ?
      requestedEffort :
      resolveOpenAiEffort(requestedEffort, "codex", body.model);
      const effort = resolveCodexWireEffort(semantic, this.config);
      body.reasoning = isSpark ? { effort } : { effort, summary: "auto" };
    } else {
      const explicitEffort = body.reasoning.effort;
      const semantic = explicitEffort === "none" || !CODEX_EFFORT_LEVELS.includes(explicitEffort) ?
      explicitEffort :
      resolveOpenAiEffort(explicitEffort, "codex", body.model);
      body.reasoning.effort = resolveCodexWireEffort(semantic, this.config);
      if (isSpark) {
        delete body.reasoning.summary;
      } else if (!body.reasoning.summary) {
        body.reasoning.summary = "auto";
      }
    }
    delete body.reasoning_effort;

    if (isCompact) {
      delete body.context_management;
    } else if (isSpark) {
      body.context_management = normalizeSparkContextManagement(body.context_management);
    }

    // ChatGPT's Codex backend accepts a smaller include set than OpenAI Responses.
    // Fail closed when the endpoint is missing or malformed.
    let platform = false;
    try {
      const endpoint = new URL(targetUrl || this.buildUrl(model, stream, 0, credentials, requestContext));
      platform = !(endpoint.hostname.toLowerCase().replace(/\.$/, "") === "chatgpt.com" && /^\/backend-api\/codex(?:\/|$)/.test(endpoint.pathname));
    } catch { /* use the conservative Codex set */ }
    if (isCompact) {
      delete body.include;
    } else {
      const requested = Array.isArray(body.include) ? body.include : [];
      const optional = [RESPONSES_INCLUDE.WEB_SEARCH_CALL_ACTION_SOURCES, RESPONSES_INCLUDE.WEB_SEARCH_CALL_RESULTS,
        ...(platform ? [RESPONSES_INCLUDE.FILE_SEARCH_CALL_RESULTS, RESPONSES_INCLUDE.MESSAGE_INPUT_IMAGE_IMAGE_URL,
          RESPONSES_INCLUDE.COMPUTER_CALL_OUTPUT_OUTPUT_IMAGE_URL, RESPONSES_INCLUDE.CODE_INTERPRETER_CALL_OUTPUTS,
          RESPONSES_INCLUDE.MESSAGE_OUTPUT_TEXT_LOGPROBS] : []), RESPONSES_INCLUDE.OUTPUT_ENCRYPTED_CONTENT];
      body.include = [RESPONSES_INCLUDE.REASONING_ENCRYPTED_CONTENT, ...optional.filter((entry) => requested.includes(entry))];
    }

    // Remove unsupported parameters for Codex API
    delete body.temperature;
    delete body.top_p;
    delete body.frequency_penalty;
    delete body.presence_penalty;
    delete body.logprobs;
    delete body.top_logprobs;
    delete body.n;
    delete body.seed;
    delete body.max_tokens;
    delete body.max_completion_tokens;
    delete body.max_output_tokens; // Responses API clients send this but Codex rejects it
    delete body.user; // Cursor sends this but Codex doesn't support it
    delete body.prompt_cache_retention; // Cursor sends this but Codex doesn't support it
    delete body.metadata; // Cursor sends this but Codex doesn't support it
    delete body.stream_options; // Cursor sends this but Codex doesn't support it
    delete body.safety_identifier; // Droid CLI sends this but Codex doesn't support it
    delete body.previous_response_id; // store=false → backend can't resolve previous resp; avoid 404

    // The connection opt-in applies only to GPT 6.2 Sol and never overrides a client tier.
    if (body.service_tier == null && credentials?.providerSpecificData?.codexUltrafastMode === true &&
        /^gpt-6\.2-sol(?:\([^()]+\))?$/.test(model)) body.service_tier = "ultrafast";
    if (body.service_tier === "fast") body.service_tier = "priority";
    if (body.service_tier === "priority" && /^gpt-/.test(body.model)) {
      const estimatedInputTokens = estimateCodexInputTokens(body, CODEX_PRIORITY_ESTIMATED_INPUT_LIMIT);
      if (estimatedInputTokens >= CODEX_PRIORITY_ESTIMATED_INPUT_LIMIT) {
        delete body.service_tier;
        console.log(
          `[Codex] Priority disabled for long context | estimated_input>=${CODEX_PRIORITY_ESTIMATED_INPUT_LIMIT} | short_limit=${CODEX_PRIORITY_SHORT_CONTEXT_LIMIT}`
        );
      }
    }
    if (body.service_tier && body.service_tier !== "priority" && body.service_tier !== "ultrafast") delete body.service_tier;

    // Final allowlist filter — compact and streaming Responses use different contracts.
    const allowlist = isCompact ? COMPACT_API_ALLOWLIST : RESPONSES_API_ALLOWLIST;
    for (const k of Object.keys(body)) {
      if (!allowlist.has(k)) delete body[k];
    }

    return body;
  }
}
