import { BaseExecutor, waitForRetryDelay } from "./base.js";
import { normalizeGithubChatStream } from "./githubChatStream.js";
import { readBoundedResponseText } from "../utils/error.js";
import { PROVIDERS } from "../config/providers.js";
import { OAUTH_ENDPOINTS, GITHUB_COPILOT } from "../config/appConstants.js";
import { HTTP_STATUS, DEFAULT_RETRY_CONFIG, resolveRetryEntry, resolveRequestRetryPolicy, FETCH_CONNECT_TIMEOUT_MS, matchSkipRule } from "../config/runtimeConfig.js";
import { normalizeClaudePassthrough } from "../translator/formats/claude.js";
import { openaiToOpenAIResponsesRequest } from "../translator/request/openai-responses.js";
import { openaiResponsesToOpenAIResponse } from "../translator/response/openai-responses.js";
import { initState, translateRequest, translateResponse } from "../translator/index.js";
import { parseSSELine, formatSSE } from "../utils/streamHelpers.js";
import { proxyAwareFetch } from "../utils/proxyFetch.js";
import { stripUnsupportedParams, applyParamRenames } from "../translator/concerns/paramSupport.js";
import { SSE_DONE } from "../utils/sseConstants.js";
import { FORMATS } from "../translator/formats.js";
import { ANTHROPIC_API_VERSION } from "../providers/shared.js";
import { CLAUDE_BLOCK } from "../translator/schema/blocks.js";
import { createUpstreamTerminalTracker } from "../utils/streamTerminal.js";
import { settleProviderAttemptDispatch, getCurrentProviderAttemptTimestamp, runQuotaBearingProviderRequest } from "../services/providerAttemptContext.js";
import { isQuotaDispatchUnavailable } from "../services/quota/dispatch.js";
import { GITHUB_CLAUDE_MAX_PROMPT_TOKENS, GITHUB_MESSAGES_BODY_FIELDS } from "../config/github.js";
import { CONTEXT_LENGTH_EXCEEDED_CODE } from "../config/errorConfig.js";
import { estimateInputTokens } from "../utils/usageTracking.js";
import { checkGitHubCreditLimit } from "../services/githubCreditLimit.js";
import { getModelTargetFormat, PROVIDER_ID_TO_ALIAS } from "../config/providerModels.js";
import { resolveCopilotEndpointRoute, computeCopilotRouteGeneration } from "../services/copilotEndpointContract.js";
import { CopilotLearnedRoutes } from "../services/copilotLearnedRoutes.js";
import crypto from "crypto";
import { isNumber, isObject, isString } from "../../src/shared/utils/typeChecks.js";
import { containsMediaKind } from "../utils/mediaParts.js";

const CONTEXT_OVERFLOW_MESSAGE_PREFIX = "Your input exceeds the context window of this model.";

// Chat-route 400 bodies by which Copilot says a model belongs on /responses.
// The last two are port(upstream): decolua/9router#4621.
const RESPONSES_ESCALATION_HINTS = [
  "not accessible via the /chat/completions endpoint",
  "The requested model is not supported",
  "unsupported_api_for_model",
  "/v1/responses",
];

export class GithubExecutor extends BaseExecutor {
  constructor(provider = "github", config = PROVIDERS[provider]) {
    super(provider, config);
    /**
     * Learned route hints, keyed by account and API host. The entries carry
     * the routing-metadata generation they were learned under, so a
     * refreshed catalog expires them (see services/copilotLearnedRoutes.js).
     * `knownCodexModels` is the store's map, kept under its historical name.
     */
    this.learnedRoutes = new CopilotLearnedRoutes();
    this.knownCodexModels = this.learnedRoutes.entries;
  }

  /**
   * Copilot endpoint for one request. `kind` is the transport key
   * (`baseUrl`, `messagesUrl` or `responsesUrl`). github.com uses the static
   * registry URLs; GheCopilotExecutor overrides this to derive them from the
   * connection's enterprise host.
   */
  endpointUrl(kind, credentials = null) {
    return this.config[kind];
  }

  // Claude models get routed to Copilot's Anthropic-native /v1/messages shim (see
  // executeWithMessagesEndpoint below) — the only Copilot endpoint that surfaces
  // prompt-cache token counts. gpt/gemini/grok models stay on /chat/completions
  // (or /responses). Name-pattern check, not a registry field: Copilot's live model
  // catalog (services/catalogs/copilotModels.js) regularly exposes claude-* variants ahead
  // of the static registry (registry/github.js).
  isClaudeModel(model) {
    return /claude/i.test(model || "");
  }

  /**
   * Whether an upstream response is an event stream. The Claude Messages and
   * Responses routes convert the upstream stream through an SSE transformer;
   * that transform is only valid for an event-stream response (OmniRoute
   * #937). A successful response with another media type keeps its body.
   */
  isEventStreamResponse(response) {
    const contentType = (response?.headers?.get?.("content-type") || "").toLowerCase();
    return contentType.includes("text/event-stream");
  }

  buildUrl(model, stream, urlIndex = 0, credentials = null) {
    return this.endpointUrl("baseUrl", credentials);
  }

  buildHeaders(credentials, stream = true, requestContext = null) {
    const token = credentials.copilotToken || credentials.providerSpecificData?.copilotToken || credentials.accessToken;
    // The latest turn identifies a continuation; earlier assistant turns do not.
    const lastTurn = requestContext?.copilotMessages?.at(-1);
    // A Claude-shaped tool continuation is a user turn holding only tool results.
    const isToolResultTurn = Array.isArray(lastTurn?.content) && lastTurn.content.length > 0 &&
      lastTurn.content.every((block) => block?.type === CLAUDE_BLOCK.TOOL_RESULT);
    const lastRole = isToolResultTurn ? "tool" : lastTurn?.role;
    const headers = {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
      "copilot-integration-id": "vscode-chat",
      "editor-version": `vscode/${GITHUB_COPILOT.VSCODE_VERSION}`,
      "editor-plugin-version": `copilot-chat/${GITHUB_COPILOT.COPILOT_CHAT_VERSION}`,
      "user-agent": GITHUB_COPILOT.USER_AGENT,
      "openai-intent": "conversation-panel",
      "x-github-api-version": GITHUB_COPILOT.API_VERSION,
      "x-request-id": crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      "x-vscode-user-agent-library-version": "electron-fetch",
      "X-Initiator": lastRole === "assistant" || lastRole === "tool" ? "agent" : "user",
      // Harmless no-op on /chat/completions and /responses; required by /v1/messages.
      "anthropic-version": ANTHROPIC_API_VERSION,
      "Accept": stream ? "text/event-stream" : "application/json"
    };
    if (containsMediaKind([{ content: [requestContext?.copilotMessages, requestContext?.copilotInput] }], "image")) {
      headers["copilot-vision-request"] = "true";
    }
    return headers;
  }

  /**
   * Drop the reasoning fields GitHub Copilot rejects on assistant history.
   *
   * Copilot turns `reasoning_text` / `reasoning_content` on an assistant turn
   * into Anthropic thinking blocks it cannot sign, and the upstream then
   * answers 400 ("Invalid signature in thinking block"). Both fields are
   * response-only artifacts, so a replayed history must not carry them.
   *
   * Assistant turns only: that is where clients replay the previous turn's
   * reasoning. Every other role keeps its fields, and the message content,
   * the tool calls and the tool results are left exactly as they were.
   *
   * The copy preserves the original property descriptors, so the
   * non-enumerable Claude native blocks a message may carry survive the
   * rewrite (see translator/schema/blocks.js).
   */
  stripAssistantReasoningFields(message) {
    if (!message || message.role !== "assistant") return message;
    const descriptors = Object.getOwnPropertyDescriptors(message);
    if (!Object.hasOwn(descriptors, "reasoning_text") && !Object.hasOwn(descriptors, "reasoning_content")) {
      return message;
    }
    // Keep only the OTHER descriptors on the new object. An own descriptor that
    // is not configurable — a frozen or otherwise read-only message — cannot be
    // deleted after construction, so dropping the field from the copy would
    // throw instead of stripping it. Building the object from the remaining
    // descriptors gives the same result for every message, mutable or not.
    delete descriptors.reasoning_text;
    delete descriptors.reasoning_content;
    return Object.create(Object.getPrototypeOf(message), descriptors);
  }

  // Sanitize messages for GitHub Copilot /chat/completions endpoint (gpt/gemini/grok models —
  // claude models never reach this, see execute() below).
  // The endpoint only accepts 'text' and 'image_url' content part types.
  // Tool-related content (tool_use, tool_result, thinking) must be serialized as text.
  sanitizeMessagesForChatCompletions(body) {
    if (!body?.messages) return body;

    const sanitized = { ...body };
    sanitized.messages = body.messages.map((msg) => {
      // assistant messages with only tool_calls have content: null — leave as-is
      if (!msg.content) return msg;

      // String content is always fine
      if (isString(msg.content)) return msg;

      // Array content: filter/convert unsupported part types
      if (Array.isArray(msg.content)) {
        const cleanContent = msg.content.
        map((part) => {
          if (!part || !isObject(part)) return part;
          if (part.type === "text") return part;
          if (part.type === "image_url") return part;
          // Serialize tool_use, tool_result, thinking, etc. as text
          const text = part.text || part.thinking || part.content || JSON.stringify(part);
          return { type: "text", text: isString(text) ? text : JSON.stringify(text) };
        }).
        filter((part) => !(part?.type === "text" && part.text === ""));

        // If all content was stripped (e.g. only tool_result with no text), drop content
        return { ...msg, content: cleanContent.length > 0 ? cleanContent : null };
      }

      return msg;
    });

    // Reasoning fields are response-only artifacts the chat endpoint rejects on
    // assistant history (OmniRoute #923). Strip them here, on the one route that
    // forwards assistant reasoning to Copilot's OpenAI-shaped endpoint.
    sanitized.messages = sanitized.messages.map((msg) => this.stripAssistantReasoningFields(msg));

    // GitHub Copilot's /chat/completions rejects a conversation that ends with an
    // assistant message ("does not support assistant message prefill. The conversation
    // must end with a user message."). Anthropic clients such as Claude Desktop send a
    // trailing assistant turn as a prefill seed, which the Anthropic API honors but
    // Copilot does not — drop it so the request is accepted.
    sanitized.messages = this.dropTrailingAssistantPrefill(sanitized.messages);

    return sanitized;
  }

  // Remove trailing assistant message(s). Copilot's chat endpoint can't honor prefill
  // and 400s unless the conversation ends with a user/tool message. Never empties the
  // array. No-op when the conversation already ends with a non-assistant message.
  dropTrailingAssistantPrefill(messages) {
    if (!Array.isArray(messages) || messages.length === 0) return messages;
    let end = messages.length;
    while (end > 1 && messages[end - 1]?.role === "assistant") end--;
    return end === messages.length ? messages : messages.slice(0, end);
  }

  // A context overflow must keep its code so clients can compact and retry.
  // Copilot reports it as a generic invalid_request_body; the Claude token
  // preflight below already uses the canonical code.
  parseError(response, bodyText) {
    let error = null;
    try {
      error = JSON.parse(bodyText)?.error;
    } catch { /* unstructured bodies keep the default parser */ }
    const overflow = response.status === HTTP_STATUS.BAD_REQUEST && isString(error?.message) && (
      error.code === CONTEXT_LENGTH_EXCEEDED_CODE ||
      error.code === "invalid_request_body" && error.message.startsWith(CONTEXT_OVERFLOW_MESSAGE_PREFIX));
    if (!overflow) return super.parseError(response, bodyText);
    return {
      status: response.status,
      message: error.message,
      errorBody: { error: { message: error.message, type: "invalid_request_error", code: CONTEXT_LENGTH_EXCEEDED_CODE } }
    };
  }

  transformRequest(model, body, stream, credentials, requestContext = null) {
    const transformed = { ...body };
    // Scoped to /chat/completions: the /responses route bypasses transformRequest
    // and its converter maps max_tokens but drops max_completion_tokens, so running
    // the forward rename there would lose the cap. (OmniRoute #6912/#6964)
    applyParamRenames("github", model, transformed);
    // "none" means no thinking — strip it so models that don't support "none" don't 400
    if (transformed.reasoning_effort === "none") {
      delete transformed.reasoning_effort;
    }
    // Config-driven strip of params unsupported by this provider/model
    stripUnsupportedParams("github", model, transformed);
    return transformed;
  }

  // GitHub Copilot's /responses endpoint only serves OpenAI (gpt/codex) models.
  // Gemini and Claude models are not available there and reject with a 400
  // "does not support Responses API" (unsupported_api_for_model). They must
  // therefore never be escalated to /responses, even if /chat/completions
  // returned a "not supported" error for an unrelated reason. Fixes #1062.
  supportsResponsesEndpoint(model) {
    const m = (model || "").toLowerCase();
    return !(m.includes("gemini") || m.includes("claude"));
  }

  /**
   * The route this model uses, per the account's discovered endpoint
   * contract: "responses", "chat", or null when the contract says nothing.
   *
   * The account's discovered catalog is the authority (OmniRoute #15337): a
   * model Copilot serves only through /responses goes there directly instead
   * of paying a failed /chat/completions round trip first. A model with no
   * discovered metadata keeps the current behavior — the chat route first,
   * escalated only on Copilot's own "not accessible via the /chat/completions
   * endpoint" error.
   *
   * The contract is a discovery fact, not an operator decision, so an explicit
   * registry override wins: a catalog row that pins a model to a format is
   * honored instead of the discovered route.
   */
  copilotEndpointRoute(model, credentials) {
    const alias = PROVIDER_ID_TO_ALIAS[this.provider] || this.provider;
    const override = getModelTargetFormat(alias, model);
    if (override) return override === "openai-responses" ? "responses" : "chat";
    const contract = credentials?.providerSpecificData?.copilotEndpointContract;
    if (!contract) return null;
    return resolveCopilotEndpointRoute(contract, model);
  }

  /**
   * Whether this model must use Copilot's existing /responses route.
   */
  usesResponsesRoute(model, credentials) {
    if (!this.supportsResponsesEndpoint(model)) return false;
    return this.copilotEndpointRoute(model, credentials) === "responses";
  }

  fetchProviderRequest(url, init, proxyOptions, _credentials) {
    return proxyAwareFetch(url, init, proxyOptions);
  }

  async execute(options) {
    const { model, log } = options;
    const body = Array.isArray(options.body?.tools) && options.body.tools.length > 128
      ? { ...options.body, tools: options.body.tools.slice(0, 128) }
      : options.body;
    options = { ...options, body, requestContext: { ...options.requestContext, copilotMessages: body?.messages, copilotInput: body?.input } };

    // Local AI Credits cutoff runs before any route selection so every GitHub
    // path (messages shim, /responses, /chat/completions) is gated identically.
    const creditLimitError = await checkGitHubCreditLimit(options.credentials, options.proxyOptions);
    if (creditLimitError) {
      log?.warn("GITHUB", `Blocked by local AI Credits limit: ${creditLimitError.message}`);
      return {
        response: Response.json(
          { error: { message: creditLimitError.message, type: "credit_limit_error" } },
          { status: creditLimitError.status }
        ),
        url: this.config.baseUrl,
        headers: {},
        transformedBody: options.body,
      };
    }

    // Claude models: route to Copilot's Anthropic-native /v1/messages shim — the only
    // Copilot endpoint that surfaces prompt-cache token counts for Claude. Detected by
    // model NAME (not a registry field): Copilot's live model catalog regularly exposes
    // claude-* variants the static registry hasn't caught up with (see registry/github.js).
    if (this.isClaudeModel(model)) {
      log?.debug("GITHUB", `Using /v1/messages route for ${model}`);
      return this.executeWithMessagesEndpoint(options);
    }

    // Only use /responses for models that are explicitly known to need it — the
    // account's discovered endpoint contract, or a learned escalation after
    // Copilot's own error — and that the /responses endpoint actually serves
    // (excludes Gemini/Claude, see #1062).
    // Keep learned fallbacks per connection and API host; anonymous calls retry
    // normally but cannot safely share a learned route with another account.
    // A learned route is also bound to the generation of the routing metadata
    // it was learned under: a refreshed catalog expires it, so the account
    // probes its routes again instead of trusting a stale guess.
    const accountId = options.connectionId || options.credentials?.connectionId || options.credentials?.id;
    const cacheKey = accountId ? JSON.stringify([accountId, this.endpointUrl("baseUrl", options.credentials)]) : null;
    const route = this.copilotEndpointRoute(model, options.credentials);
    const generation = computeCopilotRouteGeneration(options.credentials?.providerSpecificData?.copilotEndpointContract);
    const learned = cacheKey ? this.learnedRoutes.has(cacheKey, model, generation) : false;
    if (this.supportsResponsesEndpoint(model) &&
      (route === "responses" || (route === null && learned))) {
      log?.debug("GITHUB", `Using /responses route for ${model}`);
      return this.executeWithResponsesEndpoint(options);
    }

    // Sanitize messages before sending to /chat/completions (gpt/gemini/grok — the
    // endpoint rejects non-text/image_url content parts).
    const sanitizedOptions = {
      ...options,
      body: this.sanitizeMessagesForChatCompletions(options.body)
    };

    const result = await super.execute({ ...sanitizedOptions, proxyOptions: options.proxyOptions || null });

    // Only escalate to /responses for models that endpoint can actually serve.
    // Gemini/Claude would otherwise loop into a misleading "does not support
    // Responses API" 400 instead of surfacing the real /chat/completions error (#1062).
    if (result.response.status === HTTP_STATUS.BAD_REQUEST && this.supportsResponsesEndpoint(model)) {
      const errorBody = await readBoundedResponseText(result.response.clone(), {
        signal: options.signal,
        maxBytes: 64 * 1024,
        timeoutMs: 2_000
      });

      if (RESPONSES_ESCALATION_HINTS.some((hint) => errorBody.includes(hint))) {
        log?.warn("GITHUB", `Model ${model} requires /responses. Switching...`);
        this.learnedRoutes.learn(cacheKey, model, generation);
        await settleProviderAttemptDispatch(result.response, { success: false, reason: "fallback" });
        try {
          const cancellation = result.response.body?.cancel?.("switching GitHub route");
          if (cancellation?.catch) void cancellation.catch(() => {});
        } catch {/* noop */}
        return this.executeWithResponsesEndpoint(options);
      }
    }

    if (options.stream && result.response.ok && result.response.body) {
      result.response = normalizeGithubChatStream(result.response);
    }
    return result;
  }

  /**
   * Copy a Claude-source body for /v1/messages. chatCore has already prepared it
   * for the Claude wire; only the fields Copilot is known to take are forwarded.
   * Where this provider rejects reasoning_effort, its Messages spelling
   * (output_config.effort) goes too.
   */
  toNativeMessagesBody(model, body) {
    const picked = Object.fromEntries(GITHUB_MESSAGES_BODY_FIELDS.
      filter((key) => body[key] !== undefined).
      map((key) => [key, body[key]]));
    const native = stripUnsupportedParams("github", model, structuredClone(picked));
    const rejectsEffort = stripUnsupportedParams("github", model, { reasoning_effort: "high" }).reasoning_effort === undefined;
    if (rejectsEffort && native.output_config?.effort !== undefined) {
      const { effort: _effort, ...rest } = native.output_config;
      if (Object.keys(rest).length === 0) delete native.output_config;else
      native.output_config = rest;
    }
    return native;
  }

  /**
   * Native Anthropic Messages dispatch for GitHub Copilot Claude models.
   *
   * OpenAI and Responses clients arrive here OpenAI-shaped (chatCore targets
   * "openai" for them), so we translate to Anthropic-native ourselves and convert
   * the stream back. Claude-source requests arrive already Claude-shaped
   * (requestContext.upstreamBodyFormat) and get the upstream response unchanged,
   * which keeps signed thinking blocks. Hitting /v1/messages directly is what
   * lets prepareClaudeRequest() (translator/formats/claude.js) inject
   * cache_control — /chat/completions never gets there, so it never surfaces
   * prompt-cache token counts.
   *
   * System instructions belong to the caller: the GitHub translation neither
   * injects a persona nor removes matching caller text, regardless of client identity.
   * This path bypasses BaseExecutor.execute(), so it must re-apply these behaviors
   * the normal route gets for free (Codex #291 findings):
   *   1. stripUnsupportedParams + thinking-strip before dispatch;
   *   2. a per-attempt FETCH_CONNECT_TIMEOUT_MS header-timeout abort;
   *   3. a transient 502/503/504 (and network-as-502) retry loop honoring
   *      DEFAULT_RETRY_CONFIG, with connect_timeout getting 0 in-place retries.
   */
  async executeWithMessagesEndpoint({ model, body, stream, credentials, signal, log, proxyOptions = null, requestContext = null, requestPolicy = null }) {
    const url = this.endpointUrl("messagesUrl", credentials);
    const isNativeBody = requestContext?.upstreamBodyFormat === FORMATS.CLAUDE;
    // A translated request forces stream:true upstream (headers AND body), same as
    // executeWithResponsesEndpoint below — chatCore's non-streaming handler already
    // knows how to buffer an SSE response into a single JSON reply when the client
    // asked for stream:false. A native body keeps the negotiated stream value.
    const headers = this.buildHeaders(credentials, isNativeBody ? stream : true, requestContext);

    // Strip params GitHub's Claude route rejects (temperature, and thinking/
    // reasoning_effort for non-4.6 Claude) BEFORE translating — the normal
    // /chat/completions path does this in transformRequest() (line ~133); the
    // /v1/messages path bypasses that, so without this a request carrying
    // temperature/thinking 400s only on this route. Clone so we never mutate the
    // caller's body. translateRequest then copies only the fields it knows.
    const strippedBody = stripUnsupportedParams("github", model, { ...body });
    const parallelToolCallsDisabled = body.parallel_tool_calls === false;
    /**
     * Capture the caller's forced-choice intent from the ORIGINAL OpenAI body:
     * translateRequest now applies the thinking downgrade, so by the time it
     * returns the choice already reads as plain "auto" and the single-tool-call
     * intent is no longer recoverable.
     */
    const forcedBeforeDowngrade = body.tool_choice === "required" ||
      (isObject(body.tool_choice) && body.tool_choice.type === "function");
    const transformedBody = isNativeBody ?
    this.toNativeMessagesBody(model, body) :
    translateRequest(FORMATS.OPENAI, FORMATS.CLAUDE, model, strippedBody, true, credentials, "github");
    // _toolNameMap is internal bookkeeping (see openai-to-claude.js) — chatCore
    // normally strips it before dispatch and threads it into the response state to
    // restore original tool names; do the same here or Anthropic's strict schema
    // rejects the extra field with a 400.
    const toolNameMap = transformedBody._toolNameMap;
    delete transformedBody._toolNameMap;

    /**
     * Thinking-strip (Codex #291 P2): an assistant history turn carrying
     * reasoning_content becomes an unsigned Anthropic `thinking` block. The cleanup
     * that validates/drops unsigned thinking runs only for provider "claude",
     * anthropic-compatible providers, and DeepSeek — never "github" — so without
     * this the native /v1/messages body ships unsigned thinking blocks Anthropic
     * rejects with a 400. Passing provider "claude" (not "github") is deliberate:
     * the "github" branch KEEPS unvalidated blocks (see normalizeClaudePassthrough),
     * so we force the validating path to strip them for this route.
     */
    const requestedDisableParallel = transformedBody.tool_choice?.disable_parallel_tool_use;
    /** Preserve the caller's assistant-prefill policy through the native GitHub Messages cleanup pass. */
    normalizeClaudePassthrough(transformedBody, model, "claude", requestContext?.modelCapabilities?.maxOutput ?? null, { rawHeaders: requestContext?.clientHeaders });

    /**
     * Parallel-tool-use guard (Codex #291 P2): translateRequest converts OpenAI
     * tool_choice but does not carry parallel_tool_calls. Claude expresses the
     * same intent as tool_choice.disable_parallel_tool_use. Only decorate when
     * tools are present and the caller did not explicitly disable tools.
     */
    if (parallelToolCallsDisabled && transformedBody.tools?.length > 0) {
      const existing = transformedBody.tool_choice || { type: "auto" };
      if (existing.type !== "none") {
        transformedBody.tool_choice = { ...existing, disable_parallel_tool_use: true };
      }
    }

    /**
     * Thinking/forced-tool-choice guard: Claude's Messages API rejects
     * thinking together with forced tool choice (any/tool). This used to be
     * open-coded here, which meant only the GitHub route was protected while
     * every other Claude-format provider still emitted the rejected shape.
     * It now lives in enforceClaudeToolChoiceThinking, shared with the
     * translator, and normalizeClaudePassthrough above already applied it.
     *
     * Copilot's Messages route additionally defaults the parallel-use flag ON
     * through that downgrade: a forced choice implied a single tool call and
     * "auto" carries no such guarantee. That default is specific to this route
     * — the shared helper preserves only what the caller actually sent.
     */
    if (forcedBeforeDowngrade && transformedBody.tool_choice?.type === "auto") {
      transformedBody.tool_choice.disable_parallel_tool_use = requestedDisableParallel ?? true;
    }

    /**
     * Empty-assistant cleanup (Codex #291 P2): normalizeClaudePassthrough strips
     * unsigned thinking blocks, which can leave an assistant message with
     * content: []. prepareClaudeRequest already filtered empty messages before
     * this strip, so re-filter after it.
     */
    if (Array.isArray(transformedBody.messages)) {
      transformedBody.messages = transformedBody.messages.filter((msg) => {
        if (msg.role !== "assistant") return true;
        if (Array.isArray(msg.content) && msg.content.length === 0) return false;
        return true;
      });
      if (transformedBody.messages.length === 0) {
        throw new Error("GitHub /v1/messages request has no messages after empty-turn cleanup");
      }
    }

    /**
     * Ask Copilot for the authoritative Claude input-token count once the cheap
     * estimate reaches the configured threshold, then reject above its prompt cap
     * before the generation request is dispatched.
     */
    if (estimateInputTokens(transformedBody) >= GITHUB_CLAUDE_MAX_PROMPT_TOKENS * this.config.countTokensPreflightRatio) {
      try {
        const timeoutSignal = AbortSignal.timeout(this.config.countTokensTimeoutMs);
        const countSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
        const countResponse = await this.fetchProviderRequest(this.config.countTokensUrl, {
          method: "POST",
          headers: this.buildHeaders(credentials, false, requestContext),
          body: JSON.stringify(transformedBody),
          redirect: "error",
          signal: countSignal
        }, proxyOptions, credentials);
        if (countResponse.ok) {
          const inputTokens = Number((await countResponse.json())?.input_tokens);
          if (Number.isFinite(inputTokens) && inputTokens > GITHUB_CLAUDE_MAX_PROMPT_TOKENS) {
            const errorBody = {
              error: {
                message: `Prompt is ${inputTokens} tokens; maximum for ${model} is ${GITHUB_CLAUDE_MAX_PROMPT_TOKENS}.`,
                type: "invalid_request_error",
                param: "messages",
                code: "context_length_exceeded"
              }
            };
            return {
              response: Response.json(errorBody, { status: HTTP_STATUS.BAD_REQUEST }),
              url: this.config.countTokensUrl,
              headers,
              transformedBody
            };
          }
        } else {
          log?.warn?.("GITHUB", `Prompt token preflight returned ${countResponse.status}; continuing`);
        }
      } catch (error) {
        if (signal?.aborted) throw error;
        log?.warn?.("GITHUB", `Prompt token preflight failed: ${error?.message || error}; continuing`);
      }
    }

    log?.debug("GITHUB", "Sending translated request to /v1/messages");

    // Transient-retry policy for this direct fetch. BaseExecutor.execute merges
    // DEFAULT_RETRY_CONFIG with this.config.retry and applies a per-execute
    // maxTransportAttempts ceiling AND skip-rules; mirror both here so a single
    // runaway sequence (e.g. 502 -> 503 -> 504) shares one counter, cannot exceed
    // the caller's transport budget, and honors explicit retry/skip rules.
    // connect_timeout gets 0 in-place retries (the account layer fails over rather
    // than re-hitting a stalled upstream).
    const baseRetry = { ...DEFAULT_RETRY_CONFIG, ...this.config.retry };
    const policy = resolveRequestRetryPolicy(this.provider, requestPolicy);
    const headerTimeoutMs = policy.headerTimeoutMs || this.config?.timeoutMs || FETCH_CONNECT_TIMEOUT_MS;
    const transientStatuses = new Set([
    HTTP_STATUS.BAD_GATEWAY, // 502
    HTTP_STATUS.SERVICE_UNAVAILABLE, // 503
    HTTP_STATUS.GATEWAY_TIMEOUT // 504
    ]);
    const cap = policy.maxTransportAttempts != null ? Math.max(0, policy.maxTransportAttempts - 1) : null;
    const resolveAttempts = ({ statusKey, errorKind, text }) => {
      const base = resolveRetryEntry(baseRetry[statusKey]);
      const rule = policy.skipRules ?
      matchSkipRule(this.provider, { status: statusKey, errorKind, text }, policy.skipRules) :
      null;
      if (rule?.action === "skip") return { ...base, attempts: 0 };
      if (rule?.action === "retry") {
        return { ...base, attempts: cap != null ? cap : base.attempts };
      }
      if (errorKind === "connect_timeout") return { ...base, attempts: 0 };
      if (cap != null) return { ...base, attempts: Math.min(base.attempts, cap) };
      return base;
    };

    let response = null;
    let transportRetries = 0;
    for (;;) {
      /**
       * Header-timeout abort (Codex #291 P2): BaseExecutor.execute wraps its fetch
       * in FETCH_CONNECT_TIMEOUT_MS; this direct proxyAwareFetch only used the
       * caller signal, so a stalled upstream held the provider slot/quota lease
       * until client disconnect. Arm a fresh AbortController + timer PER ATTEMPT
       * (never cached across retries) and merge it with the caller signal. The
       * connectTimedOut flag is authoritative — undici rejects with the exact
       * reason object we pass abort(), so error.name is not reliable.
       */
      const connectCtrl = new AbortController();
      let connectTimedOut = false;
      const connectTimer = setTimeout(() => {
        connectTimedOut = true;
        connectCtrl.abort(new Error("fetch connect timeout"));
      }, headerTimeoutMs);
      const mergedSignal = signal ? AbortSignal.any([signal, connectCtrl.signal]) : connectCtrl.signal;

      try {
        response = await runQuotaBearingProviderRequest(() => this.fetchProviderRequest(url, {
          method: "POST",
          headers,
          body: JSON.stringify(transformedBody),
          redirect: "error",
          signal: mergedSignal
        }, proxyOptions, credentials));
      } catch (error) {
        clearTimeout(connectTimer);
        // Quota-dispatch failures are local capacity failures, not provider
        // evidence; rethrow immediately so chatCore can fail over.
        if (isQuotaDispatchUnavailable(error) || this.isTerminalRequestError?.(error)) throw error;
        // Caller-initiated abort (NOT our connect timer) must propagate unretried.
        if (!connectTimedOut && (error?.name === "AbortError" || signal?.aborted)) throw error;
        /**
         * Transient retry: network/transport errors and even explicit connect_timeout
         * rules map to the 502 entry; the default resolver gives connect_timeout 0 retries
         * so only an explicit requestPolicy retry rule can override it (matches BaseExecutor).
         */
        const errorKind = connectTimedOut ? "connect_timeout" : "network";
        const { attempts, delayMs } = resolveAttempts({ statusKey: HTTP_STATUS.BAD_GATEWAY, errorKind, text: error.message });
        if (transportRetries < attempts) {
          transportRetries++;
          log?.debug?.("RETRY", `github /v1/messages ${errorKind} "${error.message}" retry ${transportRetries}/${attempts} after ${delayMs / 1000}s`);
          await waitForRetryDelay(delayMs, signal);
          continue;
        }
        error.errorKind = errorKind;
        error.providerAttemptStartedAt = getCurrentProviderAttemptTimestamp();
        throw error;
      }
      clearTimeout(connectTimer);

      // Read the error body ONCE per attempt when a contains-rule could fire, so
      // skip/retry rules that match on body text work for any failed status.
      let errorText = null;
      if (policy.hasContainsRule && response.status >= 400) {
        try {
          errorText = await readBoundedResponseText(response.clone(), { signal, maxBytes: 64 * 1024, timeoutMs: 2_000 });
        } catch (probeError) {
          if (probeError?.name === "AbortError" || signal?.aborted) throw probeError;
        }
      }

      // Retry a transient HTTP status: settle the discarded attempt's quota ticket
      // and cancel its body BEFORE waiting so no lease leaks across retries.
      if (transientStatuses.has(response.status)) {
        const { attempts, delayMs } = resolveAttempts({ statusKey: response.status, errorKind: `http_${response.status}`, text: errorText });
        if (transportRetries < attempts) {
          transportRetries++;
          log?.debug?.("RETRY", `github /v1/messages status ${response.status} retry ${transportRetries}/${attempts} after ${delayMs / 1000}s`);
          await settleProviderAttemptDispatch(response, { success: false, reason: "fallback" });
          try {
            const cancellation = response.body?.cancel?.("github /v1/messages transient retry");
            if (cancellation?.catch) void cancellation.catch(() => {});
          } catch {/* body may already be locked or closed */}
          await waitForRetryDelay(delayMs, signal);
          continue;
        }
      }
      // Success or a non-transient/exhausted status — stop retrying.
      break;
    }

    if (!response.ok) {
      return { response, url, headers, transformedBody, attemptStartedAt: getCurrentProviderAttemptTimestamp() };
    }

    /**
     * OmniRoute #937: the SSE transform runs only on a successful event-stream
     * response. A successful response that is NOT an event stream (a JSON or
     * plain-text body) keeps its status, headers and readable body, so the
     * gateway classifies the upstream answer instead of the executor rewriting
     * it into a `stream_error` frame with the upstream body lost.
     */
    if (isNativeBody || !this.isEventStreamResponse(response)) {
      return {
        response,
        url,
        headers,
        transformedBody,
        attemptStartedAt: getCurrentProviderAttemptTimestamp(),
        terminalProvenance: "upstream"
      };
    }

    const state = initState(FORMATS.CLAUDE);
    state.model = model;
    if (toolNameMap) state.toolNameMap = toolNameMap;

    const decoder = new TextDecoder();
    let buffer = "";
    let currentEvent = null;
    let doneEmitted = false;
    let failureEmitted = false;
    let applicationTerminalSeen = false;
    let rawDoneSeen = false;
    const rawTerminal = createUpstreamTerminalTracker({ format: FORMATS.CLAUDE });
    // Translated OpenAI chunks carrying a finish_reason are the client-visible
    // success terminal. Hold them until EOF (not merely message_stop) so a
    // truncated/contradicted stream — garbage after message_stop, raw [DONE]
    // mismatch, dangling event — can never leak a partial success (finish chunk
    // + [DONE]) ahead of the failure signal. Content deltas stream live.
    let heldTerminalChunks = null;

    const emitFailure = (controller) => {
      rawTerminal.fail();
      heldTerminalChunks = null;
      if (failureEmitted) return;
      failureEmitted = true;
      controller.enqueue(new TextEncoder().encode(
        `data: ${JSON.stringify({ error: { message: "GitHub Messages stream failed", type: "stream_error" } })}\n\n`
      ));
    };

    const encodeAll = (chunks) => chunks.map((c) => new TextEncoder().encode(formatSSE(c, "openai")));

    const processLine = (line, controller) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith(":")) return;
      if (trimmed.startsWith("event:")) {
        currentEvent = trimmed.slice(6).trim() || null;
        return;
      }
      // Strict frame routing (same posture as executeWithResponsesEndpoint): any
      // non-blank, non-comment line that is neither an event nor a data frame is a
      // protocol violation — fail loudly rather than silently dropping it.
      if (!trimmed.startsWith("data:")) {
        emitFailure(controller);
        currentEvent = null;
        return;
      }
      const parsed = parseSSELine(trimmed);
      if (!parsed) {
        emitFailure(controller);
        currentEvent = null;
        return;
      }
      // Anthropic's shim may append a terminal "data: [DONE]" after message_stop
      // (upstream #2608 accepts it). Accept exactly one such sentinel AFTER the
      // tracker has validated message_stop, and only as a bare data frame — an
      // event:-named [DONE] is a framing mismatch the claude tracker rejects.
      // Reject an early, duplicate, or event-named [DONE].
      if (parsed.done) {
        if (applicationTerminalSeen && !rawDoneSeen && !failureEmitted &&
        rawTerminal.outcome === "success" && currentEvent === null) {
          rawDoneSeen = true;
        } else {
          emitFailure(controller);
        }
        currentEvent = null;
        return;
      }
      // Any data frame after the terminal message_stop (or after a raw [DONE])
      // contradicts the stream — fail BEFORE translating/emitting any of it.
      if (rawDoneSeen || applicationTerminalSeen) {
        emitFailure(controller);
        currentEvent = null;
        return;
      }
      rawTerminal.observe({ chunk: parsed, eventName: currentEvent, rawDone: false });
      currentEvent = null;
      if (rawTerminal.outcome === "failure") {
        emitFailure(controller);
        return;
      }
      if (rawTerminal.outcome === "success") applicationTerminalSeen = true;
      const translated = translateResponse(FORMATS.CLAUDE, FORMATS.OPENAI, parsed, state) || [];
      // Hold back only the finish-carrying chunks (message_delta stop_reason,
      // message_stop fallback); stream everything else live. Held frames release
      // at flush only if the stream is still validated at EOF.
      const live = [];
      const held = [];
      for (const c of translated) {
        const hasFinish = Array.isArray(c?.choices) && c.choices.some((choice) => choice?.finish_reason);
        (hasFinish ? held : live).push(c);
      }
      for (const encoded of encodeAll(live)) controller.enqueue(encoded);
      if (held.length > 0) heldTerminalChunks = [...(heldTerminalChunks || []), ...held];
    };

    const transformStream = new TransformStream({
      async transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");

        buffer = lines.pop() || "";

        for (const line of lines) {
          processLine(line, controller);
        }
      },
      flush(controller) {
        buffer += decoder.decode();
        if (buffer.trim()) {
          processLine(buffer, controller);
        }
        // An event: frame left dangling at EOF (no matching data: line) is a
        // truncated stream — fail rather than reporting a clean stop.
        if (currentEvent !== null) {
          emitFailure(controller);
          currentEvent = null;
        }
        if (!doneEmitted) {
          if (rawTerminal.outcome === "success" && !failureEmitted) {
            // Stream validated end-to-end — release the deferred finish frame(s),
            // then [DONE].
            if (heldTerminalChunks) {
              for (const encoded of encodeAll(heldTerminalChunks)) controller.enqueue(encoded);
              heldTerminalChunks = null;
            }
            controller.enqueue(new TextEncoder().encode(SSE_DONE));
            doneEmitted = true;
          } else {
            emitFailure(controller);
          }
        }
      }
    });

    if (!response.body) {
      return { response: new Response("", { status: response.status, headers: response.headers }), url, headers, transformedBody, attemptStartedAt: getCurrentProviderAttemptTimestamp() };
    }
    const convertedStream = response.body.pipeThrough(transformStream);

    return {
      response: new Response(convertedStream, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers
      }),
      url,
      headers,
      transformedBody,
      attemptStartedAt: getCurrentProviderAttemptTimestamp(),
      terminalProvenance: "validated"
    };
  }

  async executeWithResponsesEndpoint({ model, body, stream, credentials, signal, log, proxyOptions = null, requestContext = null }) {
    const url = this.endpointUrl("responsesUrl", credentials);
    // GitHub's /responses branch is always converted through an SSE transformer
    // below. Keep the upstream Responses request streaming even when the
    // original Chat Completions client requested a non-streaming response.
    const responsesStream = true;
    const headers = this.buildHeaders(credentials, responsesStream, requestContext);

    const transformedBody = openaiToOpenAIResponsesRequest(model, body, responsesStream, credentials);
    // This route bypasses transformRequest(), so the unsupported-parameter filter
    // has to run here too — otherwise a request carrying `temperature` reaches
    // Copilot's /responses endpoint and 400s for the models that reject it.
    stripUnsupportedParams("github", model, transformedBody);
    // Custom-model maxOutput: the Responses converter emits max_output_tokens;
    // clamp AFTER conversion so escalation from /chat/completions keeps the cap.
    this.clampCustomMaxOutput(transformedBody, requestContext, ["max_output_tokens"]);

    log?.debug("GITHUB", "Sending translated request to /responses");

    const response = await runQuotaBearingProviderRequest(() => this.fetchProviderRequest(url, {
      method: "POST",
      headers,
      body: JSON.stringify(transformedBody),
      redirect: "error",
      signal
    }, proxyOptions, credentials));

    if (!response.ok) {
      return { response, url, headers, transformedBody, attemptStartedAt: getCurrentProviderAttemptTimestamp() };
    }

    /**
     * OmniRoute #937: same event-stream precondition as the /v1/messages
     * route above — a successful non-SSE response keeps its status, headers and
     * readable body instead of being parsed as an event stream.
     */
    if (!this.isEventStreamResponse(response)) {
      return {
        response,
        url,
        headers,
        transformedBody,
        attemptStartedAt: getCurrentProviderAttemptTimestamp(),
        terminalProvenance: "upstream"
      };
    }

    const state = initState("openai-responses");
    state.model = model;

    const decoder = new TextDecoder();
    let buffer = "";
    let currentEvent = null;
    let doneEmitted = false;
    let failureEmitted = false;
    let applicationTerminalSeen = false;
    let rawDoneSeen = false;
    const rawTerminal = createUpstreamTerminalTracker({ format: FORMATS.OPENAI_RESPONSES });

    const emitFailure = (controller) => {
      rawTerminal.fail();
      if (failureEmitted) return;
      failureEmitted = true;
      controller.enqueue(new TextEncoder().encode(
        `data: ${JSON.stringify({ error: { message: "GitHub Responses stream failed", type: "stream_error" } })}\n\n`
      ));
    };

    const processLine = (line, controller) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith(":")) return;
      if (trimmed.startsWith("event:")) {
        currentEvent = trimmed.slice(6).trim() || null;
        return;
      }
      if (!trimmed.startsWith("data:")) return;
      const parsed = parseSSELine(trimmed);
      if (!parsed) {
        emitFailure(controller);
        currentEvent = null;
        return;
      }
      if (rawDoneSeen || applicationTerminalSeen && !parsed.done) {
        emitFailure(controller);
        currentEvent = null;
        return;
      }
      rawTerminal.observe({ chunk: parsed, eventName: currentEvent, rawDone: parsed.done === true });
      currentEvent = null;
      if (rawTerminal.outcome === "failure") {
        emitFailure(controller);
        return;
      }
      if (parsed.done) {
        if (rawTerminal.outcome === "success" && !failureEmitted) rawDoneSeen = true;else
        emitFailure(controller);
        return;
      }
      if (rawTerminal.outcome === "success") applicationTerminalSeen = true;
      const converted = openaiResponsesToOpenAIResponse(parsed, state);
      if (converted) controller.enqueue(new TextEncoder().encode(formatSSE(converted, "openai")));
    };

    const transformStream = new TransformStream({
      async transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");

        buffer = lines.pop() || "";

        for (const line of lines) {
          processLine(line, controller);
        }
      },
      flush(controller) {
        if (buffer.trim()) {
          processLine(buffer, controller);
        }
        if (!doneEmitted) {
          if (rawTerminal.outcome === "success" && !failureEmitted) {
            controller.enqueue(new TextEncoder().encode(SSE_DONE));
            doneEmitted = true;
          } else {
            emitFailure(controller);
          }
        }
      }
    });

    if (!response.body) {
      return { response: new Response("", { status: response.status, headers: response.headers }), url, headers, transformedBody };
    }
    const convertedStream = response.body.pipeThrough(transformStream);

    return {
      response: new Response(convertedStream, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers
      }),
      url,
      headers,
      transformedBody,
      attemptStartedAt: getCurrentProviderAttemptTimestamp(),
      terminalProvenance: "validated"
    };
  }

  async refreshCopilotToken(githubAccessToken, log, proxyOptions = null) {
    try {
      const response = await proxyAwareFetch("https://api.github.com/copilot_internal/v2/token", {
        headers: {
          "Authorization": `token ${githubAccessToken}`,
          "User-Agent": GITHUB_COPILOT.USER_AGENT,
          "Editor-Version": `vscode/${GITHUB_COPILOT.VSCODE_VERSION}`,
          "Editor-Plugin-Version": `copilot-chat/${GITHUB_COPILOT.COPILOT_CHAT_VERSION}`,
          "Accept": "application/json",
          "x-github-api-version": GITHUB_COPILOT.API_VERSION
        }
      }, proxyOptions);
      if (!response.ok) {
        try {await response.body?.cancel?.();} catch {/* best effort */}
        log?.error?.("TOKEN", `Copilot token refresh failed with HTTP ${response.status}`);
        return null;
      }
      const data = await response.json();
      if (!isString(data.token) || !data.token || !Number.isFinite(data.expires_at) || data.expires_at <= Date.now() / 1000) {
        log?.error?.("TOKEN", "Copilot token refresh returned an invalid or expired token");
        return null;
      }
      log?.info?.("TOKEN", "Copilot token refreshed");
      return { token: data.token, expiresAt: data.expires_at };
    } catch {
      log?.error?.("TOKEN", "Copilot token refresh request failed");
      return null;
    }
  }

  async refreshGitHubToken(refreshToken, log, proxyOptions = null) {
    try {
      const params = {
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: this.config.clientId
      };
      if (this.config.clientSecret) {
        params.client_secret = this.config.clientSecret;
      }

      const response = await proxyAwareFetch(OAUTH_ENDPOINTS.github.token, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
        body: new URLSearchParams(params)
      }, proxyOptions);
      if (!response.ok) {
        try {await response.body?.cancel?.();} catch {/* best effort */}
        return null;
      }
      const tokens = await response.json();
      log?.info?.("TOKEN", "GitHub token refreshed");
      return { accessToken: tokens.access_token, refreshToken: tokens.refresh_token || refreshToken, expiresIn: tokens.expires_in };
    } catch (error) {
      log?.error?.("TOKEN", `GitHub refresh error: ${error.message}`);
      return null;
    }
  }

  async refreshCredentials(credentials, log, proxyOptions = null) {
    let copilotResult = await this.refreshCopilotToken(credentials.accessToken, log, proxyOptions);

    if (!copilotResult && credentials.refreshToken) {
      const githubTokens = await this.refreshGitHubToken(credentials.refreshToken, log, proxyOptions);
      if (githubTokens?.accessToken) {
        copilotResult = await this.refreshCopilotToken(githubTokens.accessToken, log, proxyOptions);
        if (copilotResult) {
          return { ...githubTokens, copilotToken: copilotResult.token, copilotTokenExpiresAt: copilotResult.expiresAt, providerSpecificData: { ...credentials.providerSpecificData, copilotToken: copilotResult.token, copilotTokenExpiresAt: copilotResult.expiresAt } };
        }
        return githubTokens;
      }
    }

    if (copilotResult) {
      return { accessToken: credentials.accessToken, refreshToken: credentials.refreshToken, copilotToken: copilotResult.token, copilotTokenExpiresAt: copilotResult.expiresAt, providerSpecificData: { ...credentials.providerSpecificData, copilotToken: copilotResult.token, copilotTokenExpiresAt: copilotResult.expiresAt } };
    }

    return null;
  }

  needsRefresh(credentials) {
    // Always refresh if no copilotToken
    if (!(credentials.copilotToken || credentials.providerSpecificData?.copilotToken)) return true;

    const copilotTokenExpiresAt = credentials.copilotTokenExpiresAt || credentials.providerSpecificData?.copilotTokenExpiresAt;
    if (copilotTokenExpiresAt) {
      // Handle both Unix timestamp (seconds) and ISO string
      let expiresAtMs = copilotTokenExpiresAt;
      if (isNumber(expiresAtMs) && expiresAtMs < 1e12) {
        expiresAtMs = expiresAtMs * 1000; // Convert seconds to ms
      } else if (isString(expiresAtMs)) {
        expiresAtMs = new Date(expiresAtMs).getTime();
      }
      if (expiresAtMs - Date.now() < 5 * 60 * 1000) return true;
    }
    return super.needsRefresh(credentials);
  }
}

export default GithubExecutor;
