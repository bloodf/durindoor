import crypto from "node:crypto";
import { BaseExecutor } from "./base.js";
import { transferProviderAttemptDispatch } from "../services/providerAttemptContext.js";
import { PROVIDERS } from "../config/providers.js";
import { GROK_CLI_SHELL_USER_AGENT, GROK_CLI_VERSION } from "../config/grokCli.js";
import {
  refreshProviderCredentials,
  shouldRefreshCredentials } from
"../services/oauthCredentialManager.js";
import { normalizeResponsesInput } from "../translator/formats/responsesApi.js";
import { getModelUpstreamId } from "../config/providerModels.js";
import { resolveSessionId } from "../utils/sessionManager.js";
import { readToolStrict } from "../translator/concerns/toolStrict.js";
import { getConsistentMachineId } from "../shared/machineId.js";
import { getCapabilitiesForModel } from "../providers/capabilities.js";
import { flattenGrokCliNamespaceTools, restoreGrokCliNamespaceIdentity } from "./grokCliNamespaceTools.js";
import { convertGrokBuildCustomTools, restoreGrokBuildCustomToolCalls } from "./grokCliCustomTools.js";
import { normalizeGrokCliToolSchemas } from "./grokCliToolSchema.js";
import { limitGrokCliTools, normalizeGrokCliHistory, normalizeGrokCliToolChoice } from "./grokCliResponsesCompat.js";

// Server-generated item id prefixes that /responses cannot resolve when store=false.
import { isObject, isString } from "../utils/typeChecks.js";
const SERVER_ID_PATTERN = /^(rs|fc|resp|msg)_/;

// Grok Build's own reasoning ids look like `rs_<uuid>`; its server-side tool reasoning
// (emitted after a web search) is `tco_...`, with an id and blob that both start with
// `tco_`. A reasoning item carrying neither marker was produced by another Responses
// provider (e.g. a combo turn served by codex before falling back to grok-cli), and
// Grok Build cannot decrypt its `encrypted_content`. Upstream OmniRoute#14650.
const GROK_BUILD_REASONING_ID_PATTERN = /^rs_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GROK_BUILD_TOOL_REASONING_PREFIX = "tco_";

// OpenAI-only `web_search` tool arguments Grok Build rejects with
// `400 Argument not supported: <name>`. Codex CLI sends `external_web_access` on every
// turn when search interception is off. Upstream OmniRoute#14609.
const GROK_CLI_UNSUPPORTED_WEB_SEARCH_ARGS = ["external_web_access", "search_context_size"];

// xAI's cli-chat-proxy enforces a maximum of 200 tools per request. Upstream decolua/9router#2534.
const GROK_CLI_MAX_TOOLS = 200;

// Hosted tool types executed server-side by the Grok CLI backend.
const HOSTED_TOOL_TYPES = new Set([
"web_search",
"x_search",
"web_search_preview",
"file_search",
"image_generation",
"code_interpreter",
"mcp",
"local_shell"]
);

// Grok Build keeps its grok-shell fingerprint and omits legacy grok-pager
// headers; non-Build models retain grok-pager headers and reasoning effort.
// Captured protocol: decolua/9router#2590.
const GROK_BUILD_MODEL = "grok-build";
const GROK_BUILD_CLIENT_IDENTIFIER = "grok-shell";

// Headers the official Grok Build client never sends for grok-build.
const GROK_BUILD_OMITTED_HEADERS = [
"x-xai-token-auth",
"x-authenticateresponse",
"x-compaction-at"];


// Fields accepted by the cli-chat-proxy Responses API (Codex allowlist + Grok extras).
const RESPONSES_API_ALLOWLIST = new Set([
"model",
"input",
"instructions",
"tools",
"tool_choice",
"stream",
"store",
"reasoning",
"include",
"temperature",
"top_p",
"max_output_tokens",
"parallel_tool_calls",
"text",
"metadata",
"prompt_cache_key"]
);

/** Effort suffixes accepted by verified Grok CLI virtual model rows. */
const EFFORT_LEVELS = ["low", "medium", "high", "xhigh"];

// Per-session last turn index so multi-turn headers never go backwards in-process.
const sessionTurnStore = new Map();

/**
 * Count user turns in a Responses `input` array.
 * Official CLI sets x-grok-turn-idx to the 1-based conversation turn (≈ user messages).
 */
export function countGrokCliUserTurns(input) {
  if (!Array.isArray(input)) return 1;
  let n = 0;
  for (const item of input) {
    if (!item || !isObject(item) || Array.isArray(item)) continue;
    const type = isString(item.type) ? item.type : "";
    if (item.role === "user" && (!type || type === "message")) n += 1;
  }
  return Math.max(1, n);
}

/**
 * Resolve monotonic turn index for a session. Prefers user-message count from the
 * payload but never decreases vs the last index observed for the same sessionId.
 */
export function resolveGrokCliTurnIdx(sessionId, input) {
  const fromInput = countGrokCliUserTurns(input);
  if (!sessionId) return fromInput;
  const prev = sessionTurnStore.get(sessionId) || 0;
  const turn = Math.max(fromInput, prev);
  sessionTurnStore.set(sessionId, turn);
  return turn;
}

/** Test helper — clear in-memory turn counters. */
export function _resetGrokCliTurnStore() {
  sessionTurnStore.clear();
}

export function resolveGrokCliSessionId(credentials, body = null) {
  return resolveSessionId({
    headers: credentials?.rawHeaders,
    body: body ?
    {
      prompt_cache_key: body.prompt_cache_key,
      session_id: body.session_id,
      conversation_id: body.conversation_id,
      metadata: body.metadata
    } :
    null,
    connectionId: credentials?.connectionId || credentials?.id,
    workspaceId: credentials?.providerSpecificData?.workspaceId,
    scope: "grok-cli"
  });
}

function isGrokBuildOwnReasoning(item) {
  const id = isString(item.id) ? item.id : "";
  const blob = isString(item.encrypted_content) ? item.encrypted_content : "";
  return (
    GROK_BUILD_REASONING_ID_PATTERN.test(id) ||
    id.startsWith(GROK_BUILD_TOOL_REASONING_PREFIX) ||
    blob.startsWith(GROK_BUILD_TOOL_REASONING_PREFIX));

}

/**
 * Sanitize replayed `reasoning` items before Grok Build sees them. Must run
 * before `stripStoredItemReferences` deletes `rs_`-prefixed ids, since that is
 * how a foreign (OpenAI) reasoning item is told apart from one of Grok's own.
 *
 * - Drops `encrypted_content` from reasoning Grok Build did not produce: it
 *   cannot decrypt another provider's blob and 400s the whole turn (upstream
 *   OmniRoute#14650). Grok accepts the item back without a blob (`summary: []`
 *   when missing); the item itself (id, plaintext content) stays.
 * - Drops a `content: null` Codex CLI replays on reasoning items: Grok Build
 *   fails to decode an otherwise byte-identical encrypted blob when that key is
 *   present (upstream OmniRoute#14615). The encrypted blob is left untouched.
 */
function sanitizeGrokCliReasoningReplay(input) {
  if (!Array.isArray(input)) return;
  for (const item of input) {
    if (!item || !isObject(item) || Array.isArray(item) || item.type !== "reasoning") continue;
    if (isString(item.encrypted_content) && !isGrokBuildOwnReasoning(item)) {
      delete item.encrypted_content;
      if (!Array.isArray(item.summary)) item.summary = [];
    }
    if (item.content === null) delete item.content;
  }
}

/** Drop OpenAI-only `web_search` arguments Grok Build rejects; keep the tool itself. */
function stripUnsupportedGrokCliWebSearchArgs(tools) {
  let changed = false;
  const next = tools.map((tool) => {
    if (!tool || !isObject(tool) || Array.isArray(tool) || tool.type !== "web_search") return tool;
    if (!GROK_CLI_UNSUPPORTED_WEB_SEARCH_ARGS.some((arg) => arg in tool)) return tool;
    changed = true;
    const copy = { ...tool };
    for (const arg of GROK_CLI_UNSUPPORTED_WEB_SEARCH_ARGS) delete copy[arg];
    return copy;
  });
  return changed ? next : tools;
}

function stripStoredItemReferences(body) {
  if (!Array.isArray(body.input)) return;
  body.input = body.input.filter((item) => {
    if (isString(item) && SERVER_ID_PATTERN.test(item)) return false;
    if (item && isObject(item) && !Array.isArray(item)) {
      if (item.type === "item_reference") return false;
      if (isString(item.id) && SERVER_ID_PATTERN.test(item.id)) delete item.id;
    }
    return true;
  });
}

/** Flatten Chat Completions tool shape → Responses flat format; keep hosted tools. */
function normalizeGrokCliTools(body) {
  if (!Array.isArray(body.tools)) return;
  body.tools = body.tools.filter((tool) => {
    if (!tool || !isObject(tool) || Array.isArray(tool)) return false;
    const type = isString(tool.type) ? tool.type : "";

    if (type !== "function") {
      if (HOSTED_TOOL_TYPES.has(type)) return true;
      if (!type && tool.function) {

        // fall through to function flatten below
      } else if (!type || isString(tool.name)) {
        // treat as bare function if name present
      } else {return false;
      }
    }

    const isFunction =
    type === "function" || type === "" || tool.function || isString(tool.name);
    if (!isFunction || HOSTED_TOOL_TYPES.has(type)) {
      return HOSTED_TOOL_TYPES.has(type);
    }

    const fn =
    tool.function && isObject(tool.function) && !Array.isArray(tool.function) ?
    tool.function :
    null;
    const rawName =
    isString(tool.name) ? tool.name : isString(fn?.name) ? fn.name : "";
    const name = rawName.trim();
    if (!name) return false;

    const description =
    isString(tool.description) ?
    tool.description :
    isString(fn?.description) ?
    fn.description :
    "";
    const parameters =
    tool.parameters && isObject(tool.parameters) && !Array.isArray(tool.parameters) ?
    tool.parameters :
    fn?.parameters && isObject(fn.parameters) && !Array.isArray(fn.parameters) ?
    fn.parameters :
    { type: "object", properties: {} };

    const strict = readToolStrict(tool);
    for (const k of Object.keys(tool)) delete tool[k];
    tool.type = "function";
    tool.name = name.slice(0, 128);
    if (description) tool.description = description;
    tool.parameters = parameters;
    if (strict !== undefined) tool.strict = strict;
    return true;
  });
}

function resolveEffortFromModel(modelId) {
  if (!modelId || !isString(modelId)) return null;
  for (const level of EFFORT_LEVELS) {
    if (modelId.endsWith(`-${level}`)) return level;
  }
  return null;
}

/**
 * Grok CLI Executor — OpenAI Responses API on cli-chat-proxy.grok.com.
 * Auth: OAuth device-code access token (xai-grok-cli).
 */
export class GrokCliExecutor extends BaseExecutor {
  constructor() {
    super("grok-cli", PROVIDERS["grok-cli"]);
    // Stable per-machine fingerprint used when a connection has no deviceId.
    // Computed lazily; never overwritten by credential-supplied ids.
    this._defaultAgentId = null;
  }

  buildUrl() {
    return this.config.baseUrl;
  }

  // Format a machine id as the agent UUID the upstream CLI sends. The local
  // machine id is short (16 hex chars); expand it deterministically to 32 hex,
  // then slice 8-4-4-4-12 and pin version=5 / variant=a (matching upstream).
  static formatAgentId(mid) {
    if (!mid || !isString(mid)) return crypto.randomUUID();
    const src = mid.replace(/[^0-9a-f]/gi, "").toLowerCase();
    const hex = (src + src).padEnd(32, src).slice(0, 32);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  }

  // Stable per-machine agent fingerprint. getConsistentMachineId is async, so
  // resolve it here (before transformRequest/buildHeaders) with a UUID fallback.
  // Credential deviceId/agentId still win per-request in buildHeaders.
  async execute(ctx) {
    if (!this._defaultAgentId) {
      try {
        this._defaultAgentId = GrokCliExecutor.formatAgentId(await getConsistentMachineId("grok-cli-agent"));
      } catch {
        this._defaultAgentId = crypto.randomUUID();
      }
    }

    // Grok Build rejects Responses `namespace` tool groups (Codex CLI MCP servers)
    // with a 422; flatten them into function tools before dispatch and restore
    // their `{namespace, name}` identity on any function call Grok returns, so
    // Codex can still dispatch it. Upstream OmniRoute#14596.
    const converted = convertGrokBuildCustomTools(ctx.body);
    const { body: flattenedBody, identityMap } = flattenGrokCliNamespaceTools(converted.body);
    const dispatchBody = identityMap ? flattenedBody : converted.body;
    // chatCore freezes its request context, and transformRequest records the
    // session/request/turn ids on it, so each dispatch needs a writable copy.
    const nextCtx = { ...ctx, body: dispatchBody, requestContext: { ...ctx.requestContext } };
    if (identityMap) {
      const toolCount = Array.isArray(flattenedBody?.tools) ? flattenedBody.tools.length : 0;
      if (toolCount > GROK_CLI_MAX_TOOLS) {
        ctx.log?.warn?.("GROK_CLI", `Flattened namespace tools exceed the Grok Build limit: sending ${GROK_CLI_MAX_TOOLS} of ${toolCount} tools`);
      }
    }

    const result = await super.execute(nextCtx);
    if (!result?.response || (!identityMap && !converted.customTools)) return result;
    let response = result.response;
    if (identityMap) response = await restoreGrokCliNamespaceIdentity(response, identityMap);
    if (converted.customTools) response = await restoreGrokBuildCustomToolCalls(response, converted.customTools);
    transferProviderAttemptDispatch(result.response, response);
    return { ...result, response };
  }

  // Refresh goes through the shared manager: rotation, dedup lock, merge and
  // invalid-grant classification all live there. No duplicate fetch logic here.
  // `options` (core caller options) is forwarded unchanged as the manager's
  // fifth argument: `options.runtime.refreshXaiAccessToken` is the app-owned
  // xAI exchange, and without it the refresh fails closed. A falsy route keeps
  // the manager's `null` default, exactly as before.
  async refreshCredentials(credentials, log, proxyOptions = null, options = {}) {
    if (!credentials?.refreshToken) return null;
    return proxyOptions ?
    refreshProviderCredentials("grok-cli", credentials, log, proxyOptions, options) :
    refreshProviderCredentials("grok-cli", credentials, log, null, options);
  }

  needsRefresh(credentials) {
    return shouldRefreshCredentials("grok-cli", credentials);
  }

  buildHeaders(credentials, stream = true, requestContext = null, model = null) {
    const headers = super.buildHeaders(credentials, stream);

    const staticHeaders = this.config.headers || {};
    for (const [k, v] of Object.entries(staticHeaders)) {
      if (v != null && headers[k] === undefined) headers[k] = v;
    }

    headers["x-xai-token-auth"] = this.config.tokenAuth || "xai-grok-cli";
    const isGrokBuild = model === GROK_BUILD_MODEL;
    if (isGrokBuild) {
      // Grok Build subscription protocol: grok-shell wire fingerprint.
      headers["User-Agent"] = GROK_CLI_SHELL_USER_AGENT;
      headers["x-grok-client-identifier"] = GROK_BUILD_CLIENT_IDENTIFIER;
      headers["x-grok-client-version"] = GROK_CLI_VERSION;
      for (const k of GROK_BUILD_OMITTED_HEADERS) delete headers[k];
    }
    if (!headers.Accept) headers.Accept = "application/json";

    const { grokCliSessionId: sessionId, grokCliRequestId: reqId, grokCliTurnIdx: turnIdx } = requestContext ?? {};
    if (sessionId) headers["x-grok-conv-id"] = sessionId;
    if (reqId) headers["x-grok-req-id"] = reqId;
    if (turnIdx != null) headers["x-grok-turn-idx"] = String(turnIdx);

    // Agent/device id: credential value wins per-request; else the executor's
    // stable machine fingerprint (resolved in execute()). Credential ids are
    // never persisted on the executor, so they cannot bleed across connections.
    const agentId =
    credentials?.providerSpecificData?.deviceId ||
    credentials?.providerSpecificData?.agentId ||
    this._defaultAgentId;
    if (agentId) headers["x-grok-agent-id"] = agentId;
    if (model) headers["x-grok-model-override"] = model;
    if (!isGrokBuild && this.config.compactionAt) {
      headers["x-compaction-at"] = String(this.config.compactionAt);
    }

    const psd = credentials?.providerSpecificData || {};
    const email = psd.email || credentials?.email;
    const userId = psd.userId || credentials?.userId || credentials?.providerUserId;
    if (email) headers["x-email"] = email;
    if (userId) headers["x-userid"] = userId;

    return headers;
  }

  parseError(response, bodyText) {
    // 402 personal-team-blocked:spending-limit → surface as payment/quota for fallback.
    if (response.status === 402 && bodyText) {
      try {
        const json = JSON.parse(bodyText);
        const code = json?.code || "";
        const msg = json?.error || json?.message || bodyText;
        return {
          status: 402,
          message: isString(msg) ? msg : bodyText,
          code: isString(code) ? code : undefined
        };
      } catch {

        /* fall through */}
    }
    return super.parseError(response, bodyText);
  }

  transformRequest(model, body, stream, credentials, requestContext) {
    const sessionId = resolveSessionId({
      headers: credentials?.rawHeaders,
      body,
      connectionId: credentials?.connectionId || credentials?.id,
      workspaceId: credentials?.providerSpecificData?.workspaceId,
      scope: "grok-cli"
    });
    const reqId = crypto.randomUUID();

    const normalized = normalizeResponsesInput(body.input);
    if (normalized) body.input = normalized;

    if (!body.input || Array.isArray(body.input) && body.input.length === 0) {
      if (Array.isArray(body.messages) && body.messages.length > 0) {
        body.input = body.messages.map((m) => ({
          type: "message",
          role: m.role || "user",
          content: isString(m.content) ? m.content : JSON.stringify(m.content ?? "")
        }));
        delete body.messages;
      } else {
        body.input = [{ type: "message", role: "user", content: "..." }];
      }
    }

    // Must run before stripStoredItemReferences deletes `rs_`-prefixed ids: that id is
    // how a foreign (OpenAI) reasoning item is told apart from one of Grok Build's own.
    sanitizeGrokCliReasoningReplay(body.input);
    stripStoredItemReferences(body);
    // Pair replayed tool calls with their outputs and repair item shapes (#2647).
    body.input = normalizeGrokCliHistory(body.input);
    const turnIdx = resolveGrokCliTurnIdx(sessionId, body.input);
    if (requestContext) {
      requestContext.grokCliSessionId = sessionId;
      requestContext.grokCliRequestId = reqId;
      requestContext.grokCliTurnIdx = turnIdx;
    }

    body.stream = true;
    body.store = false;
    if (Array.isArray(body.tools)) {
      body.tools = stripUnsupportedGrokCliWebSearchArgs(body.tools);
    }
    normalizeGrokCliTools(body);
    // xAI cli-chat-proxy enforces a maximum of 200 tools per request. Upstream decolua/9router#2534.
    if (Array.isArray(body.tools)) {
      body.tools = limitGrokCliTools(body.tools, body.tool_choice, GROK_CLI_MAX_TOOLS);
    }
    const toolChoice = normalizeGrokCliToolChoice(body.tool_choice, body.tools);
    if (toolChoice === undefined) delete body.tool_choice;
    else body.tool_choice = toolChoice;
    // Grok Build refuses a root anyOf/oneOf tool schema with a `$ref` or non-object
    // branch (`invalid_client_tool_schema`), e.g. Codex desktop's `automation_update`.
    // Upstream OmniRoute#14649.
    if (Array.isArray(body.tools)) {
      body.tools = normalizeGrokCliToolSchemas(body.tools);
    }

    // Resolve upstream model id (strip effort suffix from virtual models).
    const wireEffort = resolveEffortFromModel(body.model || model);
    let resolvedModel = body.model || model;
    if (wireEffort) {
      resolvedModel = resolvedModel.replace(new RegExp(`-${wireEffort}$`), "");
    }
    // chatCore swaps a catalog row such as grok-4.6-low for its upstream id before
    // dispatch, so the suffix then survives only on the requested catalog id.
    let modelEffort = wireEffort || resolveEffortFromModel(requestContext?.catalogModel);
    // Catalog is keyed by primary alias `gb` (`gc` belongs to Gemini CLI).
    resolvedModel = getModelUpstreamId("gb", resolvedModel) || resolvedModel;
    body.model = resolvedModel;

    // Reasoning effort priority: explicit > reasoning_effort > model suffix > default high.
    // Non-reasoning models (grok-composer-2.5-fast, grok-build) must not send reasoning. Upstream decolua/9router#2534.
    // Grok Build additionally omits `reasoning.effort` on the wire while still
    // accepting summary + encrypted-content continuity (upstream decolua/9router#2590).
    const caps = getCapabilitiesForModel("grok-cli", resolvedModel);
    if (resolvedModel === GROK_BUILD_MODEL) {
      // grok-build rejects reasoning.effort on the wire. If the caller explicitly
      // disables reasoning (effort === "none"), omit the field entirely; otherwise
      // strip the effort and keep a caller-supplied or default summary.
      const sourceEffort =
      body.reasoning?.effort ?? body.reasoning_effort ?? modelEffort;
      if (sourceEffort === "none") {
        delete body.reasoning;
      } else {
        if (body.reasoning && isObject(body.reasoning)) {
          delete body.reasoning.effort;
          if (!body.reasoning.summary) body.reasoning.summary = "concise";
        } else {
          body.reasoning = { summary: "concise" };
        }
      }
    } else if (caps.reasoning !== false) {
      // Grok 4.5-4.7 cannot disable reasoning; their published floor is low.
      if (caps.thinkingCanDisable === false) {
        if (body.reasoning_effort === "none") body.reasoning_effort = "low";
        if (body.reasoning?.effort === "none") body.reasoning = { ...body.reasoning, effort: "low" };
        if (modelEffort === "none") modelEffort = "low";
      }
      if (!body.reasoning || !isObject(body.reasoning)) {
        const effort = body.reasoning_effort || modelEffort || "high";
        body.reasoning = { effort, summary: "concise" };
      } else {
        if (!body.reasoning.effort) {
          body.reasoning.effort = body.reasoning_effort || modelEffort || "high";
        }
        if (!body.reasoning.summary) body.reasoning.summary = "concise";
      }
    } else {
      delete body.reasoning;
    }
    delete body.reasoning_effort;
    // Grok's top effort level is spelled xhigh.
    if (body.reasoning?.effort === "max") body.reasoning = { ...body.reasoning, effort: "xhigh" };

    // Encrypted reasoning for store=false multi-turn continuity.
    if (body.reasoning && body.reasoning.effort !== "none") {
      const include = Array.isArray(body.include) ? body.include : [];
      if (!include.includes("reasoning.encrypted_content")) {
        include.push("reasoning.encrypted_content");
      }
      body.include = include;
    }

    // Drop Chat Completions leftovers that Responses rejects.
    delete body.messages;
    delete body.max_tokens;
    delete body.max_completion_tokens;
    delete body.n;
    delete body.seed;
    delete body.frequency_penalty;
    delete body.presence_penalty;
    delete body.frequencyPenalty;
    delete body.presencePenalty;
    delete body.logprobs;
    delete body.top_logprobs;
    delete body.topLogprobs;
    delete body.logit_bias;
    delete body.user;
    delete body.stream_options;
    delete body.prompt_cache_retention;
    delete body.safety_identifier;
    delete body.previous_response_id;

    for (const k of Object.keys(body)) {
      if (!RESPONSES_API_ALLOWLIST.has(k)) delete body[k];
    }

    return body;
  }
}

export default GrokCliExecutor;