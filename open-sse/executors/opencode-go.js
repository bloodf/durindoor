import crypto from "node:crypto";
import { FORMATS } from "../translator/formats.js";
import { parseSuffix } from "../translator/concerns/thinkingSuffix.js";
import goProvider from "../providers/registry/opencode-go.js";
import { DefaultExecutor } from "./default.js";
import { getModelTargetFormat } from "../config/providerModels.js";
import { floorResponsesOutputCap } from "../translator/concerns/paramSupport.js";
import { isObject, isString } from "../../src/shared/utils/typeChecks.js";
import { resolveSessionId } from "../utils/sessionManager.js";
import { readToolStrict } from "../translator/concerns/toolStrict.js";
import { MAX_TOOL_NAME_LEN } from "../config/appConstants.js";
import { aliasLongResponsesToolNames, attachToolNameMap } from "../utils/responsesToolNames.js";
import {
  normalizeResponsesInput,
  normalizeStatelessResponseInput,
  clampResponsesCallId,
  coerceResponsesArguments,
  coerceResponsesOutput,
  stripPriorReasoningItem,
  buildDeclaredToolTypes,
  resolveDeclaredCustom,
} from "../translator/formats/responsesApi.js";

/**
 * OpenCode Go executor (upstream #3819 + #3820 + #3800 + 702b57c3).
 *
 * Provider-local Gemini transport (frozen upstream #4991) pins Google auth
 * and URL selection without changing the shared DefaultExecutor. Safe model
 * segments use generateContent or streamGenerateContent?alt=sse; credentials
 * and the session identity remain request-local.
 *
 * Other concerns live here:
 *
 * 1. Responses transport (upstream #3819/#3820, generalized by 702b57c3).
 *    Any registry model with targetFormat "openai-responses" (currently
 *    Muse Spark contributor models) is served only by /inference/go/openai/v1/responses —
 *    routing is derived from the registry, never hardcoded to a model family,
 *    so a future responses-only entry needs no executor change. This executor
 *    pins the URL for those models and normalizes Responses-shaped bodies
 *    (tool declarations, call_id clamping, argument/output coercion, token
 *    caps, reasoning) before they go upstream. Dispatch is stateless
 *    (`store: false`), so replay-only stored
 *    references (item ids, item_reference entries, previous_response_id) are
 *    stripped before send. The upstream body always streams; the per-model
 *    `forceStream` registry flag lets chatCore convert the SSE back to JSON
 *    for non-streaming clients (compact requests stay unary instead).
 *
 * 2. Stable `x-opencode-session` affinity header (upstream #3800). OpenCode Go
 *    rejects requests without a session header. `handleChatCore` forwards the
 *    provider-scoped session seed and the detected client tool on every
 *    `execute()` call (initial and credential-refresh retry alike); this
 *    executor translates them into an opaque, stable, Agent-scoped identifier
 *    (`ses_` + first 32 hex chars of SHA-256 over
 *    `opencode-go\0<clientTool|generic>\0<sessionId>`) on a request-local
 *    credentials copy, so no request state is stored on the executor singleton
 *    and shared provider credentials are never mutated.
 *
 *    Fork policy deviation from upstream: caller-supplied `x-opencode-session`
 *    headers are NEVER honored (upstream preserves a valid native header). The
 *    upstream identity is always derived from fork-resolved session identity
 *    only, keeping provider session affinity caller-proof. When chatCore
 *    context is absent, `DefaultExecutor.openCodeGoSessionHeader` remains the
 *    fallback that guarantees a header is still sent (see default.js). The
 *    design notes from upstream's docs/superpowers spec are folded into this
 *    JSDoc because the fork does not track that docs area.
 */
const RESPONSES_BASE_URL = "https://opencode.ai/inference/go/openai/v1/responses";

const GEMINI_TRANSPORT = goProvider.transports.find(({ format }) => format === FORMATS.GEMINI);

function isGeminiModel(model) {
  return getModelTargetFormat("opencode-go", model) === FORMATS.GEMINI;
}

// A model occupies exactly one URL segment; never allow query/path injection.
function geminiModelPath(model) {
  const { cleanModel } = parseSuffix(model, "opencode-go");
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(cleanModel) || cleanModel.includes("..")) {
    throw new Error("Invalid OpenCode Go Gemini model path");
  }
  return cleanModel;
}

const SESSION_HEADER = "x-opencode-session";
const SESSION_FIELD = "_openCodeGoAgentSession";
const MAX_SESSION_LENGTH = 256;

function normalizeSession(value) {
  if (!isString(value)) return null;
  const normalized = value.trim();
  if (!normalized || normalized.length > MAX_SESSION_LENGTH) return null;
  return normalized;
}

// Translate a downstream Agent session id into an opaque, stable, Agent-scoped
// upstream identity (upstream #3800). Namespacing by clientTool isolates
// different downstream agents that reuse the same raw conversation id.
function translatedSession(sessionId, clientTool) {
  const digest = crypto
    .createHash("sha256")
    .update(`opencode-go\0${clientTool || "generic"}\0${sessionId}`)
    .digest("hex")
    .slice(0, 32);
  return `ses_${digest}`;
}

// Responses-only per getModelTargetFormat: registry rows with targetFormat
// "openai-responses", plus the unlisted ids it names.
// getModelTargetFormat already strips thinking suffixes via parseSuffix, so
// "muse-spark-1.3-contributor(xhigh)" still resolves to its base entry.
function isResponsesModel(model) {
  return getModelTargetFormat("opencode-go", model) === "openai-responses";
}

// Flatten Chat Completions tool declarations into the Responses flat shape and
// drop hosted/nameless tools the /responses endpoint rejects. Responses-native
// non-function declarations (freeform `custom` tools, `namespace` tools) pass
// through intact — rewriting them as functions would destroy their input format
// and subtool semantics (mirrors codex.js normalizeCodexTools).
// Exported for reuse by opencode.js (same Responses-endpoint constraints).
export function normalizeResponsesTools(body) {
  if (!Array.isArray(body.tools)) return;
  const validNames = new Set();
  body.tools = body.tools.filter((tool) => {
    if (!tool || !isObject(tool) || Array.isArray(tool)) return false;
    const type = isString(tool.type) ? tool.type : "";
    if (type === "namespace") {
      if (Array.isArray(tool.tools)) {
        for (const st of tool.tools) {
          const n = isString(st?.name) ? st.name.trim().slice(0, MAX_TOOL_NAME_LEN) : "";
          if (n) validNames.add(n);
        }
      }
      return true;
    }
    if (type && type !== "function" && !tool.function) {
      // Freeform custom tools keep their `format`; other hosted tools
      // (web_search, mcp, …) are rejected by the /responses endpoint — drop.
      if (type !== "custom") return false;
      const n = isString(tool.name) ? tool.name.trim() : "";
      if (!n) return false;
      validNames.add(n.slice(0, MAX_TOOL_NAME_LEN));
      return true;
    }
    const fn = tool.function && isObject(tool.function) && !Array.isArray(tool.function) ? tool.function : null;
    const rawName = isString(tool.name) ? tool.name : (isString(fn?.name) ? fn.name : "");
    const name = rawName.trim();
    if (!name) return false;
    const description = isString(tool.description) ? tool.description : (isString(fn?.description) ? fn.description : "");
    let parameters = (tool.parameters && isObject(tool.parameters) && !Array.isArray(tool.parameters))
      ? tool.parameters
      : (fn?.parameters && isObject(fn.parameters) && !Array.isArray(fn.parameters) ? fn.parameters : { type: "object", properties: {} });
    // Mirror the request translator: {type:"object"} without properties is rejected
    // by strict Responses backends, so fill in the empty properties map.
    if (parameters.type === "object" && !parameters.properties) parameters = { ...parameters, properties: {} };
    // Preserve native Responses function fields (e.g. `strict`) while dropping
    // the Chat Completions nested `function` wrapper.
    const preserved = { ...tool };
    delete preserved.function;
    const strict = readToolStrict(tool);
    for (const k of Object.keys(tool)) delete tool[k];
    tool.type = "function";
    tool.name = name.slice(0, MAX_TOOL_NAME_LEN);
    if (description) tool.description = description;
    tool.parameters = parameters;
    for (const [k, v] of Object.entries(preserved)) {
      if (!(k in tool)) tool[k] = v;
    }
    // The nested wrapper is gone, so lift a strict declared only inside it.
    if (strict !== undefined) tool.strict = strict;
    validNames.add(tool.name);
    return true;
  });
  if (body.tool_choice && isObject(body.tool_choice) && !Array.isArray(body.tool_choice)) {
    if (body.tool_choice.type === "function") {
      // Native Responses passthrough may still carry a Chat-shaped forced choice.
      const rawName = body.tool_choice.name ?? body.tool_choice.function?.name;
      const n = isString(rawName) ? rawName.trim().slice(0, MAX_TOOL_NAME_LEN) : "";
      if (!n || !validNames.has(n)) delete body.tool_choice;
      else if (!isString(body.tool_choice.name)) body.tool_choice = { type: "function", name: n };
    }
  }
}

// Last line of defense for native Responses clients (sourceFormat === targetFormat
// skips translation): coerce items in place so malformed tool payloads 400 here
// with a clear shape instead of upstream as InputValidationError.
// Exported for reuse by opencode.js (same Responses-endpoint constraints).
export function sanitizeResponsesItems(body) {
  if (!Array.isArray(body.input)) return;
  // Declaration state for the same reason as the request translator: an
  // apply_patch or declared custom function_call must keep its raw body
  // through this native Responses passthrough too (upstream #4208 review,
  // round 3).
  const declaredToolTypes = buildDeclaredToolTypes(body.tools);
  body.input = body.input.filter((item) => {
    if (!item || !isObject(item) || Array.isArray(item)) return true;
    if (!stripPriorReasoningItem(item)) return false;
    if (item.type === "function_call") {
      if (!item.name || !isString(item.name) || item.name.trim() === "") return false;
      item.name = item.name.trim().slice(0, MAX_TOOL_NAME_LEN);
      item.call_id = clampResponsesCallId(item.call_id);
      item.arguments = coerceResponsesArguments(item.arguments, item.name, resolveDeclaredCustom(declaredToolTypes, item.name));
      return true;
    }
    if (item.type === "function_call_output") {
      item.call_id = clampResponsesCallId(item.call_id);
      item.output = coerceResponsesOutput(item.output);
      return true;
    }
    return true;
  });
}

export class OpenCodeGoExecutor extends DefaultExecutor {
  constructor() {
    super("opencode-go");
  }

  /**
   * Build request-local credentials carrying the translated Agent-scoped
   * session (upstream #3800). The inbound `x-opencode-session` header is
   * deliberately ignored: upstream identity derives only from the
   * chatCore-forwarded session seed, falling back to the fork session
   * resolver (explicit client session → assistant-text hash → workspace →
   * per-connection).
   */
  prepareRequestCredentials({ model, body, credentials, providerSessionId, clientTool } = {}) {
    const sourceCredentials = credentials || {};
    const resolved = normalizeSession(providerSessionId) || resolveSessionId({
      headers: sourceCredentials.rawHeaders,
      body,
      connectionId: sourceCredentials.connectionId,
      workspaceId: sourceCredentials.providerSpecificData?.workspaceId,
      scope: "opencode-go",
    });

    const prepared = {
      ...sourceCredentials,
      [SESSION_FIELD]: translatedSession(resolved, clientTool),
    };
    if (isGeminiModel(model || body?.model)) prepared.runtimeTransport = GEMINI_TRANSPORT;
    return prepared;
  }

  async execute(args) {
    const credentials = this.prepareRequestCredentials(args);
    return super.execute({ ...args, credentials });
  }

  buildHeaders(credentials, stream = true, url, model) {
    const headers = super.buildHeaders(credentials || {}, stream, url, model);
    const prepared = credentials?.[SESSION_FIELD];
    if (prepared) headers[SESSION_HEADER] = prepared;
    return headers;
  }

  buildUrl(model, stream, urlIndex = 0, credentials = null) {
    if (isGeminiModel(model)) {
      return `${GEMINI_TRANSPORT.baseUrl}/${geminiModelPath(model)}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`;
    }
    // Muse Spark lives on /responses even when a stale runtimeTransport leaks in.
    if (isResponsesModel(model)) return RESPONSES_BASE_URL;
    return super.buildUrl(model, stream, urlIndex, credentials);
  }

  transformRequest(model, body, stream, credentials, requestContext = null) {
    const out = super.transformRequest(model, body, stream, credentials, requestContext);
    if (isGeminiModel(model || body?.model)) {
      // Google selects the model and streaming mode in the URL, not the JSON.
      delete out.model;
      delete out.stream;
      return out;
    }
    if (!isResponsesModel(model || body?.model)) return out;
    const normalized = normalizeResponsesInput(out.input);
    if (normalized) out.input = normalized;
    if (!Array.isArray(out.input) || out.input.length === 0) {
      out.input = [{ type: "message", role: "user", content: [{ type: "input_text", text: "..." }] }];
    }
    // Responses names the output cap max_output_tokens, not max_tokens.
    if (out.max_output_tokens === undefined) {
      if (out.max_completion_tokens !== undefined) out.max_output_tokens = out.max_completion_tokens;
      else if (out.max_tokens !== undefined) out.max_output_tokens = out.max_tokens;
    }
    delete out.max_tokens;
    delete out.max_completion_tokens;
    if (out.reasoning_effort !== undefined && out.reasoning === undefined) {
      out.reasoning = { effort: out.reasoning_effort, summary: "auto" };
    }
    if (out.reasoning && isObject(out.reasoning) && !Array.isArray(out.reasoning)) {
      if (!out.reasoning.summary) out.reasoning.summary = "auto";
    }
    delete out.reasoning_effort;
    // Muse Spark is served over SSE, so the upstream body always streams;
    // chatCore routes non-streaming clients through handleForcedSSEToJson via
    // the per-model `forceStream` registry flag. Compact requests keep the
    // unary JSON contract instead (mirrors codex.js: the Responses API
    // accepts streamless requests and returns a single JSON body).
    if (requestContext?.compact === true) delete out.stream;
    else out.stream = true;
    out.store = false;
    // store:false is stateless: strip replay-only stored references the
    // upstream cannot resolve (stored-id strings, item_reference entries,
    // ids on call items, previous_response_id) — mirrors codex.js (#1004).
    out.input = normalizeStatelessResponseInput(out.input);
    delete out.previous_response_id;
    const toolNameMap = aliasLongResponsesToolNames(out);
    normalizeResponsesTools(out);
    sanitizeResponsesItems(out);
    // In place: a retry over this body relies on the map already attached to it.
    Object.assign(out, floorResponsesOutputCap(out));
    return attachToolNameMap(out, toolNameMap);
  }
}
